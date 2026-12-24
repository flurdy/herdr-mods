# Workspace Changes

In **Workbench**, **Files**, **Changes**, [**PRs**](pull-requests.md), **Beads** and [**Usage**](usage.md) share one right panel. Click the active button again to close it. Workspace Tabs remembers that choice per Space, independently of the shipped tab bar. The buttons shrink to icons and eventually hide to leave room for a terminal tab. The welcome-screen choice and other layouts are untouched.

- **Workspace** prefers `workspace.json` in the Space's starting folder. Otherwise it checks the focused terminal's directory and its parents, looking along the logical path before resolving links. Once found, the panel remembers the workspace for that Space in memory so switching to a registered sibling checkout keeps the same view. It never searches neighbouring directories. If the terminal started directly in a physical sibling, visit the workspace root in that Space first.
- **Focused** follows the active terminal's Git top level. With no manifest the panel falls back to Focused and dims Workspace. Hover Workspace for the reason or the detected root. A malformed manifest reports an error; Focused is still available. Refresh rechecks discovery.
- Workspace includes the root and registered `repos/<name>` relative symlinks to separate Git checkouts, including those without tabs. The reader supports version 1 with up to 256 primary/service entries; it does not crawl folders, check README parity or scan infrastructure. Broken links and duplicate targets are flagged, not counted as clean.
- In Workspace mode the **ROOT** row shows the workspace directory first, even when clean. Its chevron expands only its own files. The **Clean · in sync** count covers child repositories only.
- Expand a checkout and select a file. **Staged** compares HEAD to the index, **Unstaged** compares the index to disk, and **Untracked** previews regular text files. One file can have two separate patches. Renames appear as deletion and addition.
- **Commits to push** lists the latest 100 commits on this branch not in its cached upstream. A single commit opens automatically. Expand a subject to see its files and click a file for that commit’s patch against its first parent. No uncommitted edits are included. Hover a muted file row for the status (e.g. **M** = modified in that commit). The count uses local refs; it does not check the remote or guarantee a push will succeed.
- **Other worktrees** looks up linked worktrees on demand and omits already listed checkouts. **Refresh** takes a new snapshot. Refresh also happens on opening the panel or changing scope; there is no periodic Git scan.

## Beads

![Illustration of a selected example task with its details below the list](beads.svg)

Choose **Beads** directly. **In progress** and **Ready** start open. **Blocked**, **Deferred** and **Backlog** (unblocked P4 work) start folded. A deferred bead can also be blocked. This is a status view, not a picker.

- Rows alternate subtly and show the ID beside the priority. Select a bead to open a separately scrolling detail pane in the lower 40% of the panel. Select another to switch, or click the same row or **×** to close. **Copy ID** puts just the ID on the clipboard.
- Details come from one exact read of the owning store on selection. Labels, machines and local dates are separate from the description. Expand **Acceptance criteria** or fold **Comments**. Long descriptions and criteria are clipped at 4,000 characters each. The pane shows up to 25 comments (2,000 characters each), with agent claim records summarized instead of exposing session metadata.
- **Filter** narrows the snapshot by owning repository or registered repository label and by `run-on:` machine label. A machine includes unrestricted work. **Clear** restores all rows. Failed stores keep their warning even when filtering.
- The starting folder's project wins over a terminal that has moved elsewhere. Without a project there, the reader follows the focused directory, remembering a workspace only for validated members. No store means an empty view. No neighbouring directory search or remote Space access.
- Requires Python 3.10+ and `bd` with `--readonly`, `--sandbox` and `list --brief` (tested on 1.4.1). Workspaces also need the [agent-skills resolver](https://github.com/flurdy/agent-skills/tree/main/skills/next) at `~/.agents/skills/next/scripts/next-select` with its `stores` command. It validates the workspace and identifies independent stores; workspace-owned members use the root once. Invalid workspaces never silently fall back to a partial local list.
- Use trusted local embedded or local server Dolt stores, without redirects or custom routing. `beads.py` only issues read-only, sandboxed `list` and `blocked` queries. It does not start a server, migrate, claim, wake deferred work or sync. The detail query requires `list --include-comments` and displays plain text, never raw command errors or attachments.
- **↻** refreshes manually. There is no polling. At most two jobs run at a time, with four queries per store, four seconds per command, seven seconds per job and a 15-second scan budget. Hiding the view drops queued jobs; running jobs can finish. Results over 2 MiB per query or 500 rows per group per store report an error.

## Space arrows

**↑** means commits to push, **↓** means commits to pull. Hover for totals and the contributing checkouts; click the arrows on a local Space to select it and open Changes in Workspace mode (Focused for a standalone checkout). The badge on the Space icon still counts agents. Arrows use cached upstream refs and never fetch, pull or push.

For local workspaces, Project Spaces runs the [ai-tools workspace helper](https://github.com/flurdy/ai-tools/tree/main/shared/project-workspace) (`project-workspace git-counts`) from the app’s `PATH` on the Space folder or the nearest workspace above the active tab’s directory. Counts include the root and registered checkouts, not alternate worktrees. A **?** signals unavailable data, including a missing helper or invalid workspace. Repositories without an upstream contribute no arrows. Standalone and remote Spaces keep the existing single-repository lookup; remote arrows do not open the local Changes panel.

Workspace counts refresh while the sidebar is visible and the window is active, after Git activity or about once a minute. Spaces with the same root share a 10-second cache. The existing Space Git switch also disables workspace reads.

## Runtime and limits

For trusted local checkouts only. The mod runs its bundled `workspace_git.py` with `python3 -IB` (Python 3.10+ on POSIX) and Git with porcelain v2 and `--path-format=absolute`. It reads the manifest, Git metadata, working trees and selected file contents. Git protocols, lazy fetching, optional locks, fsmonitor, hooks, external diff and text conversion are disabled. This is not a sandbox: use trusted Git configuration, including any clean filters. No GitHub credentials, remote Spaces, write commands or background sync are needed.

Two reader requests at a time, three seconds per Git call and a ten-second scan budget. Hiding the panel or switching Spaces drops queued work and ignores late results; running reads can finish. Each Git result or file is limited to 2 MiB, with up to 500 changed paths per list and 1,500 preview lines. Binary, unreadable, timed-out or truncated data is not a complete review.

## Standalone package

[The recipe](../gallery/workspace-changes/RECIPE.md) describes installing this mod in a copy of stock Herdr `main`, its commands and read boundaries. `make package-changes` stages a fresh, self-contained review copy under `.artifacts/`: one mod folder, the recipe and a preview from a fictional checkout. It does not install, publish or upload anything.

The tracked mod folder is the single source for both Workbench and the export. After changing it, regenerate the package and check its contents and preview before proposing a separate gallery publication. The repository must not be tagged `herdr-mod` while it contains the whole Workbench layout: gallery publication needs a separately reviewed destination and approval.

## Existing installations

[Refresh standalone copies](guide.md#upgrading) with `make update-plan` and `make update`. The new reader removes the old nested Beads view; a two-panel layout needs the following opt-in to show Beads again.

`make panels-plan` previews the upgrade. `make enable-panels` installs `workspace-tabs` if missing, backs up a matching standalone layout under `.herdr-mods-backup/panels-*/layouts/`, then replaces the tab bar reference and appends the Beads block. The layout ID, panel dimensions, personal seed, keys, global panel preferences and original tab bar data are unchanged. The new tab bar starts with the visible layout choice and builds its own per-Space memory. Restore the backed-up layout and previous standalone mod files to roll back.

For older installations still using stock Changes, upgrade that block first. `make changes-plan` is read-only. `make enable-changes` is for a matching **standalone** layout; it preserves the local bookmark seed and does not select a layout or change keys. It copies the mod if absent and backs up the original layout under `.herdr-mods-backup/changes-*/layouts/` in the app home. Restoring that file brings back the stock panel. A linked layout already tracks this checkout: review `make apply-plan` for missing links instead.

`make check` tests disposable Git repositories, UI state and mod loading. For interactive verification open a trusted workspace, inspect staged and unstaged versions of the same file, switch Spaces mid-read, then toggle Files and Changes. Check that the selected terminal, bookmarks and keyboard bindings are unchanged.
