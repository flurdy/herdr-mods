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


def tooling(pid, name):
    if TOOLS.search(name.encode()):
        return True
    if name.lower().startswith(("node", "python", "bun", "deno", "java", "uvx", "npx")):
        # Only classify the scoped listener itself, never its parent agent. No argv leaves this process.
        return bool(TOOLS.search(command(pid)))
    return False


def match(foregrounds, sockets):
    info = cache(process)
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
            if (
                index is None
                or not listener
                or (index, port) in seen
                or tooling(pid, listener[0])
            ):
                continue
            rows.append(
                {"terminal": index, "name": listener[0], "port": port, "local": local}
            )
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
