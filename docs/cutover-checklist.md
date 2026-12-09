# Cutover checklist — the second half of S10 (DRAFT)

**Draft, written during the soak (`docs/answers-03-r29.md` §4). Nothing of it is done. It is done after the verdict
of the owner on the soak build (`next-v1.0.9-5`, then `-6` with D-013: `-2`…`-4` are void, report §30.2), and not before.** Every item was taken from the tree at `6be3f61` by
a search, not from memory; the search is named so that it can be repeated on the day.

Plan 03 §6 S10: "the old daemon leaves the shipped app; the frozen copy moves to `test/fixtures/legacy-daemon/`
(§3.3); `KERMACH_DAEMON_IMPL` is removed; ADR 0005 records the cutover."

## 0. Before the first commit

- [ ] The verdict of the owner is in `soak-log.md`, with the build it was given on.
- [ ] No open finding of the soak. A finding that touched `daemon/next` got a test and a new soak tag.
- [ ] The gates are green on the commit the cutover starts from (§5 below).
- [ ] The way back is written down: the cutover is a series of commits on `kermach-next`; `git revert` of the series
      restores both daemons. No tag is moved. The stable app and its data are not touched at any step.
- [ ] **At the merge to `main`: decide the working-tree rule there** (D-012 (4), `docs/answers-03-r30-2.md` §2). On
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
      - What the merge must do for this launch: **nothing**, as long as the code is delivered into
        `app\resources\app\` as today. The sign is the folder name: an app unpacked into a folder without
        `resources\app` in its path would be a working tree and would need `KERMACH_CHANNEL=stable` in its launch
        (the tabs inherit it from the daemon, so `kermach` in a tab gets it too).
      - What the rule does count there is the tree the app is delivered from, `D:\TERMINALUS\src\`, when something is
        run from it directly: the owner's own checks. Each of them either gives both `KERMACH_PIPE` and
        `KERMACH_DATA` (then nothing changes) or stops with the line above. Which of them give only one was **not
        read**: they are in the owner's private repository and are many. That is the "dev runs" item above, and it is
        where the choice at the merge is made.

## 1. What leaves the shipped app

What the installer holds is decided in `build/stage.mts`: `CODE_DIRS = ['main', 'daemon', 'renderer', 'plugins',
'bin', 'fonts', 'icons']`, without `daemon/next` (TypeScript sources) and without any `tsconfig.json`, plus
`dist/daemon-next.cjs`. `docs/`, `test/`, `build/`, `scripts/` are not staged.

| File | Today | After |
|---|---|---|
| `daemon/daemon.js` | shipped; started in the stable channel and with `KERMACH_DAEMON_IMPL=legacy` | **leaves the app.** A frozen copy goes to `test/fixtures/legacy-daemon/daemon.js` |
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

The frozen copy (plan 03 §3.3) holds `daemon.js` **and copies of those four modules** as they are on the day of the
cutover, so that a later change of the living modules cannot change the oracle. A README in the folder says: never
edited again; the commit it was copied from. The copy starts with `node-pty` and xterm of `node_modules`, as today.

## 2. `KERMACH_DAEMON_IMPL` is removed

Every place that reads or names it (`grep -rn "DAEMON_IMPL" . --include=*.js --include=*.cjs --include=*.ts
--include=*.mts --include=*.yml`, without `node_modules`, `dist`, `docs`):

- [ ] `daemon/client.js` `daemonEntry()` (lines 249–258): returns `dist/daemon-next.cjs`; the branch by channel and
      by the variable goes. `KERMACH_DAEMON_ENTRY` (a file for tests, ignored by an installed app) stays.
      **To decide on the day:** what `daemonEntry()` returns when the bundle is missing. Today it falls back to
      `daemon.js`; after the cutover there is no file to fall back to, so it is an error with a clear line.
- [ ] `test/unit/daemon-entry.test.mts`: the four cases of the switch become the cases of the one entry and of the
      missing bundle.
- [ ] `build/smoke-install.cjs` step 3c ("the way back: `KERMACH_DAEMON_IMPL=legacy` starts the legacy daemon")
      goes; step 3b stays as "the installed app starts the Effect daemon". Its header comment (line 7) is rewritten.
- [ ] `.github/workflows/release-win.yml`: the comment at line 80 and the release notes at line 117 ("Holds both
      daemons …") are rewritten.
- [ ] `test/golden/ported/t1216-launch/app-new/daemon/client.js` is a copy of `client.js` inside a ported check:
      it is the fixture of that check and is **not** edited (the check compares launches of two app folders).
- [ ] The stable channel: today legacy is its default. After the cutover the stable channel starts the Effect
      daemon too — this is the moment the change reaches every user of a later stable release. It is the owner's
      call whether the cutover commit and the first stable release with it are the same step.

## 3. Tests: from "both daemons" to "next, plus the frozen legacy fixture"

`GOLDEN_IMPL` picks the daemon of the scenarios (`test/golden/harness.ts`, `DAEMON_FILE`).

- [ ] `test/golden/harness.ts`: `legacy` points at `test/fixtures/legacy-daemon/daemon.js`; the default of
      `GOLDEN_IMPL` becomes `next`.
- [ ] CI (`.github/workflows/ci.yml`): `pnpm run test` runs the scenarios with the default daemon — legacy today,
      next after. The two steps "Effect daemon, all golden scenarios on Node / on Electron-as-Node" stay as they
      are without `GOLDEN_IMPL`. One step is added: the scenarios on the frozen legacy copy (`GOLDEN_IMPL=legacy`),
      as the oracle — to be decided on the day whether on every push or nightly.
- [ ] Scenarios that branch by the daemon (`grep -c "IMPL === \|IMPL !== \|skipIf(IMPL\|runIf(IMPL"
      test/golden/scenarios/*.mts`): `crooked-hooks`, `cross-version`, `inbox`, `restart-race`, `start-fail`,
      `transcript`. Each branch stays: it is what records a registered divergence against the frozen copy.
- [ ] `test/golden/scenarios/cross-version.test.mts` (a legacy daemon and a next daemon on one data folder) and
      `restart-race.test.mts` start `daemon/daemon.js` by its path: the path moves to the fixture.
- [ ] `test/golden/ported.cjs`: "ported checks on legacy (oracle) and on next" — the legacy run takes the fixture.
- [ ] Unit tests that read the text of `daemon/daemon.js` to guard a copy (`grep -rln "daemon.js" test/unit`):
      `core/agent-state`, `core/create-refusal`, `core/hook-talk`, `core/input-box`, `core/pty-args`,
      `core/state-rules`, `core/tab-env`, `infra/keep-cursor`. They compare `daemon/next` with the legacy text;
      after the cutover they read the frozen copy, which no longer changes — so they stop being a guard and become
      a record. To decide on the day: keep them as they are against the fixture, or drop the ones that only guarded
      a duplication.
- [ ] `scripts/perf-start.cjs`, `scripts/perf-hops.cjs`, `scripts/perf-abba.cjs`, `scripts/warm-race.cjs`: the
      side `legacy` takes the fixture.
- [ ] `scripts/typecheck.cjs`: the project `daemon` (0 errors, enforced) loses `daemon.js`; the fixture is not
      type-checked.
- [ ] `docs/divergence-register.md`: complete; every entry names its scenario.

## 4. What the install smoke test checks after (`build/smoke-install.cjs`)

Today: 1 silent install; 2 identity (three sources of the notification ID); 3 the installed program in Node mode —
daemon, shell tab, shutdown; 3b the Effect daemon is the default in channel next; 3c the way back to legacy;
4 update over a running daemon; 5 silent uninstall; 6 side by side with a stable Kermach.

After:

- [ ] 3b reads "the daemon process is `dist/daemon-next.cjs`" with no word about a default.
- [ ] 3c is replaced by: **the installed app holds no `daemon/daemon.js`** (a listing of `resources\app\daemon`), and `KERMACH_DAEMON_IMPL=legacy` in the environment changes nothing — the same
      daemon file starts.
- [ ] 4 (update over a running daemon) gets one more case: **an update from a build that runs the legacy daemon**
      (`next-v1.0.9-6` with `KERMACH_DAEMON_IMPL=legacy`, or a stable build) to the cutover build. The old daemon is
      asked to stop by the installer; the tabs it described are offered back by the new daemon. `cross-version`
      covers the data folder; this covers the installer.
- [ ] 6 stays as it is.

## 5. The gates of the cutover commit

`typecheck` 0; `vp check` 0 errors; unit and domain; the scenarios of next in Node and in Electron; the scenarios
on the frozen legacy copy; the ported checks on both; the app smoke in both channels; the leftover guard; then a
tag, `release-win` (the scenarios twice, the installer, the install smoke test) and the checklist of plan 02 §7.7
by hand on the installed build.

## 6. After

- [ ] ADR 0005 leaves the state "draft" with the date and the commit.
- [ ] `docs/architecture.md` §13 and §14: "a second daemon" becomes "the daemon"; §3 and §4 of the baseline are
      rewritten in S11.
- [ ] ADR 0003 gets the line "superseded in part by ADR 0005" (S11).
