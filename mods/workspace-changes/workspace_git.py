"""Local, read-only Git queries for the Herdr Changes pane (Python 3.10+, POSIX)."""

import json
import os
import re
import selectors
import signal
import stat
import subprocess
import sys
import time
from pathlib import Path

MAX_COMMITS = 100
MAX_FILES = 500
MAX_BYTES = 2 * 1024 * 1024
DEADLINE = float("inf")


def git(root, *args):
    # Herdr caps exec output, but cap the producer as well. Never infer clean from
    # a partial status, and don't let a timed-out Git helper outlive its query.
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(
        GIT_NO_LAZY_FETCH="1",
        GIT_ALLOW_PROTOCOL="",
        GIT_TERMINAL_PROMPT="0",
        LC_ALL="C",
    )
    command = [
        "git",
        "--no-optional-locks",
        "--literal-pathspecs",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "diff.autoRefreshIndex=false",
        "-c",
        "core.hooksPath=/dev/null",
        *args,
    ]
    end = min(DEADLINE, time.monotonic() + 3)
    if time.monotonic() >= end:
        raise ValueError("Refresh timed out")
    with subprocess.Popen(
        command,
        cwd=root,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    ) as proc:
        try:
            data = bytearray()
            with selectors.DefaultSelector() as poll:
                poll.register(proc.stdout, selectors.EVENT_READ)
                while True:
                    remaining = end - time.monotonic()
                    if remaining <= 0 or not poll.select(remaining):
                        raise TimeoutError("Git timed out")
                    chunk = os.read(proc.stdout.fileno(), 65536)
                    if not chunk:
                        break
                    data.extend(chunk)
                    if len(data) > MAX_BYTES:
                        raise ValueError("Git output exceeds 2 MiB")
            if proc.wait(timeout=max(0, end - time.monotonic())):
                raise ValueError(f"Git {args[0]} unavailable")
        finally:
            if proc.poll() is None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
    return data.decode("utf-8")


def identity(path):
    lines = git(
        path,
        "rev-parse",
        "--path-format=absolute",
        "--show-toplevel",
        "--git-common-dir",
    ).splitlines()
    if len(lines) != 2:
        raise ValueError("Ambiguous checkout path")
    return tuple(Path(line).resolve(strict=True) for line in lines)


def target(path, name):
    return {"name": name, "path": str(path), "root": str(path.resolve(strict=True))}


def workspace_rows(root):
    manifest = root / "workspace.json"
    if (
        manifest.is_symlink()
        or not manifest.is_file()
        or manifest.stat().st_size > 1048576
    ):
        raise ValueError("Unsafe or oversized workspace.json")
    doc = json.loads(manifest.read_bytes())
    if (
        not isinstance(doc, dict)
        or doc.get("version") != 1
        or not isinstance(doc.get("name"), str)
        or not doc["name"].strip()
        or not isinstance(doc.get("repositories"), list)
        or len(doc["repositories"]) > 256
    ):
        raise ValueError("Unsupported workspace.json")
    if identity(root)[0] != root:
        raise ValueError("Workspace folder is not a checkout root")
    if (root / "repos").is_symlink():
        raise ValueError("Redirected repos directory")
    rows = [target(root, root.name or str(root))]
    names, seen = set(), {str(root)}
    for item in doc["repositories"]:
        name = item.get("name") if isinstance(item, dict) else None
        if (
            not isinstance(name, str)
            or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name)
            or name in names
            or item.get("path") != f"repos/{name}"
            or item.get("role") not in ("primary", "service")
        ):
            raise ValueError("Invalid registration in workspace.json")
        names.add(name)
        path = root / "repos" / name
        try:
            if not path.is_symlink() or os.path.isabs(os.readlink(path)):
                raise ValueError("Missing or unsafe workspace link")
            row = target(path, name)
            actual = Path(row["root"])
            if row["root"] in seen:
                raise ValueError("Duplicate checkout alias")
            if root in actual.parents or actual in root.parents or not actual.is_dir():
                raise ValueError("Not a separate checkout")
            seen.add(row["root"])
            rows.append(row)
        except (OSError, RuntimeError):
            rows.append({"name": name, "error": "Broken workspace link"})
        except ValueError as exc:
            rows.append({"name": name, "error": str(exc)})
    return rows


def find_workspace(folder, cwd, remembered):
    # A Space launched at a workspace stays pinned, even outside its members.
    if folder and folder.is_absolute() and os.path.lexists(folder / "workspace.json"):
        root = folder.resolve(strict=True)
        return root, workspace_rows(root), True
    if not cwd or not cwd.is_absolute():
        return None

    # Check the logical path before resolving repos/<name> to a physical sibling.
    physical = cwd.resolve(strict=True)
    for start in dict.fromkeys((cwd, physical)):
        for parent in (start, *start.parents):
            if os.path.lexists(parent / "workspace.json"):
                root = parent.resolve(strict=True)
                return root, workspace_rows(root), False

    # A sibling has no ancestor pointing back to its workspace. Revalidate the
    # remembered manifest and membership instead of searching nearby folders.
    if remembered and os.path.lexists(Path(remembered) / "workspace.json"):
        root = Path(remembered).resolve(strict=True)
        if root == Path(remembered):
            rows = workspace_rows(root)
            if any(
                physical.is_relative_to(row["root"]) for row in rows if "root" in row
            ):
                return root, rows, False
    return None


def discover(folder, cwd, focused=False, remembered=None):
    context = {"workspace": False}
    try:
        match = find_workspace(folder and Path(folder), cwd and Path(cwd), remembered)
    except (ValueError, OSError, RuntimeError) as exc:
        message = str(exc) if type(exc) is ValueError else "Cannot read workspace.json"
        if not focused:
            return {"error": message, "workspaceError": message}
        context["workspaceError"] = message
    else:
        if match:
            root, rows, fixed = match
            context = {"workspace": True, "anchor": str(root), "fixed": fixed}
            if not focused:
                return {**context, "repos": rows}

    if not cwd or not Path(cwd).is_absolute():
        return {**context, "error": "No focused folder"}
    try:
        top, _ = identity(cwd)
    except (OSError, ValueError):
        return {**context, "error": "No accessible Git checkout in focus"}
    return {**context, "repos": [target(top, top.name)]}


def checkout(repo):
    root = Path(repo["root"])
    if Path(repo["path"]).resolve(strict=True) != root:
        raise ValueError("Checkout moved · refresh")
    top, common = identity(root)
    if root != top or repo.get("common", str(common)) != str(common):
        raise ValueError("Checkout identity changed · refresh")
    return root, common


def status(root, common):
    raw = git(
        root,
        "status",
        "--porcelain=v2",
        "--branch",
        "--ahead-behind",
        "--no-renames",
        "-z",
        "--untracked-files=all",
    )
    headers, files = {}, []
    count = conflicts = 0
    for entry in raw.split("\0"):
        if not entry or entry.startswith("! "):
            continue
        if entry.startswith("# "):
            key, _, value = entry[2:].partition(" ")
            headers[key] = value
            continue
        count += 1
        if entry.startswith("? "):
            changes = [("Untracked", "?", entry[2:])]
        elif entry.startswith("u "):
            conflicts += 1
            changes = [("Conflict", "!", entry.split(" ", 10)[10])]
        elif entry.startswith("1 "):
            parts = entry.split(" ", 8)
            changes = [
                (group, mark, parts[8])
                for group, mark in zip(("Staged", "Unstaged"), parts[1])
                if mark != "."
            ]
        else:
            raise ValueError("Unrecognized Git status")
        if count <= MAX_FILES:
            files.extend({"group": g, "mark": m, "path": p} for g, m, p in changes)
    branch = headers["branch.head"]
    if branch == "(detached)":
        branch = "detached"
    if headers["branch.oid"] == "(initial)":
        branch += " · unborn"
    ab = re.fullmatch(r"\+(\d+) -(\d+)", headers.get("branch.ab", ""))
    return {
        "common": str(common),
        "branch": branch,
        "upstream": headers.get("branch.upstream"),
        "ahead": int(ab[1]) if ab else None,
        "behind": int(ab[2]) if ab else None,
        "files": files,
        "count": count,
        "conflicts": conflicts,
        "limited": count > MAX_FILES,
    }


def worktrees(root, common):
    rows = []
    for record in git(root, "worktree", "list", "--porcelain", "-z").split("\0\0"):
        if not record:
            continue
        path = Path(record.split("\0", 1)[0].removeprefix("worktree "))
        if not path.is_absolute():
            raise ValueError("Invalid worktree entry")
        try:
            rows.append({**target(path, path.name), "common": str(common)})
        except (OSError, RuntimeError):
            rows.append({"name": path.name, "error": "Worktree unavailable"})
    return {"repos": rows}


DIFF = ("--no-ext-diff", "--no-textconv", "--no-color", "--no-renames")


def ahead(root):
    fields = git(
        root,
        "log",
        "--no-show-signature",
        "--no-notes",
        "--no-color",
        "--no-patch",
        f"--max-count={MAX_COMMITS + 1}",
        "--topo-order",
        "--format=%H%x00%s",
        "-z",
        "@{upstream}..HEAD",
        "--",
    ).split("\0")
    commits = [
        {"sha": sha, "subject": subject[:512] or "(no subject)"}
        for sha, subject in zip(fields[::2], fields[1::2])
    ]
    return {"commits": commits[:MAX_COMMITS], "limited": len(commits) > MAX_COMMITS}


def show_commit(root, sha, *options, paths=()):
    # Pin both reads to the selected object, not the current branch or a row index.
    if not isinstance(sha, str) or not re.fullmatch(
        r"[0-9a-f]{40}(?:[0-9a-f]{24})?", sha
    ):
        raise ValueError("Invalid commit ID")
    return git(
        root,
        "show",
        "--format=",
        "--no-notes",
        "--no-show-signature",
        "--root",
        "--diff-merges=first-parent",
        *DIFF,
        *options,
        f"{sha}^{{commit}}",
        "--",
        *paths,
    )


def commit_files(root, sha):
    fields = show_commit(root, sha, "--name-status", "-z").split("\0")
    files = [
        {"group": "Committed", "mark": mark, "path": path}
        for mark, path in zip(fields[::2], fields[1::2])
    ]
    return {"files": files[:MAX_FILES], "limited": len(files) > MAX_FILES}


def untracked(root, path):
    if (
        git(root, "ls-files", "--others", "--exclude-standard", "-z", "--", path)
        != path + "\0"
    ):
        raise ValueError("Not an untracked file · refresh")
    # Never follow a link, even if someone swaps a directory after the status read.
    fd = os.open(root, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in path.split("/")[:-1]:
            child = os.open(part, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        file = os.open(
            Path(path).name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd
        )
        with os.fdopen(file, "rb") as stream:
            if not stat.S_ISREG(os.fstat(file).st_mode):
                raise ValueError("Not a regular file")
            data = stream.read(MAX_BYTES + 1)
    finally:
        os.close(fd)
    if len(data) > MAX_BYTES:
        raise ValueError("File exceeds 2 MiB")
    if b"\0" in data:
        raise ValueError("Binary file · no text preview")
    return ["+" + line for line in data.decode("utf-8").splitlines()]


def preview(root, group, path, sha=None):
    if any(part in ("", ".", "..", ".git") for part in path.split("/")):
        raise ValueError("Invalid file path")
    if group == "Untracked":
        lines = untracked(root, path)
    else:
        if group == "Committed":
            patch = show_commit(root, sha, "--patch", paths=(path,))
        else:
            ranges = {"Staged": ["--cached"], "Unstaged": [], "Conflict": ["--cc"]}
            patch = git(root, "diff", *DIFF, *ranges[group], "--", path)
        lines = patch.splitlines()
        start = next((i for i, line in enumerate(lines) if line.startswith("@@")), None)
        if start is not None:
            lines = lines[start:]
    shown = []
    budget = 300000
    for line in lines[:1500]:
        if budget <= 0:
            break
        shown.append(line if len(line) <= 4000 else line[:4000] + "… (truncated)")
        budget -= len(shown[-1])
    return {"lines": shown, "limited": len(shown) < len(lines)}


def query(action, params):
    if action == "discover":
        return discover(**params)
    root, common = checkout(params["repo"])
    if action == "status":
        return status(root, common)
    if action == "worktrees":
        return worktrees(root, common)
    if action == "ahead":
        return ahead(root)
    if action == "files":
        return commit_files(root, params["sha"])
    if action == "diff":
        return preview(root, params["group"], params["path"], params.get("sha"))
    raise ValueError("Unsupported query")


if __name__ == "__main__":
    try:
        DEADLINE = time.monotonic() + min(
            7, float(sys.argv[3]) / 1000 if len(sys.argv) > 3 else 7
        )
        result = query(sys.argv[1], json.loads(sys.argv[2]))
    except (TimeoutError, subprocess.TimeoutExpired):
        result = {"error": "Git timed out · refresh"}
    except (OSError, RuntimeError):
        result = {"error": "Checkout, file or Git unavailable · refresh"}
    except (UnicodeError, KeyError, IndexError, TypeError, json.JSONDecodeError):
        result = {"error": "Invalid workspace or unreadable Git output"}
    except ValueError as exc:
        result = {"error": str(exc)}
    print(json.dumps(result))
