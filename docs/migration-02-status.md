# Migration 02 — status, 02.12.2026

**Historical working notes.** The current state is the first section of `migration-02-report.md`; the plan in force
is `plan-migration-03.md`. Known stale lines here: "10 runs in a row" is no longer a gate; the Effect entry in
`THIRD-PARTY-NOTICES.txt` exists.

Working notes for `docs/plan-migration-02-corrected.md`. Ukrainian: `migration-02-status-uk.md`.
Details of the golden suite: `test/golden/README.md`. Channel: `docs/channel-next.md`.

## Where the plan stands

| Phase | State | Proof |
|---|---|---|
| 1. Toolchain | done | CI job `checks`: frozen install, layout, node-pty under Node 24 and Electron 44.5.1, typecheck (`daemon` and `daemon/next` 0 errors), fmt/lint, tests, app smoke in both channels |
| 2. Installer and CI/CD | done | `release-win` green; pre-release `next-v1.0.9-1`, asset digest equals the build checksum; install smoke incl. update over a running instance |
| 3. Golden tests | mostly | Tier A: 21 entry points green on legacy. New scenarios: 72 (basics, handshake, lifecycle, hooks, attach, sleep, sleep-setting, codex-rollout, warm, persist, channel-next, tray, cross-version, transcript); 25 of them ran 10 times in a row green locally on 01.12, the 11 sleep ones 10 times in a row on `next` on 02.12. **Leftovers:** on 02.12 seven legacy daemons started by my runs of 01.12 (18:26–19:51) were found alive, each with one shell; killed by PID. Which run leaves them is **not found**: the runs of 02.12 left nothing |
| 4. Daemon on Effect | **behaviour ported, structure of §7.1–7.4 partly built**, not cut over | `dist/daemon-next.cjs`: **72 of 72** golden scenarios; ported legacy checks **10 of 11** in the last batch run (the red one, `t1315-moved`, is a legacy bug of the window — see Findings; alone it is green). Pure core: 7 small modules with unit tests on legacy and next. Missing: protocol schemas, the session with one inbox, `Pty` and `Screen` as services — see "Structure against the design" |
| 5. Docs and handoff | written, not final | `migration-02-report.md` (+ `.uk.md`), ADRs 0001–0004, `architecture.md` §13 |

## Your three answers — what was done

1. **Daemon file for tests — "at your discretion".** `daemon/client.js` has `daemonEntry()`. `KERMACH_DAEMON_ENTRY` (absolute
   existing path) replaces the file; an app whose code lies in `resources\app` ignores it, so the environment of a tab or of
   the user cannot swap the daemon of an installed app. The plan's switch `KERMACH_DAEMON_IMPL=next` is there too.
   Result: **11 checks** run on another daemon file (8 through `--daemon`, 3 through the app). Proven both ways: on a file
   that throws all 11 fail, on `daemon/daemon.js` all pass. `t1216-launch` turned out not to depend on the daemon file.
2. **Unit tests instead of the source-reading checks.** `daemon/next/core/keep-cursor.ts` and `input-box.ts` are verbatim
   ports; `test/unit/core/*.test.mts` run the same fixtures on two providers — the legacy text (reference) and the port.
   The count of assertions equals the ported checks (79 for `inputBox`/`boxWhy`). Each was seen red on a broken port.
   Legacy `daemon/daemon.js` is not touched (rule 2). Left on the ported checks: the two `t1181` probes that need a real
   pty; `searchOpen`/`pickOpen` (`main/`) and `claudeFieldOf` (`plugins/`) — not daemon code.
3. **Window checks independent of the title.** Done another way, please confirm: the three checks start Electron with
   `--lang=ru` (`app.getLocale()` follows the switch), because besides the title they assert other Russian texts.
   On a GitHub runner the probe prints `getLocale: ru; preferred: en-US`.

## Effect daemon — what exists

`daemon/next/main.ts` → `vp pack` → `dist/daemon-next.cjs` (329 kB, Effect 4.1.7 inside the bundle: the daemon outlives app
updates, a module loaded lazily from `node_modules` could be replaced under it). Done: log (same file and lines, `упал:`),
pipe with the legacy pipe check, channel key, `hello` gate with `Data.TaggedError`, `list`, `shutdown`, idle exit that
ignores `tray`. Commands of clients, hook requests, timers of sleep and warm and the exit of a terminal go as signals into one queue; one
fiber applies them. One `Effect.runFork` at the entry. **Not everything goes through the queue** — see below.

Since 02.12 also: terminals (`create`, `list`, `write`, `read` as text, `kill`, events `created` and `exit`,
`sessions.json`, tab environment, `shutdown` that kills the process trees) and the hook receiver (403/404, `onHook`,
agent states, prompt/reply with secrets hidden, `unseen` and `seen`, conversation ids). Pure core with unit tests on
two providers (the legacy text and the port): `keep-cursor`, `input-box`, `hook-talk`, `tab-env`, `pty-args`, `merge-meta`. Then `attach` (snapshot, then the output held while it was taken),
`detach`, `resize` with the cursor kept, `update` (`merge-meta`), `read` with colors.

Golden on `next`: **72 of 72 scenarios on Node and on Electron-as-Node** (69 of them run on the legacy daemon and are green; 3 are cross-version).
CI runs all of them on `next` in both runtimes.

Then the title and `autoTitle`, agent states by title, OSC 9, input and the Codex turn line, `runs`, the DA1 answer,
redraw of a scrolled alternate screen, the tab log, the hooks settings file and the Codex hook flags (`codexHook`).
The state patterns are cut out of `daemon/daemon.js` by a script, not retyped: they hold braille and symbol characters.

Then sleep and wake of a Claude tab (the `sleep` command, the wake recipe, held input, the status line as the
"ready" signal), cache warm, `releasePty`, group kill outside Windows. Every command of the contract now has an answer.

Then the Codex rollout fallback (t777; the scenario keeps the journals in a temp `CODEX_HOME`). Nothing of the legacy
daemon is known to be missing. The group kill outside Windows is written but **never run**: all runs are on Windows.

### Structure against the design (§7.1–7.4, `docs/daemon-effect-design.md`)

What exists is the legacy `Session` class ported to TypeScript method by method inside an Effect entry point. It behaves
as the legacy daemon in every test we have. It is **not** the layout of the design:

| Plan | State |
|---|---|
| 7.1 protocol schemas (Effect `Schema`) | not written; only the `hello` gate has typed errors |
| 7.1 agent-state reducer as pure code | **done for the state change and the title** (`core/agent-state.ts`): `Session.setState` and `titleState` only apply its result. The unit test runs the legacy `setState` and `titleState` cut out of `daemon/daemon.js` as text and compares fields, log lines and the event on a grid of 14 400 inputs; 4 mutations of the reducer — red each time. **Not done:** the busy line (`busyState`, `busyLine`) still reads the screen and the clock inside `Session` |
| 7.2 services with fakes | **done:** `ProcessTree` (14 unit tests), `SessionStore` (7), `DaemonConfig` (6), `Log`. They are passed as plain values, not provided as Effect layers. **Not done:** `Pty`, `Screen` — node-pty and xterm are used directly |
| 7.3 `Session` actor with one inbox, child Scope per session, `EventBus`, policies | not written: pty output, the title, OSC 9, the exit of a process put to sleep and the timers of busy line, wake and redraw change `Session` straight from Node callbacks, as in the legacy daemon |
| 7.4 explicit `shutdown`, one runtime, `setEncoding` | done |
| Effect rule "no empty catches" | broken: 22 `catch {}` with a comment in `daemon/next` (8 of them in `Session.ts`), ported as they were |

The tree-kill branches (foreign number, free number, PowerShell silent, root gone during the check, taskkill with a
code, the group kill outside Windows) had no test at all; now each has a unit test with fakes. After this slice:
72 of 72 scenarios on `next` in both runtimes, 380 tests on legacy. What is left of the structure is the risky part:
`Session` with one inbox, `Pty` and `Screen` as services, protocol schemas. Whether it comes before the manual soak
(§7.7) is a question to you.

**A decision of mine, please check.** The bundle is `dist/daemon-next.cjs`, but Claude and Codex run two helper scripts
by path: `claude-statusline.js` and `codex-hook.js`. The daemon takes them from the folder `daemon` beside `dist`
(`dist/../daemon`) and writes a log line when one is missing. So an installed app must keep both folders.

The ported legacy checks on `dist/daemon-next.cjs` (`node test/golden/ported.cjs --daemon dist/daemon-next.cjs …`),
all 8 that take `--daemon`: **8 green of 8**.

| Check | On `next` | Why |
|---|---|---|
| `t85-daemon`, `t333-title`, `t334-states`, `t1210-hooks`, `t82-clear`, `t1464-redraw`, `t1316-legacy` | green | |
| `t1013-race` | green, 8 of 8 cases | **The fault injector was changed for the bundle, please check.** `gate-reject` replaced the module `own-root` at load; the bundle has it inside. For `daemon-next.cjs` the hook now makes the first read of `onExit` of the node-pty terminal throw: `whenPid` subscribes to it inside its Promise and so rejects. The path (`PidFail`) is covered by this case; for `daemon.js` the injector is as before |

The fault injectors of `t1013-race` and `t909-daemon` applied only to a file named `daemon.js`; they now apply to
`daemon-next.cjs` too. Before that fix `t1013-race` on `next` ran without the delays, so its earlier result meant nothing.
The three checks that go through the app, with `KERMACH_DAEMON_ENTRY=dist/daemon-next.cjs`: `t1315-moved`,
`t-warm-tab` (178 s), `t2099-utf8` — **3 green of 3**. So with the 8 above: **11 green of 11**.

`t1315-moved` is red in about one run of six (2 of about 12), on either daemon, case "without the mark:
terminalus.t1315probe is copied". It is chance, not the batch: the key of the tab holds the path of the temporary
project, which is new on every run, so the order of the `localStorage` keys differs from run to run. **The cause is
found and it is a legacy bug of the window, not of the daemon** — see Findings.

**A question to you.** With this check "10 runs in a row" of the ported checks cannot be reached. Either the two lines in
`renderer/theme.js` are fixed in this branch (collect the keys, then copy) — it is the only change of `renderer/` I
would make — or the check is left out of the 10 runs with the reason written down. I did neither.

## Findings

- **Plan §6.3, exit states — my correction of 02.12.** I wrote that the legacy daemon sends `state: 'exited'` for any
  code. That was wrong: it is so for a plain shell only. An agent tab (`claude`, `codex`, `credits`) that nobody closed
  and that exits with a non-zero code gets `state: 'error'`, as the plan says. In both cases the terminal leaves `list`.
  There is a scenario for each case now.
- **Legacy bug, `renderer/theme.js:11` — the one-time copy of `localStorage` keys `terminalus.*` → `kermach.*` loses
  keys.** The loop walks `localStorage.key(i)` and calls `setItem` inside it; an insert changes the order of the keys,
  so some are skipped, and the mark `kermach.moved` is set anyway — there is no second try. Repro: a hidden window with
  its own data folder runs the loop taken from `theme.js` as text on 400 random key sets (2–13 old keys): **in 143 sets
  at least one key was not copied**. For a user: after the rename some window settings may not have moved. Fix: collect
  the keys first, then copy. Not fixed here: `renderer/` is not touched in this branch.
- The daemon does not reopen terminals after a restart — the app does. A daemon on the same data dir starts clean.
- Two installed builds shared the notification activator CLSID and project automations (see `docs/channel-next.md`).
- `t-warm-tab` wiped every `KERMACH_*` variable; two lines keep `KERMACH_DAEMON_ENTRY`.
- Time limits of §6 are not met by five ported checks (`t-warm-tab` ~180 s). They are unchanged.

## Deviations from the plan

- Typecheck: `scripts/typecheck.cjs` instead of `tsc -b` (tsc counts errors of `plugins/` and `renderer/` as the daemon's).
- Electron 44 downloads its binary on first `require('electron')` — a separate CI step.
- `build/stage.mts`, not `stage.ts`; `rcedit` is called directly; `make-exe.js` is copied but not run.
- `release-win` also runs on pushes to `kermach-next` that touch `build/**` (`workflow_dispatch` needs the default branch).
- NSIS 3.13 on the runner, 3.04 locally. Install smoke installs the real artifact with `/D=<temp>`.
- Automations in `next`: two one-line gates instead of "plugin not registered". Updater: `check()` answers "no release";
  the text about pre-releases is not added (needs strings in four languages in `renderer/`).
- Fixtures missing in `daemon-checks` were added from the maintainer's tree; `dev-data/projects.json` is synthetic.
- New, not in the plan: `test/smoke/`, `test/unit/`, `KERMACH_DAEMON_ENTRY`, `GOLDEN_RUNTIME`.

## Not done

Scenarios of §6.3 that are still missing: the `shutdown` started by the tray icon, the warm cases `t2029` (claude started by hand) and `t2046`;
frame recording and transcripts (§6.4); 10 runs in a row in CI (locally: 4 + 4 runs of the 55 scenarios on `next`,
all green, stopped by the memory guard of the machine); cross-version, soak, cutover; the structure named above;
final report, architecture update (ADRs 0001–0004 are in `docs/adr/`);
`THIRD-PARTY-NOTICES.txt` entry for Effect (when the bundle is shipped in the installer — it is not yet).
