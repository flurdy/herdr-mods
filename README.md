# Herdr mods

The portable source of the `inbox-trial` layout for Herdr App 0.1.21. Third-party mods are vendored at the revisions in [upstream.json](upstream.json). No downloads, plugin installers or package manager are needed.

- **Project Spaces** keeps named local spaces as dimmed bookmarks after their last terminal exits. Click to start a new shell, not to restore processes. Right-click to change the reopen folder or forget an inactive bookmark. Folder membership, icon and colour survive reopening. Unnamed spaces are temporary.
- **T3 Inbox** lists pinned agents, requests for input, Working, recent finished/idle cards, Snoozed and Settled. Working starts expanded and remembers your choice. Alt+↑/↓ follows that order, including folded agents.
- **Huntaway Inbox** adds a draggable bell on the right. Blocked agents come before completed ones.
- **Workspace Changes** uses the existing Changes button. Inspect working files and commits ahead of cached upstreams without moving terminal focus. **Changes → Beads** shows read-only work across local stores for the current Space. [Usage and limits](docs/workspace-changes.md).

## Installation

Start Herdr once to populate `~/.config/herdr-app` (or set `HERDR_APP_HOME` to its absolute, physical directory). Requires Python 3.10+, Make and a system with symlinks. Workspace Changes uses local Git and Python on POSIX. `make check` also needs Node 22.19+ and `herdr-app` on PATH. It runs bookmark and installer tests and loads each mod in a disposable home; it does not test interactive gestures.

`make apply-plan` prints the read-only `apply-plan/v1` preview. `make apply` links only missing mods and the layout, without switching layouts, editing keys or touching session data. The workspace can bind execution to the preview with `EXPECT_PLAN_SHA256`. `make verify-apply` checks the runtime files. Select **inbox-trial** in Herdr to use it. Restart Herdr if linked edits are not picked up.

`make apply` never takes over a different file, directory or symlink. A matching standalone copy is accepted **but remains a copy**: later source changes report a conflict until it is refreshed. Comparison ignores generated types, test helpers and the original layout's one-time local bookmark seed. Editing a linked file can edit this checkout.

## Updating standalone copies

`make update-plan` lists the files that differ in standalone mod copies and writes nothing. `make update` makes those copies match this checkout: it adds, replaces and removes runtime files, and first saves every replaced or removed file under `.herdr-mods-backup/<UTC time>/` in the Herdr home. Herdr reloads the mods as the files land; check `herdr-app status` afterwards. Linked mods, missing mods, generated files, the layout and keys are left alone. A layout that differs stays a manual review. To undo, copy the files back from the backup folder.

For an existing standalone `inbox-trial` with stock Changes, `make changes-plan` previews a separate opt-in. `make enable-changes` installs the missing mod and backs up the matching layout before changing its Changes block. Neither `apply` nor `update` rewrites an existing standalone layout.

[keys.json](keys.json) is an optional **fragment**, not a replacement for personal keys. Its two `layout:inbox-trial` bindings are Ctrl+Shift+S (settle/restore) and Ctrl+Shift+I (focus the first alert). Review conflicts before merging.

## Boundaries

Herdr owns its home. Keep `shared.json`, `view.json`, `.state`, `data`, caches, machine paths, personal settings and project identifiers out of this checkout. Bookmarks live in `project-spaces.bookmarks` in Herdr shared state. Existing spaces and personal data are not distributed between machines.

The sidebar uses Git, `hc`, shell helpers and `herdr-app`; workspace-wide [Space arrows](docs/workspace-changes.md#space-arrows) need `project-workspace git-counts` on PATH. Container discovery defaults off. T3 reads project metadata and local icons and sets terminal labels. Huntaway uses Herdr's status and focus APIs. See [NOTICE](NOTICE) for attribution. When updating, compare the upstream runtime files at both pins and retain the local sidebar changes and T3's `place: none`.
