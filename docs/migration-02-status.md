# Migration 02 — status, 02.12.2026

Interim report for `docs/plan-migration-02-corrected.md`. Ukrainian: `migration-02-status-uk.md`.
Details of the golden suite: `test/golden/README.md`. Channel: `docs/channel-next.md`.

## Where the plan stands

| Phase | State | Proof |
|---|---|---|
| 1. Toolchain | done | CI job `checks`: frozen install, layout, node-pty under Node 24 and Electron 44.5.1, typecheck (`daemon` and `daemon/next` 0 errors), fmt/lint, tests, app smoke in both channels |
| 2. Installer and CI/CD | done | `release-win` green; pre-release `next-v1.0.9-1`, asset digest equals the build checksum; install smoke incl. update over a running instance |
| 3. Golden tests | mostly | Tier A: 21 entry points green on legacy. New scenarios: 50 (basics, handshake, lifecycle, hooks, attach, sleep, sleep-setting, codex-rollout); 25 of them ran 10 times in a row green locally on 01.12, the 11 sleep ones 10 times in a row on `next` on 02.12, no processes left |
| 4. Daemon on Effect | ported, not cut over | Pure core: 6 modules with unit tests on legacy and next. `dist/daemon-next.cjs`: **50 of 50** golden scenarios, **11 of 11** ported legacy checks |
| 5. Docs and handoff | this file | Report, ADRs, architecture update: not written |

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

`daemon/next/main.ts` → `vp pack` → `dist/daemon-next.cjs` (326 kB, Effect 4.1.7 inside the bundle: the daemon outlives app
updates, a module loaded lazily from `node_modules` could be replaced under it). Done: log (same file and lines, `упал:`),
pipe with the legacy pipe check, channel key, `hello` gate with `Data.TaggedError`, `list`, `shutdown`, idle exit that
ignores `tray`. Node callbacks only put signals into one queue; one fiber applies them. One `Effect.runFork` at the entry.

Since 02.12 also: terminals (`create`, `list`, `write`, `read` as text, `kill`, events `created` and `exit`,
`sessions.json`, tab environment, `shutdown` that kills the process trees) and the hook receiver (403/404, `onHook`,
agent states, prompt/reply with secrets hidden, `unseen` and `seen`, conversation ids). Pure core with unit tests on
two providers (the legacy text and the port): `keep-cursor`, `input-box`, `hook-talk`, `tab-env`, `pty-args`, `merge-meta`. Then `attach` (snapshot, then the output held while it was taken),
`detach`, `resize` with the cursor kept, `update` (`merge-meta`), `read` with colors.

Golden on `next`: **50 of 50 scenarios on Node and on Electron-as-Node** (the same 50 are green on the legacy daemon).
CI runs all of them on `next` in both runtimes.

Then the title and `autoTitle`, agent states by title, OSC 9, input and the Codex turn line, `runs`, the DA1 answer,
redraw of a scrolled alternate screen, the tab log, the hooks settings file and the Codex hook flags (`codexHook`).
The state patterns are cut out of `daemon/daemon.js` by a script, not retyped: they hold braille and symbol characters.

Then sleep and wake of a Claude tab (the `sleep` command, the wake recipe, held input, the status line as the
"ready" signal), cache warm, `releasePty`, group kill outside Windows. Every command of the contract now has an answer.

Then the Codex rollout fallback (t777; the scenario keeps the journals in a temp `CODEX_HOME`). Nothing of the legacy
daemon is known to be missing. The group kill outside Windows is written but **never run**: all runs are on Windows.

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

`t1315-moved` was red once in 7 runs (case "without the mark: terminalus.t1315probe is copied"). It is about
`localStorage` of the window, not about the daemon; 6 runs after it are green on both daemons. **The cause is not found.**

## Findings

- **Plan §6.3, exit states — my correction of 02.12.** I wrote that the legacy daemon sends `state: 'exited'` for any
  code. That was wrong: it is so for a plain shell only. An agent tab (`claude`, `codex`, `credits`) that nobody closed
  and that exits with a non-zero code gets `state: 'error'`, as the plan says. In both cases the terminal leaves `list`.
  There is a scenario for each case now.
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

Scenarios for warm-up and for the `next` channel at the daemon level; frame recording and transcripts (§6.4);
10 runs in a row in CI; cross-version, soak, cutover; final report, ADRs, architecture update;
`THIRD-PARTY-NOTICES.txt` entry for Effect (when the bundle is shipped in the installer — it is not yet).
