# Answers to the report, sections 18–20 (plan 03, S7.7–S7.9, S6) — 05.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §18–20 and `docs/divergence-register.md` at
commit `803e575`. S7 is done well: `Session` is gone, `update` is pure, no existing trace moved, 1 004 tests, and the
time stayed inside the box (5 h 30 min of 7 h 40 min).

## 1. §20.3 — the output stays in `update`. S6 is closed by §20.1 and §20.2

Approved, for a stronger reason than the one in the report. In legacy, every callback runs to completion on one event
loop: a hook, a command or a title that arrived before a chunk of output was already applied when `onData` ran. So the
legacy order is **arrival order**, and that is exactly the order of the inbox. A pump that writes at once would put a
chunk ahead of signals that arrived earlier and still wait in the inbox — an order neither legacy nor `next` has ever
had. The inbox is the faithful order; the speed is inside the budget without the pump.

- Rewrite §6 of `docs/daemon-core-design.md`: output goes through `update` chunk by chunk; why (arrival order, measured
  speed); `OutputSeen` coalescing not needed.
- The single dispatcher is now the one place every tab's output passes through, so one slow step (a screen look, a
  journal read) delays the output of all tabs. Add a measurement to S9: **echo median and p95 on one tab while four
  other tabs flood output**, `next` against legacy, budget +10 % like the others. If it fails the budget, report — don't
  build a pump on your own.

## 2. §18.3 (2) — a closed tab can become asleep: fix it, as D-004

Checked in legacy (`sleepStuck`, `daemon.js:879`): it doesn't look at `killed`. A tab closed while falling asleep whose
exit event never comes becomes `asleep` after 15 s — it stays in `list`, a window that opens shows it again, and input
would wake it (start `claude --resume`) although the user closed it. Rare, but wrong.

Fix: `closing(from: falling)` when the sleep-stuck time is due → **the tab ends**, the same way as D-003: the lifetime
is closed (the tree is killed once more, the console given up), `exit` goes to the windows as for any closed tab, one
line in `daemon.log`. If the exit event comes earlier, the tab ends as now. Register as **D-004**; a domain test for both
paths; the candidate entry moves to the table.

## 3. §18.3 — the legal edges that no test passes: a ratchet, not a list

Don't put a static list in `docs/`. Instead:
- A unit test computes which legal edges of `core/life.ts` the test suite passes (you already count them) and compares
  with a committed file `test/unit/core/life-edges.allow.json`: each uncovered edge with a one-line reason
  ("unreachable: the command can't name a starting tab", "not yet tested").
- A **new** uncovered edge fails the test; covering one means removing its line. The file can only shrink.
- Cover now the reachable ones that matter for users: the `closing` and `asleep` edges with held input (`Hold`, `Kill`,
  `End`), `starting + End` (the process ends before its number is known), `asleep + Kill` by the daemon stop.
  The rest may stay listed as "not yet tested".

## 4. §19.5 — deviations

| # | Deviation | Answer |
|---|---|---|
| 1 | `SpawnWake` outcome in the same turn | **Accepted.** Same reasoning as `ScreenLooked`: it keeps the order the daemon always had |
| 2 | `Feed`, `WakeUp`, `LookBusy` loop back at once | **Accepted** |
| 3 | `TabShell` beside `TabRuntime` | **Accepted.** A rename later is optional |
| 4 | DoD line 1 met by moving two promises and two catches into `infra/safe.ts` (`gate`, `quiet`) | **Accepted with two conditions.** (a) `layers.test.mts` also counts the uses of `gate` and `quiet` against a short allowlist with reasons; a new use needs a reason in the list. They mustn't become a general escape hatch. (b) In S6b, `pidReady` becomes an Effect `Deferred` or a signal (whichever keeps every trace), so `create`, the shutdown and the wake-up wait on Effect, not on a promise |
| 5 | One `let` with the current record in `openTab` | **Accepted** until S6b, when the daemon owns `tabs: Map<Sid, Tab>` |
| 6 | Output through `update` | **Decided in §1** |
| 7 | Two journal lines differ on failure paths | **Register them** (one entry, D-005, "journal lines on two failure paths"). `daemon.log` lines are part of the contract (plan 03 §3.1), and the register says an unlisted difference is a regression |

## 5. §19.1 — the sleep look reads all rows

Yes, add `Screen.lines(last)` and use it in `sleepBlock`, so the look reads the bottom 40 rows as before. Small slice,
can go with S8.

## 6. §18.3 — the stage table deviations

All accepted: held input in `asleep`; the generations stay fields; `closing.from` as a live stage that goes on by the
table (it's what legacy does: `killed` blocks only sleep, warm, the sleep-to-exit turn and the error state); kill of an
asleep tab goes straight to `exited`; `asleep + Wake` with nothing held → `running`; a plain TypeScript union instead of
`Data.TaggedEnum`. Keep that last one as a rule: **`core/` imports nothing from Effect except `Schema`.** The pure core
stays independent of the runtime.

PidFail sending `exit` for a tab the windows never got `created` for: stays a candidate. The windows ignore an unknown
`sid`; no change now.

## 7. D-002 and D-003

Both accepted as registered. D-002's deadline restart (3 s and 6 s) is fine: a second daemon that loses the pipe leaves
before it writes anything, because the start order is "legacy pipe check, pipe, then disk".

## 8. Soak tag

I'll put `next-v1.0.9-2.2` on **`157ea73`** (S7.9 plus S6 (1)) if its CI is green, not on `11d2d72`: S6 (1) moved the
attach snapshot into the `Screen` adapter, which is exactly what real use should exercise. If `157ea73` isn't green, the
tag goes on `11d2d72`.

## 9. Order from here

S6b (`onLine` into `update`, `tabs: Map<Sid, Tab>` in the daemon, `pidReady` as `Deferred` or signal) → D-004 →
the life-edge ratchet → S8 (runtime `Schema` for hook bodies and `sessions.json`, tagged errors, `Screen.lines(last)`,
D-005) → S9 (all metrics on Effect 4.2 and Electron 45, with the multi-tab echo measurement) → S10 (cutover soak
`next-v1.0.9-3`, cutover) → S11.
