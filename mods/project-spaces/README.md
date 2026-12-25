# Project Spaces

Named local Spaces become bookmarks when their last terminal exits. Click a dimmed
bookmark to start a **new shell** with the same folder, icon and colour. Unnamed
Spaces are temporary.

- Right-click to change the starting directory or forget an inactive bookmark.
- Click **Spaces** to give Agents more room. The active Space and **+** stay visible.
  Click again to restore the split. On the narrow rail, use the chevron or folded mark.

Herdr stores bookmarks locally in `project-spaces.bookmarks` in shared state.
The sidebar uses Git, `hc`, shell helpers and `herdr-app`. Container discovery defaults off.

## Servers

Choose **Servers** in the right panel. Like Files and Changes, it follows the active
Space without taking navigation space from the left sidebar. The list refreshes every
10 seconds while visible, or on **↻**. It cannot stop or restart anything.

- **Development** shows TCP listeners descended from this Space’s terminal sessions.
  Recognised launchers show names such as **Vite**, **Next.js**, **Expo**, **Scala**
  or **sbt** with the runtime beside the terminal. Ports never determine the name.
  Click a process name to focus its terminal. Requires Linux, Python 3.10+, readable
  `/proc` and `ss` or `lsof`. Known agent and tooling processes are filtered, not
  their children. A detached process no longer descended from the terminal cannot be
  attributed. Commands and arguments aren't shown.
- **Docker Compose** groups running containers by project and service. It uses the
  local Docker socket (`/var/run/docker.sock`) and the Compose plugin, independent
  of the left sidebar’s container switch. Each terminal folder is checked for
  matching Compose projects up to three levels below it, skipping home and broad
  parent folders. Compose tracks projects, not launching terminals: two Spaces
  pointing at the same project can show the same stack.
- **↗** opens `http://localhost:<port>`. Common non-web ports and addresses not
  bound to localhost or all interfaces are display-only. No protocol probes are sent.
  Remote Spaces do not scan this machine.

For an existing standalone Workbench layout, [refresh the mods](../../docs/guide.md#upgrading)
first. After PRs is enabled, `make servers-plan` previews the new tab and
`make enable-servers` backs up the layout and appends it. Linked layouts already
include it.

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
