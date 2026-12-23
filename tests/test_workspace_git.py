import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
READER = ROOT / "mods/workspace-changes/workspace_git.py"


class WorkspaceGit(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".artifacts"
        scratch.mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.env = {
            "HOME": tmp.name,
            "PATH": os.environ["PATH"],
            "GIT_CONFIG_NOSYSTEM": "1",
        }
        self.root = self.repo("desk")
        self.api = self.repo("api")
        self.web = self.repo("web")
        self.links = self.root / "repos"
        self.links.mkdir()
        for repo in (self.api, self.web):
            (self.links / repo.name).symlink_to("../../" + repo.name)
        self.manifest("api", "web")

    def git(self, cwd, *args):
        return subprocess.check_output(["git", *args], cwd=cwd, env=self.env, timeout=5)

    def repo(self, name):
        path = self.home / name
        path.mkdir()
        self.git(path, "init", "-q", "-b", "main")
        self.git(path, "config", "user.name", "Example")
        self.git(path, "config", "user.email", "test@example.invalid")
        (path / "README.md").write_text(name + "\n")
        self.git(path, "add", "README.md")
        self.git(path, "commit", "-qm", "base")
        return path

    def manifest(self, *names):
        entries = [
            {"name": name, "role": "service", "path": f"repos/{name}"} for name in names
        ]
        (self.root / "workspace.json").write_text(
            json.dumps(
                {
                    "version": 1,
                    "name": "Desk",
                    "repositories": entries,
                    "infrastructure": [],
                }
            )
        )

    def read(self, action, **kwargs):
        raw = subprocess.check_output(
            [sys.executable, "-IB", READER, action, json.dumps(kwargs)],
            env=self.env,
            timeout=8,
        )
        return json.loads(raw)

    def discover(self, **options):
        return self.read(
            "discover", folder=str(self.root), cwd=str(self.web), **options
        )

    def test_workspace_does_not_follow_focus_or_count_aliases(self):
        (self.links / "alias").symlink_to("../../api")
        self.manifest("api", "alias", "web", "missing")
        listing = self.discover()
        self.assertTrue(listing["workspace"])
        rows = listing["repos"]
        self.assertEqual(
            [r["name"] for r in rows], ["desk", "api", "alias", "web", "missing"]
        )
        self.assertEqual(
            [r["root"] for r in rows if "root" in r],
            list(map(str, [self.root, self.api, self.web])),
        )
        self.assertIn("alias", rows[2]["error"].lower())
        self.assertIn("error", rows[4])
        self.assertEqual(self.discover(focused=True)["repos"][0]["root"], str(self.web))
        self.assertFalse(
            self.read("discover", folder=str(self.api), cwd=str(self.web))["workspace"]
        )
        self.manifest("../other")
        self.assertIn("error", self.discover())

    def test_terminal_ancestors_and_linked_siblings_without_a_space_manifest(self):
        launch = self.home / "launch"
        launch.mkdir()
        nested = self.root / "docs" / "notes"
        nested.mkdir(parents=True)

        def discover(cwd, **options):
            return self.read("discover", folder=str(launch), cwd=str(cwd), **options)

        for cwd in (self.root, nested, self.links / "api"):
            with self.subTest(cwd=cwd):
                result = discover(cwd)
                self.assertEqual(result["anchor"], str(self.root))
                self.assertTrue(result["workspace"])
                self.assertEqual(len(result["repos"]), 3)
        anchor = str(self.root)
        (self.web / "src").mkdir()
        linked = discover(self.web / "src", remembered=anchor)
        self.assertEqual(linked["anchor"], anchor)
        self.assertEqual(len(linked["repos"]), 3)
        focused = discover(self.web, remembered=anchor, focused=True)
        self.assertEqual(focused["anchor"], anchor)
        self.assertEqual([r["root"] for r in focused["repos"]], [str(self.web)])
        other = self.repo("web-extra")
        unrelated = discover(other, remembered=anchor)
        self.assertFalse(unrelated["workspace"])
        self.assertEqual(unrelated["repos"][0]["root"], str(other))
        (self.links / "web").unlink()
        self.assertFalse(discover(self.web, remembered=anchor)["workspace"])

    def test_explicit_space_wins_and_bad_nearest_manifest_is_not_skipped(self):
        nested = self.root / "subproject"
        nested.mkdir()
        (nested / "workspace.json").write_text("invalid")
        fixed = self.read("discover", folder=str(self.root), cwd=str(nested))
        self.assertTrue(fixed["fixed"])
        self.assertEqual(fixed["anchor"], str(self.root))
        bad = self.read("discover", folder=str(self.home), cwd=str(nested))
        self.assertIn("error", bad)
        focused = self.read(
            "discover", folder=str(self.home), cwd=str(nested), focused=True
        )
        self.assertEqual(focused["repos"][0]["root"], str(self.root))
        self.assertIn("workspaceError", focused)

    def test_same_filename_two_repos_and_mixed_changes(self):
        _, a, b = self.discover()["repos"]
        (self.api / "README.md").write_text("staged\n")
        self.git(self.api, "add", "README.md")
        (self.api / "README.md").write_text("unstaged\n")
        (self.web / "README.md").write_text("different\n")
        odd = ":(glob)*\n name.txt"
        (self.web / odd).write_text("fresh\n")
        before = (self.api / ".git/index").read_bytes()
        status = self.read("status", repo=a)
        self.assertEqual(status["count"], 1)
        self.assertEqual([f["group"] for f in status["files"]], ["Staged", "Unstaged"])
        self.assertIsNone(status["ahead"])
        for repo, group, path, change in [
            (a, "Staged", "README.md", "+staged"),
            (a, "Unstaged", "README.md", "+unstaged"),
            (b, "Unstaged", "README.md", "+different"),
            (b, "Untracked", odd, "+fresh"),
        ]:
            result = self.read("diff", repo=repo, path=path, group=group)
            self.assertIn(change, result["lines"])
        self.assertEqual((self.api / ".git/index").read_bytes(), before)
        self.assertEqual(self.read("status", repo=a), status)

    def test_clean_ahead_and_alternate_checkout(self):
        a = self.discover()["repos"][1]
        self.git(self.api, "branch", "baseline")
        self.git(self.api, "branch", "--set-upstream-to=baseline")
        (self.api / "README.md").write_text("committed\n")
        self.git(self.api, "commit", "-qm", "change", "--", "README.md")
        alt = self.home / "another tree"
        self.git(self.api, "worktree", "add", "-q", "--detach", str(alt))
        status = self.read("status", repo=a)
        self.assertEqual(
            (status["ahead"], status["behind"], status["count"]), (1, 0, 0)
        )
        (commit,) = self.read("ahead", repo=a)["commits"]
        self.assertEqual(commit["subject"], "change")
        sha = commit["sha"]
        files = self.read("files", repo=a, sha=sha)["files"]
        self.assertEqual(
            files, [{"group": "Committed", "path": "README.md", "mark": "M"}]
        )
        self.assertIn(
            "+committed",
            self.read("diff", repo=a, group="Committed", sha=sha, path="README.md")[
                "lines"
            ],
        )
        rows = self.read("worktrees", repo=a)["repos"]
        alternate = next(r for r in rows if r["root"] == str(alt))
        self.assertEqual(self.read("status", repo=alternate)["branch"], "detached")
        self.git(self.api, "branch", "-D", "baseline")
        self.assertIsNone(self.read("status", repo=a)["ahead"])

    def test_outgoing_commits_keep_individual_patches_even_if_changes_cancel(self):
        a = self.discover()["repos"][1]
        self.git(self.api, "branch", "base")
        self.git(self.api, "branch", "--set-upstream-to=base")
        readme = self.api / "README.md"
        readme.write_text("first\n")
        extra = self.api / "two words.txt"
        extra.write_text("extra\n")
        self.git(self.api, "add", "README.md", extra.name)
        self.git(self.api, "commit", "-qm", "feat: café | initial", "-m", "body")
        readme.write_text("api\n")
        extra.unlink()
        self.git(self.api, "commit", "-qm", "undo", "--", "README.md", extra.name)
        readme.write_text("uncommitted\n")
        result = self.read("ahead", repo=a)
        self.assertFalse(result["limited"])
        undo, first = result["commits"]
        self.assertEqual(
            [undo["subject"], first["subject"]], ["undo", "feat: café | initial"]
        )
        for commit, mark, added in [(first, "A", "+first"), (undo, "D", "+api")]:
            sha = commit["sha"]
            self.assertRegex(sha, r"^[0-9a-f]{40,64}$")
            files = self.read("files", repo=a, sha=sha)["files"]
            self.assertIn(
                {"path": extra.name, "mark": mark, "group": "Committed"}, files
            )
            patch = self.read(
                "diff", repo=a, group="Committed", path="README.md", sha=sha
            )["lines"]
            self.assertIn(added, patch)
            self.assertNotIn("+uncommitted", patch)
        for bad in ("HEAD", "--all", "a" * 39, "a" * 41):
            self.assertIn("error", self.read("files", repo=a, sha=bad))
            self.assertIn(
                "error",
                self.read("diff", repo=a, group="Committed", path="README.md", sha=bad),
            )

    def test_merge_uses_first_parent_and_empty_commits_have_no_files(self):
        a = self.discover()["repos"][1]
        self.git(self.api, "switch", "-qc", "topic")
        (self.api / "new").write_text("feature\n")
        self.git(self.api, "add", "new")
        self.git(self.api, "commit", "-qm", "feature")
        self.git(self.api, "switch", "-q", "main")
        self.git(self.api, "commit", "-qm", "empty", "--allow-empty")
        empty = self.git(self.api, "rev-parse", "HEAD").decode().strip()
        self.assertEqual(self.read("files", repo=a, sha=empty)["files"], [])
        self.git(self.api, "merge", "--no-ff", "-qm", "merge", "topic")
        sha = self.git(self.api, "rev-parse", "HEAD").decode().strip()
        self.assertEqual(
            [f["path"] for f in self.read("files", repo=a, sha=sha)["files"]], ["new"]
        )
        self.assertIn(
            "+feature",
            self.read("diff", repo=a, group="Committed", path="new", sha=sha)["lines"],
        )

    def test_literal_paths_conflicts_and_unborn_head(self):
        a = self.discover()["repos"][1]
        name = ":(glob)*"
        (self.api / name).write_text("literal\n")
        (self.api / "README.md").write_text("not in this diff\n")
        self.git(self.api, "--literal-pathspecs", "add", "--", name, "README.md")
        lines = self.read("diff", repo=a, path=name, group="Staged")["lines"]
        self.assertIn("+literal", lines)
        self.assertNotIn("+not in this diff", lines)
        self.git(self.api, "commit", "-qm", "one")
        self.git(self.api, "switch", "-qc", "other", "HEAD~1")
        (self.api / "README.md").write_text("second version\n")
        self.git(self.api, "commit", "-qm", "two", "--", "README.md")
        with self.assertRaises(subprocess.CalledProcessError):
            self.git(self.api, "merge", "main")
        status = self.read("status", repo=a)
        self.assertEqual(status["conflicts"], 1)
        self.assertIn("Conflict", [f["group"] for f in status["files"]])
        self.assertIn(
            "lines", self.read("diff", repo=a, group="Conflict", path="README.md")
        )
        self.git(self.web, "switch", "-q", "--orphan", "fresh")
        (self.web / "new").write_text("initial\n")
        self.git(self.web, "add", "new")
        b = self.discover()["repos"][2]
        self.assertIn("unborn", self.read("status", repo=b)["branch"])
        self.assertIn(
            "+initial", self.read("diff", repo=b, group="Staged", path="new")["lines"]
        )

    def test_no_redirects_or_unsafe_previews(self):
        a = self.discover()["repos"][1]
        (self.api / "outside").symlink_to(self.web)
        (self.api / "link").symlink_to(self.web / "README.md")
        for path in (
            "outside/README.md",
            "link",
            "../web/README.md",
            ".git/config",
            "README.md",
        ):
            with self.subTest(path=path):
                self.assertIn(
                    "error", self.read("diff", repo=a, path=path, group="Untracked")
                )
        (self.api / "binary").write_bytes(b"a\0b")
        self.assertIn(
            "Binary",
            self.read("diff", repo=a, path="binary", group="Untracked")["error"],
        )
        (self.links / "api").unlink()
        (self.links / "api").symlink_to("../../web")
        self.assertIn("error", self.read("status", repo=a))
        self.assertIn(
            "error", self.read("diff", repo=a, path="README.md", group="Unstaged")
        )
