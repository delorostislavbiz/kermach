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

## S3. Transcripts of main — part 1 (13.12.2026)

The owners' answers (`docs/answers-04-s2.md`) approved the design; S3 started.

- **Done:** the recorder (`test/transcripts/record.cjs`, the hooks of design §7.2), sessions 1 `start` and 2
  `project-three-tabs`, the normalizer, the comparison by meaning and the replay runner (`pnpm run test:transcripts`), the
  baselines frozen by `SHA256SUMS`, and `.github/workflows/transcripts-record.yml`, which records on the runner.
- **Proof:** the replay of sessions 1 and 2 on the unchanged JavaScript, against baselines recorded on `v1.1.1`, was green
  5 times in a row. With a deliberate change (`apikey:get` answering `budget: 6`) it was red and named the step, the window
  and the channel. `pnpm-lock.yaml` is the same at `v1.1.1` and `main`, and main's code does not differ between them.
- **The baselines are temporary:** recorded on the executor's machine, which design §7.6 does not allow for the real ones.
  They are replaced by a run of `transcripts-record.yml` on the runner, once this workflow is on `main`.
- **For the owners' OK: new rows in design §7.5,** marked there «Added in S3». Each was found over five recordings of one
  tree, with its reason and the code it comes from.
  - Replacements of values: the run's pipes, the daemon's hook port, the browser command key, the daemon build paths, `now`
    as a time key, `*.sqlite` compared by name only, `chromium\` and `logs\` left out of the data-folder snapshot.
  - **Looser comparisons:** the order inside a window is compared per channel, and inside a daemon connection per terminal;
    the page's timer calls (`git status`, `limits get`, `tasks summary`) are compared as a set for the whole run; identical
    repeats of an "ask again" call (`projects:rail`, `term:list`) count once per step. What the oracle no longer catches:
    a swap of two different channels in one window, a lost repeat of an ask-again call, a timer call moved to another step.
- **Found, to fix before session 6:** the doubles do not reach the worker threads. `main/exec-worker.js` has its own
  `child_process`, so what it starts (`schtasks`, git) is neither recorded nor doubled. Sessions 1–2 do not reach it; session
  6 in channel stable would start a real `schtasks`. The fix puts the same wrappers into each worker, and then the baselines
  are recorded again.
- **Open: the UI language.** The baselines hold Russian titles and journal lines; the CI runner is English. Whether the
  recording pins the language is decided when the first runner recording shows the difference.
- **Next:** sessions 3–7, the doubles in workers, the runner baselines, `test:transcripts` in CI. Then S4.

## S3. Part 2 (13.12.2026): stable across machines, the runner's baselines, CI

- **The first runner recording replayed red on its own tag** (run 49128830475): the screen snapshot in the answer of the
  `attach` that main sends right after `create` holds what the shell printed before it, which depends on the machine's
  speed. For a terminal created in the same step the snapshot is now joined to that terminal's output and compared by its
  marker lines; later snapshots (show, reopen) are compared as before.
- **Under load** (7–8 sessions at once) six more flakes were found; each has its row in design §7.5 («Added in part 2 of
  S3»): the journal lines that measure the machine's load (`hang-watch`, a slow tab switch), the `list` polls of a step
  (the last one is compared), the shell's redraw of the typed `echo` line, the process snapshot of `exec-worker`, and a
  `storage:legacy` asked again in a later launch (4 runs of 50; the cause is the app's own `localStorage`, see
  «After the owners' answers to S3» below). 40 runs under load and 5 in a row were green; a deliberate change was still red.
- **The same on every machine:** the recorder pins `--lang ru`, `TZ=UTC`, a 1024×768 screen double, long path names (the
  runner's TEMP is an 8.3 name), the hash of the Codex hook command and the window icon raster.
- **Worker threads are doubled:** the process wrappers and doubles run in every worker before its code
  (`installProcesses`); a probe shows a `schtasks` through `main/exec-worker.js` recorded and doubled, not run.
- **The baselines are the runner's now** (run 49134479547 of `transcripts-record.yml` on `v1.1.1`: recorded, then replayed
  green on the runner), and replayed green on the executor's machine as well.
- **CI:** a `transcripts` job, which the `checks` gate waits for; skipped only for a documents-only pull request.

## S3. Part 3 (13.12.2026): sessions 3, 4, 5 and 7

- **Done:** `agents` (the launch command lines of the fake Claude and Codex in the `create` frame), `settings`, `projects-window`
  (groups, a copy in a temp git repository and its removal, History), `crooked-ipc` (the bridge with wrong types; raw IPC
  from a `data:` page for the refusal sweep of every channel, and from the Projects and project windows). Each replayed
  green 5 times in a row and 7 at once. `session.registerPreloadScript` exists in Electron 45.7.0; it acts on pages loaded
  after it, so the two windows are reloaded once. New rows of design §7.5 are marked «Added in part 3 of S3».
- **Baselines** from the runner (run 49143569297 of `transcripts-record.yml` on `v1.1.1`: all six sessions recorded, then
  replayed green on the runner).
- **What `crooked-ipc` pins, as today's behaviour:** the `term:*` handlers read their arguments before the sender check, so an
  empty payload throws in main, also from a foreign page, and the send listeners of `term:write` and `term:resize` throw an
  uncaught exception in main; `term:seen` gives a rejected promise; the boolean channels of projects answer `{error}` on a
  refusal; `term:log` writes 100 kB into the journal without a limit. These are the red-first cases of D-015 to D-018.
- **Session 6 `plugins` is not done yet, and it departs from design §7.3: it does not run in channel stable.** Reading the
  code showed paths around the doubles there: the detached `--automation` child is another Electron process, and in it
  `run.js:901` runs a real `reg query HKLM` and `/Query` reaches the real Task Scheduler; the powershell double does not see
  `-EncodedCommand` or a script on stdin; and a child that lost `KERMACH_PIPE` in stable would compute the owner's live pipe.
  So session 6 becomes `plugins` in channel next, which never reaches an `--automation` run, and `schedule` in channel next
  through the app's own `KERMACH_SCHTASKS` seam (`plugins/automations/schedule.js:87-94`, present in 1.1.1). A start of an
  `--automation` or `--browser-login` child, and an encoded or stdin powershell, are doubled in main and in every worker,
  proved by a probe first. The scheduler on the real names stays with the install smoke.

## S3. Part 4 (13.12.2026): sessions 6a `plugins` and 6b `schedule` — S3 done

- **`plugins`** in channel next: the 13 plugins switched off and on in Settings, the automations, tasks and dashboard windows
  opened, and 100 of the 105 channels S5 moves called; the other five (four of the snapshot editor and `browser:picked`)
  are called with crooked arguments in `crooked-ipc`. About 30 are reached only on their refusal branch, on purpose (a run
  of an automation that does not exist).
- **`schedule`** in channel next, through the app's own `KERMACH_SCHTASKS` seam and a fake: create, change the time, off
  and on, delete; the fake gets `/Query`, `/Create`, `/Delete`, and the task's XML is in the data snapshot.
- **Safety:** a start of an `--automation` or `--browser-login` child is doubled in every session, in main and in every
  worker; a probe showed the children of "run now" and of the catch-up recorded and not started, and no real `schtasks` or
  `reg`. The powershell double for `-EncodedCommand` and a script on stdin is on only in these two sessions: everywhere, it
  breaks the DPAPI of the API key in `settings`.
- **Departures from design §7.3,** rows «Added in part 4 of S3» in §7.5: no run in channel stable; the channels are called
  through the pages' bridges, not by clicks; `stream` is not switched on (its server takes the fixed port 47821, the same as
  the owner's app).
- **Baselines** of all eight sessions from the runner (run 49153095194 on `v1.1.1`: recorded, then replayed green there).
- **Open, small:** the reflog of a project copy holds the user name, e-mail and machine name; they are replaced as `<who>`
  only when comparing. The runner's baselines hold the runner's name only, but a recording on a developer's machine would
  carry personal data, so the replacement moves to the recording with the next re-recording.

**S3 is done:** eight sessions recorded on 1.1.1 main, replayed green on the unchanged JavaScript, in CI under `checks`.

## After the owners' answers to S3 (`docs/answers-04-s3.md`)

- **The `storage:legacy` loss is the app's, not the harness's (D-021).** 170 runs under load, 8 at once, two launches on one
  data folder each:
  - an own minimal entry without the recorder, quitting by the window's own close button, as a user does: the mark lost in
    4 of 100;
  - the same with `session.defaultSession.flushStorageData()` before the close: lost in 1 of 20, so a flush alone does not fix it;
  - the harness's session unchanged: lost in 1 of 50. No process of the first launch was alive when the second started.

  Two kinds were seen. In 2 losses the first launch wrote nothing of its `localStorage` to disk (the page saw the mark in
  memory). In 4 the mark was on disk, the database opened normally, and the second launch's page still read `null`. The cause
  inside Chromium is not found. For a user it means: `legacy-storage.done` is already written, so the carried-over settings
  can be lost for good, and in the first kind everything a launch wrote to `localStorage` is lost (window settings, panel
  widths). D-021 is a candidate: write `done` only when a later launch reports that it sees the mark. Its red-first case needs
  about 150 runs (at about 4 %, a series of 50 stays green by chance in about 13 % of tries). When to make it is the owners'
  call. The §7.5 row stays, with its reason corrected.
- **D-022, `term:log` without a limit:** a cap per line and a rate limit, red first in `crooked-ipc`, made in S6 with D-015
  to D-018.
- **The i18n keys:** a unit test (`test/unit/i18n-keys.test.mts`) checks that every literal key in the code (4,030 uses,
  3,112 keys, 34 wrappers, 55 files) is in `plugins/translate/en.json` and `uk.json`, as a ratchet over
  `test/unit/i18n-missing.json`. Missing in both: **`roadmap.pl.de` and `roadmap.pl.en`** (`plugins/roadmap/window.js:1806`);
  their fallback texts are already "Deutsch" and "English", so no Russian line shows. Not checked: 21 keys built from
  template strings, and 83 uses through a translate function passed as a parameter (`plugins/automations/browser.js`,
  `plugins/credits/batch.js`; all 83 are in both dictionaries today).

## S4. Main is built file by file into `dist/main/` (13.12.2026)

Owners' decision 1; the evidence and the choices are in `docs/s4-build.md`.

- **The build.** `pack` is `[daemon, main]` in one `vp pack`; `pnpm run build:daemon` keeps its name (all workflows call
  it) and builds both. The daemon block moved to `deps.*`: no warnings, the bundle byte-identical. Main: 61 files, each
  `require` the same file as its source (`test/unit/main-build.test.mts`).
- **`package.json` `main` is `dist/main/main.js`;** the preload is `dist/main/preload.cjs` (one config, no second copy).
  `main/paths.js` holds the ten `..` paths and the files beside main; checked in the tree, in the staged layout and by the
  install smoke. `process.setSourceMapsEnabled(true)` is the first line of main.
- **The mechanical commit:** 134 requires in 36 files of `plugins/`, `bin/` and `daemon/` load `dist/main/`;
  `test/unit/main-source-paths.test.mts` forbids `main/` source paths.
- **A working tree without a fresh build** stops with one line (`сборка main устарела: …` in `main.log`; the test entries,
  the typecheck and the staging say what to run). The tests do not build; CI builds once per job.
- **Staging** ships `dist/` and no `main/`.
- **Proof** (on this laptop): `vp check`, typecheck (312 / 46 / 0 as before), `vp test run` 1460 passed; smoke green in
  both channels; the ported checks that start the app green on both sides (legacy 13, effect 5).
- **Transcripts:** 6 of 8 green in one run of all eight. `schedule` was green in 2 more runs. `plugins` is red, and it is
  red the same way on the tree before S4 (`72eb241`). Compared with the baseline by meaning, one S4 run differs only in
  three kinds of records whose place or count depends on the machine's speed: the credits window's own 15 s poll, a second
  `auto:changed` (300 ms coalescing of `fs.watch`) with the page asking again, and hang-watch's pause line.
  The runner is the judge (CI on the pull request).
- **New row in design §7.5, for the owners' OK:** main's folder `<app>\dist\main` is compared as `<app>\main` (the worker
  file of `exec-worker.js`).
- **Perf**, start → first window, median of 7 rounds, staged apps, the same sitting. The daemon of 1.1.1 was built with
  today's vite-plus.

  | | cold | warm | tabs |
  |---|---|---|---|
  | baseline (`docs/migration-04-baseline.md`) | 590 | 563 | 675 |
  | 1.1.1 now | 577 | 562 | 698 |
  | S4 | 586 | 550 | 654 |
  | +10 % limit | 649 | 619 | 742 |

  The third tab attached: S4 1076, 1.1.1 1123, baseline 1111 ms.
- **Not run:** the install smoke locally. It installs for real and writes to HKCU, so it runs only in CI
  (release workflows).
