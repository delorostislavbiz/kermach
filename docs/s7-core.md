# S7, part 1: TypeScript in main, MainRuntime and DaemonLink — 13.12.2026

Migration 04 S7 (plan §6 S7, `docs/main-design.md` §4–§6, decisions 11–13 and 17 of `docs/answers-04-s2.md`). This
note keeps the evidence behind the choices that a reader of `build/pack-main.mjs`, `build/effect-main.ts`,
`main/runtime.ts` and `main/daemon-link.ts` would otherwise have to guess.

## TypeScript in main's build

- `main/*.ts` lies beside the `.js` and is built file by file like them: `main/x.ts` -> `dist/main/x.js`
  (`build/pack-main.mjs`, `mainEntries`).
- A `.ts` imports a sibling with its extension, as `daemon/next` does (`import { a } from './x.ts'`). The pack plugin
  writes the path of the build (`require("./x.js")`). A `.js` requires a `.ts` sibling without an extension
  (`require('./x')`), which finds `x.js` in `dist/main/`.
- A path that leaves `main/` is written from the output folder, as for the `.js` files: `'../daemon/protocol.js'` becomes
  `require("../../daemon/protocol.js")`. A default import of a CommonJS file goes through rolldown's helper
  `dist/main/_virtual/_rolldown/runtime.js` (`__toESM`).
- Imports are hoisted in a `.ts` module, as ES imports are. Nothing in the start order of §3.5 depends on a `.ts`
  module's imports: `main.js` stays the entry and loads `daemon/protocol.js` before it requires any `.ts` module.

The proof was a throw-away probe (`main/zz-probe-a.ts` importing `./zz-probe-b.ts`, `../daemon/protocol.js` and
`effect`; `main/zz-probe-user.js` requiring `./zz-probe-a`). It was built, loaded in Node 24.23.0 and in Electron 45.7.0
as Node, and removed before the commit. The built files and the load lines are in
`D:\AI-PROJECTS\Kermach\s7-core-proof\` (`built-zz-probe-*.js`, `ts-probe-load.txt`). Since then the real modules
(`runtime.ts`, `daemon-link.ts`, `daemon-wire.ts`, `daemon-link-live.ts`) are checked by
`test/unit/main-build.test.mts`: one build per source, the same files loaded in the same order, every relative require
resolved, none into `main/`.

## Effect for main: one file, `dist/effect-main.cjs`

`docs/main-design.md` §3.4 says that `effect` may stay in `node_modules` for main. Measured, it may not:

| How main loads Effect | Electron 45.7.0 as Node, ms (3 runs) |
|---|---|
| `require('effect')` (the barrel; `effect` 4.2.1 is ESM only, loaded through `require(esm)`) | 514, 513, 537 |
| `require('effect/<module>')` for the 9 modules main needs | 139, 145 |
| the barrel bundled into one CommonJS file (5 MB) | 153, 188, 153 |
| **the modules main needs bundled into one CommonJS file** (`dist/effect-main.cjs`, ~0.9 MB when measured) | **19, 20, 19** |

Since #80 the bundle keeps only the members main uses: 0.28 MB, ~6 ms to compile and ~3 ms to run, against ~14 ms and
~6 ms for the 0.89 MB file (`docs/migration-04-measure.md`, «The fix»).

Main's start budget is 590 ms to the first window (§10), and the daemon link is made before it. So
`build/effect-main.ts` re-exports the modules main uses, and the pack bundles them into `dist/effect-main.cjs`. An
`import { Effect } from 'effect'` in a `.ts` of main becomes `require("../effect-main.cjs")`. The rules, checked by
`test/unit/main-build.test.mts`:

- main imports from `'effect'` only, never a subpath: a subpath would get the whole file in place of one module;
- only names that `build/effect-main.ts` re-exports; a new module is added there first;
- the build of a `.ts` never requires `effect` from `node_modules`.

The tests (vitest) import main's `.ts` files directly, so they use `effect` from `node_modules`, the same version.
The staging copies the file (`build/app-files.mts`) and the install smoke asserts it (`build/smoke-install.cjs`).
`main/paths.js` `staleBuild` reports a missing or old `dist/effect-main.cjs`.

## Typecheck

`scripts/typecheck.cjs` has two strict projects more:

- `main (ts)`: `main/tsconfig.ts.json`, the `.ts` files of `main/`, with the options and Effect rules of
  `daemon/next/tsconfig.json`;
- `test/main-domain`: the domain tests of main.

The baseline project `main` (the `.js` files) follows a `require` into a `.ts` file. Its tsconfig allows
the `.ts` extension in imports, so it counts no error there that the strict project does not.

## MainRuntime

`main/runtime.ts`. One `ManagedRuntime` in the app process, made in `start()` before `app.whenReady()`: it holds
`MainLog`, `MainConfig`, the pollers' scope and the app's scope, and nothing in it calls Electron (decision 11;
`test/unit/main-runtime.test.mts` reads every `.ts` of `main/` for an `electron` import). A service that needs Electron
is acquired by `afterReady(layer)` after `markReady()`, on the same memo map. The close has two phases (decision 12):

- `closePollers()` in `will-quit`: closes the pollers' scope. It gives `null` when no poller was forked (there is none
  yet in this part), and then `will-quit` adds no wait, so the exit and its `main.log` lines stay as they were;
- `dispose()` in `quit`: the last call, after `link.stop()`, not awaited.

## DaemonLink

| File | What |
|---|---|
| `main/daemon-link-core.ts` | the service: connect, connectSettled, ensureDaemon (D-014), the hello limit on the Effect clock, the poll after a break, ensure, start (t1220), onClient, stop; the typed errors with today's texts and codes. No pipe, no process, no file. |
| `main/daemon-wire.ts` | the wire client `DaemonClient`, line for line the one of `daemon/client.js`; the live `DaemonWire` and `DaemonStarter` (rundll32). `daemonEntry` and `daemonArgs` are still `client.js`'s. |
| `main/daemon-link-facade.ts` | the plain facade on MainRuntime, with the wire as a layer (the domain tests give a scripted one). |
| `main/daemon-link.ts` | `create({ log, name, runtime })`, the export of the old `main/daemon-link.js`, with the live wire. |

What `main.js` changed: it makes MainRuntime, passes it to `create`, and its `ensureLogged` is `link.start()`.
The facade keeps `ready`, `ensure`, `current`, `onClient`, `stop` for `terminals.js`, `projects-window.js`,
`dashboard-window.js`, `stop-all.js` and `tray.js`, and they are not changed.

Two things found on the way, kept as they were:

- `runFork` of Effect 4.2.1 runs a fiber at once, so an attempt that ends without waiting has finished before
  `pending = runFork(…)` is assigned. The link keeps the fiber only when it has not finished
  (`daemon-link-core.ts`, `ensure`, `start`, `poll`): otherwise a finished attempt would stay "pending" and the poll
  after a break would wait for it for ever.
- The link is made under `runSync`; its later fibers are started by the runtime's `runFork`, not by a context
  captured under `runSync` (which carries the scheduler of that one run).
- The app quits while the start waits: the runtime's second phase interrupts it. `start()` then settles without a
  rejection and writes no line, as the old `ensureLogged` did (it never rejected, and died with the process). Test 7c.
- A poll loop that a new client detached during its connect finishes that connect and ends, as a running timer
  callback of the old poll did after `clearTimeout`. Each loop has a number, and only the owner clears the handle,
  so after the next break one loop polls. Test 5c.

**Decision 13: `daemon/client.js` and `daemon/protocol.js` stay unchanged**, not generated from the TypeScript.
Why: a generated `daemon/<name>.js` needs `vp pack` to emit into `daemon/` at that name, which §11 leaves to an S9
spike; and its users outside main (the tray holder, `bin/lib/kermach.js`, plugins, `stop-all.js`, and the
`update-stop.js` of every later installer, which loads them from the installed app) keep the same files. Until the
generation, two copies of the wire client exist; `test/unit/main-daemon-wire.test.mts` runs both on the same
scripted socket (frames, ids, events, close, limits, attach order), and `ANSWER_MS` of the link is checked against
`client.js`.

Tests (`test/main-domain/daemon-link.test.mts`, TestClock, through the facade): the eight of design §6.6 — test 8, the
attach order, is in the wire test — and more: the missing daemon file, the legacy pipe, a stop during the start, the
second launch sharing the start. The t1220 test is new: with `HELLO_RETRIES = 0` it is red (the log says «демон не
запустился» at 15 s instead of «жду»), with 2 green (`D:\AI-PROJECTS\Kermach\s7-core-proof\t1220-red.txt`,
`t1220-green.txt`).

The baseline project `main` goes from 312 to 311: the old `main/daemon-link.js` had one error
(`TS2694`, no exported `DaemonClient` in `daemon/client`).

# S7, part 2 — 14.12.2026 (branch `m04/s7-part2`)

## The channel check knows the built CLI (decision 19)

`daemon/protocol.js` takes a main file under `dist/bin/` as an entry of the tree, as `daemon/`, `bin/` and `plugins/`:
with no channel named it leaves with the one D-012 line and code 1, not with a stack. `test/unit/channel-entry.test.mts`
runs a stand-in entry at `dist/bin/` (red before), at `bin/`, and at another folder of `dist/` (the stack stays).
After the rebase onto main the real `dist/bin/kermach.cjs` of S9 is there; the test may then run it instead.

## D-019 and D-020

- D-019 (§6.7, Fix 1): `main/stop-fallback.ts` and `stop-all.js`. With no client of the daemon the full stop takes the
  pid of the last «слушаю» line of its own `logs/daemon.log`; only when that pid is alive is a process snapshot taken.
  The process is killed as `killDaemon` kills when its command line names this app's daemon entry and it started
  before that line. Before the kill the person gets the question that a connected daemon with no list gets today
  («Остановить всё?», «Демон терминалов не отвечает…»; from the tray «Выключить демона?»): the kill skips `shutdown`, so
  the tabs are not written to `sessions.json`. A refusal kills nothing. §6.7 does not say whether to ask; this is my
  choice, for the owners to confirm.
- D-020 (§6.8, Fix 2): `main/codex-hook.ts`, the `codexHook` request with `ANSWER_MS`. The queue check: one 5 s timer per
  ask of Codex, at most two asks, asks with the same key share one check; so the limit does not cut a live daemon.

Both are rows of `docs/divergence-register.md`, each with a test that was red first.

## The limits pollers

`main/limits-pollers.ts`: the Codex and agent limits polls are fibers of MainRuntime's pollers' scope, with the delays,
the 6 s stop bound and the journal lines of 1.1.1. The pollers' scope is now `parallel`, so two hanging stops take one
bound, as in 1.1.1. Only a started poll is waited for at the exit, so a quit in the first 5 s keeps the path of 1.1.1.
The polls themselves (`codex-limits.js`, `agent-limits/index.js`) are not converted to Effect yet.

## Not done in part 2

hang-watch, the exec-worker lifecycle, the updater, Telegram, worktrees, the polls' own Effect form.

# S7, part 3 — 14.12.2026 (branch `m04/s7-part3`)

What has a time in the rest of main's Effect modules of §5 now runs on Effect's clock; the plain facades keep their
exports, answers and journal lines. What each module took:

| Module | On Effect's clock | Stays plain |
|---|---|---|
| `main/hang-watcher.ts` (from `hang-watch.js`) | the 200 ms tick and its lines, the watch thread's start, messages and failure; a service in the app's scope (`MainRuntime.inAppScope`), so it watches through the waits of will-quit and ends with `dispose()` without a line | `wrapSync()` and the counts (first in `main.js`, before Effect is loaded), the pause line, the thread's code, the probe's pauses |
| `main/exec-worker-life.ts` (from `exec-worker.js`) | the start of the launch thread at a request and again after it ended, the idle end (60 s), `stop()` with its 3 s bound, `settle()` (a plain wait of will-quit beside `closePollers()`) with its 8 s bound | the thread's code (the same file, which never loads Effect), `execTree`, `watchKids`, the disk threads |
| `main/update.js` | `API_WAIT` of the check (20 s) and the `STALL_WAIT` watchdog of the download (60 s) | the requests through Electron's `net`, the cancel, the part file |
| `main/telegram-poll.ts` (from `telegram.js`) | the poll loop (`kick`): a pass every `pollMs` while something waits | the pass, the API wait (the request's own `timeout`) |
| `main/worktree-retry.ts` (from `worktree.js`) | the EBUSY/EPERM retry of `remove()`, 10 × 300 ms | git's limits `GIT_MS`, `GIT_ADD_MS`: the `timeout` of `execFile`, which kills git itself |

`main/main-clock.ts` holds the timers. These modules are used from any process (the app, `--automation`, the CLI) by
callers that pass no runtime, so they share a small runtime of their own; tests give one with the TestClock. 1.1.1 had
two kinds of timers, and so there are two runners:

- `liveRunner()` sleeps on unref'd timers (the launch thread, the Telegram poll): a bare-node process with an idle thread
  exits as before;
- `heldRunner()` sleeps on Effect's default clock (the updater, the busy-folder retry): a CLI `kermach copy` remove
  waits for its retries. Found by a probe: on the unref'd clock that process exited in the middle of the retries.

A limits poll whose `start()` throws writes «<what>: опрос не запущен: <error>» and ends; 1.1.1 threw from its timer into
Electron's uncaught handler. The wording is my choice.

`dist/effect-main.cjs` starts with `// @ts-nocheck`: tsc follows a plugin's require of `dist/main/exec-worker.js` into it.

## Not done in part 3

- Only the hang watch is a service on MainRuntime. The launch thread, the updater, Telegram and the worktree retry run
  their timers on the two small runtimes of `main-clock.ts`, not on MainRuntime and not in its scopes: their callers
  (plugins, `projects-window.js`, the CLI, `--automation`) pass no runtime. `settle()` of the launch threads is still a
  plain wait of will-quit beside `closePollers()`, not a part of the pollers' scope. To move them onto MainRuntime the
  facades need a way to find it in the app process and a fallback elsewhere.
- The plugin lifecycles and `plugin-bridge.js` (S5 works there).
- The polls themselves (`codex-limits.js`, `agent-limits/`), the Telegram pass and `update.js`'s `net` as an
  `ElectronNet` service after `ready`: §4.3 draws them as services with `Http`, `ElectronNet` and `Processes`; here only
  their timers moved.
- A callback that throws inside a timer of `main-clock.ts` ended its fiber without a word; in 1.1.1 the same throw from a
  `setTimeout` reached Electron's uncaught handler. Since `m04/fiber-log` it writes a line (below, "A fiber that fails").

# S7, the rest — 14.12.2026 (branch `m04/s7-rest`)

The launch threads, the busy-folder retry, the Telegram poll loop, the updater and the limits polls are services of
MainRuntime. Their facades keep their exports, answers and journal lines; their callers (plugins, `projects-window.js`,
`settings.js`, the CLI, `--automation`) are not changed.

## How a facade finds MainRuntime

`main/main-clock.ts` has one cell, the host. `main.js` puts MainRuntime there (`useHost`) right after making it. A facade
asks for its service at each call (`serviceOf(tag, layer, kind)`):

- there is a host and its layer has the service — MainRuntime's service;
- no host (the CLI, `--automation`, the update smoke, a probe or a test that requires one module) — the same layer, built
  once per process on the module runner of `kind`: `live` (unref'd timers) or `held` (timers that keep a bare-node
  process), as part 3 chose them per module.

Why a cell and not a parameter: the callers are plain JavaScript in other folders (plugins, the CLI), and plugins load
`dist/main/<module>.js` by path, the same module instance as main's own require. A parameter would change every caller;
the cell changes one line of `main.js`. The code of a service is the same on both hosts; only the runner differs.

MainRuntime gets a `Fibers` runner, its own `runFork`. ManagedRuntime of Effect 4.2.1 keeps the fibers it forks and
interrupts them at `dispose()` (`ManagedRuntime.ts`, `disposeEffect`), so the facades' timers end with the second phase
of the close, like the hang watch. After `dispose()` a fiber is interrupted at once (the runtime itself would let it die
with «ManagedRuntime disposed»). `test/main-domain/host.test.mts`.

## What became a service

| Service (file) | Layer needs | What runs on it | Module runner without a host |
|---|---|---|---|
| `ExecWorkers` (`exec-worker-life.ts`) | Fibers | the idle end (60 s), the 3 s stop, the 8 s settle | live |
| `Worktrees` (`worktree-retry.ts`) | Fibers | the EBUSY/EPERM retry, 10 × 300 ms | held |
| `TelegramPoll` (`telegram-poll.ts`) | Fibers | the poll loop's timer | live |
| `Updater` (`update-net.ts`) | ElectronNet, Fibers | the release list request with `API_WAIT`, the download with its `STALL_WAIT` | held |
| `LimitsPolls` (`limits-poll.ts`) | Fibers | the loop of `codex-limits.js` and `agent-limits/index.js` `start()`; a read's limit and close waits | live (the ticks), held (a read's timers) |

- **ElectronNet** (decision 11) is a wrapper of `net.request`. No `.ts` of main imports `electron`, so `update.js` gives
  `net.request` as the layer (`netLayer`). `main-clock.ts readyServiceOf` asks the host for the service built after
  ready (`MainRuntime.readyService`: `afterReady` once per service, on the same memo map). Before ready, or without
  MainRuntime, the same layers run on the held module runner. The release list's failure is a tagged `NetFailed` that
  carries 1.1.1's message, so the line «обновление: запрос не прошёл: …» is the same.
- **The limits polls.** The loop and the read's timers moved; `start()` returns the same `{ readNow, stop }`. The service
  is required inside `readOnce` and `start`, not at the top of `codex-limits.js`: the launch thread of `exec-worker.js`
  requires that file for `snapshot` and `pickTree` and must not load Effect.

## Kept as it was, and why

- **`settle()` of the launch threads stays a plain wait of will-quit** beside `closePollers()`; only its 8 s bound runs on
  MainRuntime. In the pollers' scope it would be closed before `plugins/automations/app.stop()` holds its stop (today's
  order), or the order would change; and `closePollers()` gives a promise whenever something was forked, while main.js
  waits only for a started poll (a wait more makes a second «will-quit» line).
- **The Telegram loop is not in the pollers' scope** but on `Fibers`, which lives to `dispose()`, as 1.1.1's timer lived to
  the process's end: a kick during the waits of will-quit still polls.
- The updater's state (the last check, the downloaded file, `busy`, the part file's rename or removal and their lines)
  stays in `update.js`; the `ipcMain` registrations are not touched (S6).

## Proof

`D:\AI-PROJECTS\Kermach\s7-rest-proof\`: per commit `1-exec`, `2-worktree`, `3-telegram`, `4-updater`, `5-limits`
(pack, typecheck, check, unit). main's type ceiling 260 → 259 → 252. `update-live.txt`: Electron's real `net` through the
service with local servers only, with and without MainRuntime — a silent API ends with `net` after 20 s, a download
with its sum, a stalled download ends with `net` after 60 s. `final\`: the build, the transcripts, both smokes with the
update channel, APP_PORTED on both daemons, the live probes of part 3 again.

## Not done in S7

- The plugin lifecycles and `plugin-bridge.js` (S5).
- A callback that throws inside a timer of `main-clock.ts` ended its fiber without a word (part 3); since `m04/fiber-log`
  it writes a line.

# S7, the adapters — 14.12.2026 (branch `m04/s7-adapters`)

`main/processes.ts` holds the two adapters of §4.2, each a service of MainRuntime (the live one elsewhere, by `serviceOf`):

- **Processes**: `spawn` and `execFile` with a hidden window, and `killTree` — taskkill `/T /F` by its full path with the
  10 s bound. The limits polls (`codex-limits.js` readOnce, `agent-limits` run) and worktree's `git()` use it. The kill
  rule of the project (D-023: by pid only while it is the process that was found) holds this way: `killTree` takes the
  `ChildProcess`, never a bare pid, and runs only while Node holds its handle and it has not exited; while the handle is
  open Windows does not give that pid to another process. What outlived an exited root is killed from a snapshot by pid
  and start time (`killOrphans`), as before.
- **Http**: one request with its idle limit. Telegram's `api()` uses it. `API_WAIT` stays the request's own `timeout`
  (no socket activity for that long), not a wait on Effect's clock: that would limit the whole call, another behaviour.

On Effect's clock now as well: the 6 s bound of the stop at the exit (`limits-pollers.ts stopWithin`), `END_MS` of the
disk threads (`exec-worker.js diskEnding`), and the providers' own HTTP limits (command-code, copilot, droid, gemini,
zcode; their `fetch` and `https.get` stay).

Kept as in 1.1.1, because the design names no fix: `codex-limits.js` readOnce does not cancel its 5 s and 3 s waits when
the program closed earlier, so a bare-node caller may wait for them; in the app process it changes nothing.

Proof: `D:\AI-PROJECTS\Kermach\s7-rest-proof\` — `6-clocks`, `7-processes`, `8-http`, `final-adapters\`. main's type
ceiling 252 → 250.

# A fiber that fails — 14.12.2026 (branch `m04/fiber-log`)

The register's entry is D-029 (`docs/divergence-register.md`), from the owners' item 10 (`docs/answers-04-s10.md` §2).

Found by the perf-fix: with a member missing from `dist/effect-main.cjs` the app ran 60 s with no window and no line in
`main.log`. Reproduced (`D:\AI-PROJECTS\Kermach\fiber-log-proof\live\repro-no-*.txt`): with `Effect.addFinalizer` or
`Effect.ensuring` missing, `start()` throws under the `runSync` of the daemon link, before the window is asked for. It
runs inside the `.then` of the single instance, so the throw is an unhandled rejection: Electron 45 writes only Node's
warning on stderr, no error box (`probe-electron-default\`). 1.1.1 had the same shape, so a throw there was as silent.
With `Effect.forkScoped` missing the window opens, and the hang watch is dead without a word.

What Electron 45.7.0 (1.1.1's too) does when the app has no handler: an uncaught exception (a throw from a timer) gives
the error box «A JavaScript error occurred in the main process» with the stack, and the process lives on; an unhandled
rejection gives a stderr warning only. Neither writes `main.log`.

Now (`main/main-clock.ts` `watch`: `Fiber.addObserver`, no new member of the bundle):

| Fiber | Line on a failure or defect | Then |
|---|---|---|
| MainRuntime's `Fibers` runner (the facades' timers and loops; a timer callback that throws) | «фоновая задача упала: <stack>» | — |
| the module runners without a host (the CLI, `--automation`) | the same on stderr, «Kermach: …» | — |
| `forkPoller` (the poller in its scope, and its fork) | «<what>: опрос упал: <stack>» | — |
| `inAppScope` | «<what did not start>: <stack>» (the hang watch: «ловушка зависания не запущена») | — |
| the hang watch's tick | «ловушка зависания: тик упал: <stack>» | — |
| the daemon link's poll after a break | «опрос демона упал: <stack>» | — |
| the daemon link's start (start-critical) | «запуск связи с демоном упал: <stack>» | Electron's uncaught handler |
| a throw in `start()` of `app.ts` (start-critical) | «запуск не удался: <stack>» | Electron's uncaught handler |
| a throw in the first window's `whenReady` step of `app.ts` (start-critical) | «первое окно не открылось: <stack>» | Electron's uncaught handler |
| a throw while `main.ts` requires `app.ts` (a module's top) | «запуск не удался: <stack>», written by `main.ts` | the throw goes on: Electron's error box, as in 1.1.1 |

The sweep (`D:\AI-PROJECTS\Kermach\fiber-log-proof\sweep\`): each of the 60 members of `build/effect-main.ts` taken out in
turn, one hidden start each. Before the last two rows, 11 members gave no line: 9 at a module's top (Electron's box, no
line) and 2 (`Effect.serviceOption`, `Option.getOrNull`) in the first window's step (no window, no box, no line). After,
every member either leaves the window and the link working or writes a failure line.

An interruption (a cancel, a closed scope, `dispose()`) writes nothing. A limits poll whose `start()` throws keeps its own
line «<what>: опрос не запущен». A defect in an attempt of the link is caught by the start, as 1.1.1 caught a throw inside
`ensureDaemon`: «демон не запустился» with the defect's stack, and `ensure()` rejects with that error (before, with
«программа выходит, демон не поднимается»).

"Electron's uncaught handler" is `raise()`: the error is thrown on the next turn, outside fibers and promises, so Electron
shows its error box with the stack and the process lives on, as for an uncaught error of 1.1.1. For a throw in `start()`
this is more than 1.1.1 did (an unhandled rejection, nothing for the person to see).

The probe seam: `KERMACH_TEST_DEFECT=start` (start() throws after the hang watch) or `link-start` (the start fiber of the
link dies at once). `app.ts` reads it only when `app.isPackaged` is false (`main-clock.ts testDefect`): the installed app
never reads the variable. Tests: `test/main-domain/fiber-log.test.mts` (red first: 9 of 12). The live probe:
`D:\AI-PROJECTS\Kermach\fiber-log-proof\live\` (`box-*.txt`: Electron's own handler, its error box replaced by a recorder).

# The hygiene of main's Effect modules — 14.12.2026 (branch `m04/effect-hygiene`)

Part B, item 5 of `docs/answers-04-s10.md` §3. `scripts/check-effect-hygiene.cjs` counts, in every TypeScript module of
`main/` that imports Effect, the timers of the platform (`setTimeout`, `setInterval`), the promises made by hand
(`new Promise`, `Promise.withResolvers`) and the empty `catch` (a comment inside does not fill it). Each hit that stays is
in its list `ALLOW`, keyed by the file, the kind and the line, with its reason; a new hit, or an entry that finds nothing,
fails `test/unit/effect-hygiene.test.mts` (the way `main-layers.test.mts` holds the import rule). The same test runs the
counter on a fixture of each kind. `node scripts/check-effect-hygiene.cjs` prints the count of each module.

Found on `main` at `50dc2f3`: 16 in 7 modules — `daemon-wire.ts` 3, `processes.ts` 2, `main-clock.ts` 3 (the empty catch
of `stderrSaid` came with the fiber log), `exec-worker-life.ts` 2, `update-net.ts` 4, `limits-pollers.ts` 1,
`hang-watcher.ts` 1. Moved onto Effect, with the same answers and lines:

- `main-clock.ts promiseOf(runner, effect)`: the one bridge from a fiber of a runner to the promise of a plain caller.
  `sleepMs` is `promiseOf(Effect.sleep)`.
- `limits-pollers.ts stopWithin` and `exec-worker-life.ts settleWithin`: the bound is `Effect.timeoutOrElse` on the
  runner's clock, not a hand-made race with a timer. The stop (and the set of held stops) is taken at the call, as before.
- `update-net.ts` the service's `getText`: `promiseOf`.
- `daemon-wire.ts openPipe`: `Effect.callback` over `net.connect`, not a promise under `Effect.promise`. No finalizer
  was added: an interrupted open leaves its socket as before.

Left, each with its reason in `ALLOW` (12): the Clock itself (`unrefClock`), `promiseOf`, the stderr of a module runner,
the two adapters of `processes.ts`, `DaemonClient.request` and its answer limit (the plain client of `client.js`), the
promise of `run()` of the launch thread (settled by a message), the download of the updater (the events of `net.request`)
and its two dropped failures, the finalizer of the watch thread.

A difference no caller sees: a promise of `promiseOf` whose runner is disposed stays pending. The waits moved here run in
will-quit, before the `dispose()` of `quit`, or on a module runner that is never disposed.

# The limit providers and Telegram's PowerShell through the adapters — 14.12.2026 (branch `m04/limits-http`)

Part B, item 7 of `docs/answers-04-s10.md` §3.

- **Http** got `fetch` and `get`, the platform's own, looked up at each call (the transcripts' recorder wraps
  `globalThis.fetch` and the modules' `get` before main loads). command-code, droid, gemini and zcode call
  `httpAdapter().fetch`, copilot's `getJson` (opencode takes it) `httpAdapter().get`. Not re-implemented over
  `Http.request`: fetch follows redirects, decodes the body and names its errors (`AbortError`, `TypeError`), and that name
  is in the line «сервер … недоступен (…)».
- **Processes** got `execFileThread`: the worker thread of t1863 that starts powershell.exe off the main thread, its text
  unchanged. `ps()` of `telegram.ts` maps its outcome to the same answers and errors; the fallback without worker
  threads is `Processes.execFile` with the same 20 s limit.
- The transcripts record none of these calls: the pollers are off in every session, and no session has a Telegram token,
  so no DPAPI PowerShell runs. No entry of the register.
- `test/main-domain/limits-http.test.mts`: the built providers and `telegram.js` on a host with fake adapters, and the
  live adapters on a local server and a node child.
- antigravity's own `https.request` to the local language server (`rejectUnauthorized: false`) is not a call of this item;
  it is behind its own port (`d.request`) and stays.
