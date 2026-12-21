# Herdr mods

- Work on local `main`. No PRs or automatic pushes. Use the agents workspace for Beads, not a new store here.
- This checkout owns portable sources, not a snapshot of a Herdr home. Never commit session data, project paths, local IDs, caches, generated type files or complete personal settings.
- Read the installed Herdr `AGENTS.md` before modifying mods. Check `upstream.json` and preserve upstream notices. Review source, permissions and dependencies before changing pins.
- Run `make check` and `make apply-plan` before delivery. Use disposable homes for tests. Installation, `make update`, switching layouts and changing live keys need separate user approval. Request it for the short Make target, not an inline script.
