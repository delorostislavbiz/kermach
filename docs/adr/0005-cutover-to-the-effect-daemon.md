# ADR 0005 — Cutover: the Effect daemon is the daemon

Status: **Accepted, 11.12.2026**, by the verdict of the owners on the soak (`docs/answers-03-r37.md` §1).
**Changed on 29.12.2026** (`docs/plan-1.5.0.md` §6.3): CI does not run the scenarios and the ported checks on the frozen copy any
more, and the scenario `cross-version` is gone. That ends point 6 below, and the parts of points 2 and 4 that name these runs. The
update from 1.0.9 over its running daemon stays checked by the installer smoke. That a window of one build works with a daemon of
another (point 4) is still the rule for the wire, but no run in CI holds it now: only a run by hand (`GOLDEN_IMPL=legacy`).

- date of the verdict: 11.12.2026
- build: `next-v1.0.9-5`, 47.9 hours of one daemon. Two exceptions: the full day on `-6` is waived (`-6` was never
  installed; what it adds, D-013, is in this cutover), and the once-lines of `docs/soak-log.md` not ticked yet are carried
  over to `next-v1.0.9-7`, and then to the draft of 1.1.0 on the owner's live app (`docs/answers-03-r38-39.md` §1). They
  hold back the release 1.1.0, not this decision.
- the cutover on `main`: `f1cd630`, the merge of pull request 4 (`cutover-03`: commits `cutover 1/4` … `4/4` and the
  repair of `build/update-stop.js`), 11.12.2026. Accepted as done by the owners (`docs/answers-03-r38-39.md`).

What is done and what is open, line by line: `docs/cutover-checklist.md`.

## Context

Since plan 02 the app holds two daemons. `daemon/daemon.js` (legacy, about 2 560 lines, one class per terminal) is the
reference. `daemon/next/` (TypeScript on Effect 4, bundled to `dist/daemon-next.cjs`) was first a port of it by
structure (ADR 0003) and was then rebuilt by plan 03 into a core where a tab is data and one pure function, and
everything that changes it goes through one inbox (`docs/daemon-core-design.md`). Which file starts is decided by
`daemonEntry()` in `daemon/client.js`: by the channel and by `KERMACH_DAEMON_IMPL`.

Two daemons are a cost that grows:

- every rule of a tab exists twice, and eight unit test files read the text of `daemon.js` to compare it with
  `daemon/next` (`grep -rln "daemon.js" test/unit`);
- every scenario runs twice, and a difference has to be either removed or registered (`docs/divergence-register.md`,
  D-001…D-013);
- the installer ships a file that is started only on request, and a user who sets the variable runs code that no
  longer gets fixes.

What stood against the cutover was confidence. It rests on:

- the golden scenarios on both daemons in both runtimes, the ported checks of the maintainer, and the domain tests on
  a test clock (ADR 0002, ADR 0006);
- the registered divergences: each is a decision with a reason and a scenario, not a surprise;
- the measurements (report §27–§28): start, memory, throughput, and the echo of a keystroke, which after the
  scheduler fix is level with legacy under load and 0.07 ms behind on a quiet tab — the known price of the single
  writer (`docs/daemon-core-design.md` §7a);
- the soak: the soak build (`next-v1.0.9-5`, then `-6` with D-013; `-2`…`-4` are void, report §30.2) used by the owner as the daily tool, with the checklist of plan 02 §7.7 and
  the lines added to `docs/soak-log.md` since.

## Decision

1. **The Effect daemon is the only daemon of the app**, in every channel. `daemon/daemon.js` leaves the shipped app.
2. **A frozen copy of the legacy daemon stays in the repository as a test fixture**
   (`test/fixtures/legacy-daemon/`: `daemon.js`, copies of the seven files of `daemon/` it needs, and a
   `package.json`). It is never edited again; a unit test holds every file by its sha256. It is the oracle of the ported checks, of the cross-version scenarios and of every
   "the same as legacy" comparison (plan 03 §3.3).
3. **`KERMACH_DAEMON_IMPL` is removed.** `daemonEntry()` returns the bundle. Without the bundle it throws an error that
   names the file and what to do; the window shows it. There is no fallback. `KERMACH_DAEMON_ENTRY`, which names a file
   for tests and is ignored by an installed app, stays.
4. **No wire change comes with the cutover.** The pipe protocol, the hook bodies, `sessions.json` and the files in
   the data folder stay as they are (plan 03 §3.1): a window of an older build and a daemon of a newer one, and the
   other way round, go on working, and the scenario `cross-version` keeps that true on one data folder.
5. **There is no way back by a switch.** The way back is a release: the cutover is a series of commits that
   `git revert` undoes, and the previous build stays published. The `main` from before the migration is kept by the
   owners as the branch `archive/main-v1` and the annotated tag `main-v1-final`, both at `da4fc02` and protected.
6. **The scenarios run on the frozen copy on every push**, in Node. It costs no time: the run on Node that was made
   twice over went.

## What was considered and not taken

- **Keeping the switch for one more release.** It keeps the cost above and tests a path nobody is meant to use. The
  soak build already is the release in which both exist.
- **Deleting the legacy daemon altogether.** The scenarios would lose their oracle, and a registered divergence
  would have nothing to be a divergence from.
- **Cutting over before the soak**, on the strength of the tests alone. The tests say the two daemons behave the same
  where a scenario looks. The soak is what looks where no scenario does: days of uptime, sleep and resume of the
  machine, an update over a running daemon, real agents.

## Consequences

- One daemon to change. A change of behaviour is a change of a scenario, or a registered divergence against the
  frozen copy.
- The unit tests that guarded copies against the text of `daemon.js` compare with a file that no longer
  changes: a record. They stay: a red one says that a rule of the daemon was changed. (Since 29.12.2026 they hold its answers
  as data, `test/fixtures/legacy-daemon-answers/`, and read no text of it.)
- The stable channel gets the Effect daemon with the first stable release made after the cutover. A stable user meets
  it through an update over a running legacy daemon: the install smoke test has that case, from `next-v1.0.9-6`; the
  same from the stable 1.0.9 is a step of `release-stable.yml` on every tag `vX.Y.Z` (pull request 6), and was done
  by hand from `-5` on the legacy daemon to `-7` (pull request 7).
- A working tree needs `pnpm run build:daemon` before the app or the scenarios can run.
- The daemon files delivered to an app by copying the sources are no longer enough: the bundle has to be built and
  carried too (`docs/fact-a-live-app.md`).
- `daemon/client.js`, `protocol.js`, `platform.js`, `own-root.js`, `secrets.js`, `claude-statusline.js`,
  `codex-hook.js` and `credits-tab.js` stay JavaScript in `daemon/` — they are used by the main process, by `bin/`
  and by the agents' hooks. Moving them is Migration 04.
- ADR 0003 ("a second entry point beside the legacy one … which daemon starts is a switch") is superseded in that part
  (its status line, 12.12.2026).

## Open

Nothing. The order was decided on 11.12.2026 (`docs/answers-03-r36.md` §2, `docs/answers-03-r37.md` §5): `kermach-next` went into
`main` first, the cutover follows by a pull request, and the first stable release with the Effect daemon, 1.1.0, is a later
step of its own: tagged on `main` after the cutover, its draft is the last soak (`docs/answers-03-r38-39.md` §1,
`docs/stable-release.md`).
