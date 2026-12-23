# Workspace Changes

Review local Git changes and outgoing commits beside your terminal. Start with one checkout, or see a workspace and its linked repositories together. Pick a file to read its patch without losing your place in the list.

![Workspace Changes](preview.png)

## What you see

- A **40px toolbar** switches between Workspace and Focused, with refresh on the right. Use the current theme’s selected background and dim unavailable choices.
- A scrolling list shows the checkout, branch, changed file count and cached upstream arrows. Use 32px rows, 13px text and 11px chevrons. Alternate worktrees get a second line for the branch and 44px rows.
- In Workspace, keep the **ROOT** row above a divider, then show conflicts and dirty repositories before outgoing work. Fold clean, synced members together.
- Group 26px file rows under Conflict, Staged, Unstaged and Untracked. Use green for additions, red for deletions and conflicts, and the theme’s warning colour for modifications. Show outgoing commits under a green heading with semibold subjects and muted filenames.
- A selected file opens a lower pane with its path and a scrollable patch. Use 12px monospace text on 20px lines, green additions, red deletions and a raised background for hunk headers. The footer says **Read only** and explains the arrows.

## How it behaves

- Without a workspace, **Focused** follows the active terminal’s checkout. Hover the dimmed Workspace button for the reason. With a valid workspace, start in Workspace. Remote Spaces show a local-only message.
- Expand a repository to see files and load outgoing subjects. A single commit expands automatically. Click a subject for its files or a file for its individual patch. Click the file again or **×** to close. Hover for full paths, commit status or tracking details.
- **Other worktrees** loads linked checkouts on first expansion. Refresh, reopen or change scope to rescan. Ignore stale results and discard hidden queued work. No background Git polling, custom keys, agent status handling or Git write controls.

## Built from

**Install:** Review the folder first. Copy only `mods/workspace-changes/` into the Herdr home, without overwriting an existing mod. Keep the directory name. Run `herdr-app check` on that folder. In Herdr, duplicate the shipped `main` layout and edit the copy, never the original.

Find `panel` → `panel-body` (stack) → `changes` (block). Replace just the block’s `content.mod` value, keeping the IDs and existing props:

```json
{"id":"changes","type":"block","content":{"mod":"workspace-changes","props":{"bare":true}}}
```

Show **Changes** in the stock tab bar. If the button is missing, enable it in Herdr’s welcome panel choices. No other Workbench mod, workspace file, account login or Beads installation is needed.

**Runtime:** `main.js` uses GPUI flex rows, virtual patch lines, scrollbars and the two local SVGs. `model.js` manages selections and the two-slot read queue. Use Herdr’s `layout`, `window`, `spaces`, `focused`, `props`, `theme`, `settings`, `checking`, `appHome`, `shared` and `exec`. A recent optional `project-spaces.changes` request opens Workspace for the active Space. No layout commands or shared-state writes are needed.

**Programs and reads:** On POSIX, launch `python3 -IB` (Python 3.10+) on the bundled `workspace_git.py`. It runs local Git (`rev-parse`, `status`, `log`, `show`, `diff`, `ls-files`, `worktree list`). It reads checkout paths, Git metadata and cached refs, working files, and selected untracked regular text files. There is no fetch, pull, push, hosting API or account lookup.

**Optional Workspace:** Look for `workspace.json` at the Space’s starting folder, then above the focused directory. Remember and revalidate member checkouts within the Space. For example, a Git root with a real `repos/` directory and a relative symlink `repos/tiles` to a separate sibling checkout can use:

```json
{"version":1,"name":"Atlas","repositories":[{"name":"tiles","path":"repos/tiles","role":"service"}]}
```

Use unique lowercase hyphenated names and `primary` or `service` roles. No workspace generator is required.

**Optional Beads:** Off by default. A separate `beads` block in the same stack uses this mod with `props.beads: true`. The host layout must expose a way to select it. `bead-view.js` shows filterable task groups and a lower inspector; **Copy ID** writes only the selected ID to the clipboard. This view alone runs `beads.py` with Python, reads local Beads metadata and routing configuration, and runs `bd --readonly --sandbox` list and blocked queries, including comments on selection. Use a compatible local Dolt store. Workspace Beads additionally runs the installed `~/.agents/skills/next/scripts/next-select stores` resolver. Never execute a resolver from a checkout. Missing tools must not affect Git.

## Watch out

- Use trusted local checkouts and Git configuration. Protocols, lazy fetching, optional locks, hooks, external diffs and text conversion are disabled; Git filters can still run. Arrows reflect the last fetch, not live server state.
- Keep the stack and block IDs above. Show setup guidance on unsupported layouts, not a blank view. Guard checks and hidden or inactive panels before starting reads. Running reads may finish.
- Limit Workspace to 256 registrations. Allow 10 seconds per Git scan, 3 seconds per Git command, 2 MiB per result or untracked file, 500 paths, 100 outgoing commits and 1,500 preview lines. Flag incomplete results. Never follow untracked symlinks. Selected merge patches use Git’s first-parent diff mode.
- Optional Beads reads have a 15-second scan budget, 4 seconds per command and a 500-row limit per group per store. Do not start servers, sync stores or claim tasks.

## Done when

1. In a copy of `main` with only this extra mod, open a local Git checkout without a manifest. Focused lists staged, unstaged and untracked changes. Each opens the correct preview.
2. A checkout one commit ahead of its cached upstream shows that subject, its files and their patches. Switching Spaces mid-read never shows the previous checkout’s results.
3. A valid manifest shows the root and registered members. A broken member reports an error. The Git view works without `bd` or the resolver.
4. Switching to Files or closing the panel stops new reads. A misplaced block explains where to put it. The shipped layout and keybindings remain unchanged.
