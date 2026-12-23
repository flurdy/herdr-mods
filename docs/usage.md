# Usage

Click **Usage** in the tab bar or the reminder above the left footer. **Refresh** checks each enabled host account once, in parallel. Opening either view, switching Spaces and waiting do not make requests. The same in-memory snapshot follows you across Spaces, including remote ones: the figures always describe **this computer’s accounts**, not the selected terminal, Pi session or project.

The reminder shows the Claude all-models week and Codex week **used**, plus OpenRouter USD **remaining**. A narrow rail keeps just the gauge and tooltip. The right panel shows individual windows, local reset dates and time remaining. Bars turn amber at 75% and red at 90%. Codex credits are not dollars. OpenRouter shows the helper’s derived balance and reported purchased and used totals, not a percentage or a reset.

- A dash or **Unknown** is not zero. A passed reset hides the old percentage. **Stale** and `~` mark snapshots at least 15 minutes old. Refresh again for new data. Closing the app or reloading the mod clears the snapshot.
- A failed lookup replaces only that account’s previous numbers with an error. The second Claude profile is deliberately **Unavailable**: no client credential reads, container lookup or startup. Do not point a host helper at a client folder.

## Local setup

Use the [ai-tools quota helpers](https://github.com/flurdy/ai-tools/tree/main/pi/quota) with their sibling `pi-statusline` checkout. The mod expects the standard `~/bin/claude-quota`, `~/bin/codex-quota` and `~/bin/openrouter-quota` executables, `/usr/bin/env`, and Node 22.19+ on Herdr’s PATH. Use a trusted host login environment. The mod runs helpers from the host home without CLI profile or common API overrides. Each helper gets a 10-second budget; the host timeout is 13 seconds. There is no retry.

- Claude and Codex require signed-in host CLIs on PATH. The helpers use Claude Code’s local `/usage` and Codex `account/rateLimits/read`, not inference requests.
- OpenRouter requires `secret-api-key` on PATH and `SECRET_API_KEY_PROJECT` set in Herdr’s environment. The helper uses the selected keyring project’s `openrouter_management` entry for a single credits GET. The mod never receives the key.

Optional **`account-usage.json` in the Herdr home**, beside `settings.json`, is read on each refresh. With no file all four entries are shown. List just the entries you want, in order. Labels are optional display names, not login selectors. For example:

```json
{
  "providers": ["claude", "claude-secondary", "codex", "openrouter"],
  "labels": {"claude-secondary": "Claude · other"}
}
```

Keep this file local; never include tokens, paths or commands. Invalid configuration stops the refresh before any helper runs. To support another provider, add a reviewed adapter to the registry in `mods/account-usage/model.js` with a fixed helper, expected JSON source and parser; configuration alone cannot authorize arbitrary programs.

## Existing standalone layouts

After refreshing standalone mods and enabling the [separate panel buttons](workspace-changes.md#existing-installations), preview `make usage-plan`. `make enable-usage` copies the new mod if missing, backs up the supported standalone layout under `.herdr-mods-backup/usage-*/layouts/` and inserts both blocks. It leaves the Spaces/Agents divider, original footer, other tools and keys alone. Restore the layout backup to hide both views; the undocked mod can stay installed. For linked layouts review `make apply-plan` for the missing link instead.
