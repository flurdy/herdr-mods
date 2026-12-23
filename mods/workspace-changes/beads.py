"""Read one local Beads snapshot, one resolver or owning store at a time."""

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path


class Unavailable(Exception):
    pass


def query(root, command, deadline):
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise Unavailable("Refresh timed out")
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("BD_", "BEADS_", "GIT_", "DOLT_"))
    }
    env.update(
        BEADS_DOLT_AUTO_START="false",
        GIT_TERMINAL_PROMPT="0",
        GIT_ALLOW_PROTOCOL="",
        GIT_NO_LAZY_FETCH="1",
    )
    result = subprocess.run(
        command,
        check=False,
        cwd=root,
        env=env,
        stdin=subprocess.DEVNULL,
        capture_output=True,
        timeout=min(4, remaining),
    )
    if result.returncode:
        if re.search(
            rb"schema|migrat|upgrade required",
            result.stderr or result.stdout,
            re.IGNORECASE,
        ):
            raise Unavailable("Incompatible Beads schema")
        raise Unavailable("Store unavailable · check bd and local Dolt")
    if len(result.stdout) > 2 * 1024 * 1024:
        raise Unavailable("Beads result exceeds 2 MiB")
    return json.loads(result.stdout)


def workspace(root, deadline):
    # Use the installed resolver, never a program from the Space's checkout.
    resolver = Path.home() / ".agents/skills/next/scripts/next-select"
    if not resolver.is_file():
        raise Unavailable("Workspace needs the next-select store resolver")
    manifest = root / "workspace.json"
    if (
        manifest.is_symlink()
        or not manifest.is_file()
        or manifest.stat().st_size > 1048576
    ):
        raise Unavailable("Cannot validate workspace.json")
    data = query(root, [sys.executable, "-IB", resolver, "stores"], deadline)
    if data["workspace"] is not True or not data["stores"] or len(data["stores"]) > 257:
        raise Unavailable(
            "Cannot validate workspace · check registration and root store"
        )
    stores, members = [], []
    for row in data["stores"]:
        members.append(row.get("repository_directory", row["directory"]))
        name = row["repository"]
        if not row["usable"]:
            stores.append({"name": name, "error": row["error"] or "Store unavailable"})
        elif row.get("owner") != "workspace":
            stores.append({"name": name, "root": row["directory"]})
    return {
        "stores": stores,
        "anchor": str(root),
        "members": members,
        "projects": [s["repository"] for s in data["stores"][1:]],
    }


def locate(path):
    if not path or not Path(path).is_absolute():
        return None
    start = Path(path)
    if not start.is_dir():
        return None
    for parent in (start, *start.parents):
        if os.path.lexists(parent / "workspace.json"):
            return parent.resolve(strict=True), True
        if parent == Path.home() and not (parent / ".git").exists():
            break  # A user's global bd configuration isn't a project store.
        if os.path.lexists(parent / ".beads") or os.path.lexists(parent / ".git"):
            # Check a logical repos/<member> link before resolving the sibling.
            if (
                parent.is_symlink()
                and parent.parent.name == "repos"
                and os.path.lexists(parent.parent.parent / "workspace.json")
            ):
                return parent.parent.parent.resolve(strict=True), True
            return parent.resolve(strict=True), False
    return None


def stores(deadline, folder, cwd, remembered=None):
    launch = locate(folder)
    match = launch or locate(cwd)
    if match and match[1]:
        return {**workspace(match[0], deadline), "fixed": bool(launch)}
    if (
        not launch
        and remembered
        and cwd
        and Path(cwd).is_absolute()
        and Path(cwd).is_dir()
    ):
        root = Path(remembered)
        if (
            root.is_absolute()
            and root.resolve() == root
            and (root / "workspace.json").is_file()
        ):
            view = workspace(root, deadline)
            if any(
                Path(cwd).resolve().is_relative_to(member) for member in view["members"]
            ):
                return view
    if not match or not os.path.lexists(match[0] / ".beads"):
        return {"stores": [], "fixed": bool(launch)}
    root = match[0]
    return {"stores": [{"name": root.name, "root": str(root)}], "fixed": bool(launch)}


def check_local(root):
    db = root / ".beads"
    if (
        not root.is_absolute()
        or root.resolve(strict=True) != root
        or not db.is_dir()
        or db.is_symlink()
        or os.path.lexists(db / "redirect")
    ):
        raise Unavailable("Missing or redirected store")
    metadata = db / "metadata.json"
    if metadata.is_symlink() or not metadata.is_file():
        raise Unavailable("Missing local Beads metadata")
    info = json.loads(metadata.read_bytes())
    mode = info.get("dolt_mode")
    if (
        info.get("backend") != "dolt"
        or mode not in ("embedded", "server")
        or info.get("database") != "dolt"
        or any(k.startswith(("dolt_server_", "dolt_data_dir", "proxied")) for k in info)
    ):
        raise Unavailable("Unsupported or redirected store")
    data = db / ("embeddeddolt" if mode == "embedded" else "dolt")
    if data.is_symlink() or not data.is_dir():
        raise Unavailable("Local Dolt data unavailable")
    # Refuse custom routing rather than guessing where bd would connect.
    config_home = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    for config in (
        db / "config.yaml",
        config_home / "bd/config.yaml",
        Path.home() / ".beads/config.yaml",
    ):
        if config.is_symlink() or (config.exists() and not config.is_file()):
            raise Unavailable("Check local Beads routing")
        if config.is_file():
            for line in config.read_text().splitlines():
                if re.search(
                    r"dolt|proxied|redirect", line.split("#", 1)[0], re.IGNORECASE
                ):
                    raise Unavailable("Check local Beads routing")


def description(deadline, root, issue):
    path = Path(root)
    check_local(path)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", issue):
        raise Unavailable("Unsupported bead ID")
    rows = query(
        path,
        [
            "bd",
            "-C",
            root,
            "--readonly",
            "--sandbox",
            "--json",
            "list",
            "--all",
            "--flat",
            f"--id={issue}",
            "--limit=2",
        ],
        deadline,
    )
    if not isinstance(rows, list) or len(rows) != 1 or rows[0].get("id") != issue:
        raise Unavailable("Bead changed · refresh")
    body = (rows[0].get("description") or "").strip()
    return {"description": body[:4000] + ("…" if len(body) > 4000 else "")}


def issues(deadline, root, projects=()):
    path = Path(root)
    check_local(path)
    result = {}
    for group in ("in_progress", "ready", "blocked", "deferred"):
        args = (
            ["blocked"]
            if group == "blocked"
            else [
                "list",
                "--flat",
                "--brief",
                "--limit=0",
                "--ready" if group == "ready" else f"--status={group}",
            ]
        )
        rows = query(
            path,
            ["bd", "-C", root, "--readonly", "--sandbox", "--json", *args],
            deadline,
        )
        if not isinstance(rows, list):
            raise Unavailable("Invalid Beads response")
        if len(rows) > 500:
            raise Unavailable("Too many beads · limit 500 per group")
        result[group] = []
        for row in rows:
            if not isinstance(row, dict) or not all(
                isinstance(row.get(k), str) and row[k].strip() for k in ("id", "title")
            ):
                raise Unavailable("Invalid Beads row")
            labels = row.get("labels") or []
            machines = {
                label.lower()[7:]
                for label in labels
                if re.fullmatch(
                    r"run-on:[a-z0-9]+(?:-[a-z0-9]+)*", label, re.IGNORECASE
                )
            }
            result[group].append(
                {
                    "id": row["id"],
                    "projects": sorted(set(projects).intersection(labels)),
                    "machines": sorted(machines),
                    "title": row["title"][:300],
                    "priority": int(row["priority"]),
                    "until": str(row.get("defer_until") or "")[:32],
                }
            )
    return result


if __name__ == "__main__":
    try:
        deadline = time.monotonic() + min(7, float(sys.argv[3]) / 1000)
        action = {"stores": stores, "issues": issues, "description": description}[
            sys.argv[1]
        ]
        result = action(deadline, **json.loads(sys.argv[2]))
    except Unavailable as exc:
        result = {"error": str(exc)}
    except subprocess.TimeoutExpired:
        result = {"error": "Beads read timed out"}
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError):
        result = {"error": "Beads unavailable · check bd and local store"}
    print(json.dumps(result, ensure_ascii=False))
