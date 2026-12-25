# Usage

Open **Usage** from the tab bar or the reminder above the left footer. **Refresh**
checks enabled accounts in parallel. Both views show **this computer’s accounts**,
even in a remote Space. They share one in-memory snapshot across Spaces.

- **Claude** shows session (5h) and weekly usage. In tight spaces the session wins
  unless the week is at least 80% used and higher. An expired reading is hidden.
- **Codex** shows the week used. Credits are not dollars.
- **OpenRouter** shows USD remaining, not usage. Open the panel for purchased and used totals.

Hover for exact values and open the panel for reset times. Gauges turn yellow at 40%
and red at 75%. A dash or **Unknown** is not zero. **Stale** or `~` means at least
15 minutes old. Closing Herdr or reloading the mod clears the readings.

## Local setup

Install the [ai-tools quota helpers](https://github.com/flurdy/ai-tools/tree/main/pi/quota)
with a sibling [pi-statusline](https://github.com/flurdy/pi-statusline) checkout.
Herdr needs `/usr/bin/env`, Node 22.19+ on `PATH` and a trusted host login environment.

- `~/bin/claude-quota` and `~/bin/codex-quota` use signed-in host CLIs on `PATH`.
  They read Claude Code’s `/usage` and Codex `account/rateLimits/read`, not inference.
  Extra Claude profiles are opt-in. Never point host helpers at client folders.
- `~/bin/openrouter-quota` uses `secret-api-key` on `PATH` to read the selected keyring
  project’s `openrouter_management` entry for one credits request. The mod never receives the key.

## Configuration

By default checks are manual and only the main Claude account, Codex and OpenRouter
appear. To enable automatic checks,
create `account-usage.json` beside Herdr’s `settings.json`. In the Workbench checkout,
`make usage-config-plan` previews and `make configure-usage` creates the file using the
project name from `SECRET_API_KEY_PROJECT`. It won’t overwrite an existing file.

```json
{
  "autoRefresh": true,
  "openrouterProject": "example",
  "providers": ["claude", "codex", "openrouter"],
  "labels": {"claude": "Claude · personal"}
}
```

`providers` sets display order. Omitting `claude` from that list disables its extra
profiles too. Labels are for display only. `openrouterProject` is a project name visible in helper arguments,
**not a key**. If omitted, the helper uses `SECRET_API_KEY_PROJECT` from Herdr’s
environment. Keep this file local. Never put tokens, commands or paths in it.
Click **Refresh** after edits. Invalid settings stop checks before helpers run.

## Extra Claude profiles

Each extra profile gets its own card with separate limits and reset times.

![Example Usage panel showing independent session and weekly gauges for two Claude profiles](../../docs/usage.svg)

Add `claudeProfiles` to the local file. Each entry needs a short `label` (up to 40
characters) and **one** selector. For example, using fictitious values:

```json
{
  "claudeProfiles": [
    {"label": "One", "personalHost": "first"},
    {"label": "Two", "distrobox": "second"}
  ]
}
```

The panel shows these cards in order after Claude. The footer always uses the main
Claude account, even if its reading fails. Remove the old `claude-secondary` entry
from `providers` and `labels` when migrating. If still enabled, it shows a migration
message and never runs a helper.

Selectors are distinct within each type. Use 1–128 ASCII letters, digits, dots,
underscores or hyphens, starting with a letter or digit. Profiles require `python3`
on the host. Choose only environments you trust and are authorised to query:

- **`personalHost`** explicitly opts in a personal host login. The selector names
  an existing private directory `~/.claude-profiles/<selector>` owned by you (mode
  `0700`). Sign in separately with that `CLAUDE_CONFIG_DIR`. The launcher rejects
  linked profile directories and linked credential files and runs the usual host
  helper with that directory and a minimal environment. It cannot verify who owns
  the account. Never register a client login here.
- **`distrobox`** names a running, local, rootless Podman Distrobox with a separate
  home (`--home`). Install `~/bin/claude-quota` and its dependencies **inside the
  box**. Node and Claude must be on the box’s non-interactive PATH (including
  `~/.local/bin` and `~/bin`); interactive shell setup is not loaded. The launcher
  uses `/usr/bin/podman`, verifies the exact name and Distrobox label, then runs
  the helper by container ID as your UID. It never starts a box, asks the host to
  read the box’s credentials or falls back to a host login. Distrobox may still
  mount host files; a separate home does not make it a security sandbox.

Automatic checks run on first display and every five minutes while the reminder or
panel is visible, not on the narrow rail alone. This includes configured extras.
Failures back off independently for 5, 10, 20, then 30 minutes. An unexpected Claude
response pauses only that profile’s automatic checks; investigate before refreshing
or reloading. Set `autoRefresh` to `false` to return to manual checks.
