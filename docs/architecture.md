# Kermach — architecture (main after Migration 04, the new pages of Migration 05)

Written first as a snapshot of v1.0.9, the reference point before any refactoring (TypeScript, Effect, a UI
framework). Describes what *is*, not what should be. Since the cutover (ADR 0005, 11.12.2026) the daemon is the
Effect daemon: sections 3 and 4 describe it, section 13 lists what migrations 02 and 03 added around the app, and
section 14 is the map of the daemon (S11 of plan 03, 12.12.2026). Section 15 is the map of main after Migration 04
(14.12.2026, `main` after #77), and sections 3, 5 and 7 point at it. Section 16 is the map of the new pages of Migration 05
(23.12.2026; the legacy pages went in its step S10). The other sections are the baseline of v1.0.9; they still hold for the plugins' own code.

## 1. What the product actually is

A **Windows desktop "terminal host" for CLI coding agents** (Claude Code, Codex, Gemini, Grok, …).
The agents run as real CLIs inside pseudo-terminals; Kermach does not talk to model APIs for the
main workflow (the "Credits" plugin is the exception). Kermach's job is to:

- keep agent terminals alive independently of windows (a background daemon),
- *observe* agents (hooks, OSC sequences, window titles, screen scraping) to derive a state
  (`working | waiting | done | error | exited`) and notify the human (sound, toast, Telegram),
- organise work around projects (one window per project, tabs, layouts, worktrees, restore points),
- orchestrate agents via plugins — above all the **Roadmap** (cards → agent tabs → grader).

So it is **terminal-first, observation-driven**, not chat-first. The "conversation" lives inside the
agent CLI; Kermach sees summaries (`prompt`/`reply` text from hooks, ≤300 chars).

## 2. Size and shape

A snapshot of v1.0.9; how the build and the checks in the repository stand today is in sections 13–16.

~72k lines of plain JavaScript (CommonJS), no build step, no bundler, no tests in the repo,
no TypeScript config. 149 of 169 source files have `// @ts-check` + JSDoc (but nothing runs the checker).
Comments are in Russian, UI strings uk/en/de/ru, commit messages in Ukrainian.

| Area | LOC | Role |
|---|---:|---|
| `main/` | 14.2k | Electron main process: windows, IPC, daemon link, plugin host, settings, updates, Telegram |
| `daemon/` | 3.7k | Terminal daemon (node-pty owner), hook receiver, protocol |
| `renderer/` | 8.5k | Window pages: vanilla DOM + xterm.js |
| `bin/` | 2.0k | `kermach` CLI used *by agents* inside terminals |
| `plugins/roadmap` | 18.6k | Card board, prompt builder, grader, waves, codemap (tree-sitter) |
| `plugins/*` (other 15) | 25k | tasks, history, credits, browser, git, files, automations, limits, … |

God-files: `roadmap/main.js` 6.4k, `roadmap/window.js` 3.9k, `roadmap/board.js` 3.1k,
`daemon/daemon.js` 2.4k, `main/terminals.js` 2.3k, `renderer/project-page.js` 2.2k.

## 3. Processes

```mermaid
flowchart LR
  subgraph User session
    D["Daemon<br/>Kermach.exe ELECTRON_RUN_AS_NODE<br/>dist/daemon-next.cjs --channel …<br/>(one per OS user and channel)"]
    PTY1["claude (PTY)"]
    PTY2["codex (PTY)"]
    PTY3["pwsh (PTY)"]
    D --- PTY1 & PTY2 & PTY3
  end
  subgraph Electron app
    M["Main process<br/>dist/main/main.js (from main/*.ts)"]
    W1["Projects window<br/>renderer/projects.html"]
    W2["Project window(s)<br/>renderer/index.html"]
    DW["Dashboard window"]
    EW["exec-worker<br/>(worker_threads)"]
    CM["codemap<br/>(utilityProcess)"]
    PW["User plugins<br/>(Web Worker sandbox)"]
  end
  M <-- "named pipe, JSON lines<br/>protocol v1 + key" --> D
  PTY1 -- "HTTP hooks 127.0.0.1<br/>+ token" --> D
  M <-- "IPC via preload bridge<br/>window.kermach" --> W1 & W2 & DW
  W2 <-- postMessage --> PW
  M --- EW & CM
  CLI["kermach CLI<br/>(bin/, run by agents)"] -- "pipe to main" --> M
  M -- "Telegram, updates" --> NET((internet))
```

1. **Daemon** — the Effect daemon (`daemon/next/`, bundled to `dist/daemon-next.cjs`; section 14), started by main as
   Node (`ELECTRON_RUN_AS_NODE=1`) with `--channel stable|next`, one per OS user and channel. Without the file the
   window shows an error that names it (`daemonEntry()` in `daemon/client.js`); there is no other daemon to fall back
   to. It owns all PTYs (node-pty), 5000-line scrollback via `@xterm/headless` + serialize, persists
   `sessions.json`, exits after idle with no terminals and no clients. The daemon of v1.0.9 (`daemon/daemon.js`)
   is kept only as a frozen copy for the tests, `test/fixtures/legacy-daemon/` (ADR 0005). Also runs an **HTTP hook receiver**
   on a random localhost port: Claude Code / Codex hooks (`UserPromptSubmit`, `PermissionRequest`,
   `Notification`, `Stop`, `StopFailure`, Codex `SessionStart`) POST there; this is how agent state and
   session IDs are learned. Writes `hooks-settings.json` for `claude --settings`.
2. **Main process** (`main/`, TypeScript built to `dist/main/`; section 15) — single instance (own pipe, not Chromium's
   lock), all windows, 93 IPC channels on one contract adapter, one daemon client (`DaemonLink`, reconnect/poll),
   plugin host, settings, sounds, notifications, Telegram relay, auto-update, Windows Task Scheduler automations
   (`--automation` mode runs headless and skips the whole app).
3. **Renderers** — Projects window, Project windows (one per project; this invariant matters:
   the daemon holds one subscription per *client × terminal*, and main is one client), Dashboard,
   plugin windows (browser editor, tasks, automations). Custom scheme `kermach-app://`, strict CSP,
   `contextIsolation` + sandbox, everything goes through the preload (`main/preload.ts`, built to `dist/main/preload.cjs`;
   `window.kermach`, typed from `contract/`).
4. **Helpers** — `exec-worker.js` runs `execFile` off the main thread (CreateProcess can stall
   0.4–1.5 s on Windows and would freeze all windows), `hang-watch.js` wraps sync fs/child_process calls
   to detect main-thread stalls, codemap tree-sitter indexer in a `utilityProcess`.

## 4. Daemon protocol (`daemon/protocol.js`)

The wire of v1.0.9, unchanged by the cutover: every scenario talks to the daemon through the client of the app,
`daemon/client.js`, and the installer smoke (`build/smoke-install.cjs`) updates the published 1.0.9 while its legacy daemon
runs with a tab open.

- Transport: Windows named pipe `\\.\pipe\kermach-<user>`, in channel `next` `kermach-next-<user>` (Unix socket on
  macOS), JSON object per line.
- Request `{ id, cmd, ...}` → reply `{ id, ok, ...}` / `{ id, ok:false, error }`; events `{ ev, ... }`.
- First message must be `hello` with `PROTOCOL_VERSION` (=1) and the key from `daemon.key`.
- Commands: `create, attach, detach, write, resize, read, list, update, kill, seen, runs, sleep,
  shutdown, codexHook`.
- Events: `data, created, updated, state, hook, seen, exit`.
- Terminal record carries `meta` (kind, project, claudeSessionId/codexSessionId), `state`, `stateAt`,
  `unseen`, last `prompt`/`reply`, last `hook`.
- What the daemon sends is described with Effect Schema (`daemon/next/core/protocol.ts`) and checked in unit tests
  against frames recorded from the legacy daemon; the running daemon does not validate with it. What it receives is
  read softly (`core/command.ts`), as legacy did: the app depends on numbers accepted for texts and unknown fields
  ignored. Main reads the wire through `main/daemon-wire.ts`, a TypeScript client line for line the one of
  `daemon/client.js`; the tray, the CLI and plugins still use `daemon/client.js` itself (ADR 0007).

State derivation ("by"): `hook` > `osc9` > `title` > `input` > `screen` (Codex status line parsing).

## 5. Main process modules (selected)

The modules of v1.0.9, now `.ts` files of the same names; `terminals` is split (section 15).

| Module | Responsibility |
|---|---|
| `terminals.js` | Bridges windows ↔ daemon terminals; tab revive (`claude --resume <id>`, `codex resume <id>`) after reboot |
| `tabs.js`, `layout.js`, `window-state.js` | Tab order/meta in `tabs/<project>.json`, 2–4 split layouts |
| `projects.js`, `projects-window.js`, `new-project.js` | Project registry `projects.json`, look (color/icon), groups |
| `agents.js`, `agent-limits/*`, `claude-limits.js`, `codex-limits.js` | Agent catalog, discovery, usage-limit pollers for ~12 agents |
| `attention.js`, `sound.js`, `notify.js`, `telegram.js`, `tasks-badge.js` | "Waiting for you" signalling |
| `worktree.js` | git worktree copies |
| `plugins.js`, `plugin-bridge.js` | Plugin discovery and main-side plugin host |
| `settings.js`, `i18n.js`, `ui-themes.js` | Settings bag, translations, themes |
| `update.js`, `single-instance.js`, `stop-all.js`, `hang-watch.js`, `start-watch.ts` (a window without `ready-to-show`, D-063), `page-priority.ts` (the page process of a window that opens, D-064), `first-look.ts` (the look of the first picture of both new pages, D-065, D-068) | Lifecycle & robustness |

## 6. Renderer

This section is the legacy pages (`renderer/index.html`, `renderer/projects.html`) as they were. Migration 05 removed them in
S10; the pages of the program are those of section 16.

- No framework. Each page is an IIFE that reads `window.kermach`, builds DOM with
  `createElement`/`innerHTML` template strings (manual `esc()` escaping) and `onclick`/`addEventListener`.
  Roughly: renderer 76 `createElement`, 37 `innerHTML`; plugins 144 / 120.
- Scripts are plain `<script>` tags, globals (`window.Icons`, `window.Keys`, `window.Dialogs`),
  xterm loaded straight from `node_modules`.
- Terminal rendering: one `xterm.js` (WebGL addon) per tab; hidden tabs keep receiving data.
- State is scattered in closures, DOM and `localStorage`; re-render is manual ("repaint" functions).

## 7. Plugin system

Since Migration 05 the project window hosts the plugins in `renderer/next/src/plugins/` (section 16).

A plugin is a folder with `plugin.json` (`name`, `window`, optional `main`, `enabled`, `lang`).

- **Built-in plugins** (`plugins/`): window code is injected as `<script>` into the project page and gets a
  `host` object — slots `host.side / right / bottom / pages`, `host.terminals`, `host.onTerminals`,
  `host.call(cmd,…)`, `host.on(event)`, `host.project`, and in v1.0.9 `host.bridge` (= full `window.kermach`). Since
  Migration 04 `host.bridge` is gone: built-in plugins get named capabilities, `host.caps` (ADR 0008).
  The `main` part is `module.exports = (ctx) => ({ handle(cmd, ...args), stop() })`, instantiated per open
  project; `ctx` gives project, dataDir, settings bag, log, `send(event)`, `openTab`, `terminals()`,
  `onState`, `agents()`.
- **User plugins** (`%APPDATA%\Kermach\plugins`): off by default; window code runs in a **Web Worker**
  with network/fs stripped and talks to the page only by messages (`load/start/stop/terms/reply/event/click`);
  the main part loads only with an extra opt-in.
- One IPC channel pair for all plugins: `plugin:call` / `plugin:event`. Since Migration 04 the plugins own no other
  channel; `plugin.json` has `apiVersion` (missing means 1), and v1 is published in `contract/plugin.ts` and
  `docs/plugins-api.md` (ADR 0008).

## 8. Data and persistence

All in `%APPDATA%\Kermach` (or portable `data\` beside the exe), JSON files written ad hoc:
`settings.json`, `projects.json`, `sessions.json` (daemon), `tabs/<id>.json`, `tabs/<id>.layout.json`,
`windows.json`, `telegram.json`, `hooks-settings.json`, `claude-rate-limits.json`, `credits/journal.jsonl`, `credits/projects/<sha1>.json`,
`credits/sent/<sha1>/cN.json`,
`plugins-data/<id>/…`, logs in `logs/`. Per-project data in `<project>/.kermach/` — notably
`.kermach/roadmap/` (markdown cards with a header format, `FORMAT.md`), which agents edit directly and
Kermach **polls** for changes.

## 9. Agent-facing surface

- `kermach` CLI (`bin/`), run by agents inside Kermach terminals, using env (`KERMACH_*`, tab key, pipe):
  browser read/act, roadmap commands (`kermach roadmap answer`), tasks, code search (codemap), other tabs.
- Prompt templates (markdown, uk/en/de) for roadmap roles: orchestrator, grader, companion, compose, newcard…

## 10. Build, tooling, release

A snapshot of v1.0.9; how the build, the checks and the release stand today is in sections 13–16.

- `package.json`: 7 runtime deps (xterm family, node-pty), **no electron devDependency, no scripts**.
- Installer (NSIS, `Kermach-Setup.exe`) and test suite ("проверки", `spikes\`) are referenced in comments
  but live outside the repo.
- `.gitattributes` (LF everywhere) and `.editorconfig` were added recently.

## 11. Strengths

- Clean process split: daemon survives windows; protocol is versioned and authenticated.
- Security is taken seriously: CSP, custom scheme, sandbox, preload bridge, user plugins in a Worker,
  hook token, pipe key, secret masking (`daemon/secrets.js`).
- Windows pain points are known and handled (CreateProcess stalls, network drives, hang detection).
- Comments are very rich — each file begins with a design rationale and ticket refs (tNNN/dNNN).

## 12. Weak spots (refactoring targets)

1. No build/typecheck/tests in repo → contracts (daemon protocol, ~110 IPC channels, plugin `host`/`ctx`)
   are enforced only by comments.
2. God-files, especially the Roadmap plugin (a quarter of the codebase).
3. Resource lifecycles are manual: timers, watchers, child processes, kill-tree fallbacks spread across
   daemon, `terminals.js`, `exec-worker.js`, `stop-all.js`, plugin `stop()`.
4. ~190 empty `catch {}`; errors untyped.
5. Renderer state is implicit (closures + DOM); UI updates are imperative repaint functions.
6. File-based state with polling and partial-field merges (roadmap) — works, but concurrency rules are
   implicit.

## 13. What migrations 02 and 03 added (02.12–11.12.2026)

Written on 02.12 for the branch `kermach-next`, which became `main` with the cutover. Against its branch point `da4fc02`
(the old `main`) the app itself changed in:
`daemon/daemon.js`, `claude-statusline.js` and `credits-tab.js` — type annotations in comments only; `daemon/client.js`,
`protocol.js`, `platform.js` — the channel and the choice of the daemon file; `main/main.js`, `notify.js`, `update.js`
and three lines of `plugins/automations/schedule.js` — the channel; a `tsconfig.json` in `daemon/`, `main/` and `bin/`.
`renderer/`, `fonts/`, `icons/` and the code of `bin/` are untouched, but for `renderer/theme.js` (D-001, 03.12) (the diff of
these folders against `da4fc02`). The rest is added
around the app. Reports: `migration-02-report.md` (sections 1–13), `migration-03-report.md` (14 onward);
decisions: `docs/adr/`. Since then plan 03 changed in the app the channel rule (D-012: `channel-arg.js`, `client.js`,
`platform.js`, `main/main.js`), the updater (`main/update.js`, 100 releases) and `build/update-stop.js`; the cutover
removed `daemon/daemon.js` from the app.

- **Tooling.** pnpm 11 (hoisted), Vite+ (`vp check`, `vp test`, `vp pack`), TypeScript 7. `package.json` has scripts
  now: `typecheck`, `check`, `test`, `test:golden`, `test:smoke`, `build:daemon`, `verify:layout`, `verify:pty`.
  `daemon/` type-checks with 0 errors; `main/` and `bin/` were a recorded baseline until Migration 04 (section 15).
- **Installer and CI in the repository.** `build/` stages the app and builds `Kermach-Next-Setup.exe`;
  `.github/workflows/ci.yml` (every push) and `release-win.yml`.
- **Channel.** `daemon/platform.js` `channelOf()` and the names derived from it: an experimental build installs and
  runs beside the stable app and shares nothing with it (`docs/channel-next.md`).
- **Tests** (`test/`): scenarios on a real daemon and pty (`golden/scenarios`, harness `golden/harness.ts`), the
  maintainer's checks (`golden/ported`), unit tests (`unit`), app smoke (`smoke`; CI runs it in parallel legs, `smoke/legs.cjs`, and `pnpm run test:smoke` in
  one row). The scenarios run in Node and in Electron-as-Node.
  `pnpm run test` runs the scenarios, `unit`, `domain` and `main-domain` in one row; CI runs the same files in parts
  (`test/parts.cjs`) and checks them together (`test/suite.mts`, the job `suite`).
- **The daemon** (`daemon/next/`, bundled to `dist/daemon-next.cjs`), the only one since the cutover (ADR 0005);
  `daemonEntry()` in `daemon/client.js` names the file. It was built beside legacy as a second daemon and chosen per
  channel until 11.12:

  | Folder | What |
  |---|---|
  | `main.ts`, `Daemon.ts` | entry and wiring; the daemon program: pipe, channel key, hello, hook receiver, one queue of signals applied by one fiber, shutdown |
  | `core/` | pure code: a tab as data (`tab.ts`) and as one function (`update.ts`: a tab, a message and the facts of the turn give a new tab and commands), the rules of a tab by group (life, sleep, wake, warm, agent state, Codex turn line, input, title, redraw), hook parsers, input field, tab environment, pty arguments, meta merge, constants of states |
  | `domain/` | `Tab.ts` — a tab at work: holds the record, runs the commands of `update` (the one interpreter); `TabShell.ts` — what of a tab is not data: the process, the copy of the screen, the subscribers; `TabRuntime.ts` — the Scope of a tab with its timers; hook handling |
  | `infra/` | `Log`, `ProcessTree`, `Rename`, `SessionStore`, `DaemonConfig`, `HookFiles`, `Pty`, `Screen` and `keep-cursor` (xterm is touched here only), `TabFiles`, `PipeServer`, `HookServer` — what touches the system, with fakes in unit and domain tests |

  Of the weak spots in section 12 the daemon addresses 1 and, in part, 3 and 4 for the daemon only: the
  process tree kill and the sessions file have one owner each and tests; outside `infra/` there is no empty catch,
  no timer of the platform and no promise made by hand (a test keeps it); a tab is data and one pure function, and
  everything that changes it goes through the one inbox of the daemon (plan 03 S7, ADR 0003).

## 14. The Effect daemon (12.12.2026, `main` after the cutover)

Written during the cutover soak (`docs/answers-03-r29.md` §4) and made final in S11: sections 3, 4 and 13 are
rewritten from it. The design and its reasons are in `docs/daemon-core-design.md`; this section is the map. The package
manager is pnpm 12.

**Size.** `daemon/next/`: 51 TypeScript files, 7 231 lines — `main.ts` and `Daemon.ts`, 29 files of `core/`,
4 of `domain/`, 16 of `infra/`. The bundle `dist/daemon-next.cjs` was 675 526 bytes at `688ff5d` (`-6`). Effect 4,
stable modules only.

**The path of everything that happens.**

```
a client line / a hook / pty output / a pty exit / a timer / the number of a process
        │  (a callback of Node puts a signal into the inbox and returns)
        ▼
   the inbox ──► the dispatcher: ONE fiber, takes every signal that is there
                    │
                    ▼
        core/update.ts   (tab, message, facts of the turn, now) → (new tab, commands)      pure, no clock, no I/O
                    │
                    ▼
        domain/Tab.ts    the one interpreter: runs the commands in the order returned
                    │
                    ▼
        infra/*          pty, screen, pipe, files, process tree, journal
```

- **A tab is data** (`core/tab.ts`) with a life of five states (`core/life.ts`: starting, running, asleep, waking,
  exited) and a table of the legal transitions. A transition that is not in the table is the journal line «ДЕФЕКТ»,
  and every scenario fails on such a line.
- **One writer.** The records of the tabs, the clients, the sleep limit and "stopping" change only in a turn of the
  dispatcher. The daemon tells a probe (`infra/Probe.ts`) about its collections and its turns: in the shipped daemon
  the probe does nothing; in the domain tests a write outside a turn fails the test, and the sizes the probe reports
  show that nothing grows (`test/domain/leaks.test.mts`).
- **Output goes through the inbox too**: pty output → signal → `update` → the screen copy and the subscribers.
  There is no second path beside the dispatcher (the "pump" of the first design was not built).
- **The scheduler** (`infra/Scheduler.ts`): Effect's `MixedScheduler('sync')`. The dispatcher is woken by a microtask
  right after the callback that put a signal in, drains the inbox, and gives the event loop back when it is empty.
  With the default scheduler the echo of a keystroke was one turn of the event loop late (report §27–§28).
- **Lifetimes.** Every tab owns a `Scope` (`domain/TabRuntime.ts`): the pty, the screen copy, the named timers and
  the kill of the process tree end with it. The named loops of the daemon (the looks for sleep and warm, the save
  that waits) are a `FiberMap`: a new one under the same name ends the old one.
- **Which channel** (D-012, `docs/channel-next.md`). The first import of `main.ts`, `infra/channel-first.ts`, settles it
  before the pipe and the data folder are worked out: the starter names the channel on the command line
  (`--channel next|stable`), an installed app compares it with its own `package.json` read from the disk, and a
  working tree that nobody told its channel refuses. A disagreement or a file that cannot be read ends the daemon with
  code 1 before it opens or writes anything.
- **Start and stop.** Building the layers takes no pipe and writes nothing. The program takes the pipe, starts the
  receiver of hooks, writes the key and the hook settings, starts the looks, and only then serves. The key is written
  into a temporary file and renamed; a rename refused by a reader of the old key is tried again for about 2 s, and a
  daemon that cannot write its key leaves with code 1 (D-013). An unknown error
  before it serves ends the daemon with «упал» and code 1 (D-011); after that it is one journal line and the daemon
  goes on. The stop writes `sessions.json`, cancels the save that waits, closes every tab in its own turn, and
  waits only for the kill of the trees.
- **Layers.** `DaemonLive` and the test layers give the same services: in the domain tests a fake pty, the real
  headless screen, an in-memory store and the test clock, under the same scheduler as the shipped daemon.

**What it shares with the app.** The Effect daemon imports the hand-written `daemon/protocol.js` and the TypeScript
sources of the shared helpers, `daemon/src/platform.ts`, `channel-arg.ts`, `own-root.ts` and `secrets.ts`; the app
requires the same helpers built one file each into `daemon/<name>.js` (`build/pack-scripts.mjs`). It names
`claude-statusline.js` and `codex-hook.js` in `daemon/` as the scripts the agents run; both are built from
`daemon/src/*.ts` too.
The wire — the pipe protocol, the hook bodies, `sessions.json`, the files of the data folder — is the one of
section 4 and section 8, unchanged; the installer smoke (`build/smoke-install.cjs`) lets it take over the data folder of
a running 1.0.9.

**Where it differs from legacy on purpose**: `docs/divergence-register.md`, D-001…D-013. **What is known and
left**: `docs/port-gaps.md`; one value for the whole model (`docs/daemon-core-design.md` §2) is not built; a quiet
keystroke is echoed 0.07 ms later than in legacy — the price of the single writer.

**Tests**: ADR 0002 and ADR 0006.

## 15. Main after Migration 04 (14.12.2026, `main` after #77)

Written in S12 of `docs/plan-migration-04.md`. S10 (the measure) and S11 (the soak of 1.2.0) are not done yet. The
decisions and their reasons are in ADR 0007 (main and the IPC contract) and ADR 0008 (plugin interface v1); the design in
`docs/main-design.md`; the target layout, which 04 carries out only in part, in `docs/main-architecture.md`.

**Size.** `main/`: 103 TypeScript files, about 24,000 lines with comments, and no JavaScript: the last file, `main/paths.js`,
became `main/paths.ts` in 04 part B, and its stale-build check moved to `build/stale-build.cjs`. `contract/`: 16 files.
The projects `main (ts)`, `main (preload)` and `contract` are strict; main has no baseline project any more.

**The build.** `vp pack` builds main file by file: `main/x.ts` → `dist/main/x.js`, the preload → `dist/main/preload.cjs`.
`package.json` `main` is `dist/main/main.js`. Effect for main is one bundled file, `dist/effect-main.cjs`; main imports
only from `'effect'`. Plugins, `bin/` and `daemon/credits-tab.js` require `dist/main/…`, never the sources
(`test/unit/main-source-paths.test.mts`). A working tree whose build is older than `main/` stops with one line
(`сборка main устарела: …`); the check is `build/stale-build.cjs`, plain JavaScript, because the type check, staging,
the test entry and main's entry require it before any build. Staging ships `dist/` and no `main/`. The details are in `docs/s4-build.md`.

**The start.**

```
main/main.ts            hang-watch-first: the source maps of a dev build; the sync wrappers, before fs and child_process
   │                    --automation, --automation-batch, --tray: their branch, no module of the app
   ▼
MainRuntime             main/runtime.ts, made before app.whenReady(): MainLog, MainConfig, the pollers' scope,
   │                    the app scope; no Electron in its layers
   ▼
DaemonLink              connects while Electron gets ready (D-014 wait, t1220 hello retry)
   ▼
main/app.ts             the app after the branches: windows, tray, IPC, plugins
```

`test/unit/main-entry.test.mts` checks this order on the build.

**Main's parts.**

| Part | Files | What |
|---|---|---|
| Entry | `main.ts`, `hang-watch-first.ts`, `app.ts` | the order of start-up, the process modes, the app after the branches |
| Runtime | `runtime.ts`, `main-clock.ts` | one `ManagedRuntime`; a host cell through which the plain facades find their services; a small runtime for processes without the app |
| Daemon link | `daemon-link.ts`, `daemon-link-core.ts`, `daemon-link-facade.ts`, `daemon-wire.ts` | `DaemonLink` on Effect: connect, the wait, reconnect, `term:lost`; the wire client, line for line `daemon/client.js` |
| IPC | `ipc/adapter.ts`, `ipc/channels.ts`, `ipc/terminals.ts`, `ipc/agents.ts`, `ipc/tab-icons.ts`, `ipc/page-log.ts` | the only registration on `ipcMain`; `ipc/terminals.ts` is the wire of the terminal channels (the sender check, the project, one handler call); the `term:log` limit (D-022) |
| Terminals | `terminals.ts` (facade), `terminals/*` (launch spec, its live ports, MCP files, handlers, service, agent task, dispatch, tab view, conversations, Codex install, state), `tabs.ts` | `terminals.js` split along design §2, algorithms unchanged. `terminals/handlers.ts` holds the logic of the channels and the daemon events to windows, with Electron behind a `TermWindows` port. `terminals/launch-spec.ts` is pure: the machine comes in through `LaunchPorts` (`launch-live.ts` the live ones; `test/unit/launch-spec.test.mts` fake ones) |
| Effect services | `exec-worker-life.ts`, `hang-watcher.ts`, `limits-poll.ts`, `limits-pollers.ts`, `telegram-poll.ts`, `worktree-retry.ts`, `update-net.ts`, `processes.ts` | the lifetimes, timers and retries; the `Processes` and `Http` adapters |
| Electron adapters | `adapters/electron/stop-all-ui.ts`, `update-net-shell.ts`, `settings.ts`, `projects.ts`, `signals.ts` | what the stop and the updater need from Electron; the live ports of the settings (`SettingsHost`), of the project list (`Pictures`) and of the signals (`Taskbar` of attention and tasks-badge, `Beeper` of sound, `Toasts` of notify) |
| Windows | `projects-window.ts`, `project-window.ts`, `dashboard-window.ts`, `tray.ts`, `plugin-windows.ts`, … | at the root of `main/`, converted in place |
| The rest | `settings.ts`, `projects.ts`, `agents.ts`, `plugins.ts`, `plugin-bridge.ts`, `update.ts`, `telegram.ts`, `worktree.ts`, … | plain TypeScript, converted in place; the ones that need Electron declare a port and load its live one from `adapters/electron/` at the first use |

**The IPC contract** (`contract/`, ADR 0007). Six `RpcGroup`s with 93 main-owned channels: projects 30, terminals 22,
settings 14, plugins 3, windows 10, app 14. The event channels are in `events.ts`, the raw data plane (`term:data`,
`term:write`, `term:resize`) in `data-plane.ts`, the preload's members in `bridge.ts`, plugin interface v1 in
`plugin.ts`. One call through `main/ipc/adapter.ts`:

1. the sender check, with the project from the sender's window;
2. the payload against the schema, in report mode: a misfit writes one line and the handler gets the arguments as they
   came;
3. the handler;
4. the answer as it is.

Events go out through `emit()`. The transcripts decode every recorded call with the contract.

**Plugins** (ADR 0008). The preload knows no single plugin: built-in plugins call their main part with `plugin.call`
and listen with `plugin.on`, and get `host.caps` instead of `host.bridge`. `plugin.json` has `apiVersion`; anything but a
missing value or `1` skips the plugin (D-026).

**The `daemon/` files.** `platform.js`, `channel-arg.js`, `own-root.js` and `secrets.js` are built from
`daemon/src/*.ts` to the same paths. `claude-statusline.js`, `codex-hook.js` and `credits-tab.js` are standalone bundles
at their installed paths. `daemon/client.js` and `daemon/protocol.js` are still JavaScript (decision 13 of
`docs/answers-04-s2.md`). The CLI is `bin/src/kermach.ts`, built to `dist/bin/kermach.cjs`.

**The rules and their tests.**
- Only the modules in `test/unit/main-electron.ts` may load Electron, each with its kind and reason: the entry, the
  windows, the IPC layer and the Electron adapters. No application module is on it, and `IN_PLACE` of
  `test/unit/main-layers.test.mts` is empty; the test keeps both so. The six modules that were debts there (settings,
  projects, notify, attention, tasks-badge, sound) take Electron through ports (Migration 04 part B, item 14;
  `test/unit/electron-ports.test.mts` gives them fake ones).
- Nothing but `main/ipc/adapter.ts` registers on `ipcMain` (`test/unit/ipc-only-adapter.test.mts`).
- No plugin uses `host.bridge` (`test/unit/plugins-no-bridge.test.mts`).
- The order of start-up (`test/unit/main-entry.test.mts`) and the runtime's freedom from Electron
  (`test/unit/main-runtime.test.mts`).
- The Effect modules are tested on `TestClock` in `test/main-domain/`.

**Section 12's weak spots, for main.** Item 1 is met: the contracts are checked by the type check, the contract tests and
the transcripts. Item 3 is met in part: the lifetimes of the daemon link, the polls, Telegram, the updater, the worktree
retry, exec-worker and hang-watch have one owner each in MainRuntime; the plugin lifecycles do not. Item 4: the
`no-empty` lint now reports the empty catches of converted code, and they are left as they were (#76).

**Left for later**, listed in `docs/plan-migration-05-outline.md`:
- the target folders of `docs/main-architecture.md` §3;
- `fetch` and `https.get` of the limit providers, and `ps()` of `telegram.ts`, past the adapters.

## 16. The new pages (Migration 05, 23.12.2026)

The decisions and their reasons are in ADR 0009; the design in `docs/renderer-design.md`; what differs from the legacy
pages on purpose in `docs/divergence-register.md`, from D-032 on.

**Where.** `renderer/next/` holds the sources: TypeScript on Effect UI, strict. Without the probe pages it is about 25,700
lines. The build output is `renderer/dist/`, ignored by git.

| Folder of `renderer/next/src/` | What |
|---|---|
| `project.ts`, `projects.ts`, `mount.ts`, `first-read.ts`, `frame.ts` | the two entries, the start of a page, the first read |
| `adapter/` | the only reader of `window.kermach` |
| `shared/` | what both windows use: look, language, icons, keys, menus, dialogs, «Settings» |
| `projects/` | the projects window |
| `project/` | the project window: frame, tab list, strip, layouts, panels, the menus of tabs |
| `terminal/` | the terminal island |
| `plugins/` | the host of the plugins |

**Which page a window loads** (`main/pages.ts`). Each window has one page, the same in channel `next` and in stable: the
projects window `dist/projects.html`, the project window `dist/project.html`. The key `pages` of `settings.json` and the switch
`--pages` chose between these and the legacy pages until S10; they do nothing now, and main says so in one line of the
journal (D-069).

The pages load from the scheme `kermach-app://app` only. `main/sender.ts` answers them from there, and no other file.

**The start of a new page** (`mount.ts`). The body stays hidden until the root is mounted: the adapter's services, then the
shared layer (one `settings:first` read: the look, the language, the icons, the settings), the root, `data-ready`. A failed
first read mounts with the defaults.

**The adapter** (`adapter/`).
- `bridge.ts` is the only reader of `window.kermach`; `fake.ts` gives a fake bridge to tests and the workbench.
- `clients.ts` and `lift.ts`: the six groups of `contract/`, each a flat client `(tag, payload) => Effect`. The lift moves
  `{ error }` from the success onto the error channel (`Denied | IpcError`); `lift.typecheck.ts` proves the types.
- `call.ts`: one call. A read whose invoke was rejected is tried twice more, 100 ms apart; a write never.
- `events.ts`: one subscription per event channel, removed with its scope. A coarse «ask again» event invalidates by key.
- `term-stream.ts`: `term:data` split by tab. The event `term:attached`, sent by main only to these pages, says where the
  old output ends before a snapshot.
- `raw.ts`: what the plugin host sees, with main's answers as they come.

**The preferences of the window** (the right panel's width, the hidden left panel, the rail, the collapsed groups) are kept
by main in `window-prefs.json` (`main/window-prefs.ts`; `prefs:get`, `prefs:set`, `prefs:import`, `prefs:changed`). The new
project page imports them once from its own `localStorage`.

**The terminal island** (`terminal/`). `island.ts` makes an xterm in the pane of a tab and closes it with the pane; the UI
draws the pane and nothing inside it. The output goes from `term-stream.ts` into xterm with no timer and no batching.
Hidden tabs keep streaming. `webgl.ts` gives a WebGL context to tabs on the screen only.

**Plugins** (`plugins/`). The interface is v1 (ADR 0008). `loader.ts` adds the window parts as `<script>` tags in the order
of `plugins:list`; `host.ts` and `caps.ts` are the host and the capabilities; `places.ts` mounts the places at the bottom,
on the right and at the foot of the left panel; `pages.ts` the page tabs; `browser-host.ts` the richer host of the
browser's window part, whose own code did not change; `own.ts` runs a user plugin in its Worker
(`renderer/plugin-worker.js`).

**CSS.** The pages link the sheets of `renderer/` (`renderer/theme.css`, `renderer/ui.css`), which the plugins' own windows
use too. The rules that lived in the HTML and the JavaScript of the legacy pages are in `renderer/next/src/`; since S10 that is
their only copy.

**The build.** `pnpm run build` is `vp pack` (main) and then `vp build -c renderer/next/vite.config.ts` (the two pages, ES
modules, no source maps). `build/stage.mts` ships `renderer/dist/` and not `renderer/next/` (`build/app-files.mts`). In a
working tree `build/stale-build.cjs` says when `renderer/dist/` is missing or older than `renderer/next/` or `contract/`;
the installed app has no such check.

**The workbench.** `pnpm run workbench` (`renderer/next/vite.dev.config.ts`) serves the screens over the fake bridge on
loopback, with Effect UI's devtools and their MCP server. It is never built, and the app's windows never load it. Every `Case`
(`/__workbench/<Component>/<key>`) and both pages are drawn in a theme of the program, Termius Dark unless the address says
otherwise: `?theme=light` or `?theme=dark`, or the switch at the top of the page, which stays above an open menu or dialog.
`?bare` takes away the switch and the inspector, for a picture. A section of "Settings" is drawn inside the dialog it has in
the program, with the title and the list of the sections left empty (`vite.dev.sheets.ts`). The theme is that of
`main/ui-themes.ts`, put on `<html>` by `renderer/next/src/workbench-setup.ts` and into the registry of a `Case` by `casePage`
of `workbench-theme.ts`: a `Case` with a component that reads atoms takes its layer from there. The ports of the workbench, 5174
and 4774, and the 4775 of `scripts/dev.mjs` can be set, so that two trees run at once: `renderer/next/vite.dev.ports.mts`
names the variables.

**Checks.**
- Unit and component tests `test/unit/renderer-*.test.mts`; `renderer-adapter-only.test.mts` holds the one reader of the
  bridge.
- The transcript sessions run by their twins in `test/transcripts/next/` (the job `transcripts`). The baselines are the
  records of 1.1.1 on the legacy pages.
- The window checks of the pages are in `test/smoke/` (`run-pages.cjs` and its phases).
- What the legacy pages answered is kept as data in `test/fixtures/legacy-pages/`; the unit tests hold the pages to it. What a
  person reads in a window at each step, and what the step asks of main, is in `test/fixtures/window-smoke/`; the window checks
  hold the pages to it. Nothing of the look is there.
- `renderer/next` is type-checked as strict by `scripts/typecheck.cjs`.
