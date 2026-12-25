# Project Spaces

Named local Spaces become bookmarks when their last terminal exits. Click a dimmed
bookmark to start a **new shell** with the same folder, icon and colour. Unnamed
Spaces are temporary.

- Right-click to change the starting directory or forget an inactive bookmark.
- Click **Spaces** to give Agents more room. The active Space and **+** stay visible.
  Click again to restore the split. On the narrow rail, use the chevron or folded mark.

Herdr stores bookmarks locally in `project-spaces.bookmarks` in shared state.
The sidebar uses Git, `hc`, shell helpers and `herdr-app`. Its container indicators are off by default.

## Servers

Open **Servers** in the right panel to see what’s running in the active local Space.
It refreshes every 10 seconds while visible. Click **↻** to refresh now.
The panel is read-only and never scans remote Spaces.

![Example Servers panel with Vite and Scala web links and display-only Postgres and Redis ports](../../docs/servers.svg)

- **Development:** click a server name to focus its terminal. For example, **Vite**
  shows **Node.js** and the terminal name underneath. Workbench recognises Vite,
  Next.js, Expo, Scala and sbt from their launchers, not their port numbers.
- **Docker Compose:** see running services grouped by project, with their published
  TCP ports. This works even when the sidebar’s container indicators are off.
- **Ports:** click **↗** to open `http://localhost:<port>`. Common non-web ports
  and ports bound only to other addresses are display-only. Workbench doesn’t
  probe services to check whether they speak HTTP.

### How servers are found

**Development** requires Linux, Python 3.10+, readable `/proc` and `ss` or `lsof`.
Workbench follows the process tree of each terminal. It filters out known agent
and tooling processes but keeps servers they start. Servers that leave the
terminal’s process tree won’t appear. Command arguments aren’t displayed.

**Docker Compose** requires the Compose plugin and access to the local Docker
socket (`/var/run/docker.sock`). Workbench matches projects in each terminal’s
folder or up to three levels below it, skipping home and broad parent folders.
Two Spaces pointing at the same project can show the same stack.

### Adding Servers to an existing layout

Linked layouts already include Servers. For a standalone Workbench copy,
[update the mods](../../docs/guide.md#upgrading) first and make sure **PRs** is
present. Preview with `make servers-plan`. Then `make enable-servers` backs up
the layout and adds the tab.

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
