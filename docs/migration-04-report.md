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

### The cut of CI wall time (#46)

- **Five parallel jobs:** `static` (layout, node-pty, types, lint, unit and domain tests, golden on Node, the guard proof,
  both app smokes), `scenarios` on Electron-as-Node and on the frozen legacy daemon, `ported` on legacy and on Effect. The
  shared setup is `.github/actions/setup`.
- **`checks` and `golden` stay the required checks,** as gates. A gate passes only when each part succeeded or was skipped
  for its own reason: documents only, or no daemon-side file. A part skipped because the run was cancelled fails it, so a
  cancelled run is never green. The gate logic was tried on 7 cases locally.
- **The daemon's own suites by path.** They are skipped on a pull request whose code files are all under `main/`,
  `renderer/`, `plugins/`, `icons/` or `fonts/` (`scripts/ci-changes.sh`, tried on 6 lists). The list names the folders that
  are known to be outside the daemon, so a new folder runs everything. The ported checks that drive the app or main's code
  (`APP_PORTED` in `ci.yml`) still run on every code pull request.
- **Runs that are not cut:** a push to `main`, a version tag (`v*`, `next-v*`, new), a nightly run (new) and a run by hand
  run everything. A newer push no longer cancels them; it cancels only the run of a pull request.

| | Before (run 49109565642) | After, full path (run 49111011813) |
|---|---|---|
| `checks` | 398 s | `static` 217 s, `scenarios` 165 s and 139 s |
| `golden` | 457 s | `ported` 312 s (legacy) and 219 s (effect) |
| Wall time | about 7.6 min | 5.5 min (329 s) |

The longest part is now the ported checks on the legacy daemon. The reduced path, without the daemon's suites, is measured
on the first pull request that touches only the app's folders. **«Allow auto-merge»** is still off in the repository's
settings: it is the owners' switch, so the pull requests are merged by hand once green.

## S1. Inventory (13.12.2026, #45)

`docs/main-inventory.md`, read only, at `3f25f47`. The counts were checked against the code with `git grep`.

- **IPC:** 133 `ipcMain.handle/on` lines (97 in main, 36 in plugins), and 194 channels: 130 direct, and 64 more registered
  through the `handle(ch, fn)` wrappers of `tasks`, `automations` and `markdown`. Main owns 89 of them, plugins own 105.
- **The preload:** 23 subscriptions, 11 of them without an unsubscribe; 6 sync reads (five members, and `storage:legacy` in
  the preload's body).
- **`host.bridge`:** 24 lines of code, about 85 calls of members, 12 groups of capabilities.
- **The daemon:** 15 commands and 8 events. About 55 groups of files main writes, about 45 of them inside its data folder.
  27 edges of the machine.
- **Where the plan's numbers differ:** plugins own 105 channels, not about 40, because of the wrappers. So S5 is larger
  than the plan's estimate.
- §8 of the inventory lists what was seen on the way and not fixed: it goes into the design note.

## S2. Design note (13.12.2026) — stopped for the owners' OK

`docs/main-design.md` and `docs/main-architecture.md`. The note opens with 19 decisions for the owners, each with a
recommendation, and a list of the places where it departs from the plan. The two that change the plan most:

1. **One bundle `dist/main.cjs` cannot work as written.** The plugins and `bin/` require main's modules by path (129 lines in
   34 files under `plugins/`, 3 in `bin/`), so one bundle would load a second copy of modules that hold state. The note
   proposes one built file per module in `dist/main/`, with those paths moved in one mechanical commit, which is outside the
   plugin fence of plan §1 (3).
2. **S5 is about 2.5 times the plan:** plugins own 105 channels, not about 40.

S3 does not start before the owners' answer.
