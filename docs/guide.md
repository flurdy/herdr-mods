# Using Workbench

## Setup

Follow the [quick start](../README.md#quick-start). For a different Herdr home, set
`HERDR_APP_HOME` to its absolute, physical path first. Keep the checkout in place:
editing a linked file also edits the checkout.

The installer links missing mods and the layout. It leaves matching copies in place
and refuses conflicts. See [each mod’s README](../README.md#whats-included) for
optional tools and settings.

## Keyboard shortcuts

| Shortcut | Action | Setup |
| --- | --- | --- |
| Alt+↑ / Alt+↓ | Follow inbox order, including folded agents | Built in |
| Ctrl+Shift+S | Settle or restore an agent | Optional |
| Ctrl+Shift+I | Focus the first Huntaway alert | Optional |
| Ctrl+Shift+H | [List links](../mods/link-hints/README.md) on the focused terminal | Optional |

Check for conflicts before merging the three `layout:workbench` bindings from
[keys.json](../keys.json). It’s a fragment, **not a replacement** for your keys.

## Upgrading

- **Linked files** follow the checkout. Preview missing links with `make apply-plan`.
- **Standalone mods:** review `make update-plan` before running `make update`. It skips
  linked or missing mods, layouts and keys. Restore replaced or removed files from
  `.herdr-mods-backup/<UTC time>/` in the Herdr home if needed.

Herdr reloads mods as files change. Check `herdr-app status` afterwards.
Keep local settings, bookmarks, session data and caches out of the checkout.

## Development

`make check` runs the JavaScript and Python suites and loads each mod in a disposable
Herdr home. It needs Node 22.19+ and `herdr-app` on `PATH`. Check interactive layouts in the app too.

The installer doesn’t download mods. When updating [vendored mods](../upstream.json),
compare upstream changes, retain local sidebar changes and T3’s `place: none`, and
check the [credits](../NOTICE).
