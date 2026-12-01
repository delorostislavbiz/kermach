# Migration 02 — status, 01.12.2026 (evening)

Interim report for `docs/plan-migration-02-corrected.md`. Ukrainian: `migration-02-status-uk.md`.
Details of the golden suite: `test/golden/README.md`. Channel: `docs/channel-next.md`.

## Where the plan stands

| Phase | State | Proof |
|---|---|---|
| 1. Toolchain | done | CI job `checks`: frozen install, layout, node-pty under Node 24 and Electron 44.5.1, typecheck (`daemon` and `daemon/next` 0 errors), fmt/lint, tests, app smoke in both channels |
| 2. Installer and CI/CD | done | `release-win` green; pre-release `next-v1.0.9-1`, asset digest equals the build checksum; install smoke incl. update over a running instance |
| 3. Golden tests | mostly | Tier A: 21 entry points green on legacy. New scenarios: 25 (basics, handshake, lifecycle, hooks), 10 runs in a row green locally, no processes left |
| 4. Daemon on Effect | started | Pure core: 2 modules with unit tests on legacy and next. Walking skeleton `dist/daemon-next.cjs`: **10 of 25** golden scenarios |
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

`daemon/next/main.ts` → `vp pack` → `dist/daemon-next.cjs` (202 kB, Effect 4.1.7 inside the bundle: the daemon outlives app
updates, a module loaded lazily from `node_modules` could be replaced under it). Done: log (same file and lines, `упал:`),
pipe with the legacy pipe check, channel key, `hello` gate with `Data.TaggedError`, `list`, `shutdown`, idle exit that
ignores `tray`. Node callbacks only put signals into one queue; one fiber applies them. One `Effect.runFork` at the entry.
A command that is not ported answers `не перенесено: <cmd>`.

Golden on `next`: handshake 5 of 5 on Node and on Electron-as-Node; idle 2; start, clean restart, log 3. Failing or
skipped 15: they need terminals and the hook receiver. Next slices: `Pty` + `Screen` + session → basics and lifecycle;
`HookReceiver` → hooks; then sleep and warm.

## Findings

- **Plan §6.3 vs the code:** "exit 0 → `exited`, non-zero → `error`" — the legacy daemon sends `exit` with
  `state: 'exited'` for any code and removes the terminal from `list`. The scenarios follow the code.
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

Scenarios for sleep and warm-up and for the `next` channel at the daemon level; frame recording and transcripts (§6.4);
10 runs in a row in CI; Phase 4 from terminals on; cross-version, soak, cutover; final report, ADRs, architecture update;
`THIRD-PARTY-NOTICES.txt` entry for Effect (when the bundle is shipped in the installer — it is not yet).
