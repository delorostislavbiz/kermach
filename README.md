# Kermach

Terminals for Claude Code and Codex on Electron. Each project opens in its own window.
Agents run in a separate background process, so they keep working when you close the window.
Open the window again and the tabs with their output are still there.

Tested on Windows 10 and 11, 64-bit.

Українською: [README-uk.md](README-uk.md).

Reviewing this code or deciding whether to install it? Read [FOR-REVIEWERS.md](FOR-REVIEWERS.md) (Ukrainian):
what it is, strengths and weaknesses, who should not install it.

## What it does

The full description of every feature is in [FUNCTIONS.md](FUNCTIONS.md) (Ukrainian). In short:

- Project list: each project has its own colour and icon and opens in its own window. Groups, pinning, search.
- A project window holds tabs for Claude, Codex and other agents (Gemini, Grok, Antigravity) and a plain PowerShell terminal. Layouts with 2–4 terminals.
- Agents do not stop when you close the window. After a reboot, Claude and Codex conversations continue from the same place.
- When an agent finishes or waits for an answer, you get a sound, a notification and a mark on the tab.
- Telegram: if you have not answered in Kermach for a few minutes, the agent's question arrives in your Telegram group. Your reply goes back to the agent.
- Dashboard: one window with all pinned projects in lanes — "Waiting for you", "Working", "Finished, not yet seen", "Quiet".
- The project's main tab receives messages about cards. Companion sessions can be opened next to it: separate tabs for one topic.
- Restore points: a snapshot of the project files after every agent reply, rollback with one button.
- Project copies (git worktree) for large or risky changes.
- The `kermach` command for agents: an agent can read the browser, start cards, search the code and see other tabs.
- Three themes: Termius Dark, Light and Dark. Light and Dark can follow the system.
- Plugins:
  - Roadmap — a board of project cards: a card can be handed to an agent, and a separate checker verifies that it is done. A stalled card does not sit silently: the app reports it to the main tab;
  - Tasks — a to-do list for the human: due dates, repeats, labels, reminders;
  - History — past conversations with agents, search and resume;
  - Credits — tasks and request batches on API credits: monthly spend, remaining balance, batch results in the project folder;
  - a stream scene: a page for OBS that shows agents working on the cards of a chosen project (off by default);
  - built-in browser: the agent reads the page and, with your permission, clicks and fills in fields;
  - automations: scheduled tasks for an agent through Windows Task Scheduler;
  - Files — the project folder tree and search;
  - Git — branch, changed files, line-by-line changes;
  - Markdown editor;
  - remaining Claude and Codex limits;
  - Prompts — which instruction files the agent will receive;
  - interface in Ukrainian, English and German;
  - a coloured frame for the project window.

## Requirements

- Windows 10 or 11, 64-bit.
- [Claude Code](https://claude.ai/code). Codex is optional and installed separately.

The Windows installer is `Kermach-Setup.exe` in [Releases](https://github.com/delorostislavbiz/kermach/releases).
An update installs over the previous version; settings and projects are kept.

## Development

This is the `kermach-next` branch: an experimental branch with its own toolchain and build. The stable app is built from `main`.

Prerequisites:

- Node.js 24 (22.18 is the minimum). The app itself runs on the Node.js built into Electron.
- pnpm 12. The exact version is pinned in `package.json` (`packageManager`); `corepack enable pnpm` picks it up.

```
pnpm install            # dependencies, flat node_modules (nodeLinker: hoisted)
node -e "require('electron')"   # Electron downloads its binary on first use, not at install time
pnpm run verify:layout  # files the installer relies on are real files, no links
pnpm run verify:pty     # node-pty loads under Node and under Electron-as-Node
pnpm run typecheck      # TypeScript 7 over daemon/ (must be clean), main/ and bin/ (baseline)
pnpm run check          # format and lint, new code only
pnpm run test           # unit tests
pnpm start              # run the app from the source tree
```

`pnpm start` (`scripts/start.cjs`) makes the development build and starts the app on a sandbox: the channel `next`, the
data folder `.sandbox/data` of this tree and a daemon pipe of its own. It touches neither an installed Kermach nor an
installed Kermach-Next. In this sandbox there is no update check, no Task Scheduler, no automations started by tab
events, and no tray icon, sound or notifications. The daemon keeps running after the window is closed, and the next
`pnpm start` of the same tree connects to it again. To run the stable channel from a tree, name it by hand:
`KERMACH_CHANNEL=stable pnpm start`. Then the stable data folder and pipe are used, those of an installed Kermach.

The migration plan is in `docs/plan-migration-02-corrected.md`.

## Origins

Part of the code and working methods comes from [Orca](https://github.com/stablyai/orca), MIT licence.
What exactly and in which files: `main/THIRD-PARTY-orca.txt`; licences of third-party code: `THIRD-PARTY-NOTICES.txt`.

Code comments are in Russian; new comments in this branch are in English.

## Licence

MIT, the same as Orca. The text is in `LICENSE`.
