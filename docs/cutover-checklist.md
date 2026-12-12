# Cutover checklist — the second half of S10

**11.12.2026: the verdict is given and the cutover goes to `main` by the pull request of `cutover-03`
(`docs/answers-03-r37.md`).** The text below is the one of 10.12, when the code of §1–§4 was done on that branch; the lines
ticked since say so. Two lines of them stay open: the stable channel (§2, a decision of the owners) and the tabs
coming back in the window after an update from a legacy build (§4). Written during the soak (`docs/answers-03-r29.md` §4). What is still open waits for the
verdict of the owner on the soak build (`next-v1.0.9-6`) and for the two decisions of r34 §4. A ticked line says what
was done; the text of the line is the one that was planned.

Plan 03 §6 S10: "the old daemon leaves the shipped app; the frozen copy moves to `test/fixtures/legacy-daemon/`
(§3.3); `KERMACH_DAEMON_IMPL` is removed; ADR 0005 records the cutover."

## 0. Before the first commit

- [x] (11.12) The verdict of the owner is in `soak-log.md`, with the build it was given on.
- [x] (11.12) No open finding of the soak. A finding that touched `daemon/next` got a test and a new soak tag.
- [x] (11.12) The gates are green on the commit the cutover starts from (§5 below).
- [x] The way back is written down: the cutover is a series of commits (`cutover 1/4` … `4/4`); `git revert` of the
      series restores both daemons. No tag is moved. The stable app and its data are not touched at any step.
- [x] (11.12: both are on GitHub at `da4fc02`; their ruleset is still to be made) **The way back: the code of the old `main`** (`docs/answers-03-r34.md` §3). Before the merge the owners make, at
      the branch point `da4fc02`, a branch `archive/main-v1` and an annotated tag `main-v1-final`, and protect both on
      GitHub against moving and deleting. The owners do it; the executor does not push them.
- [x] (12.12: **kept on purpose**, `docs/answers-03-r38-39.md`. The rule stops a source tree from opening the owner's live
      pipe and data; `CONTRIBUTING.md` line 29 says how to run: `KERMACH_CHANNEL=next` or `KERMACH_CHANNEL=stable`.
      11.12: the rule came to `main` with the merge of `kermach-next`, as it is: a tree has to be told its channel; with
      TERMINALUS an archive nothing is delivered from a tree any more.)
      **At the merge to `main`: decide the working-tree rule there** (D-012 (4), `docs/answers-03-r30-2.md` §2). On
      this branch a working tree that nobody told its channel refuses to start: «из рабочего дерева канал не задан:
      KERMACH_CHANNEL=next или stable». On `main` the stable app is a working tree too, so after the merge a dev run
      of the maintainer (`pnpm start`, a daemon or `kermach` started from the tree, a check that gives only one of
      `KERMACH_PIPE` and `KERMACH_DATA`) stops with that line. One of the two is chosen at the merge and written here:
      the dev runs on `main` set `KERMACH_CHANNEL=stable`, or `main` keeps today's rule (a tree with no field is the
      stable app) and `assertChannelNamed` stays a rule of `kermach-next` only.
- [ ] **The owner's everyday app is not a working tree by the rule's sign** (read only, 07.12.2026,
      `docs/answers-03-r30-3.md` §2; read again on the day). It lies at `D:\TERMINALUS\app\`: an unpacked Electron
      (`Kermach.exe`, Electron 44.5.1) with the code in `app\resources\app\` (`main`, `daemon`, `bin`, `plugins`,
      `renderer`; `package.json` without `channel`). `isInstalled` looks for `\resources\app\` in the folder of
      `daemon/platform.js`, and that folder is `D:\TERMINALUS\app\resources\app\daemon`: **installed**. So the window,
      the daemon it starts (`resources\app\daemon\daemon.js` through `rundll32`) and the `kermach` command of a tab
      (`resources\app\bin\kermach`) keep working after the merge with nothing set in the launch.
      - How it is started: a shortcut pinned to the taskbar, `D:\TERMINALUS\app\Kermach.exe`, no arguments, working
        folder `D:\TERMINALUS\app`; and two tasks of the Task Scheduler in `\Kermach\`,
        `Kermach.exe --automation <id>`. No script, no variable. There is no other stable install on the machine
        (`%LOCALAPPDATA%\Programs` holds only `Kermach-Next`), so "the stable install" in `hooks-settings.json` means
        `D:/TERMINALUS/app/resources/app/daemon/claude-statusline.js`.
      - **The launch is not the delivery** (10.12.2026, `docs/fact-a-live-app.md`). `deliver.js` copies the sources of
        `D:\TERMINALUS\src` and leaves out `node_modules`; it carries neither the bundle nor Electron. After the cutover
        an app delivered that way has no daemon to start. How the merged code reaches this app is a question to the
        owners, open.
      - What the merge must do for this launch: **nothing**, as long as the code is delivered into
        `app\resources\app\` as today. The sign is the folder name: an app unpacked into a folder without
        `resources\app` in its path would be a working tree and would need `KERMACH_CHANNEL=stable` in its launch
        (the tabs inherit it from the daemon, so `kermach` in a tab gets it too).
      - What the rule does count there is the tree the app is delivered from, `D:\TERMINALUS\src\`, when something is
        run from it directly: the owner's own checks. Each of them either gives both `KERMACH_PIPE` and
        `KERMACH_DATA` (then nothing changes) or stops with the line above. Which of them give only one was **not
        read** on 07.12. Read on 10.12 (`docs/fact-a-live-app.md`): the runner gives every check both names; 45 of 757
        take one or both away. `KERMACH_CHANNEL=stable` has to be set inside its `childEnv()`, not at its top, where
        it is dropped. That is the "dev runs" item above, and it is where the choice at the merge is made.

## 1. What leaves the shipped app

What the installer holds is decided in `build/stage.mts`: `CODE_DIRS = ['main', 'daemon', 'renderer', 'plugins',
'bin', 'fonts', 'icons']`, without `daemon/next` (TypeScript sources) and without any `tsconfig.json`, plus
`dist/daemon-next.cjs`. `docs/`, `test/`, `build/`, `scripts/` are not staged.

| File | Today | After |
|---|---|---|
| `daemon/daemon.js` | shipped; started in the stable channel and with `KERMACH_DAEMON_IMPL=legacy` | **leaves the app.** A frozen copy goes to `test/fixtures/legacy-daemon/daemon/daemon.js` |
| `daemon/credits-tab.js` | shipped; started by `main/terminals.js` (line 408) as the wrapper of a tab on API credits, not by a daemon | stays |
| `dist/daemon-next.cjs` | shipped | stays; it is the daemon |
| `daemon/client.js` | shipped; `daemonEntry()` picks the file | stays; `daemonEntry()` loses the switch (§2) |
| `daemon/protocol.js`, `daemon/platform.js` | shipped; imported by `daemon/next` (`main.ts`, `domain/Tab.ts`, `infra/HookFiles.ts`, `infra/Host.ts`) and by `main/`, `bin/` | stay |
| `daemon/own-root.js`, `daemon/secrets.js` | shipped; imported by `daemon/next` | stay |
| `daemon/claude-statusline.js`, `daemon/codex-hook.js` | shipped; run by Claude and Codex as scripts, paths built in `daemon/next/infra/HookFiles.ts` | stay |

Search on the day: `grep -rn "from '\.\./.*\.js'" daemon/next` (what next imports from `daemon/`), and
`grep -n "require(" daemon/daemon.js` (what only legacy needs).

`daemon.js` is the only file that leaves. What it requires from `daemon/` — `protocol.js`, `own-root.js`,
`platform.js`, `secrets.js` (lines 16–19) — stays in the app, because next and the main process need the same files.

The frozen copy (plan 03 §3.3) holds `daemon.js` and copies of what it needs, so that a later change of the living
modules cannot change the oracle.

- [x] `daemon/daemon.js` is out of the tree of the app; `build/stage.mts` copies `daemon/` as before, without it.
- [x] The copy is `test/fixtures/legacy-daemon/`, from `a8385bd`. **Four modules were not enough; it is seven files
      and a layout.** `platform.js` requires `channel-arg.js`; `daemon.js` gives Claude and Codex the paths of
      `claude-statusline.js` and `codex-hook.js` beside itself; `platform.js` reads `../package.json`. So the code lies
      in `legacy-daemon/daemon/`, with a `package.json` one level above. The README says: never edited again, and the
      commit. `test/unit/legacy-fixture.test.mts` holds every file by its sha256.

## 2. `KERMACH_DAEMON_IMPL` is removed

Every place that reads or names it (`grep -rn "DAEMON_IMPL" . --include=*.js --include=*.cjs --include=*.ts
--include=*.mts --include=*.yml`, without `node_modules`, `dist`, `docs`):

- [x] `daemon/client.js` `daemonEntry()` (lines 249–258): returns `dist/daemon-next.cjs`; the branch by channel and
      by the variable goes. `KERMACH_DAEMON_ENTRY` (a file for tests, ignored by an installed app) stays.
      **Decided:** without the bundle `daemonEntry()` throws «нет файла демона <path> — установите программу заново»
      (in a working tree: «… — соберите его: pnpm run build:daemon»), code `nodaemon`. The window shows it through its
      own line «Демон терминалов не запустился: …»; nothing in `main/` was changed. A `daemon.js` left by an older
      version is never started.
- [x] `test/unit/daemon-entry.test.mts`: the four cases of the switch become the cases of the one entry and of the
      missing bundle.
- [x] `build/smoke-install.cjs` step 3c ("the way back: `KERMACH_DAEMON_IMPL=legacy` starts the legacy daemon")
      goes; step 3b stays as "the installed app starts the Effect daemon". Its header comment (line 7) is rewritten.
- [x] `.github/workflows/release-win.yml`: the comment at line 80 and the release notes at line 117 ("Holds both
      daemons …") are rewritten.
- [x] `test/golden/ported/t1216-launch/app-new/` is not a fixture: the check makes the folder again at every run and
      git does not hold it. Nothing to edit; what changed is `pdaemon.js`, which puts the frozen daemon into it.
- [x] (11.12, decided: two steps; 1.1.0 comes after the soak of `-7`) The stable channel: today legacy is its default. After the cutover the stable channel starts the Effect
      daemon too — this is the moment the change reaches every user of a later stable release. It is the owner's
      call whether the cutover commit and the first stable release with it are the same step.

## 3. Tests: from "both daemons" to "next, plus the frozen legacy fixture"

`GOLDEN_IMPL` picks the daemon of the scenarios (`test/golden/harness.ts`, `DAEMON_FILE`).

- [x] `test/golden/harness.ts`: `legacy` points at `test/fixtures/legacy-daemon/daemon/daemon.js`; the default of
      `GOLDEN_IMPL` becomes `next`.
- [x] CI (`.github/workflows/ci.yml`): `pnpm run test` runs the scenarios with the default daemon — legacy today,
      next after. The two steps "Effect daemon, all golden scenarios on Node / on Electron-as-Node" stay as they
      are without `GOLDEN_IMPL`. One step is added: the scenarios on the frozen legacy copy (`GOLDEN_IMPL=legacy`),
      as the oracle. **Decided: on every push.** `pnpm run test` runs the scenarios on next in Node, so the separate
      step "on Node" would be the same run twice and went; next in Electron and legacy in Node stay. That is three
      runs of the scenarios, as before the cutover, so the oracle costs no time. The build of the daemon moved before
      the tests: the default daemon needs it.
- [x] Scenarios that branch by the daemon (`grep -c "IMPL === \|IMPL !== \|skipIf(IMPL\|runIf(IMPL"
      test/golden/scenarios/*.mts`): `crooked-hooks`, `cross-version`, `inbox`, `restart-race`, `start-fail`,
      `transcript`. Each branch stays: it is what records a registered divergence against the frozen copy.
- [x] `test/golden/scenarios/cross-version.test.mts` (a legacy daemon and a next daemon on one data folder) and
      `restart-race.test.mts` start `daemon/daemon.js` by its path: the path moves to the fixture.
- [x] `test/golden/ported.cjs`: "ported checks on legacy (oracle) and on next" — the legacy run takes the fixture.
      Every check that opens the app gets the daemon file of the run too, `t1216-launch` included: the app starts the
      bundle by itself now. Fourteen checks named the path in their own code and were pointed at the fixture.
- [x] Unit tests that read the text of `daemon/daemon.js` to guard a copy (`grep -rln "daemon.js" test/unit`):
      `core/agent-state`, `core/create-refusal`, `core/hook-talk`, `core/input-box`, `core/pty-args`,
      `core/state-rules`, `core/tab-env`, `infra/keep-cursor`. They compare `daemon/next` with the legacy text;
      after the cutover they read the frozen copy, which no longer changes — so they stop being a guard and become
      a record. **Decided: all eight stay**, against the fixture: they take under a second, and a red one now says that a
      rule of the daemon was changed, which is a divergence to register.
- [x] `scripts/perf-start.cjs`, `scripts/perf-hops.cjs`, `scripts/perf-abba.cjs`, `scripts/warm-race.cjs`: the
      side `legacy` takes the fixture.
- [x] `scripts/typecheck.cjs`: the project `daemon` (0 errors, enforced) loses `daemon.js`; the fixture is not
      type-checked.
- [x] `docs/divergence-register.md`: D-001 … D-013, every entry names its test (read on 10.12; D-001 is a window
      check; D-003 … D-007 and D-009 are pinned by unit and domain tests, not by a scenario: a real process does not make
      those failures on demand). A finding of the soak after that adds its own.

## 4. What the install smoke test checks after (`build/smoke-install.cjs`)

Today: 1 silent install; 2 identity (three sources of the notification ID); 3 the installed program in Node mode —
daemon, shell tab, shutdown; 3b the Effect daemon is the default in channel next; 3c the way back to legacy;
4 update over a running daemon; 5 silent uninstall; 6 side by side with a stable Kermach.

After:

- [x] 3b reads "the daemon process is `dist/daemon-next.cjs`" with no word about a default.
- [x] 3c is replaced by: **the installed app holds no `daemon/daemon.js`** (a listing of `resources\app\daemon`), and `KERMACH_DAEMON_IMPL=legacy` in the environment changes nothing — the same
      daemon file starts.
- [x] 4 (update over a running daemon) gets one more case: **an update from a build that runs the legacy daemon**
      (`next-v1.0.9-6` with `KERMACH_DAEMON_IMPL=legacy`, or a stable build) to the cutover build. The old daemon is
      asked to stop by the installer; the new daemon keeps the description of its tabs. `cross-version`
      covers the data folder; this covers the installer. **Done as step 7**, with `--from <older setup>`: in
      `release-win` the build is `next-v1.0.9-6`, held by its sha256. Checked there: code 4 without `/CLOSEAPP`, the
      update, `daemon.js` gone, the Effect daemon started by the window, the description of the old tab kept in
      `sessions.previous.json`, a new tab answers. An update from the stable 1.0.9 belongs to the stable pipeline
      (`docs/fact-b-stable-release.md`).
- [x] **The tabs coming back in the window** after that update. The window takes them from its own list
      (`main/tabs.js`), and the tab of the smoke test is opened by a client, not by a window, so the test cannot see it.
      To be seen by hand, once: a build on the legacy daemon with a tab, the update, the tab is offered back.
      **Seen on 11.12.2026:** `-5` on the legacy daemon with three tabs, updated to `-7`: all three are back
      (`docs/soak-log.md`, «Days», 11.12 evening).
- [x] 6 stays as it is.

## 5. The gates of the cutover commit

`typecheck` 0; `vp check` 0 errors; unit and domain; the scenarios of next in Node and in Electron; the scenarios
on the frozen legacy copy; the ported checks on both; the app smoke in both channels; the leftover guard; then a
tag, `release-win` (the scenarios twice, the installer, the install smoke test) and the checklist of plan 02 §7.7
by hand on the installed build.

## 6. After

- [x] (11.12) ADR 0005 leaves the state "draft" with the date and the commit.
- [x] (12.12, S11) `docs/architecture.md` §13 and §14: "a second daemon" becomes "the daemon"; §3 and §4 of the baseline are
      rewritten in S11.
- [x] (12.12, S11) ADR 0003 gets the line "superseded in part by ADR 0005" (S11).
