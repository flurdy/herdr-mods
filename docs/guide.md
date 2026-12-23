# Using inbox-trial

[Quick start](../README.md#quick-start) · [Spaces](#spaces) · [Shortcuts](#keyboard-shortcuts) · [Upgrading](#upgrading)

## Setup

Start Herdr once to initialize `~/.config/herdr-app`. For a different home, set
`HERDR_APP_HOME` to its absolute, physical path before running the installer.

- `make apply-plan` previews the links without writing anything. Workspace installers can bind `make apply` to that preview with `EXPECT_PLAN_SHA256`.
- `make apply` links only missing mods and the layout. It refuses conflicting paths. It never selects a layout, edits keys or touches sessions.
- `make verify-apply` checks the installed files. Select **inbox-trial** in Herdr when ready.

Keep the checkout in place: editing a linked file also edits the checkout.
A matching standalone copy stays a copy. If it later differs, [refresh it separately](#upgrading).
Comparison ignores generated types, test helpers and the original layout’s one-time local bookmark seed.

### Optional tools

| Feature | What it needs |
| --- | --- |
| [Changes](workspace-changes.md) | Local Git in a trusted checkout. No workspace manifest is needed for **Focused** mode. |
| [Workspace arrows](workspace-changes.md#space-arrows) | The [ai-tools workspace helper](https://github.com/flurdy/ai-tools/tree/main/shared/project-workspace) on Herdr’s `PATH`. |
| [Beads](workspace-changes.md#beads) | A local `bd` store. Workspace discovery also needs the [agent-skills resolver](https://github.com/flurdy/agent-skills/tree/main/skills/next). |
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
The draggable Huntaway bell lists blocked agents before completed ones.

### Keyboard shortcuts

| Shortcut | Action | Setup |
| --- | --- | --- |
| Alt+↑ / Alt+↓ | Follow inbox order, including folded agents | Built in |
| Ctrl+Shift+S | Settle or restore an agent | Optional |
| Ctrl+Shift+I | Focus the first Huntaway alert | Optional |

Check for conflicts before merging the two `layout:inbox-trial` bindings from
[keys.json](../keys.json). It’s a fragment, **not a replacement** for your keys.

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
