# Golden checks of the daemon (plan §6)

`pnpm test:golden` runs `test/golden/ported.cjs`: the maintainer's own check scripts (Tier A of the plan) as child
processes. A check passes when it exits with 0 and its report ends with `ИТОГ:` without a failure.

```
node test/golden/ported.cjs                      # all 21 entry points, on dist/daemon-next.cjs
node test/golden/ported.cjs t85-daemon t82-clear # some
node test/golden/ported.cjs --daemon <file>      # the 11 checks that depend on the daemon file, on another file
node test/golden/ported.cjs --list
```

`pnpm run build:daemon` first. A name of no check, and a run of nothing, end with an error.

Each check runs at most 300 s; on the limit its line says `(timeout after 300 s)`. Next to each check runs
`watch-ported.cjs`. It is silent for the first 120 s; the longest normal check takes about 60 s. After that it prints
`still running <check>` every 30 s with the free memory and the processes of the run (issue #97: a hung CI job can lose its
log, so the live log is the only place where a hang shows).

## What each check needs from a new daemon

| Group | Checks | `--daemon` |
|---|---|---|
| Start the daemon file themselves | `t85-daemon`, `t333-title`, `t334-states`, `t1210-hooks`, `t82-clear`, `t1013-race`, `t1464-redraw`, `t1316-legacy` | yes |
| Start the daemon through the app | `t1315-moved`, `t-warm-tab` (plan name `t2039-warm-tab`), `t2099-utf8` | yes — the runner sets `KERMACH_DAEMON_ENTRY`, `daemon/client.js` takes the file from it (never in an installed app: `daemonEntry()`, unit test `test/unit/daemon-entry.test.mts`) |
| Checks how the app quits; green even on a daemon file that throws | `t1216-launch/quit.js` | not about the daemon file |
| Starts its own copy of `dist/daemon-next.cjs` with its own `node-pty` | `t1216-launch/pdaemon.js` | no — it always takes the build of the tree |
| Read the **source text** of the frozen legacy daemon and pull functions out of it by name | `t1181-resize`, `t2152-field-mark`, `t2059-safe/cursor-probe.js` | no — they cannot see a bundled daemon; candidates for unit tests of the pure core (plan §7.1) |
| Test other modules (`daemon/own-root.js`, `main/` settings and stores) | `t141-own`, the rest of `t2059-safe` | not about the daemon file |

`--daemon` was checked both ways: with a file that throws on start all 11 checks fail, with the legacy daemon all 11 pass.
CI runs every check once, on the daemon of the app. Until 29.12.2026 it ran them on the frozen legacy daemon too;
`--daemon test/fixtures/legacy-daemon/daemon/daemon.js` still does it by hand.

## Language

`t1216-launch/quit.js`, `t1315-moved` and `t-warm-tab` find the app window by its Russian title and assert Russian
texts. They start Electron with `--lang=ru` (`app.getLocale()` follows the switch), so the system language does not
matter (on a GitHub runner `t1216-launch` and `t1315-moved` pass this way). `t-warm-tab` is skipped there with a visible
line: the runner window is narrower, the rule of the input field wraps and the check cannot find the field — it runs
locally only. `locale-probe.cjs` is run the same way as a guard; if it does not see Russian, the three are skipped with a
visible line.

## Scenarios on the harness (plan §6.1, §6.3)

`test/golden/harness.ts` starts a real daemon on its own data dir and pipe and drives it through the real
`daemon/client.js`. The daemon is `dist/daemon-next.cjs` (`pnpm run build:daemon` first); `GOLDEN_IMPL=legacy` points it
at the frozen legacy daemon in `test/fixtures/legacy-daemon`, by hand only. `test/golden/scenarios/*.test.mts` run in
`pnpm test`.
`GOLDEN_RUNTIME=electron` starts the daemon under Electron-as-Node. In CI the scenarios on Node are part 1 of the job `tests`
(`test/parts.cjs`), and the job `scenarios` runs them under Electron-as-Node. That an update takes over from the daemon of
1.0.9 is checked by the installer smoke (`build/smoke-install.cjs`, in `release-stable.yml`).

## Time

The plan asks for < 30 s per test and < 60 s for Electron checks. Not met by `t-warm-tab` (~180 s), `t1013-race` (~65 s),
`t2059-safe` (~40 s twice) and `t333-title` (~35 s). The checks are unchanged; making them faster means rewriting them.

## Files

- `ported/<name>/` — checks as copied, paths fixed (`src/` is the repo root, `spikes/<x>` is `../<x>`); bytes kept
  (`.gitattributes`), screen snapshots contain CR.
- `ported/.gitignore` ignores everything not committed: checks write reports, logs and data dirs next to themselves,
  with local paths inside. A new file needs `git add -f`.
- Fixtures other checks refer to: `_lib`, `t909-daemon`, `t1330-grader`, `t1154-lostlines`, `t1463-input`, `t58-links`
  (needs `python`), `t127-codex`, `before-t1316`, `dev-data` (a synthetic project list).

## Transcripts (plan §6.4)

`test/golden/transcript.ts` records every frame of a conversation on the raw pipe as `{dir: 'c2d' | 'd2c' | 'hook', msg}`
and replaces what differs between runs and machines: terminal ids, pids, times, the channel key, the hook token and
port, the conversation id, every absolute path, hashes. `scenarios/transcript.test.mts` plays one conversation
(handshake, a terminal, input and screen, three hook events, seen, update, resize, an unknown command, kill, shutdown)
and compares it with `transcripts/session.jsonl` by meaning: each request with its reply, the events of the terminal in
their order with all fields, the hook posts with their status. Output chunks (`data`) are not compared; the screen is,
through `read`, by the lines of the script only (the banner of the shell holds the Windows version).

The baseline is recorded from the legacy daemon: `GOLDEN_IMPL=legacy GOLDEN_RECORD=1 pnpm test
test/golden/scenarios/transcript.test.mts` (ignored on the Effect daemon). Record it again after a merge of `main` that changes the protocol.

## Not done yet

Transcripts of more than one conversation (sleep and wake, a Codex tab, two clients).

## Flaky tests

No "N runs in a row" gate (plan 03 §4). A test that fails without a code change is fixed or listed in
`test/quarantine.json` with a reason, a note and a date. A listed ported check gets one retry in `ported.cjs`; a listed
scenario takes it through `quarantine()` of `test/quarantine.ts`. The retry must pass. Anything flaky that is not
listed is a failure.
