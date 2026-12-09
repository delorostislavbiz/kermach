# ADR 0005 — Cutover: the Effect daemon is the daemon

Status: **DRAFT**, written during the cutover soak (`docs/answers-03-r29.md` §4). Not accepted and not carried out.
It is accepted by the verdict of the owner on the soak build; the date, the build and the commit go here then.
Everything below that describes the cutover is in the future tense on purpose. Steps: `docs/cutover-checklist.md`.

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
  D-001…D-011 at the time of this draft);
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

After the verdict of the owner on the soak:

1. **The Effect daemon will be the only daemon of the app**, in every channel. `daemon/daemon.js` will leave the
   shipped app.
2. **A frozen copy of the legacy daemon will stay in the repository as a test fixture**
   (`test/fixtures/legacy-daemon/`: `daemon.js` and copies of the four modules of `daemon/` it requires). It will
   never be edited again. It is the oracle of the ported checks, of the cross-version scenarios and of every
   "the same as legacy" comparison (plan 03 §3.3).
3. **`KERMACH_DAEMON_IMPL` will be removed.** `daemonEntry()` will return the bundle. `KERMACH_DAEMON_ENTRY`, which
   names a file for tests and is ignored by an installed app, will stay.
4. **No wire change comes with the cutover.** The pipe protocol, the hook bodies, `sessions.json` and the files in
   the data folder stay as they are (plan 03 §3.1): a window of an older build and a daemon of a newer one, and the
   other way round, go on working, and the scenario `cross-version` keeps that true on one data folder.
5. **There will be no way back by a switch.** The way back is a release: the cutover is a series of commits that
   `git revert` undoes, and the previous build stays published.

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
- The unit tests that guarded copies against the text of `daemon.js` will compare with a file that no longer
  changes; they become a record, and some may go (`docs/cutover-checklist.md` §3).
- The stable channel will get the Effect daemon with its next release. A stable user will meet it through an update
  over a running legacy daemon: the install smoke test gets that case.
- `daemon/client.js`, `protocol.js`, `platform.js`, `own-root.js`, `secrets.js`, `claude-statusline.js`,
  `codex-hook.js` and `credits-tab.js` stay JavaScript in `daemon/` — they are used by the main process, by `bin/`
  and by the agents' hooks. Moving them is Migration 04.
- ADR 0003 ("a second entry point beside the legacy one … which daemon starts is a switch") will be superseded in
  that part.

## Open on the day

- What `daemonEntry()` does when the bundle is missing (today: falls back to legacy).
- Whether the scenarios on the frozen copy run on every push or nightly.
- Whether the cutover commit and the first stable release with the Effect daemon are one step.
