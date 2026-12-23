"""Stage just Workspace Changes for local review, without Git history or installation."""

import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOD = Path("mods/workspace-changes")
FILES = (
    "mod.json",
    "main.js",
    "model.js",
    "workspace_git.py",
    "bead-view.js",
    "beads.py",
    "chevron-down.svg",
    "chevron-right.svg",
    "LICENSE",
    "NOTICE",
)


def export(parent):
    sources = {MOD / name: ROOT / MOD / name for name in FILES}
    for name in ("RECIPE.md", "preview.png"):
        sources[Path(name)] = ROOT / "gallery/workspace-changes" / name
    for source in sources.values():
        if source.resolve() != source or not source.is_file():
            raise ValueError(f"Expected a regular package source: {source}")
    if parent.is_symlink():
        raise ValueError("Refusing a redirected output directory")
    parent.mkdir(exist_ok=True)
    package = Path(tempfile.mkdtemp(dir=parent, prefix="workspace-changes-"))
    (package / MOD).mkdir(parents=True)
    for relative, source in sources.items():
        shutil.copyfile(source, package / relative)
    return package


if __name__ == "__main__":
    print(export(ROOT / ".artifacts"))
