# Herdr Workbench

A project-first layout for [Herdr App](https://github.com/herdrdev/herdr-app).
See which agents need you, switch projects and review changes without leaving the terminal.

![Illustrated layout with example projects and agents on the left, a terminal in the middle and Git changes on the right](docs/layout.svg)

## What’s included

| Tool | What you can do |
| --- | --- |
| [Project Spaces](docs/guide.md#spaces) | Reopen projects from bookmarks and spot commits to push or pull. |
| [T3 Inbox](docs/guide.md#agents) | See who needs input before checking on running agents. |
| [Huntaway](docs/guide.md#agents) | Jump to blocked agents from the notification bell. |
| [Workspace Tabs](docs/workspace-changes.md) | Keep a different tool open in each Space. |
| [Changes](docs/workspace-changes.md) | Review diffs and outgoing commits across repositories. |
| [PRs](docs/pull-requests.md) | See your open PRs and review requests, and hand the next step to an agent. |
| [Beads](docs/workspace-changes.md#beads) | Browse tasks, acceptance criteria and comments without claiming work. |
| [Link Hints](docs/guide.md#link-hints) | Open or copy a link on screen without the mouse. |
| [Usage](docs/usage.md) | Check Claude and Codex limits and your OpenRouter balance. |

## Quick start

Already using the trial layout? [Migrate to Workbench first](docs/guide.md#migrating-to-workbench).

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

[Setup and optional tools](docs/guide.md) · [Keyboard shortcuts](docs/guide.md#keyboard-shortcuts) · [Upgrading](docs/guide.md#upgrading) · [Development](docs/guide.md#development)

## Related projects

- [ai-tools](https://github.com/flurdy/ai-tools) — workspace discovery and quota helpers.
- [agent-skills](https://github.com/flurdy/agent-skills) — Herdr guidance and multi-store Beads discovery.
- [pi-statusline](https://github.com/flurdy/pi-statusline) — a Pi footer with matching account gauges.

## License

[Apache-2.0](LICENSE) · [Third-party credits](NOTICE) · [Lucide and Feather icons](LICENSE-LUCIDE)
