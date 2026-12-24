import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "mods/account-usage/claude_profile.py"
spec = importlib.util.spec_from_file_location("claude_profile", SCRIPT)
profile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(profile)


class ClaudeProfile(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        env = patch.dict(
            os.environ,
            {
                "HOME": str(self.home),
                "CLAUDE_CONFIG_DIR": "wrong",
                "ANTHROPIC_API_KEY": "unused",
                "CONTAINER_HOST": "wrong",
            },
        )
        env.start()
        self.addCleanup(env.stop)

    def test_personal_profile_requires_existing_private_directory_and_no_links(self):
        directory = self.home / ".claude-profiles" / "sample"
        with patch.object(os, "execve") as launch:
            self.assertEqual(profile.main(["personalHost", "sample"]), 20)
            directory.mkdir(parents=True, mode=0o700)
            directory.chmod(0o755)
            self.assertEqual(profile.main(["personalHost", "sample"]), 20)
            directory.chmod(0o700)
            (directory.parent / "alias").symlink_to(directory)
            self.assertEqual(profile.main(["personalHost", "alias"]), 20)
            (directory / ".credentials.json").symlink_to(self.home / "outside")
            self.assertEqual(profile.main(["personalHost", "sample"]), 20)
            launch.assert_not_called()
            (directory / ".credentials.json").unlink()
            profile.main(["personalHost", "sample"])
            helper, args, env = launch.call_args.args
            self.assertEqual(helper, str(self.home / "bin/claude-quota"))
            self.assertEqual(args, [helper, "--timeout-ms", "10000"])
            self.assertEqual(env["CLAUDE_CONFIG_DIR"], str(directory))
            self.assertNotIn("ANTHROPIC_API_KEY", env)
            self.assertNotIn("CONTAINER_HOST", env)

    def test_host_launcher_passes_only_the_selected_profile_to_a_stub(self):
        directory = self.home / ".claude-profiles" / "sample"
        directory.mkdir(parents=True, mode=0o700)
        helper = self.home / "bin/claude-quota"
        helper.parent.mkdir()
        helper.write_text('#!/bin/sh\nprintf "%s" "$CLAUDE_CONFIG_DIR"\n')
        helper.chmod(0o700)
        run = subprocess.run(
            [sys.executable, "-IB", SCRIPT, "personalHost", "sample"],
            capture_output=True,
            text=True,
            timeout=3,
            check=True,
        )
        self.assertEqual(run.stdout, str(directory))

    def test_invalid_selectors_never_launch(self):
        with (
            patch.object(os, "execve") as launch,
            patch.object(subprocess, "run") as inspect,
        ):
            for args in (
                [],
                ["custom", "sample"],
                ["personalHost", "../other"],
                ["distrobox", "--latest"],
                ["distrobox", "x;echo"],
                ["distrobox", "a", "b"],
            ):
                self.assertNotEqual(profile.main(args), 0)
            launch.assert_not_called()
            inspect.assert_not_called()

    def test_only_exact_running_distrobox_executes_as_user_by_immutable_id(self):
        identity = "a" * 64
        with (
            patch.object(os, "getuid", return_value=1234),
            patch.object(os, "execve") as launch,
            patch.object(subprocess, "run") as inspect,
        ):
            inspect.return_value.returncode = 0
            for state in (
                "sample distrobox exited",
                "sample distrobox paused",
                "other distrobox running",
                "sample unknown running",
                "sample distrobox running extra",
            ):
                inspect.return_value.stdout = f"{identity} {state}\n"
                self.assertNotEqual(profile.main(["distrobox", "sample"]), 0)
            inspect.side_effect = FileNotFoundError()
            self.assertNotEqual(profile.main(["distrobox", "sample"]), 0)
            launch.assert_not_called()
            inspect.side_effect = None
            inspect.return_value.stdout = f"{identity} sample distrobox running\n"
            profile.main(["distrobox", "sample"])
            for call in inspect.call_args_list:
                self.assertIn("inspect", call.args[0])
                self.assertIn("--remote=false", call.args[0])
                self.assertNotIn("CONTAINER_HOST", call.kwargs["env"])
            binary, args, env = launch.call_args.args
            self.assertEqual(binary, "/usr/bin/podman")
            self.assertEqual(
                args[:8],
                [
                    binary,
                    "--remote=false",
                    "exec",
                    "--user",
                    "1234",
                    "--workdir",
                    "/",
                    identity,
                ],
            )
            self.assertNotIn("sample", " ".join(args))
            self.assertNotIn("CLAUDE_CONFIG_DIR", env)
            self.assertNotIn("ANTHROPIC_API_KEY", env)

    def test_in_box_command_refuses_shared_home_and_runs_only_the_box_helper(self):
        helper = self.home / "bin/claude-quota"
        helper.parent.mkdir()
        helper.write_text('#!/bin/sh\nprintf "%s" "$*"\n')
        helper.chmod(0o700)
        env = {"HOME": str(self.home), "PATH": "/usr/bin:/bin"}

        def run():
            return subprocess.run(
                ["/bin/sh", "-c", profile.BOX_COMMAND, "quota", str(os.getuid())],
                env=env,
                check=False,
                capture_output=True,
                text=True,
                timeout=3,
            )

        self.assertNotEqual(run().returncode, 0)
        env["DISTROBOX_HOST_HOME"] = str(self.home)
        self.assertNotEqual(run().returncode, 0)
        env["DISTROBOX_HOST_HOME"] = str(self.home.parent)
        self.assertEqual(run().stdout, "--timeout-ms 10000")
        helper.unlink()
        self.assertNotEqual(run().returncode, 0)
