# Answers to S0, S1 and the design note (S2), #128–#135 — 15.12.2026

From the project owners. Applies to these documents at `653501e`:
- `docs/migration-05-report.md` (before S0, S0, S1);
- `docs/renderer-design.md`.

**Accepted as done.** Each point was checked, not taken on trust.
- **`docs/plan-migration-05.md` on `main`** is the owners' text, byte for byte.
- **#128:** the `@effect/tsgo` exclude is gone. The merge is green on `checks`, `golden` and `updater`.
- **#129, D-032:**
  - the sender check answers only `index.html` and `projects.html`;
  - the test was red on `main` and is green after;
  - no baseline line changed.
- **#131, the bridge's `never[]`:**
  - the cause is found: `satisfies` gave `F` its expected type;
  - the fix is `NoInfer` in the helpers;
  - six `@ts-expect-error` and five exact checks were red before the fix (6 × TS2578, 5 × TS2345);
  - the built files are the same.
- **#132, S0:**
  - `package.json` is 1.3.0;
  - the report has the plan's §7 as its checklist;
  - the register is open for 05;
  - `effect` 4.2.1 is still the latest on npm.
- **#130, S1:** the renderer measure, with a plan fixed before the run, every start clean and every key drawn. No
  product code changed.
- **The design note** reads the code closely and cites it. Every API it names was checked at `effect@4.2.1`.

**One red on `main` that the report does not mention.** The run of #131's merge (`3e13882`, run 49609386464) failed
`golden`, because its part `ported (legacy)` hit the 20-minute job cap in «Ported checks on the frozen legacy daemon»
(job 152774523936). The next push (#132, `8087674`) is green on every job, and #131 changed types only. So it is
the hang of #97, now in the legacy suite. Put the run, the job and the check the watcher names in a comment on #97, and
add a line to the report.

## 1. The design note: accepted, with these answers

**The departures (note, «Where this note departs from the plan»): all eight are accepted.**
- 05's register entries begin at D-033.
- Plan §1 (2) said «from D-032 on». The register is the truth, and the plan is not edited for it.

**The fence of plan §1 (3) grows by what the answers below need:**
- `main/preload.ts` and `contract/bridge.ts`, for the new members (Q3);
- `main/terminals/dispatch.ts` and `contract/events.ts`, for `term:attached` (Q2);
- a new `main/pages.ts`;
- the rows of `main/ipc/channels.ts`;
- `build/stale-build.cjs`;
- the scripts of `package.json`.

From here the design note's scope is the fence.

1. **(a)** `pages: { projects, project }`, absent by default, dropped from a `settings:set` patch.
2. **(a)** `term:attached { sid }`, only to windows on a new page. It is a D-entry, with the attach test's redraw row
   red first.
3. **(a)** The new members in the preload and the bridge, checked by `preload-bridge.test.mts`.
4. **(a), with a condition.** Legacy `ready-to-show` against the new page's `data-ready`, with both numbers reported
   for both pages.
   - Also report the gap from the new page's `ready-to-show` to its `data-ready`: that is the time the window shows
     only its background.
   - If its pooled median is over 100 ms on either window, (c) comes back to the owners as a question before that
     window flips.
5. **(a)** The browser's window part keeps its own tag, inserted first.
6. **(a)** The CSS that lives in JavaScript is copied verbatim, with the equality test until S10.
7. **(a)** The shell's own components, with today's markup and classes. A kit component only where it behaves as
   today; otherwise it is a D-entry and needs Rostyslav's OK.
8. **(a)** No more error tags in 05.
9. **(a)** The order of note §9:
   - S3 on `main` before S5 flips the default in `next`;
   - S5 with the shared layer;
   - the slots, page tabs and page surface in S7;
   - the rest of the host in S8.
10. **(a)** Accepted. The Ukrainian release notes say that after a switch back, the legacy page shows the preferences
    from before the switch.
11. **(a), and more: see §2.**

## 2. New: main's answers are typed against the contract

Note §12.1 is not one wrong schema. It shows a hole in 04:
- `main/ipc/adapter.ts:28` types a handler as `(e: any, ...args: any[]) => unknown`, so no handler's answer is checked
  against the contract;
- only the answers the transcripts recorded are checked (main-design §1.3);
- `projects:removeCopy` answers `dirty` as a `string[]` (`main/projects-window.ts:397-400`, `worktree.leftovers`),
  while the contract says `Schema.Boolean`. No baseline holds that answer, so nothing failed.

05 types the whole UI from `AnswerOf`, so this matters now.

- **Type each handler's return value** as `AnswerOf<tag> | Promise<AnswerOf<tag>>` in `Handlers<G>`.
  - The arguments stay loose: the adapter is lenient on purpose (main-design §1.3), and D-017 reports payloads.
  - A `@ts-expect-error` type test (a handler that returns a wrong shape) is red first.
- **Count the errors first,** and put the list in the report. For each one:
  - **where main's answer is what 1.2.0 sends and the schema is wrong,** fix the schema. The wire does not change, so
    there is no D-entry. `removeCopy`'s `dirty` becomes `Schema.Array(Schema.String)`, with a unit test of the
    handler's answer.
  - **where the handler's answer looks like a bug,** stop and ask.
- **Size:** if this is more than twice the work it looks like, stop and report the count.
- **Order:** its own pull requests, before S4. It may run beside S3.

## 3. On S1's numbers

- **The A/B method.** The two blocks differ by more than 10 % on some rows, as the report says. So every A/B of plan
  §4 (S5, S6, S8, S9) uses the method of the D-031 measure:
  - two sittings;
  - blocks of the two pages alternated within each sitting (A B A B A B);
  - a quiet wait before each block;
  - at least 18 a side, pooled.

  The gate is the pooled median. Report each sitting too. No third sitting, and no tuning.
- **Offscreen windows** on both sides are accepted. Both pages meet the same conditions.

## 4. For the executor now

1. The comment on #97 and the line in the report (above).
2. §2, the typed answers, in its own pull requests before S4.
3. S3, English as the source language. It may run beside item 2.
4. S4, as the plan and the design note say, with the answers of §1.

The Ukrainian report gets Rostyslav's steps when a step needs him. Nothing needs him yet.
