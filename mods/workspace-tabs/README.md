# Workspace Tabs

**Files**, [Changes](../workspace-changes/README.md), [PRs](../pull-requests/README.md),
[Beads](../workspace-changes/README.md#beads) and [Usage](../account-usage/README.md)
share the right panel. Click the active button to close it. Each Space remembers
its selection without changing other layouts or the welcome screen.

Buttons shrink to icons, then hide to leave room for a terminal tab.
In **Settings → Look**, you can hide **Minimise**, **Maximise** and **Close**
individually. All three show by default.

## Wallpaper

To show blurred desktop wallpaper behind terminals, preview `make wallpaper-plan`
in the Workbench checkout. `make enable-wallpaper` backs up a **standalone** layout
copy and adds the setting. It doesn’t support linked layouts.

In **Settings → Look**, set **Wallpaper** to **Subtle** (6%), **Medium** (10%), **Strong** (15%)
or **Off** (default).
Blur needs compositor support. The sidebar, bars, right panel and programs that
paint their own backgrounds stay solid. Pane headers and tabs stop taking the
program’s colour while Wallpaper is on. With the setting installed and pane gaps
off, corners stay square even when Wallpaper is off.

While enabled, the tab bar updates `colors.background` in `layouts/workbench.json`
to match the theme. **Turn Wallpaper off before replacing or removing the tab bar.**

Adapted from [Herdr App](https://github.com/herdrdev/herdr-app)’s `sheet-tabs`.
