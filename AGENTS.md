# Herdr Workbench

- Work on local `main`. No PRs or automatic pushes. Use the agents workspace for Beads, not a new store here.
- This checkout owns portable sources, not a snapshot of a Herdr home. Never commit session data, project paths, local IDs, caches, generated type files or complete personal settings.
- Read the installed Herdr `AGENTS.md` before modifying mods. Check `upstream.json` and preserve upstream notices. Review source, permissions and dependencies before changing pins.
- Where practical, keep our own mods publishable to the Herdr gallery. Keep each mod self-contained in its folder. Make links to other mods, layout block IDs, personal helpers and workspace files optional, with a clear message when they are missing. Document unavoidable requirements and keep licence credits current. Do not add abstractions only for this. Publishing always needs separate approval.
- Run `make check` and `make apply-plan` before delivery. Use disposable homes for tests. Installation, `make update`, switching layouts and changing live keys need separate user approval. Request it for the short Make target, not an inline script.
