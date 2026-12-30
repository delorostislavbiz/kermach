# ADR 0006 — The test gates and the flake policy

Status: **complete, for the owners' acceptance with S11** (written during the cutover soak: `docs/answers-03-r29.md` §4;
brought up to date on 10.12.2026; made final on 12.12.2026 for `main` after the cutover). It replaces the acceptance of
plan 02 §6 and extends ADR 0002.

## Context

ADR 0002 made the golden tests the gate of the daemon: the legacy daemon is the reference, and "behaves the same" is
a command. Plan 02 asked for more on top — "10 runs in a row" before a step counts. In practice that gate measured the
runner and not the daemon: a scenario on a real pty on a shared machine fails once in some hundreds of runs for
reasons that are not the daemon's, ten runs in a row multiply that, and a red gate that everyone learns to re-run
stops being a gate.

Three things were missing at the same time:

- time-based rules of a tab (warm, sleep, idle, the busy timer) could be tested only by waiting for real seconds;
- a test that failed without a code change had no status: it was neither a defect nor allowed;
- a red scenario left nothing to read — its data folder is removed with the test file.

## Decision

### The gates

| Layer | What | Where | When |
|---|---|---|---|
| Static | `typecheck` (the projects `daemon`, `daemon/next`, `test/domain` at 0 errors; `main` and `bin` a recorded baseline), `vp check` (format and lint, 0 errors), the layout check, node-pty under both runtimes | `ci.yml`, job `static`, a part of the gate `checks` | every push |
| Pure core | unit tests of `daemon/next/core` — `update` is a pure function of a tab, a message and the facts of the turn | `test/unit` | every push |
| Domain | the daemon core on test layers: a fake pty, the real headless screen, the **test clock** — hours of warm, sleep and idle pass in milliseconds | `test/domain` | every push |
| Golden scenarios | a real daemon process, a real pty, a real pipe; the Effect daemon in Node and in Electron-as-Node (until 29.12.2026 also the frozen legacy copy) | `test/golden/scenarios`, harness `test/golden/harness.ts` | every push |
| The parts together | in CI the test files run in parts: the quick ones in the job `static`, the ones that start programs, the scenarios on Node among them, in the three jobs `tests`. Every test file ran in exactly one part, and the life edges hold over all of them | `test/parts.cjs`, `test/suite.mts`; `ci.yml`, job `suite`, a part of the gate `checks` | every push |
| Ported checks | the maintainer's own check scripts, on the Effect daemon (until 29.12.2026 also on legacy) | `test/golden/ported.cjs`, job `ported`, the part of the gate `golden` | every push |
| Smoke | the app from the source tree in both channels; the installer: install, run, update over a running daemon, uninstall, side by side with stable | `test/smoke`: in `ci.yml` the job `smoke`, four legs in parallel (`test/smoke/legs.cjs`: the scripts of `test:smoke`, the run in channel `next`, the updater end to end), a part of the gate `checks`; `build/smoke-install.cjs` | every push / a tag |
| Repeat | the scenarios twice in a row in both runtimes | `release-win.yml`, job `repeat` | a tag `next-v*` or `repeat-*`, **not a push gate** |
| Stable release | the stable installer: the number of the tag against `package.json` and the last release, install, the update of the published 1.0.9 on its legacy daemon, a draft release | `release-stable.yml`, only on a runner | a tag `vX.Y.Z` (the whole name) |
| Isolation | one shared guard (`test/guard.cjs`) for every entry point that starts a daemon or opens a pipe: a test pipe only by its name, a data folder only in the temporary folder, the real pipes of the user refused. `scripts/guard-proof.cjs` takes the isolation away from a scenario on purpose and shows that it stops before a daemon starts | every entry point; the proof in `ci.yml`, job `static`, only on a runner | every push |
| Real names | the installed app gets no pipe and no data folder from the test and must find its own, with and without a stable side on the machine | `build/smoke-install.cjs`, only on a runner | a tag `next-v*`, a push that touches the installer or the daemon |
| Leftover guard | no process started by the tests is alive and no `kermach-golden-*` folder stayed in the temp dir | `scripts/leftover-guard.cjs`, last step of every test job | every push |
| Own temp folder | everything a run writes to the temp dir is in one folder, `kermach-t<pid>`, removed when the run ends; the folder of a run that was killed is removed by the next one. A `kermach-golden-*` folder left in it fails the run of the tests | `test/own-temp.cjs`, `test/own-temp.global.ts` | every run |

"Every push" means every push to `main` or `kermach-next` that touches more than documents, and every pull request to
them: `ci.yml`, `release-win.yml` and `release-stable.yml` name these two branches (since 11.12.2026), and nothing else
starts them but a tag or a hand. A pull request always starts `ci.yml`, because `checks` and `golden` are required by
the ruleset of `main`; when every file it changes is under `docs/` or a `*.md` at the root, the first job `changes`
says so and both are skipped by their `if:`, which reports success under their names (`docs/answers-03-r38-39.md`
§2 (0)). A failure of `changes` runs everything.

Why the isolation and the real names are gates of their own: on 06.12.2026 a lost pair of lines sent `shutdown` from a
test to the daemon the owner worked in, and five prereleases passed every check of the installer while their daemon
took the pipe and the folder of the stable app, because the test itself named both (report §30).

Three ratchets keep the gates from wearing thin. Each can only tighten:

- **The layers** (`test/unit/layers.test.mts`): outside `daemon/next/infra` there is no timer of the platform, no
  promise made by hand and no empty `catch`.
- **The life edges** (`test/life-edges.global.ts`): every legal transition of the life of a tab that no unit or domain
  test takes must be in a list with a reason; an edge of the list that a test starts to take must leave the list. In CI
  the job `suite` checks it over all the parts, and is red when a part left no data.
- **The mutation runner** (`scripts/mutate.cjs`): a list of deliberate breaks; each must turn a test red. A break
  that makes fewer tests run is "broken", never "green". It is run by hand on a change of the core, not in CI.

A change of observable behaviour is allowed only as a registered divergence (`docs/divergence-register.md`) with a
test marked `divergence: <id>` that pins it: a scenario where a real process can make the case on demand, a unit or domain
test of the Effect daemon where it cannot (D-003 … D-007, D-009).

### The flake policy

**No "N runs in a row" gate.** A test that fails without a code change is one of two things:

1. **Fixed.** The cause is found and removed, in the test or in the daemon. The first choice, always. Example: the one
   red `warm-hand` of report §28.5 was a count read 300 ms too early; 98 recorded runs on three builds showed it
   (report §29.3), and the test now asserts what it meant.
2. **Quarantined.** Listed in `test/quarantine.json` with the reason, a note (who looks at it and what removes the
   entry) and the date. A listed test gets **one** automatic retry, and the retry must pass
   (`test/quarantine.ts` for the scenarios, `test/golden/ported.cjs` for the ported checks).

A flaky test that is not on the list is a real failure. The list is checked by a test of its own
(`test/unit/quarantine.test.mts`). A failure of the runner itself with no failed test (a worker that exits) is
listed under `infrastructure`; it is never retried automatically — the job is re-run by hand, and
`test/worker-exit.ts` records who ended the worker.

An entry is a debt with a way out, not a place to stay: it says what will remove it.

### What a red run leaves behind

- When a scenario fails — in its body, by its time, or in its `beforeAll` — the journals of its daemon are copied
  into `test-results/golden-logs/<file>--<test>--<daemon>-<runtime>/` before the data folder is removed, and the run
  prints where (`test/golden/harness.ts`).
- CI uploads that folder as an artifact on failure only, kept for 7 days. The ported checks upload their reports the
  same way.
- These are test daemons with throwaway keys in temp folders.

## What was considered and not taken

- **"10 runs in a row" as a push gate** — dropped (plan 03 §1): it turns the noise of the runner into a red gate.
- **An automatic retry for every test** — it would hide a real race behind a second run. The retry is per test, on a
  written reason.
- **A nightly scheduled repeat** — a scheduled workflow runs only from the default branch, and `main` was frozen then.
  The repeat runs on a tag instead (`repeat-*` builds no installer). Since the cutover the reason is gone; the tag stays
  unless somebody misses a nightly run.

## Consequences

- A red push gate means a defect or an unlisted flake — both are work, neither is "re-run it".
- The time-based rules are tested on the test clock on every push; the scenarios keep a few real-time cases as the
  proof that the wiring is the same.
- The cost of a quarantine entry is visible: one file, reviewed with the code.
- Since the cutover (ADR 0005) the scenarios run on the Effect daemon by default. Their legacy side and that of the ported
  checks ran on the frozen copy on every push until 29.12.2026 (`docs/plan-1.5.0.md` §6.3).
- On 12.12.2026 the quarantine holds one ported check (`t1210-hooks/probe.js`), one scenario (the first test of
  `restart-race.test.mts`: one slow first start on a loaded runner, report §42), and one entry of `infrastructure`
  (a vitest worker that exited with code 1, no test failed).
