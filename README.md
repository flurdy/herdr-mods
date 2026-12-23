# Herdr mods

A project-oriented layout for [Herdr App](https://github.com/herdrdev/herdr-app), tested on **0.1.21**. Keep persistent project bookmarks and a global agent inbox on the left, and use Files, Git Changes, Beads and account Usage on the right. The layout is named `inbox-trial` and can coexist with your existing layouts.

- **Project Spaces** keeps named local spaces as dimmed bookmarks after their last terminal exits. Click to start a new shell, not to restore processes. Right-click to change the reopen folder or forget an inactive bookmark. Folder membership, icon and colour survive reopening. Unnamed spaces are temporary. Click **Spaces** to give Agents more room. The header keeps the active mark, name and **+**; click again to restore the previous split. On the narrow rail use the chevron or folded mark (hover for the name).
- **T3 Inbox** lists pinned agents, requests for input, Working, recent finished/idle cards, Snoozed and Settled. Working starts expanded and remembers your choice. Alt+↑/↓ follows that order, including folded agents.
- **Huntaway Inbox** adds a draggable bell. Blocked agents come before completed ones.
- **Workspace Tabs** gives **Files**, **Changes**, **Beads** and **Usage** separate buttons and remembers the open tool per Space. [Changes and Beads](docs/workspace-changes.md) read local Git and task status without syncing or writing to stores.
- **[Usage](docs/usage.md)** shows Claude session and weekly gauges, Codex weekly usage and OpenRouter credit. The reminder adapts to your sidebar; the right panel shows exact values and resets. Refresh manually or opt into five-minute checks while visible.

## Installation

Start Herdr once to initialize `~/.config/herdr-app`. On a POSIX system with Python 3.10+, Make and symlink support, run from a local checkout:

```sh
make apply-plan
make apply
make verify-apply
```

Review the read-only preview before applying. The installer links only missing mods and the layout. It does not switch layouts, edit keys, or touch sessions. Select **inbox-trial** in Herdr to use it. For a different Herdr home, set `HERDR_APP_HOME` to its absolute, physical path. Workspace installers can bind `make apply` to the preview with `EXPECT_PLAN_SHA256`.

Optional features use independently installed tools:

- **Changes and Space arrows:** local Git; workspace arrows also need the [ai-tools workspace helper](https://github.com/flurdy/ai-tools/tree/main/shared/project-workspace).
- **Beads:** a supported local `bd`; multi-store discovery uses the [agent-skills resolver](https://github.com/flurdy/agent-skills/tree/main/skills/next).
- **Usage:** the [ai-tools quota helpers](https://github.com/flurdy/ai-tools/tree/main/pi/quota). See [setup and account boundaries](docs/usage.md#local-setup).

`make apply` never takes over a different file, directory or symlink. A matching standalone copy is accepted **but remains a copy**: later source changes report a conflict until it is refreshed. Comparison ignores generated types, test helpers and the original layout's one-time local bookmark seed. Editing a linked file can edit this checkout.

## Updating standalone copies

`make update-plan` lists the files that differ in standalone mod copies and writes nothing. `make update` makes those copies match this checkout: it adds, replaces and removes runtime files, and first saves every replaced or removed file under `.herdr-mods-backup/<UTC time>/` in the Herdr home. Herdr reloads the mods as the files land; check `herdr-app status` afterwards. Linked mods, missing mods, generated files, the layout and keys are left alone. A layout that differs stays a manual review. To undo, copy the files back from the backup folder.

Neither `apply` nor `update` rewrites an existing standalone layout. After refreshing the mods, use `make panels-plan` and `make enable-panels` to add Workspace Tabs and the separate Beads panel to a matching two-panel layout. Beads is no longer inside Changes. For an older layout with stock Changes, first use `make changes-plan` and `make enable-changes`. Both opt-ins back up the layout. [Upgrade details](docs/workspace-changes.md#existing-installations).

For older standalone layouts with a 90px Spaces minimum, `make spaces-plan` previews the fold upgrade. After updating the mod, `make enable-spaces` backs up the matching layout under `.herdr-mods-backup/spaces-*/layouts/` and lowers only that minimum to 32px. Restore the saved file to undo the layout change. Linked layouts already use the new minimum.

With the separate panel buttons installed, `make usage-plan` previews the [Usage upgrade](docs/usage.md). `make enable-usage` installs the missing mod and backs up the layout before adding both views.

[keys.json](keys.json) is an optional **fragment**, not a replacement for personal keys. Its two `layout:inbox-trial` bindings are Ctrl+Shift+S (settle/restore) and Ctrl+Shift+I (focus the first alert). Review conflicts before merging.

## Boundaries

Herdr owns its home. Keep `shared.json`, `view.json`, `.state`, `data`, caches, machine paths, personal settings and project identifiers out of this checkout. Bookmarks live in `project-spaces.bookmarks` in Herdr shared state. Existing spaces and personal data are not distributed between machines.

The sidebar uses Git, `hc`, shell helpers and `herdr-app`. Container discovery defaults off. T3 reads project metadata and local icons and sets terminal labels. Huntaway uses Herdr's status and focus APIs.

## Development and license

`make check` runs the JS and Python suites and loads each mod in a disposable Herdr home. It needs Node 22.19+ and `herdr-app` on PATH and does not verify interactive layout. Third-party sources are vendored and pinned in [upstream.json](upstream.json); the installer does not download them. When updating pins, review upstream changes and preserve T3's `place: none`.

[Apache-2.0](LICENSE). See [NOTICE](NOTICE) and [the Lucide and Feather icon licenses](LICENSE-LUCIDE) for third-party attribution.
