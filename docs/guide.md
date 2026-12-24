# Using Workbench

[Quick start](../README.md#quick-start) · [Spaces](#spaces) · [Shortcuts](#keyboard-shortcuts) · [Upgrading](#upgrading)

## Setup

Start Herdr once to initialize `~/.config/herdr-app`. For a different home, set
`HERDR_APP_HOME` to its absolute, physical path before running the installer.

- `make apply-plan` previews the links without writing anything. Workspace installers can bind `make apply` to that preview with `EXPECT_PLAN_SHA256`.
- `make apply` links only missing mods and the layout. It refuses conflicting paths. It never selects a layout, edits keys or touches sessions.
- `make verify-apply` checks the installed files. Select **Workbench** in Herdr when ready. The layout ID is `workbench`.

Keep the checkout in place: editing a linked file also edits the checkout.
A matching standalone copy stays a copy. If it later differs, [refresh it separately](#upgrading).
Comparison ignores generated types, test helpers and the original layout’s one-time local bookmark seed.

### Optional tools

| Feature | What it needs |
| --- | --- |
| [Changes](workspace-changes.md) | Local Git in a trusted checkout. No workspace manifest is needed for **Focused** mode. |
| [Workspace arrows](workspace-changes.md#space-arrows) | The [ai-tools workspace helper](https://github.com/flurdy/ai-tools/tree/main/shared/project-workspace) on Herdr’s `PATH`. |
| [Beads](workspace-changes.md#beads) | A local `bd` store. Workspace discovery also needs the [agent-skills resolver](https://github.com/flurdy/agent-skills/tree/main/skills/next). |
| [PRs](pull-requests.md#what-it-needs) | A signed-in `gh`, `jq` and the [agent-skills](https://github.com/flurdy/agent-skills) PR skills. Off until you turn it on. |
| [Usage](usage.md#local-setup) | [ai-tools quota helpers](https://github.com/flurdy/ai-tools/tree/main/pi/quota) and a sibling [pi-statusline](https://github.com/flurdy/pi-statusline) checkout. |

## Spaces

Named local Spaces become dimmed bookmarks when their last terminal exits.
Click a bookmark to start a **new shell**, not to restore a process. The folder,
icon and colour survive reopening. Unnamed Spaces are temporary.

- Right-click to change the starting directory or forget an inactive bookmark.
- Click **Spaces** to give Agents more room. The active Space and **+** stay visible.
- Click again to restore the previous split. On the narrow rail, use the chevron or folded mark.

## Agents

T3 Inbox shows **Pinned → Needs input → Working → Recent → Snoozed → Settled**.
Recent includes finished and idle agents. Working starts expanded and remembers your choice.
Each card's logo takes a colour of its agent's own, so three Pi sessions still look different.
The draggable Huntaway bell lists blocked agents before completed ones.

## Window buttons

If your window manager ignores minimise or maximise, as Niri does, hide those buttons
to give the tabs more room. **Settings > Look** has a switch each for **Minimise**,
**Maximise** and **Close**. All three show by default. Existing layout copies need the
[upgrade below](#older-layouts) first.

## See-through look

Workbench can show your desktop wallpaper, blurred, behind the terminals. The sidebar,
top bar and right panel stay solid. It is opt-in and needs a standalone layout copy, not a linked one.

1. Run `make glass-plan`, then `make enable-glass`. It backs up the layout and adds two themes.
2. In **Settings > Look**, pick **workbench-glass-dark** or **workbench-glass-light**. Herdr keeps one theme for light mode and one for dark, so pick the one for the mode you use.

To go solid again, pick any other theme. To undo it fully, also restore the saved layout
from `.herdr-mods-backup/glass-*/layouts/`.

- The blur needs a compositor that supports it. Tested on Niri 26.04, with no Niri settings needed.
- Programs that paint their own background stay solid. While enabled, pane headers and tabs no longer take on that program’s colour, whichever theme you use.
- With pane gaps off, the corners are square. With gaps on, a little wallpaper shows between panes too.

## Link Hints

Press **Ctrl+Shift+H** to list the web links on the focused terminal’s screen.

- Type a link’s letter to open it, or hold **Shift** to copy it instead. Arrows and Enter work too.
- **Esc**, the shortcut again or a click outside closes the list. Nothing you type reaches the terminal.
- It lists visible `http`, `https` and `www.` addresses, not scrollback. A link that a program breaks across lines itself may be cut short.
- Links hidden behind other text aren’t listed. Ctrl+click those as usual.

## Keyboard shortcuts

| Shortcut | Action | Setup |
| --- | --- | --- |
| Alt+↑ / Alt+↓ | Follow inbox order, including folded agents | Built in |
| Ctrl+Shift+S | Settle or restore an agent | Optional |
| Ctrl+Shift+I | Focus the first Huntaway alert | Optional |
| Ctrl+Shift+H | [List links](#link-hints) on the focused terminal | Optional |

Check for conflicts before merging the three `layout:workbench` bindings from
[keys.json](../keys.json). It’s a fragment, **not a replacement** for your keys.

## Migrating to Workbench

If you used `inbox-trial`, migrate each Herdr home before the usual install or upgrade.
The normal link installer refuses to create a second layout beside the old one.
Fresh installations can skip this step.

1. From the updated checkout run `make workbench-plan`. It only reads files. Review the listed paths. The old layout must be a supported standalone copy or the installer's original link to this checkout (even if now dangling).
2. **Quit Herdr App** and keep it closed during migration. Leave herdr-core running. Avoid other writers and rerun the preview after quitting. The socket check is a safeguard, not a lock.
3. Run `make migrate-workbench` once. Note the private backup directory it prints under `.herdr-mods-backup/workbench-*/`. It verifies backups before changing anything.
4. Reopen Herdr and check the selected layout, sidebar, panel, theme and shortcuts. Run `make verify-apply` for a current installation. For older copies, see [Upgrading](#upgrading).

The migration keeps the project seed and clone metadata, adds the **Workbench** title
and carries saved clicks over byte-for-byte. It moves layout options, keyboard bindings,
remembered sidebar width and the Spaces split. It only switches the saved selection if
the old layout was active. It retires the old files last. No mod update is included.

**If it stops:** don’t retry over a partial migration. Conflicting Workbench files or
settings, foreign links and unrecognised layout edits need manual review. Writes are
atomic per file, not as a group. On a write failure the helper attempts to undo its
own changes without overwriting concurrent edits.

**Rollback:** with Herdr App still closed, keep a copy of the current files. Restore
the backed-up originals at the same relative paths in the Herdr home and set aside
only the new `layouts/workbench.json` and `layouts/.state/workbench.json` created by
the migration. For a linked layout, the old link also needs the previous checkout
revision. Do not overwrite newer settings or shared data with an old backup.

## Upgrading

**Linked installations** follow the checkout. Preview missing links with `make apply-plan`.
The steps below are for **standalone copies** only.

1. Run `make update-plan` and review the proposed additions, replacements and removals.
2. Run `make update` to refresh standalone mods. It backs up replaced and removed files under `.herdr-mods-backup/<UTC time>/` in the Herdr home.
3. Herdr reloads mods as the files land. Check `herdr-app status` afterwards. To undo replacements or removals, restore the files from that backup.

The updater skips linked mods, missing mods, generated files, layouts and keys.
Neither `apply` nor `update` rewrites an existing standalone layout.

### Older layouts

Use only the rows that apply, in order. Each preview is read-only. Enabling an upgrade
backs up the matching standalone layout first. Review custom layouts manually.

| Starting point | Preview | Apply |
| --- | --- | --- |
| [Stock Changes](workspace-changes.md#existing-installations) | `make changes-plan` | `make enable-changes` |
| [Two panel buttons or Beads inside Changes](workspace-changes.md#existing-installations) | `make panels-plan` | `make enable-panels` |
| Spaces won’t fold below 90px | `make spaces-plan` | `make enable-spaces` |
| [Separate panels but no Usage](usage.md#existing-standalone-layouts) | `make usage-plan` | `make enable-usage` |
| No [window button](#window-buttons) switches | `make buttons-plan` | `make enable-buttons` |
| [No PRs panel](pull-requests.md#adding-it-to-an-existing-layout-copy) | `make prs-plan` | `make enable-prs` |
| Optional [see-through look](#see-through-look) | `make glass-plan` | `make enable-glass` |

The Spaces upgrade lowers only the minimum from 90px to 32px. Restore the saved layout
from `.herdr-mods-backup/spaces-*/layouts/` to undo it.

## Local data

Herdr keeps bookmarks in `project-spaces.bookmarks` in shared state. Spaces and personal
data do not travel with the checkout. Keep `shared.json`, `view.json`, `.state`, `data`,
caches, machine paths, settings and project identifiers outside this repository.

The sidebar uses Git, `hc`, shell helpers and `herdr-app`. Container discovery defaults off.
T3 reads project metadata and local icons and sets terminal labels. Huntaway uses Herdr’s
status and focus APIs. For agent guidance, see [herdr-core](https://github.com/flurdy/agent-skills/tree/main/skills/herdr-core).

## Development

`make check` runs the JavaScript and Python suites and loads each mod in a disposable
Herdr home. It needs Node 22.19+ and `herdr-app` on `PATH`. Check interactive layout in the app too.

The installer doesn’t download mods. Third-party mods are vendored at the revisions in
[upstream.json](../upstream.json). When updating pins, compare upstream changes, retain
local sidebar changes and T3’s `place: none`, and check the [credits](../NOTICE).
