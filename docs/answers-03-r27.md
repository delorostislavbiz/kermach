# Answers to the report, section 27 (the answers applied; the cause of the echo) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §27 at `a83d0a6`. All of `answers-03-r26.md` is in.

The split by hop found the cause, and it was not where either of my two readings in r26 put it:

- `writableLength` was the same in both daemons, so the echo was not waiting behind more bytes;
- the CPU profiles were close, so the work per chunk is not the difference either;
- the whole difference is in one hop, `sock.write` → the client reads the frame: about 9 ms, which is one extra turn of
  the event loop.

That matches the third lead of r26 §2, the shape of a turn. The experiment brought the echo back to legacy's numbers.
Not committing it because it turns a check red was the right call.

## 1. The scheduler (§27.9 q1): take it before S10, under the conditions below

**Why before S10 and not after.** The soak has to run what will ship. Changing the scheduler after the soak changes
when every fiber runs, and that would need another soak. So the real choice is "now" or "after the cutover". The cause
is found, the fix is one line on a mechanism Effect ships, and the split plus the experiment match legacy's numbers. So
take it now. If a gate below goes red for a reason tied to this change, drop the change, and the 1.6× goes to the soak
as r26 §2 says.

"No more variants of the yield" in r26 was about where the loop gives the event loop back. This change is about where
the loop wakes up, which is the cause the split found. The two don't contradict each other.

Conditions, in this order:

1. **No fiber runs outside the scheduler.** The three `Effect.runFork` calls inside Effect code (`Daemon.ts` 125 and
   450, `domain/TabRuntime.ts` 88) are the `runEffectInsideEffect` hints. They start root fibers with the default
   services, so they would run on the default `setImmediate` scheduler while everything else runs on microtasks: two
   regimes in one daemon. Make them `run*With` the program's services first, in a commit of their own.
2. **The harness runs the same scheduler as `main.ts`.** Export one value and use it in both places. TestClock takes its
   mode from the scheduler under it.
   - The order follows the snapshot rule. First the harness commit, with no `daemon/next/` in it: any trace snapshot that
     moves changes in that commit, with each changed line explained. Then the line in `main.ts`.
   - If the harness's counting of turns cannot work on microtasks, say so. The scenarios and the long run are then the
     evidence.
3. **Rewrite the rule in §7a.** The dispatcher is woken by a microtask after the callback that posted the signal, drains
   the inbox, and gives the event loop back when the inbox is empty. The op budget no longer gives the event loop back.
   That creates one new failure mode: a fiber that loops without waiting, or a signal whose handling posts another
   signal into the same drain, now hangs the daemon instead of making a busy loop. Two checks guard against it:
   - **A list of loops.** `layers.test.mts` lists every Effect loop in `daemon/next` (`forever`, `repeat`, `whileLoop`,
     `loop`, `iterate`, `schedule`) with what it waits on. These are the four you read: `Daemon.ts` 235, 245 and 724,
     and `TabRuntime.ts` 77. A new loop fails the test until its wait is named.
   - **A drain limit.** In the harness, a single drain that applies more than a set number of signals (say 10 000) is a
     defect line.
4. **The inbox scenario.**
   - The lower bound `peak > 0` goes. In its place, check that the probe wrote its file (so it is wired) and that the
     client received the poured output (so the load was there). The upper bound stays.
   - The domain test shows that the probe counts: there the harness posts 300 signals in one turn.
   - This does not bend a check to fit the code. The check said "there is a queue", and the fix removes the queue on
     purpose.
5. **D-010 stays** as a safety net. With the fix it should never fire.
6. **Add a paragraph to ADR 0003.** It records that the daemon runs on Effect's `MixedScheduler('sync')`, why (the split
   of 27.4), and the rule of item 3.

**Gates before the stop:**

- the scenarios twice, in Node and in Electron, plus the ported checks and the leftover guard;
- the long run (`GOLDEN_LONG=1`), with handles and memory compared with §26.4;
- ABBA against the daemon of `a83d0a6` (built with `perf-side.cjs`) with a control: the flood, the quiet echo, the echo
  with tabs pouring with and without windows, and memory;
- the start time.

**What the fix predicts**, so the numbers can say whether the cause is right:

- the echo with windows is about the same as legacy, around 22 ms;
- the inbox peak is 0 in the scenario;
- the quiet echo moves toward legacy's 0.32 ms. If it does not, the 0.08 ms has another cause: report it, but don't
  chase it;
- throughput with windows may drop back toward legacy, because the batching goes away. That is fine inside the budget;
  report it.

**Commit the split's timing marks as a script.** Build it the way `perf-side.cjs` does, in a worktree, and never patch
the working tree. The scheduler change rests on that split, so the next person should be able to run it again.

## 2. `unhandledRejection` (§27.9 q2): check first

Node has run with `--unhandled-rejections=throw` since version 15. When there is no `unhandledRejection` listener, an
unhandled rejection is raised as an uncaught exception. It then goes to the `uncaughtException` handler, which is the
one at `main.ts` 87 that writes «необработанная ошибка: …». Legacy has the same handler (`daemon.js` 2559) and no
`unhandledRejection` listener either. So both daemons should already log such a rejection and carry on.

Check it rather than assume it. Use a test on the built daemon under Electron-as-Node, with a fault injector that rejects
a promise once: the line must be in the journal, and the daemon must still answer.

- **If it holds:** add no handler, because it would be a second path to the same line.
- **If it does not:** add the handler with the same line, in its own commit, before the scheduler change.

## 3. The 20 journal lines that no test names (§27.9 q3): triage them, not a test each

They had no test in legacy either, and the index found nothing missing. Before S10:

1. **Shorten the list.** Remove the lines that a test already matches through a pattern.
2. **Check what each remaining branch does besides the line.** If it also sends a frame, changes state, or touches a
   process or a file, it gets a test before S10. I expect only a few.
3. **List the journal-only branches.** They go into `docs/port-gaps.md` as "not pinned". They do not go into the
   divergence register, which is for intended differences.

## 4. The `tsgo` hints (§27.9 q4): fix all three kinds; they are small

- **`runEffectInsideEffect` (3):** this is item 1 of §1, and it comes first.
- **`tryCatchInEffectGen` (2):** read each one.
  - A `try` around a `yield*` is a bug: an Effect failure is not thrown into the generator, so the `catch` never sees
    it. Fix it with Effect's error handling, and add a test.
  - A `try` around plain synchronous code becomes `Effect.try`, or stays as it is with the reason written down.
- **`schemaNumber` (10):** switch to `Schema.Finite`.
  - JSON cannot carry NaN or Infinity, so `Finite` is the truthful contract. These schemas also become the shared IPC
    contract of Migration 04.
  - `sessionsFile` encodes at run time. With `Finite`, a NaN gives the defect line, and the document is still written in
    the legacy form, byte for byte the same.
  - Check against the recorded documents first (`crooked-create.json`). If legacy writes `null` for a field because of a
    NaN, that field stays `Number`, with the reason in the test.
- **Make CI enforce them.** When a kind of hint is at zero, raise it to `error` in the plugin's `diagnosticSeverity`.
  Plant one violation once to see `pnpm typecheck` go red. If the patched compiler does not report it there, run
  `effect-tsgo diagnostics` as a CI step instead.
- **`minimumReleaseAgeExclude`** lists the 0.74.2 binaries by exact version, which is fine. Drop the entries when that
  version is older than the limit.

## 5. The rest of §27

- **§27.2, the two pipe gaps:** right fixes. The shipped build is Windows-only (`release-win`), so a run on macOS or
  Linux is not a gate for S10. It stays under "not clean" until someone runs it.
- **§27.3, the limit of 300 against a peak of 11–15:** fine. With the fix it no longer matters.
- **§27.5 and §27.6:** as asked. The 122 folders before and after the run are good evidence that the cleanup now works.
- **§27.7:** noted. The patch without `--oxlint` is fine.

## 6. Summary

| Item | Decision |
|---|---|
| §27.9 q1 the scheduler | Take it before S10, under the conditions and gates of §1. If a gate goes red for a reason tied to the change, drop it; the 1.6× goes to the soak |
| §27.9 q2 `unhandledRejection` | Test first that the built daemon logs the rejection and survives it; add the handler only if it does not |
| §27.9 q3 20 journal lines | Triage. Branches with effects beyond the journal get tests before S10; the rest are listed as "not pinned" in `port-gaps.md` |
| §27.9 q4 `tsgo` hints | All three kinds; `runEffectInsideEffect` first. Raise each kind to `error` once it is at zero |
| The split's marks | Committed as a worktree script |

## 7. Order from here

1. The `unhandledRejection` check (add the handler only if needed).
2. `runEffectInsideEffect` ×3 → `run*With` the program's services.
3. `tryCatchInEffectGen` and `schemaNumber`; raise the kinds that reach zero to `error`.
4. The harness on the shared scheduler (any trace snapshot that moves changes in that commit, with reasons). Then the line
   in `main.ts`; §7a; ADR 0003; the list of loops; the drain limit; the bounds of the inbox scenario.
5. The gates, ABBA and the start time; check the predictions; commit the split script. If something goes red for a
   reason tied to the scheduler, drop that part, report it, and the 1.6× goes to the soak.
6. The 20 journal lines, triaged.
7. Report §28, then **stop and ask for `next-v1.0.9-3`**. The owner pushes the tag after green CI.
