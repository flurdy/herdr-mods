"""Install Herdr Workbench and refresh standalone mod copies, keeping backups."""

import copy
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODS = (
    "project-spaces",
    "t3-inbox",
    "huntaway-inbox",
    "workspace-tabs",
    "account-usage",
    "link-hints",
    "pull-requests",
    "workspace-changes",
)
LAYOUT = Path("layouts/workbench.json")
LEGACY = Path("layouts/inbox-trial.json")
WINDOW_BUTTONS = ("minimize_button", "maximize_button", "close_button")
GENERATED = {"gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}
BACKUPS = ".herdr-mods-backup"


def nodes(node):
    yield node
    for child in node.get("children", []):
        yield from nodes(child)


def add_wallpaper(layout, amounts=("3", "6", "10")):
    """Offer the blurred desktop behind the terminals. Off leaves the layout solid."""
    clear = "#00000000"
    layout["window_blur"] = True
    for choice in layout["options"]["pane_gaps"]["set"].values():
        # Herdr ignores corners behind blur, but still draws a radius.
        rounded = {"corners": None, "radius": 11}
        choice["main"]["content"]["pane"].update(rounded)
        choice["panel"].update(rounded)
    # The window's base coat already tints the terminals. Clear what lies over it there
    # and paint the rest solid; "surface" is the theme's solid background.
    chrome = (
        "sidebar",
        "tabs",
        "sheet-left-margin",
        "sheet-right-margin",
        "work-bottom",
    )
    shown = {
        "root": {"background": clear, "terminal_opacity": 0},
        **{name: {"background": "chrome"} for name in chrome},
        "sheet": {"background": clear},
        "main": {"background": clear, "content": {"pane": {"background": clear}}},
        "panel": {"background": "surface"},
    }
    # Percent of wallpaper. Settings wraps this row past 256 px, so keep the names short.
    labels = ("Low", "Medium", "High")
    layout["options"]["wallpaper"] = {
        "kind": "choice",
        "label": "Wallpaper",
        "description": "How much blurred wallpaper shows behind the terminals.",
        "default": "off",
        "choices": [
            {"value": "off", "label": "Off"},
            *(
                {"value": amount, "label": label}
                for amount, label in zip(amounts, labels, strict=True)
            ),
        ],
        "set": {amount: copy.deepcopy(shown) for amount in amounts},
    }


def upgraded_layout(original, upgrade="changes"):
    """Accept exact supported layouts; return only the requested upgrade."""
    layout = json.loads(original)

    expected = json.loads((ROOT / LAYOUT).read_text())
    wallpaper = "wallpaper" in layout.get("options", {})
    previous_presets = False
    if wallpaper:
        add_wallpaper(expected)
        # The full layout comparison below still rejects personal edits.
        previous_presets = (
            layout["options"]["wallpaper"] != expected["options"]["wallpaper"]
        )
        if previous_presets:
            add_wallpaper(expected, ("6", "10", "15"))
    target = {n["id"]: n for n in nodes(expected)}
    old = False
    for node in nodes(layout):
        if (
            node.get("id") == "changes"
            and node.get("content", {}).get("mod") == "changes"
        ):
            if upgrade != "changes":
                raise ValueError("Enable Workspace Changes first")
            node["content"]["mod"] = "workspace-changes"
            old = True

    # New tools append to the stack. Older upgrades must keep their original scope.
    pair = {n.get("id"): n for n in nodes(layout)}
    if "servers" not in pair:
        if upgrade == "servers":
            if "prs" not in pair:
                raise ValueError("Enable PRs first")
            pair["panel-body"]["children"].append(target["servers"])
            old = True
        else:
            target["panel-body"]["children"].remove(target["servers"])
    if "prs" not in pair:
        if upgrade == "prs":
            if "usage" not in pair:
                raise ValueError("Enable Usage first")
            pair["panel-body"]["children"].append(target["prs"])
            old = True
        else:
            target["panel-body"]["children"].remove(target["prs"])
    # Usage is a pair. Never silently repair a missing half or add it during
    # an older upgrade, which must keep its original scope.
    if "usage" not in pair and "usage-summary" not in pair:
        if upgrade == "usage":
            if pair.get("tabs", {}).get("content") != {"mod": "workspace-tabs"}:
                raise ValueError("Enable the separate panel buttons first")
            pair["sidebar"]["children"].insert(-1, target["usage-summary"])
            pair["panel-body"]["children"].append(target["usage"])
            old = True
        else:
            target["sidebar"]["children"].remove(target["usage-summary"])
            target["panel-body"]["children"].remove(target["usage"])
    elif pair.get("tabs", {}).get("content") != {"mod": "workspace-tabs"}:
        raise ValueError("Usage requires Workspace Tabs")
    # The three switches come as a set; a partial one is a personal edit.
    if not any(key in layout.get("options", {}) for key in WINDOW_BUTTONS):
        if upgrade == "buttons":
            if pair.get("tabs", {}).get("content") != {"mod": "workspace-tabs"}:
                raise ValueError("Enable the separate panel buttons first")
            layout["options"].update(
                {key: expected["options"][key] for key in WINDOW_BUTTONS}
            )
            old = True
        else:
            for key in WINDOW_BUTTONS:
                del expected["options"][key]
    if pair.get("spaces", {}).get("min") == 90:
        if upgrade == "spaces":
            pair["spaces"]["min"] = target["spaces"]["min"]
            old = True
        else:
            target["spaces"]["min"] = 90
    if pair.get("tabs", {}).get("content") == {"mod": "sheet-tabs"}:
        if upgrade == "panels":
            pair["tabs"]["content"]["mod"] = "workspace-tabs"
            if "panel-body" not in pair or not isinstance(
                pair["panel-body"].get("children"), list
            ):
                raise ValueError("Missing panel stack")
            pair["panel-body"]["children"].append(target["beads"])
            old = True
        else:
            target["tabs"]["content"]["mod"] = "sheet-tabs"
            target["panel-body"]["children"].remove(target["beads"])

    # The original local layout was cloned via main-spaces and seeded once.
    # Neither the intermediate clone nor the seed is required on a fresh host.
    current = copy.deepcopy(layout)
    # The tab bar keeps the current theme's tint here while Wallpaper is on.
    if wallpaper and re.fullmatch(
        r"#[0-9a-f]{8}", current.get("colors", {}).get("background", "")
    ):
        del current["colors"]["background"]
        if not current["colors"]:
            del current["colors"]
    if current.get("cloned_from", {}).get("name") == "main-spaces":
        current["cloned_from"]["name"] = "main"

    for node in nodes(current):
        content = node.get("content", {})
        if content.get("mod") == "project-spaces" and node.get("id") != "servers":
            content.get("props", {}).pop("initialProject", None)
    if current != expected:
        raise ValueError(
            "Unexpected Workbench layout; refusing to overwrite personal edits"
        )
    if upgrade == "wallpaper" and (not wallpaper or previous_presets):
        add_wallpaper(layout)
        old = True
    return layout if old else None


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
        relative = path.relative_to(directory)
        if relative != Path("README.md"):
            files[relative] = path.read_bytes()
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
    if os.path.lexists(home / LEGACY):
        raise ValueError(
            "Previous layout present; review make workbench-plan before applying"
        )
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
            if dest.is_file():
                upgraded_layout(dest.read_bytes())
                continue
        elif dest.is_dir() and runtime_files(dest) == runtime_files(source):
            continue
        raise ValueError(
            f"Refusing to overwrite a different file, directory or link: {dest}"
            " (preview a refresh of standalone mod copies with make update-plan)"
        )
    return {
        "schemaVersion": "apply-plan/v1",
        "installer": "herdr-workbench",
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


def enable_panel(home, write, upgrade):
    document = plan(home)
    dest = home / LAYOUT
    if dest.is_symlink() or not dest.is_file():
        raise ValueError("Expected an existing standalone Workbench copy")
    original = dest.read_bytes()
    layout = upgraded_layout(original, upgrade)
    name, change = {
        "changes": ("workspace-changes", "change only the Changes mod"),
        "panels": (
            "workspace-tabs",
            "replace the tabs reference and append Beads beside Files and Changes",
        ),
        "spaces": ("project-spaces", "lower only the Spaces minimum from 90 to 32 px"),
        "usage": ("account-usage", "add the Usage reminder and right panel tool"),
        "buttons": (
            "workspace-tabs",
            "add switches for the Minimise, Maximise and Close buttons",
        ),
        "prs": ("pull-requests", "add the PRs right panel tool"),
        "servers": ("project-spaces", "add the read-only Servers right panel tool"),
        "wallpaper": ("workspace-tabs", "set Wallpaper choices to Off, 3%, 6%, 10%"),
    }[upgrade]
    prefix = upgrade + "-"
    mod = home / "mods" / name
    source = ROOT / "mods" / name
    if not mod.exists():
        if upgrade == "spaces":
            raise ValueError("Install Project Spaces before enabling the heading fold")
        print(f"Install standalone copy: {mod}")
    if layout:
        if (home / BACKUPS).is_symlink():
            raise ValueError("Refusing redirected backup folder")
        print(f"Back up {dest} under {home / BACKUPS}; {change}")
    elif mod.exists():
        print(f"{name} already configured")
        return
    if not write and upgrade == "changes":
        return
    # No layout refers to Link Hints, so an upgrade does not need it.
    allowed = {str(mod), str(home / "mods/link-hints")}
    present = {n.get("id") for n in nodes(layout or json.loads(original))}
    for block, needed in (("usage", "account-usage"), ("prs", "pull-requests")):
        if block not in present:
            allowed.add(str(home / "mods" / needed))
    if (
        upgrade == "changes"
        and layout
        and any(n.get("content") == {"mod": "sheet-tabs"} for n in nodes(layout))
    ):
        allowed.add(str(home / "mods/workspace-tabs"))
    if any(op["path"] not in allowed for op in document["operations"]):
        raise ValueError("Incomplete Workbench installation")
    if not write:
        return
    with tempfile.TemporaryDirectory(dir=home, prefix="." + prefix) as scratch:
        staged = Path(scratch)
        if not mod.exists():
            shutil.copytree(
                source, staged / "mod", ignore=shutil.ignore_patterns(*GENERATED)
            )
            if runtime_files(staged / "mod") != runtime_files(source):
                raise ValueError("Staged mod differs")
            (staged / "mod").rename(mod)
        if layout:
            backups = home / BACKUPS
            backups.mkdir(mode=0o700, exist_ok=True)
            backup = Path(tempfile.mkdtemp(prefix=prefix, dir=backups)) / LAYOUT
            backup.parent.mkdir(mode=0o700)
            backup.write_bytes(original)
            print(f"Previous layout: {backup}")
            new = staged / "layout.json"
            new.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + "\n")
            new.chmod(0o600)
            if dest.is_symlink() or dest.read_bytes() != original:
                raise ValueError("Layout changed during installation")
            new.replace(dest)


def configure_usage(home, write):
    app_folders(home)
    dest = home / "account-usage.json"
    if dest.exists() or dest.is_symlink():
        raise ValueError(f"Refusing to replace existing Usage settings: {dest}")
    project = os.environ.get("SECRET_API_KEY_PROJECT", "").strip()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}", project):
        raise ValueError("Missing or invalid SECRET_API_KEY_PROJECT selector")
    print(
        f"Create {dest} with five-minute refresh while visible and the keyring "
        "project name from SECRET_API_KEY_PROJECT (no credentials)"
    )
    if write:
        settings = {"autoRefresh": True, "openrouterProject": project}
        fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as output:
            output.write(json.dumps(settings, indent=2) + "\n")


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
    if action in ("usage-config-plan", "configure-usage"):
        configure_usage(home, write=action == "configure-usage")
        return
    for upgrade in (
        "changes",
        "panels",
        "spaces",
        "usage",
        "buttons",
        "prs",
        "servers",
        "wallpaper",
    ):
        if action in (f"{upgrade}-plan", f"enable-{upgrade}"):
            enable_panel(home, write=action.startswith("enable-"), upgrade=upgrade)
            return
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
    stock = upgraded_layout((home / LAYOUT).read_bytes()) is not None
    panel = "stock Changes" if stock else "Workspace Changes"
    print(
        f"Verified {len(MODS)} mods and Workbench ({panel}). Layout selection and keys unchanged."
    )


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
