# Usage

Click **Usage** in the tab bar or the reminder above the left footer. **Refresh** checks each enabled host account once, in parallel. Readings appear independently. Both views share one in-memory snapshot across Spaces, including remote ones: the figures always describe **this computer’s accounts**, not the selected terminal, Pi session or project.

Automatic checks are opt-in. With `autoRefresh` enabled, the first visible reading starts a check, then checks run every five minutes while the reminder or details are visible. The narrow rail alone does not count. Window visibility follows Herdr: on Wayland a compositor may not report a covered window as suspended. Returning after a missed check starts one check, not a catch-up burst. **Refresh** bypasses the schedule, never an in-flight check.

At 230px or wider, the reminder groups the **5h** session and all-models week (**wk**) under one Claude heading. Below 230px it shows the session unless the week is at least 80% used and higher than the session. At any width, if either window is missing or expired, it uses the other. No account-type detection or extra requests are needed.

Codex shows the week **used**; OpenRouter shows USD **remaining**. A narrow rail keeps just the gauge and tooltip. The right panel shows individual windows, local reset dates and time remaining. As in Pi’s footer, gauges round the percentage to the nearest whole number before choosing green (below 40%), yellow (40–74%) or red (75% and up). A partly used segment counts as filled. The reminder shows bars without percentages. Hover or open Usage for the exact values. When space is tight it shortens OpenRouter to **OR** and rounds to whole dollars, keeping cents below $1. The paired Claude gauges use three segments each from 230px through 269px and five from 270px. A single Claude gauge and Codex always use five segments. Only Claude needs a window label in the reminder; the Codex tooltip still identifies the weekly limit. OpenRouter stays green when fresh, dim when stale. Codex credits are not dollars. OpenRouter shows the helper’s derived balance and reported purchased and used totals, not a percentage or a reset.

- A dash or **Unknown** is not zero. A passed reset hides the old percentage. **Stale** and `~` mark snapshots at least 15 minutes old. Refresh again for new data. Closing the app or reloading the mod clears the snapshot.
- A failed lookup replaces only that account’s previous numbers with an error. Automatic retries back off per provider (5, 10, 20, then 30 minutes). An unexpected Claude `/usage` response stops automatic Claude checks; investigate before manually refreshing or reloading. The second Claude profile is deliberately **Unavailable**: no client credential reads, container lookup or startup. Do not point a host helper at a client folder.

## Local setup

Use the [ai-tools quota helpers](https://github.com/flurdy/ai-tools/tree/main/pi/quota) with their sibling `pi-statusline` checkout. The mod expects the standard `~/bin/claude-quota`, `~/bin/codex-quota` and `~/bin/openrouter-quota` executables, `/usr/bin/env`, and Node 22.19+ on Herdr’s PATH. Use a trusted host login environment. The mod runs helpers from the host home without CLI profile or common API overrides. Each helper gets a 10-second budget; the host timeout is 13 seconds. Each check makes only one attempt per provider.

- Claude and Codex require signed-in host CLIs on PATH. The helpers use Claude Code’s local `/usage` and Codex `account/rateLimits/read`, not inference requests.
- OpenRouter requires `secret-api-key` on PATH and a non-secret `openrouterProject` below or, if omitted, `SECRET_API_KEY_PROJECT` in Herdr’s environment. A local selector is passed only to `openrouter-quota`. The helper uses the selected keyring project’s `openrouter_management` entry for a single credits GET. The mod never receives the key.

Optional **`account-usage.json` in the Herdr home**, beside `settings.json`, is read on first display and each refresh. With no file all four entries are shown and checks are manual. To enable polling and select the shell’s keyring project, `make usage-config-plan` previews and `make configure-usage` creates this file with `autoRefresh: true` and the project name from `SECRET_API_KEY_PROJECT` only. It never overwrites existing settings. To return to manual checks, set `autoRefresh` to `false`. Click **Refresh** after edits to re-read the file.

Omit `providers` for all four or list just the entries you want, in order. Labels are optional display names, not login selectors. For example:

```json
{
  "autoRefresh": true,
  "openrouterProject": "example",
  "providers": ["claude", "claude-secondary", "codex", "openrouter"],
  "labels": {"claude-secondary": "Claude · other"}
}
```

Keep this file local; never include tokens, paths or commands. Invalid configuration stops the refresh before any helper runs. `openrouterProject` is a project name, **not a key**; it will appear in the helper launch arguments. To support another provider, add a reviewed adapter to the registry in `mods/account-usage/model.js` with a fixed helper, expected JSON source and parser; configuration alone cannot authorize arbitrary programs.

## Existing standalone layouts

After refreshing standalone mods and enabling the [separate panel buttons](workspace-changes.md#existing-installations), preview `make usage-plan`. `make enable-usage` copies the new mod if missing, backs up the supported standalone layout under `.herdr-mods-backup/usage-*/layouts/` and inserts both blocks. It leaves the Spaces/Agents divider, original footer, other tools and keys alone. Restore the layout backup to hide both views; the undocked mod can stay installed. For linked layouts review `make apply-plan` for the missing link instead.
