import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.package_changes import export

ROOT = Path(__file__).resolve().parents[1]
MOD = Path("mods/workspace-changes")


class ChangesPackage(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".artifacts"
        scratch.mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)

    def test_export_is_self_contained_and_focused_needs_only_git(self):
        package = export(self.home)
        mod = package / MOD
        self.assertEqual(
            {p.name for p in package.iterdir()}, {"mods", "RECIPE.md", "preview.png"}
        )
        self.assertEqual(list((package / "mods").iterdir()), [mod])
        self.assertEqual(
            {p.name for p in mod.iterdir()},
            {
                "main.js",
                "model.js",
                "mod.json",
                "workspace_git.py",
                "beads.py",
                "bead-view.js",
                "chevron-down.svg",
                "chevron-right.svg",
                "LICENSE",
                "NOTICE",
            },
        )
        for file in mod.iterdir():
            self.assertFalse(file.is_symlink())
            self.assertEqual(file.read_bytes(), (ROOT / MOD / file.name).read_bytes())
        self.assertTrue(
            (package / "preview.png").read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
        )
        self.assertIn(
            "![Workspace Changes](preview.png)", (package / "RECIPE.md").read_text()
        )
        self.assertEqual(json.loads((mod / "mod.json").read_text())["place"], "none")
        self.assertNotEqual(export(self.home), package)
        self.assertTrue(
            (mod / "LICENSE").read_text().startswith(" " * 33 + "Apache License")
        )
        self.assertIn("Herdr App", (mod / "NOTICE").read_text())
        for js in mod.glob("*.js"):
            self.assertNotIn("mods/workspace-chrome/", js.read_text())
        self.assertNotIn("WORKBENCH", os.environ)

        repo = self.home / "atlas"
        repo.mkdir()
        tools = self.home / "bin"
        tools.mkdir()
        (tools / "git").symlink_to(shutil.which("git"))
        env = {
            "HOME": str(self.home),
            "PATH": str(tools),
            "GIT_CONFIG_NOSYSTEM": "1",
        }

        def git(*args):
            subprocess.run(
                ["git", *args],
                cwd=repo,
                env=env,
                check=True,
                timeout=5,
                capture_output=True,
            )

        def query(action, **args):
            raw = subprocess.check_output(
                [
                    sys.executable,
                    "-IB",
                    mod / "workspace_git.py",
                    action,
                    json.dumps(args),
                ],
                env=env,
                cwd=repo,
                timeout=8,
            )
            return json.loads(raw)

        git("init", "-q", "-b", "main")
        git("config", "user.name", "Example")
        git("config", "user.email", "test@example.invalid")
        git("commit", "--allow-empty", "-qm", "base")
        git("branch", "published")
        git("branch", "--set-upstream-to=published")
        file = repo / "map.txt"
        file.write_text("committed\n")
        git("add", "map.txt")
        git("commit", "-qm", "Add map")
        file.write_text("staged\n")
        git("add", "map.txt")
        file.write_text("edited\n")
        (repo / "route.txt").write_text("new\n")
        result = query("discover", folder=str(repo), cwd=str(repo))
        self.assertFalse(result["workspace"])
        (checkout,) = result["repos"]
        status = query("status", repo=checkout)
        self.assertEqual(status["ahead"], 1)
        (commit,) = query("ahead", repo=checkout)["commits"]
        self.assertEqual(commit["subject"], "Add map")
        (committed,) = query("files", repo=checkout, sha=commit["sha"])["files"]
        patches = {}
        for entry in [*status["files"], committed]:
            group = entry["group"]
            diff = query(
                "diff",
                repo=checkout,
                group=group,
                path=entry["path"],
                sha=commit["sha"],
            )
            patches[group] = [line for line in diff["lines"] if line.startswith("+")]
        self.assertEqual(
            patches,
            {
                "Committed": ["+committed"],
                "Staged": ["+staged"],
                "Unstaged": ["+edited"],
                "Untracked": ["+new"],
            },
        )
        (repo / "workspace.json").write_text("{}")
        error = subprocess.check_output(
            [
                sys.executable,
                "-IB",
                mod / "beads.py",
                "stores",
                json.dumps({"folder": str(repo), "cwd": str(repo)}),
                "7000",
            ],
            env=env,
            timeout=8,
        )
        self.assertIn("resolver", json.loads(error)["error"])
        self.assertEqual(
            query("discover", folder=str(repo), cwd=str(repo), focused=True)["repos"],
            [checkout],
        )

    def test_export_refuses_missing_or_redirected_sources(self):
        parent = self.home / "redirect"
        parent.symlink_to(self.home, target_is_directory=True)
        with self.assertRaises(ValueError):
            export(parent)
        with (
            patch("scripts.package_changes.FILES", ("missing-file",)),
            self.assertRaises(ValueError),
        ):
            export(self.home / "new")
        self.assertFalse((self.home / "new").exists())
