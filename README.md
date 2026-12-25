# Herdr Workbench

A project-first layout for [Herdr App](https://github.com/herdrdev/herdr-app).
See which agents need you, switch projects and review changes without leaving the terminal.

![Illustrated layout with example projects and agents on the left, a terminal in the middle and Git changes on the right](docs/layout.svg)

## What’s included

Workbench combines original mods with community mods, some customised and others included unchanged.
See [Credits](#credits) for the projects we build on.

| Tool | What you can do |
| --- | --- |
| [Project Spaces](mods/project-spaces/README.md) | Reopen projects from bookmarks and spot commits to push or pull. |
| [T3 Inbox](mods/t3-inbox/README.md) | See who needs input before checking on running agents. |
| [Huntaway](mods/huntaway-inbox/README.md) | Jump to blocked agents from the notification bell. |
| [Workspace Tabs](mods/workspace-tabs/README.md) | Keep a different tool open in each Space. |
| [Changes](mods/workspace-changes/README.md) | Review diffs and outgoing commits across repositories. |
| [PRs](mods/pull-requests/README.md) | See your open PRs and review requests, and hand the next step to an agent. |
| [Beads](mods/workspace-changes/README.md#beads) | Browse tasks, acceptance criteria and comments without claiming work. |
| [Link Hints](mods/link-hints/README.md) | Open or copy a link on screen without the mouse. |
| [Servers](mods/project-spaces/README.md#servers) | Find local dev servers and Compose ports for the active Space. |
| [Usage](mods/account-usage/README.md) | Check Claude and Codex limits and your OpenRouter balance. |

## Quick start

Tested on **Herdr App 0.1.21**. Requires POSIX, Python 3.10+, Make and symlinks.
Start Herdr once, then preview the installation from this checkout:

```sh
make apply-plan
```

Review the proposed links. If they look right:

```sh
make apply
make verify-apply
```

Select **Workbench** in Herdr. The installer leaves existing layouts, shortcuts and sessions alone.

[Setup](docs/guide.md#setup) · [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts) · [Upgrading](docs/guide.md#upgrading) · [Development](docs/guide.md#development)

## Related projects

- [ai-tools](https://github.com/flurdy/ai-tools) — workspace discovery and quota helpers.
- [agent-skills](https://github.com/flurdy/agent-skills) — Herdr guidance and multi-store Beads discovery.
- [pi-statusline](https://github.com/flurdy/pi-statusline) — a Pi footer with matching account gauges.

## Credits

- **Workbench** adapts the default [Herdr App](https://github.com/herdrdev/herdr-app) layout. **Workspace Tabs** extends Herdr’s `sheet-tabs` so each Space remembers its selected tool. **Changes** adapts Herdr’s diff viewer to review changes across repositories.
- **Project Spaces** builds on Spaces Sidebar from [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools), adding project bookmarks and Git status indicators.
- **T3 Inbox** adapts [Herdr T3 Inbox](https://github.com/JinJieBeWater/herdr-t3-inbox) to put running agents ahead of finished and idle ones and give each agent a distinct colour.
- **Huntaway** uses the inbox mod from [Herdr Threads](https://github.com/Hon-Lu/herdr-threads) without changing its code.
- **Link Hints** simplifies [Herdr Inline Selectors](https://github.com/diegoeche/herdr-link-hints) to focus on opening and copying web links.

See [upstream.json](upstream.json) for community mod versions and changes, and [NOTICE](NOTICE) for attribution and licence details.

## License

[Apache-2.0](LICENSE) · [Third-party credits](NOTICE) · [Lucide and Feather icons](LICENSE-LUCIDE)
