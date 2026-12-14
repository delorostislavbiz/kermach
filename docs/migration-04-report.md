# Migration 04 — report

The executor's report on `docs/plan-migration-04.md`, a section per step. A Ukrainian copy is `migration-04-report.uk.md`.

## The definition of done (plan §7), as a checklist

Ticked only when checked, with the step that did it. State on 14.12.2026, after #77; what is still missing is written
under the item.

- [ ] **No JavaScript left** in `main/` or `bin/lib/`, and none of the old `daemon/*.js`: the shipped hook scripts are
      bundles built from TypeScript. `scripts/typecheck.cjs` has no baseline project left, and every project is at 0 errors.
  - Done: `bin/lib/` is gone and the CLI is `bin/src/kermach.ts` (S9, #62); the hook scripts and `credits-tab` are bundles,
    and `daemon/src/*.ts` build the four shared files (S9, #62); main is TypeScript but one file (S8, #75–#77).
  - Missing: `main/paths.js` (item 15 of «For the owners' decision»); `daemon/client.js` and `daemon/protocol.js` stay
    JavaScript by decision 13 (#64); `scripts/typecheck.cjs` still has the baseline project `main`, at the ceiling 0.
- [x] **The contract is complete:**
  - [x] every channel is in `contract/`, and the channel-set test is green (S6, #73: the smoke asserts all 93 channels
        registered);
  - [x] no `ipcMain` handler sits outside it (S6, #73: `test/unit/ipc-only-adapter.test.mts`, its "not yet" list empty);
  - [x] no channel is owned by a single plugin in the preload (S5, #67).
- [ ] **The boundaries of §3.4:**
  - [ ] the import test finds no `electron` outside the entry, the windows and the adapters. Missing: three `debt` entries
        and the three `IN_PLACE` modules still load Electron (#76, #77; item 14);
  - [ ] the handlers hold no algorithms. Missing: the wire and the handlers inside `main/ipc/terminals.ts` share closures
        and are not split (#76);
  - [ ] the launch spec of a tab is pure and unit-tested. Missing: it is its own file, `main/terminals/launch-spec.ts`
        (#76), but `findProgram`, the files, `randomUUID` and `env` are used directly, not through ports; I found no unit
        test that names it;
  - [x] `docs/main-architecture.md` is written (S2, #47).
- [ ] **Every preload subscription returns an unsubscribe,** and the window close/reopen test leaves no listener behind.
  - Done: every `on*` member returns an unsubscribe (S6, #73), and the three capabilities return the real one (#74).
  - Missing: I found no test that closes and reopens a window and counts the listeners (design §1.8).
- [x] **The plugin interface is v1:**
  - [x] `host.bridge` is gone (S5, #67);
  - [x] all 14 `plugin.json` have `apiVersion` (S5, #67);
  - [x] `contract/plugin.ts` and `docs/plugins-api.md` are published (S5, #67);
  - [x] a user plugin from before 04 still loads (a test fixture; S5, #67).
- [ ] **One `MainRuntime`,** and no `NodeRuntime.runMain`. Outside the thin Electron wrappers, the Effect modules have no
      `setTimeout`, `setInterval`, hand-made `new Promise` or empty `catch` (a script counts them). Every module of §2 has
      domain tests on `TestClock`.
  - Done: one `MainRuntime` (S7, #64, #71), and `main/` has no `NodeRuntime`; TestClock tests in `test/main-domain/` for
    the daemon link, exec-worker, hang-watch, the host, the limits polls, `main-clock`, the Telegram poll, `update-net` and
    the worktree retry (S7, #64–#72).
  - Missing: I found no script that counts the timers and promises of main's Effect modules; the plugin lifecycles have
    no TestClock test in `test/main-domain/`.
- [ ] **The test gates are green,** with each quarantine entry justified:
  - [ ] transcripts, golden, ported, smoke and install smoke. The first four are green in CI on every merged pull
        request up to #77 (the required checks `checks` and `golden`); the install smoke runs only in the release
        workflows (S11);
  - [ ] the update from 1.0.9 and from 1.1.x (S11).
- [ ] **Perf is within +10 % of the baseline,** and the start after a reboot is measured (S10).
- [ ] **1.2.0 is out:** soaked as its draft on the owner's live app, with the once-lines ticked, then published (S11).
- [x] **The docs are done:**
  - [x] the report in English and Ukrainian (S12);
  - [x] ADR 0007 and ADR 0008 (S12, status Proposed);
  - [x] the register (S12);
  - [x] `architecture.md` (S12);
  - [x] the outline of 05 (S12).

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

## S7. The stop before an update (13.12.2026, #57)

Owners' answers to S2 §2, items 1 and 2.

- **D-023.** `build/update-stop.js` runs `powershell.exe` and `taskkill.exe` by their full paths under System32. It kills
  a process only when a fresh process list right before the kill shows the same pid, start time and exe path. Otherwise
  the log line says why, and nothing is killed. The installer sees the same interface and the same journal lines; the
  file still needs no new `require`.
- **Red first:** `test/unit/update-stop.test.mts` is red in 2 of 3 cases on the old file (a stand-in with a wrong start
  time was killed) and green in 3 of 3 after.
- **`main/stop-all.js:95`** kills one pid of the snapshotted tree on purpose: its start time is checked, and the shared
  Codex server is spared. The reason is now written beside the line, so there is no D-024.

## CI: the transcripts as a matrix of three groups (13.12.2026, #58)

- The transcripts job was the longest, about 7 min. It now runs as three groups, with `fail-fast` off:
  - `plugins`;
  - `projects-window`, `project-three-tabs` and `start`;
  - `settings`, `crooked-ipc`, `schedule` and `agents`.
- Each group first checks that the three groups together are exactly the `SESSIONS` of `replay.cjs`.
- What is compared did not change, and neither did the logic of the `checks` gate (tried on 9 cases locally). The
  expected longest group is about 3.3 min.

## S3. The timing flakes of `plugins` and `schedule` (13.12.2026, #59)

- `auto:changed` and `tasks:changed` are compared as coarse void events. Of the page's answers to such an event, only the
  last one in a step and window is compared. These are the rows «Added for the S4 flakes» of design §7.5, a new looser
  comparison, for the owners' OK (see «For the owners' decision», item 2).
- The `plugin:call credits list` of the Credits window is a page timer call.
- The pattern of hang-watch's pause line now matches the normalized line. This fixes an accepted row; it loosens nothing.
- `tasks:list` showing the task `k2` is not a bug of the program: the 2 s poll landed in the middle of a step.
- **Proof:** `plugins` and `schedule` green 5 times in a row and 7 at once on a loaded machine; three deliberate changes
  still red; the unit test `test/unit/transcript-meaning.test.mts`.

## A transcripts run counts only its own leftovers (13.12.2026, #60)

- `scripts/leftover-guard.cjs` reads `KERMACH_LEFTOVER_OWN`, which `test/transcripts/session.cjs` sets. A process with
  `kermach-transcript-` in its command line counts only when it lies in this run's folder or descends from this run's
  tree. So parallel runs from other worktrees no longer turn each other red. A child of the run's own `record.cjs` is now
  caught too.
- Without the variable (the CI steps before and after) nothing changes.
- **Red first:** `test/unit/leftover-guard.test.mts`, 2 new cases red before, 11 green after; a live probe with a
  neighbour run is red on main and green after.

## S6, part 1. `contract/` for the 89 main-owned channels (13.12.2026, #61)

- The contract module of design §1, not wired into the app yet:
  - six `RpcGroup`s: projects 30, terminals 22, settings 14, plugins 2, windows 7, app 14 (71 invoke, 12 send, 6 sync);
  - 15 typed events, and the raw data plane as plain types;
  - only `Rpc.make`, `RpcGroup.make`, `rpc.annotate` and `Schema` are used.
- `contract` is strict at 0 errors in the typecheck.
- **Proof:**
  - `test/unit/contract-baselines.test.mts` decodes 1,580 answers and 1,054 inputs of the main-owned channels from
    `test/transcripts/main/*.jsonl`, with excess keys as errors. One schema was fixed on the way: `settings:dict`.
  - `test/unit/contract-channels.test.mts`: the contract's channel set equals main's 97 static registrations minus the
    8 plugin-owned ones.
- **Left for S6 proper:** 13 success answers are still `Unknown`, because only refusals are recorded for them; the
  adapter; the preload with unsubscribes. *Later:* #73 typed 11 of the 13, and #74 the last two (`codexHook:status`,
  `codexHook:recheck`), so none is `Unknown` now.

## S9. `bin/` and `daemon/*.js` to TypeScript (13.12.2026, #62)

- `bin/src/kermach.ts` is built to `dist/bin/kermach.cjs`. The wrappers `kermach.cmd` and `kermach` call it, and the
  `KERMACH_NODE` mode is kept.
- `daemon/src/{platform,channel-arg,own-root,secrets}.ts` are built to `daemon/<name>.js`, at the same paths for every
  file that requires them.
- The hooks `claude-statusline`, `codex-hook` and `credits-tab` are standalone bundles at their installed paths
  (`build/pack-scripts.mjs`, one config each, so they share no runtime chunk).
- Typecheck: `daemon`, `daemon/src`, `daemon/next` and `bin` are strict at 0.
- **Proof:**
  - the CLI against the old `bin/lib/kermach.js`: 29 cases with a channel, 0 differences;
  - the hooks behave as before; a clean build; 1369 unit tests; smoke in both channels;
  - the ported checks `t1210-hooks`, `t82-clear`, `t141-own`, `t1013-race`; golden on Node, Electron and legacy;
  - transcripts 7 of 8 locally, on a base before #59 (`plugins` was the timing flake that #59 fixed).
- **Not run locally:** `build/smoke-install.cjs` (CI only).
- Decision 19 needed one line in `daemon/protocol.js`: `dist[\\/]bin` in the channel-check pattern. Until then the CLI's
  own loader printed the D-012 line and exited with 1. S7 part 2 (#65) made it.

## S7, part 1. MainRuntime and DaemonLink on Effect (13.12.2026, #64)

The evidence is in `docs/s7-core.md`.

- **TypeScript in main's build.** `main/x.ts` is built to `dist/main/x.js`, file by file like the `.js` files.
- **Effect for main is one file, `dist/effect-main.cjs`.** It bundles the modules main uses, and a test forbids other
  `effect` subpaths. This departs from design §3.4, for the owners (see «For the owners' decision», item 4).
- **`main/runtime.ts`:** one `ManagedRuntime`, nothing of Electron in it before `ready`, a close in two phases.
- **DaemonLink:** `main/daemon-link-core.ts`, `daemon-wire.ts` and the facade. It has the D-014 wait, reconnects, sends
  `term:lost`, and its typed errors keep today's texts. The t1220 hello retry is now in `link.start()`: red with
  `HELLO_RETRIES = 0`, green with 2. `main.js` is switched, and `main/daemon-link.js` is replaced by `main/daemon-link.ts`.
- **Decision 13:** `daemon/client.js` and `protocol.js` stay unchanged at their paths, because the tray, the CLI, plugins,
  `stop-all.js` and the `update-stop.js` of an old install use them. A test runs both wire clients on one socket.
- **Proof:** 1393 unit and domain tests; transcripts 7 of 8 locally (`plugins` red on the known flake before #59, red on
  `f002dbe` too); smoke in both channels; ported checks 5 of 5 on next, 12 of 13 on legacy. The red one is `t1216`, 1 of
  26 cases: a race of the same millisecond in `quit.js:99`, not caused by S7.
- Main's type ceiling 312 → 311.

## S7, part 2. Decision 19, D-019, D-020, the limits pollers (14.12.2026, #65)

- **Decision 19:** `daemon/protocol.js` knows `dist/bin` for the channel-check exit (`test/unit/channel-entry.test.mts`,
  red on the old file).
- **D-020:** `main/codex-hook.ts`, the `codexHook` request with an answer limit of 15 s; red, then green, on both wire
  clients.
- **D-019, Fix 1:** `main/stop-fallback.ts`. The fallback of the full stop finds the pid in its own daemon's «слушаю»
  journal line and kills only that tree, by pid and start time; the shared Codex server is spared. Before the kill it asks
  the question people see today. This is a choice for the owners (see «For the owners' decision», item 5).
- **`main/limits-pollers.ts`:** the Codex and agent limits polls through `forkPoller`, with the delays of 5 and 7 s, the
  6 s stop bound and the journal lines of 1.1.1. The pollers stop in parallel.
- **`t1216`:** `test/golden/ported/t1216-launch/quit.js:99` orders the notes by their place in the file, not by a timestamp
  of the same millisecond.
- **Proof:** transcripts 8 of 8, smoke in both channels, ported checks 13 of 13 on legacy and 5 of 5 on next, `vp check`
  0 errors, typecheck `main` 311 of 311.

## S7, part 3. Hang-watch on MainRuntime; four timers on Effect clocks (14.12.2026, #68)

- **Hang-watch** is a service in the app scope of MainRuntime (`main/hang-watcher.ts`).
- **The exec-worker lifecycle** runs on Effect's clock (`main/exec-worker-life.ts`): the 60 s idle end, the stop within
  3 s, the settle within 8 s.
- **On `main/main-clock.ts`:** the updater's `API_WAIT` (20 s) and `STALL_WAIT` (60 s), the Telegram poll loop
  (`main/telegram-poll.ts`) and the worktree rename retry on EBUSY and EPERM (`main/worktree-retry.ts`). It has two small
  runtimes. One of them holds the process alive, as 1.1.1's `setTimeout` did (`heldRunner`); the worktree probe found that
  this is needed.
- **A new journal line:** a limits poll whose `start()` throws writes «опрос не запущен: …». This is for the owners (see
  «For the owners' decision», item 10).
- TestClock tests in `test/main-domain/`.
- **Proof:** 1606 unit and domain tests after merging main; transcripts 8 of 8; smoke in both channels, the update channel
  too; ported checks 13 of 13 on legacy and 5 of 5 on next. Live probes:
  - a 6 s pause of the main thread for hang-watch;
  - an update server that never answers: `error/net` at 20,014 ms;
  - a fake Bot API on `127.0.0.1`;
  - a busy worktree with real git.
- **Left of S7:**
  - the updater, Telegram, worktree and exec-worker are not services of MainRuntime yet, because their callers do not
    pass the runtime;
  - the polls themselves, and the update network as an `ElectronNet` service.

## S5. The plugins' channels behind `plugin:call` and `plugin:event` (14.12.2026, #63, #66, #67, #69)

**Part 1 (#63).** 18 of the shared preload's 33 plugin channels: credits, history, dashboard, tasks, automations and
markdown, one commit per plugin, each green on its own.
- `plugin:call` is served from the start of the app (D-025). The answers to crooked calls from the Projects window are
  listed one by one as added records in `divergences.json`; a record added without an entry stays red.
- `markdown:watch` and `markdown:save-tabs` were sends; now they are calls that answer `null` (D-018).
- A command's name is the full old channel name.
- Full replay after the rebase onto main: 8 of 8 green; 1179 unit tests. Main's type ceiling 312 → 289.

**The §7.5 rows (#66).**
- The rows of the coarse events also know the moved forms that the plugin windows use: `plugin:event automations.changed`
  → `plugin:call automations.auto:list`, and `plugin:event tasks.changed` → `plugin:call tasks.tasks:list`. It is the
  same rule under the new names; the unit test was red first.
- **Added for the hang-watch files**, for the owners' OK (see «For the owners' decision», item 3).
- Proof: `vp check` 0 errors; 1574 unit tests; the `settings` and `agents` sessions green twice in a row.

**Part 2 (#67).**
- The browser's 15 channels and 5 events behind `plugin:call` and `plugin:event` (D-018 for `browser:save`, D-025 with
  48 more added records).
- `host.bridge` is removed in favour of `host.caps`; the static test is `test/unit/plugins-no-bridge.test.mts`.
- The snapshot editor has its own preload: `edit-*` through `plugin:call` with its own sender check, `edit-cancel` from a
  send to an invoke (D-018), and `pluginWin:dict`. `browser:picked` is named in the contract.
- All 67 channels of the plugins' own windows (dashboard 6, tasks 34, automations 27) are behind `plugin:call`. Their
  service channels are merged into `pluginWin:look`, `pluginWin:dict` and `pluginWin:win` (D-027, with a new divergence
  kind `drop`; see «For the owners' decision», item 6).
- The plugin interface v1:
  - `apiVersion` in all 14 `plugin.json`: missing or `1` loads the plugin, anything else is skipped with a journal line
    (D-026);
  - `contract/plugin.ts` and `docs/plugins-api.md`;
  - the frozen pre-04 plugin fixture, with its smoke.
- The contract has 93 channels.
- Proof: 1598 unit tests; four smoke runs, `run-plugins-pre04` among them; the probes `probe-editor`, `probe-automation`,
  `probe-plugin-window`; `t1315-moved` on both daemons; replay 7 of 8 (`settings` red only on the `diag/hang` profile,
  the row of #66). Main's type ceiling 288 → 260.

**The events of the plugins' own windows (#69).** The last item of S5.
- `dashboard:changed`, `tasks:changed`, `tasks:pick`, `auto:filter`, and `auto:changed` for the automations window, are
  `plugin:event { id, event, payload }`, as the shared pages' events already were.
- Each of the three own preloads keeps one `plugin:event` listener for all its subscriptions, as `main/preload.cjs` does.
  The members the pages use keep their shape.
- `moved.json`: four entries, and the automations window in the window filter of `auto:changed`.
- `probe-plugin-window`: the Tasks window, opened again, gets `plugin:event tasks.pick`, and its page answers with
  `tasks:list` (red on the old code first).
- Proof: replay of the 8 sessions green (`plugins`, `schedule` and `crooked-ipc` red first with the new `moved.json`);
  `probe-plugin-window` and `probe-automation` green; smoke ok; typecheck `main` 260 of the ceiling 260; `vp check` 0
  errors; 1632 unit tests.

## S7, the rest. The services of the plain facades on MainRuntime (14.12.2026, #71)

- **New services of MainRuntime:** `ExecWorkers`, `Worktrees`, `TelegramPoll`, `Updater` and `LimitsPolls`
  (`main/limits-poll.ts`). The updater runs over an `ElectronNet` service that is acquired after `ready`
  (`main/update-net.ts`).
- **How a facade finds MainRuntime:** through one host cell in `main/main-clock.ts`; `main.js` sets it right after it makes
  the runtime. Without a host (the CLI, `--automation`, the update smoke, tests) the same layer runs once on the module's
  small runtime.
- No `.ts` file of main imports `electron`. No new journal lines, and no quit wait changed. Main's type ceiling 260 → 252.
- **Proof:** 1652 unit and domain tests; TestClock tests for the host, `update-net` and `limits-poll`; transcripts 8 of 8;
  smoke in both channels, the update channel too; the ported checks that start the app 13 of 13 on legacy and 5 of 5 on
  next. Live probes, among them a new one on Electron's real `net` against servers on `127.0.0.1` only: a silent API gives
  `net` at 20 s, a download's checksum is right, a stalled download gives `net` at 60 s.
- **Left:** the `Processes` and `Http` adapters of design §4.2 (made in #72).

## S7, the adapters. `Processes` and `Http`; the last timers on Effect's clock (14.12.2026, #72)

- **`main/processes.ts`** holds two adapters:
  - `Processes`: `spawn` and `execFile` with a hidden window, and `killTree` by the full `taskkill` path within 10 s. It
    kills only a child object that Node still holds, because Windows does not reuse a pid while its handle is open. What
    outlived an exited root is killed from a snapshot by pid and start time;
  - `Http`: one request with its idle limit.
- **Moved onto them:** `readOnce` of the Codex limits, `run()` of the agent limits, `git()` of worktree, `api()` of
  Telegram.
- **On Effect's clock now:** the 6 s `stopWithin` of the limits pollers, `END_MS` of exec-worker's disk threads, the limit
  providers' own timers.
- **Kept as in 1.1.1:** Telegram's `API_WAIT` stays the socket's idle timeout; `readOnce` keeps its 5 s and 3 s waits.
- Main's type ceiling 252 → 250.
- **Proof:** unit tests per commit, `test/main-domain/adapters.test.mts`, transcripts 8 of 8, smoke in both channels with
  the update channel, the ported checks 13 of 13 and 5 of 5. Live probes: only servers on `127.0.0.1`, a fake Bot API,
  real git in a temporary folder.
- **Left:** the providers' own `fetch` and `https.get`, and `ps()` of `telegram.js`, which do not go through these
  adapters yet.

## S6. Main's channels on the contract adapter; D-015, D-016, D-017, D-022 (14.12.2026, #73)

- **`main/ipc/adapter.ts`** with `serve`, `serveRaw` and `emit`. The six groups (projects, terminals, settings, plugins,
  windows, app) moved one commit each, and each commit was red first without its divergence records.
- **Nothing but the adapter listens on `ipcMain`** in `main/` and `plugins/`: the test `ipc-only-adapter` has an empty
  "not yet" list. The smoke asserts that all 93 channels of the contract are registered.
- **The divergences:**
  - D-015: 4 records;
  - D-016: 17 records; 15 `term:*` channels threw before the sender check;
  - D-017: 31 records;
  - D-022, `term:log`: a line is cut at 2,000 characters; a window may write 60 lines in a burst, then one per second; one
    line says what was dropped. 3 records, with a new divergence kind `relog` and its unit test. The numbers are for the
    owners (item 12 below).
- **The schemas load 1.5 s after the first data call.** The calls made before are checked from a queue. The start within main,
  as two numbers the pull request gives without naming its sides (not the baseline): cold 616 / 616 ms, warm 588 / 585 ms, three tabs 724.5 / 730 ms. So the D-017 lines
  of the first seconds come up to 1.5 s later (item 13 below).
- 11 of the 13 `Unknown` answers are typed. `codexHook:status` and `:recheck` stay `Unknown`, because the daemon owns their
  shape (typed in #74).
- Every `on*` member of the preload returns an unsubscribe.
- **Proof:** transcripts 8 of 8, smoke in both channels; after merging main: typecheck `main` 250 of 250, `contract` 0,
  `vp check` 0, 1675 unit tests.
- **Left:** the preload's members typed from the contract (only `listen` was), the `plugin:event` sends that go past `emit`,
  and the replay checking the answers against the schemas (design §7.6). All three are made in #74.

## S6, the rest. The preload typed from the contract; real unsubscribes; the replay checks the schemas (14.12.2026, #74)

One commit each:

1. **The preload is TypeScript, typed from the contract.** `main/preload.cjs` became `main/preload.ts`, built to
   `dist/main/preload.cjs` as before, with a strict typecheck row of its own (`main/tsconfig.preload.json`, the DOM
   library).
   - New `contract/bridge.ts`: the member table and the type `KermachBridge`. An invoke member returns
     `Promise<Rpc.Success>`, a send `void`, a sync read the value, an `on*` member `() => void`. `plugin.call` and
     `plugin.on` come from `contract/plugin.ts`.
   - The bridge ends with `satisfies KermachBridge`. The members keep their explicit parameters and coercions, so the
     wire is unchanged.
   - `test/unit/preload-bridge.test.mts` runs the built preload in a `vm`. It checks that the preload requires only
     `electron`, has exactly the table's members, and that each member calls its channel by its kind, with its arguments
     in order.
   - `main/paths.js` (two lines): `staleBuild` and `TARGETS.preload` know the preload's build name.
   - Main's type ceiling 250 → 141.
2. **`plugin:event` goes through `emit`** in automations, history, tasks, markdown, browser and `main/dashboard-window.js`.
   The three events that sent no payload now send `payload: undefined`, because the contract and the frozen `PluginEvent`
   require the key. The pages read `m.payload`, so they see the same. A static test: no `send('plugin:event'` in `main/`
   or `plugins/`.
3. **The capabilities `project.onChanged`, `window.onBlur` and `window.onFocus`** return the preload's real unsubscribe.
4. **The replay checks the schemas** (design §7.6). Every call of a main-owned channel that the run records is decoded with
   the contract: kind, arguments and answer, with excess keys as errors. The replay is red on a misfit, and red when no
   answer was checked. The shared module is `test/transcripts/schemas.mts`. Shown red with a broken `projects:orcaHas`
   schema.
5. **`codexHook:status` and `:recheck` are typed** as the daemon's `CodexHookCheck` `{ args, state, version, why, at }`
   (from the code of both daemons), `null` or `{ error }`.

**Proof:** `vp pack`; typecheck (`contract` 0, `main (preload)` 0, `main` 141 of 141); `vp check` 0 errors; 1683 unit
tests; transcripts 8 of 8 with the schema check; smoke in both channels; the probes plugin-window, editor, automation,
worker; `run-plugins-pre04`.

## S8, part C. The services and the plugin host of main to TypeScript (14.12.2026, #75)

- **Converted in place, strict** (`main/x.js` → `main/x.ts`, built to the same `dist/main/x.js`), 25 files:
  claude-limits, codex-limits, diag-cpu, exec-worker, hang-watch, plugin-bridge, plugin-windows, plugins, sender, stop-all,
  telegram, update, worktree, `agent-limits/index` and its 11 providers. Main's ceiling 250 → 100, with #74.
- **No change of behaviour:** the transcripts (8 sessions), the smoke of both channels with the update channel and
  `PLUGINS-PRE04`, the ported checks on both daemons (13 and 5) and the live probes of S7 are green. The export names and
  the require order of the build match the base.
- **Edits outside these files:**
  - `main/adapters/electron/stop-all-ui.ts` and `update-net-shell.ts` (new) are the only modules of part C that load
    Electron; `stop-all` and `update` take the same objects from them;
  - `main/ipc/adapter.ts`: one import line; `main/paths.js`: `TARGETS.diagCpu` names `diag-cpu.ts` in the sources;
  - `test/unit/i18n-keys.collect.mts`: the collector missed translation wrappers with TypeScript types and silently
    dropped 21 keys. It now reads them (4,030 uses, as before);
  - `.github/workflows/release-stable.yml` watches `main/update.ts`;
  - the tests that loaded these modules from the sources now load `dist/main/`; `main-layers.test.mts` lists the
    converted modules and allows `main/preload.ts`.
- **Left: `main/paths.js`.** `scripts/typecheck.cjs`, `build/app-files.mts`, `test/app-entry.cjs` (which also runs inside
  Electron) and two unit tests require it from the sources before any build, for `staleBuild`. Converting it needs a
  decision first (item 15 below).

## S8, part A. Terminals and agents to TypeScript; `terminals.js` split (14.12.2026, #76)

- **Converted, strict, 0 errors in `main (ts)`:** proc-table, dir-alive, find-program, cmd-shim, paste-files,
  claude-images, tabs, tab-look, attention, tasks-badge, sound, agents, terminals. Main's ceiling is 61 after the merge of
  main (part A alone: 250 → 211).
- **The split of `terminals.js`.** The algorithms are unchanged: the code was moved with TypeScript's "Move to file"
  refactoring. The sorted statement diff of the build against main's shows only module plumbing, re-export getters and
  lazy require paths one level deeper.

  | File | What |
  |---|---|
  | `main/terminals.ts` | the facade: the same 17 exports for the `.js` requirers, no Electron |
  | `main/terminals/launch-spec.ts` | the command line of a tab, the flag and folder rules, MCP files, `checkExtra` |
  | `main/terminals/service.ts` | open, revive, read and write a tab, the openings by plugins and automations |
  | `main/terminals/agent-task.ts` | a task typed into an agent tab, and its screen checks |
  | `main/terminals/dispatch.ts` | a window attached to a terminal, the first-list deadline, `onState` |
  | `main/terminals/tab-view.ts` | what a window receives about a tab |
  | `main/terminals/conversations.ts` | where the Claude and Codex conversations are |
  | `main/terminals/codex-install.ts` | how Codex is started, and which flags it knows |
  | `main/terminals/state.ts` | the shared state object and tables, the structural `Wc` type |
  | `main/ipc/terminals.ts` | registration: the daemon link, the daemon's events to windows, the IPC channels (the only part with Electron) |
  | `main/tabs.ts` | the tab store |

- Also: the tab-icon and agents channels as IPC adapters (`main/ipc/tab-icons.ts`, `main/ipc/agents.ts`).
- **Proof**, after merging main: pack, typecheck, `vp check` 0 errors, 1582 of 1582 unit tests, i18n keys 4,030 uses and
  29 dynamic as at `be28707`, replay 8 of 8, smoke in both channels, the ported checks 13 of 13 on legacy and 5 of 5 on
  effect.
- **Start time**, A B A B against `be28707`, medians of 8: cold window +1.3 %, cold connected +0.8 %, warm window +5.8 %,
  warm connected +6.5 %, tabs window +8.9 %, tabs connected +3.1 %, three tabs −8.3 %.
- **Left:**
  - the split of the wire and the handlers inside `main/ipc/terminals.ts`, which share closures;
  - ports for the launch spec: `findProgram`, the files, `randomUUID` and `env` are still used directly;
  - 62 new lint warnings: the type-aware lint now sees the old code (`no-empty`, `restrict-template-expressions`,
    `no-floating-promises`, …). They are not fixed, to keep the code text unchanged.

## S8, part B. The window and app side of main to TypeScript (14.12.2026, #77)

- **Converted in place, strict, 0 errors:**
  - the entry `main/main.ts`, with its first module `main/hang-watch-first.ts`;
  - the app after the branches, `main/app.ts` (design §3.5);
  - the windows (projects-window, project-window, dashboard-window), tray, notify, toast-reg, window-state, layout,
    win-icon, window-buttons, single-instance, app-scheme, os-rules, legacy-storage, ui-themes, i18n, settings, api-key,
    new-project, projects, project-files.

  Behaviour, journal lines and texts are unchanged, and the export key sets equal the old `module.exports`. With parts A
  and C merged, the `main` typecheck ceiling is 0.
- **The order of start-up is tested on the build.** `test/unit/main-entry.test.mts` checks three things: the sync wrappers
  are in place before `daemon/protocol`; `--automation`, `--automation-batch` and `--tray` load no module of the app; the
  app is required only after the branches. It was red first on two builds broken by hand.
- **The `ELECTRON_OK` list** (`test/unit/main-electron.ts`). S8 converts in place and does not move files
  (main-architecture §5), so the entry, the windows and the tray stay at the root of `main/`. Each module that may load
  Electron is named with its kind and reason: entry, window, ipc, adapter, debt, or types (a type-only import).
  `main-layers.test.mts` unites the list with part A's `IN_PLACE` and main's folder rule. Every name must exist and must
  name Electron, a `types` entry must load nothing at run time, and both lists only shrink. Three application modules
  still take an Electron API and are listed as debts: settings (window zoom, the folder picker), projects (`nativeImage`)
  and notify (`Notification`). Moving them behind adapters is left for later (item 14 below).
- **i18n:** the `tr` wrapper of api-key had a return type that the key collector did not read. The collected keys now
  equal `be28707`'s: 4,030 uses, 3,112 keys, 29 dynamic.
- **A candidate product bug, not fixed:** the 1 s copy poll of the Projects window (`syncCopies`,
  `main/projects-window.ts`) does not skip a copy that `projects:removeCopy` is removing (item 16 below).
- **Proof:**
  - `vp pack`, `node scripts/typecheck.cjs` (main ceiling 0), `vp check` 0 errors, unit 88 files and 1381 tests;
  - replay 8 of 8 on the merged tree;
  - `projects-window` alone: red 3 of 15 runs before the merges, and never in alternating pairs with the base (5 of 5
    each). The two kinds of red are D-021 (`storage:legacy`) and the poll race;
  - smoke on both channels; the ported checks 13 of 13 on legacy and 5 of 5 on `dist/daemon-next.cjs`;
  - start time, A B A B against main, medians of 10 starts per side: window ready −0.9 % cold, +1.0 % warm, +1.8 % with
    three tabs; three tabs attached −10.8 %; private memory at most +3.1 %.

## S12. Docs (14.12.2026)

- This report: the sections for #71 to #77, the checklist, items 12 to 17 below.
- `docs/adr/0007-main-architecture-and-ipc-contract.md` and `docs/adr/0008-plugin-interface-v1.md`, status Proposed: the
  owners accept them.
- `docs/architecture.md`: main after Migration 04 (section 15) and the lines that were no longer true.
- `docs/divergence-register.md`: D-015 to D-027 in order, each with its pull request; D-021 a candidate, D-024 not used;
  the D-018 row no longer breaks the table on GitHub (a `|` inside code split a cell).
- `docs/plan-migration-05-outline.md`: the outline of Migration 05, with the hidden-tabs decision of plan §0.2 and the
  left-overs of 04.
- Stale statements fixed:
  - `docs/main-design.md` §1.7, §3.2, §3.6 and §3.8: the preload is `dist/main/preload.cjs`, not `dist/preload.cjs`;
  - §8.1: the unsubscribes of the three capabilities are real since #74;
  - §7.5: the line numbers in `plugins/automations/app.js` and `plugins/tasks/app.js` are replaced by the function names;
  - the header comment of `contract/index.ts` (a comment, no code): the contract is wired into main and the preload;
  - the register's D-021 text names `main/preload.ts`.
- Left as they are: the same line numbers in the comments of `test/transcripts/meaning.cjs:17-19`.

## For the owners' decision

Each item: what was done, why, and what the other way would be. Nothing here blocks the next steps; each one waits for
an OK or a "change it".

1. **§7.5, the row «Added in S4»: main's folder `<app>\dist\main` is compared as `<app>\main`.**
   - Done: when comparing, the folder is read in both spellings of the separator. It shows up as the file of the launch
     thread `exec-worker.js` in the `edge` record of a thread.
   - Why: from S4 main runs from its build in `dist\main\`; in 1.1.1 it ran from `main\`. The file is the same module
     (`docs/s4-build.md`); only its folder moved.
   - The other way: no row. Then every session that starts the launch thread differs from its baseline. An existing
     baseline is not recorded again (§7.6, `replay.cjs`), so each such session would need a new name and a new
     recording.
2. **§7.5, the rows «Added for the S4 flakes»: of the page's answers to a coarse event, only the last one in a step is
   compared.**
   - Done: `auto:changed` and `tasks:changed` (and their `plugin:event` forms) are compared as "at least one". The page's
     first call of `auto:list`, `auto:summary` or `tasks:list` after such an event is its answer to it. Only the last
     answer of the step and window is compared. The session's own calls of those channels stay at their place.
   - Why: when the event comes is decided by the clock. `auto:changed` is sent at most once per 300 ms, and `fs.watch`
     calls it too. `tasks:changed` comes from a poll every 2 s. So the page reads the state at a moment that differs
     between runs. The seen case: the poll fell between the session's `quickMany` and `remove`. The state the step settled
     in is still compared.
   - The other way: compare every answer. Then `plugins` and `schedule` stay red on a loaded machine by timing, not by
     the program.
3. **§7.5, the row for the hang-watch files `diag/hang-*` (#66).**
   - Done: `diag/hang-*.cpuprofile` and `diag/hang-*.txt` of the data folder are not compared. Every other file of the data
     folder is.
   - Why: the hang trap (`main/hang-watch.js`) writes them when the main thread did not answer, that is under the machine's
     load. It is the same code as in v1.1.1, and its journal line is already left out by a row of S3 part 2. Without the
     row, `agents` was red in CI and `settings` on a loaded laptop.
   - The other way: compare them, and accept a red replay whenever the machine is loaded.
4. **Effect for main is bundled into `dist/effect-main.cjs`, not loaded from `node_modules` (design §3.4).**
   - Done: `build/effect-main.ts` re-exports the modules main uses, and the build bundles them into one CommonJS file of
     about 0.9 MB. Main imports only from `'effect'`, never a subpath, and a test holds this.
   - Why: measured in Electron 45.7.0 as Node (`docs/s7-core.md`), 3 runs each:

     | How main loads Effect | ms |
     |---|---|
     | `require('effect')` from `node_modules` | 514, 513, 537 |
     | `require('effect/<module>')` for the 9 modules | 139, 145 |
     | the whole barrel bundled into one file (5 MB) | 153, 188, 153 |
     | the needed modules bundled, `dist/effect-main.cjs` | 19, 20, 19 |

     Main's start budget to the first window is 590 ms, and the daemon link is made before it.
   - The other way: keep `effect` in `node_modules`, as §3.4 says, and pay about half a second of the start.
5. **D-019: the journal fallback of the full stop asks «Остановить всё?» before it kills.**
   - Done: with no client of the daemon, the full stop takes the pid from its own `daemon.log` and kills that tree by pid
     and start time. Before that, the person gets the question a connected daemon with no list gets today («Остановить
     всё?» with «Демон терминалов не отвечает…»; from the tray «Выключить демона?»). A refusal kills nothing.
   - Why: the kill skips `shutdown`, so the tabs are not written to `sessions.json`. §6.7 does not say whether to ask.
   - The other way: kill without the question, as §6.7 could be read. Then a full stop can lose the open tabs without a
     word.
6. **The new divergence kind `drop` (D-027), and what it stops comparing.**
   - Done: an entry `{ id, session, launch, step, win, drop: "<old channel>" }` in `divergences.json` takes away the
     baseline's calls of that old channel from that window, in that step of that launch. An entry that takes away nothing
     is refused.
   - Why: the window chrome channels of three plugin windows (`auto:look`, `tasks:look`, `dashboard:look` and the others)
     became one set, `pluginWin:*`. A page that sends every channel main listens to now sends each `pluginWin:*` once
     where it sent three channels. The journal lines of the refusals are still compared as a set.
   - What is no longer compared: those calls themselves, in the 19 named places of `crooked-ipc`. Their answers are not
     compared there.
   - The other way: keep one set of chrome channels per window, and then no `drop` is needed.
7. **`terminalusPlugin`: part of the frozen plugin API v1, or not.**
   - Done: the old name still works in the Worker of a user plugin (`renderer/plugin-worker.js:93`) and in the window
     (`renderer/project-page.js:2584`). `docs/plugins-api.md` says it "still works"; `contract/plugin.ts` names it only in
     a comment and has no type for it.
   - The question: if it is part of v1, it stays as long as v1 does. If it is not, it is marked deprecated in
     `docs/plugins-api.md` and may be removed without a new `apiVersion`.
8. **D-021: the app's own `localStorage` loss at the window's close — when to fix it.**
   - What is known: under load a launch's `localStorage` sometimes does not reach the next launch (4 of 100 runs without
     the recorder, 1 of 20 with `flushStorageData()`). The carried-over settings can be lost for good, because
     `legacy-storage.done` is already written. It also shows in the tests: `t1315-moved` red on a loaded machine (the
     check's writes just before `w.destroy()` do not persist: 1 of 34 local effect runs, once in CI), and a second
     `storage:legacy` within one launch of `projects-window`. Neither is forgiven in the tests.
   - The fix proposed: write `done` only when a later launch reports that it sees the mark. Its red-first case needs about
     150 runs.
   - The question: make it in Migration 04, or later.
9. **Two decisions the orchestrator took inside S5.**
   - **D-025:** `plugin:call` is served from the start of the app, not after the first project window. Why: the Projects
     window calls the core parts before any project window is open. The cost: a crooked call there now gets an answer
     instead of Electron's rejection. The other way: register the channel with the first project window, as in 1.1.1, and
     give the Projects window channels of its own.
   - **A command's name is the full old channel name** (`plugin:call('credits', 'credits:grants', …)`). Why: it collides
     with no command of a bridge part of the same plugin (tasks has `summary` and `open`), and the sender check refuses
     with the old name, so the refusal lines stay as they were. The other way: short names such as `list`, as in the
     example of §7.6.
10. **The new journal line «опрос не запущен: …» (S7 part 3), and timer callbacks that throw on `main-clock`.**
    - Done: a limits poll whose `start()` throws writes «<what>: опрос не запущен: <error>» and ends. In 1.1.1 the throw
      went from the timer into Electron's uncaught handler. The wording is the executor's choice.
    - Not done: a callback that throws inside a timer of `main/main-clock.ts` ends its fiber without a word; in 1.1.1 the
      same throw from a `setTimeout` reached the uncaught handler. This was read in the code, not tested: none of today's
      callbacks throws.
    - The question: is the line's wording right, and should a throw on `main-clock` write a journal line too.
11. **The names `WorkerToPlugin` and `PluginToWorker` in `contract/plugin.ts`.**
    - What they are: `WorkerToPlugin` is the messages from the window to the plugin's Worker; `PluginToWorker` is the
      messages from the Worker to the window (`docs/plugins-api.md`). The names do not say "window", so they read as if
      both ends were the Worker.
    - The question: keep them, as v1 is published and frozen, or rename them, for example to `WindowToWorker` and
      `WorkerToWindow`, before anyone outside uses the types.
12. **D-022: the numbers of the `term:log` limit (#73).**
    - Done: a page's journal line is cut at 2,000 characters. A window may write 60 lines in a burst, then one line per
      second. When it may write again, one line says how many were dropped (`main/ipc/page-log.ts`).
    - Why the burst: a window writes 26–28 lines of its own when it opens. With one line per second from the start, those
      lines would be dropped at every open.
    - What the answer said: `docs/answers-04-s3.md` §2 asked for "a cap per line and a rate limit, like the sender check's
      one line a second". The burst of 60 is the executor's addition.
    - The question: keep 2,000, 60 and one per second, or change them.
13. **D-017: the lines of the first seconds come up to 1.5 s later (#73).**
    - Done: the contract's schemas load 1.5 s after the first data call. A call made before is kept in a queue and checked
      when they load, so its line «вызов <ch>: данные не по договору …» is written up to 1.5 s after the call. The call
      itself is not delayed: the check does not hold the handler (`main/ipc/adapter.ts`, `checkPayload`). The queue keeps
      at most 200 calls (`MAX_PENDING`); a call past that before the load is not checked.
    - Why: the pages call with payloads while they load. The schemas (`dist/contract-main.cjs`, about 18 ms by the code's
      comment) load after the first window is up, out of the way of the start. The start within main, as the pull
      request gives it: cold 616 / 616 ms, warm 588 / 585 ms, three tabs 724.5 / 730 ms.
    - The other way: load the schemas before the first call, and pay that load in the start.
14. **The `ELECTRON_OK` list: application modules that still load Electron (#76, #77).**
    - What remains: `settings` (the zoom of windows, `settings:changed` to every window, the system look, the folder
      picker), `projects` (`nativeImage` for Orca's project picture), `notify` (`Notification`) as `debt` in
      `test/unit/main-electron.ts`; and `attention`, `tasks-badge`, `sound` in `IN_PLACE` of
      `test/unit/main-layers.test.mts`. Both lists only shrink.
    - Why: S8 converts in place and does not move files (main-architecture §5).
    - What it means for plan §7: the item "the import test finds no `electron` outside the entry, the windows and the
      adapters" is not met.
    - The question: move them behind adapters in 04, or in Migration 05 or later (the outline of 05 lists it).
15. **`main/paths.js` stays JavaScript (#75).**
    - Why: these loaders require it from the sources before any build, for `staleBuild`: `scripts/typecheck.cjs`,
      `build/app-files.mts`, `test/app-entry.cjs` (also run under Electron) and two unit tests. A `.ts` there needs a
      build that does not exist yet at that moment.
    - What it means for plan §7: the item "no JavaScript left in `main/`" is not met by one file.
    - The options, as the executor sees them (not tried):
      1. keep `paths.js` as the one named JavaScript file of main, with a test that it stays the only one;
      2. move `staleBuild` into a small JavaScript file outside `main/` (for example under `build/`), and convert the rest
         of `paths.js` to `paths.ts`;
      3. load `paths.ts` from the sources through Node's type stripping. Whether the Node of Electron 45 does this is not
         checked.
16. **A candidate product bug: the copy poll of the Projects window races `projects:removeCopy` (#77).**
    - What happens: `syncCopies` in `main/projects-window.ts` polls the copies every second, and it does not skip a copy
      that `projects:removeCopy` is removing: the set `copying` is not checked there. When the poll sees the folder gone
      first, it removes the project from the list and writes «копия … удалена без окна» instead of the handler's «удалена
      копия». The code is the same in `be28707`, so S8 did not bring it.
    - Seen: the transcript `projects-window` caught it once in 15 runs.
    - The question: fix it as a D-entry (the poll skips the copies in `copying`), with its red-first case, or leave it.
17. **The divergence kind `relog` (D-022, #73), and what it stops comparing.**
    - Done: an entry `{ id, session, launch, step, relog: { from, to } }` in `divergences.json` replaces the baseline's
      journal line `from` by `to` in that launch and step. An entry that replaces nothing is refused
      (`test/transcripts/replay.cjs`).
    - Why: D-022 writes a page's 100 kB line in another form, cut with «… (обрезано, …)», so the baseline's line can no
      longer match.
    - What is no longer compared: the baseline's text of those 3 lines in `crooked-ipc`; the new line `to` is compared in
      its place.
    - The question: accept `relog` as a kind of the register, beside `add` and `drop` (item 6).
