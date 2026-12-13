# Migration 04 — report

The executor's report on `docs/plan-migration-04.md`, a section per step. A Ukrainian copy is `migration-04-report.uk.md`.

## The definition of done (plan §7), as a checklist

Ticked only when checked, with the step that did it.

- [ ] **No JavaScript left** in `main/` or `bin/lib/`, and none of the old `daemon/*.js`: the shipped hook scripts are
      bundles built from TypeScript. `scripts/typecheck.cjs` has no baseline project left, and every project is at 0 errors.
- [ ] **The contract is complete:**
  - [ ] every channel is in `contract/`, and the channel-set test is green;
  - [ ] no `ipcMain` handler sits outside it;
  - [ ] no channel is owned by a single plugin in the preload.
- [ ] **The boundaries of §3.4:**
  - [ ] the import test finds no `electron` outside the entry, the windows and the adapters;
  - [ ] the handlers hold no algorithms;
  - [ ] the launch spec of a tab is pure and unit-tested;
  - [ ] `docs/main-architecture.md` is written.
- [ ] **Every preload subscription returns an unsubscribe,** and the window close/reopen test leaves no listener behind.
- [ ] **The plugin interface is v1:**
  - [ ] `host.bridge` is gone;
  - [ ] all 14 `plugin.json` have `apiVersion`;
  - [ ] `contract/plugin.ts` and `docs/plugins-api.md` are published;
  - [ ] a user plugin from before 04 still loads (a test fixture).
- [ ] **One `MainRuntime`,** and no `NodeRuntime.runMain`. Outside the thin Electron wrappers, the Effect modules have no
      `setTimeout`, `setInterval`, hand-made `new Promise` or empty `catch` (a script counts them). Every module of §2 has
      domain tests on `TestClock`.
- [ ] **The test gates are green,** with each quarantine entry justified:
  - [ ] transcripts, golden, ported, smoke and install smoke;
  - [ ] the update from 1.0.9 and from 1.1.x.
- [ ] **Perf is within +10 % of the baseline,** and the start after a reboot is measured.
- [ ] **1.2.0 is out:** soaked as its draft on the owner's live app, with the once-lines ticked, then published.
- [ ] **The docs are done:**
  - [ ] the report in English and Ukrainian;
  - [ ] ADR 0007 and ADR 0008;
  - [ ] the register;
  - [ ] `architecture.md`;
  - [ ] the outline of 05.

## S0. Housekeeping (13.12.2026)

Started after `v1.1.1` was tagged on `1504980` (its `release-stable` run is green, its draft carries the notes).

- **`package.json` 1.2.0.** The release check compares the tag with `package.json`, so the bump waited for the tag. A hotfix
  of 1.1.x is made on `release/1.1.x` from `v1.1.1` and cherry-picked here (plan §0.2).
- **The register is open for D-015** (`docs/divergence-register.md`): "legacy" for main is main of 1.1.1, as its transcripts
  will record it (§3.3).
- **The type ratchet** (`scripts/typecheck.cjs`, ceilings in `scripts/typecheck-baseline.json`): a strict project must have
  0 errors; a baseline project may not have more errors than its ceiling. More fails and prints the errors; fewer is green
  and asks for the ceiling to be lowered (`--update` writes it). The ceilings now: `main` 312, `bin` 46. Checked both ways:
  green at 312, red with the ceiling set to 311. A project at 0 is moved to strict, so it stays at 0.
- **This report** and its Ukrainian copy, with the checklist above.

The cut of CI wall time is its own pull request (below, when done).
