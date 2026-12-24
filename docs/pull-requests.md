# Pull requests

Choose **PRs** in the right panel to see **My open PRs** and PRs **Waiting for my review**, for the repositories in this Space’s workspace.

It starts **off**. Click **Turn on** once per workspace; **Turn off** is at the bottom. Until then it only reads local Git remotes and never contacts GitHub.

- Click a PR to open it in the browser.
- **CI**, reviews, open comment threads and being behind or in conflict are shown in words. Anything GitHub didn’t answer says **unknown**.
- **↻** reads GitHub again. So does opening the panel when the last reading is over two minutes old. Nothing runs in the background.

## Handing work to an agent

A button appears only when a PR needs it. Clicking **copies** a command. Nothing is sent.

| Button | Shown when | Command |
| --- | --- | --- |
| Address comments | Open threads or changes requested | `/review-comments github.com/owner/repo#12` |
| Request review | Not a draft, and nobody has been asked | `/request-review <PR link>` |
| Rebase | Behind its base or in conflict | `/rebase` |
| Review | Someone asked you, and it isn’t a draft | `/review-pr github.com/owner/repo#12` |

After copying, you can pick an **idle** agent in this Space to send it to. That types the command and presses Enter, so the agent starts work. Herdr checks again at that moment and types nothing if the agent is no longer idle. **Rebase** is copy-only because it acts on whichever branch is checked out.

The panel itself never merges, approves, comments or changes a PR.

## What it needs

- [GitHub CLI](https://cli.github.com) signed in with `gh auth login`, plus `jq`, Git and Python 3.10+. `gh` and `jq` can be on Herdr’s `PATH`, in `~/.local/bin` or in the usual Homebrew folders.
- The `pr-status` and `wrap-up` skills from [agent-skills](https://github.com/flurdy/agent-skills) in `~/.agents/skills`. The commands above also come from there.

Repositories on any number of GitHub Enterprise hosts are included once you run `gh auth login --hostname <host>` for each. Settings from a project’s `.envrc` may not reach Herdr. This has not been tried on a real Enterprise host yet. A missing tool, sign-in, network or rate limit problem is named in the panel. If a refresh fails, the previous list stays, marked with its time.

**Limits:** local Spaces only, and your 100 most recently updated open PRs per host. Review requests take several seconds. PRs from forks can show **Sync unknown**.

## Adding it to an existing layout copy

`make prs-plan` previews the change. `make enable-prs` installs the mod if needed, backs up a matching standalone layout under `.herdr-mods-backup/prs-*/layouts/` and adds the panel. Run `make update` first so the tab bar knows about the button.
