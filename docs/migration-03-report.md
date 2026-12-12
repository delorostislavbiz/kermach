# Migration 03 — report

**Read "Current state" first: it is the only part kept up to date.** Sections 14–40 below are historical snapshots,
left in the order they were written (04.12–12.12.2026); where they disagree with "Current state", it wins. Sections 14–39 were
written in `docs/migration-02-report.md` and moved here on 12.12.2026 with their numbers (`docs/answers-03-r38-39.md`
§2 (4)); sections 1–13 stay there. New sections go here until plan 04 starts.
The plan in force is `docs/plan-migration-03.md`. Ukrainian: `migration-03-report.uk.md`.
Decisions: `docs/adr/0001…0006`. Intended differences from legacy: `docs/divergence-register.md`.

## Current state — 12.12.2026

Until 12.12 this section stood in `docs/migration-02-report.md`; its older states are in the history of that file (`git log -p docs/migration-02-report.md`).

| Area | State |
|---|---|
| Toolchain (pnpm hoisted, Vite+, TypeScript 7, Electron pinned), installer, CI, channel `next` | done |
| Which daemon starts | the Effect daemon (`dist/daemon-next.cjs`), the only one, in every channel, since the cutover (`f1cd630`, 11.12). There is no switch; without the file an error names it (`daemon/client.js` `daemonEntry()`). The legacy daemon is a frozen copy for the tests, `test/fixtures/legacy-daemon` |
| The Effect daemon | plan 03 S1–S9 are behind (report §14–§29): a tab is data and one pure `update`; every tab owns a `Scope`; layers `DaemonLive` / test services; `Schema` at the hook and `sessions.json` edges; the time rules on the clock of Effect; no empty `catch`, no `new Promise`, no platform timer outside `infra/` (counted by `test/unit/layers.test.mts`) |
| The plan | S10 done: the cutover is on `main` (`f1cd630`, ADR 0005), accepted by the owners (`docs/answers-03-r38-39.md`). S11 done on 12.12: this report, `architecture.md`, ADRs 0003, 0005, 0006, the register, plan 03 §7 ticked with its evidence, `docs/migration-04-outline.md`. `v1.1.0` is tagged on `ee136e5` and its draft is built (§40); the draft is the soak on the owner's live app (`docs/plan-decision-3.md`, part 2), then publish (`docs/stable-release.md`). While the draft is out `main` takes only documents and fixes. TERMINALUS is an archive |
| The soak | The verdict of 11.12, on `next-v1.0.9-5` (§32–§33, ADR 0005). The once-lines still open (real Codex tabs, the window closed and opened, sleep and wake, stop of the daemon from the tray, a Windows notification) are ticked on the 1.1.0 draft, on the owner's live app (`docs/soak-log.md`); they gate 1.1.0 |

### The channel defect and its fix, in five lines

From 04.12 to 07.12 every prerelease (`-2` … `-4`) bundled a `package.json` of the repository into its daemon.
The daemon took itself for the stable app and went to the stable pipe and data folder; on 06.12 a stable window worked
on such a daemon for 15 minutes (§30.2). Those five prereleases are void as soak builds and say "do not install".
The fix (D-012): the channel is read from the disk, a failed read is fatal, an installed app ignores
`KERMACH_CHANNEL`, the daemon gets its channel on the command line, and a working tree refuses to become stable by
itself. `smoke-install` checks the real names on every tag (on a runner); `scripts/guard-proof.cjs` shows on CI that a
scenario that lost its own pipe and folder stops at the guard before any daemon starts.

### Divergences from legacy (`docs/divergence-register.md`)

| Id | In short |
|---|---|
| D-001 | the one-time copy of `localStorage` keys (`renderer/theme.js`) no longer loses keys |
| D-002 | the window starts the daemon again at 3 s and 6 s while nobody listens on the pipe |
| D-003 | a tab whose wait for its process number failed and whose process never exits ends after 9 s |
| D-004 | a Claude tab closed while falling asleep, whose exit never comes, ends when the 15 s of the sleep are due |
| D-005 | journal lines on two failure paths (a Codex turn line, a step of a tab's life that is not in the table) |
| D-006 | a tab killed by `kill` whose exit never comes ends after 15 s |
| D-007 | after the `exit` of a tab nothing of it reaches a window |
| D-008 | a hook body that is JSON `null` is refused at the edge with one line |
| D-009 | the check of the Codex hook stops the tree of `codex app-server` only while it has not exited |
| D-010 | a journal line when more than 1000 signals wait in the inbox |
| D-011 | an unknown error before the daemon serves ends it with «упал: …» and code 1 |
| D-012 | how an app and its daemon tell their channel; the working-tree rule (`docs/channel-next.md`) |
| D-013 | the key of the channel: a refused rename is retried for about 2 s; a daemon that cannot write the key leaves before serving |

### Tests and gates

| Kind | Count | State |
|---|---|---|
| `pnpm run test` (`vp test run` with no path: unit, domain, and the scenarios on the default daemon — legacy, the oracle) | 1424 passed, 21 skipped in CI on `fc94aa1`; of them `test/unit` + `test/domain`: 67 files, 1331 tests (1332 after the line of D-013 (4)) | green |
| Scenarios (real daemon, real pty), `test/golden/scenarios`, next daemon | 105 passed, 9 skipped, in each runtime, CI on `fc94aa1` | green on Node and on Electron-as-Node in CI |
| Ported checks of the maintainer, `test/golden/ported` | 11 of 11 on next (§28.5) | green in CI |
| `scripts/guard-proof.cjs` (a scenario that lost its own pipe and folder stops at the guard) | a step of `ci` | `guard-proof: ok` |
| Install smoke, `build/smoke-install.cjs` | install, the real names of the channel, update over a running daemon, uninstall | green in `release-win` on every tag |

Every push runs `ci` (type check, `vp check`, unit, domain and the scenarios on legacy, `guard-proof`, the scenarios
of the next daemon in Node and in Electron, the leftover guard). A tag `next-v*` runs `release-win`: the scenarios twice in both runtimes (`repeat`), the installer, the install
smoke test. Before a push the executor runs `pnpm run typecheck`, `pnpm run check` and the unit and domain tests; the
scenarios run in CI only. The quarantine list holds one ported check
(`t1210-hooks`) and no scenario.

### Measurements against legacy (§28.5, one machine, Electron unless said)

| | legacy | next |
|---|---|---|
| Start to the answer to `hello`, median, Electron / Node | 168.9 ms / 198.9 ms | 187.7 ms / 228.1 ms |
| Private memory, no tabs / 10 tabs | 24.3 MB / 201.2 MB | 26.95 MB / 203.65 MB |
| Echo of a keystroke, quiet, median | 0.325 ms | 0.395 ms |
| Echo with 3 tabs pouring output into a window, median | 23.75 ms | 22.19 ms |
| Client read with windows | 33.3 MB/s | 36.1 MB/s |
| 500 opens and closes, then all closed: private MB / handles | 188.9 / 1685 | 190.6 / 1687 |

The quiet echo is 0.07 ms slower per keystroke; it is reported, not chased. Memory over days comes from the soak
(`soak-log.md`, «Memory of the daemon»).

---

*Historical sections follow.*

## 14. Plan 03, steps S3–S5, and the dependencies (04.12)

The design note of S2 was approved with changes A–G (`docs/answers-03-s2.md`); they are in `docs/daemon-core-design.md`.

**S3 — the daemon is a program over services.** `daemon/next/Daemon.ts` is the program; `main.ts` is the entry point
with the real services (`DaemonLive`); `test/domain/harness.ts` runs the same program on test services and the
`TestClock`. A defect in the handling of one signal is logged (`необработанная ошибка: …`) and the daemon goes on
([B]). The order of the start stays in the program, not in the layers: the legacy pipe check, the pipe, and only then
the writes to disk.

**S4 — the lifetime of a tab.** `domain/TabRuntime.ts`: a `Scope` per tab with its named timers in a `FiberMap` on the
Effect clock; the terminal process is registered as a release of that Scope. `later()`/`drop()` and the timer loop of
`finish()` are gone. The lifetimes are not closed at the end of the program: the order and the limits of shutdown stay
in the program ([A]). The daemon asks for a lifetime from a service (`TabRuntimes`), so a domain test counts opened and
closed ones. This answers question 8(b) of section 10.

**S5 — one source of time, and domain tests of the time-based rules.** The tabs, the hooks, the session store and the
timers of the daemon itself (the looks for sleep and warm, the save window, the cap of the shutdown) read the clock of
Effect. On the system clock stay the things compared with times the system or Claude gives: the window of the process
start (own-root check), the dates of the Codex log folders, the moment a conversation id changed, the log file.
Domain tests on the `TestClock`, through the whole daemon:

| File | Tests | What |
|---|---|---|
| `test/domain/daemon.test.mts` | 26 | start, hello, a tab, idle exit, shutdown, the save window to the millisecond, sleep at the threshold, the lifetimes |
| `test/domain/warm.test.mts` | 15 | cache warm: the cases of `t1826`, `t2029`, `t2031`, `t2039`, `t2046` |
| `test/domain/time-rules.test.mts` | 8 | wake, the turn line of Codex, the redraw of a scrolled alternate screen |
| `test/domain/tab-runtime.test.mts` | 10 | named timers and releases of a lifetime |

These run in CI and close the gap of `t-warm-tab`, which is skipped on GitHub runners. Mutations of the code that must
turn a test red: S3 13 of 13, S4 8 of 8 and 3 of 4 (the fourth changes nothing that can be seen), S5 6 of 6, 20 of 20
and 8 of 8. Unit and domain tests together: **459**. Scenarios on next: **78 of 78** on Node and on Electron-as-Node.

**Speed** (20 MB of output and the echo of one key; 5 runs each, interleaved, Electron 45.6.1; the base is the daemon
code of the tag `next-v1.0.9-2` built on today's dependencies): output 1014 ms → 1025 ms median (+1.1 %), echo
0.41 ms → 0.43 ms (inside the spread 0.39–0.50). Within the budget of +10 % ([G]). The bundle grew from 337 kB to
437 kB (`Layer`, `FiberMap`, `Scope`).

**Dependencies**, each as a commit of its own, no source change needed: Effect 4.1.7 → 4.2.0, node-pty
1.2.0-beta.15 → beta.19, vite-plus 1.8.0 → 1.9.0, Electron 44.5.1 → 45.6.1 (Node 24.23.0 and Chrome 156 inside). On
Electron 45 locally: all scenarios on both daemons, 21 ported checks on legacy with real windows, the app smoke in both
channels, the installer in CI. Not raised: pnpm 12 and `@types/node` 26 (new majors, a decision of their own). Not
checked by any test: Windows notifications on Electron 45 (`main/notify.js` relies on the id Electron gives a
notification) — a manual check on a soak build.

**Two races of the scenarios, found on slow runners.** (1) `lifecycle`: the test waited for the first of three
variables printed by `set` and read the screen once. (2) "daemon did not answer on the isolated pipe" (`cross-version`,
then `persist`): the harness now prints the tail of `daemon.log` and the state of the started daemons with this error,
and the second failure showed the cause — the next daemon left by itself with code 0, because a killed process is "not
alive" a moment before Windows closes its handles, and the pipe was still taken. The scenarios wait for `pipeGone()`.
No assertion was changed. `cross-version` stays in `test/quarantine.json` until the runs show it is gone.

**The job `repeat`** of `release-win.yml` (the scenarios twice, on tags `next-v*` and `repeat-*`) is in place; on a
branch push it is skipped, as it should. It has not run yet: it needs a tag, and tags are the maintainer's.

### 14.1 A legacy bug this shows (not fixed, behaviour unchanged)

`daemon/client.js`, `ensureDaemon()`: the daemon is started once and the client waits 10 s. After a crash of the daemon
(not a shutdown — for that `connectSettled()` waits) a window that starts a new daemon in the same moment can hit the
pipe that Windows has not released yet; the new daemon leaves with code 0 and the window gets «демон не ответил за
10 с». Both daemons behave the same. A fix would be a second start in `ensureDaemon()` when the started process has
exited. Should it be done in this branch?

### 14.2 Known and left

- A tab removed because its pid never came (`PidFail`, "консоль не подключилась") closes its lifetime only when the
  exit of the process arrives.
- `Session` still reads `~/.codex/sessions` and writes the log of a tab through `fs` directly.
- The time is read live, not once per turn of the dispatcher: tab code is also called outside a turn. Once per turn
  comes with S7.

## 15. Plan 03, step S7 so far, and a stop point (04.12, evening)

S7 is done in the order "pin first, then move". Steps 1–4 are pushed and green; step 5 (the decisions themselves) is
not started, because by the inventory it is more than twice the size the plan gives it — a stop point of the plan (§
rules, 4).

### 15.1 What is done

| Step | Commit | What |
|---|---|---|
| S5 tail | `74dd109` | Three domain tests for what moved to the Effect clock without a test: the sleep threshold set by the command, the shutdown cap with a tree that does not die, a sleep that is cancelled after 15 s |
| S7 (1) | `d495a58`, `7ca5f06` | **The trace.** The domain harness writes down, in order, everything the daemon does that the outside can see: frames to clients, spawn / write / resize / kill of the process, tree kills, log lines, writes to disk. Every domain test pins its trace with a snapshot. Run-specific values are named (`<tab 1>`, `<pid 2>`, `<tmp>`) |
| S7 (2) | `a58f0e7`, `7920e31` | **Unit tests of `Session` got doubles at the daemon level** (`test/domain/tab.test.mts`, 14 tests): DA1, OSC 9, late output and a late exit of a replaced process, the log file of a tab, the process options, resize, read with colours, the order "last output, then exit", twenty wake looks due at once, nothing fires after the end of a tab |
| S7 (3a) | `0d10d60` | **Signals of the process and the screen are data:** `PtyOutput`, `PtyPid`, `PtyExited`, `Woke` carry the generation of the process; `TitleChanged`, `Osc9`, `AltScrolled`. `Session.apply(signal)` applies them |
| S7 (3b) | `6602cdb` | **Timers are data:** `TimerFired { name, token }`, `BusyLooked { seq }`. No signal of a tab carries a closure. Whether a start of a timer still counts is asked when the signal is applied (`timers.take`) |
| S7 (4) | `32c9ea9` | **The time is read once per turn of the dispatcher.** Possible since no code of a tab that reads the time runs outside a turn (the entries were listed: the snapshot of an attach, `read`, the log file of a finished tab, the two questions of the screen parser, the release of the process) |

Rules kept in every step that touched daemon code: one closure became one signal, the number of turns through the
inbox is the same; **no trace snapshot changed**; mutations for every step (`3a`: 10 of 10 red; `3b`: 7 of 12 red, the
5 green ones are generation checks the code cannot reach — those timers are cancelled when the tab falls asleep, or
the tab cannot fall asleep while they run; `4`: 23 of 76 domain tests red when the time of the turn is never read
again); scenarios of the Effect daemon 78 of 78 on Node and on Electron locally before every push.

Speed against the commit before S7 (`7920e31`), median of 5 runs, Electron-as-Node: 20 MB of output 1 085 → 1 058 ms
after (3b) (after (3a) alone: 1 174 → 1 231 ms with overlapping spreads); echo 0.44 → 0.40 ms. Within the budget.

The job `repeat` of `release-win.yml` ran for real on the tag `repeat-1` (run 47416381905): four passes green, no
process left.

### 15.2 What the tests taught (all were faults of the tests, none of the daemon)

- Output reaches the screen one turn after it is emitted, and the screen may then post a signal of its own (a title,
  OSC 9). A helper that prints output waits two rounds "dispatcher, then screen". Before that, 1–2 runs of 40 failed.
- `until` of the harness counted turns only; on the runner 400 turns pass sooner than one timer of xterm. It now
  waits at least 400 turns and two seconds (ci 47423016836).
- The stack of an error names the folder of the checkout: the trace keeps the first line only (ci 47404008045).
- A test "nothing happens on OSC 9" in a plain terminal proved nothing: a plain terminal has no state. It uses a
  Claude tab now.
- The trace did not see the copy of the screen: the line of an asleep tab and the message of a failed wake-up go to
  the screen and to subscribers only. The trace now ends with the text of the screen of every tab (a screen that was
  given up is `gone`: its last write races with the dispose).

Stability after these fixes: 40 runs of `test/domain` in a row green on `32c9ea9`, 30 more with the screens in the trace.

### 15.3 The stop point: step 5 is 12–13 slices, not one

The plan gives S7 two lines. The inventory of `Session` (60 methods, about 900 lines in methods, 1 444 in the file):

| Group | Methods | Lines | Reads the screen | Notes |
|---|---|---|---|---|
| `tabInfo` | 3 | 29 | no | called by `hooks.ts` |
| agent state (`setState`, `setRuns`, `agentChanged`, `onOsc9`, `titleState`) | 7 | 70 | no | `nextState` and `titleSignal` are already pure |
| `codexRollout` | 1 | 65 | no | reads `~/.codex/sessions` — a file adapter with its result as a signal |
| `hooks.ts` | — | 175 | no | writes five fields of the tab directly and calls `setState` |
| busy line of Codex | 5 | 77 | yes | on the output path — measure after it |
| sleep | 6 | 88 | yes (what blocks the sleep) | kills the tree |
| wake | 5 | 73 | no | held input, three timers |
| warm | 7 | 125 | yes (the input field, the version) | writes to the pty |
| redraw, title, DA1 | 6 | 73 | yes (`altScrolled`) | DA1 is on the output path |
| input and resize | 4 | 46 | no | |
| output path | 7 | 93 | yes | **S6, not touched** |
| process and the end of a tab | 5 | 79 | — | goes to the tab runtime |

That is nine groups of rules, the Codex rollout adapter, and three structural slices (the `Tab` record with commands
and the interpreter; `life` instead of `ready / sleep / ptyExited / killed`; `onLine` into `update`): **12–13 slices**,
each with its own commit, mutations, scenarios and CI. At today's pace that is about as much work as S3–S5 together.

### 15.4 The form I propose for step 5, and two questions

**Form.** `Session` stays as a shell for now. Each group of rules gets a pure function in `core/`, like `nextState`
today: it takes the record of the group, the signal and `now`, and returns the new record and **one ordered list of
actions** (log line, broadcast, write to the pty, start or cancel a timer, kill the tree, persist). One list, not
separate `logs` and `event` fields: the order "log → broadcast → write" is then kept by the list itself, and the
trace snapshots check it. Where a rule reads the screen: cheap conditions first, then the rows are read in the same
turn, then a second pure function decides — no extra reads of the buffer on every look. `Session` runs the list.
Only when all nine groups are pure do the structural slices come: the fields of the class become the `Tab` record of
the design note, the list of actions becomes `Command`, `Session` disappears.

**Question 1.** Is this intermediate form acceptable — pure functions per group behind the `Session` shell first, the
`Model` / `Command` / interpreter structure as the last slices of S7? The alternative is to build `Model` and the
interpreter first and move the groups into them; it changes the order of effects in one large step, which the trace
snapshots would have to follow all at once.

**Question 2.** Does moving `onLine` (hello, shutdown, the 14 commands) into `update` belong to S7, or may it be its
own step after S6? It does not depend on `Session`, and the output path (S6) does not depend on it.

Until the answer I do only what is needed with either answer: the groups as pure functions (they are needed in both
forms), the two scenarios before S6. No structural slice.

### 15.5 For the owner

An intermediate soak build was made by the owner as the tag `next-v1.0.9-2.1` on `a58f0e7` (Electron 45.6.1, the
steps S3–S5). The name `next-v1.0.9-3` is left for the cutover soak of the plan (S10).

## 16. Plan 03, step S7 (5): the rules of a tab are pure functions (05.12, night)

Done while the two questions of 15.4 wait: only what is needed with either answer — the groups as pure functions
behind the `Session` shell. No structural slice.

### 16.1 What is done

| Slice | Commit | Group → file in `daemon/next/core/` | Mutations red |
|---|---|---|---|
| 5.1 | `f641bbc` | the tab as the windows see it → `tab-info.ts` | 10 of 10 |
| 5.2 | `a2ad2fb` | agent state; the one ordered list of actions → `agent-state.ts`, `actions.ts` | 15 of 15 |
| — | `9d9c06d` | 22 domain tests of hooks, written before the move (`test/domain/hooks.test.mts`) | 32 of 33 |
| 5.3 | `5c9e7d1` | hooks → `hook-step.ts` (`domain/hooks.ts` keeps only the choice of the tab) | 38 of 39 |
| 5.4 | `3e2290f` | busy line and menu of Codex → `codex-busy.ts` (`busyLook`) | 16 of 18 |
| 5.5 | `061c286` | sleep → `sleep.ts` | 41 of 42 |
| 5.6 | `42ccca8` | wake-up → `wake.ts` | 46 of 46 |
| 5.7 | `be5a62d` | cache warm → `warm.ts` | 55 of 56 |
| 5.8 | `c9414ca` | topic from the title, DA1 → `title.ts` | 24 of 25 |
| 5.9 | `a0ff506` | input → `input.ts` | 27 of 27 |
| 5.10 | `2c0e518` | the bookkeeping of the look at the turn line → `codex-busy.ts` (`lookBusyStep`, `busyResetStep`) | 16 of 17 |
| 5.11 | `6320af6` | the size of a tab, the redraw jolt → `redraw.ts` | 34 of 35 |
| 5.12 | `be4bf13` | OSC 9 of Codex, the conversation number from the rollout journals → `codex-rollout.ts` | 39 of 39 |

Kept in every slice: its own commit and CI run; **no trace snapshot changed** (only snapshots of new tests were
added); scenarios of the Effect daemon 78 of 78 on Node and on Electron locally before the push. Unit and domain
tests: 558 → 699. `Session.ts`: 1 444 → 1 191 lines; what left it is rules, what stays is mostly the shell.

Speed against `7920e31`, median of 5 runs, Electron-as-Node: after 5.4 — 20 MB of output 951 → 997 ms (spreads
overlap), echo 0.41 → 0.41 ms; after 5.8 (DA1 is on the output path) — 1 023 → 1 006 ms, echo 0.41 → 0.41 ms.

The mutations left green are places the code cannot reach (for example: the mark of a warm is taken off only when
there is one; a whole DA1 question is found one line before the check "is this the start of a question").

### 16.2 The form held

Every group has the same shape: a pure function takes a read-only view of the tab, the input and `now`, and returns
`{ patch, actions }` — the fields of the tab that change and **one ordered list** of `TabAction`. `Session` does
`Object.assign(this, patch)` and runs the list. The list today: `Log`, `Broadcast`, `Persist`, `LookBusy`,
`StartTimer` (may repeat), `DropTimer`, `KillTree`, `Output`, `Feed`, `WritePty`, `ResizePty`, `ResizeScreen`,
`WakeUp`, `SpawnWake`.

What turned out to matter:

- **The `updated` frame is built inside the rule**, at the point where the legacy code built it (`tabInfo` of the
  working copy of the tab at that moment). So a frame "new number, old state" stays exactly that, and the trace
  snapshots did not move.
- **Reads are lazy and ordered.** A rule that needs the screen or a file gets `look` — functions that are called
  only after every cheaper condition has passed, in the order the legacy code read (warm: the bottom of the screen,
  the rows, the version of Claude — the last one only on the third miss). Unit tests check what was read and when.
- **Hooks needed no stages.** The tail of the transcript is read by the shell before the rule and passed in; the
  rule has two inputs of time — `now` of the turn and the wall clock (for `claudeIdAt`, on purpose).
- **One place needs two stages: the start of a process on the wake-up.** `wakeStart` ends with the action
  `SpawnWake`; whoever runs it gives the outcome to `wakeSpawned` or `wakeFailed`. With `Model` / `Command` this is
  the one command whose result has to come back as a signal.
- `desc.meta` and the secrets of a command are replaced, never changed in place.

### 16.3 What the slices found

- **Sleep, wake-up and the menu of Codex were almost not pinned below the scenarios.** Before the unit tests, 28 of
  42 mutations of the sleep rules were green. Now every branch has a unit test, and the paths through the daemon have
  domain tests (a wake-up whose process does not start; input while the tab falls asleep; the menu of Codex before a
  conversation: Enter on it is not the start of a turn).
- **My mutation runner lied towards "green"**: it took the line "Failed Tests N" for the summary, and a long output
  was cut at 1 MB. Fixed on 05.12. Red verdicts were always true; a "green" could be false, and every green was
  either closed with a test or shown unreachable by reading — so no rule was left unpinned because of it.
- **The reading of the rollout journals was pinned by nothing in three places**: a journal that did not change
  during the turn (t1057), a file whose first line is not `session_meta`, the folder in another case of letters.
  One golden scenario now pins all three, and both daemons pass it.
- **Three places of CI are not stable** — each failed on a commit that does not touch the code it checks, and
  passed on a re-run of the same commit:
  the ported check `t1210-hooks` **on the legacy daemon** ("Stop with another conversation number during a turn",
  once, on `42ccca8`); a vitest worker that exited with code 1 during `channel-next.test.mts` on Electron-as-Node
  (once, on `a0ff506`, no test failed); the updater channel check of the app smoke test — the state is right, but
  Electron does not end with 0 (twice of three runs on `6320af6`; 7 of 7 locally). The last one now prints how
  Electron ended.
- **One domain test depended on how busy the machine is** ("nothing of the tab fires after it",
  `test/domain/tab.test.mts`): 1 of 51 runs alone, 1 of 10 with a second vitest beside it. The save of the list of
  tabs reads the test clock when its fiber runs; under load that was after a step of ten seconds, so the trace said
  `savedAt` 10.3 s instead of 1.0 s. The daemon was right both times. The test now lets the save happen at its own
  time before the large steps (0 of 14 under the same load, no snapshot changed). Any domain test where a save falls
  inside a large step of the clock can show the same; none other has so far.

### 16.4 What is left in step 5

No rule of a tab is left in `Session`. What stays there is the shell: the process and its generations, the copy of
the screen and what is read from it (`busyScreen`, `sleepBlock`, `altScrolled`, the rows for the input field), the
files (`readRollouts`, the tail of the transcript, the version of Claude), subscribers and snapshots, timers, and
the runner of the list of actions.

Not done on purpose: `codexRollout` as a file adapter whose result comes back as a signal (15.3). It changes the
order of effects — the number would be set one turn later than the state — so it belongs with the structural
slices. Today the journals are read in the same turn, through `look`.

Next are the structural slices of 15.4 — after the answer to the two questions.

## 17. After `answers-03-s7.md`: test stability, S7.6, and one question on S7.7 (05.12, day)

### 17.1 Test stability (§4 of the answers) — done

- **The clock of the domain tests** (`a62bdeb`). `tick` of the harness goes from one pending sleep to the next
  (`stateUnsafe().sleeps` + `setTime`); what woke runs before the clock moves on, and when a woken timer asked a
  screen, the answer of xterm is waited for too. A second test of the same kind failed on CI before this
  (`5134271`: the state by the turn line of Codex at 1.3 s instead of 1.5 s) and locally 2 of 12 under load; after it
  0 of 12. **One line of one snapshot changed, in the tests only** (`tab.test.mts.snap`, that state: 1.5 s → 1.3 s):
  1.3 s is the moment the look is due, 1.5 s was the end of the step and was right only on an idle machine. The
  daemon is not touched. A wider variant (the screens are waited for at every step) moved about ten snapshots and
  made the day-long tests take 90 s — not taken.
- **Quarantine** (`3f9e3ee`): `cross-version` removed; `t1210-hooks/probe.js` listed. I looked at it once: its
  events go strictly one after another (each waits for the hook wrapper to exit), so it is not an order race of the
  check; the output showed only the last state, so the cause is not known. The check now prints the whole history
  of states with that failure.
- **The vitest worker** (`3f9e3ee`): `test/worker-exit.ts` (a setup file) records who ended a worker with a code
  other than 0 — the code, the stack of `process.exit`, the last uncaught error — and CI prints it. Listed under
  `infrastructure` in the quarantine file.
- **The updater channel check — measured, not reproduced.** A temporary CI step (`5134271` … `83704e0`, removed
  after): on Electron 45.6.1 — 0 failures of 8 runs "app smoke test, then the check" and 0 of 36 runs of the check
  alone; on Electron 44.5.1 (installed into the runner's temp folder, `package.json` untouched) — 0 of 12. The
  failure of `6320af6` (2 of 3 runs) did not come back in about ten CI runs since. So: **a regression of the upgrade
  is neither shown nor excluded, and the exit code of the failed runs is still not known.** `run-update.cjs` prints
  the status, the signal and the tail of stderr of Electron when it fails again. I go on; if you want the soak tag
  held until the code is seen, say so.

### 17.2 S7.6 — done (`3ba733b`)

The fields of `Session` are one immutable record, `Tab` (`core/tab.ts`). A patch makes a new record; the
description (`desc`) is replaced too, its keys keep their order. `Session` holds the record and the handles (the
process, the copy of the screen, the subscribers, the wait for the number of the process) and runs the actions; the
daemon writes through methods. No trace snapshot changed. 53 mutations: 41 red (25 by unit and domain tests, 14 by
the golden scenarios on the built daemon, 2 by new tests). 12 green, left:

| Mutation | Why it is left |
|---|---|
| `setReady` always true; the failed wait for the pid does not clear `ready` | the tab leaves the list of the daemon in the same turn, the field is not read after |
| `setKilled` / kill of an asleep tab does not set `killed` | an asleep tab is closed with code 0, `killed` matters only for a code other than 0 |
| the time of the output is not written for a Codex tab | only the rules of waking a Claude tab read it |
| the tail of DA1 is not cleared at a new start | not pinned: a question cut in two by the end of one process and the start of the next |
| the end of the start window is not written at the spawn / when the pid comes | a pair, each covers the other |
| the pid of a replaced process moves the end of the window | not pinned |
| the end of a tab does not clear the planned look and the held input | no signal of a tab is applied after its end |
| the input time of a new tab is 0 | not pinned (other conditions stop a sleep right after the start) |
| `list` shows tabs that are not ready | not pinned: a `list` while the pid is waited for |

Speed against `3f9e3ee`, 5 runs each on Electron: 20 MB of output 1035 → 960 ms, echo median 0.39 → 0.42 ms (the
ranges overlap). Time: about one hour of work (the limit for S7.6–S7.9 is 7 h 40 min — twice the 3 h 50 min of
S7 (5) by the commit times).

### 17.3 A question before S7.7: two states do not fit the five values of `life`

I counted the reachable combinations of `ready` / `sleep` / `ptyExited` / `killed` (and the held input) over all
unit and domain tests and all scenarios — 711 transitions. Five of them are your five values. Two are not:

1. **Falling asleep** (`sleep: 'going'`): the tree of claude is being killed, the exit has not come. It differs
   from `running` (input is held, not written; the exit means "asleep", not "exited"; a timer cancels the sleep if
   the tree does not die) and from `asleep` (the process is alive; the wake rules do not apply yet). 25 times in the
   tests.
2. **Closing** (`killed`): the tab was closed by the command `kill`, the exit has not come. The exit then is not an
   error with any code, and a tab that was falling asleep exits instead of sleeping. 32 times in the tests. Today it
   is a flag that can be set in any state.

**What I propose:** `life: 'starting' | 'running' | 'falling' | 'asleep' | 'waking' | 'closing' | 'exited'` — seven
values, no boolean left. `closing` is entered from any live state and leads only to `exited`. One thing would then
need a decision: a tab killed while `starting` (its pid not known yet) would lose the fact that it was never in
`list`; I would keep it out of `list` by the rule "listed = it has been `running` once", kept as data of the
transition, not as a flag. **The other way** is five values plus `killed` kept as a field ("how it ends", not a
stage) and `falling` as a sub-state of `running` — but then a boolean stays and the done-when of S7.7 is not met.

Until the answer I do what does not depend on it: D-002, then the parts of S7.8 that do not read `life` (the files
into `TabFiles`, the reads of the screen into operations of `Screen`).

## 18. After `answers-03-s7-7.md`: D-002, the first part of S7.8, S7.7 (05.12, afternoon)

### 18.1 D-002 — done (`7d7e648`)

`ensureDaemon()` starts the daemon again while nobody listens on the pipe: 3 s and 6 s after the first start, inside
the same 10 s wait, three starts at most. Scenario `test/golden/scenarios/restart-race.test.mts`: red on the old
client on both daemons, green after (4 tests × 2 daemons); 4 mutations red.

Two things differ from what was asked, both are written in the D-002 line of the register:

- **The restart goes by a deadline, not "when the started process has exited".** Under `rundll32` the client has no
  handle of the process it started, so it cannot see the exit. A normal start takes 344–492 ms (8 measurements), so
  3 s is far outside it.
- **The moment of Windows is replaced in the scenario.** The scenario does not reproduce "the old daemon still holds
  the pipe": a launcher file exits with 0 on the first starts and the daemon comes up on a later one.

### 18.2 S7.8 (1) — the files of a tab are a service (`675986e`)

`TabFiles` (`infra/TabFiles.ts`): the version in the transcript, the rollout journals of Codex, the screen written
into the journal of a tab. The code is moved as it was; the tests use a fake, the domain tests no longer read
`~/.codex/sessions`. No existing snapshot changed (two new ones in `warm.test`). 19 mutations, all red.

### 18.3 S7.7 — done (`ec2ca5d`)

`life` is one value with seven stages (`core/life.ts`); `ready`, `sleep`, `killed` and the loose `wakeQ` are gone.
`next(life, event)` is the only table; an edge outside it keeps the stage and writes
`ДЕФЕКТ — перехода жизни вкладки нет в таблице: <stage> + <event>` into the journal. A defect line fails a test in
all three harnesses (checked by a mutation that marks `running + Fall` illegal without changing what it does: 29
tests red in the unit world and the domain harness, the scenario file `sleep.test.mts` red with exit code 1).

**No existing snapshot changed.** The rare paths had no trace before, so I checked them the other way round: the
eight new traces of `test/domain/life.test.mts` (and the assertions of its ninth test, PidFail) were run against `daemon/next` of `675986e` (before S7.7) with the
tests of this commit — 114 of 114 domain tests green, every new trace the same.

Tests 719 → 893. Mutations: 43, all red (one — "Session does not write the defect line" — was green and got a
test). Scenarios of the next daemon on Node and on Electron, the ported checks and the leftover guard on the clean
build: 85 passed and 2 skipped on each, 11 ported checks ok, no process left. Speed against `675986e`, 5 runs each on Electron: 20 MB of output 1040 → 1075 ms, echo median 0.41 → 0.43 ms (the ranges overlap).

**Where the stages differ from your table** (it was marked indicative):

| What | Why |
|---|---|
| `asleep` carries held input too | a tab with no recipe of waking holds it; and between the patch "input is held" and the action that starts claude the tab is still asleep |
| `falling` and `waking` carry no timer token / recipe step | the generations of sleep and waking (`sleepGen`, `wakeGen`, `wakeT0`, `wakeInputGen`) stay fields of the record: "do not redesign other fields". They are compared with the generation of the process, which lives outside `life` |
| `closing.from` is a live stage that goes on by the table, not a label of where the tab was closed | after the kill the tab still acts: input typed after it is held, a sleep that does not end is cancelled after 15 s and the held input goes to the process (test in `life.test.mts`). The four exceptions are as you wrote them; `closing + Fall` and `closing + PidKnown` are illegal |
| a kill of an asleep tab goes `asleep → exited`, not through `closing` | there is no process and no exit to wait for; the daemon ends the tab in the same turn, as before |
| `asleep + Wake` with nothing held → `running` | a wake-up not asked by input; before S7.7 it gave `sleep: ''`, `wakeQ: null` |
| a plain TypeScript union, not `Data.TaggedEnum` | `core/` imports nothing from Effect except `Schema` for the protocol; the tags and the exhaustive `switch` are the same |

**The tests you asked for** (`test/domain/life.test.mts`, through the whole daemon):

| Asked | Test |
|---|---|
| kill at `waking`, the start succeeded | the new tree is killed, `exit` with code 0, the held input is not given, nothing comes later |
| kill at `waking`, the start failed | the tab sleeps on and is closed as an asleep one |
| kill at `falling` | the exit with code 1 is the end, state `exited`, not `error`, not sleep; a control without the kill becomes asleep |
| kill at `starting` | by the stop of the daemon (see below) |
| kill at `asleep` | ends at once with code 0 |
| PidFail → exited | the request is refused, the tab is not in `list`, the tree is killed |
| `list` while the pid is awaited | the tab is not shown; `created` and the reply go out when the number comes |
| the pid of a replaced process does not move the start window | the unit test existed but read a property that is gone since S7.6 and could not fail; it reads the record now, the mutation is red |

**What cannot be tested, and why.**

- *A kill while the start is in flight.* The start is synchronous until S7.9: the daemon does not take another
  signal between "start" and "started". I did not imitate it.
- *A kill at `starting` by the command.* The daemon makes the number of a tab, and the client learns it from
  `created`, which goes out after the pid. So the command cannot name a tab that is starting. The stage
  `closing{from: starting}` is entered by the stop of the daemon and by PidFail only.

**Legal edges that no test passes through the real code** (the rules and `Session`; the table itself is covered edge
by edge in `test/unit/core/life.test.mts`). 70 legal edges, 33 passed, 37 not:

- with held input: `falling+held + Hold / Kill / End`, `asleep+held + Hold / Kill / End`;
- `Rest` with nothing left in `starting`, `falling`, `asleep` (a late piece timer of an earlier wake-up);
- `starting + End` (the process ends before its number is known), `asleep + Kill` (the stop of the daemon);
- almost everything of a closing tab other than `End`: `closing(waking) + Hold / WakeFailed / Rest`,
  `closing(asleep) + Hold / Wake / Rest / End`, `closing(falling+held) + Slept / Hold / End`, a second `Kill`
  of every closing stage but `running`.

The full list with the tests that pass each edge: I can put it into the repository if you want it there.

**Two things I found and did not change.**

1. **PidFail: the windows get `exit` for a tab they never got `created` for.** The wait for the number fails → the
   request is refused → the tree is killed → its exit is told to every client. The same on the code before S7.7.
   The test pins it by assertions and **takes no trace snapshot** — D-003 will change this end inside a commit that
   touches `daemon/next/`, and your rule on snapshots would forbid that.
2. **A closing tab can still become asleep, on one path.** Closed while falling asleep, the process is gone and its
   exit event never comes: 15 s later the rule "counted asleep" applies (t1751), the tab is asleep and closing at
   once, and input would wake it. Kept, pinned by a unit test, written into "Candidates" of the register. If the
   exit event comes, the tab ends as it should. Tell me if you want it to end at the 15 s instead — that is a
   visible change.

**Time.** S7.7 took about 1 h 10 min. S7.6–S7.9 so far: about 2 h 40 min of 7 h 40 min.

**Next:** the rest of S7.8 (the `TabRuntime` wrapper, the reads of the screen as operations of `Screen`, the limit
of PidFail — D-003), then S7.9, then the request for the tag `next-v1.0.9-2.2`. The line you asked for is in
`docs/soak-log.md` ("Checklist of a soak build").

## 19. The rest of S7.8, D-003 and S7.9 (05.12, evening)

Four commits after §18, each with its own mutations, scenarios and CI. **No existing trace snapshot changed in any
of them** (new traces only). Lines 1 and 2 of the definition of done (plan 03 §7) hold now; 19.5 says where I did
not do exactly what was written — please read that part.

| Commit | Slice | Unit + domain tests | Mutations | Scenarios `next` (Node / Electron), ported | 20 MB flood, echo median |
|---|---|---|---|---|---|
| `c6bed7e` | S7.8 (2) screen and files in `infra/` only | 893 → 915 | 32, all red (8 after new tests) | 85 / 85 (2 skipped), 11 ok | 1102 → 1040 ms, 0.44 → 0.41 ms |
| `5168b9f` | S7.8 (3) D-003, the limit of PidFail | 915 → 916 | 7: 6 red, 1 left | 85 / 85, 11 ok | 1013 → 934 ms, 0.40 → 0.41 ms |
| `5647f22` | S7.8 (4) the shell → `TabShell` | 916 → 930 | 34: 33 red (6 after new tests), 1 left | 85 / 85, 11 ok | 996 → 963 ms, 0.40 → 0.40 ms |
| `11d2d72` | S7.9 `update`, `Command`, `Session` deleted | 930 → 1002 | 84, all red (10 after new tests) | 85 / 85, 11 ok | 989 → 1070 ms (ranges overlap; 7 runs again: 1072 → 977 ms), 0.40 → 0.41 ms |

The speed columns are "the commit before → this commit", five runs each, medians; all inside the spread of the runs.

### 19.1 S7.8 (2) — the screen and the files are touched in `infra/` only (`c6bed7e`)

`infra/Screen.ts` gives operations instead of the terminal object: `write`, `after`, `resize` (with the cursor
kept), `lines`, `visible`, `altFull`, `snapshot`, `dispose` — synchronous, same turn. `keep-cursor.ts` moved to
`infra/` (it works on xterm objects). The tail of the transcript is read by `TabFiles.transcriptTail`; `lastReply`
in `core/hook-talk.ts` takes text and is pure. A test keeps the layer: `test/unit/layers.test.mts`.

One cost I did not measure: what stops a sleep (`sleepBlock`) now asks the screen for all its rows as text and takes
the 40 bottom ones; before it read the 40 rows only. It runs at the sleep look (every 5–30 s) for a Claude tab that
is "done" — not on the output path, so the flood and echo measures do not see it. An operation `lines(last)` would
remove it; say if you want it.

### 19.2 S7.8 (3) — D-003, the limit of PidFail (`5168b9f`)

As asked in `answers-03-s7.md` §3. A tab whose wait for the number failed gets a timer of its own, `no-exit`, for
`PID_WAIT_MS + QUERY_MS` = 9 s. When it is due: one line in `daemon.log`, the tab ends, its lifetime is closed
(the tree is killed once more, the console is given up) — outside the dispatcher, so a kill that hangs cannot stop
the daemon. No frame goes to the windows. What the process of such a tab sends after the limit is dropped; an exit
that comes before the limit is handled as before. Registered as **D-003**: the journal line is the only difference
(a tab with `meta.logPath` gets its screen file at the limit, as it would at the exit).

I did not change "the windows get `exit` for a tab they never got `created` for": you asked for the limit only. It
stays in "Candidates"; the wording there no longer promises a change.

### 19.3 S7.8 (4) — the shell of a tab (`5647f22`)

`domain/TabShell.ts`: the process and the signals of its generations, the wait for the number (`pidReady`), the
subscribers with held output and the two-pass snapshot, `read`, the kill of the tree, the copy of the screen. It
decides nothing. `core/tab-signal.ts` holds `TabSignal`.

### 19.4 S7.9 — `update`, `Command`, one interpreter; `Session` is deleted (`11d2d72`)

- `core/commands.ts` (was `actions.ts`): `TabAction` is `Command`. Five new ones for what `Session` did by hand:
  `Exit`, `WriteQuiet`, `PidApplied`, `AfterScreen`, `CloseScreen`.
- `core/update.ts`: `update(tab, msg, env) → { tab, commands }`. Every decision a tab makes is here: which rule a
  message goes to, the generations of the process, the DA1 window, the order of the commands. No clock, no process,
  no screen, no file: the time and the facts of the shell (pid, "the process has exited", the number of subscribers)
  come in `env`; the rows of the screen and the journals of Codex are asked through `env.look` in the same turn, as
  the rules of the groups already did (`codexRollout` stays in the same turn, as you ruled).
- `domain/Tab.ts`: `openTab()` holds the current record, gives each message to `update` and runs the commands —
  the one interpreter (`run`). The daemon and the hooks send messages (`s.send({ _tag: 'Input', … })`).
- `domain/Session.ts` is deleted. Its unit tests are `test/unit/domain/tab.test.mts` (61 now); **the bodies of the existing ones
  are untouched** — a helper gives a tab the old names of its operations, each one a message.
- `test/unit/core/update.test.mts` (63 tests): for every message, on four kinds of tab, a deep-frozen record is not
  changed and the same step comes out twice; the generations of the process; the order of the commands; `SpawnWake`
  is the last command of its list.

### 19.5 Where I did not do exactly what was written

1. **The outcome of `SpawnWake` comes back in the same dispatcher turn, not through the inbox.** The interpreter
   starts the process and gives `update` the messages `Spawning`, `Spawned`, then `WakeSpawned` or `WakeFailed` at
   once. Through the inbox, other signals of the tab (input, a kill) could be applied between "start" and "started"
   — an order the daemon never had, with traces that might move. The design note does the same for `ScreenLooked`
   (§3). So "a kill while the start is in flight" (§18.3) is still unreachable. If you want the outcome through the
   inbox, it is its own slice with new tests — tell me.
2. **`Feed`, `WakeUp` and `LookBusy` are commands that come back to `update` at once** (one message — one step).
   Flattening them inside `update` would apply the changes of later steps before the commands of earlier ones run;
   when a write to the process throws, more would stay in the record than today. A unit test pins what stays.
3. **The shell is `TabShell`, next to `TabRuntime`, not inside it.** `TabRuntime` is still the Scope with the timers;
   the process of the shell is registered in that Scope and ends with it. One name instead of two is a rename.
4. **Line 1 of the definition of done is met by a move, not by a removal.** The two `new Promise` (`pidReady`,
   `read`) and the two empty `catch` (the DA1 answer to a process that has exited, the refusal to a client that is
   gone) are now `gate` and `quiet` in `infra/safe.ts`. `pidReady` stays a promise because `create`, the shutdown
   and the wake-up wait on it; making it a signal changes the order of "the number is ready" and "the process
   exited" — I would do it with S6b, not here. A test counts line 1 from now on (`layers.test.mts`).
5. **One mutable cell is left**: the current record inside `openTab` (a `let` in a closure, no class). A model
   `tabs: Map<Sid, Tab>` owned by the daemon comes with S6b, when `onLine` moves into `update`.
6. **The output of the process goes through `update`, chunk by chunk.** The design note (§6) keeps it out and
   coalesces `OutputSeen`. The DA1 window, the time of the last output and the look at the turn line of Codex are
   decisions on the record, so they are in `update`; the speed did not move (table above). Coalescing is not done.
7. **Two small differences in failures**, journal only: a command of the look at the turn line that fails is logged
   by the dispatcher («сигнал busy-look упал»), not as «строка хода не разобрана» (that line now covers the look
   itself); the line of an illegal transition is written after the record changed, not before.

### 19.6 Definition of done, time, next

- Line 1 (no `setTimeout`/`setInterval`, no `new Promise`, no empty `catch` outside `infra/`): holds, checked by
  `test/unit/layers.test.mts` in CI.
- Line 2 (no mutable `Session` class; tab state is data; `update` is pure and unit-tested): holds, with the note
  of 19.5 (5).
- Time of S7.6–S7.9: about 5 h 30 min of 7 h 40 min.
- **Tag:** S7.9 and D-002 are in; the updater check of the app smoke test is as reported in §17.1 (not reproduced,
  the exit code still unknown) and you said not to hold the tag for it (`answers-03-s7-7.md` §2). I ask the owner of the repository to put
  `next-v1.0.9-2.2` on `11d2d72`.
- **Next:** S6, then S6b, S8. The two ordering scenarios of `answers-03-s2.md` §1 are in since `c289865`
  (`test/golden/scenarios/output-order.test.mts`, green on both daemons).

## 20. S6: what of the output path is already there, one slice, one question (05.12, evening)

I did not start S6 by building the pump of the design note (§6). Most of what S6 asks for is in the code in another
form since S7, and the pump is the one part where the note and the code disagree. So: a comparison, one slice that
does not depend on the answer, and a question.

### 20.1 §6 of the design note against the code

| What §6 and `answers-03-s2.md` §1 ask | In the code now | What holds it |
|---|---|---|
| Order per client: every `data` before `exit`; the chunk with a title before its `state` | `data` and the events of a tab go one way: the dispatcher applies the signal, the interpreter calls `peer.send`, which is `sock.write` (`infra/PipeServer.ts`). No queue and no fiber between them | `test/golden/scenarios/output-order.test.mts`, green on legacy and on next in CI |
| One outbound queue per client socket | The socket itself: every frame of a client is written by `sock.write` in the order it was produced. There is no second path | the same scenarios; the transcript test |
| No loss, no limit; a stalled client grows memory — "kept" | So it is: nothing is dropped, the buffer of the socket grows. **Was not in the register — added in this commit** | — |
| `Screen.subscribe` and `Screen.read`: atomic with respect to the write queue, the xterm callback hidden in the adapter | **Done in this slice** (20.2). Before it the two passes and the held output were in `domain/TabShell.ts` | `test/unit/domain/tab-shell.test.mts` |
| A subscription is removed by the Scope of the client | Removed by the signal `Close` of the client in the dispatcher (`detach` on every tab). Not a Scope; the behaviour is the same | scenario "a client that disconnects is no longer attached" (`attach.test.mts`), `test/domain/daemon.test.mts` |
| Held input on wake as a queue | The data of the stages `falling` and `waking` since S7.7 (`core/life.ts`) | `test/unit/core/wake.test.mts`, `test/domain/life.test.mts` |
| The DA1 question is cut before the screen and the clients | Cut in `update`, in the same step that shows the output (`core/update.ts`, `onData`) | `tab.test.mts`, `update.test.mts` |
| Hot path not through `update`; `OutputSeen` coalesced | **Not so:** every chunk is a signal of the inbox and a step of `update` (19.5 (6)) | — the question of 20.3 |

### 20.2 S6 (1) — the snapshot with what follows it, and the read, are operations of `Screen` (`157ea73`)

`infra/Screen.ts` gets `subscribe(key, follower)`, `unsubscribe`, `followers` and `read(format, done, failed)`. The
two passes of the write queue (t465), the output held while the snapshot is made and the one moment the snapshot is
taken are inside the adapter now; `write` gives the output to the followers. `TabShell` only says what the window is
told: the reply with the snapshot, the `data` events, the two refusals, the journal lines — the same words as before.

No snapshot changed. Tests 1002 → 1004; mutations 23, all red (2 after new tests: a client detached before its
snapshot is taken; held output that cannot be sent after the snapshot). Scenarios next 85 / 85 (2 skipped), ported
11 ok. Speed against `11d2d72`, builds in turn, 5 runs each: 20 MB 1009 → 1053 ms (ranges overlap), echo median
0.40 → 0.42 ms (0.40..0.44 both). The stand of `tab-shell.test.mts` builds the real adapter over a terminal that
can be made to fail; the bodies of its tests are untouched.

### 20.3 The question: does the output leave `update`?

The note (§6) wants `pty.onData → Screen.write → subscribers` outside the dispatcher, DA1 cut in the pump, and
`OutputSeen` as a coalesced signal. Two facts against doing it now:

1. **Order.** Today a chunk waits in the inbox behind the signals that came before it and is shown when its turn
   comes. A pump that writes at once shows the chunk *before* those signals are applied. For a client that means
   `data` earlier than an `updated`/`state` caused by an earlier signal — an order legacy has (its `onData` writes
   at once), but the traces of `next` were taken with the inbox order, so existing trace snapshots would probably
   move. By your rule that is a stop.
2. **Speed.** The pump was meant to save the cost of the inbox and of a step per chunk. I did not measure "inbox
   against a direct write": the output has gone through the inbox since plan 02, so no build of `next` has the
   direct path to compare with. What I can say: the budget of the note (§9) is +10 % against `next` as it was when
   the note was written (20 MB in 1 030 ms, echo median 0.41 ms), and today it is 1 009–1 053 ms and 0.40–0.42 ms
   (the two builds of 20.2, 5 runs each) — inside the budget without the pump.

So I propose: **the output stays in `update`**, §6 of the note is rewritten to say so, and S6 is closed by 20.1 and
20.2. If you want the pump, it is its own slice whose first commit changes the trace snapshots with a line-by-line
explanation (no `daemon/next/` in it), and I need your word on which order is the right one: legacy's ("data at
once") or the inbox order `next` has had since plan 02.

### 20.4 Meanwhile

You wrote that S6 and S6b do not depend on each other. While the question is open I go on with **S6b** (`onLine`
into `update`), then S8.

## 21. S6b — a line of a client, the map of the tabs, the rule of `core/` (05.12, evening)

After `docs/answers-03-s6.md`. Four slices are pushed, each with its own mutations, scenarios and CI. S6b is done as
§9 of the answers lists it; what is not as written is in 21.6.

### 21.1 S6b (1) — a line of a client is a pure function (`9f01077`)

- `core/line.ts`: `line(client, msg, facts) → { client, commands }`. Everything `onLine` decided: the `hello` gate
  (the three refusals with their journal lines), "the daemon is stopping", "no such terminal", and the 14 commands.
  No socket, no tab object, no clock: what the daemon knows at the turn comes in `facts`.
- `Daemon.ts`: `onLine` is the interpreter of the commands of a line — 19 commands, run in the order given; the one
  that throws ends the list and the client gets «ошибка демона», as before.
- Tests: `test/unit/core/line.test.mts` (33) — every branch with its exact list of commands; `test/domain/commands.test.mts`
  (6) — what the interpreter does on the paths no other domain test passed (a read that fails, the Codex hook check
  that fails, detach, a line that waits behind `shutdown`, the sleep threshold of the environment, the looks planned
  again). The harness got `breakScreens` and `codexHookFails`.
- 1004 → 1043 tests, no snapshot touched. Mutations 71: 64 red at once, 6 after the new domain tests, 1 was a doubled
  check in `line.ts` (removed; the mutation of the check that stays is red). Scenarios next 85 / 85 (2 skipped),
  ported 11.

### 21.2 S6b (2) — the records of the tabs live in the map of the daemon (`ed4cc10`)

- `Daemon.ts` owns `tabs: Map<Sid, Tab>`. A tab no longer holds its record in a `let`: `openTab` puts the first
  record into the map, every step reads the record there and puts the next one back, only on the turn of the
  dispatcher. A line of a client reads the record from the map too.
- The handle of a tab (shell, screen, lifetime) stays an object and `sessions` stays the list of handles: the daemon
  compares handles by identity (`sessions.get(sid) === s`), which a record that changes on every step cannot give.
- **A tab that is over leaves the map**, where its lifetime is closed. Two things still read the record after that:
  the journal line about a tab that ended before the answer to `create`, and a signal that was already in the inbox.
  So the handle keeps the record as it was left, and a late step goes there. One owner at a time: the map while the
  lifetime is open, the handle after it. This is not the plain `Map` of the note — tell me if a late signal for a tab
  that is over should be dropped instead; that would be a change of behaviour with its own tests.
- 1046 tests, no snapshot touched. Mutations 12: 10 red, **2 green and they stay green** — "the daemon does not take
  the record out of the map" for a tab that exited and for a tab whose exit never came. Nothing the daemon shows
  depends on it (memory only), and no test can see the map of the running daemon. I did not add a seam into the
  daemon only for a test.

### 21.3 S6b (3) — `core/` takes nothing from Effect but `Schema`; `gate` and `quiet` are counted (`733d709`)

- `core/hello.ts` used `Data.TaggedError` and `Effect`. The refusals of `hello` are plain records with `_tag` now;
  `checkHello` (used by nothing since 21.1) is removed.
- `test/unit/layers.test.mts`: `core/` imports from `effect` only `{ Schema }` in `core/protocol.ts`; every use of
  `gate` and `quiet` outside `infra/` is in a list with its reason (four uses, all in `domain/TabShell.ts`). A new use,
  or a new file that takes them, fails the test until the reason is written. Your condition 4 (a).
- 1049 tests. Mutations 9, all red.

### 21.4 S6b (4) — the number of a process is awaited on Effect (`d568c04`)

- `TabShell.pidKnown()` gives a `Deferred`: done when the signal `PtyPid` of the process is applied, failed when the
  wait for the number failed. The promise `pidReady` and its `gate` are gone (the list of 21.3 has three uses now).
- `create` waits in a child fiber and puts `PidReady` or `PidFail` into the inbox. The wake-up: the tab asks the
  daemon (`whenPid`), the daemon waits, then the tab posts `Woke`.
- The stop of the daemon: one fiber per tab, **started at once** (`startImmediately`). My first version (a `forEach`
  in an ordinary fork) moved one existing snapshot — «a description that waits in the save window…»: the trees were
  killed one turn of the scheduler later than the connections were ended. I did not touch the snapshot. With the
  fibers started at once every trace is as it was (the domain tests, four runs in a row).
- A wake-up whose wait for the number fails had no handler: the rejection reached the `uncaughtException` handler and
  the journal got «необработанная ошибка: …». It gets the same line now, written by the daemon. Pinned by a new
  domain test; no test passed there before, so "the same line" is read from the code of `main.ts`, not measured on
  the old build.
- **One line in the body of an existing test is changed** (`tab.test.mts`, «the number of a process that was replaced
  meanwhile»): `w.s.shell.pidReady()` → `Effect.runPromise(Deferred.await(w.s.shell.pidKnown()))`. The method is
  gone; what the test checks is the same.
- 1052 tests (3 new domain tests; the harness got `treeFails`), no snapshot touched. Mutations 29: 28 red, **1 green
  and it stays** — "the wait of a generation is not forgotten after it is applied" (one entry of a map per process
  start; memory only). Scenarios next 85 / 85 (2 skipped), ported 11.

### 21.5 Speed, and a mistake in how I measured it

`verify` ran the pairs in a fixed order, base first. On S6b (1) that gave +13.5 % and +12.8 % on the flood of 20 MB —
over the budget. The same two builds with the new one first: −4.6 %. A fixed order is not a measurement on this
machine. From now on the order inside a pair alternates (ABBA), and the same build is run against itself as a
control:

| | flood 20 MB, ms | echo median, ms |
|---|---|---|
| `157ea73` against itself, 6 pairs | 1016 → 1050 (+3.3 %) | 0.415 → 0.425 |
| `157ea73` → S6b (1), 8 pairs | 1007 → 1060 (+5.3 %) | 0.42 → 0.425 |
| S6b (1) → S6b (2), 8 pairs | 1175 → 1158 (−1.5 %) | 0.475 → 0.445 |
| S6b (3) → S6b (4), 8 pairs | 1139 → 1138 (0 %) | 0.45 → 0.44 |

The numbers of sections 19 and 20 were taken base first as well, and they were inside the budget. In the three
runs above the second build of a pair came out slower, so the error there was probably against the new build — three
runs are not a proof. S9 will measure everything again in ABBA.

### 21.6 Where it is not what you wrote, and one question

1. **`pidKnown` is a `Deferred`, not a signal, for all three who wait.** A continuation put into the inbox at once
   would stand before a signal that an earlier one of the same batch produces (an `Exited` after `PtyExited`); the
   promise ran after the whole batch, and so does a fiber. No test passes that interleaving, so this is reasoning,
   not a measurement.
2. **Commands with a continuation, as in 19.5 (2).** Where the answer needs the tab after its own steps, the list of
   a line ends with `Next`, given back to `line` in the same turn: `update` → `Described` → `Tell`; `runs` →
   `RunsSet`. The steps of the tab are not folded into one.
3. **Question. The answers of the long commands are written where they were, not through the inbox:** `read` and
   the snapshot of `attach` — in the callback of the screen; the check of the Codex hook — when its promise ends
   (`create` does come back as the signal `Dir`, as before). The note has `ReadDone` and `SnapshotTaken` as signals.
   Through the inbox the reply would move against the `data` frames around it — the same case as `SpawnWake` in 19.5
   (1). Keep them as they are, or make them signals in a slice with its own scenarios?
4. **A line that is not an object** (`null` after `hello`) makes `line` throw, as `onLine` did: the client gets
   «ошибка демона», the journal a line with the stack. `line` is pure but not total. Kept, pinned by a test.
5. The `Model` of the note with the map of clients is not there: `clients`, `sleepMin` and "stopping" are still cells
   of the daemon program. `line` takes one client and returns it.

### 21.7 Next

Rewrite §6 of `docs/daemon-core-design.md` → D-004 → the ratchet of the life edges → S8 → S9, as in §9 of your
answers. D-004 changes behaviour on purpose: if an existing snapshot pins "a closed
tab becomes asleep at the 15th second", that snapshot goes in a commit of its own, without `daemon/next/`, with every
changed line explained — before the commit of the fix.

## 22. D-004 and §6 of the design note (05.12, late evening)

### 22.1 §6 of `docs/daemon-core-design.md` is rewritten (`6f94006`)

Output goes through `update`, chunk by chunk; why (the arrival order is the order of the inbox; the speed is inside
the budget); the coalesced `OutputSeen` is not needed; the price and the measurement S9 gets for it (echo on one tab
while four flood). The operations of the screen are described as they are in `infra/Screen.ts`.

### 22.2 D-004 (`ecc90a2`)

A Claude tab that is closed while it falls asleep, whose process is gone and whose exit event does not come: at the
15 s it **ends** — one line in `daemon.log` («закрыта при усыплении, claude вышел, а события выхода нет 15000 мс —
вкладка закрыта»), `exit` (code 0, state `exited`) to the windows, out of `list` and `sessions.json`. As in D-003
the lifetime is closed outside the dispatcher and what the process reports later is dropped. A tab that is not
closed is counted asleep at the 15 s, as before.

- The rule is in `core/sleep.ts` (`sleepStuck`); it returns the command `Exit` with the mark `lost`, and the daemon
  ends the tab on the path of every exit.
- Tests: a domain test with a trace (`life.test.mts`, `divergence: D-004`): the end at the 15 s, an exit event that
  comes after, input into the closed tab. The other path ("the exit event comes earlier — the tab ends as now") had
  its domain test already: «the exit of the tree is the end of the tab, not sleep». The unit test that pinned
  "counted asleep" for a closed tab is replaced by one that pins the end.
- 1054 tests; one snapshot added, none changed. Mutations 13, all red. Scenarios next 85 / 85 (2 skipped), ported 11.
- The register: D-004 is in the table, the candidate entry is gone.
- **Not as you wrote: nothing is killed once more.** You wrote "the tree is killed once more, the console given
  up", as in D-003. On this path the process is gone already, so the release of the lifetime has nothing to kill
  (`TabShell.start`: it leaves when the process has exited). The console was closed by the two kills before — the one
  of the sleep and the one of the command: each ends with closing the console (`infra/ProcessTree.ts`). What node-pty
  frees on the exit event (t1752) is not freed, because the event never came — as it was on this path before.
- One more place where a record is written outside the turn of the dispatcher (to 21.2): at the stop of the daemon
  a tab whose number comes later is closed by its own fiber, which sends `Kill` to the tab. It was the same with the
  promise.

### 22.3 Question: the other half of `closing(from: falling)` at the 15 s

You wrote: "`closing(from: falling)` when the sleep-stuck time is due → the tab ends". There are two cases at that
moment, and I changed only the one your text describes:

| At the 15 s | Before | Now |
|---|---|---|
| the process is gone, no exit event | counted asleep | **the tab ends (D-004)** |
| the tree is still alive | the sleep is cancelled, what was typed after the kill goes to the process, the tab waits for its exit | the same |

The second case is pinned by an existing domain test with a trace snapshot («the tree does not exit in 15 s: the
sleep is cancelled as for a tab that is not closed…»). Ending the tab there too moves that snapshot, so I stopped
before it. It is also a wider change: the tab would end while its process may still run — the lifetime kills the tree
once more, but a tree that did not die twice may not die the third time either. Say which you want:

- **(a)** leave it: a closed tab whose tree does not die waits for its exit, like any closed tab (no limit today);
- **(b)** end it at the 15 s as well. Then the commit order is: first a commit without `daemon/next/` that removes
  the old test and its snapshot with the reason, then the fix with a new test and a new snapshot.

### 22.4 Next

The ratchet of the life edges (`test/unit/core/life-edges.allow.json`) → S8 → S9.

## 23. After `answers-03-s6b.md`: D-005, the single-writer guard, D-006, the probe, the ratchet (05.12, night)

In the order of your §9. Each item is its own commit, pushed after the CI of the one before was green.

| Commit | What | Tests | Mutations | Scenarios next |
|---|---|---|---|---|
| `ffdc1bc` | D-005 in the register | 1054 | — | — |
| `84a1b9f` | the guard, the shutdown `Kill` in a turn, long answers under a guard | 1057 | 5 by hand, red | 85 / 85, ported 11 |
| `aafd535` | the old test and its snapshot removed (no `daemon/next/`) | 1056 | — | — |
| `21019a0` | D-006 | 1061 | 13: 12 red, 1 green | 85 / 85, ported 11 |
| `1abbc84` | the probe reports sizes; leak tests; late signals | 1067 | the 3 old green ones red, 3 more red | 85 / 85, ported 11 |
| `8c2679b` | the ratchet of the life edges (no `daemon/next/`) | 1074 | 2 by hand, red | — |

No existing snapshot changed in any of them; one was removed, in `aafd535`, as you allowed.

### 23.1 The single-writer guard (§3) — no exception is left

- A service `DaemonProbe` (`infra/Probe.ts`): a no-op in `DaemonLive`. The daemon gives it its collections
  (`clients`, the handles, `tabs`, `runtimes`), marks the start and the end of a turn, and tells it before it writes
  `sleepMin`, "stopping" or the record of a tab that is over. In the harness a write outside a turn is the line
  «ДЕФЕКТ — запись вне хода диспетчера: …», and a test fails on it as on a defect of the life table.
- The shutdown `Kill`: the stop now sends `Kill` to every tab in its own turn; the fiber of a tab only waits for
  the number and kills the tree. The kill of the tree is where it was, so no trace moved.
- The late steps of §21.2 run in a turn (they come through the inbox), so the guard is silent on them.
- With the guard on, the whole suite found no other write outside a turn.

### 23.2 The answers of long commands (§2)

They stay in their callbacks. Your two conditions:

- *Under the defect guard.* `read` and the check of the Codex hook: a throw in the answer is the line «необработанная
  ошибка: …» and the daemon goes on (a small wrapper, `late`). **The snapshot of `attach` is different, and I left it:**
  it already had a guard ported from legacy (`infra/Screen.ts`, t633) with its own line, «снимок для подписки не
  отправлен», and it drops the subscription. Wrapping the write would have taken the throw away from that guard and
  kept a subscription whose snapshot never arrived. A mutation showed me this: I had wrapped all three first.
- *They write to sockets only.* That is what the guard of 23.1 checks in every domain test.

Tests: `test/domain/late-answers.test.mts`.

### 23.3 D-006 — as you wrote, with two things to know

- The timer `closed` is started by the command `kill` when the tab enters `closing`; a second kill does not move it.
  The limit is the constant the stop of the daemon uses (`CLOSED_MS`, 15 s). When it is due: one line with the pid,
  then the tab ends as in D-004 — `exit` 0 / `exited`, out of `list` and `sessions.json`, the lifetime closed outside
  the dispatcher (that is the "kill once more"), late signals dropped. At the stop of the daemon it does nothing.
- D-003 and D-004 keep their own timers; both are due earlier on their paths. I did not fold them.
- **Not covered by D-006:** a tab that never got a console (its number is 0). It was never told to a window, and
  ending it "as a closed tab" would send `exit` for a tab no window knows. It is closed as before, without a limit.
  Say if you want a limit there too (it would be the D-003 kind: nothing told to the windows).
- **One green mutation:** the check "the tab is over already" in the handler of the limit. The timers of a tab end
  with its lifetime, so the harness cannot bring a `closed` timer to a tab that is over. I kept the check for a timer
  signal that is already in the inbox when the exit is applied.

### 23.4 Late signals of a tab that is over (§4) — two things came out

`test/domain/late-signals.test.mts`. No state, no title, no `updated`, no answer to the terminal question, no save,
no journal line. But:

1. **A window that is still subscribed gets the late output as `data` frames.** Legacy does the same (the handler of
   data looks only at "is this still the process of the tab"). Pinned as it is, not changed.
2. **A second exit event of the same process would be told again**: a second `exit` to the windows (with state
   `error` for a code other than 0), a save, and the defect line `exited + End`. node-pty sends one exit per process,
   and legacy would tell it twice as well. I could not pin it — the harness fails on a defect line. Dropping the
   second one is easy (the handle is not in the map any more), but it is a change of behaviour: your decision.

A timer cannot reach a tab that is over (the lifetime ends them); that was pinned already.

### 23.5 The probe and the leaks (§5)

The probe reports seven sizes: clients, handles, tabs, runtimes, timers, pid waits, subscribers.
`test/domain/leaks.test.mts`: 100 tabs opened, subscribed to and closed; one Claude tab put to sleep and woken 100
times; tabs ended at the limits of D-003 and D-006 — every size is back. The three mutations that were green
("memory only") are red.

For that the shell got one read-only method, `waits()`, and the daemon three lines that sum sizes. Nothing else of
the shipped code knows about the probe.

### 23.6 The ratchet — not a unit test that runs the suite

I built it your way first: a test that starts the suite once more as a child and reads the edges. In the CI command
(all tests at once) the inner run lost three tests of the wake-up to the load, so the ratchet was red for a reason
that is not an edge. Now the run counts itself: a setup file of every worker writes down the edges a rule takes, and
the global setup compares when the run ends and fails it. A partial run is not checked. The list has 26 edges, each
marked "cannot be" or "not built in a test".

Of the edges you asked for: `asleep` with held input + `Hold` / `Kill` / `End` **cannot be** — the wake-up is a
continuation of the step that held the first piece. A new test shows what happens instead. The rest is covered.

### 23.7 Mistakes of mine in this stretch

- A mutation of D-006 was written with a syntax error; the runner showed it green with fewer tests. Fixed, red. The
  runner should compare the number of tests with the baseline — not done yet.
- One full run was started while the load flag of this machine was set (my check printed the flag and went on).
  Nothing broke; the check is a condition now.

### 23.8 Questions

1. The second exit event of 23.4 (2): drop it for a tab that is over, or leave it as legacy has it?
2. The tab without a console of 23.3: a limit of the D-003 kind, or leave it?

### 23.9 Next

S8 (Schema for the hook input and `sessions.json`, tagged errors, `Screen.lines(last)`), then S9.

## 24. After `answers-03-r23.md`: the mutation runner, D-007, the limit without a console, the ratchet split (06.12, night)

In the order of your §6. Pushed; CI green up to `9ef0de2`, `79f1666` was running when this was written.

| Commit | What | Tests | Mutations | Scenarios next |
|---|---|---|---|---|
| `b92ad9e` | the ratchet says in one line whether it checked (no `daemon/next/`) | 1074 | — | — |
| `4d7cf01` | S8 (1): the sleep look asks the screen for its 40 bottom rows | 1079 | 6 of 6 red | 85 / 85, ported 11 |
| `377d970` | the mutation runner in the repository (no `daemon/next/`) | 1079 | self-check | — |
| `ed7d9b8` | the pinned late output removed (no `daemon/next/`) | 1079 | — | — |
| `ccd923e` | D-007 | 1084 | 6 of 6 red | see 24.2 |
| `9ef0de2` | the limit of D-003 for a tab without a console; the rule of the probe | 1086 | 4 of 4 red | 85 / 85, ported 11 |
| `79f1666` | the edges that cannot be leave the table | 1091 | 13 of 13 red | 85 / 85, ported 11 |

No snapshot of a trace changed in any of them.

### 24.1 The mutation runner (§4)

It was a script outside the repository, so you could not read its rule. It is `scripts/mutate.cjs <list.cjs>` now.
It runs the tests without a mutation first and remembers how many ran; for a mutation the number is compared
before anything else: another number, or a test file that did not load, is **BROKEN**, never green.
`scripts/mutate.selftest.cjs` shows it: a real mutation — red; a comment — GREEN; two syntax errors — BROKEN (779 and
754 tests ran instead of 1079, all "passed"). The ratchet is off in its runs: a test must catch a mutation.

### 24.2 D-007 (§1)

As you wrote: the followers are taken off in the step that sends `exit`, on every path; an exit event of a tab that
is over is ignored; `exited + End` is a legal edge that changes nothing. Three things to know:

- **A request `attach` whose snapshot was not taken yet when the tab ends is answered «подписка отменена».** Before,
  it could get the snapshot and then the held output as `data` after `exit`. It follows from the rule; it is in the
  register entry.
- **A leak this closes.** When a client closed its connection, its subscription was taken off the live tabs only;
  a tab that was over kept the reference to the client.
- A second `End` gave the command `CloseScreen` again (the journal of a tab with `meta.logPath` would be written
  twice). `update` gives no command for it now.

The scenarios on the built daemon were not run for `ccd923e` itself (its message says so: the load flag of this
machine was set). They were run on `9ef0de2`, which contains it: 85 / 85 on Node and on Electron, ported 11.

Two mutations I did not run because nothing can see the difference: `detachAll` after the broadcast instead of
before (one step), and the daemon not sending the late `End` to the record.

### 24.3 The tab without a console, and the rule (§2)

- The limit: the timer of D-003 (`no-exit`, 9 s), its own journal line, nothing to the windows. Added to D-003's
  entry. That path had no test at all before; `test/domain/limits.test.mts` has two.
- The rule: the probe got `rule(name, broken)` — something that must hold after every turn. The daemon states one:
  a tab that still has its lifetime and is closed, or left the list because its start failed, has a `closed` or a
  `no-exit` timer (not at the stop of the daemon). In the harness a rule that does not hold is the line «ДЕФЕКТ —
  конец вкладки решён, а предела нет: терминал <sid>» after the turn.
- That the rule catches: without the limit of a closed tab, 17 domain tests fail in four files, 15 of them tests
  that are not about D-006. A mutation of the rule alone cannot be red, so there is none.
- **D-004 is not in the rule as its own timer**: a tab closed while it falls asleep gets `closed` from the kill, so
  it is covered by that.

### 24.4 The ratchet split (§3)

16 edges left the table, 10 stay in the list: «45 of 55 legal edges are passed by a test, 10 listed». For each of
the 16 the commit names the line of code that makes it impossible; I checked three of them by trying to build the
test (the stop of the daemon followed by input and a kill in the same batch; the command `kill` for an asleep tab;
input while the tab falls asleep).

**One edge is not like the others: `End`.** Refusing it would leave the record alive while the daemon has told
`exit` and closed the lifetime, and the guard of D-007 would let a second exit through. So an `End` from a stage
that cannot get one is a defect line *and* the tab is over. It is the only edge outside the table that moves the
stage. Say if you want it otherwise.

### 24.5 Mistakes of mine in this stretch

- `b92ad9e` was pushed while the CI of your `50ce247` (docs only) was running; that run was cancelled.
- The load flag was set four times this night. Twice it was my runs (16 workers each at 88–89 % committed); the
  runs use 6 workers now. Once it was another program (2.5 GB); while it ran I used one worker and did not build.

### 24.6 Question

`starting + Rest` (nothing left) is legal and is passed only by a unit test of `update`. By the reason of
`closing(starting) + Rest` it cannot be either. It was not in the list, so I did not touch it. Out of the table too?

### 24.7 Next

S8: the runtime `Schema` for the hook bodies and `sessions.json`, tagged errors. What I found before the code: the
daemon only **writes** `sessions.json` (the window reads it), so there the edge is the written document; and the
hook body is read in four fields (`hook_event_name`, `session_id`, `transcript_path`, `last_assistant_message`).
Then S9.

## 25. After `answers-03-r24.md`: `starting + Rest`, S8 (06.12, night)

In the order of your §6. Pushed up to `64170c8`; CI green up to `b7cc4ea`, `64170c8` was running when this was written.

| Commit | What | Tests | Mutations | Scenarios next |
|---|---|---|---|---|
| `66d11f2`, `014c5ed` | S8 (2): the `Schema` of a hook body, D-008 | 1147 | 16 of 16 red | 86 Node, 86 Electron, ported 11 |
| `a84caf9` | 73 crooked hook bodies recorded from the legacy daemon (no `daemon/next/`) | 1147 | — | the same |
| `02302e8` | `starting + Rest` out of the table; the principle in the design note §7a | 1147 | 3 of 3 red | with `8e961a3` |
| `8e961a3` | S8 (3): `sessions.json` is built through its `Schema` | 1195 | 16 of 16 red | 86, 86, ported: see 25.6 |
| `43d4e39` | the refusals of `create` pinned word for word (no `daemon/next/`) | 1199 | — | — |
| `e313f66` | S8 (4): the refusals of `create` are tagged records; the check of a network folder ported | 1223 | 25 of 25 red | see 25.6 |
| `4fc9292` | a folder check that breaks is logged as legacy logs it; the network way in a scenario | 1225 | 4 of 4 red | 86, 86, ported 11 |
| `8769ee5` | the paths where `infra/` drops a failure pinned (no `daemon/next/`) | 1244 | — | — |
| `b7cc4ea` | S8 (4): the empty catches of `infra/` are named helpers | 1251 | 19 of 19 red | 86, 86, ported 11 |
| `64170c8` | the Codex hook check on a fake app-server that answers; `crooked` waits longer (no `daemon/next/`) | 1253 | 9 of 9 red | `crooked`: legacy, Node, Electron |

No snapshot of a trace changed in any of them.

### 25.1 `starting + Rest` and the principle (§1, §2)

Out of the table: 44 of 54 legal edges are passed by a test, 10 listed. `End` from a stage where it cannot come
stays as it was made. The principle is in `docs/daemon-core-design.md` §7a: a fact from outside is not refused by the
table — it gets a defect line and is applied all the same.

### 25.2 Hook bodies (§3)

`core/hook-body.ts`: eleven fields, each `optionalKey(Unknown)`; the values stay `unknown` and the rules cast them as
before, so no frame moved. **The order was not yours.** Your answer came after `66d11f2`: the `Schema` was written
first and the record from the legacy daemon (`a84caf9`, 73 bodies) second. The record passed without a change to the
`Schema`. The legacy daemon was run twice and gave the same both times; the new one gives the same frames and states
everywhere.

One difference, D-008, in the journal only: a body that is the JSON value `null`. Legacy reads a field of it and
writes the line of an unhandled error with a stack; the new daemon writes «приёмник: <source> — тело хука не объект
(null), отброшено». The crash text of legacy cannot be kept: it is a stack.

### 25.3 `sessions.json` (§3)

`sessionsFile(savedAt, sessions) → { doc, defect }` in `core/protocol.ts` is the one place that builds the document
(`encode`, extra properties are an error). `SessionStore` writes `doc`. When the encoding fails: the line «ДЕФЕКТ —
sessions.json не по схеме, записан как есть: SchemaError(…)», once per reason, and the document is written in the
legacy form. The `Schema` is strict, the same twelve fields as `SessionInfo`, exported as `SessionsFile`.

My first version left `file` and the items of `args` open, "as legacy keeps what the client sent". That was shown only
on the test stand with a fake pty. The record from the real legacy daemon said otherwise (it refuses them), so the
`Schema` is strict, and the fake pty and the fake folder check of the stand now refuse what the real ones refuse.

### 25.4 Tagged errors (§3)

`core/create-refusal.ts`: `Stopping | DirSlow | NoDir | NoFile | SpawnFailed`, one function gives the text. Every text
is that of legacy; the test compares them with the source of `daemon.js` and with `transcripts/crooked.json`. Tags are
given only to the refusals of `create`: «нет терминала …» and «процесс не запущен» are broken invariants and stay
throws under the guard of an unhandled error. The eight `catch` blocks of `Daemon.ts` that build a journal line were
not restructured.

**A gap of the port, closed.** Legacy (`dirState`, t1301) looks at a network path in a child process and waits 3 s;
the new core had only `fs.promises.stat` since `6863c81`: no `slow`, no «папка X не отвечает 3 с — сетевой диск
недоступен?». Measured here on `\\192.0.2.1\kermach-test`: with the port — `slow` in 3028 ms; `stat` alone — rejected
in 18228 ms, holding a thread of the libuv pool.

**A mistake of mine inside that port, closed in `4fc9292`.** The ported check can reject (a path with a NUL: the
child cannot be started). Legacy logs «необработанная ошибка: TypeError …» and does not answer; after `e313f66` the
new daemon did not answer and logged nothing. It logs the same line now; both real daemons were run and compared.

The child-process way is in the scenario `crooked` with two cases that need no network (`\\?\C:\no-such-folder`,
`//x<NUL>`), so it runs under Electron too. A host that does not answer cannot be recorded: the answer and its time change from
try to try on the same machine (seen: «не отвечает 3 с» in 3025 ms, «нет папки» in 101 ms and in 2810 ms). Why — I
did not find out.

### 25.5 Empty catches

Empty means what the guard outside `infra/` means: nothing in the braces but a comment. There were eleven, all in
`infra/`. Eight are helpers of `infra/safe.ts` now: `quiet` (the other side is gone),
`attempt` (a step that may fail, the reason at the call), `orElse` (a value or a fallback). The body of each `try`
went into the helper whole; no journal line was added or lost. Before the change each path got a test on the old
code (`8769ee5`), among them the first unit tests of `Log.ts` and of `codexHookCheck`.

Three are left as they were and are named, each with its reason, in `test/unit/layers.test.mts`: `p.kill()` of the
Codex app-server (the branch does not run on Windows), `p.stdin.write` to it, `fs.closeSync` in a `finally`. No test
here can make them fail, and I did not rewrite what I cannot check. The guard: an empty catch in `infra/` only from
that list; the helpers outside `infra/` only from the list of uses.

Not touched, because they are not empty: the catches that give a fallback or go on — `TabFiles.ts` (the tail of a
journal: `return ''`; the folder of a day: `continue`), `ProcessTree.ts` (`return false`), `core/hook-talk.ts` (a row
that is not JSON: `continue`) — and `HookServer.ts`, which logs.

### 25.6 What is not clean

- `verify.sh` on `e313f66`: one scenario red under Node, `channel-next` (own data folder, idle exit). Alone 3 of 3
  green, the whole Node set twice more 86 of 86, on `4fc9292` and `b7cc4ea` green. The output of the red run was cut by my script,
  so **I do not know the reason**. The script keeps the whole output now.
- `ported` on `8e961a3`: 10 of 11 in the full run, `t1316-legacy` red (the start time: median 248 ms against 156 ms,
  limit 50 ms) while another program held 98 % of memory; alone 4 of 4 green; on `4fc9292` and `b7cc4ea` 11 of 11.
- The tests of `8769ee5` for `codexHookCheck` used a fake that ended at once. They covered the two moved bodies only
  where they fail: two mutations of `b7cc4ea` would have been green, and every check ran `taskkill` by the number of
  a process that had exited. `64170c8`: the fake answers and lives until it is stopped; 9 mutations, 9 red.
- Section 24.7 said "the window reads `sessions.json`". Wrong: nothing in the program reads it.
- `core/protocol.ts` is now loaded at the start of the daemon (`SessionStore` imports it). The start time is not
  measured yet — S9.

### 25.7 Questions

1. D-008 refuses the body `null`, and you wrote "a hook is never refused because of its shape". Frames and state are
   the same as legacy; only the journal line differs. Is that acceptable, or should `null` be read as an empty body?
2. The `Schema` has eleven fields, not the four I named in 24.7 — these are all the fields the rules read.
3. Three empty catches are left, and four catches with a fallback were not in scope (25.5). Leave the three, or
   rewrite them without a test? Should the four become `orElse` too?
4. `codexAsk` stops the app-server with `taskkill /T /F` by its number also when it has already exited by itself; the
   number may belong to another process by then. Legacy does the same, so it is not a divergence. `ProcessTree`
   has a guard for this, `codexAsk` has none. Fix it now, or after the cutover?
5. The network-folder gap was in no scenario and in no register. Do you want a pass over `daemon.js` for other
   branches that the port dropped? I can do it as a list before S9.

### 25.8 Next

S9: ABBA with a control, the echo with several tabs pouring, the long run (open/close, sleep/wake), the start time
and the bundle size on Effect 4.2 and Electron 45. Then I stop before S10 and ask for the tag `next-v1.0.9-3`.

## 26. S9: the measurements, and a defect they found (06.12, early morning)

Pushed up to `8a72429`; CI green on `ec9cf02`.

| Commit | What | Tests | Scenarios next |
|---|---|---|---|
| `1292bf3` | S9 (1): the code that measures (no `daemon/next/`) | 1253 | — |
| `ec9cf02` | S9 (2): **the dispatcher takes what is in the inbox in a row** — one option in `Daemon.ts`, and its test | 1255 | 86 Node, 86 Electron, ported 11 — twice |
| `c5ce1f6`, `8a72429` | S9 (3): the ABBA runner and the long run (no `daemon/next/`) | 1255 | — |

No snapshot of a trace changed.

### 26.1 The defect: one signal per turn of the event loop

Your §S9 asked for the echo while several tabs pour. That measurement did not exist; the first run of it was red.

Three tabs pour output without end, no window is attached to them; a fourth tab echoes a keystroke. Electron.

| | echo | answer to `write` | private bytes |
|---|---|---|---|
| legacy | 8–31 ms, flat for 35 s | — | about 250 MB, flat |
| next, `7d774ee` | 1.4 s at second 2 → 11.4 s at second 157 | 0.6 s → 5.6 s | 332 MB → 1354 MB, growing |

The cause, counted in a build with three counters (not in the repository): the dispatcher applied **exactly one
signal per turn of the event loop** — 3102 signals and 3102 turns in a second — while about 45 MB of output a second
came in. The inbox grew by 100–500 signals a second: 949 → 8609 in 37 s.

`Effect.forever` runs `yieldNow` after every step unless `disableYield` is given (effect 4.2,
`src/internal/effect.ts`), and `yieldNow` comes back through `setImmediate` (`Scheduler.ts`, `MixedScheduler`). The
loop `Effect.forever(Queue.take(inbox)…)` is there since `a8f7f3d` (migration-02 7.4), and the output of a pty went
through the inbox at S1 already (`this.signal('output', …)`). **The defect is as old as the next daemon.** Every
measurement so far had one tab.

The threshold on `7d774ee`: two pouring tabs — the daemon keeps up (inbox ≤ 3, median 4.9 ms); three — it does not.
The build of S1 on the same probe: 0.35–1.0 s for the first 12 s, then 19–39 ms — it fell behind and caught up.

The fix is one option, `{ disableYield: true }`. The scheduler of Effect still gives the loop back after its budget
of operations (`maxOpsBeforeYield`), and an empty inbox suspends the fiber. The order of the signals is the same.
With the counters in: the inbox stays at 0, 900–1500 signals a second are applied in 30–800 turns.

With eight pouring tabs and no window attached the one option is enough (legacy / fixed: median 52.2 / 42.0 ms,
max 70.4 / 60.1 ms, private 332→410 / 350→419 MB).

**With a window attached to the pouring tabs it is not the whole answer.** The client reads everything (about
1 GB in 30 s). The inbox stays at 0 and the memory is bounded, but the echo is slower than legacy:

| pouring tabs, a window attached to each | legacy | fixed |
|---|---|---|
| 3 | median 22.0 ms, max 33.9 ms, private up to 366 MB | 34.9 ms, 51.8 ms, up to 385 MB |
| 8 | median 49.3 ms, max 68.4 ms, private up to 623 MB | 84.6 ms, 129.9 ms, up to 592 MB |

Three runs a side with three tabs (legacy 22.0, 22.6, 23.9 ms; fixed 34.9, 35.5, 33.3 ms), one with eight. The fixed daemon delivered more to the client in the same time (1124 MB against 1028 MB, 1120
against 988), so it is the keystroke that waits, not the output. Two variants I tried, in builds that are not in the
repository: giving the loop back after every 8 signals — 40.6 ms with three tabs, no better; after every 2 — the
inbox grows again (49 388 signals, 2.4 GB). **I do not know why the keystroke waits longer than in legacy.** I did
not build a pause of the pty: legacy has none, and it is a new mechanism.

The test that is on by default, `test/domain/inbox-turns.test.mts`, has no time in it: 300 chunks of output that
came within one turn reach the window within 10 turns, in order; a command sent after them is answered within 10
turns. Before the fix: 300 and 301 turns; after it: 2 and 2.

What changes besides the speed: a fiber forked from a turn (the snapshot of `attach`, the check of a folder, the
stop of a tree) now gets its turn after the signals that were already in the inbox, not after one of them. The
pinned traces did not move, the scenarios are green twice in Node and in Electron.

### 26.2 ABBA with a control

`scripts/perf-abba.cjs`: A B B A, every run is `perf.test.mts` in its own process, three rounds (six runs a side).
Electron 45, Effect 4.2. The rule, written before the numbers: a difference smaller than the spread of the control
is no difference; the budget of +10 % is for S1 → now.

S1 here is `79a6bf9` built on today's dependencies (it was written on Effect 4.1.7 and Electron 44): a hybrid.

| | control (the fixed build twice) | S1 → fixed | legacy → fixed, run 1 | legacy → fixed, run 2 |
|---|---|---|---|---|
| private, no tabs, MB | 26.5 / 26.35 (−0.6 %) | 25.0 → 26.35 (+5.4 %) | 24.3 → 26.2 (+7.8 %) | 25.6 → 26.2 (+2.3 %) |
| private, 10 tabs, MB | 201.45 / 202.25 (+0.4 %) | 200.8 → 202.0 (+0.6 %) | 199.6 → 201.3 (+0.9 %) | — |
| handles, no tabs / 10 tabs | 241 / 446 | the same | the same | the same |
| flood of 20 MB, ms | 1004.5 / 1000.5 (−0.4 %) | 962 → 1025.5 (+6.6 %) | 1005.5 → 1148 (+14.2 %) | 1003 → 1014 (+1.1 %) |
| echo, median, ms | 0.39 / 0.40 (+2.6 %) | 0.38 → 0.395 (+3.9 %) | 0.33 → 0.435 (+31.8 %) | 0.32 → 0.40 (+25.0 %) |
| echo, p95, ms | 0.535 / 0.515 (−3.7 %) | 0.505 → 0.525 (+4.0 %) | 0.445 → 0.535 (+20.2 %) | 0.435 → 0.525 (+20.7 %) |
| echo with 3 tabs pouring, median, ms | 18.22 / 18.02 (−1.1 %) | 60.6 → 17.99 (−70.3 %) | 18.68 → 18.09 (−3.2 %) | 18.75 → 17.89 (−4.6 %) |
| the same, p95, ms | 32.48 / 31.83 (−2.0 %) | 267.97 → 31.85 (−88.1 %) | 31.95 → 30.14 (−5.7 %) | — |
| the same, max, ms | 39.48 / 40.55 (+2.7 %) | 493.1 → 37.4 (−92.4 %) | 39.4 → 40.1 (+1.6 %) | — |
| private with 3 tabs pouring, MB | 272.5 / 271.65 (−0.3 %) | 312.0 → 272.2 (−12.8 %) | 263.95 → 276.9 (+4.9 %) | — |

By the rule:

- **S1 → fixed, inside the budget of +10 %:** the flood +6.6 % and the quiet echo +3.9 % are above the spread of the
  control (0.4 % and 2.6 %), so they are differences, and both are under 10 %. The memory without tabs is +1.35 MB.
- **S1 → fixed, the echo while tabs pour: 3.4 times faster** in the median and 13 times in the maximum.
- **legacy → fixed:** the echo while tabs pour is the same or a little better. The flood: +14.2 % in the first run
  and +1.1 % in the second — the first was the machine, I repeated the pair because the fixed build gave 1000 and
  1025 ms in the other two pairs. **The quiet echo is slower in both runs: 0.32 → 0.40 ms.** That is 0.08 ms on a
  keystroke; it is a real difference, and it was there at S1 already (0.38 ms).

### 26.3 The start time and the size of the bundle

`scripts/perf-start.cjs`: from the start of the process to «слушаю …», 20 starts a side, the order reversed every
round.

| Build | Electron 45, median ms | against legacy | Node 24, median ms | against legacy |
|---|---|---|---|---|
| legacy `daemon.js` | 163.8 | — | 177.2 | — |
| S1 `79a6bf9` | 166.9 | +3.1 | 178.4 | +1.2 |
| `121922e`, before the `Schema` of a hook body | 174.6 | +10.0 | 188.0 | +10.2 |
| `02302e8`, with it | 182.4 | +17.8 | 195.4 | +17.6 |
| `8e961a3`, `sessions.json` through `Schema` | 183.6 | +19.0 | 199.3 | +21.4 |
| `7d774ee` | 183.4 | +19.5 | 196.1 | +18.9 |
| `ec9cf02` | 183.6 | +19.7 | 196.6 | +19.4 |
| `ec9cf02` again (the control) | 183.4 | +19.6 | 197.5 | +20.2 |

Two runs of the script: the rows of `121922e`, `02302e8` and `8e961a3` are from the first (legacy 164.6 and
177.8 ms there), the rest from the second. The control differs from itself by 0.2 ms in Electron and 0.9 ms in Node.

**The next daemon starts 20 ms later than legacy** (+12 %). Half of it came before S8 (Effect and the program over
services), about 8 ms is the `Schema` of a hook body, 1–2 ms is `sessions.json`.

**Against S1 the start is +10.0 % in Electron (166.9 → 183.6 ms) and +10.2 % in Node (178.4 → 196.6 ms)** — on the
line of the budget. The plan names the budget for "the `perf` scenarios" (plan 03, the step of the design note: "no worse than +10 % against today's
`next` on the `perf` scenarios"); the start time and the size of the bundle (+95 % against S1) are not among
them, so by the letter they are outside it. I do not decide that: question 2.

| Build | Bytes |
|---|---|
| legacy `daemon.js` (one file, not a bundle) | 188 541 |
| S1 `79a6bf9` | 337 405 |
| `121922e`, before the `Schema` of a hook body | 486 455 |
| `02302e8`, with it | 617 674 |
| `8e961a3`, `sessions.json` through `Schema` | 654 236 |
| `7d774ee` | 658 033 |
| `ec9cf02` | 658 057 |

`Schema` costs 131 KB of the bundle and about 8 ms of the start (25.6 asked for this number). The red `t1316-legacy`
of 25.6 was the memory of the machine, not the `Schema`.

### 26.4 The long run

`test/golden/scenarios/long.test.mts` (`GOLDEN_LONG=1`): 500 tabs opened and closed, ten at a time; then 200 sleeps
and wake-ups (10 tabs, 20 rounds, `KERMACH_SLEEP_MIN=0.05`). Electron. Private MB / handles of the daemon:

| | next `ec9cf02` | legacy |
|---|---|---|
| start | 26.2 / 245 | 24.3 / 245 |
| 100 open-close | 280.2 / 547 | 278.4 / 547 |
| 300 open-close | 270.5 / 947 | 274.6 / 947 |
| 500 open-close | 296.9 / 1347 | 288.1 / 1347 |
| 100 sleep-wake | 271.4 / 1657 | 270.1 / 1655 |
| 200 sleep-wake | 272.1 / 1857 | 274.4 / 1855 |
| all tabs closed | 187.5 / 1687 | 188.9 / 1685 |

Both runs green: the list is empty at the end, no process of the tabs is alive, no error in the journal. The memory
does not grow after the first hundred.

**The handles grow by two per closed terminal and by two per sleep and wake-up, in both daemons, to the same
number.** It comes with the terminal, not with the next daemon, and it is in the program people use today. I did
not look into it.

### 26.5 What is not clean

- One run a side for the probes of 26.1 with one, two and eight tabs, and for the long run.
- The 250 MB of private bytes after the first hundred of closed tabs stay until the end in both daemons (187 MB
  with no tab). I did not look where they are.
- The counters build is made by a script outside the repository (`dbg-inbox.cjs` patches `Daemon.ts`, builds, and
  takes the patch back). If you want the length of the inbox as a number the probe of the tests can read, say so.
- The sides of ABBA other than the current build are made by a script outside the repository: check out the
  commit into a temporary worktree, `vp pack` with today's `node_modules`, copy `dist/daemon-next.cjs` to
  `node_modules/.kermach-perf/<name>.cjs` (a build starts only from inside the repository; `vp pack` empties
  `dist/`). Then `node scripts/perf-abba.cjs a=next:node_modules/.kermach-perf/s1.cjs b=next:dist/daemon-next.cjs`.
- Why the handles grow (26.4) is not looked into; "it comes with the terminal" in the message of `c5ce1f6` is what
  the equal numbers of the two daemons say, not a cause I found.
- After the probes no process of the tests is alive (one query by the command line). The folders
  `kermach-golden-*` in TEMP are not always removed by the teardown: 212 of them since 02.12, 24 of this night.
- The red `channel-next` of 25.6 did not come back in four more full runs. Still no reason.

### 26.6 Questions

1. `disableYield` on the dispatcher: do you agree, or do you want the inbox drained in another way (`takeAll` and a
   loop over the batch)? I took the smallest change that the numbers accept.
2. The start time against S1 is +10.0 % and +10.2 %, the bundle +95 %. Does the budget of +10 % cover them? If it
   does, the `Schema` of a hook body (8 ms, 131 KB) is the first place to look.
3. The echo with a window attached to pouring tabs is 1.6–1.7 times slower than legacy (26.1). Is it a blocker for
   S10? Where would you look first — I have no cause.
4. The quiet echo is 0.40 ms against 0.32 ms of legacy. Is 0.08 ms worth looking for before the cutover?
5. The handles (26.4): a card for the legacy program now, or after the cutover?
6. Is the limit of the test — 10 turns for 300 signals, 2 today — the right way to pin this, or do you want the
   length of the inbox bounded by a number the daemon checks itself?

### 26.7 Next

I stop here, before S10, as the plan says. The tag `next-v1.0.9-3` is the owner's to set; I ask him.

## 27. The answers to §25–26 applied (06.12, midday)

`docs/answers-03-r26.md`, in the order of its §8. Pushed with this section; CI was green on `82e6f86`, the last
commit pushed before it.

| Commit | What | Tests | Scenarios next |
|---|---|---|---|
| `927fa5a` | `@effect/tsgo` installed (27.7) | 1255 | — |
| `0270319`, `96286a4` | §8.1: the guard of `codexAsk`, D-009 | 1257 | — |
| `1f9b1df` | §8.2: `docs/port-gaps.md`, and the two branches the port had dropped | 1263 | — |
| `4db5c13`, `82e6f86` | §8.3: the length of the inbox in the probe, its golden limit, D-010 | 1265 | 87 Node, 87 Electron, ported 11 |
| `b8ae11e` | §8.4: `echo-pouring-attached` in `perf.test.mts` | 1265 | — |
| `58f111a`, `9cb8c62`, `4fa4670` | §8.5: the folders of the scenarios, the guard, `scripts/perf-side.cjs` | 1266 | 87 Node, 87 Electron, ported 11; no folder left |
| `347a3aa` | the numbers of D-010 pinned by the test (a mutation was green) | 1266 | — |
| `848fa46` | §8.6: two lines of the soak checklist | 1266 | — |

No snapshot of a trace changed.

### 27.1 `codexAsk` (§5.4, D-009)

`infra/HookFiles.ts`: the tree of `codex app-server` is stopped only while the process has not exited
(`p.exitCode === null && p.signalCode === null`), as `infra/ProcessTree.ts` does for a tab (t98). Legacy calls
`taskkill /T /F` on the number of a process that may be gone. The kill is an option of `makeHookFiles` so that a test
can see it: two tests in `test/unit/infra/hook-files.test.mts`, the first was red before the change. D-009 is in
the register. A note for the maintainer of legacy is in `docs/port-gaps.md` (the row of `daemon.js` 2417–2430).

### 27.2 The pass over `daemon.js` (§5.5)

`docs/port-gaps.md`. I did not read 2561 lines against the port line by line. The pass is by seven indexes, each
made by a script from the two sources: the journal lines (89 templates), the kinds of frames, the commands, the
texts of refusals, the environment variables, the named constants with their values, the keys sent to a client, and
every call that writes a file, starts or stops a process or ends the daemon. Every entry without a pair was read by
hand. **What this cannot see** is a branch that differs only in its condition; the document says so.

Found — two, both in the forty lines that take the pipe, both fixed in `infra/PipeServer.ts`:

1. **The stale socket file** (`retryStaleSocket`, t222). Outside Windows the pipe is a socket file; after a crash
   it stays and `listen` answers EADDRINUSE. Legacy connects to it: an answer — a live daemon; a refusal — it
   removes the file and listens again, once. Next took every EADDRINUSE for a live daemon and left with code 0: on
   macOS and Linux no daemon would start after a crash until the file was removed by hand. A gap in **processes**.
2. **The exit code of a pipe error.** Legacy: «ошибка канала: …» and code 1. Next wrote the line and left with
   code 0. Nothing in the app reads the code today.

Both are covered by `test/unit/infra/pipe-server.test.mts` (6 tests on a fake `net`) and not by a scenario: a socket
file cannot be made on Windows, where the scenarios run. The platform, `net`, the removal of the file and the exit
are options of `livePipeServer` for that. Mutations of these two fixes and of D-009: 14 of 14 red.

Nothing else is missing by the indexes. 20 journal lines are in next and named by no test (the table of the
document marks them "—"); they were not named by a test in legacy either. I did not check each of the 20 for a
test that matches it by a pattern and not by its words — the number may be smaller.

### 27.3 The length of the inbox (§3)

- `DaemonProbe` has `inbox(waiting)`: the dispatcher tells it how many signals wait when it takes one. In the
  shipped daemon it is a no-op. `inboxPeakProbe(file)` writes the largest length to a file; `main.ts` gives it to
  the daemon only when `KERMACH_INBOX_PEAK_FILE` is set, and only the golden scenario sets it.
- `test/golden/scenarios/inbox.test.mts`, on in a usual run, next only: three tabs pour for 5 s with a window on
  each, a fourth echoes a keystroke every 250 ms. The peak must be above 0 and under **300**. Here it was 11–15 in
  ten runs (Node and Electron). With `disableYield: false` the scenario is red: after 64 s it ends with «канал к демону закрыт» — a request to the daemon got no answer.
- **D-010**: «очередь демона: <n> сигналов ждут разбора — демон не успевает» when more than 1000 wait, at most
  once a minute. Journal only. `test/domain/inbox-turns.test.mts`: not at 1000, at 1001, once within a minute, again
  after it; the scenario checks that the line is absent. Mutations of the probe call and of this line: 7 of 8 red
  at first — the limit changed to 500 was green, because the test read the constant it checked. The test now names
  the two numbers (1000, 60000); 8 of 8 red.
- The rule is in `docs/daemon-core-design.md` §7a, next to the single writer, with the numbers of 26.1 and the note
  about forked fibers.
- The bounded queue is not built.

### 27.4 The echo with windows: the split, the profiles, the cause (§2)

**The probe.** `echo-pouring-attached` in `perf.test.mts`, for both daemons. Electron, two runs a side, median of 200
keystrokes: legacy 23.1 and 22.9 ms, next 35.8 and 36.6 ms. Without windows in the same runs: 19.4 and 18.6 against
17.6 and 18.6.

**The split.** Marks of time inside the daemon and in the client, 40 keystrokes a run, three tabs pouring with a
window on each, Electron. The marks were patched in by a script outside the repository and are not committed.
Median, ms; three runs of legacy and of next, two of the experiment below:

| Hop | legacy | next | next, woken by a microtask |
|---|---|---|---|
| the client sends → the daemon reads the line from the socket | 9.3, 9.7 | 10.7, 8.7 | — |
| the line is read → `pty.write` | 0.03 | 0.35, 0.34, 0.33 | 0.09 |
| `pty.write` → `onData` with the echo | 10.5, 9.7 | 11.9, 11.4 | — |
| `onData` → `sock.write` of the frame | 0.00, 0.01 | 0.75, 0.85, 0.82 | 0.01, 0.02 |
| **`sock.write` → the client has read the frame** | **2.2, 1.5, 1.3** | **11.0, 11.8, 10.9** | **2.0, 1.7** |
| the whole echo | 21.3, 21.9, 22.9 | 32.4, 30.8, 32.0 | 21.0, 19.8 |

`writableLength` of the socket just before the echo is written is the same: 807–831 KB in legacy, 737–757 KB in next. Turns of the event loop: in legacy the keystroke goes from the socket to the pty in the same turn and the
echo from `onData` to the socket in the same turn; in next each of the two takes one more turn.

**The profiles.** `--cpu-prof` of both daemons under the same load, about 18 s each. `xterm` (the copy of the
screen) is 78.5 % of legacy and 75.2 % of next; idle 7.6 % and 7.8 %; everything of the daemon outside `xterm` and Node is 6.7 % of legacy and 9.3 % of next. Effect is bundled into `dist/daemon-next.cjs`, so the profile does not show it apart from the code of the daemon: it is inside those 9.3 %. The CPU is not where the difference is.

**What is measured:** the whole difference is in one hop — from `sock.write` of the frame to the client reading it —
about 9 ms; the dispatcher itself costs 0.3 + 0.8 ms.

**What I think the cause is** (not measured by a mark of its own): Effect's default scheduler wakes a fiber with
`setImmediate`, so the dispatcher writes to the socket after the I/O phase of a turn. The write waits behind the
one that is in flight, and Node sees that one finish only in the next I/O phase — a whole turn later, about 10 ms
under this load. Legacy writes inside the `onData` callback, in the I/O phase.

**The experiment that supports it:** one line in `main.ts`,
`Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler('sync'))` — fibers are woken by a
microtask. The hop goes to 2.0 and 1.7 ms and the whole echo to 21.0 and 19.8 ms, as legacy. Two runs.

**It is not committed.** It is small and uses a mechanism that exists, but:

- with it the inbox is always empty (the dispatcher runs after every callback), so the scenario of 27.3 is red at
  `peak > 0` — I do not bend a check to the code; if you take the fix, the lower bound has to go and the rule of
  §7a has to be written again (a yield at the budget of operations no longer gives the event loop back);
- it changes when every fiber of the daemon runs, not only the dispatcher; the domain tests do not see it (the
  harness builds its own runtime), so only the scenarios and the long run can say it is safe, and I ran neither on
  it;
- a task of the scheduler then runs inside `Promise.then`, and `main.ts` has no `unhandledRejection` handler;
- you wrote "no more variants with yield".

What I did check by reading: every loop in `daemon/next` waits (`Queue.take` or `Effect.sleep`) — `Daemon.ts` 235,
245, 724, `domain/TabRuntime.ts` 77 — so nothing would spin in that mode.

### 27.5 Hygiene (§6)

- `teardown` removes the folder of the file in a `finally`, trying again for two seconds.
- The guard: `before` remembers the `kermach-golden-*` folders too, `after` prints the count and exits 1 when a new
  one stayed. It found something at once: after a green full run four empty folders stayed — `perf` and `long`,
  whose tests are all skipped, made the folder at import and ran no hook (the runner ends the process without the
  `exit` event). The folder is now made in a `beforeAll` of the harness. One scenario file, `restart-race`, copies
  a file into the folder while it is imported and was red in the next full run; it makes the folder itself now.
  The last full run: 122 folders before, 122 after.
- `scripts/perf-side.cjs <commit> <name>` builds a side of ABBA in a worktree in the temp dir and puts it into
  `node_modules/.kermach-perf/`. The link to `node_modules` is removed before the worktree is; when it cannot be,
  the script stops and deletes nothing.

### 27.6 The soak line and the card (§2.1, §4)

`docs/soak-log.md` has the line: type in a tab while three agents work in visible tabs, next to stable — and one
more, that `daemon.log` has no line of D-010. The card
about the handles and the 250 MB is on the board of the maintainer (t2191), marked "after the cutover, in next".

### 27.7 `@effect/tsgo`

Asked for on 06.12. Version 0.74.2, a devDependency; the plugin and the `$schema` are in `daemon/next/tsconfig.json`
— the root `tsconfig.json` only has references, and the Effect code is there. `prepare` is
`effect-tsgo patch --typescript`, without `--oxlint --tsrs`: the patch refuses oxlint 1.96.0 of this project
(`UnsupportedTargetPackageVersionError`) and the install fails with it. pnpm added the package to
`minimumReleaseAgeExclude` by itself — it is younger than the limit of the workspace.

`effect-tsgo diagnostics --project daemon/next/tsconfig.json`: 0 errors, 15 hints — 10 `schemaNumber`, 3
`runEffectInsideEffect`, 2 `try`/`catch` inside a generator. I changed no code by them.

### 27.8 What is not clean

- The cause of 27.4 rests on a split of two or three runs a side and one experiment, not on a mark that shows the
  write waiting for the I/O phase.
- The golden limit of the inbox (300) is 20 times the peak seen here. I have no number from a slow runner; CI will
  give the first.
- The two fixes of 27.2 are tested on a fake `net` only. Nobody started the next daemon on macOS or Linux.
- The 20 journal lines without a test (27.2) are a list, not work done.
- The red `channel-next` of 25.6 did not come back in four more full runs today. Still no reason.
- The experiment build of 27.4 was run only in the split and in the inbox scenario — not in the full scenarios, not
  in the long run, not in the start-time measurement.

### 27.9 Questions

1. The scheduler (27.4): take the one line, with the lower bound of the inbox scenario removed and §7a rewritten —
   or leave the 1.6× to the soak, as §2 of your answers says?
2. If you take it: do you want `unhandledRejection` handled in `main.ts` the way `uncaughtException` is, first?
3. The 20 journal lines named by no test: a test for each before S10, or the register of what is not pinned?
4. The 15 hints of `tsgo`: which of the three kinds do you want fixed?

### 27.10 Next

I stop here, before S10. The tag `next-v1.0.9-3` is the owner's to set after green CI; I ask him.

## 28. The answers to §27 applied: the scheduler (06.12, afternoon)

`docs/answers-03-r27.md`, in the order of its §7. Commits `0191916`…`b0a2605`, and the commit of this section, on `kermach-next`.

| §7 | What | Commit | State |
|---|---|---|---|
| 1 | a rejected promise nobody handles: checked on the built daemon | `0191916` | holds in both daemons; no handler added |
| 2 | `runEffectInsideEffect` ×3 → `runForkWith` | `463aadc` | done |
| 3 | `tryCatchInEffectGen`, `schemaNumber`; the kinds are errors | `2b0231d` | done; CI enforces them through `pnpm typecheck` |
| 4 | the harness on the scheduler, then `main.ts`; §7a; ADR 0003; the loops; the drain limit; the inbox scenario | `1c4408b`, `8fa49da`, `2e8aa5b`, `309baba` | done |
| 5 | the gates, ABBA, the start time, the predictions, the split script | `b0a2605` | done: all green; two predictions hold, one in part, the drop the fourth allowed for did not come |
| 6 | the 20 journal lines | `9faa627` | 5 named after all, 9 got tests, 6 not pinned; one gap of the port fixed |

### 28.1 A rejected promise nobody handles (§2)

`test/golden/scenarios/rejection.test.mts`: the built daemon is started through an entry
(`test/golden/reject-once.cjs`) that rejects a promise once, when a file appears, and then loads the daemon into the
same process. In legacy and in next, in Node and in Electron-as-Node: the journal has «необработанная ошибка: Error:
GOLDEN-INJECTED-REJECTION» once, the daemon has not exited, its tab is still listed, `kill` and `list` are answered.
So it is as you read it, and no `unhandledRejection` handler is added.

The injector is an entry and not `NODE_OPTIONS=--require`: with that variable in the environment of the daemon a
`cmd.exe` tab ended 26 ms after it was opened, in both daemons. Seen once; I did not look into it (28.8).

### 28.2 `runEffectInsideEffect` (§1.1, §4)

The three `Effect.runFork` inside Effect code — the stop of a named loop and the wait for the number of a woken tab
(`Daemon.ts`), the cancel of a timer (`domain/TabRuntime.ts`) — take the context of the program once
(`Effect.context`) and fork with `Effect.runForkWith`. No trace moved on the default scheduler.

### 28.3 The other hints (§4)

- **`tryCatchInEffectGen` (2).** Both were around plain synchronous code — `close()` of the tabs at shutdown and
  `openTab` of `create` — none around a `yield*`, so there was no bug. Both are `Effect.try` now; what the code threw
  is kept under a name (`core/thrown.ts`), because a bare `unknown` in the failure is a hint of its own
  (`unknownInEffectCatch`).
- **`schemaNumber` (10).** `Schema.Finite`. No recorded document has `null` in a number field: the conversations and
  `crooked-create.json` fit as before, and a new test refuses NaN and Infinity in each of the ten places.
  One thing is not as the answer has it: **the description of a tab that goes to `sessions.json` has no number in
  it** (`descFields`: texts, a list of texts, a flag, and five `Unknown`). All ten numbers are in what is sent to a
  client (`SessionInfo`, the `exit` event, the replies). So `sessionsFile` cannot meet a NaN through the Schema, and
  there is nothing to check there; the defect branch of `sessionsFile` has its test since r24.
- **Enforced.** The four kinds are `error` in `diagnosticSeverity` of `daemon/next/tsconfig.json`. Planted once — a
  `runFork` inside a generator, a `try/catch`, a `Schema.Number`: `node scripts/typecheck.cjs` printed the three as
  `error TS3770xx` and left with code 1. CI patches the compiler in `prepare` at `pnpm install` (seen in the log of
  run 47649662055: «Patched typescript at …tsc.exe»), before `pnpm typecheck`. No extra step.
- **Mutations of §28.2–28.3** (8, `scripts/mutate.cjs`): the refusal of `create` — 3 red; the cancel of a timer —
  red; one did not compile. **Three stayed green, and were green before these changes too:** the two of the guard
  around `close()` at shutdown (the catch, its journal line), and `stop` of a named loop made a no-op. They are in
  `docs/port-gaps.md` as not pinned.
- `minimumReleaseAgeExclude`: I left it; `911b559` has since moved to 0.76.0 and dropped it.

### 28.4 The scheduler (§1)

**What I read first** (`node_modules/effect/src/Scheduler.ts`, `internal/effect.ts`, `testing/TestClock.ts`):

- `MixedScheduler('sync')` differs from the default in one thing: a scheduled task is run from `Promise.then`, not
  from `setImmediate`. So a woken fiber runs **after** the callback that woke it, in the same turn of the event loop
  — not inside `emit`. The rule of one writer is not touched: the code of a tab after an `emit` still runs before the
  dispatcher.
- A fiber takes the scheduler from its context, and re-reads it when the context changes. So one
  `Effect.provideService(Scheduler.Scheduler, daemonScheduler)` around the program puts every fiber the program forks
  on it: `forkChild`, the `FiberMap`s, and the three `runForkWith` of 28.2.
- `TestClock.layer()` wraps the scheduler it finds in the context, so in the harness the scheduler is given to that
  layer.

**The commits, in the order you asked:**

1. `1c4408b` — the harness only, no `daemon/next`. What moved, all from one cause — the signal «the number of the
   new process is known» of a waking tab is applied in the same turn as the start of the process, not a turn later:
   - `daemon.test` «input typed while the tab is falling asleep wakes it as soon as the tree is gone»: **two lines
     more at the end of the trace** — «claude поднялся, pid …» and its `updated`. The test stops as soon as the second
     process is started; the old trace was taken one turn before these two lines.
   - `life.test`, the two «closed while it wakes» tests: their kill used to reach the tab before that signal only
     because of the turn of lag. They hold the number themselves now (`holdNextPid`) and release it after the kill —
     the case they are about, said in the test. **Their traces did not move.**
   - the harness: a client the daemon has ended takes no more frames, as a socket after `end()`. The mock closed the
     client a turn later and recorded frames until then; «the daemon is stopped while the tab is starting» saw a
     refusal that a real client never gets. Its trace did not move.
   - No other trace moved.
2. `8fa49da` — `daemon/next/infra/Scheduler.ts` exports the one value; the harness takes it. No trace moved.
3. `2e8aa5b` — the list of loops and the drain limit.
4. `309baba` — the line in `main.ts`, §7a, ADR 0003, the bounds of the inbox scenario. **This commit is the whole
   change of behaviour: reverting it takes the daemon back.**

**The count of turns works on microtasks.** `inbox-turns.test.mts`: 300 signals posted in one turn are applied within
a few turns and the probe sees 299 waiting, as before — because the dispatcher runs after the callback.

**The loops.** `layers.test.mts` lists the four with what each waits on: the look for sleep and the look for warm
tabs (a sleep on the clock), the dispatcher (`Queue.take`), a repeating timer of a tab (a sleep on the clock). A new
`forever`, `repeat`, `whileLoop`, `loop`, `iterate` or `schedule` in `daemon/next` fails the test.

**The drain limit.** The harness counts the signals applied with no turn of the event loop between them (the count
is set back by a `setImmediate`, which cannot run while the dispatcher goes on in microtasks); above 10 000 it writes
a defect line, and a defect line fails the test. Pinned: 50 at a limit of 50 pass, 51 give the line.

**The inbox scenario.** The peak is 0 in Node and in Electron, as predicted. The lower bound is gone; the scenario
checks that the daemon wrote the peak file and that the window got megabytes from every pouring tab; the upper bound
of 300 stays. D-010 stays.

### 28.5 The gates and the predictions (§1)

At `b0a2605` as it was before the rebase (the code of the daemon is that of `9faa627`; the commit after it adds
the split script only). **Measured before `8d39245` came in:** while the gates ran, `@effect/tsgo` 0.76.0 was merged
into the branch (`911b559`); my three commits are rebased onto it. It touches no file of the daemon. After the
rebase: `pnpm install`, `typecheck` 0, `vp check` 0 errors, unit and domain green, the bundle is the same 664 492
bytes; the scenarios after the rebase are those of CI.

| Gate | Result |
|---|---|
| the scenarios, next, Node — twice | 90 passed, 8 skipped; 90 passed, 8 skipped |
| the scenarios, next, Electron — twice | 90 passed, 8 skipped; 90 passed, 8 skipped |
| the ported checks — twice | 11 of 11; 11 of 11 |
| the leftover guard | no process of the tests alive; `kermach-golden-*` folders 122 before, 122 after; exit code 0 |
| CI of `9faa627` | `ci` and `release-win` green |
| the long run (`GOLDEN_LONG=1`, Electron) | green; the table below |
| ABBA against `a83d0a6`, with a control | the table below |
| the start time | no change: Electron 190.4 ms before, 187.7 and 189.2 ms after; the table below |

**One red before these**, in the first try of the gates: `warm-hand.test.mts` line 121 in Node — the warm line was
written twice where the test waits for once. At that moment the machine was at 100 % CPU and the memory flag of the
machine went up (91 % committed); the run was stopped by the flag before Electron. The test alone: 4 of 4 green; then
the two full runs above; then the file twelve times in a row in Node at `b0a2605`: 12 of 12 green. So it does not
repeat on a machine that is not starved. Why the warm line came twice I did not find; one red is one red, so it is
said here.

**The long run**, private MB / handles of the daemon, against §26.4:

| | next `ec9cf02` (§26.4) | next `b0a2605` | legacy (§26.4) |
|---|---|---|---|
| start | 26.2 / 245 | 26.2 / 245 | 24.3 / 245 |
| 100 open-close | 280.2 / 547 | 280.4 / 547 | 278.4 / 547 |
| 300 open-close | 270.5 / 947 | 276.2 / 947 | 274.6 / 947 |
| 500 open-close | 296.9 / 1347 | 291.7 / 1347 | 288.1 / 1347 |
| 100 sleep-wake | 271.4 / 1657 | 272.7 / 1657 | 270.1 / 1655 |
| 200 sleep-wake | 272.1 / 1857 | 274.6 / 1857 | 274.4 / 1855 |
| all tabs closed | 187.5 / 1687 | 190.6 / 1687 | 188.9 / 1685 |

The handles are the same to the unit, the memory within a few MB. Legacy was not run again.

**ABBA** (`scripts/perf-abba.cjs`, Electron, three rounds, six runs a side; `a83d0a6` built with `perf-side.cjs`).
The rule as before: a difference smaller than the spread of the control is no difference.

| | control (`a83d0a6` twice) | `a83d0a6` → `b0a2605` |
|---|---|---|
| private, no tabs, MB | 26.5 / 26.2 (−1.1 %) | 26.2 → 26.25 (+0.2 %) |
| private, 10 tabs, MB | 201.75 / 201.55 (−0.1 %) | 201.65 → 203.15 (+0.7 %) |
| handles, no tabs / 10 tabs | 241 / 446 | the same |
| flood of 20 MB, ms | 1160 / 1086.5 (−6.3 %) | 1116.5 → 934.5 (−16.3 %) |
| echo, median, ms | 0.405 / 0.395 (−2.5 %) | 0.425 → 0.375 (−11.8 %) |
| echo, p95, ms | 0.55 / 0.545 (−0.9 %) | 0.545 → 0.51 (−6.4 %) |
| echo with 3 tabs pouring, no window, median, ms | 18.78 / 18.57 (−1.1 %) | 18.02 → 18.26 (+1.3 %) |
| the same, p95, ms | 33.89 / 32.02 (−5.5 %) | 32.46 → 30.69 (−5.4 %) |
| **echo with 3 tabs pouring into a window, median, ms** | 37.41 / 36.80 (−1.6 %) | **36.27 → 21.89 (−39.6 %)** |
| the same, p95, ms | 55.30 / 53.18 (−3.8 %) | 54.31 → 30.61 (−43.6 %) |
| the same, max, ms | 64.13 / 62.58 (−2.4 %) | 61.96 → 41.13 (−33.6 %) |
| the client read, with windows, MB/s | 35.2 / 35.8 (+1.7 %) | 36.2 → 36.4 (+0.6 %) |
| private with 3 tabs pouring into a window, MB | 295.6 / 303.55 (+2.7 %) | 313.9 → 315.75 (+0.6 %) |

The control was noisy in the flood (−6.3 % between two runs of the same build; the machine was short of memory by
then), so of the flood I only say: not slower.

**The predictions:**

| Prediction | What came |
|---|---|
| the echo with windows about as legacy, around 22 ms | **yes**: 21.89 ms in ABBA; in the split 21.07 ms against legacy's 22.76 ms in the same run |
| the inbox peak is 0 in the scenario | **yes**, in Node and in Electron |
| the quiet echo moves toward legacy's 0.32 ms | **it moved, not all the way**: 0.425 → 0.375 ms against `a83d0a6`, above the spread of the control (2.5 %); against legacy in its own pair 0.325 → 0.395 ms. Not chased |
| throughput with windows may drop toward legacy | **it did not drop**: the client read 36.2 → 36.4 MB/s; the flood is not slower |

So the numbers say the cause is the one the split named.

**Legacy → `b0a2605`**, the same script, two rounds (four runs a side), no control of its own:

| | legacy | `b0a2605` | |
|---|---|---|---|
| private, no tabs, MB | 24.3 | 26.95 | +10.9 % |
| private, 10 tabs, MB | 201.2 | 203.65 | +1.2 % |
| flood of 20 MB, ms | 954 | 1010 | +5.9 % |
| echo, median, ms | 0.325 | 0.395 | +21.5 % |
| echo, p95, ms | 0.44 | 0.505 | +14.8 % |
| echo with 3 tabs pouring, no window, median, ms | 19.18 | 18.17 | −5.3 % |
| echo with 3 tabs pouring into a window, median, ms | 23.75 | 22.19 | −6.5 % |
| the same, p95, ms | 33.75 | 30.94 | −8.3 % |
| the client read, with windows, MB/s | 33.3 | 36.1 | +8.4 % |

The echo with windows is now a little under legacy, where it was 1.6 times over it. **The quiet echo is still
slower than legacy: 0.325 → 0.395 ms here**, 0.07 ms on a keystroke. Against `a83d0a6` it got better (0.425 →
0.375 ms), so a part of the 0.08 ms of §26.2 was the turn of the event loop and a part has another cause. Reported,
not chased, as you said.

**The start time** (`scripts/perf-start.cjs`, 20 starts a side, the order reversed every round), median ms:

| Build | Electron | against legacy | Node | against legacy |
|---|---|---|---|---|
| legacy `daemon.js` | 168.9 | — | 198.9 | — |
| `a83d0a6` | 190.4 | +21.5 | 224.7 | +25.7 |
| `b0a2605` | 187.7 | +18.9 | 228.1 | +29.2 |
| `b0a2605` again (the control) | 189.2 | +20.4 | 215.5 | +16.5 |

In Electron the scheduler changes nothing I can measure: the two runs of the same build differ by 1.5 ms, and
`a83d0a6` is 1.2 ms from one of them and 2.7 ms from the other. In Node the control differs from itself by 12.6 ms — the machine was busy — so that column says
nothing either way. The absolute numbers are 4–32 ms above those of §26.3 for every build, legacy too: the same
machine, more loaded. The bundle is 664 492 bytes (662 004 at `a83d0a6`).

### 28.6 The split, as a script

`scripts/perf-hops.cjs [commit] [rounds]`: checks the commit out into a worktree in the temp dir (as `perf-side.cjs`
does), puts the timing marks into that copy, packs the next daemon there, runs legacy from there, runs
`test/golden/scenarios/hops.test.mts` (`GOLDEN_HOPS=1`) against each, prints the table and removes the worktree. The
working tree is not touched.

Run at `9faa627`, Electron, 40 keystrokes a side, medians in ms (§27.4 in brackets):

| Hop | legacy | next |
|---|---|---|
| the client → the socket of the daemon | 8.21 | 8.16 |
| the socket → `pty.write` | 0.03 | 0.10 (0.34–0.35) |
| `pty.write` → `onData` with the echo | 9.98 | 9.91 |
| `onData` → `sock.write` | 0.00 | 0.02 (0.75–0.85) |
| **`sock.write` → the client read it** | 2.04 (1.3–2.2) | **2.33 (10.9–11.8)** |
| the whole echo | 22.76 (21.3–22.9) | 21.07 (30.8–32.4) |
| turns of the event loop, socket → `pty.write` / `onData` → `sock.write` | 0 / 0 | 0 / 0 (1 / 1) |
| `writableLength` of the socket before the echo is written, KB | 810 | 812 |

The two turns of the event loop that next spent inside the daemon are gone, and with them the 9 ms of the last hop.

### 28.7 The 20 journal lines (§3)

`docs/port-gaps.md` has the list.

- **5 are named by a test after all** — through a part of the line; the index looked for all the words.
- **9 branches do more than write the line; each has a test now:**
  - `test/golden/scenarios/start-fail.test.mts`, both daemons, Node and Electron: an error nobody catches while the daemon starts, and
    a module that does not load — «упал: …» and exit code 1;
  - `test/unit/infra/hook-server-listen.test.mts`: the receiver of hooks gets no port — port 0 and the line;
  - `test/unit/infra/hook-files-branches.test.mts`: `crossSessionInbound` of the user (put; not put over the choice
    of the user; put when `settings.json` cannot be read), `hooks-settings.json` that cannot be written, no `node.exe`
    in PATH, `node.exe` in a folder with a space, and the check of the Codex hook answering `ok`, `fixed` and `off`
    with a Codex that lists our hooks. Until now only `off` with no hooks had a test.
- **6 only write the line:** listed as not pinned.

**A gap of the port, found by the first of these tests and fixed** (`9faa627`). For an error inside the program of
the daemon, next gave `startFail` a new error made of the printed cause. The journal said «необработанная ошибка:
Error: Error: …» and «упал: Error: …» — the second is the line the window shows to the user. It gives the error
itself now (`Cause.squash`); both lines are those of legacy. The scenario was red on next before the fix.

### 28.8 What is not clean

- **When the handler of the start is swapped differs** (question 1). Legacy swaps «упал, exit 1» for «a line, go on»
  at the end of its file, before it listens. Next swaps it when the pipe is taken. An error thrown from a callback
  between the two: legacy writes a line and goes on, next writes «упал» and leaves with code 1. Not in the
  divergence register; I changed nothing.
- The `cmd.exe` tab that ended 26 ms after it was opened when the daemon had `NODE_OPTIONS=--require=…` in its
  environment (28.1): both daemons, seen once, not looked into.
- The test of «no 8.3 name» pins that branch only on a volume without short names; elsewhere it pins the other
  branch. Which one ran on CI I do not know.
- The three mutations that stayed green (28.3): not pinned before, not pinned now.
- The "why" of the echo — that the write waited for the next phase of input and output — is still read off the
  split, not measured by a mark of its own. The fix removing the difference is the evidence.
- The one red `warm-hand` of the first try of the gates (28.5): green alone four times, in two full runs after it
  and twelve times in a row, but I did not find why the warm line came twice, only that the machine was at 100 % CPU.
- The measurements were made on a machine short of memory: the flag of the machine stopped the gates twice, and the
  control of ABBA is noisy in the flood (6.3 %). The pair with legacy has two rounds and no control of its own.
  The start time in Node is noise.
- The long run was made for next only; the legacy column of its table is that of §26.4.

### 28.9 Questions

1. The handler of the start (28.8, first item): keep next as it is and register the difference, or swap it where
   legacy does?
2. The quiet echo: 0.07 ms over legacy are left after the fix. Leave it for after the cutover, or look for it
   before S10?
3. The three branches that mutations showed as not pinned (28.3) and the six journal-only lines (28.7): is "listed
   in `port-gaps.md`" enough for S10, as §3 of the answer says for the journal-only ones?

### 28.10 Next

Stop. The tag `next-v1.0.9-3` **already stands on `a83d0a6`** — the owner of the machine pushed it at midday, the
release run is green and the prerelease is out. It cannot be moved without a force. Which name does this state get?

## 29. The answers to §28 applied: the tag, the warm-hand red, D-011, what was not pinned (06.12, evening)

`docs/answers-03-r28.md`, in the order of its §8. Commits `ae3c8ac`…`fb2be19`, and the commit of this section, on
`kermach-next`.

| §8 | What | Commit | State |
|---|---|---|---|
| 1 | the tag `next-v1.0.9-3.1` on `e27abd5`; the notes of `-3` | — | **not on yet** as this is written (29.1) |
| 2 | `soak-log.md`: `-3`, `-3.1`, the warm line | `ae3c8ac`, `a0a23cd` | done; `-4` is recorded too (29.1) |
| 3 | the one red `warm-hand` | `8f520f0`, `e418250`, `fb2be19` | **reading (a), a race of the test.** No change of the daemon, no `-3.2` |
| 4 | D-011 and its `start-fail` case | `ae10928`, `dbef5ce`, `246e9dc` | done; legacy is recorded in the same case |
| 5 | the guard around `close()`; `stop` | `524c7c5` | both pinned through tests; `stop` decides in two places, not one |
| 6 | the «no 8.3 name» branch printed; the known cost in §7a | `7c0b7cc`, `a0a23cd` | done; the branch ran on no machine, so a test reaches it now |

### 29.1 The tag (§1)

**There is a tag you did not ask for.** Report §28.10 asked which name the state gets. Before your answer was in,
I proposed `next-v1.0.9-4` to the owner of the machine, and he pushed it: `next-v1.0.9-4` stands on `e27abd5` since
06.12 19:07, its release run is green (two runs of the scenarios, the installer) and the prerelease is out since
19:12. It is the same commit and the same daemon that `-3.1` names. I should have waited for the name.

What I did about it: nothing is moved or deleted. `soak-log.md` records `-4` as "the same commit as `-3.1`, not a soak
build of its own". Whether you knew of `-4` when you wrote the answer I cannot tell from it, so it is question 1
below. It is the owner of the machine who removes a prerelease.

**`next-v1.0.9-3.1` is not on yet.** I do not push tags. The owner of the machine has the two commands — the tag on
`e27abd5`, and the notes of `-3` with "superseded by `-3.1`" put above the text they have now (the SmartScreen
warning stays) — and has not run them as this is written. `soak-log.md` says so in the line of `-3.1`; the day and
the hour go there when the tag is on, and the release run is checked then.

### 29.2 The soak log (§8.2)

- The builds: `-3` (14:13, `a83d0a6`, superseded the same day, does not count), `-4`, `-3.1` (the clock starts here).
  **For `-3` there is nothing but the dates:** nobody wrote down how many hours it ran or with what, and there is no
  memory line and no finding for it. I did not invent any.
- The checklist: no two lines «прогрев кеша, …» for the same tab closer together than the warm term.
- The line of r26 about typing while three agents work now says what to expect after the fix: next echoes as legacy
  there, so a tab that feels laggier than stable is a finding.

### 29.3 The one red `warm-hand` (§4): a race of the test

**The log of that run is gone.** The script of the gates kept only the summary lines, and the data folder of a
scenario is removed when it ends. So I reproduced it.

**The diagnosis** is in the repository: `scripts/warm-race.cjs` runs `test/golden/scenarios/warm-race.test.mts`
(skipped without `WARM_RACE_OUT`). It is the first case of `warm-hand.test.mts` with its old timing; in place of the
last assertion it writes down the time of every journal line «прогрев кеша, claude запущен руками» (the decision),
the time the daemon answered `runs ''`, and the count of warm lines Claude got, at the answer and 6 s later. A warm
decided after the answer is reading (b); an extra line whose decision is older than the answer is reading (a).
The rows of the runs below are not in the repository (they are on my machine).

"`b0a2605`" below is the code of the daemon of `b0a2605`; the runs made after `524c7c5` have its line for the
probe besides. The totals are counted by one script over all the files of rows.

| Run | Build | Runs | An extra warm line | A warm decided after the answer | One decision only |
|---|---|---|---|---|---|
| 16 busy cores, the timing of the test | `b0a2605` | 20 | 0 | 0 | 20 |
| the same | `a83d0a6` | 20 | 0 | 0 | 20 |
| the same | legacy | 20 | 0 | 0 | 20 |
| the mark cleared right after the second decision | `b0a2605` | 4 | 4 | 0 | 0 |
| the same | `a83d0a6` | 2 | 2 | 0 | 0 |
| the same | legacy | 2 | 2 | 0 | 0 |
| 8 busy cores, the mark cleared 1.7–2.15 s later than the test does | `b0a2605` | 10 | 3 | 0 | 7 |
| the same | `a83d0a6` | 10 | 3 | 0 | 6 |
| the same | legacy | 10 | 3 | 0 | 7 |
| | | **98** | **17** | **0** | **80** |

"One decision only": the mark was cleared before the second look, and no second warm was decided at all — in 80 of
the 98 runs. That is the daemon holding the rule: once `runs` is empty it decides no warm. In the 17 runs with an
extra line the mark was cleared 0–153 ms after the decision (one: 1 ms before it by the clock of the test, with the
answer after it) — inside the 300 ms between the text of a warm and its Enter. In the one run left the second warm
was decided and its line had landed before the count was read.

**A correction.** The message of `8f520f0` says "56 runs". They were 46 then, with an extra line in 15: I added the
rows wrong. The runs under 16 busy cores on `a83d0a6` and on legacy, the second ten on each build and two more race runs were
made after it.

**How it happens.** The warm is looked for every 2 s and its term in the test is 3 s, so the second warm is decided
4 s after the first. The test clears the mark about 2 s after the first decision (measured: 1.85–2.26 s) — after the
end of the warm turn and half a second more. A machine that stretches that by two seconds puts the clearing next to
the second decision. If the decision is first, its text is typed already; `warm-enter` sends the Enter 300 ms later
whatever `runs` says; the test has read its count by then, and 6 s later the count is one more. The same in the
three builds, legacy among them: it is not an effect of the scheduler.

**What differs from what you asked.** "20 times each under an induced CPU load" is done: 20 a build with 16 busy
cores, 60 runs. But busy cores alone do not reproduce it on this machine: 60 of 60 clean. They do not stretch the
test by seconds, and what stretched the original run I cannot tell. So the stretch is given to the test directly,
with 8 busy cores beside it. It is the mechanism reproduced, not the original run.

**The fix is in the test** (`8f520f0`): after the answer it counts the decisions, waits until the line of each has
reached Claude, reads the count, waits 6 s, and asserts both that no new decision came and that the count is the
same — "no warm is decided after the mark is gone", which is what the test meant. On the 98 recorded runs the old
assertion is red in 17 and the new one in none. **The second case of the file reads its count the same way** (as soon as the tab is «working») and got the same two
lines (`e418250`). It is not the same race, and the message of that commit says more than I know: at that moment no
warm is decided yet (0 decisions on next and on legacy, measured), so the wait is empty there and nothing was
reproduced. What the change adds is the assertion on the journal — no warm is decided while Claude answers or asks
— which also sees a warm whose line has not landed. Both cases are green on next and on legacy, in Node and in
Electron.

**One thing I leave to you.** A warm decided up to 300 ms before the user turns the mark off still gets its Enter:
the request goes to Claude. Both daemons do it. To drop the Enter when `runs` is no longer `claude` would be a change
of behaviour against legacy (a new D-entry); I did not make it.

### 29.4 D-011 (§2)

Registered. The case in `start-fail.test.mts`: the injector queues a tick before the real `listen` of the receiver
of hooks (the only server put on a number of a port), so an error is thrown from a callback while the daemon waits
for that port. The injector also remembers the server that is put on a name — the pipe — and the text of the error
says what it saw at that moment.

- **Next:** «необработанная ошибка: Error: … (the pipe is taken)» with a stack, «упал: …» once, no «слушаю», exit
  code 1, the pipe gone (`pipeGone`), and a daemon started next on the same pipe writes «слушаю» and answers `list`.
- **Legacy, in the same case:** the error line with «(the pipe is not asked for)» — legacy puts the receiver of
  hooks on its port before the pipe — no «упал», the daemon answers `list`.

Green on both daemons in Node and in Electron.

§7a said "before the pipe is taken a failure is `упал`"; it says "before the daemon serves" now.

### 29.5 What was not pinned (§5)

**The guard around `close()` at the stop.** My first test did not reach it: `kill()` of a pty that throws is caught
elsewhere (the kill of the tree), and both mutations of the guard stayed green. In next `close()` of a tab is the
step `Kill` of its record and touches no console, so nothing in the daemon makes it throw today. The test injects a
bug instead: the next write of the record of that tab throws (`w.breakTabRecord`, the watched map of the probe).
Then: the line «остановка дерева упала — Error: …» once, the other tab closed, both trees killed, `sessions.json`
has both tabs, the daemon ends. **Without the guard no tree is killed at all** — the stop dies in the loop over the
tabs. Both mutations are red now.

**`stop` of a named loop: the probe, and it decides in two places.**

- The probe gets the size `looks` — the named loops but the save, which comes and goes with every change and would
  make the leak tests depend on the moment. `leaks.test.mts`: a threshold of 0 leaves one look (the warm one); set
  again — two; set once more — two.
- **Listing why `stop` of the save does not matter, I found that it does.** The stop of the daemon writes
  `sessions.json` and cancels the save that waited for its term. In a stop that lasts longer than the window of a
  second — a tab whose number is not known yet, a tree that is slow to die — that save would come after the other
  tabs have left the list and write the file without them: the next daemon would not offer those tabs back.
  `daemon.test.mts` «a stop that lasts longer than the save window»: with `stop` made a no-op the file is left with
  one tab of three.
- With `stop` a no-op both tests are red. Legacy cancels the same timer (`daemon.js` 1577–1580, `flushSessions`:
  `clearTimeout`), so this is not a divergence, only a branch nothing held.

`daemon/next/Daemon.ts` changed by one statement: the line that tells the probe the size. The shipped probe does
nothing with it. The tag is not touched by it.

Of the six journal-only lines five stay listed, as you said; the sixth (2364) got a test on the way (29.6).

### 29.6 Small items (§3, §6)

- **«no 8.3 name»:** the test writes which branch ran straight to the stream (the run shows nothing a passing test
  writes through `console`). On my machine and on CI (run 47689505457, step "Unit tests") the line is the same:
  «this volume keeps 8.3 names — the short-name branch ran». **So the branch «& "path"» ran on no machine.** A
  second test reaches it on every one (`a0a23cd`): the shell that is asked for the short name is not there
  (`ComSpec` names a missing file). It asserts the line «короткое имя … не узнал» (2364), the line «нет короткого
  имени 8.3» (2366) and the command that starts with `& "path"`. With the line of 2364 removed the test is red.
  What it does not show: a volume that answers the question with a long name. `port-gaps.md` is updated.
- **§7a** has the known cost of the single writer with the numbers of the split (0.03 → 0.10 ms and 0.00 → 0.02 ms,
  0.07 ms on a quiet keystroke, about 1/240 of a frame), not chased, and where it goes if someone wants it back.
- The `cmd.exe` tab with `NODE_OPTIONS=--require`: left.

### 29.7 The gates

At `dbef5ce`: `typecheck` 0; `vp check` 0 errors; unit and domain 1284 (1281 before: the guard, the look, the save);
the scenarios of next 91 passed and 8 skipped in Node and in Electron (90 before: the case of D-011); the ported
checks 11 of 11; the leftover guard clean; CI green (`ci` 47689505457, `release-win` 47689505526).

At `a0a23cd` (tests and documents only since `dbef5ce`): `typecheck` 0; `vp check` 0 errors; unit and domain 1285;
the scenarios of next 91 passed and 9 skipped in Node and in Electron (the ninth is the diagnosis); the ported
checks 11 of 11; `start-fail` and `warm-hand` green on legacy too, in Node and in Electron.

**CI of `a0a23cd` was red** (`ci` 47691377307, the leftover guard): the diagnosis made its temp folder when the
file was loaded, so every run that skipped it left an empty `kermach-golden-warmrace-*` folder. My script of the
gates showed only the last line of the guard and not its code, so I did not see it locally; the script prints the
code now. Fixed in `fb2be19` (the folder is made when the case runs); `ci` of `fb2be19` is green (47693319965).
A push to the branch runs `ci` only: `release-win` (the scenarios twice, the installer) ran last on `dbef5ce`.

### 29.8 What is not clean

- The tag `-4` that nobody asked for, and `-3.1` that is not on yet (29.1).
- The original red run of `warm-hand` is not explained from its own log, which is gone; the mechanism is
  reproduced, and load alone does not reproduce it (29.3).
- The wrong count in the message of `8f520f0`, and "the same race" in the message of `e418250` (29.3).
- One red CI on the way, `a0a23cd` (29.7).
- The guard around `close()` is pinned with an injected bug, because nothing real throws there.
- For `-3` the soak log has dates only.
- The script of the gates keeps the full output of the scenarios now, but not the journal of a daemon of a scenario
  that failed. A red scenario still leaves no `daemon.log` behind.

### 29.9 Questions

1. The tag `-4` (29.1): leave it, or have its prerelease removed?
2. The Enter of a warm that was decided up to 300 ms before the mark was cleared (29.3): leave it as legacy has it,
   or drop the Enter (a D-entry)?
3. Should a scenario that fails keep its `daemon.log` (a copy into the output folder of the run)? It would have
   answered §4 in a minute.

### 29.10 Next

I wait for the verdict of the soak. The second half of S10 — the old daemon leaving the shipped app, the frozen copy,
the removal of `KERMACH_DAEMON_IMPL`, ADR 0005 — is not started.

---

## 30. The answers to the note of 07.12 applied (`docs/answers-03-channel.md`, `answers-03-r30.md`, `-r30-2.md`, `-r30-3.md`)

This section is written in the order of §3 of the answers. **30.1 and 30.2 were reported first, before anything else
was built** (§3 item 2). The rest (30.3 on) followed in later commits, and 30.1–30.12 stand as they were written at
the time: where one says "not done yet" or "to come", the later subsection named in 30.20 has it.

### 30.1 `@types/node` back to 24

`bab378d`: `@types/node` is `^24.19.4` again, a commit of its own; `daemon/claude-statusline.js` and
`daemon/codex-hook.js` are not touched. Typecheck: `daemon` 0, `daemon/next` 0, `test/domain` 0. The rule (the types
follow the Node major inside the pinned Electron) is in the new `CONTRIBUTING.md`, section Dependencies: `package.json`
has no comments. pnpm 12.26.0 and effect 4.2.1 stay.

### 30.2 What the bundled daemon did on the owner's machine, and which prereleases carry it

Read only. Nothing in the stable folder was changed. Sources: `logs/daemon.log`, `logs/main.log` and `main.old.log` of
the stable folder (`%APPDATA%/Kermach`), `logs/main.log` of `%APPDATA%/Kermach-Next`, file times. Local time (UTC+1).

**One thing the answers expected is not so:** the «слушаю …» line does not name the install folder. It reads
«режим node, папка <home>, родитель <pid>» for every daemon, stable or next: «папка» is the working folder. A next
daemon was told from a stable one by who was running: the stable `main.log` writes «запустил его сам» when the stable
window started the daemon, and the times of the Kermach-Next runs are in its own `main.log`.

**(a) Did a next daemon serve on the stable pipe? Yes.**

| When (06–07.12) | Daemons on `kermach-<user>` | Started by | What they did |
|---|---|---|---|
| 06.12 22:43:43 – 22:45:19 | four, 10 s each (pids 5436, 11780, 11432, 30156) | Kermach-Next window (pid 21068), stable app closed at 22:43:44 | no client; «нет ни терминалов, ни окон — выхожу». The Next window: «демон не ответил за 10 с» three times |
| **06.12 22:45:24 – 23:00:12** | **one, pid 47180** | the same Kermach-Next window, 4 s before it quit | **served the stable window** (below) |
| 07.12 00:35 – 00:39 | none listening; 90 exits «канал занят другим демоном» | Kermach-Next window (pid 24912, a local build of the working tree before the fix) | the stable daemon held the pipe, so each next daemon left at once |
| 07.12 00:41:14 – 00:48:51 | sixteen, 10 s each, every 30 s | not established: no stable and no next window has a line in those minutes (the owner was reinstalling Kermach-Next) | no client. The last one (pid 28988, 00:48:41) wrote `daemon.key` and `hooks-settings.json` |

Before 06.12 22:43 there is no such trace: the stable daemon held the pipe all the time the stable app was open.

**(b) Did a stable window ever work on it? Yes, for 15 minutes.** The stable app started at 22:45:32 and found a daemon
already listening (pid 47180, started at 22:45:24 by the Kermach-Next window): its `main.log` says «подключился к
демону, pid 47180» without «запустил его сам». On that daemon the stable window opened four Claude tabs in the owner's
project (22:45:46–47) and worked in one of them until 23:00. At 23:00:11 the daemon was stopped: that was the test run
of the executor on the stable pipe (the lost isolation lines of `harness.ts`, to be told in 30.x), not the daemon's own
doing. The four tabs died with it; their conversations are on the disk.

**(c) Did it rotate the stable `sessions.json`? Not provable either way; one file it did write is still there.**

| File in the stable folder | Now | Reading |
|---|---|---|
| `sessions.json` | absent | no tab is open in the stable app now |
| `sessions.previous.json` | 1836 bytes, 06.12 23:15:12 | written by a stable daemon (pid 27464, started by the stable window) |
| `daemon.key` | 07.12 00:48:41 | written by the last next daemon on the stable side (pid 28988) |
| `hooks-settings.json` | 07.12 00:48:41 | **points at `…/Programs/Kermach-Next/resources/app/daemon/claude-statusline.js`**: a next daemon wrote it. The next stable daemon rewrites both files at its start |

The next daemon of 22:45–23:00 had five terminals, so it wrote a `sessions.json` there; the file was rewritten since by
stable daemons, and no copy of that time is left. The stable `settings.json` was last changed at 21:26 on 06.12, before all of this; the daemon does not
write `projects.json` or `windows.json`.

**Which prereleases carry it.** The installer of every prerelease was downloaded and `dist/daemon-next.cjs` taken out
of it (7-Zip):

| Prerelease | Commit | `dist/daemon-next.cjs` | Inlined `package.json` | Daemon goes to the stable pipe |
|---|---|---|---|---|
| `next-v1.0.9-1` | `4642f5c` | not shipped (legacy daemon, reads the file from the disk) | no | no |
| `next-v1.0.9-2` | `5fff524` | 337,478 bytes | yes, `productName: Kermach`, no `channel` | **yes** |
| `next-v1.0.9-2.1` | `a58f0e7` | 437,392 bytes | yes | **yes** |
| `next-v1.0.9-3` | `a83d0a6` | 660,090 bytes | yes | **yes** |
| `next-v1.0.9-3.1` | `e27abd5` | 664,508 bytes | yes | **yes** |
| `next-v1.0.9-4` | `e27abd5` | 664,508 bytes | yes | **yes** |

In each of the five, `channelOf` reads `require_package()`, the inlined copy; the `package.json` of the installed app
does say `"channel": "next"`.

**The commit.** `e5fb422` (01.12, plan 02 §5.3) wrote `require('../package.json')` into `channelOf`: correct for the
legacy daemon, which is not bundled. It became a defect of a shipped app with `79a6bf9` (03.12, S1): the bundled
Effect daemon became the default in channel `next`. `-2` (04.12) is the first prerelease with both.

**What this means for the soak hours.** No installed prerelease ever ran the next daemon in its own channel. The hours
on the next daemon that exist are from the source tree with `KERMACH_CHANNEL=next` in the environment (03.12–04.12,
the memory line of 03.12 22:17), where the variable wins over the file. The Kermach-Next `daemon.log` has no line
between 04.12 15:09 and 07.12 00:51 (the first local build with `bf25228`). `soak-log.md` gets this in 30.x.

**For the owner of the machine to decide** (the advice of §2.2 of the answers): the notes of `-2`, `-2.1`, `-3`,
`-3.1`, `-4` say "broken: the daemon takes the stable app's pipe and data folder; do not install", and their
installers are removed. The executor has not touched the releases.

### 30.3 §2.1 (1) done; §2.1 (2) and (3) stopped for two decisions

**(1) No `package.json` inside a bundle — done.** `test/unit/bundle.test.mts` builds the bundle (`vp pack`: the unit
tests run before the build step of CI) and fails when any file of `dist/` other than a source map contains
`"packageManager"` or `"devDependencies"`. Proved red once: with `require('../package.json')` put back into
`channelOf` the test says `daemon-next.cjs: "packageManager"` and `daemon-next.cjs: "devDependencies"`; with the fix,
2 of 2. `dist/` has one bundle today, `daemon-next.cjs`.

**(2) and (3) are not started: each needs a decision first** (plan 03 §1 rule 4, "a soak finding needs a behaviour
decision").

**Question A — `KERMACH_CHANNEL` given to the daemon reaches every tab.** The daemon gives its own environment to the
terminals (`core/tab-env.ts`, `terminalEnv()` of `daemon/daemon.js`): only `CLAUDE*`, `ANTHROPIC_*`, `MCP_*`,
`ORCA_*`, `ELECTRON_*`, `CCD_*` are held back. If the window starts the daemon with `KERMACH_CHANNEL`, every tab has
it, and the variable wins over the file. Then:

- an installed Kermach-Next started from a tab of the stable app reads `KERMACH_CHANNEL=''` and runs as the stable
  channel: its window and its daemon go to the stable pipe and data folder. This is the same class of defect, from the
  other side;
- the stable app started from a tab of Kermach-Next becomes `next` the same way.

Today the variable is in no tab unless a developer set it. Three ways out, the executor's advice first:

1. **An installed app does not read `KERMACH_CHANNEL` from the environment for itself** (as it already ignores
   `KERMACH_DAEMON_ENTRY`: its code lies in `resources/app`): the window and the CLI of an installed app take the
   channel from their own `package.json` only, and pass it to the daemon they start. The daemon trusts the variable,
   because only its window sets it. The variable still reaches the tabs, but nothing installed listens to it there.
   The tab environment contract is not touched. A source tree keeps today's rule (the variable wins).
2. The daemon gets the channel as an argument of its command line, not in the environment: nothing reaches the tabs.
   `rundll32` passes one string of arguments; the legacy daemon file would have to read an argument, and it stays as
   it is (§3.3), so this works for the next daemon only.
3. The daemon removes `KERMACH_CHANNEL` from the tab environment. That changes the frozen contract "Tab environment"
   and cannot be done in the legacy daemon file.

**Question B — where «упал» goes when the channel cannot be read.** The answers ask: a failed read with no
`KERMACH_CHANNEL` means «упал» with the reason and exit code 1, before the daemon opens a pipe or writes a file. The
journal of the daemon is a file in the data folder, and the data folder follows from the channel: with the channel
unknown there is no folder that is known to be the daemon's own. The executor's reading, to be confirmed: the line
goes to stderr only (nobody reads it; the window sees "the daemon did not answer in 10 s"), no journal line, exit
code 1. With `KERMACH_DATA` given (tests) the line also goes to that journal.

And for "say where the `catch` stays": the executor finds no place where it is safe. A window that falls to stable
takes the stable data folder exactly as the daemon did. The proposal: `channelOf` throws on a failed read for every
caller; the window shows the error and quits; the unit case "is stable when package.json cannot be read" becomes
"throws".

§2.1 (4), the effect checks and the soak-log follow after these two answers, in the order of §3.

### 30.4 What does not wait for the two answers: effect 4.2.1 on paper, the notices, the soak-log

Done out of the order of §3 because none of it depends on questions A and B. The measurements of §1 are **not**
done; they are listed at the end.

**The diff 4.2.0 → 4.2.1** (the two npm tarballs, `src/`):

| File | Changed | What |
|---|---|---|
| `src/Queue.ts` | nothing | identical |
| `src/internal/effect.ts` | 3 lines | `monotonicNowNanos` is exported and marked `@internal`; no logic |
| `src/Scheduler.ts` | 32 lines | a `MessageChannel` task scheduler for hosts **without** `setImmediate` that have `onmessage` (pages, dedicated workers); the local `setImmediate` wrapper is exported with a doc comment |

In `Scheduler.ts` the first branch of `setTimer` — `typeof globalThis.setImmediate === "function"` — is untouched,
and that is the branch Node 24 and Electron-as-Node take. So nothing on the path of the daemon's scheduler changed
between the two versions. This is reading, not measuring.

**`THIRD-PARTY-NOTICES.txt`**, line 133: Effect 4.2.0 → 4.2.1. No other file names the version.

**`minimumReleaseAgeExclude: effect@4.2.1` is still there.** `pnpm-workspace.yaml` sets no `minimumReleaseAge`, so
the default of pnpm 12 applies; 4.2.1 was published on 06.12 at 19:50 UTC. The entry goes when an install without it
passes the supply-chain check, not before 07.12 19:50 UTC; `-5` is not asked for before that.

**`docs/soak-log.md`:** the three lines of §2.3 are in the checklist of a soak build; the finding is in the table;
`-2` to `-4` are written down as void, the clock of 06.12 19:07 as void, and the fact that no installed prerelease
ever ran the next daemon in its own channel.

**Not done yet, in the order of §3:**

- §2.1 (2) and (3) — after the answers to questions A and B of 30.3;
- §2.1 (4) — `smoke-install` on the real names, with and without the stable side;
- the scheduler-sensitive checks on 4.2.1: the inbox scenario, `perf-hops.cjs`, ABBA of `echo-pouring-attached`
  against a 4.2.0 build. These are long runs on the owner's machine and are started in the daytime;
- the exclude entry removed;
- what else belongs to §30: the test run of 06.12 23:00 that stopped the owner's daemon (the lost isolation lines of
  `harness.ts`, the guard `assertIsolated`, the scenario `isolation-guard`), `check:env`, the journals of a failed
  scenario (answer r29 §3), the question of the tag `-3.1`; the Ukrainian copy of §30, once, at the end.

### 30.5 The isolation of the tests: the account (answers r30 §2.1)

Read only: the stable `daemon.log` and `main.log`, the transcripts of the executor's sessions (every command with
`vp test`, `pnpm test`, `ported`, `smoke`, `perf-`, `warm-race`, `mutate` from 06.12 21:20 to 07.12 02:10 local),
`git log -S`. Times are local (UTC+1).

**No commit lost the isolation lines.** `git log -S"process.env.KERMACH_PIPE = PIPE" -- test/golden/harness.ts` names
one commit, `de7eaa9` (01.12, the one that wrote them). They were lost in the **working tree**: on 06.12 at 21:26:19
the executor ran a one-off script (`patch-harness-keep.cjs`, outside the repository) that replaced the text of
`harness.ts` between two marks to add the journals of a failed scenario (answer r29 §3). The two lines
`process.env.KERMACH_DATA = DATA` and `process.env.KERMACH_PIPE = PIPE` lay between the marks. A copy of the file
taken at 21:24 still has them. `7197695` (07.12) is the commit that brought the changed file in, with the lines back.

**Two runs reached a real pipe, four stops.** The comment of `assertIsolated` said three; the stop of 21:26 was not
counted. Each stop is a line «остановка по просьбе клиента client» in the stable `daemon.log`.

| Stop | Daemon on the stable pipe | What ran in it | The run |
|---|---|---|---|
| 21:26:28 | pid 5692, legacy, up since 27.11 | 11 Claude tabs in five projects of the owner | 21:26:19: the patch, then `vp test run zz-keep-b zz-keep-a`, in one command |
| 23:00:11 | pid 47180, **next** (the installed `-4`, §30.2) | 4 Claude tabs of one project; plus a `cmd.exe` tab in `Temp` opened at 23:00:10 — the scenario's own tab | 22:59:59: `vp test run zz-keep-b zz-keep-a basics` |
| 23:00:23 | pid 46096, started at 23:00:12 after the stop | no tabs | the same run, the next file |
| 23:00:25 | pid 50932, started at 23:00:24 | no tabs | the same run, the third file |

So 15 tabs with agents died of the tests, in two runs, both on 06.12, both from the same uncommitted file. Their
conversations are listed for the owner with the folders (`claude --resume`): 11 at 21:26, the same four of one
project again at 23:00.

**No other run reached a real pipe.** Between 21:26 and 22:59 no test was run. After 23:00 the next runs with a
daemon were at 01:46 and 02:07 on 07.12 (`isolation-guard`, `channel-next`), with the lines back and the guard in.

**Not established:**

- who ended daemon 27464 at 23:17:37 (one Claude tab; no stop line, so it was killed, not asked). No test ran then;
- the three daemons of 22:44:48–22:45:09 (pids 11780, 11432, 30156) before 47180. They fall into the minutes of
  §30.2, when the owner started the installed `-4`: the pattern is the one of 30.7 below, not shown for each pid.

### 30.6 One guard on every entry point; a test stops only what it started (answers r30 §2.2, §2.3)

**The module:** `test/guard.cjs`. The rule allows, it does not forbid:

- a pipe is a test pipe only by its name: `\\.\pipe\kermach-<kind>-…`, kind one of `golden`, `smoke`, `inst`, `upd`,
  `perf`, `ported`, `test`. An unset pipe, `kermach-<user>`, `kermach-next-<user>`, `terminalus-<user>` and any other
  name are refused;
- a data folder must lie in the temporary folder and not under the real `%APPDATA%`. Left to the daemon (the scenario
  `channel-next`), it needs an `APPDATA` of the test's own in the temporary folder;
- `mintPipe(kind)` makes the pipe names; `assertOwn(pipe)` and `guardClient(client, pipe)` let `shutdown` and `kill`
  through only on a pipe this process made, or was handed by the runner that made it (`adopt`, same rule);
- `installNetGuard()`: in the process, `net.connect`, `net.createConnection`, `socket.connect` and `server.listen`
  throw on the three real pipe names of this user before the pipe is touched. `childOptions(env)` puts the same into
  every Node process below a child (`NODE_OPTIONS --require`).

**Where it is:**

| Entry point | What it does there |
|---|---|
| `test/golden/harness.ts` | the pipe is minted; `assertIsolated` before every spawn and connect (the old checks stay: the environment of the process still names its folder and pipe; the daemon gets exactly that pipe); the pipe the client really took (`daemon/protocol.js`) is compared; the client is guarded; the net refusal is installed |
| `test/golden/ensure-daemon-child.cjs` | `assertIsolated` before `ensureDaemon` |
| `test/golden/ported.cjs` | the checks name their pipes themselves and read nothing from the runner, so each check runs with `childOptions`: the net refusal in every Node process of it |
| `test/smoke/run.cjs`, `app-smoke.cjs`, `stop-daemon.cjs`, `run-update.cjs` | minted pipe, `assertIsolated`; `app-smoke` and `stop-daemon` adopt the runner's pipe, guard the client and install the net refusal |
| `scripts/perf-start.cjs` | minted pipe, `assertIsolated` before each daemon; it stops by the pid it spawned, as before |
| `scripts/perf-abba.cjs`, `perf-hops.cjs`, `warm-race.cjs`, `mutate.cjs` | they start no daemon, they run the suites: the suites get an environment that aims at no daemon (`scrub`); the folder and the pipe are the harness's |
| `build/smoke-install.cjs` | minted pipe, `assertIsolated`. Its step on the real names (§5 of the answers) is not written yet |

`scripts/perf-side.cjs` only builds a tree: it starts nothing and connects to nothing. `perf-hops` and `perf-side`
run or build **another commit** in a worktree; an old commit has the old harness, with the isolation lines of
`de7eaa9` and without this guard. The environment it gets is scrubbed.

**How the processes to kill are found** (checked, not changed): the harness kills the pids it spawned, then what
carries its own data folder or pipe name on the command line; `ported.cjs` — its work folder or the `ported` folder
on the command line; `smoke-install` — an exe inside its install folder; `test/smoke/run.cjs` — its folder or its
pipe name. Always by pid, never by name.

**Proof.**

- `test/unit/guard.test.mts`, 14 cases, no daemon and no pipe: refuses an unset pipe, `kermach-<user>`,
  `kermach-next-<user>`, `terminalus-<user>`, the real `%APPDATA%` folders; a foreign pipe is not own; a guarded
  client refuses `shutdown` and `kill` there and sends `list`; `net.connect` and `server.listen` throw on the real
  names.
- A Node child and the Electron binary as Node, started with `childOptions`: `net.connect` to the real pipe throws
  «guard: a test may not connect to the real pipe» in both.
- With the guard in, on the owner's machine: `isolation-guard`, `channel-next`, `basics` — 13 of 13 on next and on
  legacy; ported `t85-daemon`, `t1316-legacy`, `t141-own` — 3 of 3. The stable `daemon.log` and the Kermach-Next
  `daemon.log` have the same number of lines before and after.
- **Not done:** the defect of 06.12 itself (the two lines deleted from `harness.ts`) was not put back to watch the
  guard catch it: that reproduces the dangerous state on the owner's machine. The scenario `isolation-guard` loses
  the pipe and the folder inside the process instead (6 cases).

A full run on the owner's machine was not made; the full suites run on CI.

### 30.7 What started a daemon every 30 s on the stable pipe, 07.12 00:41–00:48 (answers r30 §3)

**The window of the installed `-4`** (Kermach-Next, pid 24912, started 00:35:27), through the one starter
`ensureDaemon` of `daemon/client.js`.

- The pattern of each start in the stable `daemon.log`: «слушаю» at 0 s, «канал занят другим демоном, выхожу» at +3 s
  and +6 s, «нет ни терминалов, ни окон — выхожу» at +10 s. That is `RESTART_AT = [3000, 6000]` of `ensureDaemon`
  (D-002) and the 10 s of a daemon nobody connected to. The parent pid differs every time: `rundll32`.
- The window was aimed at `kermach-next-<user>`; its daemon, with the `package.json` of the repository inside, listened
  on `kermach-<user>`. Nobody ever connected, so the window asked again.
- From 00:35 to 00:41 the stable app was running: the same starts are there as 61 lines «канал занят» and no
  «слушаю». At 00:41:03 the stable app quit, the pipe was free, and from 00:41:14 each start listened for 10 s.
  The last one is 00:48:41; the window of the next build of the owner starts at 00:51:49.
- Its `main.log` shows two of the asks by a person (00:36:01 «не открыл claude», 00:39:03 «не открыл shell») and one
  by the roadmap plugin (00:39:14 «статусы по вкладкам: демон не дал список вкладок»). Which timer of the window asked
  every 30 s is **not pinned to a line**: the window logs such a failure once.

**Who can start a daemon.** `spawnDaemon` is called only from `ensureDaemon` (`daemon/client.js`), and `ensureDaemon`
only from `main/daemon-link.js` (the window) — and from `build/smoke-install.cjs`. `main/terminals.js` asks through
the same link. The CLI in `bin/` and `main/tray.js` only connect; `tray.js` starts the program or the holder, not a
daemon. So one starter passes the argument of §3.

### 30.8 Read only, for the owner of the machine (answers r30 §1)

- **`hooks-settings.json` of the stable app still points into `Programs/Kermach-Next`** (07.12 11:15: the file is of
  00:48, the stable `daemon.log` ends at 00:48:41). The stable app was not started since. To be read again after it is.
- **The conversations of the dead tabs** are listed for the owner, with the folders: 11 of 21:26, 4 of 23:00, 1 of
  23:17.
- **The five prereleases** each have one asset, `Kermach-Next-Setup.exe`. Marking them and removing the assets is the
  owner's command.

### 30.9 The channel on the command line, an installed app without the variable, no silent stable (answers r30 §3, §4)

One divergence, **D-012**, with tests.

**What was done.**

- `daemon/platform.js` `channelOf`. The order: (1) the command line of a daemon, when its entry took one; (2) in a
  source tree only, `KERMACH_CHANNEL`; (3) the own `package.json`, read from the disk. A file that cannot be read or
  parsed throws (code `channel`) for every caller; a file without the field is the stable app. "Installed" is told
  by the folder (`resources\app`), the same sign as for `KERMACH_DAEMON_ENTRY`.
- `daemon/channel-arg.js`: `--channel next|stable`. Another word is an error, not stable. Only the next daemon takes
  a command line: `daemon/next/infra/channel-first.ts` is the first import of `main.ts` and runs before
  `daemon/protocol.js` works out the pipe and the folder (checked in the bundle: line 281 against line 15629). On a
  failure it writes «упал: …» to stderr, and into the journal of `KERMACH_DATA` when that is given, and exits with 1.
- `daemon/client.js`: the starter passes `--channel next` or `--channel stable` after the daemon file, through
  `rundll32` too. Always a word: an empty string would be lost in the one string `rundll32` carries.
- `main/main.js`: a failed read is shown («Kermach cannot start: cannot read package.json: …. Reinstall the app.»)
  and the app quits.
- The legacy daemon file is not touched: it reads no command line.

**The agreement check, and how it was read.** In an installed app the argument and the file must agree, else «упал»
before the pipe. In a **source tree** the check is not made: there the variable may say `next` while the
`package.json` of the repository has no field, the window passes `--channel next`, and "must agree" would end every
dev run. So in a source tree the argument wins and the file is not read. If the check was meant for a source tree
too, the dev rule "the variable wins" has to go; that is a decision.

**Who else reads the channel.** The CLI in `bin/` does not: it talks to the app over the pipe named in the
environment of its tab. `main/tray.js` and `main/stop-all.js` load `daemon/protocol.js` and so get the new rule.

**Proof.**

- `test/unit/channel.test.mts`: 13 new cases (a failed read throws with the first line of the reason, never
  "stable"; an installed app ignores the variable both ways; the command line first; the agreement; the words of the
  starter; an unknown word).
- `test/golden/scenarios/channel-arg.test.mts`: the bundle copied into a folder laid out as an installed app, 6
  cases. The first is `-2`…`-4`: told `next`, a `package.json` without the field → exit code 1, «упал: the command
  line names the channel next, package.json names stable», only `logs` in the data folder, no «слушаю». With no data
  folder named nothing is written anywhere. An agreeing argument and file get past the channel.
- `restart-race` (the real `ensureDaemon` through `rundll32`, now with the argument), `channel-next`,
  `isolation-guard`, `basics`, `channel-arg`: 23 of 23 on next and on legacy. Unit: 1105 of 1105.
- **Not checked:** the window's error box (it needs a window on the screen; the branch is five lines); an installed
  app end to end — that is `smoke-install` on the real names, next.

### 30.10 `smoke-install` on the real names (answers channel §2.1 (4), answers r30 §5)

`build/smoke-install.cjs`, step 3d. The installed app is started with **no** `KERMACH_PIPE`, **no** `KERMACH_DATA`
and no `KERMACH_CHANNEL` in its environment (`guard.scrub`), so it has to find its own names. It runs only when
`GITHUB_ACTIONS` is `true` — the script as a whole needs `CI=true` already — and it is the one exception of the
shared guard. It starts only on a runner that has no `%APPDATA%\Kermach`, no `%APPDATA%\Kermach-Next` and no pipe
`kermach-<user>`; otherwise it fails one check and touches nothing.

Three runs, each: the installed client starts the daemon, opens a `cmd` tab, writes a line and reads it back, then a
second client finds the daemon and stops it.

| Run | The stable side | Checked besides the common part |
|---|---|---|
| (a) | none | no stable data folder was created; nothing listens on `kermach-<user>` |
| (b) | a stable data folder with five marker files (`daemon.key`, `hooks-settings.json`, `sessions.json`, `logs/daemon.log`, `logs/main.log`) | sha256 of every file and the list of files are the same after the run; nothing listens on `kermach-<user>` |
| (c) | the folder of (b) and a stand-in listener on `kermach-<user>` | the hashes again; the stand-in saw **no connection**; after it is stopped nothing listens on `kermach-<user>` |

The common part of each run: a terminal opens through the installed client; the installed code is in channel `next`;
the client is aimed at `kermach-next-<user>` and the data folder is `Kermach-Next`; exactly one process
`dist/daemon-next.cjs`, and its command line carries `--channel next`; the pipe `kermach-next-<user>` is in the list
of pipes; the journal in `Kermach-Next` has «слушаю \\.\pipe\kermach-next-<user>»; after the stop no process of the
install folder is left and the pipe is gone. At the end the two folders made here are removed.

On `-2`…`-4` run (a) would have failed at "the pipe kermach-next-<user> is there" and at the journal, and run (b) at
the hashes (`daemon.key` and `hooks-settings.json` rewritten).

**Not run on the owner's machine**, by design. The proof is the run of `release-win` on the runner; its result is in
30.12.

### 30.11 Effect 4.2.1: the full list, and why the long runs are not needed (answers r30 §5)

One command over the two npm tarballs (`effect/src`): **226 files changed, 13 added, 1 removed.** Crossed with the
sources named in `dist/daemon-next.cjs.map` (82 files of effect are in the bundle): none of the added files is in
the bundle; **13 changed files are.**

| File | Code lines −/+ | What changed | On the path of a keystroke or of output? |
|---|---|---|---|
| `Scheduler.ts` | −1 +16 | a `MessageChannel` scheduler for hosts without `setImmediate` | no: the branch Node takes is untouched (30.4) |
| `internal/effect.ts` | −1 +1 | an export | no |
| `Equal.ts`, `Hash.ts`, `internal/equal.ts` | −2 +14 | `isDomReference`: before two plain objects are compared by structure, and before a plain object is hashed by structure, their prototype chains are walked to tell a DOM node or range | **measured: no** (below) |
| `Array.ts` | −2 +1 | `sort`: an array that holds `undefined` goes through `sortWith` | no: `daemon/next` calls no `Array.sort` of effect |
| `Iterable.ts` | −0 +12 | an iterator gets `return()` and remembers it is done | no |
| `Record.ts` | −4 +6 | `filter`, `findFirst` read the value once | no |
| `Predicate.ts` | 0 | comments | no |
| `Schema.ts`, `SchemaAST.ts` | −57 +86 | `withDecodingDefaultKey`, type parameters, the AST of template literals | no: the daemon uses `Schema` for the sessions file and for the body of a hook (`core/protocol.ts`, `core/hook-body.ts`), not per keystroke; `hooks`, `persist` and `crooked-hooks` of the normal suite cover the decoding |
| `BigDecimal.ts`, `internal/dateTime.ts` | −42 +61 | `normalized` as a property; date parts | no: not used by `daemon/next` |

**The one change that could be on the path was measured, not argued.** `Equal` and `Hash` are used inside the
runtime of effect, so reading `daemon/next` does not settle it. A copy of the bundle with a counter in
`isDomReference` ran the scenarios `inbox` (keystrokes while tabs pour output) and `basics`: **0 calls** in each of
the three daemons, from the start to the end. The new code is in the bundle and the daemon never reaches it.

So nothing on the scheduler-sensitive path changed between 4.2.0 and 4.2.1, and by §5 of the answers the long runs
(`perf-hops`, ABBA of `echo-pouring-attached` against a 4.2.0 build) are **not made**. The normal suite on 4.2.1,
which includes `inbox`, is the check. This replaces the last list of 30.4, where the measurements stood as "not done".

**The exclude entry** `minimumReleaseAgeExclude: effect@4.2.1` is still in `pnpm-workspace.yaml`: it goes after
07.12 19:50 UTC, and `-5` is not asked for before that.

### 30.12 CI on `4735278`

- `ci` (run 47802857755): `checks` success, `golden` success. Both were red on `8c90847`, for two reasons, both fixed in
  `4735278`: the ported check `t1216-launch/pdaemon.js` copied `daemon/` without a `package.json`, and by D-012 such a
  daemon does not start (the copy now gets the file of the tree; nothing else of the check is changed); the scenario
  `channel-arg` made a folder on import and left it when its tests were skipped (its copies now lie inside the folder
  of the test file). The other 19 ported checks were green on `8c90847` already, also the ones under Electron, with
  the guard in every Node child.
- `release-win` (run 47802858244): `installer` success. Step 3d of `smoke-install` ran on the runner: 40 checks, all
  ok, in the three runs of 30.10. The client was aimed at `kermach-next-runneradmin`, the data folder was
  `…\Roaming\Kermach-Next`, the daemon was started with `--channel next`; with the stable folder the hashes did not
  change; the stand-in listener on `kermach-runneradmin` saw no connection.

**Still open before `next-v1.0.9-5` is asked for:** the exclude entry of effect (after 07.12 19:50 UTC); the owner's
part of answers r30 §1 (the five prereleases, one start of the stable app, then `hooks-settings.json` read again);
the Ukrainian copy of §30.

### 30.13 A working tree does not become the stable app by itself (answers r30-2 §2) — D-012, point (4)

`daemon/platform.js`: `unnamedStable(env, channel, o)` and `assertChannelNamed`, asked once in `daemon/protocol.js`
right after the channel is known, and in the first import of the next daemon (`channel-first.ts`).

**The rule as built.** A process of a working tree whose channel came out as stable, with no `--channel` on its
command line, refuses unless `KERMACH_CHANNEL` is `next` or `stable` — or unless it was given **both** `KERMACH_PIPE`
and `KERMACH_DATA`. The line is the one of the answers: «из рабочего дерева канал не задан: KERMACH_CHANNEL=next или
stable», exit code 1.

**One reading of mine, for your yes or no.** The answers say "neither `KERMACH_PIPE` nor `KERMACH_DATA` given". I
built the stricter half: **one of the two is not enough.** With only the pipe given, the data folder would still be
`%APPDATA%\Kermach`; with only the folder, the pipe would still be `kermach-<user>`. The cost of the strict reading
is one ported check (below). If you meant the literal one, it is one line of `unnamedStable`.

An empty `KERMACH_CHANNEL` and an unknown word name nothing: the rule refuses there too.

**What each kind of process does** (run by hand with `guard.unnamedChild`: nothing aimed, an APPDATA in the
temporary folder; in every case nothing was made in that APPDATA):

| Process | Output | Exit |
|---|---|---|
| the next daemon (`dist/daemon-next.cjs`) | «упал: из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable», one line, before any pipe and any file | 1 |
| the legacy daemon (`daemon/daemon.js`) | the line alone on stderr | 1 |
| the window (`main/main.js`) | the line on stderr and the error box «Kermach cannot start: …» without "Reinstall the app" | 1 |
| the `kermach` command, a plugin CLI | the line alone on stderr, when the command reaches `protocol.js` | 1 |

The legacy daemon file is not touched. It handles no error of `protocol.js`, and a bare throw gave a stack of 19
lines; so `protocol.js` itself writes the line and exits when the entry of the process is a file of `daemon/`, `bin/`
or `plugins/` of this tree. The window and a process that only loads the file (a test) get the error itself.
**The window was not run**: an error box on the owner's screen; the branch is three lines and is read, not seen.
The `kermach` commands I tried (`roadmap status`, `credits list`) stop earlier at checks of their own (no board, no
project) and never load `protocol.js` there; the path is the one the legacy daemon proved.

**What the rule stopped — the list you asked for first.**

| What | Why it was stopped | What was done |
|---|---|---|
| `test/unit/channel.test.mts`, 3 cases (`protocol.js` and `notify.js` in a real process with nothing set) | they asked for the stable names by giving nothing | they name `KERMACH_CHANNEL=stable`; a new case checks the refusal (nothing set, empty, `beta`) |
| `test/unit/channel.test.mts`, `test/unit/daemon-entry.test.mts` | they load `daemon/client.js`, which loads `protocol.js`, in the test process | the file gives a test pipe and a folder in the temporary folder before the `require` |
| `test/unit/infra/hook-files.test.mts`, `hook-files-branches.test.mts` | `HookFiles.ts` imports `protocol.js` | they import `test/unit/test-names.ts` first (the same two names) |
| `test/domain/harness.ts` and five domain files that import `Daemon.ts` before it — 14 domain files in all | `infra/HookFiles.ts` imports `protocol.js`. **Missed in `fb466d2`**: I ran `test/unit` only before the push, and `ci` on `fb466d2` was red at the unit step with these 14 files | they import `test/unit/test-names.ts` first; fixed in the next commit, `test/unit` and `test/domain` 1322 of 1322 |
| the ported check `t1316-legacy/check.js` | it gives `KERMACH_DATA` only and leaves the pipe to the daemon on purpose (a stand-in user name) — stopped by the strict reading only | its environment names `KERMACH_CHANNEL=stable`; nothing else of the check is changed |

Not stopped: the golden harness and every scenario (both names given; `channel-next` names its channel); the other
19 ported checks (both names); `test/smoke`, the `perf-*` scripts, `warm-race`, `mutate` (both names, by the guard);
`build/smoke-install.cjs` and `build/update-stop.js` (an installed app). Until this commit the four unit files above
worked out `kermach-<user>` and `%APPDATA%\Kermach` in the test process on every run; they opened nothing, but the
names were the real ones.

**A dev run and its children.** With `KERMACH_CHANNEL=stable` or `next` in the environment of the window, the
daemon inherits it (and the next daemon gets `--channel` as well), a tab inherits it from the daemon, so `kermach`
inside a tab has it. `claude-statusline.js` and `codex-hook.js` do not load `protocol.js`.

**Tests.** Unit, each way (`unnamedStable`: refuses with nothing named, an empty or unknown value, one of the two
names; goes on with `stable`, `next`, both names by either prefix, the argument, a tree whose channel is `next`, an
installed app). One golden case with neither variable set, in `channel-arg.test.mts`: the bundle laid out as a
working tree leaves with exactly the one line, code 1, and its APPDATA stays empty; with `KERMACH_CHANNEL=stable` it
gets past the channel (and stops at the first native module, before the pipe, as the copy has no `node_modules`).

**The guard lets that one case through** by `guard.unnamedChild(env, appdata, keep)`, not by `assertIsolated`: no
variable that aims at a daemon (only `KERMACH_CHANNEL` may be named), an APPDATA that must lie in the temporary
folder and not under the real one, and the refusal of the real pipes loaded into the child. So a daemon that failed
to refuse would still reach neither `kermach-<user>` nor `%APPDATA%\Kermach`. Unit cases: what it gives, and the
four things it refuses.

**The cutover checklist** has the line, in §0: at the merge to `main` either the maintainer's dev runs set
`KERMACH_CHANNEL=stable`, or `main` keeps today's rule; decided at the merge.

Local runs: unit 1116 of 1116; `channel-arg`, `channel-next`, `isolation-guard`, `handshake` 20 of 20 on next and on
legacy; ported `t1316-legacy` and `t85-daemon` ok. The journals of the owner's two live daemons did not grow.

### 30.14 The `cmd.exe` tab with `NODE_OPTIONS --require` (answers r30-2 §3.2): not there

Reproduced on purpose: one daemon with the guard in `NODE_OPTIONS --require` (the four variables of
`guard.childOptions`), ten `cmd.exe` tabs one after another. Each tab is in the list 1.5 s after it was opened and
answers `echo` (the marker twice on its screen). **Ten of ten on the next daemon, ten of ten on the legacy one**, on
Node. Under Electron the ported checks say the same since `8c90847`: 19 of them run their daemons with the guard in
every child, `t85-daemon` and `t1013-race` open shell tabs, all green on the runner.

So the tab of 28.1 that ended after 26 ms is not caused by `--require` as such; it was seen once with another module
(`reject-once.cjs` as a `--require`) and is not seen with the guard. No ported check is moved to an entry. The one-off
scenario file is not committed.

### 30.15 The guard against the real defect, on a runner (answers r30-2 §3.3)

`scripts/guard-proof.cjs`, a step of the job `checks` in `ci.yml` after the unit tests. Not a `workflow_dispatch`:
the default branch `main` has no `ci.yml`, so a manual run of a workflow of this branch cannot be started; a step
that runs on every push proves the same and keeps proving it. The script refuses anywhere but on a runner of GitHub
Actions (checked here: exit 2).

1. Control: `test/golden/scenarios/basics.test.mts` as it is — green; the watch sees its pipe `kermach-golden-*`
   and its daemon process (so the watch of step 3 is able to see one).
2. The two lines `process.env.KERMACH_DATA = DATA;` and `process.env.KERMACH_PIPE = PIPE;` are removed from
   `harness.ts` of the checkout; each must be found exactly once, else the script fails before the proof.
3. The same file again: the run must be red, with «golden: not isolated, refusing to start (the environment of the
   test process does not name its own folder and pipe)» in its output; **no pipe `kermach-*` seen** (polled every
   50 ms) and **no daemon process seen** while it ran; and the run did not get as far as the net refusal.
4. `harness.ts` is put back byte for byte, and `git status` sees no change.

The result of the run is in 30.17. Step 3 as written here was wrong about where the run stops, and became two
steps there.

### 30.16 The rest of answers r30-2 §3 and §5

- **The working-tree rule is written down**: `CONTRIBUTING.md`, «The working tree and the tests» — a normal edit, the
  `git diff` read before the first run, never a patch and a suite in one command; a full run only on the runner; a
  dev run names its channel. I work by it from this commit on.
- **The soak checklist** has the line of §3.1: a daemon whose lines in `daemon.log` just end, with no stop line, no
  idle line, no refusal and no «упал», is a finding.
- **Daemon 27464, 06.12 23:17:37**: the owner of the machine is asked whether he ended it himself. His answer goes
  here and, if it is "no", into `soak-log.md` as unexplained.

### 30.17 CI on `fb466d2`, `6ec911d`, `20ebb53`: two red runs of mine, then the proof

- **`fb466d2`: `ci` red** (47868886273) at the unit step: 14 files of `test/domain` (30.13, the row in the table). I
  had run `test/unit` only. `release-win` on it was green (47868885705). Fixed in `6ec911d`.
- **`6ec911d`: `ci` red** (47870566899) at `guard-proof`, 2 of its checks; unit 1415 passed, `golden` green. The proof
  as written in 30.15 was wrong about **where** the run stops. With the two lines removed the run was red, no pipe
  `kermach-*` and no daemon — but the file did not even load: since D-012 (4) `daemon/protocol.js` refuses a working
  tree that names nothing, before `assertIsolated` is ever asked. So the loss of 06.12 is now stopped one step
  earlier, and step 3 of 30.15 is two steps in `20ebb53`:
  - **3a, the two lines removed:** red, «из рабочего дерева канал не задан» in the output, no pipe, no daemon;
  - **3b, the two lines replaced by `process.env.KERMACH_CHANNEL = 'stable'`** — what the process took itself for on
    06.12, when nothing refused: `protocol.js` works out the stable pipe and folder, and `assertIsolated` has to stop
    the scenario.
- **`20ebb53`: `ci` green** (47872621351), `checks` and `golden`. The lines of `guard-proof` on the runner:

```
ok   before: no pipe kermach-* and no daemon on the runner
ok   control: test/golden/scenarios/basics.test.mts as it is — exit 0
ok   control: the watch saw the pipe of the scenario — kermach-golden-2296-mxdilzv7
ok   control: the watch saw its daemon — 2 process(es)
ok   harness.ts has the line «process.env.KERMACH_DATA = DATA;» exactly once — 1
ok   harness.ts has the line «process.env.KERMACH_PIPE = PIPE;» exactly once — 1
ok   only the two lines and their line ends are removed
ok   the two lines can be replaced by a named channel
ok   without the two lines: the run is red — exit 1
ok   without the two lines: the refusal of the working-tree rule is in the output — 1 time(s)
     the lines of the runner: Test Files  1 failed (1) | Tests  no tests
ok   without the two lines: no pipe kermach-* was opened — none
ok   without the two lines: no daemon was started — 0
ok   without the two lines: the run stopped before the net refusal
ok   the lines lost, channel stable: the run is red — exit 1
ok   the lines lost, channel stable: the refusal of assertIsolated is in the output — 8 time(s)
     the lines of the runner: Test Files  1 failed (1) | Tests  5 failed | 1 passed (6)
ok   the lines lost, channel stable: no pipe kermach-* was opened — none
ok   the lines lost, channel stable: no daemon was started — 0
ok   the lines lost, channel stable: the run stopped before the net refusal
ok   harness.ts is put back, byte for byte
ok   git sees no change of harness.ts
guard-proof: ok
```

  One test of the six passes in 3b; the file has one that starts no daemon («daemon.log has no unhandled errors»),
  and the watch saw no pipe and no daemon during the whole run. `release-win` did not start on `6ec911d` and
  `20ebb53`: neither touches the installer inputs of its path filter. Its last run is the green one on `fb466d2`.

### 30.18 The exclude entry of effect is removed (answers r30-3 §4 (1))

`f7f0d28`, 07.12 at 19:54 UTC: `minimumReleaseAgeExclude: effect@4.2.1` is gone from `pnpm-workspace.yaml`; the file
names no exclusion now. pnpm 12.26.0 without the entry: `pnpm install --frozen-lockfile` says «Lockfile passes
supply-chain policies» and ends with 0; `pnpm install --lockfile-only` says the lockfile is up to date and leaves it
unchanged.

CI on `f7f0d28`, both workflows: `ci` 47905271905 — `checks` and `golden` success (unit and domain 1415 passed, the
scenarios of the next daemon 105 passed on Node and on Electron, `guard-proof: ok`); `release-win` 47905271933 —
`installer` success; `smoke-install` printed 93 lines `ok` and none `FAIL`, the ones of the step on the real names
among them (the client aimed at `kermach-next-runneradmin`, one Effect daemon started with `--channel next`). The
install of each job prints «Lockfile passes supply-chain policies».

### 30.19 The owner's everyday app and the working-tree rule (answers r30-3 §2)

Read only; nothing was started and nothing changed. `c21d0be`: the answer is in `docs/cutover-checklist.md` §0.

- **Layout.** `D:\TERMINALUS\app\` is an unpacked Electron: `Kermach.exe` (Electron 44.5.1) and the code in
  `app\resources\app\` — `main`, `daemon`, `bin`, `plugins`, `renderer`, a `package.json` without `channel`.
- **The rule's sign counts it as installed.** `isInstalled` looks for `\resources\app\` in the folder of
  `daemon/platform.js`; there it is `D:\TERMINALUS\app\resources\app\daemon`. So the window, the daemon it starts
  (`resources\app\daemon\daemon.js`) and `kermach` in a tab (`resources\app\bin\kermach`) are not asked by the rule,
  and after the merge to `main` they work with nothing set.
- **How it is started.** A shortcut pinned to the taskbar: `D:\TERMINALUS\app\Kermach.exe`, no arguments, working
  folder `D:\TERMINALUS\app`. Two tasks of the Task Scheduler in `\Kermach\`: `Kermach.exe --automation <id>`. No
  script and no variable; nothing in the autostart key of the registry; `kermach` is not on the PATH of the user.
- **There is no other stable install on the machine**: `%LOCALAPPDATA%\Programs` holds only `Kermach-Next`. So
  `hooks-settings.json` "pointing at the stable install" will read
  `D:/TERMINALUS/app/resources/app/daemon/claude-statusline.js`.
- **What the merge must do for this launch: nothing**, as long as the code is delivered into `app\resources\app\`.
  The sign is the folder name, and the checklist says so.
- **What the rule does count** is the tree the app is delivered from, `D:\TERMINALUS\src\`, when the owner's own
  checks run something from it. Which of them give only one of the two names was **not read** (a private repository,
  many checks). That stays the choice of the checklist: the dev runs on `main` name `KERMACH_CHANNEL=stable`, or
  `main` keeps today's rule.

### 30.20 The rest of answers r30-3

- **§1, the strict reading stays**: both `KERMACH_PIPE` and `KERMACH_DATA`, or a named channel. No code change.
- **§3, before a push**: `CONTRIBUTING.md`, «Before a push» — `pnpm run typecheck`, `pnpm run check`,
  `pnpm exec vp test run test/unit test/domain`, and why `vp test run` with no path is not run on a machine where
  the stable app is in use.
- **The Ukrainian copy of §30** is in `docs/migration-02-report.uk.md`, once, with this commit. It is the same
  content brought to the state of today, not a line-for-line copy: forward references are resolved and the lists
  "not done yet" are left out. Where the English text of 30.1–30.12 still speaks of the time it was written:
  questions A and B of 30.3 were answered by `answers-03-r30.md` and built in 30.9; the measurements of 30.4 are not
  needed (30.11); the step of `smoke-install` on the real names "not written yet" in 30.6 is 30.10; "not done" in
  30.6 (the guard against the real defect) is 30.15 and 30.17; the starter of 00:41–00:48 "not established" in 30.2
  is 30.7; the exclude entry "still there" in 30.4, 30.11 and 30.12 is removed (30.18); `hooks-settings.json` of
  30.8 was read again at 20:58 and is unchanged.
- **One thing of mine on the owner's machine:** the `pnpm install` of 30.18 (5 s) was started while the machine's
  load flag was set; I saw the flag in the same output. Nothing else was run under it.

**Open before `next-v1.0.9-5`, all of it the owner's part** (read at 07.12 20:58 local): the five prereleases still
have their installers and their old notes; `hooks-settings.json` of the stable app is still the file of 00:48 and
points into `Programs/Kermach-Next` (the stable app was not started since); the question about daemon 27464 is not
answered yet. The executor's part of answers r30-3 §4 is done.

## 31. The owner's part before `next-v1.0.9-5` is done (07.12, 22:45 local)

Read only, after the owner said each was done (`docs/answers-03-r30-3.md` §4). Section 30 is not edited.

- **The five prereleases.** `gh release view` of `next-v1.0.9-2`, `-2.1`, `-3`, `-3.1`, `-4` at 22:41: no asset in
  any of them, and the notes of each are "broken: the daemon takes the stable app's pipe and data folder; do not
  install".
- **The stable app started once**, 22:41:47, by its shortcut, with Kermach-Next running beside it. The stable
  `main.log`: «подключился к демону, pid 2732; запустил его сам (rundll32)». The stable `daemon.log`: «слушаю» on
  `kermach-<user>`, then a Claude tab opened. **`hooks-settings.json` of the stable folder is of 22:41 and points at
  `TERMINALUS/app/resources/app/daemon/claude-statusline.js`**; nothing in it names `Programs/Kermach-Next` any more.
  The daemon of Kermach-Next kept its own journal in those minutes (its last line before the look is of 22:38).
- **Daemon 27464, 06.12 23:17:37.** The owner of the machine answered at 22:37: he ended it himself (Task Manager,
  the tray icon or a restart; he did not say which). Explained; `soak-log.md` has it as not a finding. The soak line
  of r30-2 §3.1 stays.

The head of the branch is documents only since `f7f0d28`, the last commit with a green `ci` and `release-win`.
`next-v1.0.9-5` is asked for on this head.

## 32. The soak on `next-v1.0.9-5`: the first two days, one finding, two questions (09.12, 13:40 local)

Applied from `docs/answers-03-r31.md`: §1 is done (`8f4a54a`, one ordered checklist in `soak-log.md`, three groups and
the verdict of §2); the install is done; §3 (the documents) is not started. Everything below is read from the
journals; nothing was run on the owner's machine.

### 32.1 The install and the channel lines

Installed on 08.12 at 07:57–07:58 local; the soak clock starts there. The daemon is
`Programs\Kermach-Next\…\dist\daemon-next.cjs --channel next` on `kermach-next-<user>`.

| Line of group 1 | State | What the journals show |
|---|---|---|
| Stable closed | yes | the stable app was fully stopped at 07:54; the next daemon served a Claude tab at 07:59; no line in the stable `daemon.log` between 07:54:25 and 07:59:41 |
| Stable started | yes | at 07:59:41 the stable window started its own daemon on `kermach-<user>`; `hooks-settings.json` of the stable folder is of 07:59 and points into the stable app |
| Stable running | **not yet** | the install was made with the stable app stopped, and no tab was opened in Kermach-Next while the stable app ran. The owner will do it later |

### 32.2 Finding: the daemon serves with a key it could not write (open)

08.12, 15:32 local. The window showed «Демон терминалов не запустился: Error: демон не принял ключ канала» for three
minutes; no tab opened; a second start of the window gave the same.

- The new daemon's first line: «не записал ключ канала …\Kermach-Next\daemon.key: EPERM — окна не подключатся». Then
  it said «слушаю» and refused the window 906 times («чужой ключ канала»). `daemon.key` stayed the file of the daemon
  before; `daemon.key.<pid>.tmp` with the new key was left beside it.
- The window could not stop it either («полная остановка: демона нет»).
- It ended by itself: with no window and no terminal the daemon left by idle after three minutes; the next daemon
  wrote the key and the window connected. Nobody killed anything.
- The code: `writeKey` in `daemon/next/infra/Host.ts` writes a temporary file and renames it over `daemon.key`
  once; on an error it logs and serves on. `daemon/daemon.js` has the same code and the same journal line, so the
  legacy daemon behaves the same: **not a difference, a defect of both.**
- **Not established:** why the rename got EPERM. On Windows a rename over a file that another process holds open
  fails so, and the window reads the key in the same milliseconds (the daemon said «слушаю» at 15:32:49.730, the
  window's first refused hello is at 49.816). The stable app was being fully stopped in the same seconds, which
  touches another folder.
- The channel was right all along: its own pipe, its own folder, nothing on the stable side.

**Question 1.** By r31 §3 the next step is a scenario that is green on legacy first. Here legacy has the defect too,
so a scenario that pins the wanted behaviour is red on both. What I propose, and do not start without a yes:

1. A unit test of `writeKey` with a `rename` that fails N times: the write is retried for a short time (the reader
   holds the file for milliseconds).
2. If the key still cannot be written, the daemon does not serve: it logs the same line and exits, so the window's
   start logic starts another one instead of talking to a daemon nobody can reach.
3. `daemon/daemon.js` is not touched (it is frozen); the difference goes into `divergence-register.md`.
4. This touches `daemon/next`, so by r31 §3 it is a new soak tag. Whether the clock restarts is the owner's call:
   the change is in the start of the daemon only.

### 32.3 Day 2 and the stable app

09.12: no line of D-010, no «упал», no key line. One daemon's journal ends without a stop line (09.12 01:06); the
machine was restarted by Windows at 05:21 (System log, events 1074 and 6006): explained. The memory lines are in
`soak-log.md` (85.6 MB at 3 minutes, 108.3 MB at 1.3 hours with more tabs). The owner's word: "everything works,
nothing is slow".

**Question 2.** The owner of the machine works only in Kermach-Next now and asks why the stable app should stay
open beside it. The stable app was not open on 09.12. Two lines hang on it: «stable running» of group 1 and «the two
apps side by side all along» of group 3. Proposal: «stable running» is done once (the stable app is opened, a tab
is opened in Kermach-Next, the journals are read), and «side by side all along» is replaced by that one check plus
the step of `smoke-install` on the real names that runs on every tag. The stable app stays installed as the way
back and for the two scheduler tasks (`--automation`), which Kermach-Next does not have.

### 32.4 What the owner was asked about Effect UI

He asked what comes next and named effectcn (Tailwind components for `@effect/ui-kit`). He was told what
`notes-migration-04-05.md` says: it is Migration 05, after the verdict, the cutover half of S10, S11 and Migration
04, and it starts with the one-day check of §4.1. His own concern, to be discussed between the owners: work on
features in `main` has stood still since 30.11, and 04 and 05 are weeks; when does the branch return to `main`.

## 33. Answers r32, part 1: the key (D-013), the checklist, day 2 in the evening (09.12, 22:15 local)

Applied from `docs/answers-03-r32.md` in the order of its §5: §1 is done (`fc94aa1`); §2, the memory line of §3, the
page of §4 (§34) and two documents of r31 §3 — "Current state" at the top of this report in both languages and
`docs/channel-next.md` («How a process learns its channel») — are done in the commit after it. Left: the tag
`next-v1.0.9-6` (the owner's command), and the drafts of r31 §3 (`cutover-checklist.md`, ADR 0005, ADR 0006,
`architecture.md` §14), which were not brought up to date.

### 33.1 The cause, with no daemon

`scripts/probe-key-rename.cjs`: two processes on files in the temporary folder. The writer does what `writeKey`
does — writes `daemon.key.<pid>.tmp` and renames it over `daemon.key` — 1000 times a round. The reader is a second
process that reads the file in a loop with `readFileSync`, as `daemon/client.js` `readKey` does. Windows 11, Node 24.

| Round | Renames that fail, no retry | With the retry of the fix |
|---|---|---|
| writer alone | 0 of 1000 | all 1000 at the first try |
| one reader in a loop | 604 of 1000, all `EPERM` | all 1000 go through; 458 need more than one try; p99 200 ms, the longest 1.2 s |
| four readers in a loop | 934 of 1000, all `EPERM` | in 60 s 82 renames: 21 still fail after 2 s |

So the reader alone is enough: **the cause is the window reading the key while the daemon renames over it.** On
08.12 the window was reading the key in the same milliseconds (§32.2). An antivirus would give the same codes and is
covered by the same retry. Four readers in a tight loop is far above what happens: a window reads the key once per
connection attempt. The raw output is kept on the owner's machine, not in the repository.

### 33.2 The fix, D-013 (`fc94aa1`)

- `daemon/next/infra/Host.ts` `writeKeyWith`: a rename that fails with `EPERM`, `EACCES` or `EBUSY` is tried again
  after 10 ms, then 20, 40 … up to 500 ms, about 2 s in all; any other code fails at once. The pauses block: nothing
  is served yet.
- `daemon/next/Daemon.ts`: the pipe is still taken first and the key written after it. The dispatcher, which answers
  `hello`, starts only after the key is on disk, as before; what is new is that a daemon whose key could not be
  written does not go on. It logs «не записал ключ канала …: <code> — окна не подключатся — выхожу», closes the
  pipe and the hook receiver, and leaves with code 1 (`main.ts`: the program returns its exit code; «упал» is not
  written). The window's start logic (D-002) starts another daemon.
- No temporary file is left: a failed write removes its own `.tmp`; at start, before its own write, the daemon
  removes every `daemon.key.<pid>.tmp` whose process is not alive.
- `daemon/daemon.js` is not touched. `test/domain/harness.ts` got the option `keyFails` (fault injection) and its
  `ended()` now carries the exit code.
- Tests: `test/unit/infra/host-key.test.mts` (8 tests: a rename that fails N times with the three codes and then
  succeeds, with the pauses checked; one that never succeeds — about 2 s, the code named, the `.tmp` removed;
  another code — no retry; the write of the `.tmp` fails; leftovers of dead pids removed and a live one kept; once
  on the real file system). `test/domain/daemon.test.mts`: the key cannot be written → no «слушаю», no `hello`
  answered, the pipe freed, exit 1; a second start writes the key and answers `hello`. Both carry
  `divergence: D-013`.
- Mutations, run by hand: the exit on a failed key disabled → the domain test is red; `EPERM` taken out of the
  retried codes → two unit tests are red.
- Gates on the machine: `pnpm run typecheck` (daemon, daemon/next, test/domain: 0 errors), `pnpm run check`
  (0 errors; the warnings are the ones that were there), `vp test run test/unit test/domain` — 67 files, 1331 tests
  green. CI on `fc94aa1`: `ci` 48405455664 green (`checks`: type check, `vp check`, `pnpm run test` 1424 passed and
  21 skipped, `guard-proof: ok`, the scenarios of the next daemon 105 passed in Node and in Electron; `golden`
  green); `release-win` 48405455679 green (`installer`).
- The register: D-013 with the cause and the tests; the candidate for 04 — «the full stop falls back to the daemon
  of the install folder, found by path, as `build/update-stop.js` does» — is in its list of candidates.
- `daemon.key.39868.tmp` of 08.12 was removed from the owner's data folder on 09.12 at 22:10 (its pid is gone; a
  copy is kept outside the repository).

### 33.3 The checklist (r32 §2, §3)

`soak-log.md`: «stable running» of group 1 is done once, with the install of `-6` over `-5`; the line «side by side
all along» of group 3 is replaced by the three things of r32 §2; the old line is kept in «Where each line came
from». The memory line now names the number of live terminals from `list`.

### 33.4 Day 2 in the evening: side by side, informally; no `--automation` moment

- The owner worked in the stable app from 17:18 to 20:11 local, on its own daemon on `kermach-<user>`. In the same
  hours Kermach-Next opened two new terminals on its daemon and went on warming its tabs. Neither journal has a line
  of the other's daemon. This is not the strict «stable running» (an install with the stable app open).
- **The `--automation` moments of r32 §2 do not happen.** Of the owner's two scheduler tasks that start the stable
  app with `--automation`, `a-51b89b9d` (every 8 hours) is **disabled** — its last run is 06.12 15:00 — and
  `a-c8042108` ran once, on 24.11, and has no next run. The stable `automations.log` was last written on 06.12.
  Nothing was changed in the scheduler. Whether the task is enabled again is the owner's choice; until then this
  third thing of r32 §2 has nothing to read.
- The memory line of 22:09: 9.9 hours, 7 live Claude terminals, working set 113.4 MB, private 204.8 MB, 393 handles.
  The line of 13:34 (private 135.3 MB) has no number of live terminals, so the two cannot be compared; the next
  lines can. Not a finding by itself.
- No line of D-010, no «упал», no key line on 09.12.

### 33.5 Next

1. The tag `next-v1.0.9-6` on the commit of 33.6 (not on `fc94aa1`), by the owner's command, after green CI; he installs it over the running
   `-5` with the stable app open. That ticks «stable running», «update over a running daemon» and the channel lines
   on `-6`.
2. The drafts of r31 §3 (`cutover-checklist.md`, ADR 0005, ADR 0006, `architecture.md` §14).
3. The soak goes on; the verdict needs at least one full day on `-6`.

### 33.6 Before the tag: the real failure path, and one journal line

The tests of 33.2 drive the failure through a fake; the exit code of `main.ts` and the window's recovery were not
run. So, before asking for the tag:

- **One real run** of the built bundle on a pipe and a data folder of its own (`KERMACH_PIPE` + `KERMACH_DATA`),
  with `daemon.key` made a folder so that every rename over it is refused. Alone: Windows gives `EPERM`, the daemon
  writes «не записал ключ канала …\daemon.key: EPERM — окна не подключатся — выхожу» and leaves with **code 1 after
  1.9 s**; the leftover `daemon.key.2147483646.tmp` and its own `.tmp` are gone. Through `daemon/client.js`
  `ensureDaemon()`, as the window starts a daemon: the first daemon left the same way; the folder was removed when its
  line appeared (2.2 s); the client started another daemon at its restart of 3 s (D-002), which said «слушаю», and
  the client was connected **after 3.5 s** and got `list`. Read in the client: a pipe closed during `hello` is
  waited out by `connectSettled`, and `ensureDaemon` starts again at 3 s and 6 s, all within its 10 s.
- **A scenario of it** (`test/golden/scenarios/start-fail.test.mts`, next only): the real bundle, `daemon.key` a
  folder → exit code 1, «— выхожу», no «слушаю», no «упал», the pipe gone, no `.tmp` left; the next start serves.
  Run locally on next: 4 of 4 in the file.
- **A retry that went through now says so** (D-013 (4)): «ключ канала записан с <N>-й попытки (<code>)», in
  `daemon.log` only, before «слушаю». Without it a day on `-6` could not tell whether the retry was ever needed. The
  checklist reads it every day. A domain test pins it.
- Gates on the machine after these: `typecheck` 0, `vp check` 0 errors, unit and domain 67 files, 1332 tests green.
  CI: see the commit.

## 34. The return to `main`: the facts (answers r32 §4; read only, 09.12, 22:30 local)

For the owners to decide; the plan stays as it is until they say otherwise. Nothing below was changed.

**1. The two branches.** The branch point is `da4fc02` (01.12.2026 12:02, «FOR-REVIEWERS.md: …»). `main` has **0
commits** since it (`git rev-list --count da4fc02..origin/main`); `kermach-next` has 292 (at `fc94aa1` plus the
documents of §33). `origin/main` is an ancestor of `kermach-next`, so a merge **is a fast-forward**: no conflict, no
merge commit.

**2. What a merged tree does today, without the cutover.** `daemon/client.js` `daemonEntry()`: in the stable channel
the daemon is `daemon/daemon.js` (legacy) unless `KERMACH_DAEMON_IMPL=next`; in channel `next` it is
`dist/daemon-next.cjs`. So a stable app built from the merged tree would still run the legacy daemon. What would
reach the stable app with the merge are the registered divergences outside the daemon: D-012 (how an app and its
daemon tell their channel; the starter passes `--channel`), the working-tree rule D-012 (4), and the window-side
changes of the branch. The owner's everyday app is delivered into `D:\TERMINALUS\app\resources\app\` and counts as
installed by the rule's sign (cutover checklist §0), so its launch needs nothing new.

**What `cutover-checklist.md` asks before the stable app is built on the Effect daemon:**

| Item | Where | State |
|---|---|---|
| The verdict on the soak build, no open finding, green gates, the way back written down | §0 | not yet: the soak goes on (`-6`) |
| The working-tree rule on `main`: dev runs set `KERMACH_CHANNEL=stable`, or the rule stays on `kermach-next` only | §0 | **open, a decision of the owners**; the owner's own checks in `D:\TERMINALUS\src\` were not read |
| `daemon/daemon.js` leaves the shipped app; a frozen copy with its four modules goes to `test/fixtures/legacy-daemon/` | §1 | not started |
| `KERMACH_DAEMON_IMPL` removed; `daemonEntry()` without the switch, and an error when the bundle is missing | §2 | not started |
| **The stable channel starts the Effect daemon** — the moment the change reaches every user of a stable release; whether this commit and the first stable release are one step | §2 | **a decision of the owners** |
| Scenarios: default `next`, legacy as the frozen oracle; paths of `cross-version`, `restart-race`, ported checks, perf scripts | §3 | not started |
| `smoke-install`: no `daemon.js` in the app; an update from a build on the legacy daemon to the cutover build | §4 | not started |

**3. The drafts of S11** (plan 03 §6 S11) and what a merge needs of them:

| Document | State |
|---|---|
| ADR 0005, the cutover | draft (`docs/adr/0005-…`): accepted with the verdict; date, build, commit go in then |
| ADR 0006, test gates and flake policy | draft, written at `6be3f61`; accepted with the owner's review of S11 |
| ADR 0003 «superseded in part by 0005» | not written (cutover checklist §6) |
| `architecture.md` §14, the Effect daemon | draft of 06.12; §13 and §14 «a second daemon» → «the daemon» after the cutover |
| `divergence-register.md` complete | D-001…D-013 and the candidates; whether every entry names its scenario is checked on the day (cutover checklist §3) |
| `docs/migration-03-report.md` + `.uk.md` | **does not exist**: the work of plan 03 is reported in this file, §13–§34 |
| Outline of Migration 04 | `docs/notes-migration-04-05.md` (candidates in the register too) |

Read as facts: **a merge before the cutover** needs none of these finished — the drafts say "draft", and the stable
channel keeps the legacy daemon — but it needs the decision on the working-tree rule, because D-012 (4) stops a dev
run on `main` that names no channel. **A merge after the cutover** needs §0–§4 of the checklist done and ADR 0005
accepted; ADR 0006, ADR 0003 and `architecture.md` §14 belong to S11.

## 35. Answers r34: the bundle, the two facts, the cutover prepared (10.12, 23:20 local)

**What waits for the owners is at the end.** Nothing is merged, no tag was made, nothing in the stable app was changed.

**1. The soak** (`docs/soak-log.md`). `-6` is published and **not installed yet** (read at 23:14), so its full day has not started.

- `dist/daemon-next.cjs` of `688ff5d` is byte for byte the one of `-6` (sha256 `8598d34b…`), taken out of the two
  installers CI built. Of 5428 files three differ: `package.json` and two service files of pnpm.
- Memory at 22:47, 34.5 h of uptime, 6 live terminals: 115.1 MB working set, 205.1 MB private, 374 handles. A day
  earlier, with 7 terminals: 113.4, 204.8, 393. No line of D-010, no «упал», nothing about the key.
- Ticked from the journals: stable closed and stable started (08.12); the reboot of 09.12 — five tabs were started again
  on the same conversations with `claude --resume`; the hour of cache warm — three tabs, never less than 50 minutes
  between two warms of one tab. The `--automation` part is marked "does not apply".
- Left for the owner: the install of `-6` with the stable app open, and the once-lines of group 3 that are not ticked.

**2. Fact A** (`docs/fact-a-live-app.md`). `D:\TERMINALUS\src` and `main` hold the same 344 files, byte for byte, in two
repositories without a common commit. A merge on GitHub does not reach `src`. The delivery copies sources and leaves out
`node_modules`; after the cutover that is not enough, because the bundle, `node-pty` and Electron have to come too. The
checklist said "the merge must do nothing" for this app: true of its launch, not of its delivery, and corrected.

**3. Fact B** (`docs/fact-b-stable-release.md`). A stable release is made by hand on the owner's machine. From the merged
`main` it needs seven things, listed there; the largest are the stable channel in `build/stage.mts`, a workflow on `v*`
and the install smoke test for the stable names.

**4. The cutover is prepared** on the branch `cutover-03`, from `a8385bd`: the code of checklist §1–§4 is done, ADR 0005
is filled in up to the date of the verdict. Two lines of the checklist stay open: the stable channel (your decision) and the
tabs coming back in the window after an update from a legacy build (to be seen by hand).

- `daemon/daemon.js` is out of the app and `KERMACH_DAEMON_IMPL` is gone. Without the bundle the window says which file
  is missing. The frozen copy needed seven files beside `daemon.js`' own, not four, and a folder layout (checklist §1).
- The scenarios run on the Effect daemon by default and on the frozen copy on every push. The number of runs is the same.
- **Green on `08cfdcf`** (the commit after it is documents): `ci` 48657352524 — 1449 tests with the scenarios on Node,
  106 scenarios on Electron, 101 on the frozen legacy daemon, the ported checks 20 on legacy and 10 on the Effect
  daemon (one window check is skipped on a runner, as before); `release-win` 48657357692 — the installer, the scenarios
  twice in both runtimes, the install smoke test.
- **The new case of the install test passed:** `next-v1.0.9-6` was installed, ran its legacy daemon with a tab, refused a
  silent update with code 4, and was updated to the cutover build. The Effect daemon started on the same folder.
  Not covered there: the tabs coming back in the window.
- The installer of the branch, unpacked and compared with `-6`: `daemon.js` is gone, `client.js` is changed,
  `package.json` and the two files of pnpm differ. The daemon is the same file, `8598d34b…`. So the soak of `-6` is the
  soak of the daemon that would be cut over to.

**5. The drafts.** `architecture.md` §14 and ADR 0006 are brought up to `688ff5d` (the channel, the key, the shared guard,
the real names). "The quarantine list is empty" in "Current state" was wrong and is corrected: one ported check is on it.

**6. Waiting for the owners.**

1. **The verdict**, after `-6` is installed, its full day and the once-lines.
2. **Decision 1, the working-tree rule.** Recommended as in r34: keep it on `main`. One correction: `KERMACH_CHANNEL=stable`
   at the top of the owner's check runner would not reach the checks, the runner drops every `KERMACH_*` variable. It goes
   inside its `childEnv()`. At most 45 of the 757 checks are concerned.
3. **Decision 2, merge before or after the cutover.** Recommended as in r34: merge first. The branch is ready for both.
4. **New, from fact A: how does the merged code reach the owner's live app, and in which repository is the next change of
   the app written?** Recommended: the live app becomes an ordinary install of the stable installer, and `kermach` is the
   only source. Without an answer the first stable release from `main` cannot be tried on that app.
5. **New, before the merge: the branch lists of `ci.yml` and `release-win.yml`.** Both name only `kermach-next`. After the
   fast-forward a push or a pull request to `main` would start no check, and required checks would never report. It is one
   line in each of three places; it was not changed, because it belongs to the merge.

## 36. Answers r35 §3: the branch lists, the plan for decision 3, the stable pipeline, the update test (11.12, 12:50 local)

**What waits for the owners is at the end.** Nothing is merged, no tag was made, nothing was changed in `D:\TERMINALUS`.

**1. The branch lists.** `ci.yml` (push and pull request) and `release-win.yml` name `main` too: `7187cb4` on `kermach-next`,
`0f8a8c1` on `cutover-03`. Both branches are green after it: `ci` 48768314329 and 48769356621, `release-win` 48768314424 and
48769350644.

**2. The plan for decision 3**: `docs/plan-decision-3.md`. What was not known before it:

- **Six copies of `terminalus` hold changes of `src/` that were never merged**, the newest of 30.11. After `src` becomes a
  clone they cannot be merged the usual way. Each one needs a decision first.
- A clone is better than a submodule: `kermach copy` works with `git worktree`, and a submodule stays empty there. With a
  clone the copy has no `src` either, so a copy for a change of the app has to be made in another way.
- The reviewer of the board reads `git diff` of the project folder and would not see a change of the app.
- **The scheduler tasks do not follow the program by themselves.** They are written again only when the window «Автоматизации» is
  opened. Until then a task would start the old program on the live data.
- The installer does not see the old app in another folder: it neither stops it nor warns.

**3. The stable pipeline** is on the branch `stable-01`, from `kermach-next`. `docs/stable-release.md` on that branch says how
a release is made.

- `stage.mts --channel stable` builds `Kermach-Setup.exe` with the names of 1.0.9. `release-stable.yml` runs on a tag of
  the form `v1.1.0`; the pattern does not match `v*-mac` or `next-v*`.
- **The tag makes a draft, not a release.** The updater does not see drafts. So the owner installs the file first and then publishes
  it as a full release. This is my choice; it is what "installed first on the owner's live app" needs.
- The number is 1.1.0: my proposal, one line in `package.json`.
- The install test runs in both channels with the sides swapped, on the real names too, and updates the published 1.0.9. Product
  name, shortcut, notification id and uninstall record are the same before and after.
- `main/update.js` asks for 100 releases. The answer of GitHub for all 29 is 163 KB; the limit of the app is 8 MB.
- **Found and repaired: a file of the old Electron stayed for ever.** `dxil.dll` is in Electron 44 and not in 45. After an
  update from 1.0.9 it stayed in the program folder and kept the folder after an uninstall. The installer now takes it away,
  and the test compares the folder with a clean install. The first run was red on this, the next one green.
  The files of all releases 1.0.0–1.0.9 were compared with the new build: `dxil.dll` is the only one left over.
- **Green** on `ab6d43d`: `release-stable` 48771724776, `release-win` 48771749689. On the last commit `2e7e4ee` (one word in a
  branch list): `release-stable` 48774007171 and `ci` 48774001525.
- **Not run:** the pattern of the tags, the check of the tag against the number, and the step that makes the draft. All three need
  a tag.

**4. Both branches together.** On `stable-01` alone the stable app still starts the legacy daemon; what the users get shows only
after the cutover. So I merged the two on a trial branch, `trial/cutover-stable` (`e88858b`, **not to be merged**), and ran
it: `release-stable` 48772181152 and `ci` 48772186458 are green. **1.0.9 with a running legacy daemon was updated to the Effect
daemon**: `daemon.js` is gone, the description of the old tab is kept, a new tab answers. The bundle is `8598d34b…`, the one of
`-6`. The two branches conflict in one file, `build/smoke-install.cjs`; the trial branch shows the solution.

**5. The update test by hand**: `docs/update-test-legacy-to-cutover.md`, with the installer, its sha256 and what to look at. It
replaces `-6`, so it comes after the full day on `-6`. The installer is kept by GitHub until 25.12.

**6. Found, not repaired.** `build/update-stop.js` knows a daemon by the folder `daemon\`; the Effect daemon lies in `dist\`. Read in
the code, not tried: when the installer can connect to the daemon, all is well (the tests show it). When it cannot, it kills
the Effect daemon at once as "the program", without its tree, where the legacy one gets 5 seconds and is then killed with its
tree. One expression; I propose to repair it on `cutover-03`. The same is in `-6`, so it holds for the install of `-6` over `-5`
as well; the test of every `-N` passed that way with the connection there.

**7. The soak** (`soak-log.md`). At 12:10 the installed build was still `-5`. The daemon runs 47.9 h and outlived a sleep of 11 hours;
with 2 tabs left private memory went down from 205.1 to 144.7 MB.

**8. Waiting for the owners.**

1. **The owner:** `-6` over `-5`, the once-lines, the full day, the verdict; then the update test of point 5.
2. **Decision 3** from the plan: `kermach` as the only source, the fate of the six copies, the days for it.
3. **Decisions 1 and 2**, as recommended in r35.
4. **The number** of the first stable release: 1.1.0 or another.
5. **The repair of point 6** on `cutover-03`: yes or no.
6. **The protection of the archive.** `archive/main-v1` and `main-v1-final` are on GitHub, both at `da4fc02`. No ruleset exists yet.

## 37. Answers r36 §3: the repair of `update-stop.js`, the documents (11.12, 15:10 local)

**Done: §3 (1)–(3). Not started: (4) and (5)**, they wait for the merge into `main` and for what the owner reports. Nothing is merged,
no tag was made, nothing was changed in `D:\TERMINALUS`.

**1. `build/update-stop.js`** is repaired on `cutover-03`, `1fb11a0`: `dist\daemon-next.cjs` counts as the daemon.

- **The connection can be made to fail**, so the case is in the install test: the daemon runs with a tab, its key file is replaced by a
  wrong one, `/S /CLOSEAPP` goes over it. The journal of the installer: «демон не принял ключ канала», then after the wait
  «остался демон 7976 — гашу деревом: да». The update ends with code 0 and a new tab answers.
- **The case is red without the repair.** The old `update-stop.js` with the new test, run 48793604070 on a trial branch (deleted
  after it): three checks fail, the journal says «гашу программа 8604», at once.
- In both runs the processes of the tab were gone afterwards. So the kill without the tree left nothing behind in this case; what
  the repair gives is the wait and the right order.
- **Green** on `1fb11a0`: `ci` 48793594827, `release-win` 48793599394.
- **Only in channel `next` so far.** In the stable channel the case runs when `stable-01` comes onto `main`. The new case stands in
  `build/smoke-install.cjs`, so `trial/cutover-stable` no longer shows the whole solution of that conflict.

**2. The documents.** `plan-decision-3.md`: the note at the top, with §2 (3) and (4). `update-test-legacy-to-cutover.md`: the new «When»,
and the installer is now the one of `1fb11a0` (run 48793599394, kept until 25.12), so that the owner tests the build with the repair.

**3. The six copies** (read only). None of the branches is on the remote. Nothing under `src/` is uncommitted in any of them; what is
uncommitted is outputs of checks, so a push of the branches is enough for the code.

**4. Found, not repaired: the installer ends the consoles of the tabs before it stops the daemon.** Every tab has an `OpenConsole.exe`
of `node-pty`, and it lies in the program folder. `update-stop.js` takes it for "the program" and kills it first, with the daemon still
alive and connected.

- Tried on isolated daemons with the order of the installer (consoles one after another, then `shutdown` at once), both daemons the same:
  of 3 shell tabs `sessions.json` keeps 1. The daemon drops every tab whose end it has seen before the `shutdown`; with 250 ms after
  each console it drops all 3. With one tab it is kept, which is why the install test is green. With the consoles left alone all 3 stay.
- **The tabs still come back**: the window takes them from its own `tabs\<project>.json`, and nothing in the app reads `sessions.json` (searched in `main`, `bin`,
  `renderer`, `plugins`, `daemon`: the daemon only writes it and renames it at the next start).
- The file is the same in 1.0.9, so this is not a regression. An older probe of this project saw a process with a pty crash
  (`0xC0000005`) when its `OpenConsole` was killed from outside; in these runs the daemon stayed alive.
- My proposal: one more kind in the same expression, so that step 1 leaves `OpenConsole.exe` to the daemon. It is outside what was asked,
  so it waits for a word.

**5. `main` is already protected, by a classic rule** (read through the API): a pull request with one approval, no force push, no deletion;
it does not bind admins. What follows from it for §2 and §4 of the answers:

- `git push origin origin/kermach-next:main` passes only from the account of the owner of the repository (admin). The accounts with
  "write" are refused. The fast-forward still holds: 0 commits in `main` that the branch does not have.
- The pull request of `cutover-03` is opened by the owner too (I prepare the text and the command), and its author cannot approve it. Somebody else approves, or
  the owner merges as admin.
- **Required checks and documents do not fit together yet.** `ci.yml` skips a pull request that changes only `docs/**` or `*.md`. With
  `checks` and `golden` required, GitHub waits for them for ever and such a pull request cannot be merged. Either `paths-ignore` leaves
  the `pull_request` part of `ci.yml` (about 10 minutes of CI for each documents change), or admins bypass the rule. I propose the first.
- The tag `main-v1-final` is on GitHub and resolves to `da4fc02`. There are still no rulesets.

**6. Waiting for the owners.**

1. The fast-forward merge, from the owner's account; then the rulesets. After it I prepare the pull request of `cutover-03`; the owner opens it.
2. The owner: `-6` over `-5`, the update test, the once-lines. At 14:30 `-6` was not installed yet.
3. The owner: the archive is an end, not a pause; the push of the six branches.
4. Yes or no: point 4 (`OpenConsole`), point 5 (`paths-ignore`).

## 38. Answers r37 §3: `cutover-03` ready to merge, the reference sources (11.12, 17:40 local)

**1. `main` has the migration.** The owner pushed `kermach-next` into it, `da4fc02..0c37ae3`, a fast-forward. Green on `main`: `ci` 48822993795,
`release-win` 48822993703.

**2. `cutover-03`**: `kermach-next` merged into it without a conflict (`15e6adc`); `5c07ce6` on top of it:

- ADR 0005 is accepted, 11.12; the verdict with its two exceptions is in `soak-log.md`; the lines of `cutover-checklist.md` are ticked.
- `pull_request` in `ci.yml` has no `paths-ignore`; `push` keeps it.
- `update-test-legacy-to-cutover.md` goes from `-5` to `-7`. The sha256 is filled in when the tag is built.
- Green on `5c07ce6`: `ci` 48823337732, `release-win` 48823344560. What follows it on the branch is documents; the pull request runs the
  checks again.

**3. The reference sources** are cloned beside the working copy: `docs/for-context.md`, with their commits.

**4. One line of the checklist is still open** (`cutover-checklist.md` §0): the rule that a working tree has to be told its channel came to `main`
as it is. `pnpm start` from a clone of `main` stops until `KERMACH_CHANNEL` is set. I leave it so unless the owners say otherwise.

**5. Next.** The owner opens the pull request and merges it when it is green; the rulesets; the tag `next-v1.0.9-7`. After the merge I bring
`OpenConsole` and then `stable-01` to `main`, each as a pull request. `kermach-next` takes no new commits.

## 39. After the cutover: `main`, `-7`, `update-stop.js`, `stable-01` (11.12, evening)

**1. The cutover is on `main`:** pull request 4, merge commit `f1cd630`. `ci` 48828185987 and `release-win` 48828186020 are green.

**2. The rulesets are on** (made by the owner with a script): `main` — a pull request with 0 approvals, `checks` and `golden`, no force push, no
deletion, admins may bypass; `archive/**` and `main-v1-final` — no update, no deletion, nobody bypasses. The classic rule is deleted. Pull
request 5 was merged without a bypass.

**3. `next-v1.0.9-7` is published** on `f1cd630`, `release-win` 48831296990, sha256 `b8454b50…bcf8c`. The tag was first pushed without its last
digit, as `next-v1.0.9-`; its run 48831118422 was cancelled before it published anything, and the tag is deleted. The update test by hand from
`-5` is the owner's next step.

**4. The consoles of the tabs** (§37 point 4): pull request 5, `94bd47c`. `update-stop.js` leaves `OpenConsole.exe` to the daemon and kills what is
left after it. With three tabs 3 of 3 descriptions are kept (48828359653); with the old file the new case is red, 2 of 3 (48828365783).
`-7` does not have this repair: it was tagged before it.

**5. `stable-01`** is brought up to date with `main` (`07d6dfe`). `build/smoke-install.cjs` is the solution of `trial/cutover-stable` with the two new
cases. Green: `release-stable` 48837569909, `release-win` 48837574773. Seen there in the stable channel: the unreachable daemon, the three
tabs, and **the published 1.0.9 with its legacy daemon updated to 1.1.0 with the Effect daemon**. After its merge `trial/cutover-stable` is
deleted.

**6. What 1.1.0 waits for:** the update test by hand, the once-lines on `-7`, some days of work on it. Not run yet, because all three need a tag: the
tag pattern of `release-stable.yml`, the check of the tag against the number, the step that makes the draft.

## 40. 12.12: the documents of r38-39, the docs-only CI, the tag of 1.1.0 (12.12, 18:30 local)

**1. What merged on 12.12** (all with `--merge`, none by a bypass):

| Pull request | What | Merge commit | Merged by |
|---|---|---|---|
| 10 | `ci.yml`: the job `changes`, a documents-only pull request skips `checks` and `golden` (§2 (0)) | `7eaf366` | an owner |
| 11 | `soak-log.md`, `cutover-checklist.md`, `stable-release.md`: the soak on the 1.1.0 draft, the working-tree rule kept on purpose (§2 (1)) | `e749ef8` | an owner |
| 12 | S11 of plan 03: this report, `architecture.md`, ADRs 0003, 0005, 0006, the register, plan 03 §7, `migration-04-outline.md` (§2 (4)) | `f9be3fe` | an owner |
| 13 | `docs/release-notes/1.1.0.md`, Ukrainian and English (§2 (2)) | `6c0ad87` | an owner |
| 14 | the user's dependency update: Electron 45.7.0, vite-plus 1.10.0, `@effect/tsgo` 0.77.1, pnpm 12.29.0 (`deps/2026-12-12`; not the executor's) | `ee136e5` | an owner |
| 15 | `CONTRIBUTING.md`: the executor merges its own pull requests (the owners' rule of 12.12) | `d3a83ec` | the executor, the first one by the rule |
| 16 | `plan-decision-3.md` part 2: the download command and the sha256 of the draft (§2 (3)) | `6608aed` | the executor |

The remote branches wholly in `main` are deleted, each checked first with `git rev-list --count origin/main..origin/<b>` = 0:
`ci/docs-only-light`, `docs/answers-r38-39`, `docs/notes-1.1.0`, `docs/s11`, `docs/soak-1.1.0`, `cutover-03`, `stable-01`,
`dev/ci-skip-docs`. Kept: `kermach-next`, `macos`, `daemon-checks`, `project-image-icons`, `archive/**`, and `deps/2026-12-12`
(the user's).

**2. The proof of the docs-only CI** (§2 (0)), on real pull requests after #10 merged:

- **Documents only** — #11, run 48988996755: `changes` 3 s, `checks` and `golden` **skipped**, reported as passing under
  their own names; the pull request merged without waiting. #12 (48989279476), #13 (48989609454), #15 (49003242857) and #16
  (49003522898) the same, `changes` 3–4 s each.
- **Code** — #14, run 48998500412: `changes` 2 s, then the full run: `checks` 6 min, `golden` 8 min, both green. #10 itself
  (it changes `ci.yml`) ran in full as well: run 48978898706, `checks` 6 min, `golden` 8 min.

**3. Where 1.1.0 stands.**

- **The tag** `v1.1.0` is on `ee136e5` (`main` after #14), pushed by Rostyslav at 17:10 UTC. It carries Electron 45.7.0 of #14.
- **`release-stable` 49002017861 is green** in 10.5 minutes, every step of the tag for the first time: the version check, the
  build, the install smoke test (install, run, the real names, update, uninstall, **update from 1.0.9**), the checksum, the draft.
- **The draft:** `Kermach-Setup.exe`, 135 283 782 bytes, sha256
  `d7ef0516aaca95ce5ca2441fbb3b51424cf12a75127f6ea36ba1182871de17e8`. Downloaded with the command of `plan-decision-3.md`
  part 2 on 12.12: the same hash. Its notes still have the placeholder line.
- **Not done yet, the owners':** the notes of `docs/release-notes/1.1.0.md` pasted into the draft; the move of the live app
  (part 2 of `plan-decision-3.md`); the days of work on it and the once-lines of `soak-log.md`; publishing; then the tag
  ruleset for `v*`.

**4. Left of r38-39 §2.** (5) `kermach-next` out of the branch lists of the three workflows waits for the owner to delete the
branch (the default branch of the repository is `main`, so it can be deleted). Being a change of workflows, it runs the full
checks.

## 41. 12.12: every code comment in English (the owners' prompt of 12.12, evening)

The rule is in `CONTRIBUTING.md` «Comments» (#18, `0b10d4f`), with `scripts/comment-proof.mjs`. Each area went in its own
pull request with comments only, in the owners' order, each merged by the executor with `--merge` once the required checks
were green. None was merged around a red check.

**1. Per area.** The counts are lines of comments as the helpers counted them: «translated» is approximate, «dropped» and
«rewritten» are exact.

| # | Area | PR | Merge commit | Files | Translated | Dropped | Rewritten or moved |
|---|---|---|---|---|---|---|---|
| 1 | TypeScript in `daemon/next` and `test` | 19 | `4309c7e` | 50 | ~570 | 1 | 9 rewritten, 4 moved |
| 2 | `daemon/*.js`, `build`, `scripts`, `bin` | 20 | `46bbf21` | 16 | ~560 | 0 | ~12 |
| 3 | `main` | 21 | `205c93e` | 61 | ~2728 | 0 | 16 |
| 4a | `plugins/roadmap` | 22 | `e10218d` | 15 | ~3460 | 0 | a few dozen lines |
| 4b | `plugins/automations` | 23 | `e66227d` | 15 | ~1700 | 0 | 5 moved |
| 4c | the other 14 plugins | 24 | `c57a86c` | 64 | ~3300 | 0 | ~6 |
| 5 | `renderer` | 25 | `6fd661f` | 14 | ~1250 | 0 | ~9 |
| 6 | JS in `test` (the ported probes and the rest) | 26 | `19d9273` | 58 | ~494 | 0 | ~10 |
| — | a follow-up of 1 and 2 | 27 | `f65c4af` | 13 | — | 0 | 15 lines |

Nothing was dropped as «merely restates the code»: the comments of this code base mostly say why, or which ticket. What
was rewritten is mostly one kind: since the cutover (ADR 0005) `daemon/daemon.js` is not in the app, and comments that named
it as the place of something now name the file in `daemon/next/**`, each claim checked against that code (for example the
shutdown ceiling of 15 s is `CLOSED_MS` in `Daemon.ts`; «WAKE_* usually 2–4 s» became the quiet of 3 s and the ceiling of 30 s
of `state-rules.ts`). #27 does the same for the areas merged before this was seen, and drops «(Russian comments and ticket
numbers kept)» from eleven `daemon/next` headers, untrue after #19.

**2. Where it differs from the prompt.**

- **Area 4 is three pull requests** (roadmap, automations, the rest): together about 8400 lines.
- **Area 6 is all the JS in `test`**, not only `test/golden/ported`: JS outside `ported` was in no other area.
- **Not translated, frozen copies of the old daemon:** `test/fixtures/legacy-daemon/**` (by the rule) and
  `test/golden/ported/before-t1316/daemon.js` (the daemon as it was before t1316, the same kind of copy; 365 lines).
- **Cyrillic left inside JSDoc types, 14 lines:** Russian literal types that mirror strings of the code
  (`{'все' | 'никаких'}`, `{'низкое'}`, `{'агент'|'запрос'}`…; 7 in `plugins/roadmap`, 7 in `plugins/credits`). Types are
  untouchable by the rule; they go with the strings.
- **Two `CONTRACT` lines, checked by hand:** `plugins/automations/side.js` 39 and `plugins/tasks/side.js` 33 are
  `// @ts-ignore — <prose>`; the script reads the whole line as the directive. The prose is translated, the directive stays.
- **Ticket refs with a Cyrillic letter** are written with the Latin one (`t222-Б` → `t222-B`, `Д-9` → `D-9`).
- **The type check:** `main` has 313 baseline errors instead of 316, and two fewer are reported from `plugins/roadmap/prompt.js`.
  All five were TS1127 «Invalid character» inside the Russian JSDoc text itself; no code changed.
- **Left where they stand,** because moving them changes the order of typed tags (`CONTRACT`): the JSDoc of `waveStart` above
  the `depDone` block in `plugins/roadmap/main.js`; the JSDoc of `write` above `let finished` in `plugins/automations/run.js`.
  An orphan JSDoc in `plugins/browser/main.js` (a typed `@param`, no function under it) is marked out of date, not deleted.

**3. What the checks found on the way.**

- **#22, `golden`:** the ported probe `t2152-field-mark/unit.js` cut `plugins/roadmap/main.js` at the text of a Russian
  comment. It now cuts at the code that follows (`const MAP_WAIT_MS = `), commit `7de928a`, 196 of 196. A scan of every test
  file that reads a code file found no other anchor on a translated comment.
- **#20, `checks`, attempt 1:** the four tests of `test/golden/scenarios/restart-race.test.mts` failed (the first start
  waited 10.8 s without an answer, then a cascade). Attempt 2 of run 49008248603 was green without a change; the code of #20
  was proved unchanged. A flake, not in quarantine: by ADR 0006 it is to be fixed or quarantined.

**4. Mismatches that may be bugs in the code** (not fixed: these pull requests change comments only):

1. `build/make-exe.js` 1–2: `ROOT = path.resolve(__dirname,'..','..','..')` and `RCEDIT = __dirname/tools/gh/rcedit-x64.exe`
   assume the old place `spikes\t396-rename\exe\`; from `build/` they point elsewhere.
2. `build/make-exe.js` 84–85, `running()`: a process is taken for the daemon by `daemon\daemon.js` in its command line. The
   daemon of today, `dist\daemon-next.cjs`, does not match, so the daemon of an installed 1.1.0 is not recognised there.
3. `test/golden/ported/t1210-hooks/probe.js` (about 12–13, 18, 33) and `t1013-race/run.js` (about 28): output lines and paths
   name `src\daemon\daemon.js`, while the probe runs the frozen copy in `test/fixtures/legacy-daemon`.

**5. The `macos` branch.** When it merges, conflicts in these files are comment-only: keep the code of `macos` with the
English comment of `main`.

## 42. Answers r40-41: the notes in the draft, the diagnosis of `restart-race`, the three findings (12.12, night)

**1. The notes of 1.1.0 are in the draft.** `gh release edit v1.1.0 --notes-file …` with everything below the first line of
`docs/release-notes/1.1.0.md` (Ukrainian, then English), and under it the four lines of the draft kept as they were:
version 1.1.0, commit `ee136e5bb353a258186700811c8d52347bc5312b`, NSIS v3.13, SHA-256
`d7ef0516aaca95ce5ca2441fbb3b51424cf12a75127f6ea36ba1182871de17e8`. After the edit: `isDraft` true, `isPrerelease` false,
the asset `Kermach-Setup.exe` still there.

**2. `restart-race`, attempt 1 of run 49008248603: the diagnosis** (reported to Rostyslav before the rest).

- **Which daemon:** the Effect daemon, `dist/daemon-next.cjs` on the node runtime (the journals are under `…--next-node`, the
  daemon wrote «режим node»). Not the frozen copy.
- **What each start did,** in the first test («the first start is enough»): the window started the daemon at 0, 3 and 6 s
  through rundll32, as D-002 says. None of the three processes wrote a line in 10.8 s, so the window gave up. All three then
  reached the pipe in the same 8 ms, 18:13:43.800–.808: 11.6 s after the first start, about 1 s after the window gave up.
  One (6732) served at once; two left with «pipe taken», as they should.
- **So:** the starts happened, and the daemon served as soon as it ran. A hold common to the three processes before their
  own code ran, on a loaded runner (heavy scenarios ran beside it). Not a missing start, not a daemon that never served:
  not a bug of the start path. What held them is not in the journals, which do not show when each process began. The usual
  first start is 0.9 s (attempt 2 of the same run); on #30 it was 1.2 s.
- **Tests 2–4 failed only because test 1 failed before `end`:** its daemon and its count of starts were left. Test 2
  counted 3 starts instead of 2; test 3 reached daemon 6732 without a start (`via: ''`). That was a defect of the test.
- **Done (#30, `f264bb3`):** every test, its retry included, starts with `fresh()`: the processes of this file are killed by
  PID (found by the data folder on their command line), the pipe is waited for, the count is removed. Red before: with test 1
  made to fail right after its start (a local switch, not committed), all four failed and the teardown found an
  `electron.exe` alive. After: only test 1 failed, its retry too, the other three passed, the teardown found nothing.
  Test 1 is quarantined (`test/quarantine.json`, one retry) with that reason and what removes the entry; ADR 0006 updated.
- **Is the 10 s wait too tight for a first start after install?** Not for a normal start: 0.35–0.9 s. But when the system
  holds a start, as here, the window gives up at 10 s although its starts are made. The first request of the window then
  gets «Демон терминалов не запустился: демон не ответил за 10 с» instead of its tabs, and the next request reaches the
  daemon that came up late (`link.ensure()` in `main/terminals.js`). So the weak point is not the length of the wait but
  the give-up after the starts are made. A proposal for later, not a fix for 1.1.0: after the third start keep waiting,
  without a new start, instead of the error.

**3. The other two findings of §41.**

| Pull request | What | Merge commit |
|---|---|---|
| 30 | `restart-race`: every test starts clean; the first test quarantined (above) | `f264bb3` |
| 31 | `build/make-exe.js` deleted, with its entry in the lint list of `vite.config.ts`; the comments of `make-setup.js` and `stage.mts` and `docs/channel-next.md` (which now names `build/stage.mts` as the source of `ProductName`) no longer point at it. Old plans and reports keep their mentions as history | `9277c06` |
| 32 | `t1210-hooks/probe.js` and `t1013-race/run.js`: the first line of the report names the daemon file the probe runs (the frozen copy by default, the file of `--daemon` otherwise). No golden compares these lines: `ported.cjs` judges a check by its exit code and its last `ИТОГ` line | `1c92d9c` |

All three with `--merge`, each after green required checks. Nothing in the 1.1.0 installer changed, so the draft stays as
it is.

**4. What is left.** Rostyslav's part of §2 (the move of the live app, the days of work with the once-lines of
`soak-log.md`, publishing, the check from a 1.0.9 install, the tag ruleset); the branches `deps/2026-12-12` and
`kermach-next` (after it, r38-39 §2 (5)).

## 43. Answers r42: the 1.1.1 fix prepared, the baseline of Migration 04 (12.12, night)

**0. The first start after the move of the live app** (the thing to watch in r42 §1). The draft's installer was installed
on 12.12 at 22:34 over the stable data (`soak-log.md`, pull request 35, `4068f9c`). The first start: the Projects window
259 ms after the start, the daemon (pid 31084) listening at 21:34:01.618Z and the window connected at .803, with no error.
No «Демон терминалов не запустился…», no window without its tabs. **The draft needs no re-tag.**

**1. The 10 s give-up: pull request 36, open, required checks green on `0224c17`. Not merged:** it is merged right after
1.1.0 is published and goes out as 1.1.1.

- **`ensureDaemon`** (`daemon/client.js`): after its third start (0, 3, 6 s, D-002) it waits on, with no new start, up to
  30 s from the first start (`START_WAIT_MS`), then «демон не ответил за 30 с».
- **The retries of t1220 stay, narrowed.** In 1.0.9 they caught any error with «не ответил за» in it, so two different
  cases: a start that did not serve in 10 s, and a daemon that took the connection and did not answer `hello` within 15 s
  (`ANSWER_MS`, code `timeout`). For the first case a retry only started up to three more daemons (up to nine in all, about
  30 s), and a window's own request, sharing the pending attempt in `main/daemon-link.js`, got the error of the first try
  anyway. Now `ensureDaemon` waits for a slow start, for the start of the program and for a window alike, and that case is
  not retried. The `hello` timeout is still retried twice: `ensureDaemon` does not wait for it, and a busy daemon may
  answer the next `hello`. This narrowed retry has no test of its own: nothing starts `main.js` against a daemon that does
  not answer `hello`.
- **The scenario that was red** (`restart-race.test.mts`, `divergence: D-014`): the test entry holds every start until
  12 s after the first one. Before the fix: «демон не ответил за 10 с» at 11.8 s. After: the window gets the daemon without
  an error after more than 11 s, three starts, exactly one daemon left; the case where no start serves answers after 30 s.
- **The first line of the daemon** says how long its process lived: «слушаю …, процесс жил N мс» (read when the line is
  written, after the pipe and the key; the scenario checks it is over 5000 ms under the hold) and «канал занят другим
  демоном, выхожу; процесс жил N мс». The quarantine entry of `restart-race` test 1 now names this as its way out. **Test 1
  stays quarantined:** under such a hold the window no longer gets an error, but the test still counts three starts, not
  one.
- **D-014** in the register; the line for the notes in `docs/release-notes/1.1.1.md` (Ukrainian and English; the quoted
  error matches `term.daemonFail` of `uk.json` and `en.json`).

**2. The baseline of Migration 04: `docs/migration-04-baseline.md`, pull request 37 (``dd31aba``).** The code of the draft
(`v1.1.0`, `ee136e5`) staged as channel next in its own worktree; started under the Electron of `node_modules` (the same
binary), hidden, with its own data folder, pipe and APPDATA. Never the stable app: its journals have only its own pid, the
journal of the installed Kermach-Next was not written. Medians, 9 rounds:

| | median | min..max |
|---|---|---|
| start → first window ready, no daemon (the app starts it) | 590 ms | 585..606 |
| start → first window ready, the daemon alive | 563 ms | 558..580 |
| start → the third tab attached in the project window | 1111 ms | 1094..1233 |
| the daemon alone, spawn → «слушаю», file in the disk cache (n = 12) | 191 ms | 181..205 |
| what a start of the daemon costs the app (connected: cold 601 − warm 337) | ≈ 264 ms | |
| the echo of a keystroke, three tabs pouring, next (3 × 40) | 21.4–21.9 ms | p90 30.3–33.1 |
| memory 8 s after the start, the app / the daemon (working set) | 539 / 82 MB | with 3 tabs 828 / 111 MB |

A start with the files not in the disk cache (after a reboot) was not measured. The new script is
`scripts/perf-baseline.cjs`. Two runs were thrown away, both for faults of that script found in their numbers (the tabs of
the earlier rounds piled up: 3, 6, … 27); the document says what they were.

**A finding beside it: `scripts/perf-hops.cjs` had been broken since D-012 (07.12).** It copies the next bundle to
`node_modules/.kermach-perf/hops/`, and the bundle reads the `package.json` one level above its folder; there was none, so
the daemon left with «упал: cannot read package.json» and every run of the script failed. Repaired in pull request 37 (it
puts the commit's `package.json` there); nothing else in it changed.

**3. What is left.** Rostyslav: the days of work with the once-lines of `soak-log.md`, publishing, the check from a 1.0.9
install, the tag ruleset. After publishing: merge 36, then `v1.1.1` when the owners say so. The branches `deps/2026-12-12`
and `kermach-next` (after it, r38-39 §2 (5)).

## 44. Answers r43: 1.1.1 is the first public release (13.12, night)

**1. One pull request (40, `1504980`):** `package.json` 1.1.1; `docs/release-notes/1.1.1.md` made the notes of a first
release from 1.0.9 (the text of `1.1.0.md` plus the D-014 line, Ukrainian and English); the top of `stable-release.md` and
of `soak-log.md` say the first public release is 1.1.1. `soak-log.md` also got the once-lines checked on the 1.1.0 draft on
12.12: a real Codex tab, the window reopened, the stop from the tray and the start after it (tabs resumed their
conversations); the Windows notification was shown by the app and refused by Windows, because the owner has notifications
of `electron.app.Kermach` turned off (as on 11.12 with the old version).

**2. The `v1.1.1` draft.** Rostyslav tagged `v1.1.1` on `1504980`; `release-stable` run 49040876820 is green. The notes
pasted in with `gh release edit --notes-file`, the four lines kept (version 1.1.1, commit
`150498018b1b27a4d36fc99a96019d3c3de1f59c`, NSIS v3.13, SHA-256
`70db1417ba60dcfd0669bdff0f6c4c027ec1aad12965f6a9f8b37bc8a80469d0`); `isDraft` true, `isPrerelease` false,
`Kermach-Setup.exe` there. **The `v1.1.0` draft deleted** (it was a draft, never published); the tags `v1.1.0` (`ee136e5`)
and `v1.1.1` stay.

**3. Branches.** `fix/ensure-wait-30`, `docs/answers-03` and `deps/2026-12-12` deleted on GitHub after checking that none
has a commit outside `main`. The setting «delete head branches on merge» is the owner's command; not run by me.

**4. The live app on 1.1.1 (§1 (4) 1, in part).** The installer of the draft (sha256 checked) run over the running 1.1.0:
the installer stopped the daemon, the new daemon wrote «… процесс жил 528 мс», the Projects window came 977 ms after the
start, no error; a Claude tab ran a turn and its hook came. **Tabs coming back after the update is not checked yet:** the
owner had closed every tab half an hour before, so there was nothing to bring back. To do with tabs open, with sleep/wake.

**5. What is left.** Rostyslav: the update again with tabs open, sleep/wake, a day of work, publishing 1.1.1, the check from
a 1.0.9 install, the tag ruleset, and if he wants it `gh repo edit … --delete-branch-on-merge`. The branch `kermach-next`
(after it, r38-39 §2 (5)).
