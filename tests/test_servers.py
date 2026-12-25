import importlib.util
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "mods/project-spaces/servers.py"
spec = importlib.util.spec_from_file_location("servers", SCRIPT)
servers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(servers)


class Servers(unittest.TestCase):
    def test_socket_formats_and_loopback(self):
        data = """LISTEN 0 32 127.0.0.1:3000 0.0.0.0:* users:(("node",pid=12,fd=4))
LISTEN 0 32 [::]:3000 [::]:* users:(("node",pid=12,fd=5))
LISTEN 0 32 192.0.2.1:8080 *:* users:(("java",pid=15,fd=8))
LISTEN 0 32 *:22 *:* uid:1234 ino:43"""
        self.assertEqual(
            servers.parse_ss(data, 1000), ({(12, 3000, True), (15, 8080, False)}, False)
        )
        self.assertEqual(
            servers.parse_lsof("p12\nn*:3000\np15\nn192.0.2.1:8080\n"),
            ({(12, 3000, True), (15, 8080, False)}, False),
        )
        self.assertTrue(
            servers.parse_ss("LISTEN 0 32 *:9000 *:* uid:1000 ino:43", 1000)[1]
        )
        self.assertTrue(servers.parse_ss("bad", 1000)[1])
        self.assertTrue(servers.parse_lsof("p12\nn*:99999")[1])

    def test_session_leader_and_descendants_not_folders_or_foreground_only(self):
        # proc stat: name, parent, session, controlling tty
        tree = {
            10: ("zsh", 1, 10, 40),
            11: ("pi", 10, 10, 40),
            12: ("node", 11, 10, 40),
            13: ("dolt", 11, 10, 40),
            14: ("node", 10, 10, 40),
            15: ("java", 10, 10, 40),
            16: ("claude", 10, 10, 40),
            17: ("codex", 10, 10, 40),
            18: ("node", 10, 10, 40),
            20: ("zsh", 1, 20, 41),
            21: ("vite", 20, 20, 41),
            30: ("node", 1, 30, 0),
        }
        args = {14: b"node\0/example/mcp-server/index.js", 18: b"node\0/bin/pi"}
        with (
            patch.object(servers, "process", side_effect=tree.get),
            patch.object(servers, "command", side_effect=lambda p: args.get(p, b"")),
        ):
            sockets = {(pid, 3000 + pid, True) for pid in tree if pid not in (10, 20)}
            rows, limited = servers.match([11], sockets)
            self.assertFalse(limited)
            self.assertEqual(
                rows,
                [
                    {"terminal": 0, "name": "Node.js", "port": 3012, "local": True},
                    {"terminal": 0, "name": "Java", "port": 3015, "local": True},
                ],
            )
            self.assertEqual(servers.match([20], sockets)[0][0]["name"], "vite")
            self.assertEqual(servers.match([None, 11], sockets)[0][0]["terminal"], 1)
            self.assertEqual(servers.match([None, 30], sockets), ([], True))
            self.assertEqual(servers.match([10, 11], sockets), ([], True))

    def test_main_thread_identifies_vite_without_exposing_arguments(self):
        with (
            patch.object(servers, "process", return_value=("MainThread", 1, 10, 40)),
            patch.object(
                servers,
                "command",
                return_value=b"/bin/node\0/private/node_modules/.bin/vite\0--host\0example",
            ),
        ):
            rows, limited = servers.match([10], {(10, 5173, True)})
        self.assertFalse(limited)
        self.assertEqual(
            rows,
            [
                {
                    "terminal": 0,
                    "name": "Vite",
                    "runtime": "Node.js",
                    "port": 5173,
                    "local": True,
                }
            ],
        )

    def test_runtime_and_launcher_names_are_not_port_guesses(self):
        cases = [
            (
                "node",
                b"node\0--enable-source-maps\0/app/vite/bin/vite.js",
                "Vite",
                "Node.js",
            ),
            ("MainThread", b"node\0/app/next/dist/bin/next\0dev", "Next.js", "Node.js"),
            ("next-server (v1", b"next-server (v15.0.1)", "Next.js", "Node.js"),
            (
                "MainThread",
                b"node\0/app/node_modules/expo/bin/cli\0start",
                "Expo",
                "Node.js",
            ),
            ("node", b"node\0/app/.bin/expo", "Expo", "Node.js"),
            ("java", b"java\0-jar\0/opt/sbt-launch.jar\0run", "sbt", "JVM"),
            ("java", b"java\0scala.tools.nsc.MainGenericRunner\0App", "Scala", "JVM"),
            ("MainThread", b"node\0/private/vite/custom.js\0vite", "Node.js", None),
            ("MainThread", b"node\0/project/mcp-server/index.js", None, None),
            ("MainThread", b"node\0/bin/pi", None, None),
            ("java", b"java\0-jar\0/private/app.jar", "Java", None),
        ]
        for comm, command, name, runtime in cases:
            with (
                self.subTest(comm=comm, name=name),
                patch.object(servers, "process", return_value=(comm, 1, 10, 40)),
                patch.object(servers, "command", return_value=command),
            ):
                rows, _ = servers.match([10], {(10, 5173, True)})
                if name is None:
                    self.assertEqual(rows, [])
                else:
                    self.assertEqual(
                        (rows[0]["name"], rows[0].get("runtime")), (name, runtime)
                    )

    def test_proc_stat_preserves_names_and_matches_by_terminal(self):
        # proc stat names can contain spaces, even closing parentheses.
        with patch.object(
            Path, "read_text", return_value="10 (web) api) S 1 10 10 44 10 0"
        ):
            self.assertEqual(servers.process(10), ("web) api", 1, 10, 44))
            rows, limited = servers.match([10], {(10, 8000, True), (10, 8000, False)})
            self.assertFalse(limited)
            self.assertEqual(len(rows), 1)
            self.assertTrue(rows[0]["local"])

    def test_unavailable_is_not_empty(self):
        with patch.object(servers.subprocess, "run", side_effect=FileNotFoundError):
            self.assertIn("ss", servers.snapshot([1])["error"])
        empty = subprocess.CompletedProcess([], 1, "", "")
        with (
            patch.object(
                servers.subprocess, "run", side_effect=[FileNotFoundError, empty]
            ),
            patch.object(servers, "process", return_value=("sh", 1, 10, 40)),
        ):
            self.assertEqual(servers.snapshot([10]), {"rows": [], "error": None})
        with patch.object(
            servers.subprocess,
            "run",
            return_value=subprocess.CompletedProcess([], 1, "", "permission denied"),
        ):
            self.assertIn("permission", servers.snapshot([10])["error"])
