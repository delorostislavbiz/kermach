# Answers to the S2 design note (plan 03) — 04.12.2026

From the project owner. Applies to `docs/daemon-core-design.md` (commit `fd679d0`) and the "Open" part of the
"Current state" in `docs/migration-02-report.md`.

**Decision: the design is approved, with the changes below.** Update the note with A–G (no second approval needed
unless a change grows the scope), then start S3 in the order of note §10 (S7 before S6).

## Answers to note §11

1. **Attach behind the `Screen` adapter — approved**, with two conditions that the note doesn't yet state:
   - **Order per client.** A client must get a tab's `data` and that tab's events in the order they happened: all output
     before `exit`, and the output that contained a title before the `state`/`updated` event derived from it. Legacy does this
     because `onData` writes `data` straight into the same socket that later receives `exit`. In the note, the pump forwards
     `data` through a `PubSub` and a forwarding fiber, while events come from the dispatcher — two paths, which can reorder.
     Use **one outbound queue per client socket**, fed synchronously by the pump (`data`) and by the interpreter (events).
     Keep a `PubSub` only if a tab's events go through the same path.
   - **No loss, no limit.** Like legacy socket buffering: never drop or slide terminal data. A stalled client growing memory
     is legacy behaviour; record it, don't change it here.
   - New golden scenario: an output burst followed immediately by exit → every `data` frame arrives before `exit`; an output
     chunk holding a title arrives before its `state` event.
2. **`ScreenLooked` as a signal — approved, with a change.** Reading the xterm buffer is synchronous, so the interpreter
   runs `LookScreen` **in the same dispatcher turn** and gives `ScreenLooked` back immediately, before the next queued signal
   (a continuation, not a new queue entry). That gives the same freshness as legacy and keeps `update` pure. Rule: any
   decision that **writes to the pty** because of screen content (warm text and Enter, held input on wake) uses rows read
   in that same turn.
3. **S7 before S6 — approved.**
4. **Effect 4.2.0 — approved** (done). Measure again on 4.2.0 in S9. "Stable modules only" means stable in 4.2's docs.
5. **No runtime `Schema` for incoming commands — approved.** The lenient reader `core/command.ts` stays; strict input
   belongs to protocol v2. Runtime `Schema` only for hook bodies and `sessions.json` (S8).

## Changes to make in the note before S3

- **A. Shutdown is missing.** Add a section: shutdown is an explicit program started by `update`
  (`ClientLine(shutdown)`, tray stop, idle `Tick`) that keeps the order of the contract — close the pipe first, persist
  descriptions before killing, terminate a tab only after its pid is known (t1013: the `Pty` release waits for the pid,
  with a time limit), exit only after the tree kills ended, overall cap. Closing the daemon Scope is a safety net, not the
  order (plan 02 rule: don't rely on finalizer order). Say what `phase: 'stopping'` changes in `update`.
- **B. A bug must not stop the dispatcher.** "`update` is total" is the aim, but a defect in `update` or in a command
  would end the single dispatcher fiber, and the daemon would hang with every tab in it. Catch defects per signal: log
  `необработанная ошибка: …` as legacy does after start (t116), keep the previous model, go on; before start, `упал: …`
  and exit as today. Add a domain test with an injected throwing step: the daemon keeps answering.
- **C. What stays on the hot path.**
  - The DA1 answer changes the output **before** it reaches the screen and the clients (`answerDa1` in legacy `onData`).
    The stripping stays in the pump, synchronously; only the reply to the pty may be a command.
  - Output activity (`outAt`, `dataAt`: used by sleep, warm and the Codex busy line) becomes a **coalesced** signal
    (`OutputSeen { sid, at }`, at most one per tab per dispatcher turn or per short interval), not one signal per chunk.
    Add it to the signal table.
- **D. Timers have one source of truth.** `Tab.timers` in the model and the keys of the tab's `FiberMap` must agree:
  `TimerFired` removes the name, `CancelTimer` removes it, domain tests assert they're equal after every step. For each of
  the named timers, say whether it belongs to the tab or to the current pty generation (cancelled when sleep/wake swaps the pty).
- **E. Domain tests vs xterm's own timers.** The headless xterm parses writes on its own scheduling, which `TestClock`
  doesn't control. Give the test `Screen` a `settle()` (await the write callback) and use it in domain tests after feeding
  output; otherwise these tests will be flaky.
- **F. One way to run.** Pick either `Layer.launch(DaemonLive)` run by the Node runtime, or a `ManagedRuntime` — not both.
- **G. Budget measured fairly.** Median of at least 5 runs per number, same machine, on 4.2.0; report the spread.
  A number over budget in one run is not a failure; over budget in the median is.

## "Open" items of the report

- **Nightly repeat:** don't add workflow files to `main`. Instead, `release-win` runs the scenarios a second time after the
  first pass (every soak build gets repeat evidence), and a push of a tag `repeat-*` starts the same repeat on demand
  (tag pushes start workflows from any branch). No scheduled job.
- **Soak build:** the first soak day ran from the source tree. Create and push the tag `next-v1.0.9-2` from the S1 commit
  once CI is green, so the soak covers the installed app (install, update over a running daemon, shortcuts, tray). Keep
  the daily memory lines in `docs/soak-log.md`, and add the build tag to each line.
