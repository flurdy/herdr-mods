import hashlib
import json
import os
import shutil
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
MODS = (
    "project-spaces",
    "t3-inbox",
    "huntaway-inbox",
    "workspace-tabs",
    "account-usage",
    "link-hints",
    "pull-requests",
    "workspace-changes",
)
LAYOUT = Path("layouts/workbench.json")
LEGACY = Path("layouts/inbox-trial.json")
BACKUPS = ".herdr-mods-backup"
INBOX = Path("mods/t3-inbox")


def nodes(node):
    yield node
    for child in node.get("children", []):
        yield from nodes(child)


def without_servers():
    layout = json.loads((ROOT / LAYOUT).read_text())
    body = next(n for n in nodes(layout) if n["id"] == "panel-body")
    assert body["children"].pop()["id"] == "servers"
    return layout


def without_prs():
    layout = without_servers()
    panel = layout["children"][1]["children"][1]["children"][1]["children"][1]
    assert panel["children"][0]["children"].pop()["id"] == "prs"
    return layout


def without_usage():
    layout = without_prs()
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
        self.assertEqual(plan["installer"], "herdr-workbench")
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

    def legacy_home(self):
        layout = json.loads((ROOT / LAYOUT).read_bytes())
        self.assertEqual(layout.pop("title"), "Workbench")
        layout["cloned_from"]["name"] = "main-spaces"
        spaces = layout["children"][0]["children"][1]["children"][0]
        spaces["content"]["props"]["initialProject"] = {"dir": "/example"}
        (self.home / LEGACY).write_text(json.dumps(layout))
        return layout

    def test_migration_preserves_standalone_layout_clicks_shortcuts_and_selection(self):
        layout = self.legacy_home()
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        state = LEGACY.parent / ".state" / LEGACY.name
        (self.home / state.parent).mkdir()
        options = {"pane_gaps": "8", "helpers": "folded"}
        keys = {"ctrl-shift-s": "t3-inbox.settle", "f3": "custom"}
        split = '["project-spaces.split","inbox-trial"]'
        width = '["sidebar.width","inbox-trial"]'
        originals = {
            state: {
                "file": layout,
                "nodes": {
                    "sidebar": {"size": {"px": 251}},
                    "panel-body": {"active": "usage"},
                },
                "theme": "example",
            },
            Path("settings.json"): {"layouts": {LEGACY.stem: options, "main": {}}},
            Path("keys.json"): {"global": {}, "layout:inbox-trial": keys},
            Path("shared.json"): {
                "layout": LEGACY.stem,
                split: [1, 2],
                width: 251,
                "other": LEGACY.stem,
            },
        }
        for path, data in originals.items():
            (self.home / path).write_text(json.dumps(data))
        before = {p: (self.home / p).read_bytes() for p in [LEGACY, *originals]}
        self.make("apply-plan", success=False)
        self.make("apply", success=False)
        preview = self.make("workbench-plan")
        self.assertIn(b"workbench.json", preview)
        self.assertNotIn(b"/example", preview)
        self.assertFalse((self.home / LAYOUT).exists())
        self.assertFalse((self.home / BACKUPS).exists())
        self.make("migrate-workbench")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual(backup.stat().st_mode & 0o777, 0o700)
        for path, data in before.items():
            self.assertEqual((backup / path).read_bytes(), data)
        self.assertFalse((self.home / LEGACY).exists())
        self.assertFalse((self.home / state).exists())
        self.assertEqual(
            (self.home / state.with_name(LAYOUT.name)).read_bytes(), before[state]
        )
        self.assertEqual(
            json.loads((self.home / LAYOUT).read_bytes()),
            {**layout, "title": "Workbench"},
        )
        self.assertEqual(
            json.loads((self.home / "settings.json").read_bytes()),
            {"layouts": {"workbench": options, "main": {}}},
        )
        self.assertEqual(
            json.loads((self.home / "keys.json").read_bytes()),
            {"global": {}, "layout:workbench": keys},
        )
        self.assertEqual(
            json.loads((self.home / "shared.json").read_bytes()),
            {
                "layout": "workbench",
                '["project-spaces.split","workbench"]': [1, 2],
                '["sidebar.width","workbench"]': 251,
                "other": LEGACY.stem,
            },
        )
        self.make("verify-apply")
        self.assertEqual(json.loads(self.make("apply-plan"))["operations"], [])

    def test_migration_recognises_only_our_old_link_and_leaves_other_layout_active(
        self,
    ):
        old = self.home / LEGACY
        old.symlink_to(ROOT / LEGACY)
        self.make("apply", success=False)
        shared = self.home / "shared.json"
        shared.write_text('{"layout":"main"}')
        self.make("migrate-workbench")
        self.assertFalse(old.is_symlink())
        self.assertEqual((self.home / LAYOUT).readlink(), ROOT / LAYOUT)
        self.assertEqual(shared.read_text(), '{"layout":"main"}')
        self.assertFalse((self.home / "settings.json").exists())
        self.assertFalse((self.home / "layouts/.state").exists())

    def test_migration_refuses_conflicts_unsafe_paths_and_running_window(self):
        self.legacy_home()
        dest = self.home / LAYOUT
        state = self.home / "layouts/.state"
        state.mkdir()
        for path, value in [
            (dest, "{}"),
            (state / LAYOUT.name, "{}"),
            (self.home / "settings.json", '{"layouts":{"workbench":{}}}'),
            (self.home / "shared.json", '{"layout":"workbench"}'),
            (self.home / "keys.json", '{"layout:workbench":{}}'),
            (self.home / "keys.json", '{"global":1,"global":2}'),
            (self.home / "keys.json", "{"),
        ]:
            with self.subTest(path=path):
                path.write_text(value)
                self.make("migrate-workbench", success=False)
                self.assertEqual(path.read_text(), value)
                path.unlink()
        for path in (
            dest,
            state / LEGACY.name,
            self.home / BACKUPS,
            self.home / "keys.json",
        ):
            path.symlink_to(self.home / "missing")
            self.make("migrate-workbench", success=False)
            path.unlink()
        with socket.socket(socket.AF_UNIX) as listener:
            listener.bind(str(self.home / "herdr-app.sock"))
            listener.listen()
            self.make("workbench-plan")
            self.make("migrate-workbench", success=False)
        self.assertFalse((self.home / BACKUPS).exists())
        self.assertFalse(dest.exists())
        (self.home / LEGACY).unlink()
        (self.home / LEGACY).symlink_to(self.home / "missing")
        self.make("migrate-workbench", success=False)

    def test_migration_detects_a_change_during_backup(self):
        from scripts import workbench

        self.legacy_home()
        keys = self.home / "keys.json"
        snapshot = workbench.snapshot

        def changed(home):
            if (home / BACKUPS).exists():
                keys.write_text('{"global":{}}')
            return snapshot(home)

        with (
            patch.object(workbench, "snapshot", changed),
            self.assertRaisesRegex(ValueError, "changed during backup"),
        ):
            workbench.migrate(self.home, write=True)
        self.assertEqual(keys.read_text(), '{"global":{}}')
        self.assertTrue((self.home / LEGACY).exists())
        self.assertFalse((self.home / LAYOUT).exists())

    def test_migration_does_not_silently_upgrade_an_older_copy(self):
        layout = json.loads(
            two_panel_layout().replace('"mod": "workspace-changes"', '"mod": "changes"')
        )
        layout.pop("title")
        (self.home / LEGACY).write_text(json.dumps(layout))
        self.make("migrate-workbench")
        self.assertEqual(
            json.loads((self.home / LAYOUT).read_bytes()),
            {**layout, "title": "Workbench"},
        )
        self.make("workbench-plan", success=False)

    def test_migration_rolls_back_a_failed_retirement(self):
        from scripts import workbench

        self.legacy_home()
        old = self.home / LEGACY
        original = old.read_bytes()
        shared = self.home / "shared.json"
        shared.write_text('{"layout":"inbox-trial"}')
        state = self.home / "layouts/.state" / LEGACY.name
        state.parent.mkdir()
        state.write_bytes(b'{"nodes":{}}\n')
        unlink = Path.unlink

        def interrupt(path, *args, **kwargs):
            if path == old:
                raise OSError("interrupted")
            return unlink(path, *args, **kwargs)

        with (
            patch.object(Path, "unlink", interrupt),
            self.assertRaisesRegex(OSError, "interrupted"),
        ):
            workbench.migrate(self.home, write=True)
        self.assertEqual(old.read_bytes(), original)
        self.assertEqual(shared.read_text(), '{"layout":"inbox-trial"}')
        self.assertEqual(state.read_bytes(), b'{"nodes":{}}\n')
        self.assertFalse(state.with_name(LAYOUT.name).exists())
        self.assertFalse((self.home / LAYOUT).exists())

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
        self.assertEqual(json.loads(dest.read_text()), without_prs())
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

    def test_window_button_switches_are_opt_in_for_existing_copies(self):
        dest = self.home / LAYOUT
        names = ("minimize_button", "maximize_button", "close_button")
        expected = json.loads((ROOT / LAYOUT).read_text())
        old = json.loads(json.dumps(expected))
        for name in names:
            del old["options"][name]
        original = json.dumps(old)
        dest.write_text(original)
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        keys = (self.home / "keys.json").read_bytes()
        self.make("verify-apply")
        self.assertIn(b"Minimise, Maximise and Close", self.make("buttons-plan"))
        self.assertEqual(dest.read_text(), original)
        self.assertFalse((self.home / BACKUPS).exists())
        self.make("enable-buttons")
        self.assertEqual(json.loads(dest.read_text()), expected)
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.make("enable-buttons")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.make("verify-apply")
        partial = json.loads(original)
        partial["options"]["close_button"] = expected["options"]["close_button"]
        oldest = json.loads(two_panel_layout())
        for name in names:
            del oldest["options"][name]
        for layout in (json.dumps(partial), "{}", json.dumps(oldest)):
            dest.write_text(layout)
            self.make("enable-buttons", success=False)
            self.assertEqual(dest.read_text(), layout)
        for step in (
            "enable-panels",
            "enable-usage",
            "enable-buttons",
            "enable-prs",
            "enable-servers",
        ):
            self.make(step)
        self.assertEqual(json.loads(dest.read_text()), expected)

    def test_servers_upgrade_only_appends_the_read_only_panel(self):
        dest = self.home / LAYOUT
        original = json.dumps(without_servers())
        dest.write_text(original)
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        self.assertIn(b"Servers", self.make("servers-plan"))
        self.assertEqual(dest.read_text(), original)
        self.make("enable-servers")
        self.assertEqual(
            json.loads(dest.read_text()), json.loads((ROOT / LAYOUT).read_text())
        )
        self.make("enable-servers")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.make("verify-apply")
        edited = without_servers()
        edited["personal"] = True
        for layout in (edited, without_prs()):
            dest.write_text(json.dumps(layout))
            self.make("enable-servers", success=False)
            self.assertEqual(json.loads(dest.read_text()), layout)

    def test_prs_upgrade_installs_the_mod_and_appends_one_panel(self):
        dest = self.home / LAYOUT
        original = json.dumps(without_prs())
        dest.write_text(original)
        for name in MODS:
            if name != "pull-requests":
                shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        mod = self.home / "mods/pull-requests"
        self.assertIn(b"PRs", self.make("prs-plan"))
        self.assertFalse(mod.exists())
        self.assertEqual(dest.read_text(), original)
        self.make("enable-prs")
        self.assertTrue((mod / "prs.py").is_file())
        self.assertEqual(json.loads(dest.read_text()), without_servers())
        self.make("enable-prs")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        self.make("verify-apply")
        for layout in (json.dumps(without_usage()), "{}"):
            dest.write_text(layout)
            self.make("enable-prs", success=False)
            self.assertEqual(dest.read_text(), layout)

    def test_wallpaper_is_opt_in_and_survives_tints_and_later_upgrades(self):
        dest = self.home / LAYOUT
        original = json.dumps(without_prs())
        dest.write_text(original)
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        keys = (self.home / "keys.json").read_bytes()
        self.assertIn(b"Wallpaper", self.make("wallpaper-plan"))
        self.assertEqual(dest.read_text(), original)
        self.make("enable-wallpaper")
        layout = json.loads(dest.read_text())
        self.assertTrue(layout["window_blur"])
        self.assertNotIn("terminal_opacity", layout)
        option = layout["options"]["wallpaper"]
        self.assertEqual(option["default"], "off")
        values = [choice["value"] for choice in option["choices"]]
        self.assertEqual(values, ["off", "3", "6", "10"])
        self.assertEqual(set(option["set"]), set(values) - {"off"})
        self.assertEqual(
            [choice["label"] for choice in option["choices"]],
            ["Off", "Low", "Medium", "High"],
        )
        # The last option wins, so this one must follow Pane gaps.
        self.assertEqual(list(layout["options"])[-1], "wallpaper")
        known = {n["id"] for n in nodes(layout)}
        for shown in option["set"].values():
            self.assertEqual(shown["root"]["terminal_opacity"], 0)
            self.assertLessEqual(set(shown), known)
        # Rounded corners are ignored behind blur; a radius is not.
        for choice in layout["options"]["pane_gaps"]["set"].values():
            pane = choice["main"]["content"]["pane"]
            self.assertEqual((pane["corners"], pane["radius"]), (None, 11))
        self.assertFalse((self.home / "themes").exists())
        self.assertEqual((self.home / "keys.json").read_bytes(), keys)
        self.make("verify-apply")
        self.make("enable-wallpaper")
        (backup,) = (self.home / BACKUPS).iterdir()
        self.assertEqual((backup / LAYOUT).read_text(), original)
        # The tab bar keeps the current theme's tint in the layout.
        layout["colors"] = {"background": "#17191df0"}
        dest.write_text(json.dumps(layout))
        self.make("verify-apply")
        self.make("enable-prs")
        self.assertEqual(json.loads(dest.read_text())["colors"], layout["colors"])
        self.make("verify-apply")

    def test_wallpaper_refreshes_only_the_previous_presets(self):
        dest = self.home / LAYOUT
        dest.write_bytes((ROOT / LAYOUT).read_bytes())
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        self.make("enable-wallpaper")
        layout = json.loads(dest.read_text())
        layout["colors"] = {"background": "#17191df0"}
        expected = json.loads(json.dumps(layout))
        option = layout["options"]["wallpaper"]
        for choice, value in zip(option["choices"][1:], ("6", "10", "15"), strict=True):
            choice["value"] = value
        option["set"]["15"] = option["set"].pop("3")
        original = json.dumps(layout)
        dest.write_text(original)
        self.make("verify-apply")
        self.assertIn(b"3%", self.make("wallpaper-plan"))
        self.assertEqual(dest.read_text(), original)
        self.make("enable-wallpaper")
        self.assertEqual(json.loads(dest.read_text()), expected)
        self.make("enable-wallpaper")
        backups = [p / LAYOUT for p in (self.home / BACKUPS).iterdir()]
        self.assertEqual(len(backups), 2)
        self.assertIn(original, [p.read_text() for p in backups])

        option["set"]["15"]["root"]["terminal_opacity"] = 0.5
        dest.write_text(json.dumps(layout))
        self.make("enable-wallpaper", success=False)
        self.assertEqual(json.loads(dest.read_text()), layout)

    def test_wallpaper_refuses_personal_edits(self):
        dest = self.home / LAYOUT
        for name in MODS:
            shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        base = json.loads((ROOT / LAYOUT).read_text())
        dest.write_text(json.dumps(base))
        self.make("enable-wallpaper")
        ready = json.loads(dest.read_text())
        for layout in (
            {**base, "window_blur": True},
            {**base, "colors": {"background": "#17191df0"}},
            {**ready, "colors": {"accent": "#17191df0"}},
            {**ready, "colors": {"background": "#17191d"}},
        ):
            dest.write_text(json.dumps(layout))
            self.make("enable-wallpaper", success=False)
            self.assertEqual(json.loads(dest.read_text()), layout)

    def test_layout_upgrade_does_not_need_link_hints(self):
        (self.home / LAYOUT).write_text(json.dumps(without_usage()))
        for name in MODS:
            if name not in ("account-usage", "link-hints"):
                shutil.copytree(ROOT / "mods" / name, self.home / "mods" / name)
        self.make("enable-usage")
        self.assertFalse((self.home / "mods/link-hints").exists())
        self.make("verify-apply", success=False)
        self.make("apply")
        self.assertTrue((self.home / "mods/link-hints").is_symlink())
        self.make("verify-apply")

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

    def test_mod_readme_is_not_runtime_but_must_not_be_a_link(self):
        dest = self.home / INBOX
        shutil.copytree(ROOT / INBOX, dest)
        readme = dest / "README.md"
        readme.unlink()
        self.assertEqual(json.loads(self.make("apply-plan"))["unchanged"], 1)
        self.assertIn("up to date", self.make("update-plan").decode())

        readme.write_text("Local notes")
        self.make("apply")
        self.make("verify-apply")
        self.assertIn("up to date", self.make("update").decode())
        self.assertEqual(readme.read_text(), "Local notes")
        self.assertFalse((self.home / BACKUPS).exists())

        readme.unlink()
        readme.symlink_to(self.home / "keys.json")
        self.make("apply-plan", success=False)
        self.make("update-plan", success=False)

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
            set(MODS)
            - {"workspace-changes", "workspace-tabs", "account-usage", "pull-requests"},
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
            # Link Hints opens from a shortcut, not from the layout.
            check = self.assertNotIn if name == "link-hints" else self.assertIn
            check(f'"mod": "{name}"', source)
        self.assertFalse(
            json.loads(source)["options"]["container_discovery"]["default"]
        )
        keys = json.loads((ROOT / "keys.json").read_text())
        self.assertEqual(list(keys), ["layout:workbench"])
        self.assertEqual(
            set(keys["layout:workbench"]),
            {"ctrl-shift-s", "ctrl-shift-i", "ctrl-shift-h"},
        )
