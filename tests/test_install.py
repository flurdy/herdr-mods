import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODS = (
    "project-spaces",
    "t3-inbox",
    "huntaway-inbox",
    "workspace-tabs",
    "account-usage",
    "workspace-changes",
)
LAYOUT = Path("layouts/inbox-trial.json")
BACKUPS = ".herdr-mods-backup"
INBOX = Path("mods/t3-inbox")


def without_usage():
    layout = json.loads((ROOT / LAYOUT).read_text())
    sidebar, sheet = layout["children"]
    assert sidebar["children"].pop(-2)["id"] == "usage-summary"
    panel = sheet["children"][1]["children"][1]["children"][1]
    assert panel["children"][0]["children"].pop()["id"] == "usage"
    return layout


def two_panel_layout():
    layout = without_usage()
    tabs, body = layout["children"][1]["children"][:2]
    tabs["content"]["mod"] = "sheet-tabs"
    body["children"][1]["children"][1]["children"][0]["children"].pop()
    return json.dumps(layout)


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

    def make(self, *args, success=True, project="example-project"):
        env = dict(
            os.environ, HERDR_APP_HOME=str(self.home), SECRET_API_KEY_PROJECT=project
        )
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
        self.assertEqual(len(plan["operations"]), len(MODS) + 1)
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

    def test_spaces_upgrade_only_changes_the_minimum(self):
        dest = self.home / LAYOUT
        layout = json.loads((ROOT / LAYOUT).read_bytes())
        layout["cloned_from"]["name"] = "main-spaces"
        spaces = layout["children"][0]["children"][1]["children"][0]
        spaces["content"]["props"]["initialProject"] = {"dir": "/example"}
        self.assertEqual(spaces["min"], 32)
        expected = json.loads(json.dumps(layout))
        spaces["min"] = 90
        original = json.dumps(layout)
        dest.write_text(original)
        keys = (self.home / "keys.json").read_bytes()
        self.make("apply")
        self.assertIn(b"90", self.make("spaces-plan"))
        self.assertEqual(dest.read_text(), original)
        self.assertFalse((self.home / BACKUPS).exists())
        self.make("enable-spaces")
        self.assertEqual(json.loads(dest.read_text()), expected)
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.make("enable-spaces")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.make("verify-apply")
        spaces["min"] = 85
        dest.write_text(json.dumps(layout))
        self.make("enable-spaces", success=False)
        self.assertEqual(json.loads(dest.read_text()), layout)

    def test_local_usage_setup_is_exclusive_and_never_echoes_the_project(self):
        dest = self.home / "account-usage.json"
        self.assertNotIn(b"example-project", self.make("usage-config-plan"))
        self.assertFalse(dest.exists())
        for project in ("", "invalid value", "bad=project", "../wrong", "x" * 129):
            self.make("configure-usage", success=False, project=project)
            self.assertFalse(dest.exists())
        dest.symlink_to(self.home / "missing")
        self.make("configure-usage", success=False)
        self.assertFalse((self.home / "missing").exists())
        dest.unlink()
        self.assertNotIn(b"example-project", self.make("configure-usage"))
        self.assertEqual(dest.stat().st_mode & 0o777, 0o600)
        self.assertEqual(
            json.loads(dest.read_text()),
            {"autoRefresh": True, "openrouterProject": "example-project"},
        )
        before = dest.read_bytes()
        self.make("configure-usage", success=False, project="different")
        self.assertEqual(dest.read_bytes(), before)

    def test_usage_upgrade_adds_pair_without_changing_split_or_existing_panels(self):
        dest = self.home / LAYOUT
        old = without_usage()
        original = json.dumps(old)
        dest.write_text(original)
        mod = self.home / "mods/account-usage"
        for name in MODS:
            if name != "account-usage":
                shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        keys = (self.home / "keys.json").read_bytes()
        self.assertIn(b"Usage", self.make("usage-plan"))
        self.assertFalse(mod.exists())
        self.assertEqual(dest.read_text(), original)
        self.make("enable-usage")
        self.assertFalse(mod.is_symlink())
        self.assertTrue((mod / "main.js").is_file())
        self.assertEqual(
            json.loads(dest.read_text()), json.loads((ROOT / LAYOUT).read_text())
        )
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.make("enable-usage")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.make("verify-apply")
        partial = json.loads(dest.read_text())
        partial["children"][0] = old["children"][0]
        dest.write_text(json.dumps(partial))
        self.make("enable-usage", success=False)
        self.assertEqual(json.loads(dest.read_text()), partial)
        dest.write_text(two_panel_layout())
        self.make("enable-usage", success=False)

    def test_standalone_panels_upgrade_preserves_choices_and_backups(self):
        dest = self.home / LAYOUT
        layout = without_usage()
        layout["cloned_from"]["name"] = "main-spaces"
        layout["children"][0]["children"][1]["children"][0]["content"]["props"][
            "initialProject"
        ] = {"dir": "/example"}
        expected = json.loads(json.dumps(layout))
        tabs, body = layout["children"][1]["children"][:2]
        self.assertEqual(tabs["content"]["mod"], "workspace-tabs")
        tabs["content"]["mod"] = "sheet-tabs"
        stack = body["children"][1]["children"][1]["children"][0]
        self.assertEqual(
            [c["id"] for c in stack["children"]], ["files", "changes", "beads"]
        )
        self.assertTrue(stack["children"].pop()["content"]["props"]["beads"])
        original = json.dumps(layout)
        dest.write_text(original)
        for name in MODS:
            if name not in ("workspace-tabs", "account-usage"):
                shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        shared = self.home / "shared.json"
        shared.write_text('{"workspace.panels":["changes"]}')
        keys = (self.home / "keys.json").read_bytes()
        self.assertIn(b"workspace-tabs", self.make("panels-plan"))
        self.assertFalse((self.home / BACKUPS).exists())
        self.assertEqual(dest.read_text(), original)
        self.make("enable-panels")
        self.assertEqual(json.loads(dest.read_text()), expected)
        self.assertEqual(shared.read_text(), '{"workspace.panels":["changes"]}')
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.make("enable-panels")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.assertFalse((self.home / "mods/account-usage").exists())
        self.make("enable-usage")
        self.make("verify-apply")
        dest.write_text(original.replace("sheet-tabs", "unrelated"))
        self.make("enable-panels", success=False)
        self.assertIn("unrelated", dest.read_text())

    def test_workspace_changes_is_opt_in_for_existing_layout_copies(self):
        dest = self.home / LAYOUT
        current = two_panel_layout().replace(
            '"name": "main"', '"name": "main-spaces"', 1
        )
        current = current.replace(
            '"part": "spaces"',
            '"part": "spaces", "initialProject": {"dir": "/example"}',
        )
        old = current.replace('"mod": "workspace-changes"', '"mod": "changes"')
        dest.write_text(old)
        self.assertIn(b"workspace-changes", self.make("changes-plan"))
        self.assertFalse((self.home / BACKUPS).exists())
        self.assertFalse(any((self.home / "mods").iterdir()))
        self.make("apply")
        self.assertEqual(dest.read_text(), old)
        self.make("enable-changes")
        self.assertEqual(json.loads(dest.read_text()), json.loads(current))
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), old)
        self.make("verify-apply")
        self.make("enable-changes")
        self.assertEqual(len(list((self.home / BACKUPS).iterdir())), 1)

    def test_changes_upgrade_installs_only_the_missing_standalone_mod(self):
        dest = self.home / LAYOUT
        old = two_panel_layout().replace(
            '"mod": "workspace-changes"', '"mod": "changes"'
        )
        dest.write_text(old)
        for name in MODS[:-1]:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        keys = (self.home / "keys.json").read_bytes()
        self.make("enable-changes")
        mod = self.home / "mods/workspace-changes"
        self.assertFalse(mod.is_symlink())
        self.assertTrue((mod / "workspace_git.py").is_file())
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.assertEqual(json.loads(dest.read_text()), json.loads(two_panel_layout()))
        self.assertIn(b"Workspace Changes", self.make("verify-apply"))
        self.assertEqual(json.loads(self.make("apply-plan"))["operations"], [])

    def test_changes_rejects_unknown_layout_and_redirected_backups(self):
        dest = self.home / LAYOUT
        dest.write_text("{}")
        self.make("enable-changes", success=False)
        self.assertEqual(dest.read_text(), "{}")
        dest.write_text(
            two_panel_layout().replace('"mod": "workspace-changes"', '"mod": "changes"')
        )
        (self.home / BACKUPS).symlink_to(self.home / "layouts")
        self.make("enable-changes", success=False)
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

    def stale_copy(self):
        dest = self.home / INBOX
        shutil.copytree(ROOT / INBOX, dest)
        (dest / "gpui-kit.d.ts").write_text("generated")
        (dest / "main.js").write_text("old main")
        (dest / "icons/pin.svg").write_text("old pin")
        (dest / "retired.js").write_text("retired")
        (dest / "mod.json").unlink()
        return dest

    def test_update_previews_then_refreshes_a_stale_copy_with_backup(self):
        dest = self.stale_copy()
        preview = self.make("update-plan").decode()
        for line in ("replace main.js", "replace icons/pin.svg", "add mod.json"):
            self.assertIn(f"{line.split()[0]} {INBOX}/{line.split()[1]}", preview)
        self.assertIn(f"remove {INBOX}/retired.js", preview)
        self.assertEqual((dest / "main.js").read_text(), "old main")
        self.assertFalse((self.home / BACKUPS).exists())

        self.make("update")
        for name in ("main.js", "icons/pin.svg", "mod.json"):
            self.assertEqual(
                (dest / name).read_bytes(), (ROOT / INBOX / name).read_bytes()
            )
        self.assertFalse((dest / "retired.js").exists())
        self.assertEqual((dest / "gpui-kit.d.ts").read_text(), "generated")
        (backup,) = (self.home / BACKUPS).iterdir()
        saved = {
            str(path.relative_to(backup / INBOX)): path.read_text()
            for path in backup.rglob("*")
            if path.is_file()
        }
        self.assertEqual(
            saved,
            {
                "main.js": "old main",
                "icons/pin.svg": "old pin",
                "retired.js": "retired",
            },
        )
        self.assertEqual(json.loads(self.make("apply-plan"))["unchanged"], 1)
        self.assertIn("up to date", self.make("update").decode())
        self.assertEqual(len(list((self.home / BACKUPS).iterdir())), 1)

    def test_update_leaves_links_missing_mods_and_the_layout_alone(self):
        (self.home / INBOX).symlink_to(ROOT / INBOX)
        (self.home / LAYOUT).write_text("{}")
        self.assertIn("up to date", self.make("update").decode())
        self.assertEqual((self.home / LAYOUT).read_text(), "{}")
        self.assertEqual([p.name for p in (self.home / "mods").iterdir()], ["t3-inbox"])
        self.assertFalse((self.home / BACKUPS).exists())

    def test_update_refuses_foreign_and_nested_links_before_writing(self):
        dest = self.stale_copy()
        (dest / "linked.js").symlink_to(self.home / "keys.json")
        self.make("update", success=False)
        self.assertEqual((dest / "main.js").read_text(), "old main")
        (self.home / "mods/huntaway-inbox").symlink_to(self.home / "layouts")
        (dest / "linked.js").unlink()
        self.make("update", success=False)
        self.assertEqual((dest / "main.js").read_text(), "old main")
        self.assertFalse((self.home / BACKUPS).exists())

    def test_inbox_uses_the_sidebar_mark_helpers(self):
        # Herdr isolates mods: their local copies must stay in sync.
        for name in ("colors.js", "marks.js"):
            with self.subTest(name=name):
                self.assertEqual(
                    (ROOT / INBOX / name).read_bytes(),
                    (ROOT / "mods/project-spaces" / name).read_bytes(),
                )

    def test_portable_layout_and_pins(self):
        pins = json.loads((ROOT / "upstream.json").read_text())
        self.assertEqual(
            set(pins),
            set(MODS) - {"workspace-changes", "workspace-tabs", "account-usage"},
        )
        for pin in pins.values():
            self.assertRegex(pin["commit"], r"^[a-f0-9]{40}$")
        for name in MODS:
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
