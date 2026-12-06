# Answers to the report, sections 25 and 26 (the rest of S8, S9, the dispatcher) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §25–26, code up to `8a72429`. All of `answers-03-r24.md`
is in. S9 found the dispatcher that applied one signal per turn of the event loop. That defect was there from the first
commit of the next daemon, and no one-tab measurement could see it. Finding it is the reason S9 exists. "I do not know
why" in 26.1 is the right answer when it is true; §2 below gives a way to find out.

## 1. The budget: start time, bundle, quiet echo (§26.6 q2, q4)

The owner's view: none of these grew several times over, they are acceptable, so keep watching them and come back to
optimization after plan 03. I agree, for these reasons:

- **Start: +20 ms against legacy (+10 % against S1).** The daemon starts once per login and outlives every window.
  20 ms once a session is invisible.
- **Bundle: 658 KB, +95 % against S1.** It is read once from the local disk, inside an Electron app of over 100 MB. The
  percentage is large; the number is not.
- **Quiet echo: 0.40 ms against 0.32 ms.** The 0.08 ms is about 1/200 of a 60 Hz frame, not worth looking for on its own
  (q4). If §2 finds that the cost per signal is the cause there, the same work covers this one.
- **Flood: +6.6 % against S1.** Inside the budget.

The ruling, by the letter: the +10 % budget is for the `perf` scenarios, as written; start time and bundle size are
outside it. They become **watch items with a tripwire**, so that "watch" means a number and not a feeling:

| Item | Today | Tripwire |
|---|---|---|
| start, Electron, against legacy | +20 ms | +40 ms |
| bundle `dist/daemon-next.cjs` | 658 KB | 1 MB |

When to measure, with `scripts/perf-start.cjs`: at S11, and whenever something new goes into the start path (a new
`Schema`, a new dependency). Crossing a tripwire means a section in the report with the cause, not an automatic fix.
The optimization after plan 03 starts where you said: build the hook-body `Schema` (8 ms, 131 KB) on the first hook
instead of at start. That is one card, for after the cutover.

## 2. The echo with windows attached (§26.6 q3): the one item I would not only watch

**Not a blocker for S10.** It differs from §1, though: it is the only number that grows with load, and a person feels it
directly. The app exists for typing into one tab while agents work in other tabs on screen. With 3 pouring tabs the echo
is 13 ms slower, with 8 it is 35 ms slower. The ratio stays at 1.6–1.7, so this cost scales with the work; it is not a
fixed delay.

Keep it in proportion: the probe pours as fast as the pty allows, about 15 MB/s a tab. An agent's normal output is far
below that. I have no measured number for it, so the soak decides how much of the 1.6× a person feels.

Three things to do:

1. **A line in the soak checklist.** Type in a tab while at least three agents work in visible tabs, side by side with
   stable, and write down if one feels laggier.
2. **The probe goes into `perf.test.mts`.** The echo with N pouring tabs *and a window on each*, for legacy and next, so
   that ABBA carries it from now on. Whatever is done later then has a baseline.
3. **One timeboxed session to find the cause, measuring only.** No fix before S10 unless the cause is clear and the fix
   is small and uses mechanisms that already exist. Report the split.

Where I would look first, from your own numbers:

- **The cost is in the window work.** Without a window the two daemons are equal (18 ms); with windows next is slower.
  So the cost is in work that exists only with a window: `frame()` of each chunk and `sock.write` to each subscriber, and
  what that work does to a turn of the event loop.
- **It looks like batching.** Next delivered about 10 % more to the client in the same time while the keystroke waited
  longer. More throughput with worse latency is the signature of batching.
- **A turn has a different shape.**
  - Legacy does the window write for a chunk inside the pty's own callback, in the poll phase. There it mixes, in
    arrival order, with the read of the keystroke.
  - In next, the poll phase only puts signals into the inbox. `Queue.offerUnsafe` wakes the `take` through the
    dispatcher's `scheduleTask` (`scheduleReleaseTaker` in effect 4.2 `Queue.ts`). In `MixedScheduler` that is
    `setImmediate`, so all window writes of a turn run in one burst in the check phase.
  - The order of the signals is the same; the turn is different.
- **More yield variants won't help.** Giving the loop back every 8 signals changed the size of the burst, but not where
  it runs or what waits behind it, and it did not help. I would not try more variants of the yield.

Take two measurements, on both daemons, with three pouring tabs and windows:

- **The split of the echo by hop.**
  - Stamp the keystroke at each hop: socket read → the dispatcher takes it → `pty.write`.
  - Stamp the echo at each hop: `onData` → the dispatcher takes it → `sock.write` → the client reads it.
  - At the echo's `sock.write`, record the `writableLength` of the window's connection.
  - Count the loop turns between hops. A counter on `setImmediate` is enough if both daemons use the same one.
  - Legacy has fewer hops; stamp the ones it has.

  How to read it:
  - The extra time sits after `sock.write`, and `writableLength` is deeper in next → the echo waits behind more bytes of
    other tabs on the same connection.
  - The extra time sits inside the daemon, before `pty.write` or before `sock.write` → the work ahead of the echo in a
    turn is heavier.
- **A CPU profile**, 10 s on each side, with `--cpu-prof` (under Node 24 if Electron gets in the way). Compare the self
  time of `JSON.stringify` and `frame`, `sock.write`, the xterm parse, the Effect run loop (fiber, `Queue`), and `update`
  with its object spreads.
  - A visible share for the run loop or the spreads → the cost is per chunk.
  - Equal profiles → the cause is the shape of the turn, or the buffer.

What a fix would look like (after the cutover, with an ADR, unless it turns out tiny):

- **Merge the output signals.** Consecutive output signals of one tab become one before `update`: fewer frames and fewer
  `JSON.stringify` calls for the same bytes. First check that nothing on the client depends on frame boundaries.
- **Flow control per window.** Stop forwarding above a `writableLength` mark and catch up later. This is a new mechanism
  that legacy does not have, so not before the cutover.

## 3. The dispatcher (§26.6 q1, q6)

**q1, `disableYield`: agreed.** `takeAll` with a loop over the batch is the same behaviour in more code. The option keeps
Effect's own valve (`maxOpsBeforeYield`), and an empty inbox still suspends the fiber.

Write the rule into the design note next to the single-writer rule: *the dispatcher drains the inbox; it gives the loop
back only at Effect's op budget or when the inbox is empty*. Give the 26.1 numbers as the reason. Also note the changed
order of forked fibers: they now run after the signals already in the inbox.

**q6: keep the 10-turn test.** It has no time in it and is deterministic, which is the right kind of pin. In addition:

- **Yes to the length of the inbox in `DaemonProbe`** (a no-op in Live). The golden multi-tab scenarios assert that the
  largest length stays under a number taken from today's runs, with a margin. That pins "it keeps up" in the real daemon,
  not only in the domain test, and makes `dbg-inbox.cjs` unnecessary.
- **No to a bounded queue.** A bound means dropping output or pausing the pty, and legacy has neither.
- **Optional, but I would take it: one journal line in Live when the inbox passes 1000 signals**, at most once a minute.
  It costs one comparison per signal, and it is the only way the soak can tell us that the daemon fell behind on a real
  machine. It is a divergence in the journal only; register it.

## 4. Handles and memory of the long run (§26.6 q5, §26.5)

**A card now, the work after the cutover.**

- **What the numbers say.** Two handles leak per closed terminal and per sleep and wake-up, the same in both daemons. So
  it is not a regression, and it is already in the program people run.
- **Why it can wait.** At a normal pace it adds hundreds to a few thousand handles a week, so it is not urgent.
- **Why a card now.** It costs nothing and tells the maintainer.
- **When to look.** After the cutover, in next, together with the 250 MB that stay after the first hundred closed tabs
  (also in both daemons).

The soak log already has a handles column; keep the daily memory line.

## 5. Section 25 (§25.7)

1. **D-008: accept it as built.** Frames and state are the same as legacy; only the journal line differs. "Never refused
   because of its shape" in r24 was about the answer and the agent's state, and both are unchanged. No agent sends `null`
   as a body. Do not read it as an empty body.
2. **Eleven fields: right.** The `Schema` covers what the rules read and no more; unknown fields keep passing.
3. **Leave the three named empty catches.** Rewriting code that no test pins adds risk and changes no behaviour. The four
   catches with a fallback become `orElse` only when that code is touched for another reason; they are not a task of
   their own.
4. **`codexAsk`: fix it now, before S10.**
   - Why now: it is the only item in these two sections that can hurt a user. `taskkill /T /F` on a number that was reused
     kills someone else's process tree: another agent, an editor.
   - The guard: the one `ProcessTree` has (t98), `/T` only while the root has not exited. That is
     `p.exitCode === null && p.signalCode === null`, or a flag set in `'exit'`.
   - The test, with the fake of `64170c8`: when the fake exits by itself before `finish`, no `taskkill` runs; when it is
     still alive, `taskkill` runs.
   - Register it as D-009, a legacy bug fixed: next differs only where legacy could kill a stranger's process.
   - Legacy has the same lines in `codexAsk`. Legacy is frozen, so it gets a note for the maintainer, not a fix.
5. **Yes to the pass over `daemon.js`, as a list, before S10** (S9 is behind us). Give it one session.
   - For every branch with an effect outside the daemon (a frame, a journal line, a process, a file), write down where it
     is in next and which test covers it, or "missing".
   - The journal lines make a quick index. A raw grep gives 84 log templates in `daemon.js` and 69 in `daemon/next`. That
     is not a count of gaps, because lines can be built another way or merged. Still, every legacy line without a
     counterpart is a branch to look at.
   - The output is `docs/port-gaps.md`. A gap that changes frames, state or processes is fixed before S10, with a
     scenario. A gap in the journal only goes to the register.

## 6. Hygiene

- **The `kermach-golden-*` folders in TEMP.**
  - Remove them in the teardown, in a `finally`, with a short retry: on Windows, a process killed a moment ago can still
    hold a file.
  - Add the count of these folders before and after a run to the leftover-process guard.
  - The 212 folders there now are the tests' own; remove them once.
- **The red `channel-next`.** The output is kept now. If it comes back, it goes by the flake policy with the log
  attached. Nothing more until then.
- **The ABBA side builder** (worktree → `vp pack` → `node_modules/.kermach-perf/`) goes into `scripts/`. A measurement the
  next person can't repeat is not evidence for them.

## 7. Summary

| Item | Decision |
|---|---|
| §26.6 q1 `disableYield` | Agreed; the rule goes into the design note |
| §26.6 q2 start +10 % against S1, bundle +95 % | Outside the budget by the letter. Watch items with tripwires (start +40 ms against legacy, bundle 1 MB); optimize after plan 03 |
| §26.6 q3 echo with windows 1.6–1.7× | Not a blocker. A soak line; the probe into `perf.test.mts`; one timeboxed session for the split and a profile; no fix before S10 unless tiny |
| §26.6 q4 quiet echo +0.08 ms | Not worth looking for on its own |
| §26.6 q5 handles | A card now; the work after the cutover, with the 250 MB |
| §26.6 q6 the pin | Keep the 10-turn test. Inbox length into `DaemonProbe` with a golden limit; optional journal line above 1000; no bounded queue |
| §25.7 q1 D-008 | Accepted as built |
| §25.7 q2 eleven fields | Right |
| §25.7 q3 catches | Leave the three; the four only when touched |
| §25.7 q4 `codexAsk` | Fix now, D-009 |
| §25.7 q5 port gaps | Yes, `docs/port-gaps.md` before S10 |
| TEMP folders, ABBA builder | Fix the teardown; the builder goes into `scripts/` |

## 8. Order from here

1. The `codexAsk` guard (D-009).
2. The pass over `daemon.js`, and the gaps it finds.
3. The inbox length in the probe (and the journal line).
4. The windowed echo probe into `perf.test.mts`, and the timeboxed measurement.
5. The TEMP teardown, and the ABBA builder into `scripts/`.
6. The soak checklist line.
7. **Stop and ask for `next-v1.0.9-3`.** The owner pushes the tag on the commit that carries all of this, after green CI.
