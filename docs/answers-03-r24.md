# Answers to the report, section 24 (plan 03, D-007, limits, ratchet, S8 (1)) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §24 at commit `79f1666`. All of `answers-03-r23.md`
is in. The mutation runner in the repository with a self-test that proves BROKEN is never GREEN, and the leak that
D-007 closed on the way (a closed client kept by tabs that were over), are worth more than the items that asked for them.

## 1. §24.4 — `End` from a stage that cannot get it: keep it as you built it, and write the rule down

Right call. An exit event is a **fact from the operating system**, not a decision: the process is gone whatever the table
says. The table may refuse decisions; it can't refuse facts. So: a defect line (it shows a bug in our model) **and** the
tab is over (it shows the truth to the windows).

Write it into the design note (§7a, next to the single-writer rule) as a principle: *facts from outside — exit, pid, the
end of a write — are never refused by the life table; an impossible one is a defect line and is still applied.*
`End` is the only such edge today; a future one follows the same rule.

## 2. §24.6 — `starting + Rest` with nothing left: out of the table

Yes. `Rest` is a late timer of an earlier wake-up, and `starting` is the first stage of a tab: no wake-up can come
before it, since a wake-up goes `asleep → waking → running` and never back. Remove it with the line of code that makes it
impossible, as for the other 16. `Rest` is a timer of ours, not a fact from outside, so §1 doesn't apply to it.

## 3. §24.7 — S8: two adjustments from your findings

**`sessions.json` is written, not read, by the daemon.** So the Schema there describes the document the daemon produces:
- One function builds the document through the Schema (`encode`), the only place that does. Tests validate it strictly
  against the recorded legacy documents (as `crooked-create.json` already does for single entries).
- At run time: if encoding fails, write the defect line and **write the document anyway** in the legacy form. A user's
  tab list is never lost because of our schema.
- Name the Schema so the main process can import it in Migration 04: it's the first piece of the shared IPC/file contract
  of `notes-migration-04-05.md` §3.2.

**Hook bodies: record first, then decode.** Same method as the commands in §13: before touching the reading, record what
the legacy daemon does with crooked hook bodies (each of the four fields missing, of the wrong type, `null`; extra fields;
a body that isn't JSON — that one already has its journal line). Then decode leniently with `Schema` so that every recorded
answer and state is the same. A hook is never refused because of its shape.

**Tagged errors** map to the existing journal lines and wire strings; no new wording (the journal is part of the contract,
plan 03 §3.1).

## 4. Accepted as reported

| Item | Decision |
|---|---|
| §24.1 `scripts/mutate.cjs` with the test-count check and `mutate.selftest.cjs` | Accepted |
| §24.2 D-007; `attach` answered «подписка отменена» when the tab ends first; the second `CloseScreen` gone | Accepted |
| §24.2 two mutations not run (invisible order within one step, the late `End` to the record) | Accepted |
| §24.2 scenarios for `ccd923e` run on `9ef0de2`, which contains it | Accepted |
| §24.3 the D-003 limit for a tab without a console; `rule(name, broken)` in the probe; D-004 covered by `closed` | Accepted |
| §24.4 16 edges out of the table, 10 listed with reasons | Accepted |
| §24.5 6 workers instead of 16 on the development machine | Accepted |

## 5. Where plan 03 stands

Done: S0–S7, S6, S6b, D-001…D-007, S8 (1). Left: the rest of S8 (§3 here), S9 (ABBA with a control, multi-tab echo, the
long open/close and sleep/wake run, start time and bundle size on Effect 4.2 and Electron 45), S10 (cutover soak on
`next-v1.0.9-3`, then the cutover), S11 (report, ADRs, architecture).

**Before S10 the executor stops and asks for the tag**, as the plan says: the owner pushes `next-v1.0.9-3`. The
`2.x` soak tags are optional; the owner may skip straight to `-3`.

## 6. Order from here

`starting + Rest` out of the table, and the §1 principle into the design note → S8 (`sessions.json` encode, hook
recording then lenient decode, tagged errors) → S9 → stop for the S10 tag.
