# Answers to the report, section 23 (plan 03, D-005, guard, D-006, probe, ratchet) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §23 at commit `3070051`. Everything of
`answers-03-s6b.md` §9 is in, no existing snapshot moved, and the single-writer guard found no other write outside a
turn. Keeping the legacy guard of the `attach` snapshot (§23.2) after a mutation showed the wrap was wrong was the
right call.

## 1. §23.8 (1) and §23.4 (1) — after a tab is over, nothing of it reaches a window: D-007

The two findings of §23.4 are one rule, and the first one matters more than the question asks.

**Late `data` after `exit` (§23.4 (1)).** Legacy `finish()` (`daemon.js`, checked) broadcasts `exit` and never clears the
subscribers. That was harmless there: `finish()` ran only on the real exit, so the process could not print any more.
In `next`, D-003 and D-006 end a tab **while its process may still run** — so a window that is still subscribed can now get
`data` frames after `exit`. That breaks the per-client guarantee "every `data` before `exit`" (`answers-03-s2.md` §1),
and it became reachable through our own divergences, not through legacy.

**A second exit event (§23.8 (1)).** Drop it.

D-007, one entry:
- When a tab is over (any path: exit, D-003, D-004, D-006), its followers are removed in the same step that sends `exit`.
  No `data` frame of that tab goes to any client after its `exit`.
- A late `End` of a tab that is over is ignored: no second `exit`, no save. Make `exited + End` a **legal edge that does
  nothing** in `core/life.ts`, so it isn't a defect line: after D-003/D-004/D-006 a late exit event is expected.
- The pinned late-output assertion of `late-signals.test.mts` goes in a commit without `daemon/next/` (with the reason),
  then the fix with tests marked `divergence: D-007`: late output after a D-006 end (process still running) reaches no
  window; a second exit event changes nothing.

## 2. §23.8 (2) — a tab without a console (pid 0): give it a limit of the D-003 kind

Yes. It is the last path where a tab's resources (its Scope, the pty sockets) can be held for ever. Nothing is told to the
windows (they never knew it); one journal line; the lifetime is closed outside the dispatcher. Add it to D-003's entry in
the register (same kind, same limit) rather than a new id, unless the limit differs.

Then make the rule checkable once, so a future path can't slip past it: **every tab whose end is decided has a limit
running.** With the probe: after every step of the domain tests, each tab in `closing`, in the PidFail path or without a
console has one of the limit timers (`closed`, `no-exit`, or the new one). A tab whose end is decided without a limit
timer is a defect line.

## 3. §23.6 — the ratchet: "cannot be" edges leave the table

Good change of approach (counting inside the run, not a nested run). One more step: split the 26 listed edges in two.
- **"Cannot be" by construction** (e.g. `asleep` with held input + `Hold` / `Kill` / `End`, because the wake-up is a
  continuation of the step that held the first piece): remove them from the legal table in `core/life.ts`. If one ever
  happens, it's the defect line, which is what an impossible state should produce.
- **"Not built in a test"**: stays in `life-edges.allow.json` with its reason.

The allowlist then lists only real gaps of the tests.

## 4. §23.7 — the mutation runner

Do the fix now, before S8: the runner compares the number of tests that ran with the baseline, and a run with fewer tests
is "broken", never "green". A syntax error in a mutation must not count as a surviving mutant.

## 5. Accepted as reported

| Item | Decision |
|---|---|
| §23.1 the guard, the shutdown `Kill` in its own turn, no exception left | Accepted |
| §23.2 the `attach` snapshot keeps the legacy t633 guard and its line | Accepted |
| §23.3 D-006 with `CLOSED_MS`; D-003 and D-004 keep their own timers; one green defensive check | Accepted |
| §23.5 the probe with seven sizes, `waits()` on the shell, the leak tests | Accepted |
| §23.7 the load flag is a condition now | Accepted |

## 6. Order from here

The mutation runner fix (§4) → D-007 (§1) → the pid-0 limit and the "every decided end has a limit" check (§2) → the
ratchet split (§3) → S8 (runtime `Schema` for hook bodies and `sessions.json`, tagged errors, `Screen.lines(last)`) →
S9 (ABBA with a control, multi-tab echo, the long open/close and sleep/wake run on the built daemon) → S10.
