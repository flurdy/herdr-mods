# Workspace Changes

Open **Changes** beside **Files** in `inbox-trial`. This is a local reader, not a staging or commit UI. The shipped Changes mod and other layouts are untouched.

- **Workspace** reads `workspace.json` in the active Space's starting folder, not the first terminal's current directory. It includes the root and registered `repos/<name>` relative symlinks to separate Git checkouts, including those without tabs. Open the Space at the workspace root. The reader supports version 1 with up to 256 primary/service entries; it does not crawl folders, check README parity or scan infrastructure. Broken links and duplicate targets are flagged, not counted as clean.
- **Focused** follows the active terminal's Git top level. This is the fallback when there is no manifest. A malformed manifest reports an error rather than silently changing scope.
- Expand a checkout and select a file. **Staged** compares HEAD to the index, **Unstaged** compares the index to disk, and **Untracked** previews regular text files. One file can have two separate patches. Renames appear as deletion and addition. **Ahead** shows the net changes since the merge base with the cached upstream, not a list of commits. The arrows are local estimates, not a remote check.
- **Other worktrees** looks up linked worktrees on demand and omits already listed checkouts. **Refresh** takes a new snapshot. Refresh also happens on opening the panel or changing scope; there is no periodic Git scan.

## Runtime and limits

For trusted local checkouts only. The mod runs its bundled `workspace_git.py` with `python3 -IB` (Python 3.10+ on POSIX) and Git with porcelain v2 and `--path-format=absolute`. It reads the manifest, Git metadata, working trees and selected file contents. Git protocols, lazy fetching, optional locks, fsmonitor, hooks, external diff and text conversion are disabled. This is not a sandbox: use trusted Git configuration, including any clean filters. No GitHub credentials, remote Spaces, write commands or background sync are needed.

Two reader requests at a time, three seconds per Git call and a ten-second scan budget. Hiding the panel or switching Spaces drops queued work and ignores late results; running reads can finish. Each Git result or file is limited to 2 MiB, with up to 500 changed paths per list and 1,500 preview lines. Binary, unreadable, timed-out or truncated data is not a complete review.

## Existing installations

`make changes-plan` is read-only. `make enable-changes` is for a matching **standalone** layout; it preserves the local bookmark seed and does not select a layout or change keys. It copies the mod if absent and backs up the original layout under `.herdr-mods-backup/changes-*/layouts/` in the app home. Restoring that file brings back the stock panel. A linked layout already tracks this checkout: review `make apply-plan` for missing links instead.

`make check` tests disposable Git repositories, UI state and mod loading. For interactive verification open a trusted workspace, inspect staged and unstaged versions of the same file, switch Spaces mid-read, then toggle Files and Changes. Check that the selected terminal, bookmarks and keyboard bindings are unchanged.
