import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODS = ("project-spaces", "t3-inbox", "huntaway-inbox")
LAYOUT = Path("layouts/inbox-trial.json")


class Installation(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".artifacts"
        scratch.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        for name in ("layouts", "mods"):
            (self.home / name).mkdir()
        (self.home / "keys.json").write_text('{"global":{"ctrl-shift-s":"terminal"}}')

    def make(self, *args, success=True):
        env = dict(os.environ, HERDR_APP_HOME=str(self.home))
        for name in ("MAKEFLAGS", "MAKEOVERRIDES", "MFLAGS", "EXPECT_PLAN_SHA256"):
            env.pop(name, None)
        result = subprocess.run(
            ["make", "-s", "--no-print-directory", *args],
            cwd=ROOT,
            env=env,
            capture_output=True,
            check=False,
            timeout=15,
        )
        self.assertEqual(result.returncode == 0, success, result.stderr.decode())
        return result.stdout

    def test_preview_apply_and_reapply(self):
        before = (self.home / "keys.json").read_bytes()
        raw = self.make("apply-plan")
        plan = json.loads(raw)
        self.assertEqual(plan["schemaVersion"], "apply-plan/v1")
        self.assertEqual(plan["installer"], "herdr-mods")
        self.assertEqual(len(plan["operations"]), 4)
        self.assertFalse(any((self.home / "mods").iterdir()))
        digest = hashlib.sha256(raw).hexdigest()
        self.make("apply", f"EXPECT_PLAN_SHA256={digest}")
        for path in [LAYOUT, *(Path("mods") / name for name in MODS)]:
            self.assertEqual((self.home / path).resolve(strict=True), ROOT / path)
        self.make("apply")
        self.make("verify-apply")
        self.assertEqual(json.loads(self.make("apply-plan"))["operations"], [])
        self.assertEqual((self.home / "keys.json").read_bytes(), before)
        self.assertFalse((self.home / "shared.json").exists())

    def test_stale_plan_refuses_before_first_write(self):
        digest = hashlib.sha256(self.make("apply-plan")).hexdigest()
        (self.home / LAYOUT).symlink_to(ROOT / LAYOUT)
        self.make("apply", f"EXPECT_PLAN_SHA256={digest}", success=False)
        self.assertFalse(any((self.home / "mods").iterdir()))

    def test_existing_personal_copy_is_not_overwritten(self):
        dest = self.home / LAYOUT
        layout = json.loads((ROOT / LAYOUT).read_text())
        layout["cloned_from"]["name"] = "main-spaces"
        props = layout["children"][0]["children"][1]["children"][0]["content"]["props"]
        props["initialProject"] = {"dir": "/example", "group": "local"}
        dest.write_text(json.dumps(layout))
        self.assertEqual(json.loads(self.make("apply-plan"))["unchanged"], 1)
        layout["title"] = "Local edits"
        dest.write_text(json.dumps(layout))
        self.make("apply", success=False)
        self.assertEqual(json.loads(dest.read_text()), layout)
        self.assertFalse(any((self.home / "mods").iterdir()))

    def test_foreign_and_broken_links_are_conflicts(self):
        (self.home / "mods" / MODS[0]).symlink_to(self.home / "missing")
        self.make("apply", success=False)
        self.assertFalse((self.home / LAYOUT).exists())

    def test_local_mod_copy_requires_matching_runtime(self):
        source = ROOT / "mods/project-spaces"
        dest = self.home / "mods/project-spaces"
        shutil.copytree(source, dest)
        (dest / "gpui-kit.d.ts").write_text("generated")
        self.assertEqual(json.loads(self.make("apply-plan"))["unchanged"], 1)
        (dest / "bookmarks.js").write_text("user change")
        self.make("apply", success=False)
        self.assertFalse((self.home / LAYOUT).exists())

    def test_refuse_redirected_mod_directory(self):
        mods = self.home / "mods"
        mods.rmdir()
        mods.symlink_to(self.home / "layouts")
        self.make("apply", success=False)
        self.assertFalse(any((self.home / "layouts").iterdir()))

    def test_portable_layout_and_pins(self):
        pins = json.loads((ROOT / "upstream.json").read_text())
        self.assertEqual(set(pins), set(MODS))
        for name, pin in pins.items():
            self.assertRegex(pin["commit"], r"^[a-f0-9]{40}$")
            self.assertEqual(
                json.loads((ROOT / "mods" / name / "mod.json").read_text())["place"],
                "none",
            )
        source = (ROOT / LAYOUT).read_text()
        for local in ("initialProject", "/home/", "/Users/"):
            self.assertNotIn(local, source)
        for name in MODS:
            self.assertIn(f'"mod": "{name}"', source)
        self.assertFalse(
            json.loads(source)["options"]["container_discovery"]["default"]
        )
        keys = json.loads((ROOT / "keys.json").read_text())
        self.assertEqual(list(keys), ["layout:inbox-trial"])
        self.assertEqual(
            set(keys["layout:inbox-trial"]), {"ctrl-shift-s", "ctrl-shift-i"}
        )
