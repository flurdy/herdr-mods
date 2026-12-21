"""Link missing Herdr mods and refresh standalone mod copies, keeping backups."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODS = ("project-spaces", "t3-inbox", "huntaway-inbox")
LAYOUT = Path("layouts/inbox-trial.json")
GENERATED = {"gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}
BACKUPS = ".herdr-mods-backup"


def matching_layout(path):
    # The original local layout was cloned via main-spaces and seeded once.
    # Neither the intermediate clone nor the seed is required on a fresh host.
    current = json.loads(path.read_text())
    if current.get("cloned_from", {}).get("name") == "main-spaces":
        current["cloned_from"]["name"] = "main"

    def strip_seed(node):
        content = node.get("content", {})
        if content.get("mod") == "project-spaces":
            content.get("props", {}).pop("initialProject", None)
        for child in node.get("children", []):
            strip_seed(child)

    strip_seed(current)
    return current == json.loads((ROOT / LAYOUT).read_text())


def runtime_files(directory):
    files = {}
    for path in directory.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"Unexpected nested link: {path}")
        if (
            path.is_dir()
            or path.name in GENERATED
            or path.name in {"check-kit.js", "check-inbox.cjs", "bookmarks.test.mjs"}
        ):
            continue
        if not path.is_file():
            raise ValueError(f"Not a regular file: {path}")
        files[path.relative_to(directory)] = path.read_bytes()
    return files


def app_folders(home):
    if not home.is_absolute() or home == Path("/") or home.resolve() != home:
        raise ValueError("HERDR_APP_HOME must be an absolute canonical directory")
    folders = [home / "mods", home / "layouts"]
    for folder in folders:
        if not folder.is_dir() or folder.is_symlink():
            raise ValueError(
                f"Expected a real directory at {folder}; start Herdr first"
            )
    return folders


def plan(home):
    folders = app_folders(home)
    operations = []
    paths = [Path("mods") / name for name in MODS] + [LAYOUT]
    for relative in paths:
        source, dest = ROOT / relative, home / relative
        if source.resolve() != source or not source.exists():
            raise ValueError(f"Invalid source: {source}")
        if dest.is_symlink():
            if os.readlink(dest) == str(source):
                continue
        elif not dest.exists():
            operations.append(
                {"action": "create", "path": str(dest), "target": str(source)}
            )
            continue
        elif relative == LAYOUT:
            if dest.is_file() and matching_layout(dest):
                continue
        elif dest.is_dir() and runtime_files(dest) == runtime_files(source):
            continue
        raise ValueError(
            f"Refusing to overwrite a different file, directory or link: {dest}"
            " (preview a refresh of standalone mod copies with make update-plan)"
        )
    return {
        "schemaVersion": "apply-plan/v1",
        "installer": "herdr-mods",
        "destinations": [{"path": str(folder), "exists": True} for folder in folders],
        "operations": operations,
        "unchanged": len(paths) - len(operations),
    }


def stale(home):
    """What differs in standalone mod copies. Linked and missing mods belong to apply."""
    changes = []
    for name in MODS:
        relative = Path("mods") / name
        source, dest = ROOT / relative, home / relative
        if dest.is_symlink():
            if os.readlink(dest) != str(source):
                raise ValueError(f"Refusing to update through a foreign link: {dest}")
            continue
        if not dest.exists():
            continue
        if not dest.is_dir():
            raise ValueError(f"Not a mod directory: {dest}")
        new, old = runtime_files(source), runtime_files(dest)
        # The entry module goes last, so Herdr reloads it against its new imports.
        for path in sorted(
            new.keys() | old.keys(), key=lambda p: (p.name == "main.js", p)
        ):
            if new.get(path) != old.get(path):
                action = (
                    "add" if path not in old else "replace" if path in new else "remove"
                )
                changes.append((action, relative / path))
    return changes


def update(home, write):
    app_folders(home)
    changes = stale(home)
    if not changes:
        print("Standalone mod copies are up to date; nothing changed.")
        return
    for action, path in changes:
        print(f"{action} {path}")
    if not write:
        print(f"{len(changes)} file(s) would change. Apply with make update.")
        return
    backup = home / BACKUPS / time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    backup.mkdir(parents=True)
    for action, path in changes:
        if action != "add":
            (backup / path).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(home / path, backup / path)
    for action, path in changes:
        dest = home / path
        if action == "remove":
            dest.unlink()
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        # Herdr ignores hidden files, so it only reloads on the finished rename.
        partial = dest.with_name(f".{dest.name}.new")
        shutil.copyfile(ROOT / path, partial)
        os.replace(partial, dest)
    if stale(home):
        raise ValueError(f"Update did not settle; previous files are in {backup}")
    print(f"Updated {len(changes)} file(s). Previous versions: {backup}")


def check():
    scratch = ROOT / ".artifacts"
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        home = Path(tmp)
        for name in MODS:
            mod = home / "mods" / name
            shutil.copytree(
                ROOT / "mods" / name, mod, ignore=shutil.ignore_patterns(*GENERATED)
            )
            subprocess.run(
                ["herdr-app", "check", mod],
                check=True,
                timeout=30,
                cwd=home,
                env={**os.environ, "HERDR_APP_HOME": tmp},
            )


def main(action):
    if action == "check":
        check()
        return
    home = Path(os.environ.get("HERDR_APP_HOME", Path.home() / ".config/herdr-app"))
    if action in ("update-plan", "update"):
        update(home, write=action == "update")
        return
    document = plan(home)
    data = (json.dumps(document, sort_keys=True) + "\n").encode()
    if action == "apply-plan":
        sys.stdout.buffer.write(data)
        return
    if action == "apply":
        expected = os.environ.get("EXPECT_PLAN_SHA256")
        if expected is not None and expected != hashlib.sha256(data).hexdigest():
            raise ValueError("Plan changed; nothing applied")
        for operation in document["operations"]:
            path = Path(operation["path"])
            path.symlink_to(operation["target"])
            print(f"Linked {path}")
    elif action != "verify-apply":
        raise ValueError(f"Unknown action: {action}")
    if plan(home)["operations"]:
        raise ValueError("Missing mods or layout; preview with make apply-plan")
    print("Verified three mods and inbox-trial. Layout selection and keys unchanged.")


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except (
        OSError,
        ValueError,
        AttributeError,
        TypeError,
        subprocess.SubprocessError,
    ) as error:
        sys.exit(str(error))
