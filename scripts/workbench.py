"""One-time, offline migration of Herdr's personal layout and its saved choices."""

import json
import os
import socket
import stat
import sys
import tempfile
from pathlib import Path

from .install import BACKUPS, LAYOUT, LEGACY, ROOT, app_folders, upgraded_layout

STATE = LEGACY.parent / ".state"
CLICKS = STATE / LEGACY.name
NEW_CLICKS = STATE / LAYOUT.name
SETTINGS, KEYS, SHARED = map(Path, ("settings.json", "keys.json", "shared.json"))


def require_closed(home):
    endpoint = home / "herdr-app.sock"
    if not os.path.lexists(endpoint):
        return
    if not stat.S_ISSOCK(endpoint.lstat().st_mode):
        raise ValueError("Unexpected Herdr socket path")
    with socket.socket(socket.AF_UNIX) as probe:
        probe.settimeout(1)
        try:
            probe.connect(str(endpoint))
        except ConnectionRefusedError:  # Leftover socket after the app exited.
            return
    raise ValueError("Quit Herdr App before migrating; leave herdr-core running")


def read(path):
    """Bytes for regular files; tolerate only installer-owned layout links."""
    if path.is_symlink():
        relative = Path(path.parent.name) / path.name
        if relative in (LEGACY, LAYOUT) and path.readlink() == ROOT / relative:
            return ROOT / relative
        raise ValueError(f"Unexpected link: {path}")
    if not path.exists():
        return None
    if not path.is_file():
        raise ValueError(f"Expected a regular file: {path}")
    return path.read_bytes()


def document(data):
    def unique(pairs):
        if len(pairs) != len(dict(pairs)):
            raise ValueError("Duplicate JSON key")
        return dict(pairs)

    value = json.loads(data, object_pairs_hook=unique)
    if not isinstance(value, dict):
        raise TypeError("Expected a JSON object")
    return value


def encode(value):
    return (
        json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    ).encode()


def move(obj, old, new):
    if not isinstance(obj, dict) or new in obj:
        raise ValueError(f"Invalid or occupied destination: {new}")
    if old in obj:
        obj[new] = obj.pop(old)


def rename_choices(path, value):
    if path == SETTINGS:
        move(value.get("layouts", {}), LEGACY.stem, LAYOUT.stem)
    elif path == KEYS:
        move(value, f"layout:{LEGACY.stem}", f"layout:{LAYOUT.stem}")
    else:
        for name in ("sidebar.width", "project-spaces.split"):
            old, new = (
                json.dumps([name, p.stem], separators=(",", ":"))
                for p in (LEGACY, LAYOUT)
            )
            move(value, old, new)
        if value.get("layout") == LAYOUT.stem:
            raise ValueError("Workbench already selected")
        if value.get("layout") == LEGACY.stem:
            value["layout"] = LAYOUT.stem


def snapshot(home):
    app_folders(home)
    for directory in (home / STATE, home / BACKUPS):
        if directory.is_symlink() or (directory.exists() and not directory.is_dir()):
            raise ValueError(f"Expected a real directory: {directory}")
    return {
        p: read(home / p)
        for p in (LEGACY, LAYOUT, CLICKS, NEW_CLICKS, SETTINGS, KEYS, SHARED)
    }


def changes(before):
    if before[LAYOUT] is not None or before[NEW_CLICKS] is not None:
        raise ValueError("Workbench layout or saved state already exists")
    original = before[LEGACY]
    if original is None:
        raise ValueError("No previous layout to migrate")
    if original == ROOT / LEGACY:
        result = {LAYOUT: ROOT / LAYOUT}
    else:
        layout = document(original)
        if "title" in layout and layout["title"] != "Workbench":
            raise ValueError("Review the custom layout title before migration")
        layout["title"] = "Workbench"
        result = {LAYOUT: encode(layout)}
        upgraded_layout(result[LAYOUT])  # Validate; never apply a feature upgrade here.
    if before[CLICKS] is not None:
        document(before[CLICKS])
        # Herdr owns the contents, including its file snapshot.
        result[NEW_CLICKS] = before[CLICKS]
    for path in (SETTINGS, KEYS, SHARED):
        if before[path] is not None:
            value = document(before[path])
            original = encode(value)
            rename_choices(path, value)
            updated = encode(value)
            if updated != original:
                result[path] = updated
    if before[CLICKS] is not None:
        result[CLICKS] = None
    # Retire the old layout only after moving the active selection.
    result[LEGACY] = None
    return result


def put(path, data, mode, *, create=False):
    if data is None:
        path.unlink()
    elif isinstance(data, Path):
        path.symlink_to(data)
    else:
        with tempfile.TemporaryDirectory(
            dir=path.parent, prefix=".workbench-"
        ) as scratch:
            staged = Path(scratch) / "new"
            staged.write_bytes(data)
            staged.chmod(mode)
            if create:
                os.link(staged, path)
            else:
                staged.replace(path)


def migrate(home, write):
    before = snapshot(home)
    updates = changes(before)
    print(f"Back up originals under {home / BACKUPS}; quit Herdr App before applying.")
    if before[SHARED] and document(before[SHARED]).get("layout") == LEGACY.stem:
        print("Change the saved active layout to Workbench")
    for path, data in updates.items():
        verb = (
            "retire" if data is None else "create" if before[path] is None else "update"
        )
        print(verb, path)
    if not write:
        return
    require_closed(home)
    backups = home / BACKUPS
    backups.mkdir(mode=0o700, exist_ok=True)
    backup = Path(tempfile.mkdtemp(dir=backups, prefix="workbench-"))
    print(f"Backup: {backup}")
    modes = {LAYOUT: 0o600}
    for path in updates:
        data = before[path]
        if data is not None:
            modes[path] = (home / path).lstat().st_mode & 0o777
            (backup / path).parent.mkdir(parents=True, exist_ok=True)
            put(backup / path, data, modes[path], create=True)
            if read(backup / path) != data:
                raise ValueError(f"Backup verification failed: {path}")
    modes[NEW_CLICKS] = modes.get(CLICKS, 0o600)
    require_closed(home)
    if snapshot(home) != before:
        raise ValueError("Installation changed during backup; nothing migrated")
    done = []
    try:
        for path, data in updates.items():
            if read(home / path) != before[path]:
                raise ValueError(f"Changed during migration: {path}")
            put(home / path, data, modes.get(path, 0o600), create=before[path] is None)
            done.append(path)
        if snapshot(home) != {**before, **updates}:
            raise ValueError("Migration verification failed")
    except (OSError, ValueError, KeyboardInterrupt):
        for path in reversed(done):
            try:
                if read(home / path) != updates[path]:
                    raise ValueError("Concurrent change")
                put(
                    home / path,
                    before[path],
                    modes.get(path, 0o600),
                    create=updates[path] is None,
                )
            except (OSError, ValueError):
                print(
                    f"Review {path} against {backup} before restarting", file=sys.stderr
                )
        raise
    print("Workbench migration verified. Layout selection preserved.")


if __name__ == "__main__":
    try:
        home = Path(os.environ.get("HERDR_APP_HOME", Path.home() / ".config/herdr-app"))
        migrate(home, write=sys.argv[1:] == ["migrate-workbench"])
    except (ValueError, OSError, AttributeError, TypeError, KeyError) as error:
        sys.exit(str(error))
