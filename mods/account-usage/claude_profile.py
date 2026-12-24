"""Launch the fixed quota helper for one explicitly selected local Claude profile."""

import os
import re
import subprocess
import sys
from pathlib import Path

# No caller text is interpolated. Use the box's own custom HOME and installed tools,
# not distrobox-enter (which can start a stopped box and import host variables).
BOX_COMMAND = """
case "$HOME" in /*) ;; *) exit 23 ;; esac
[ -n "$DISTROBOX_HOST_HOME" ] && [ -d "$HOME" ] && [ -d "$DISTROBOX_HOST_HOME" ] || exit 23
[ ! "$HOME" -ef "$DISTROBOX_HOST_HOME" ] || exit 23
[ "$(id -u)" = "$1" ] || exit 21
export PATH="$HOME/.local/bin:$HOME/bin:$PATH"
exec "$HOME/bin/claude-quota" --timeout-ms 10000
"""
PODMAN = "/usr/bin/podman"
BOX_FORMAT = '{{.ID}} {{.Name}} {{index .Config.Labels "manager"}} {{.State.Status}}'


def personal(home, name, env):
    directory = home / ".claude-profiles" / name
    try:
        if (
            directory.parent.is_symlink()
            or directory.is_symlink()
            or not directory.is_dir()
        ):
            return 20
        info = directory.stat()
        if (
            info.st_uid != os.getuid()
            or info.st_mode & 0o077
            or (directory / ".credentials.json").is_symlink()
        ):
            return 20
    except OSError:
        return 20
    helper = str(home / "bin/claude-quota")
    env["CLAUDE_CONFIG_DIR"] = str(directory)
    os.execve(helper, [helper, "--timeout-ms", "10000"], env)


def distrobox(name, env):
    uid = os.getuid()
    if not uid:
        return 21
    podman = [PODMAN, "--remote=false"]
    result = subprocess.run(
        [*podman, "container", "inspect", "--format", BOX_FORMAT, name],
        check=False,
        env=env,
        capture_output=True,
        text=True,
        timeout=3,
    )
    fields = result.stdout.split()
    if (
        result.returncode
        or len(fields) != 4
        or not re.fullmatch("[a-f0-9]{64}", fields[0])
        or fields[1:3] != [name, "distrobox"]
    ):
        return 21
    if fields[3] != "running":
        return 22
    # A name can be reassigned between inspect and exec. Pin this container only.
    os.execve(
        PODMAN,
        [
            *podman,
            "exec",
            "--user",
            str(uid),
            "--workdir",
            "/",
            fields[0],
            "/bin/sh",
            "-c",
            BOX_COMMAND,
            "quota",
            str(uid),
        ],
        env,
    )


def main(args):
    if len(args) != 2 or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}", args[1]):
        return 24
    kind, name = args
    env = {
        key: os.environ[key]
        for key in ("HOME", "PATH", "USER", "LANG", "XDG_RUNTIME_DIR")
        if key in os.environ
    }
    try:
        if kind == "personalHost":
            return personal(Path.home(), name, env)
        if kind == "distrobox":
            return distrobox(name, env)
    except (OSError, subprocess.TimeoutExpired, UnicodeError):
        return 21 if kind == "distrobox" else 127
    return 24


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
