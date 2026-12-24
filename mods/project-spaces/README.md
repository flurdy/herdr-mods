# Project Spaces

Named local Spaces become bookmarks when their last terminal exits. Click a dimmed
bookmark to start a **new shell** with the same folder, icon and colour. Unnamed
Spaces are temporary.

- Right-click to change the starting directory or forget an inactive bookmark.
- Click **Spaces** to give Agents more room. The active Space and **+** stay visible.
  Click again to restore the split. On the narrow rail, use the chevron or folded mark.

Herdr stores bookmarks locally in `project-spaces.bookmarks` in shared state.
The sidebar uses Git, `hc`, shell helpers and `herdr-app`. Container discovery defaults off.

## Git arrows

**↑** means commits to push, **↓** commits to pull. Hover for totals by checkout.
Click the arrows on a local Space to open [Changes](../workspace-changes/README.md).
Counts use cached upstream refs. They never fetch, pull or push.

Local workspaces need [project-workspace](https://github.com/flurdy/ai-tools/tree/main/shared/project-workspace)
on Herdr’s `PATH`. Its `git-counts` command includes the root and registered checkouts,
not alternate worktrees. **?** means unavailable data. Repositories without an upstream
show no arrows. Standalone and remote Spaces show a single repository.

Counts refresh after Git activity or about once a minute while the sidebar is visible
and the window active. Turn off Space Git to disable these reads.

Based on Spaces Sidebar from [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools).
