"""Linux TCP listeners belonging to the supplied Herdr foreground processes."""

import json
import os
import re
import subprocess
import sys
from functools import cache
from pathlib import Path

LIMITED = "Some terminals or sockets are inaccessible · check permissions"
MISSING = "TCP listeners unavailable · install ss or lsof"
LOCAL = {"*", "::", "0.0.0.0", "127.0.0.1", "::1", "::ffff:127.0.0.1"}
TOOLS = re.compile(
    rb"(?:^|[/\0 @])(?:claude(?:-code)?|codex|pi(?:-coding-agent)?|dolt|mcp|docker-proxy|language-server|gopls|rust-analyzer|tsserver)(?:[./\0 @_-]|$)",
    re.IGNORECASE,
)


def endpoint(value):
    host, _, number = value.rpartition(":")
    if host and number.isdecimal() and 0 < int(number) <= 65535:
        return int(number), host.strip("[]") in LOCAL
    return None


def parse_ss(text, uid):
    sockets = set()
    limited = False
    for line in text.splitlines():
        fields = line.split()
        address = endpoint(fields[3]) if len(fields) >= 5 else None
        if not address:
            limited = True
            continue
        pids = re.findall(r"\bpid=(\d+),", line)
        if not pids and f"uid:{uid}" in fields:
            limited = True
        sockets.update((int(pid), *address) for pid in pids)
    return sockets, limited


def parse_lsof(text):
    sockets = set()
    limited = False
    pid = None
    for line in text.splitlines():
        if line.startswith("p") and line[1:].isdecimal():
            pid = int(line[1:])
        elif line.startswith("n") and pid and (address := endpoint(line[1:])):
            sockets.add((pid, *address))
        else:
            limited = True
    return sockets, limited


def process(pid):
    try:
        raw = Path(f"/proc/{pid}/stat").read_text(errors="replace")
    except (ProcessLookupError, FileNotFoundError):
        return None
    # comm can contain spaces and closing parentheses.
    head, _, tail = raw.rpartition(")")
    fields = tail.split()
    return head.partition("(")[2], int(fields[1]), int(fields[3]), int(fields[4])


def command(pid):
    with Path(f"/proc/{pid}/cmdline").open("rb") as stream:
        return stream.read(4096)


def identify(pid, name):
    """Only inspect scoped listeners. Return display labels, never command arguments."""
    if TOOLS.search(name.encode()):
        return None
    if name.startswith("next-server"):
        return {"name": "Next.js", "runtime": "Node.js"}
    if not name.lower().startswith(
        ("mainthread", "node", "python", "bun", "deno", "java", "uvx", "npx")
    ):
        return {"name": name}

    raw = command(pid)
    if TOOLS.search(raw):
        return None
    executable, *args = raw.rstrip(b"\0").split(b"\0")
    binary = executable.rsplit(b"/", 1)[-1]
    if binary.startswith(b"next-server"):
        return {"name": "Next.js", "runtime": "Node.js"}
    if binary in (b"node", b"nodejs") or name in ("node", "nodejs"):
        # Match the entry point, not a directory or an argument passed to the app.
        script = next((arg for arg in args if not arg.startswith(b"-")), b"")
        launcher = script.rsplit(b"/", 1)[-1]
        if launcher in (b"vite", b"vite.js", b"vite.mjs"):
            return {"name": "Vite", "runtime": "Node.js"}
        if launcher in (b"next", b"next.js"):
            return {"name": "Next.js", "runtime": "Node.js"}
        if launcher == b"expo" or script.endswith(
            (b"/expo/bin/cli", b"/@expo/cli/build/bin/cli")
        ):
            return {"name": "Expo", "runtime": "Node.js"}
        return {"name": "Node.js"}
    if binary == b"java" or name == "java":
        if any(arg.startswith((b"scala.tools.", b"dotty.tools.")) for arg in args):
            return {"name": "Scala", "runtime": "JVM"}
        if any(
            re.fullmatch(rb"(?:.*/)?sbt-launch(?:-[\d.]+)?\.jar", arg) for arg in args
        ):
            return {"name": "sbt", "runtime": "JVM"}
        return {"name": "Java"}
    return {"name": name if name != "MainThread" else "Unknown server"}


def match(foregrounds, sockets):
    info = cache(process)
    identity = cache(identify)
    # A foreground job may be a sibling of a background server. Start at
    # the controlling terminal's session leader, then require actual ancestry.
    roots = {}
    limited = False
    for index, pid in enumerate(foregrounds):
        try:
            front = info(pid) if pid else None
            root = info(front[2]) if front and front[2] > 1 and front[3] else None
            if not root or root[2:] != front[2:]:
                limited = True
                continue
            sid = front[2]
            if sid in roots:
                roots[sid] = None
                limited = True
            else:
                roots[sid] = index
        except PermissionError:
            limited = True
    rows = []
    seen = set()
    # Prefer loopback-capable bindings if one process listens on multiple addresses.
    for pid, port, local in sorted(sockets, key=lambda s: (s[0], s[1], not s[2])):
        try:
            listener = info(pid)
            current = pid
            visited = set()
            while current > 1 and current not in roots and current not in visited:
                visited.add(current)
                node = info(current)
                current = node[1] if node else 0
            index = roots.get(current)
            if index is None or not listener or (index, port) in seen:
                continue
            labels = identity(pid, listener[0])
            if not labels:
                continue
            rows.append({"terminal": index, **labels, "port": port, "local": local})
            seen.add((index, port))
        except (ProcessLookupError, FileNotFoundError):
            continue
        except PermissionError:
            limited = True
    return rows, limited


def snapshot(foregrounds):
    if not foregrounds:
        return {"rows": [], "error": None}
    if not sys.platform.startswith("linux"):
        return {"rows": [], "error": "Terminal discovery requires Linux /proc"}
    uid = os.getuid()
    for args in (
        ["ss", "-H", "-ltnpe"],
        ["lsof", "-nP", "-a", "-u", str(uid), "-iTCP", "-sTCP:LISTEN", "-Fpn"],
    ):
        try:
            result = subprocess.run(
                args,
                check=False,
                capture_output=True,
                text=True,
                errors="replace",
                timeout=3,
            )
        except FileNotFoundError:
            continue
        except (OSError, subprocess.TimeoutExpired):
            return {"rows": [], "error": LIMITED}
        if args[0] == "ss":
            if result.returncode:
                return {"rows": [], "error": LIMITED}
            sockets, partial = parse_ss(result.stdout, uid)
        else:
            # lsof exits 1 without diagnostics when no socket matched.
            sockets, partial = parse_lsof(result.stdout)
            partial |= result.returncode != 0 and (
                result.returncode != 1 or bool(result.stdout)
            )
        rows, limited = match(foregrounds, sockets)
        return {
            "rows": rows,
            "error": LIMITED if partial or limited or result.stderr else None,
        }
    return {"rows": [], "error": MISSING}


if __name__ == "__main__":
    print(json.dumps(snapshot(json.loads(sys.argv[1]))))
