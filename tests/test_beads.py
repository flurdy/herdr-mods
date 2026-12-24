import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
READER = ROOT / "mods/workspace-changes/beads.py"


class Beads(unittest.TestCase):
    def setUp(self):
        scratch = ROOT / ".artifacts"
        scratch.mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=scratch)
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.env = {
            "HOME": str(self.home),
            "PATH": f"{self.home}:{os.environ['PATH']}",
            "BEADS_DIR": "/wrong",
            "BEADS_DOLT_HOST": "wrong",
        }
        self.desk = self.store("desk")
        self.api = self.store("api")
        self.log = self.home / "calls"
        bd = self.home / "bd"
        bd.write_text("""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
with (Path.home() / 'calls').open('a') as log:
    print(json.dumps(args), file=log)
assert not {'BEADS_DIR', 'BEADS_DOLT_HOST'} & os.environ.keys()
assert Path(args[args.index('-C')+1]) == Path.cwd()
assert '--readonly' in args and '--sandbox' in args and '--json' in args
assert 'list' in args or 'blocked' in args
if 'blocked' in args and Path('fail').exists():
    sys.exit('schema version mismatch: private detail')
row = {'id':'a-1','priority':1,'title':'One','description':'private','labels':['web','Run-On:Desk','run-on:laptop']}
if '--include-comments' in args:
    assert '--id=a-1' in args or '--id=b-1' in args
    row.update(issue_type='feature',status='open',created_at='2026-12-18T12:00:00Z',
               acceptance_criteria='Works offline',comment_count=2,comments=[
               {'issue_id':'a-1','author':'Reviewer','created_at':'2026-12-20T10:32:00Z','text':'Looks good'},
               {'issue_id':'a-1','text':'agent-claim:v1 {"session_id":"private runtime metadata"}'+chr(10)+'metadata'}])
    if Path('wrong-comment').exists(): row['comments'][0]['issue_id']='other'
    if Path('omitted').exists(): row.pop('comments')
if Path('bad').exists(): print('{}')
else: print(json.dumps([row]))
""")
        bd.chmod(0o700)

    def store(self, name):
        path = self.home / name
        db = path / ".beads"
        (db / "embeddeddolt").mkdir(parents=True)
        (db / "metadata.json").write_text(
            json.dumps({"backend": "dolt", "dolt_mode": "embedded", "database": "dolt"})
        )
        return path

    def read(self, action, **args):
        return json.loads(
            subprocess.check_output(
                [sys.executable, "-IB", READER, action, json.dumps(args), "5000"],
                env=self.env,
                timeout=8,
            )
        )

    def workspace(self):
        (self.desk / "workspace.json").write_text("{}")
        tool = self.home / ".agents/skills/next/scripts/next-select"
        tool.parent.mkdir(parents=True)
        tool.write_text("""import json, sys
from pathlib import Path
assert sys.argv[1:] == ['stores']
root = Path.cwd()
assert root.name == 'desk'
def row(name, path, **kw):
    return dict(repository=name, directory=str(path), usable='error' not in kw, **kw)
print(json.dumps(dict(workspace=not Path('invalid').exists(), stores=[
    row('workspace', root), row('api', root.parent/'api'),
    row('shared',root,owner='workspace',repository_directory=str(root.parent/'shared')),
    row('broken',root,owner='workspace',error='unexpected .beads store'),
    row('absent',root.parent/'absent',error='missing .beads store')])))
""")

    def test_resolver_owns_members_and_errors_survive_deduplication(self):
        self.workspace()
        view = self.read("stores", folder=str(self.desk), cwd=str(self.api))
        self.assertEqual(view["anchor"], str(self.desk))
        self.assertTrue(view["fixed"])
        self.assertIn("shared", view["projects"])
        self.assertEqual(
            [s["name"] for s in view["stores"]],
            ["workspace", "api", "broken", "absent"],
        )
        self.assertEqual(sum("error" in s for s in view["stores"]), 2)
        self.assertFalse(self.log.exists())
        (self.desk / "invalid").touch()
        self.assertIn(
            "error", self.read("stores", folder=str(self.desk), cwd=str(self.api))
        )

    def test_anchor_is_revalidated_and_not_used_outside_members(self):
        self.workspace()
        view = self.read(
            "stores", folder="", cwd=str(self.api), remembered=str(self.desk)
        )
        self.assertEqual(view["anchor"], str(self.desk))
        other = self.store("other")
        view = self.read("stores", folder="", cwd=str(other), remembered=str(self.desk))
        self.assertEqual(view["stores"], [{"name": "other", "root": str(other)}])

    def test_standalone_anchor_and_quiet_empty_state(self):
        sub = self.api / "sub"
        sub.mkdir()
        view = self.read("stores", folder=str(sub), cwd=str(self.desk))
        self.assertEqual(view["stores"], [{"name": "api", "root": str(self.api)}])
        empty = self.read("stores", folder="", cwd=str(self.home))
        self.assertEqual(empty["stores"], [])
        self.assertFalse(self.log.exists())

    def test_only_readonly_queries_and_no_private_body(self):
        view = self.read("issues", root=str(self.api))
        self.assertEqual(set(view), {"ready", "in_progress", "blocked", "deferred"})
        self.assertNotIn("private", str(view))
        calls = [json.loads(line) for line in self.log.read_text().splitlines()]
        self.assertEqual(len(calls), 4)
        self.assertEqual(sum("blocked" in c for c in calls), 1)
        self.assertEqual(sum("--ready" in c for c in calls), 1)
        self.assertTrue(all("--limit=0" in c for c in calls if "list" in c))

    def test_bd_is_found_when_a_desktop_launcher_leaves_it_off_path(self):
        local = self.home / ".local/bin"
        local.mkdir(parents=True)
        (self.home / "bd").rename(local / "bd")
        self.env["PATH"] = "/usr/bin:/bin"
        self.assertEqual(
            self.read("issues", root=str(self.api))["ready"][0]["id"], "a-1"
        )

    def test_filter_labels_and_exact_detail(self):
        root = str(self.api)
        item = self.read("issues", root=root, projects=["web", "other"])["ready"][0]
        self.assertEqual(item["machines"], ["desk", "laptop"])
        self.assertEqual(item["projects"], ["web"])
        self.assertNotIn("--include-comments", self.log.read_text())
        detail = self.read("detail", root=root, issue="a-1")
        self.assertEqual(detail["description"], "private")
        self.assertEqual(detail["labels"], ["web"])
        self.assertEqual(detail["type"], "feature")
        self.assertEqual(detail["acceptance"], "Works offline")
        self.assertTrue(detail["created"])
        self.assertEqual(detail["comments"][0]["author"], "Reviewer")
        self.assertTrue(detail["comments"][0]["date"])
        self.assertEqual(detail["comments"][0]["text"], "Looks good")
        self.assertNotIn("private runtime", str(detail))
        self.assertIn("--id=a-1", json.loads(self.log.read_text().splitlines()[-1]))
        self.assertIn("error", self.read("detail", root=root, issue="b-1"))
        self.assertIn("error", self.read("detail", root=root, issue="a-1,b-1"))

    def test_comment_boundaries_and_missing_bodies(self):
        (self.api / "wrong-comment").touch()
        self.assertIn("error", self.read("detail", root=str(self.api), issue="a-1"))
        (self.api / "omitted").touch()
        detail = self.read("detail", root=str(self.api), issue="a-1")
        self.assertEqual(detail["commentCount"], 2)
        self.assertEqual(detail["comments"], [])

    def test_no_partial_store_or_raw_errors(self):
        (self.api / "fail").touch()
        view = self.read("issues", root=str(self.api))
        self.assertEqual(set(view), {"error"})
        self.assertIn("schema", view["error"].lower())
        self.assertNotIn("private", str(view))
        (self.api / "bad").touch()
        self.assertIn("error", self.read("issues", root=str(self.api)))

    def test_missing_resolver_or_custom_route_never_falls_back_to_bd(self):
        (self.desk / "workspace.json").write_text("{}")
        self.assertIn(
            "resolver",
            self.read("stores", folder=str(self.desk), cwd=str(self.api))["error"],
        )
        (self.api / ".beads/config.yaml").write_text("dolt.host: remote")
        self.assertIn("error", self.read("issues", root=str(self.api)))
        self.assertFalse(self.log.exists())

    def test_no_redirects_or_remote_routes(self):
        db = self.api / ".beads"
        (db / "redirect").write_text(str(self.desk))
        self.assertIn("error", self.read("issues", root=str(self.api)))
        (db / "redirect").unlink()
        (db / "metadata.json").write_text(
            '{"dolt_mode":"server","dolt_server_host":"remote"}'
        )
        self.assertIn("error", self.read("issues", root=str(self.api)))
        link = self.home / "linked"
        link.mkdir()
        (link / ".beads").symlink_to(self.desk / ".beads")
        self.assertIn("error", self.read("issues", root=str(link)))
        self.assertFalse(self.log.exists())
