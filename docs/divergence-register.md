# Divergence register

Every place where this branch behaves differently from the frozen `main` on purpose (plan 03 §1.2, §3.2): a fix of a
legacy bug or an intended change of behaviour. A change that is not listed here is a regression. The scenario or check
that covers an entry carries the mark `divergence: <id>`.

| Id | Date | What differs from legacy | Why | Covered by | Commit |
|---|---|---|---|---|---|
| D-001 | 03.12.2026 | `renderer/theme.js`: the one-time copy of `localStorage` keys `terminalus.*` → `kermach.*` collects the old keys first and then copies them. Legacy called `setItem` while walking `localStorage.key(i)`. | An insert changes the order of the keys, so legacy skipped some and set the mark `kermach.moved` anyway: after the rename a part of the window settings did not move. In a hidden window 111 of 300 random key sets lost a key. It also made the ported check `t1315-moved` red about once in six runs. | `test/smoke/theme-moved.cjs` (red on the legacy loop, green after the fix; runs in `pnpm run test:smoke`); the ported check `t1315-moved` | `migration-03: S0 D-001` |
| D-002 | 05.12.2026 | `daemon/client.js` `ensureDaemon()`: while nobody listens on the pipe, the daemon is started again 3 s and 6 s after the first start, within the same 10 s wait (three starts at most). Legacy started it once. | A daemon started in the moment when the pipe of a daemon that was just killed is not released yet finds the pipe taken and leaves with code 0; the window then got «демон не ответил за 10 с» (seen on a GitHub runner, 04.12; report §14.1, `answers-03-s7.md` §2). The client goes by time, not by "the started process has exited": the daemon is started through rundll32 and the client has no handle of it. A normal start takes 0.35–0.5 s (8 measurements, both daemons), so a start that is only slow may get a second daemon beside it, which finds the pipe taken and leaves — as with two windows started at once. | `test/golden/scenarios/restart-race.test.mts` (red on the unfixed client on both daemons, green after; the moment of Windows is replaced by a daemon entry that leaves on its first starts) | `migration-03: D-002` |
| D-003 | 05.12.2026 | A tab whose wait for the number of its process failed (PidFail) and whose process does not exit: 9 s later (`PID_WAIT_MS + QUERY_MS`, the wait for the number plus the own-root check) the daemon ends the tab — one line in `daemon.log` («выхода нет 9000 мс после сбоя ожидания номера — вкладка закрыта, её процесс и консоль отпущены»), the lifetime of the tab is closed (the tree is killed once more, the console is given up). A late exit and late output of that process are dropped. Legacy waited for the exit without a limit. | In legacy such a tab stayed for ever if the exit never came: the process, the pty sockets and (in next) the Scope of the tab. Only the journal differs: no frame goes to the windows (they never got `created`). A tab with `meta.logPath` gets its screen written to that file at the limit, as it would at the exit. An exit that comes before the limit is handled as before. | `test/domain/life.test.mts` (two tests: the limit, the exit before the limit) | S7.8 (3) |
| D-004 | 05.12.2026 | A Claude tab that is closed (`kill`) while it falls asleep, whose process is gone and whose exit event does not come: when the 15 s of the sleep are due (`SLEEP_EXIT_MS`) the tab ends — one line in `daemon.log` («закрыта при усыплении, claude вышел, а события выхода нет 15000 мс — вкладка закрыта»), `exit` with code 0 and state `exited` goes to the windows as for any closed tab, the tab leaves `list` and `sessions.json`, its lifetime is closed (nothing more is killed: the process is gone, and the console was closed by the kill of the sleep and the kill of the command). An exit event that comes later is dropped. Legacy (`sleepStuck`, `daemon.js:879`, does not look at `killed`) counted the tab asleep: no `exit`, the line «считаю уснувшим», the note of an asleep tab on its screen. | In legacy the closed tab stayed in `list` as asleep, a window that opened showed it again, and input started `claude --resume` in a tab the user had closed (`docs/answers-03-s6.md` §2). If the exit event comes within the 15 s the tab ends as before. | `test/domain/life.test.mts` (mark `divergence: D-004`, with a trace: the end at the 15 s, a late exit event, input into the closed tab), `test/unit/domain/tab.test.mts` (the same on the tab; a tab that is not closed still becomes asleep), and the test of the other path that was there already — «the exit of the tree is the end of the tab, not sleep» | `migration-03: D-004` |

## Candidates (not changed, recorded so that they are not forgotten)

- **The number of the Codex conversation from the rollout journals** (`core/codex-rollout.ts`, legacy `codexRollout`):
  the journals are read in the same turn as the OSC 9 that ends the turn, through `look`. Moving the reading into an
  asynchronous file adapter would set the number one turn later than the state — a visible change with no benefit
  for the user now (`docs/answers-03-s7.md` §1). Kept as legacy does it.
- **A tab closed while it falls asleep whose tree is still alive 15 s later** (`core/sleep.ts` `sleepStuck`): the
  sleep is cancelled as for a tab that is not closed, what was typed after the kill goes to the same process, and
  the tab waits for its exit like any closed tab whose tree does not die. As legacy does it; D-004 does not touch
  this path. Pinned by `test/domain/life.test.mts` with a trace snapshot. Asked in report §22: should it end too.
- **The windows get `exit` for a tab they never got `created` for** when the wait for the number of its process
  fails (PidFail): the request is refused, the tree is killed, its exit is told to every client. Kept: D-003
  adds only a limit for an exit that never comes and does not change this. Pinned by `test/domain/life.test.mts`.
- **A window that does not read grows the memory of the daemon** (legacy: `onData` writes into the socket and
  never looks at its buffer): terminal output is never dropped or slid, there is no limit; what a stalled client
  has not taken waits in the buffer of its socket. Kept as legacy does it (`docs/answers-03-s2.md` §1: "no loss,
  no limit … record it, don't change it here"). No test fills the buffer of a stalled client.

## What is not a divergence

- The lenient reading of commands, the answers to wrong commands and the texts of errors are the legacy behaviour,
  recorded in `test/golden/transcripts/crooked.json` and `crooked-create.json`.
- The internal order in which the next daemon applies signals (one queue, ADR 0003) is not visible to a client in any
  test; it is described in the ADR, not here.
