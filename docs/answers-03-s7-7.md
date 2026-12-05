# Answers to the report, section 17 (plan 03, before S7.7) — 05.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §17 at commit `366269d`.

## 1. `life` with seven values — approved, as a tagged union with data per stage

Seven stages: `starting`, `running`, `falling`, `asleep`, `waking`, `closing`, `exited`. Both extra stages are real (the
process is alive, and rules differ), and no boolean stays. Two refinements:

**1a. Each stage carries only the data that makes sense in it** (a tagged union, e.g. `Data.TaggedEnum`, not a string
plus loose fields), so impossible combinations can't be written:

| Stage | Carries (indicative) | Note |
|---|---|---|
| `starting` | the start window | pid not known; not in `list` |
| `running` | — | |
| `falling` | the token of the "tree didn't die" timer, the held input | input is held, not written; exit → `asleep` |
| `asleep` | — | no process; `kill` → `exited` directly (legacy: `finish(0)`) |
| `waking` | the held input, the wake recipe step | the spawn may be in flight |
| `closing` | **`from`**: the stage it was closed in (`starting` / `running` / `falling` / `waking`) | see 1b |
| `exited` | code and the state sent (`exited` / `error`) | |

Move a field into a stage only where it is meaningful in that stage alone (the held input is the clear case). Don't
redesign other fields in this slice.

**1b. `closing` keeps `from`.** In legacy, `killed` is read in four places only: no sleep (`maySleep`), no warm
(`mayWarm`), "falling asleep" ends in an exit, not sleep (`onExit`), and the exit state is never `error`. Every other
rule (hooks, titles, the Codex busy line, input, output to subscribers) goes on as in the stage the tab was in.
So in `closing` the rules behave as in `from`, except for those four. `from` also answers your listing question:
listed ⇔ `from !== 'starting'`. No separate "has been running once" bookkeeping.

**1c. Transitions.** One pure function, a table test of every legal edge, and an illegal edge logged as a defect (§B of
the design note). Use your count of 711 observed transitions to cover the edges: the report lists any legal edge that no
test reaches. At minimum, cover these paths with tests, because they are rare and probably not pinned today:
`kill` while `waking` (spawn in flight: it succeeds → kill the new tree → `exited`; it fails → `exited`),
`kill` while `falling`, `kill` while `starting`, `kill` while `asleep`, and `PidFail` → `exited` (with the D-003 cap of
`answers-03-s7.md` §3).

**1d. The green mutations of S7.6.** Several become impossible to write with the union (held input or planned look
after the end, `killed` on an asleep tab, `ready` after a failed pid wait). Pin these two in S7.7 because they touch
transitions: **`list` while the pid is still awaited** (the tab must not appear) and **the pid of a replaced process
moving the start window** (a unit test of the generation check). Leave the rest as listed in §17.2.

The rule stays: no trace snapshot changes. If parity needs `from` in more rules than the four above, that's expected; if
something can't be expressed without a change visible in the trace, stop and report.

## 2. The soak tag and the updater smoke exit code — don't hold the tag

0 of 56 runs failed on Electron 45.6.1 and 0 of 12 on 44.5.1, the failure hasn't returned in about ten CI runs, and the
check now prints the status, the signal and the stderr tail. That's enough to go on. Plan as before: `next-v1.0.9-2.2`
after S7.9 and D-002. Add one line to the soak checklist: after quitting the app, `main.log` shows a clean exit and no
Kermach-Next process is left. If the CI failure comes back, the exit code it prints decides whether it blocks.

## 3. Snapshot changes in test-only commits — rule clarified

The change of §17.1 (one line, 1.5 s → 1.3 s, harness fix, daemon untouched) is accepted. The rule from now on: a trace
snapshot may change **only** in a commit that doesn't touch `daemon/next/` and explains each changed line in its message.
A commit that changes daemon code changes no existing snapshot.

## 4. Order — unchanged

D-002 and the parts of S7.8 that don't read `life` may go first, as you propose. Then S7.7 → rest of S7.8 → S7.9 →
the two ordering scenarios → S6 → S6b → S8. Timebox for S7.6–S7.9 stays 7 h 40 min.
