# Herdr Workbench

A [Herdr App](https://github.com/herdrdev/herdr-app) layout for working across projects.
Use the left sidebar to switch Spaces and see which agents need input.
Keep your terminal in the centre and inspect code, tasks or running servers on the right.

![Illustrated layout with example projects and agents on the left, a terminal in the middle and Git changes on the right](docs/layout.svg)

## What’s included

Each Space remembers which tool you had open in the right panel.
Choose a tool below for setup and shortcuts.

| Tool | What you can do |
| --- | --- |
| [Project Spaces](mods/project-spaces/README.md) | Reopen projects from bookmarks and spot commits to push or pull. |
| [T3 Inbox](mods/t3-inbox/README.md) | See which agents need input and which are still working. |
| [Huntaway](mods/huntaway-inbox/README.md) | Jump to blocked agents from the notification bell. |
| [Link Hints](mods/link-hints/README.md) | Open or copy visible web links with the keyboard. |
| [Workspace Tabs](mods/workspace-tabs/README.md) | Switch between Files and the other right-panel tools. |
| [Changes](mods/workspace-changes/README.md) | Review diffs and outgoing commits across repositories. |
| [PRs](mods/pull-requests/README.md) | Track open PRs and review requests, or hand work to an agent. |
| [Beads](mods/workspace-changes/README.md#beads) | Browse tasks, acceptance criteria and comments without claiming work. |
| [Servers](mods/project-spaces/README.md#servers) | Find dev servers and Docker Compose ports. Open a local URL or focus a terminal. |
| [Usage](mods/account-usage/README.md) | Check limits across Claude profiles, Codex usage and your OpenRouter balance. |

## Quick start

Tested on **Herdr App 0.1.21**. Requires POSIX, Python 3.10+, Make and symlinks.
Start Herdr once, then preview the links from this checkout:

```sh
make apply-plan
```

If the links look right, install and verify them:

```sh
make apply
make verify-apply
```

Select **Workbench** in Herdr. Keep the checkout in place: Herdr uses the linked files.
The installer leaves existing layouts, shortcuts and sessions alone.

[Setup](docs/guide.md#setup) · [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts) · [Upgrading](docs/guide.md#upgrading) · [Development](docs/guide.md#development)

## Related projects

- [ai-tools](https://github.com/flurdy/ai-tools) — workspace discovery and quota helpers.
- [agent-skills](https://github.com/flurdy/agent-skills) — Herdr guidance and multi-store Beads discovery.
- [pi-statusline](https://github.com/flurdy/pi-statusline) — a Pi footer with matching account gauges.

## Credits

- **Workbench**, **Workspace Tabs** and **Changes** adapt [Herdr App](https://github.com/herdrdev/herdr-app)’s default layout, tab bar and diff viewer.
- **Project Spaces** extends Spaces Sidebar from [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools).
- **T3 Inbox** adapts [Herdr T3 Inbox](https://github.com/JinJieBeWater/herdr-t3-inbox).
- **Huntaway** uses the [Herdr Threads](https://github.com/Hon-Lu/herdr-threads) inbox unchanged.
- **Link Hints** simplifies [Herdr Inline Selectors](https://github.com/diegoeche/herdr-link-hints).

See [upstream.json](upstream.json) for the exact versions and local changes.

## License

[Apache-2.0](LICENSE) · [Third-party credits](NOTICE) · [Lucide and Feather icons](LICENSE-LUCIDE)
