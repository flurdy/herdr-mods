import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
READER = ROOT / "mods/pull-requests/prs.py"

# Every stand-in logs its call; replies come from files, so a test sets only what it needs.
STUB = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
home, name = Path(os.environ['HOME']), Path(sys.argv[0]).name
with (home / 'calls').open('a') as log:
    print(json.dumps([name, *sys.argv[1:], str(Path.cwd())]), file=log)
key = name + ('-' + sys.argv[sys.argv.index('--host') + 1] if '--scope' in sys.argv else '')
key += '-' + sys.argv[sys.argv.index('--hostname') + 1] if '--hostname' in sys.argv else ''
reply = json.loads((home / 'replies' / key).read_text())
sys.stdout.write(reply['out'] if isinstance(reply['out'], str) else json.dumps(reply['out']))
sys.stderr.write(reply.get('err', ''))
sys.exit(reply.get('code', 0))
"""
REPOS = [
    {"host": "github.com", "repo": "acme/api"},
    {"host": "github.com", "repo": "acme/web"},
]
DETAILS = {
    "number": 7, "isDraft": False, "branch": "fix", "checksState": "SUCCESS", "reviewDecision": None,
    "approvers": [], "reviewRequestCount": 0, "unresolvedThreads": 2, "mergeable": "MERGEABLE",
    "mergeState": "CLEAN", "behindBy": None,
}  # fmt: skip


def viewer(*nodes, total=None, **repos):
    prs = [
        {"number": n, "title": t, "isDraft": False, "repository": {"nameWithOwner": r}}
        for n, t, r in nodes
    ]
    repos = repos or {"r0": "acme/api", "r1": "acme/web"}
    return {
        "data": {
            "viewer": {"pullRequests": {"totalCount": total or len(prs), "nodes": prs}},
            **{k: v and {"nameWithOwner": v} for k, v in repos.items()},
        }
    }


class PullRequests(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".artifacts"
        scratch.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.bin = self.home / "bin"
        self.scripts = self.home / ".agents/skills/pr-status/scripts"
        self.members = self.home / ".agents/skills/wrap-up/scripts/multirepo.sh"
        self.work = self.home / "work"
        for folder in (
            self.bin,
            self.scripts,
            self.members.parent,
            self.work,
            self.home / "replies",
        ):
            folder.mkdir(parents=True)
        for path in (
            self.bin / "gh",
            self.scripts / "gh-pr-details.sh",
            self.scripts / "gh-pr-review-requests.py",
            self.scripts / "gh-pr-checkout.py",
            self.members,
        ):
            path.write_text(STUB)
            path.chmod(0o700)
        (self.scripts / "github_remote.py").write_text(
            "def known_github_hosts():\n    return {'github.com', 'git.example.com'}\n"
        )

    def reply(self, name, out, code=0, err=""):
        (self.home / "replies" / name).write_text(
            json.dumps({"out": out, "code": code, "err": err})
        )

    def read(self, action, path=None, **args):
        result = subprocess.run(
            [sys.executable, "-IB", READER, action, json.dumps(args), "8000"],
            env={"HOME": str(self.home), "PATH": path or f"{self.bin}:{os.environ['PATH']}", "GIT_DIR": "/wrong"},
            capture_output=True, text=True, timeout=15, check=True,
        )  # fmt: skip
        return json.loads(result.stdout)

    def mine(self, repos=None, **kw):
        return self.read("mine", root=str(self.work), repos=repos or REPOS, **kw)

    def calls(self):
        log = self.home / "calls"
        return (
            [json.loads(line) for line in log.read_text().splitlines()]
            if log.exists()
            else []
        )

    def test_scope_prefers_the_space_folder_and_never_calls_github(self):
        self.reply(
            "multirepo.sh",
            f"---MARKER---\nworkspace\n---ROOT---\n{self.work}\n---REPOS---\n",
        )
        self.reply(
            "gh-pr-checkout.py-github.com", {"repositories": ["acme/api"], "errors": []}
        )
        self.reply(
            "gh-pr-checkout.py-git.example.com",
            {"repositories": ["team/app"], "errors": [{"message": "/private"}]},
        )
        result = self.read("scope", folder=str(self.work), cwd=str(self.home))
        self.assertEqual(
            result,
            {
                "root": str(self.work), "name": "work", "fixed": True,
                "repos": [{"host": "git.example.com", "repo": "team/app"}, {"host": "github.com", "repo": "acme/api"}],
                "problems": ["Some workspace repositories could not be read"],
            },
        )  # fmt: skip
        self.assertFalse(self.read("scope", folder="", cwd=str(self.work))["fixed"])
        self.assertNotIn("gh", [call[0] for call in self.calls()])

    def test_scope_without_a_repository(self):
        self.reply("multirepo.sh", "---MARKER---\nnone\n---ROOT---\n---REPOS---\n")
        with tempfile.TemporaryDirectory() as outside:
            self.assertEqual(self.read("scope", folder="", cwd=outside)["repos"], [])

    def test_mine_keeps_workspace_prs_and_follows_renames(self):
        self.reply(
            "gh-github.com",
            viewer(
                (7, "Mine", "Acme/new-api"),
                (1, "Elsewhere", "other/thing"),
                r0="Acme/new-api",
                r1="acme/web",
            ),
        )
        self.reply("gh-pr-details.sh", [DETAILS])
        result = self.mine()
        self.assertEqual(result["problems"], [])
        (row,) = result["rows"]
        self.assertEqual(
            (row["repo"], row["number"], row["title"]), ("Acme/new-api", 7, "Mine")
        )
        self.assertEqual(row["url"], "https://github.com/Acme/new-api/pull/7")
        self.assertEqual(
            (row["known"], row["threads"], row["requested"], row["behind"]),
            (True, 2, 0, None),
        )
        details = [call for call in self.calls() if call[0] == "gh-pr-details.sh"]
        self.assertEqual(
            details[0][1:6], ["--host", "github.com", "Acme", "new-api", "7"]
        )

    def test_mine_reports_partial_results(self):
        data = viewer((7, "Mine", "acme/api"), total=130, r0="acme/api", r1=None)
        data["errors"] = [
            {"path": ["r1"], "type": "NOT_FOUND"},
            {"path": ["viewer", "pullRequests"], "type": "FORBIDDEN"},
        ]
        self.reply("gh-github.com", data, code=1, err="gh: private detail")
        self.reply("gh-pr-details.sh", "", code=1, err="private detail")
        result = self.mine()
        self.assertFalse(result["rows"][0]["known"])
        text = "\n".join(result["problems"])
        for part in (
            "acme/web could not be read",
            "organisation sign-in",
            "100 most recently",
            "Status of acme/api",
        ):
            self.assertIn(part, text)
        self.assertNotIn("private", json.dumps(result))

    def test_one_failed_host_does_not_hide_the_other(self):
        repos = [REPOS[0], {"host": "git.example.com", "repo": "team/app"}]
        self.reply("gh-github.com", viewer((7, "Mine", "acme/api"), r0="acme/api"))
        self.reply("gh-git.example.com", "", code=1, err="dial tcp: no such host")
        self.reply("gh-pr-details.sh", [DETAILS])
        result = self.mine(repos)
        self.assertEqual(len(result["rows"]), 1)
        self.assertEqual(
            result["problems"],
            ["git.example.com: GitHub unreachable · check your network or VPN"],
        )

    def test_failures_are_named_without_raw_output(self):
        cases = {
            "To get started with GitHub CLI, please run:  gh auth login secret": "Not signed in",
            "HTTP 403: API rate limit exceeded for secret": "rate limit",
            "error connecting to api.github.com secret": "unreachable",
            "something else secret": "request failed",
        }
        for err, expected in cases.items():
            with self.subTest(err=err):
                self.reply("gh-github.com", "", code=1, err=err)
                error = self.mine()["error"]
                self.assertIn(expected, error)
                self.assertNotIn("secret", error)
                self.reply(
                    "gh-pr-review-requests.py",
                    {"schemaVersion": 2, "status": "failed", "errors": [{"kind": "x", "message": err}]}, code=1,
                )  # fmt: skip
                self.assertIn(
                    expected,
                    self.read("requests", root=str(self.work), repos=REPOS)["error"],
                )

    def test_missing_tools_are_named(self):
        spec = importlib.util.spec_from_file_location("prs", READER)
        prs = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(prs)
        for missing, expected in (("gh", "(gh)"), ("jq", "jq")):
            with (
                patch.object(
                    prs.shutil, "which", lambda name, absent=missing: name != absent
                ),
                self.assertRaisesRegex(prs.Unavailable, re.escape(expected)),
            ):
                prs.need_tools("gh", "jq")
        (self.scripts / "gh-pr-details.sh").unlink()
        self.assertIn("agent-skills", self.mine()["error"])
        self.members.unlink()
        self.assertIn(
            "agent-skills", self.read("scope", folder="", cwd=str(self.work))["error"]
        )

    def test_tools_are_found_when_a_desktop_launcher_leaves_them_off_path(self):
        local = self.home / ".local/bin"
        local.parent.mkdir()
        self.bin.rename(local)
        self.reply("gh-github.com", viewer((7, "Mine", "acme/api")))
        self.reply("gh-pr-details.sh", [DETAILS])
        result = self.mine(path="/usr/bin:/bin")
        self.assertEqual(len(result.get("rows", [])), 1, result)

    def test_unsafe_repository_names_never_reach_a_command(self):
        for repo in ("a/b;c", "a/b/c", "a b/c", "a"):
            self.assertIn("error", self.mine([{"host": "github.com", "repo": repo}]))
        self.assertIn("error", self.mine([{"host": "--x", "repo": "a/b"}]))
        self.assertEqual(self.calls(), [])

    def test_requests_are_limited_to_the_workspace(self):
        item = {
            "repository": "acme/api", "number": 3, "title": "Please look", "isDraft": False, "author": "sam", "state": "OPEN",
            "available": True, "requestSource": "team", "reRequestCount": 1, "checksState": None, "mergeState": "DIRTY",
        }  # fmt: skip
        stale = {
            **item,
            "number": 4,
            "available": False,
            "requestSource": "direct",
            "reRequestCount": 0,
        }
        self.reply(
            "gh-pr-review-requests.py",
            {
                "schemaVersion": 2, "status": "partial", "errors": [], "failedRepositories": ["acme/web"],
                "requests": [item, stale, {**item, "repository": "other/thing"}],
            },
        )  # fmt: skip
        result = self.read("requests", root=str(self.work), repos=REPOS)
        self.assertEqual([r["number"] for r in result["rows"]], [3, 4])
        first, second = result["rows"]
        self.assertEqual(
            (first["team"], first["again"], first["ci"], first["merge"]),
            (True, True, None, "DIRTY"),
        )
        self.assertEqual((second["available"], second["team"]), (False, False))
        self.assertEqual(result["problems"], ["acme/web could not be read"])
        self.assertEqual(self.calls()[0][-1], str(self.work))
        self.reply(
            "gh-pr-review-requests.py", {"schemaVersion": 3, "status": "complete"}
        )
        self.assertIn(
            "Unsupported",
            self.read("requests", root=str(self.work), repos=REPOS)["error"],
        )


if __name__ == "__main__":
    unittest.main()
