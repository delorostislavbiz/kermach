# Migration 04 — report

The executor's report on `docs/plan-migration-04.md`, a section per step. A Ukrainian copy is `migration-04-report.uk.md`.

## The definition of done (plan §7), as a checklist

Ticked only when checked, with the step that did it. State on 14.12.2026, after #107; what is still missing is written
under the item.

- [ ] **No JavaScript left** in `main/` or `bin/lib/`, and none of the old `daemon/*.js`: the shipped hook scripts are
      bundles built from TypeScript. `scripts/typecheck.cjs` has no baseline project left, and every project is at 0 errors.
  - Done: `bin/lib/` is gone and the CLI is `bin/src/kermach.ts` (S9, #62); the hook scripts and `credits-tab` are bundles,
    and `daemon/src/*.ts` build the four shared files (S9, #62); main is TypeScript, and `main/paths.js` too: it is
    `main/paths.ts`, and the stale-build check is `build/stale-build.cjs` (#96); `scripts/typecheck.cjs` has no baseline
    project left, its ceilings are `{}` (#96).
  - Missing: `daemon/client.js` and `daemon/protocol.js` stay hand-written JavaScript. The owners accepted this for 04
    (`docs/answers-04-s10.md` §2, the note on decision 13; #64). Building them from TypeScript, and a self-contained
    `update-stop.js`, go on the list for after 05.
- [x] **The contract is complete:**
  - [x] every channel is in `contract/`, and the channel-set test is green (S6, #73: the smoke asserts all 93 channels
        registered);
  - [x] no `ipcMain` handler sits outside it (S6, #73: `test/unit/ipc-only-adapter.test.mts`, its "not yet" list empty);
  - [x] no channel is owned by a single plugin in the preload (S5, #67).
- [x] **The boundaries of §3.4:**
  - [x] the import test finds no `electron` outside the entry, the windows and the adapters: settings, projects, notify,
        attention, tasks-badge and sound take Electron through ports, and both lists (`debt` of
        `test/unit/main-electron.ts`, `IN_PLACE` of `test/unit/main-layers.test.mts`) are empty (#93). The test checks
        `electron` only; see item 22 of «For the owners' decision»;
  - [x] the handlers hold no algorithms: `main/ipc/terminals.ts` is only the wire (20 channels, the sender check), and the
        bodies are in `main/terminals/handlers.ts`, which imports no Electron (#86);
  - [x] the launch spec of a tab is pure and unit-tested: `main/terminals/launch-spec.ts` gets its ports (`findProgram`,
        the files, `randomUUID`, `env` and the rest), and `test/unit/launch-spec.test.mts` names it (#86);
  - [x] `docs/main-architecture.md` is written (S2, #47).
- [x] **Every preload subscription returns an unsubscribe,** and the window close/reopen test leaves no listener behind.
  - Done: every `on*` member returns an unsubscribe (S6, #73), and the three capabilities return the real one (#74);
    `test/smoke/listeners.cjs` opens and closes each kind of window five times and counts the listeners: no leak found
    (#95).
- [x] **The plugin interface is v1:**
  - [x] `host.bridge` is gone (S5, #67);
  - [x] all 14 `plugin.json` have `apiVersion` (S5, #67);
  - [x] `contract/plugin.ts` and `docs/plugins-api.md` are published (S5, #67); since #85 `terminalusPlugin` is typed and
        deprecated, and the types are `WindowToWorker` and `WorkerToWindow` (the old names are `@deprecated` aliases);
  - [x] a user plugin from before 04 still loads (a test fixture; S5, #67).
- [ ] **One `MainRuntime`,** and no `NodeRuntime.runMain`. Outside the thin Electron wrappers, the Effect modules have no
      `setTimeout`, `setInterval`, hand-made `new Promise` or empty `catch` (a script counts them). Every module of §2 has
      domain tests on `TestClock`.
  - [x] one `MainRuntime` (S7, #64, #71), and `main/` has no `NodeRuntime`;
  - [x] the script that counts is `scripts/check-effect-hygiene.cjs`, run by `test/unit/effect-hygiene.test.mts`: 16 found
        in 7 modules, 4 moved onto Effect, 12 stay in its allow list, each with its reason (#84);
  - [x] TestClock tests in `test/main-domain/` for the daemon link, exec-worker, hang-watch, the host, the limits polls,
        `main-clock`, the Telegram poll, `update-net`, the worktree retry (S7, #64–#72) and the plugin lifecycles (#91,
        `plugin-life.test.mts`, 9 tests);
  - Missing: the lifecycles of plugin main parts are not on Effect scopes. `PluginLifecycles` of design §4.3 was never
    built, and #91 tests the plain bridge as it is (item 19 of «For the owners' decision»). The counter does not see
    `.catch(() => {})` and `on('error', () => {})` (item 20).
- [ ] **The test gates are green,** with each quarantine entry justified:
  - [x] transcripts, golden, ported and smoke: green in CI on every pull request merged since #77, by the required checks
        `checks` and `golden`; `main` at `658d64f` has both green. The install smoke ran once on a branch, by hand:
        `release-win.yml` at `de63934`, run 49307720447, «INSTALL SMOKE: ok» (#96);
  - [x] the whole update path, end to end, on the built app in CI: release list, pick, download, sha256, installer started
        with `/S /CLOSEAPP`, and the bad cases (#106; D-030: a `-mac` tag is ignored on Windows by its tag);
  - [x] the install smoke on a release, and the update from 1.1.1 to the draft of 1.2.0 (S11). The tag `v1.2.0` is on
        `46f748a`; `release-stable.yml` built the draft with the install smoke green (run 49406894547 on the tag, updates from 1.0.9
        and from 1.1.1, #111).
        Rostyslav updated his live app from 1.1.1 to the draft with tabs open: every tab came back and its conversation
        resumed. 1.2.0 was published on 15.12.2026 (14:36 UTC).
  - [x] 1.2.0 is now a release users update from: `release-stable.yml` downloads it too, pinned by the sha256 of its
        published `Kermach-Setup.exe` (`aeb9244e…d9d1`), and the install smoke updates from it (#116).
- [ ] **Perf is within +10 % of the baseline,** and the start after a reboot is measured (S10).
  - [x] the start within +10 % of a fresh 1.1.1: cold +7.1 %, warm +8.0 %, three tabs +5.6 % (S10, #80, #88, #89; `main` at
        `88b89e6`, two sittings). Accepted by the owners on 14.12: the three-tab row at +11.2 % in the final sitting on
        a loaded machine, +5.6 % in #89. The quiet re-measure (#107) is within on all three rows (+8.8 %, +9.8 %, +8.7 %).
        The rule stays for 05: every pull request that touches main's start is measured against a fresh 1.1.1;
  - [ ] the start after a reboot. Missing: six restarts of the owner's machine; `perf-reboot.cjs` is ready and the two
        apps are staged again (#89). The runs are Rostyslav's, over his ordinary restarts, and they do not hold the tag
        (`docs/answers-04-s11.md` §1).
- [ ] **1.2.0 is out:** tried as its draft on the owner's live app for a couple of hours (not days; the owners' decision,
      `docs/answers-04-s11.md` §2), with the once-lines ticked, then published (S11). 1.1.1 was published on 14.12.
      Missing: the tag `v1.2.0`, which the owners put; the draft appears after that.
- [x] **The docs are done:**
  - [x] the report in English and Ukrainian (S12), with the S10 section and this checklist brought up to date after #100;
  - [x] ADR 0007 and ADR 0008 (S12; both Accepted: ADR 0008 by #85, ADR 0007 by #95);
  - [x] the register (S12; D-028 and D-029 added);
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
  install smoke. In S4, `process.setSourceMapsEnabled(true)` was the first line of main; since #88 it is called only in a
  development build, when the entry's own map is beside it (`main/hang-watch-first.ts`).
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
  took an Electron API and were listed as debts: settings (window zoom, the folder picker), projects (`nativeImage`) and
  notify (`Notification`). They moved behind adapters in #93 (item 14 below), so both lists are empty now.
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

## S10. The measure of main against 1.1.1 (14.12.2026, #79)

`docs/migration-04-measure.md`. Main at `2068d6f` (all of S3 to S9 merged) against a fresh build of `v1.1.1` in the same
sitting; two sittings of the same method, in both orders; the stop rule was written before the second sitting; the
medians of both sittings pooled, n = 18 a side. No product code was changed for it.

- **The result: the perf gate was not met.** The first window was later than a fresh 1.1.1 by +13.5 % cold, +14.8 % warm
  and +13.8 % with three tabs; the limit is +10 %. Within it: the third tab attached (+4.9 %), the echo, the memory, the
  first line of JavaScript and the daemon alone. The warm connect to the daemon was +22.1 % (72 ms); it is not a row of
  the budget.
- **How the drift went unseen.** S4 was within budget against a fresh 1.1.1. S6 and S8 were each measured against the
  main before them, not against 1.1.1 as design §10 asks, so the small steps added up (`docs/answers-04-s10.md` §1).
- **The causes found** (#80, #88). A bisection of the merges, A B A B in one sitting, separates only S9 → S7-1, about
  +33 ms of the warm connect; S6 (about +10 ms) and S8 (about +20 ms) overlap. The CPU profile of the warm start, from
  the entry's first line to the connect line, and then the candidates one by one, gave three causes:
  - **The Effect bundle** was 0.89 MB, because `export * as` kept every member of a module: about 14 ms to compile and
    6 ms to run. Each module is now an object of only the members main uses, 0.28 MB (#80). A new case of
    `main-build.test.mts` fails on a member that main uses and the bundle lacks.
  - **The require extensions.** 114 modules were loaded before the connect against 78 in 1.1.1: +22 ms to compile and
    +19 ms of `stat`, `lstat` and reads in the loader. The build now gives each extensionless relative `require` the
    extension Node would find (#80).
  - **The source maps,** 5.5 to 9 ms of the first window (in the profile, 7.5 ms in `maybeCacheSourceMap`, which scans
    every file loaded after `setSourceMapsEnabled(true)`). The production build has no maps now (#88, below).
  - Tried and left as they were: deleting only the `.map` files, and making rolldown's `__toESM` interop run once per
    module. Neither helped.
- **The result after the fixes.** #80 alone brought the pooled numbers within +10 % by 1 to 6 ms, but sitting 2 alone was
  still over on cold (+10.1 %) and three tabs (+11.2 %), so that was not yet enough. After #88, main at `88b89e6` (with
  #83 to #87 in it) against a fresh 1.1.1, two sittings pooled, n = 18 a side (#89):

  | Measure | v1.1.1 | main `88b89e6` | main vs v1.1.1 | Limit |
  |---|---|---|---|---|
  | first window, cold | 579 ms | 620 ms | +7.1 % | 637 ms |
  | first window, warm | 547 ms | 591 ms | +8.0 % | 602 ms |
  | first window, three tabs | 690 ms | 728.5 ms | +5.6 % | 759 ms |
  | third tab attached | 1167.5 ms | 1162.5 ms | −0.4 % | — |
  | connected to the daemon, warm (not a budget row) | 327.5 ms | 374.5 ms | +14.4 % | — |

  Each sitting alone is within the limit too; the worst is +9.6 %, three tabs in sitting 2. The memory, the first line of
  JavaScript and the daemon alone stay within it. The echo was not run again: `dist/daemon-next.cjs` is byte-identical to
  the one S10 measured (+4.1 %).
- **What is still over 1.1.1, and why it is not fixed.** The warm connect is +14.4 % (about 47 ms), and the first window
  is 38 to 44 ms later. Most of it is the Effect link (its bundle, its first fiber run, its four files) and main split
  into more files. Both follow from decisions already taken, and no single cause is left. The owners ruled out blind
  tuning (`docs/answers-04-s10.md` §1). #90 measured the source-map candidate again in a quiet sitting, because the first
  A/B of #89 overlapped another agent's tests: the maps off are earlier on every row, by 4 to 28 ms. The verdict stands.
- **The start after a reboot is not measured yet.** It needs six restarts of the owner's machine. The two apps for
  `perf-reboot.cjs` are staged again from these two builds, and each was started once (661 and 691 ms, no errors). The
  steps are in the Ukrainian report, «Кроки для Ростислава».
- **The final sitting.** Main `658d64f` was measured once more before the tag `v1.2.0` (#102), against a fresh
  v1.1.1, 18 starts a side in two sittings. Cold start +6.9 %, warm start +9.2 %, the project window with three tabs
  **+11.2 %** (794 ms against the limit 785.4 ms). So the three-tab row is over the +10 % limit; the other rows are
  within it. The three-tab row moved between the two sittings (+14.6 % and +7.9 %), and the machine was busier than in
  earlier sittings: v1.1.1 itself was slower too. Nothing was tuned after the result, by the stop rule: the numbers go to
  the owners. The detail is in `docs/migration-04-measure.md`, «The final sitting before v1.2.0».
- **The quiet re-measure.** The same measure was repeated on a quiet machine (a wait for under 15 % processor and over 9 GB
  free before each block of nine runs), 18 starts a side in two sittings, nothing tuned. Cold start +8.8 %, warm start
  +9.8 % (610 ms against the limit 611.1 ms), the project window with three tabs **+8.7 %** (745 against 754.1 ms): all
  three within +10 %. Sitting 2 alone had warm at +10.6 % and three tabs at +10.0 %. The warm connect is +15.9 %, as
  before. The detail is in `docs/migration-04-measure.md`, «The quiet re-measure before v1.2.0».
- **The owners' decision:** accepted by the owners on 14.12: the three-tab row at +11.2 % in the final sitting on a loaded machine, +5.6 % in #89
  (`docs/answers-04-s11.md` §1). The quiet re-measure, run after the decision, has all three rows within the limit.

## After the owners' answers to S10 (`docs/answers-04-s10.md`, #81)

#81 is the owners' document. It accepted the S10 measurement and not its result, accepted ADR 0007 and ADR 0008, and
decided the 17 items. Below, what was done, by the owners' list of §3, and the pull requests that were not on it. Each
was merged by the required checks.

| Pull request | The owners' item (§3) | What |
|---|---|---|
| #80 | A (1) | the Effect bundle 0.89 → 0.28 MB; explicit require extensions |
| #88 | A (1) | no source maps in the production build; `build:dev` turns them on |
| #89, #90 | A (1) | S10 measured again: the gate is met; the maps candidate once more in a quiet sitting |
| #83, #95 | A (2) | a failing fiber writes its line; D-029 |
| #95 | A (3) | the close-and-reopen test of main's listeners |
| #96 | B (1) | `main/paths.ts`; `build/stale-build.cjs` |
| #93 | B (2) | Electron in six modules behind ports |
| #86 | B (3), (4) | the terminal channels' wire apart from the handlers; the launch spec behind ports |
| #84 | B (5) | the hygiene counter; four hand-made waits moved onto Effect |
| #91 | B (6) | TestClock tests for the plugin lifecycles |
| #87 | B (7) | the limit providers' `fetch` and `get` through `Http`; Telegram's PowerShell through `Processes` |
| #85 | B (8) | the renames, `terminalusPlugin`, ADR 0008 |
| #82 | B (8), item 16 | D-028: the copies poll |
| #92 | B (10) | `pnpm start` |
| #94, #98, #99, #100 | none | fixes found by CI (below) |

### Part A, before the tag

1. **The perf work (#80, #88, #89, #90).** The numbers are in S10 above. #88 made the split the owners described:
   - the default build, `vp pack`, which CI tests and the installer ships, is the production one: `build/pack-main.mjs`
     builds main with `sourcemap: false`, and `build/app-files.mts` stops copying maps;
   - `build:dev` (`vp pack && vp pack -F main --sourcemap`) is the development build, and `pnpm start` runs it. The build is
     chosen by the script, not by an environment variable. Its code is the production code line for line: each of the 97
     files gets one `//# sourceMappingURL` line at the end;
   - `main/hang-watch-first.ts` turns the maps on only when the entry's own map is there. The false comment «as in 1.1.1»
     is gone: 1.1.1 had no maps;
   - `release-win.yml` and `release-stable.yml` build main again with maps after the installer and keep
     `dist/main/**/*.map` as the artifact `main-source-maps` (90 days);
   - `build/smoke-install.cjs` checks that the installed `main.js.map` is absent; `test/unit/main-build.test.mts` checks
     the build has no map beside any file; design §3.7 says so.

   From now on every pull request that touches main's start is measured against a fresh 1.1.1.
2. **A throw is not silent (#83, #95; item 10).** A fiber of main that fails or dies writes one line to `main.log`;
   interruption writes nothing. The lines come from the Fibers runner (timer callbacks too), `forkPoller`, `inAppScope`,
   the hang watch's tick, the link's poll after a break, the link's start, `start()`, the first window's step and the load
   of `app.ts`. The three start-critical ones (the link's start, `start()`, the first window) then pass the error to
   Electron's uncaught handler, as 1.1.1 did for an uncaught error.
   - What was silent: a member missing from `dist/effect-main.cjs` made `start()` throw inside a promise. That was an
     unhandled rejection with no window, no line and no error box. 1.1.1 had the same shape.
   - `test/main-domain/fiber-log.test.mts`: red first, 9 of 12. The probe seam `KERMACH_TEST_DEFECT=start|link-start` is
     read only when `app.isPackaged` is false. A sweep of all 60 bundle members is in the proof folder.
   - Start time, A B A B against main, 3 sittings of n = 30: warm first window 601 → 603.5 ms (+2.5 ms, p ≈ 0.29).
   - #95 wrote it into the register as **D-029** (the row names the 1.1.1 behaviour: a throw from a timer reached the
     uncaught handler and an error box, a rejected promise gave only Node's warning).
3. **The close-and-reopen test (#95).** `test/smoke/listeners.cjs`, run by `test/smoke/run.cjs` in both channels. The
   Projects window, the Dashboard, the Tasks and Automations windows, and the project window with three shell tabs are each
   opened and closed five times while another window keeps the app up. Counted with the window open and after it closed;
   nothing may grow against cycle 2:
   - `ipcMain` listeners per channel and its invoke handlers; the listeners main adds to `app`, `nativeTheme`, `screen`,
     `powerMonitor`, `process`, the sessions and the windows; the adapter's channels;
   - DaemonLink's `onClient` subscribers, each wire client's listeners, attach subscriptions not detached, live clients;
   - MainRuntime's running root fibers; the tables of `main/terminals/state.ts` and the plugin main parts.

   In the project window one daemon `updated` gives the same `term:changed` count each cycle, and each close writes
   «главная часть остановлена» once per main part it ends. Red first: leaks planted in main for one run (app, `ipcMain`,
   `nativeTheme`, a wire client, a fiber, a state table, double delivery, growing listeners per new window); every window
   kind went red, then the plants were removed. `test/main-domain/window-scope.test.mts` covers the pure part
   (`main/terminals/dispatch.ts`); it was red with the first-list timer left uncleared. **No leak was found in main**, and
   main's code is not changed by #95. The same pull request writes the owners' ADR 0007 decisions into the ADR (Accepted)
   and the decision on D-021 into the register.
4. **This section and the checklist** (this pull request).

### Part B, «04-finish»

1. **`main/paths.ts` (#96, item 15 option 2).** `build/stale-build.cjs` is plain CommonJS and requires nothing of `main/`; it
   holds `staleBuild`, `staleScripts` and `SCRIPT_BUILDS`, moved as they were. The rest of `paths.js` is `main/paths.ts`,
   built to `dist/main/paths.js` with the same exports (`build/smoke-install.cjs` requires it there). The baseline project
   `main` leaves `scripts/typecheck.cjs`. The start (warm first window, A B A B, 10 blocks, three sides) shows the branch
   does not differ from main. The install smoke on the branch (run 49307720447) is «ok», with «main's paths exist in the
   installed app» and «main ships no source map».
2. **Electron behind ports (#93, item 14).** `SettingsHost`, `Pictures`, `Toasts`, `Taskbar` (for attention and
   tasks-badge) and `Beeper` are ports declared where they are used; the live ones are `main/adapters/electron/settings.ts`,
   `projects.ts` and `signals.ts`, loaded at the first use, so the probes that replace Electron (`Module._load`, t2059) and
   the recorder's replaced methods still reach it. `IN_PLACE` is `{}` and the `debt` kind is gone;
   `test/unit/electron-ports.test.mts` has 11 cases on fake ports. Start time: against main without the change, 20 a
   side, first window 696 → 685 ms: no added start time.
3. **The wire apart from the handlers (#86, item 3).** `main/ipc/terminals.ts` registers the 20 channels of the group,
   checks the sender, takes the project from the sender's window and calls one handler. The bodies, and what were the
   closures of `register` (the daemon link and its events to the windows, the early-input queue, the sleep threshold), are
   in `main/terminals/handlers.ts`, which gets Electron through a `TermWindows` port and imports none.
   `test/unit/terminals-wire.test.mts` holds it.
4. **The launch spec behind ports (#86, item 4).** `main/terminals/launch-spec.ts` is pure: `launchSpec(ports)` gets
   `LaunchPorts` and returns `checkExtra`, `launchWith`, `wakeOf`, `bypassOff` and `bypassOffText`. The live ports are in
   `main/terminals/launch-live.ts` (each reads its module or `process.env` when called, because the ported checks replace
   `findProgram` on the exports); the MCP files are in `main/terminals/mcp-files.ts`. `test/unit/launch-spec.test.mts` gives
   the exact spec of claude, codex, credits, shell, grok and agy, and the plugin cases, on fake ports.
5. **The hygiene counter (#84, item 5).** `scripts/check-effect-hygiene.cjs` counts `setTimeout`/`setInterval`,
   `new Promise`/`Promise.withResolvers` and empty `catch` (a comment inside does not fill it) in every TypeScript module of
   `main/` that imports Effect. The allow list is keyed by file, kind and line, each entry with a reason; a new hit or a
   stale entry fails `test/unit/effect-hygiene.test.mts`, which also runs the counter on a fixture of each kind. On
   `50dc2f3` it found 16 in 7 modules (daemon-wire 3, processes 2, main-clock 3, exec-worker-life 2, update-net 4,
   limits-pollers 1, hang-watcher 1), so the owners' expectation was right for daemon-wire and processes and was corrected
   for the rest. Four waits moved onto Effect with the same answers and lines (`promiseOf` in main-clock, `stopWithin`
   and `settleWithin` on `Effect.timeoutOrElse`, the updater's `getText`, `openPipe` as `Effect.callback`); 12 stay, with
   their reasons in `docs/s7-core.md`.
6. **TestClock tests for the plugin lifecycles (#91, item 6).** `test/main-domain/plugin-life.test.mts`, 9 tests: the real
   bridge drives a fixture main part shaped as the Git plugin's, and its timers run on a MainRuntime with the TestClock.
   They cover the attach at the first call, the idle end, the stop on window close, a failing factory, a hanging stop, a
   `stop()` that throws, a `handle` that never answers, `plugin:event` from a plugin timer, a part without `stop()` and the
   quit. **They test the plain bridge as it is.** Not tested, because the code has no such timer: a ready timeout of the
   factory, a grace time of `stop()`, a restart or back-off, timeouts of `plugin:call` and `plugin:event`. Test-only; no bug
   found. This is item 19 of «For the owners' decision».
7. **`Http` and `Processes` for the rest (#87, item 7).** The limit providers' `fetch` and `https.get` go through
   `Http.fetch` and `Http.get` (the platform's own, looked up at each call, so the transcripts' recorder still sees them),
   and `ps()` of `telegram.ts` through `Processes.execFileThread`. antigravity's own local `https.request` stays behind its
   own port. All 8 transcript sessions are green; the transcripts record none of these calls.
8. **Items 7, 11 and 16 (#85, #82).** `WorkerToPlugin` → `WindowToWorker` and `PluginToWorker` → `WorkerToWindow`, with
   the old names as `@deprecated` aliases (three compile-time assertions and a unit case hold that they are the same
   types); `terminalusPlugin` is typed in `contract/plugin.ts` as `TerminalusPlugin`, `@deprecated`, and
   `docs/plugins-api.md` says «deprecated, works in v1». ADR 0008 is Accepted with both written in;
   `docs/main-design.md` §3.4 says Effect for main is bundled. Item 16 is D-028 (#82, below).
9. **Not done: the Russian comments of `main/hang-watch.ts`.** They lie inside the `WORKER` code string, and the
   transcript recorder names an eval Worker by the sha256 of its code (`test/transcripts/record.cjs`, line 342 now).
   The baseline pins the hash of 1.1.1. Translating them turned the `plugins` session red (`edge worker eval:sha256`
   differs; found by #85). The owners choose (item 18 of «For the owners' decision»). The second part of item 9, the false
   «as in 1.1.1» in `hang-watch-first.ts`, is done in #88.
10. **`pnpm start` (#92, item 10).** `start` is `scripts/start.cjs`: the development build, then Electron on a sandbox:
    `KERMACH_CHANNEL=next`, `KERMACH_DATA=.sandbox/data` of the tree (git-ignored) and a pipe `kermach-dev-<hash of the
    tree>`. `KERMACH_CHANNEL=stable` by hand passes through with no sandbox; any other word is refused. In channel next the
    update check answers `none` with no request, the Task Scheduler is never called and tab-event automations are not
    attached; a live hidden run confirmed all three, with the installed apps' data, pipes, scheduled tasks and the
    `settings.json` and `config.toml` of Claude and Codex unchanged. `test/unit/start-script.test.mts` has 12 cases. The
    Development sections of `README.md`, `README-uk.md` and `CONTRIBUTING.md` are corrected.

### CI fixes found on the way

- **D-028 (#82): the copies poll leaves copies being made or removed to the handlers.** The once-a-second poll of the
  Projects window did not look at the `copying` set of `projects:copy` and `projects:removeCopy` (same in 1.1.1). Seen in
  the CI of #80 (a copy dropped with «… удалена без окна») and of #67 (the copy never listed). The round moved to
  `main/copies-poll.ts`, which has no Electron: a project being copied is not listed, a copy being removed is not dropped,
  and the mtime is not kept. With no handler at work nothing changes, and the baselines are unchanged.
  `test/main-domain/copies-poll.test.mts` was red first 5 of 6, green 6 of 6.
- **The build check after `pnpm start` (#94).** After a development build `dist/main/` holds a map beside each file, and
  `main-build.test.mts` failed on the first one. The check now tells the builds apart by the files: a file built for
  development names its map in its last line. Locally either build passes when it is whole; a map beside a file that does
  not name it is still an extra file; on CI only the production build passes. Also: README.md and README-uk.md say pnpm 12,
  as `package.json` pins.
- **Two timing rows of the transcripts, not product races (#98, #99).** `projects-window`, step `group-add`: the session
  added the second group before the page's calls for the first were answered; the step now waits for the page's
  `projects:list`. `plugins`, step `dashboard-close`: the dashboard's timed collection (every 5 s, as in 1.1.1) came 100 ms
  before the step began, and a little later it fell into the next one; `dashboard-calls` now ends after the next timed
  collection. Both found their cause in the run's own transcript and were held deterministically, locally; the baselines
  and `meaning.cjs` are not changed; each session green 10 of 10 in a row.
- **Issue #97, and #100 (`Refs #97`).** Twice a `ported` job hung until the 45-minute cap (run 352 `ported (effect)`, run
  335 `ported (legacy)`), the log lost. #100 makes a hang visible and ends it sooner: `ported.cjs` prints a `start` line
  before each check, limits `Get-CimInstance` (60 s) and `taskkill` (30 s), and marks a check that ran 300 s;
  `test/golden/watch-ported.cjs` prints the elapsed time, the free memory and this run's live processes every 30 s after
  the first 120 s; both ported steps have `timeout-minutes: 15` and the job cap is 20 minutes. Proved on a forced stall,
  old code against new. **The cause is not found, and the issue stays open** until the next hang's live log names the
  running check and the memory left. The 20-minute job cap is the protection to count on: if the runner's worker stops
  answering, the step limit may never fire.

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

**Items 1 to 17 were answered by the owners on 14.12** (`docs/answers-04-s10.md` §2). Accepted as they were: 1, 2, 3, 4,
5, 6, 9, 12, 13 and 17. Decided otherwise or with a change, and done: 7 (part of v1, deprecated; #85), 8 (not in 04,
with 05), 10 (a throw on `main-clock` writes a line; #83, #95), 11 (renamed now; #85), 14 (finish in 04; #93), 15
(option 2; #96) and 16 (a bug; D-028, #82). Items 18 to 22 are new, from the work after the answers.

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
     about 0.9 MB when it was measured (0.28 MB since #80, which keeps only the members main uses). Main imports only from
     `'effect'`, never a subpath, and a test holds this.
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
    - The owners' answer: the wording is accepted, and yes, a throw writes a line. Done in #83 and written down as D-029
      in #95.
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
    - What it meant for plan §7: the item "the import test finds no `electron` outside the entry, the windows and the
      adapters" was not met.
    - The owners' answer: finish it in 04. Done in #93: the six modules take Electron through ports whose live side is in
      `main/adapters/electron/`, and both lists are empty. The item is met.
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
    - The owners' answer: option 2. Done in #96: `main/paths.ts`, and `staleBuild` in `build/stale-build.cjs`.
16. **A candidate product bug: the copy poll of the Projects window races `projects:removeCopy` (#77).**
    - What happens: `syncCopies` in `main/projects-window.ts` polls the copies every second, and it does not skip a copy
      that `projects:removeCopy` is removing: the set `copying` is not checked there. When the poll sees the folder gone
      first, it removes the project from the list and writes «копия … удалена без окна» instead of the handler's «удалена
      копия». The code is the same in `be28707`, so S8 did not bring it.
    - Seen: the transcript `projects-window` caught it once in 15 runs.
    - The question: fix it as a D-entry (the poll skips the copies in `copying`), with its red-first case, or leave it.
    - The owners' answer: it is a bug. Fixed as D-028 in #82 (the poll leaves a copy being made or removed to the
      handler; red first 5 of 6).
17. **The divergence kind `relog` (D-022, #73), and what it stops comparing.**
    - Done: an entry `{ id, session, launch, step, relog: { from, to } }` in `divergences.json` replaces the baseline's
      journal line `from` by `to` in that launch and step. An entry that replaces nothing is refused
      (`test/transcripts/replay.cjs`).
    - Why: D-022 writes a page's 100 kB line in another form, cut with «… (обрезано, …)», so the baseline's line can no
      longer match.
    - What is no longer compared: the baseline's text of those 3 lines in `crooked-ipc`; the new line `to` is compared in
      its place.
    - The question: accept `relog` as a kind of the register, beside `add` and `drop` (item 6).

18. **The Russian comments of `main/hang-watch.ts`: keep them, or accept a new hash (part B item 9; #85).**
    - What: the owners asked for the moved Russian comments (lines 46–47, 50, 67 and 94) in English. They lie inside the
      `WORKER` string (`main/hang-watch.ts`, from line 34), and the transcript recorder names an eval Worker by the
      sha256 of its code (`test/transcripts/record.cjs:342`). The baseline holds the hash of 1.1.1's code. Translating the
      comments changes the string, `edge worker eval:sha256` differs, and the `plugins` session is red (tried in #85).
    - The options: (1) keep these few comments in Russian, with a line saying why; (2) translate them and accept the new
      hash through the transcript rules (a record of the change, and the baseline).
    - The executor's view: (1) costs a handful of comments inside a string that the test pins; (2) changes the oracle's
      baseline for a comment.
    - **Done (#113):** option 1; one English line before the string says why.
19. **`PluginLifecycles` of design §4.3 was never built: the docs and the code disagree (#91).**
    - What the docs say: `docs/main-design.md` §4.3 has `PluginLifecycles` «one Scope per plugin instance», and the table of
      `docs/plan-migration-04.md` §2 (the line at :133) puts the lifecycles of plugin main parts under `Scope`,
      `acquireRelease` and `FiberMap`.
    - What the code is: `main/plugin-bridge.ts` is plain. The bridge has no timers of its own: no ready timeout of the
      factory, no grace time or deadline of `stop()`, no restart or back-off of a failed main part, no timeout of
      `plugin:call` or `plugin:event`. A call to a `handle` that never answers waits for ever. A factory that throws after it
      started timers: the catch (`main/plugin-bridge.ts`, about :284–296) removes the `onState` subscriptions (t1583) and
      forgets the instance, but cannot stop timers it does not know; I read this in the code and did not run it, so they
      stay until the quit's `dispose()`. #91 tests this behaviour, as a characterization.
    - The question: build `PluginLifecycles` (Effect scopes, with these timers; the tests of #91 then change), or write down
      that the bridge is plain and the plugins keep their own timers (design §4.3, the plan's table, ADR 0007).
    - **Done (#113):** written down that the bridge is plain; `PluginLifecycles` is on the after-05 list.
20. **The hygiene counter does not see two kinds of empty handler (#84).** — DONE in #114: the counter sees both shapes; the four places are allowed with reasons.
    - What: `.catch(() => {})` at `main/exec-worker-life.ts:87`, `:97` and `:102`, and `sock.on('error', () => {})` at
      `main/daemon-wire.ts:82`. They swallow an error as an empty `catch` does, and the counter reads only `catch` blocks.
    - The question: add these two shapes to the rule, with the allow list for the ones that must stay, or leave the rule as
      the owners wrote it.
21. **`killTree` of `main/api-key.ts` kills by a bare pid; check it against D-023.**
    - What: `killTree(pid)` (`main/api-key.ts:211-219`) runs `taskkill /T /F /PID <pid>` by the full System32 path, for the
      pid of the child that «Проверить» started (`c.pid`, line 286), when the check ends or times out. It does not look at
      the start time. D-023 forbids a kill by a bare pid in the update stop, and `Processes.killTree` (#72) kills only a child
      object Node still holds. Windows can give the pid of an exited process to a new one.
    - The question: move this kill onto `Processes.killTree`, or accept it, because the process is the program's own child
      and is killed right after its answer.
    - **Done in #115 (D-031):** the kill goes through `Processes.killTree` (no kill of an exited child).
22. **`main/notify.ts` calls `fs` and `child_process` directly (rule 1 of `docs/main-architecture.md` §3).**
    - What: `whoOwns` reads `require('fs').existsSync` (:144), and `iconOf` runs `require('child_process').execFile`
      (:166) with `powershell.exe` by its short name. Rule 1 says the application layer imports no `node:fs` or
      `node:child_process`, but `test/unit/main-layers.test.mts` checks `electron` only, so nothing fails.
    - The question: move them behind ports, as #93 did for Electron, and widen the test to `fs` and `child_process` (other
      modules may then show up); or write the rule as it is tested.
    - **Done in #115 (D-031):** `notify.ts` has no `fs` and no `child_process` of its own; `powershell.exe` by its System32 path (also in `update.ts`); the layer test checks both, with a shrink-only list of 57 files.
