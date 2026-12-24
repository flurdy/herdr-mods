# Workspace Changes

Open **Changes** to review local Git changes. Use **Beads** for a separate, read-only
task list. Both are available from [Workspace Tabs](../workspace-tabs/README.md).

## Choose a scope

- **Focused** follows the active terminal’s Git checkout. No workspace file is required.
- **Workspace** shows the root first, then registered checkouts, even without open tabs.
  The clean count excludes the root. Expand **Other worktrees** to see linked worktrees.

Workspace looks for `workspace.json` in the Space’s starting folder first, then in the
focused directory and its parents. It remembers the workspace for that Space when you
switch to a registered checkout. If you started directly in a sibling checkout, visit
the workspace root first. Hover **Workspace** for the detected root or a reason it’s
unavailable. **Focused** still works with a missing or malformed manifest.

The reader accepts version 1 manifests with up to 256 primary/service entries under
`repos/<name>` linked by relative symlinks to separate Git checkouts. It flags broken
or duplicate links and doesn’t scan neighbouring folders or infrastructure.

## Review changes

Expand a checkout and select a file. A file can have both staged and unstaged edits.

- **Staged** compares HEAD to the index. **Unstaged** compares the index to disk.
  **Untracked** previews regular text files. Renames appear as deletion and addition.
- **Commits to push** lists up to 100 commits not in the cached upstream. Expand a
  commit to compare its files with its first parent, without uncommitted edits.
  Counts use local refs, not a live remote check.
- **Refresh** takes a new snapshot, as does opening the panel or switching scope.
  There’s no periodic Git scan. [Space arrows](../project-spaces/README.md#git-arrows)
  have their own refresh schedule.

Use trusted local checkouts only. The reader needs POSIX, Python 3.10+ and Git with
porcelain v2 and `--path-format=absolute`. It disables Git protocols, lazy fetching,
optional locks, fsmonitor, hooks, external diffs and text conversion. This isn’t a
sandbox: Git configuration, including clean filters, must be trusted.

Scans allow three seconds per Git call and ten seconds overall. Limits are 2 MiB per
result or file, 500 paths per list and 1,500 preview lines. Binary, unreadable,
timed-out or truncated data is not a complete review.

## Beads

![Example task with its details below the list](../../docs/beads.svg)

**In progress** and **Ready** start open. **Blocked**, **Deferred** and **Backlog**
(unblocked P4 work) start folded. A deferred task can also be blocked. **Filter**
narrows the list by repository or `run-on:` machine label. Machine filters include
unrestricted work. Store warnings stay visible. Use **↻** to refresh; there’s no polling.

Select a task to read its description, acceptance criteria and comments from the owning
store. Click it again or **×** to close. **Copy ID** copies just the ID. Descriptions
and criteria are limited to 4,000 characters each, comments to 25 of 2,000 characters
each. Claim records are summarised.

The Space’s starting project takes precedence over the focused directory. Use trusted
local embedded or local server Dolt stores without redirects or custom routing.

- `bd` needs `--readonly`, `--sandbox`, `list --brief` and `list --include-comments`.
  The reader uses only `list` and `blocked`. It never starts a server, migrates,
  claims, wakes deferred work or syncs.
- Workspaces also need the [agent-skills resolver](https://github.com/flurdy/agent-skills/tree/main/skills/next)
  at `~/.agents/skills/next/scripts/next-select` with the `stores` command. Shared
  stores count once. Invalid workspaces don’t fall back to partial local results.
- Scans have a 15-second budget. Queries over 2 MiB or 500 rows per group per store
  report an error.

## Standalone package

See the [gallery recipe](../../gallery/workspace-changes/RECIPE.md) for use outside
Workbench. `make package-changes` stages a review copy under `.artifacts/` with the
mod, recipe and preview. It doesn’t install or publish anything. Publish only from a
separately reviewed destination, never by tagging the whole Workbench repository `herdr-mod`.

The diff viewer adapts [Herdr App](https://github.com/herdrdev/herdr-app)’s Changes mod.
See [NOTICE](NOTICE) and [LICENSE](LICENSE).
