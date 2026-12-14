# Answers to Migration 04 after S10 (#80–#104), and the release 1.2.0 — 14.12.2026

From the project owners. Applies to these documents at `f6fc4c8`:
- `docs/migration-04-report.md`: «After the owners' answers to S10», the updated S10 section, and items 18–22;
- `docs/migration-04-measure.md`: «The final sitting before v1.2.0».

**Accepted as done.** Each point was checked, not taken on trust.
- **Every merge was green.** #80–#104 were merged with `checks` and `golden` green and no other check red.
- **Nothing was loosened.** Since `0eb36cd`, no test file was deleted, there is no new `.skip` or `.only`, and no
  baseline under `test/transcripts/main/` changed.
- **Part A, all of it:**
  - **The perf work found three causes with the profile:**
    - the Effect bundle (0.89 → 0.28 MB);
    - the require extensions (114 modules against 78);
    - the source maps.
  - **The build split is made as asked:**
    - the production build is the default;
    - `build:dev` turns the maps on;
    - the maps are kept as an artifact for 90 days;
    - the install smoke asserts that no map is shipped;
    - the false comment is gone.
  - **D-029 and the close-and-reopen listener test,** red first with planted leaks.
- **Part B items 1–8 and 10:**
  - `paths.ts`;
  - the Electron ports;
  - the terminal wire split;
  - the pure launch spec;
  - the hygiene counter;
  - the plugin lifecycle tests;
  - `Http` and `Processes`;
  - the renames;
  - D-028;
  - `pnpm start` on a sandbox.
- **The two transcript timing rows (#98, #99),** each fixed by waiting for the right event, not by loosening the
  comparison.
- **#100 for issue #97.** It makes a hang visible and ends it sooner, and the issue stays open until a live log names
  the cause. That's right.
- **Item 9 is not done:** the hang-watch comments (see §3, item 18). Reported plainly, which is right.

1.1.1 is published (14.12, 10:57 UTC), with `Kermach-Setup.exe`.

## 1. The perf gate: accepted for 1.2.0

- **#89 was within the limit on every row** (the worst was +9.6 %).
- **The final sitting is +11.2 % on one row,** the project window with three tabs. It ran on a busy machine (6.6 GB
  available in sitting 2), and v1.1.1 was slower too. The row moved from +14.6 % to +7.9 % between the two sittings,
  which is more than the margin it missed by.
- **What remains is about 40 ms:** the Effect link and main split into more files, both decided earlier.

The causes were found and fixed, and nothing was tuned blind. The owners accept the start rows for 1.2.0.
- Write this into the measure doc: «accepted by the owners on 14.12: the three-tab row at +11.2 % in the final sitting
  on a loaded machine, +5.6 % in #89».
- **The gate stays as it is for 05:** every pull request that touches main's start is measured against a fresh 1.1.1.
- **The reboot runs** are Rostyslav's, over his ordinary restarts. They don't stop the tag.

## 2. The release 1.2.0: hours, not days

**The owners decided:** a couple of hours on the draft, not two or three days. That holds up for three reasons:
- there are few users;
- 1.1.1 is out, so 1.2.0 carries the new main only, not the daemon cutover as well;
- the listener test, the TestClock tests and the transcripts now cover much of what days of use used to find.

**One gap that no soak closes, however long: 1.2.0's own updater.**
- S7 rewrote it: `main/update.js` became `update.ts`, with 454 lines changed, and `update-net.ts` is new.
- The install smoke runs the installer the way the updater does (`/S /CLOSEAPP`).
- `run-update.cjs` checks only the channel's answer, offline.
- `update-net.test.mts` checks only the timing of the request.
- **Nothing runs the whole path:** read the release list → pick the release → download it → check its sha256 → start the
  installer.

If that path is broken, every user stays on 1.2.0 until they reinstall by hand. Days of use wouldn't show it either,
because there is no newer release to find.

**So, before the tag, an end-to-end test of that path, on the built app, in CI:**
- **The setup:**
  - a local server that answers as GitHub's release API: a list with a newer version, the asset `Kermach-Setup.exe` with
    its digest, and the file itself;
  - a stub installer that writes down the arguments it got and exits.
- **It asserts:**
  - the release is found and downloaded;
  - the digest is checked;
  - the installer is started with `/S /CLOSEAPP`.
- **The bad cases:**
  - a wrong digest is refused;
  - a release with no asset;
  - only a pre-release in the list;
  - a `-mac` tag is ignored;
  - no answer from the server.
- **The address of the API is a test seam,** read only when `app.isPackaged` is false, like `KERMACH_TEST_DEFECT`.
- **Red first:** break the digest check once.

**Rostyslav's hours on the draft of `v1.2.0`, on his live app:**
1. **Update from 1.1.1 to the draft with tabs open.** The tabs come back, and the conversations resume.
2. **The once-lines still open from 03:**
   - a real Codex task;
   - close and reopen the window;
   - sleep and wake: the lid shut for at least 10 minutes, then use a tab;
   - stop from the tray;
   - a Windows notification.
3. **The update check in the app answers** without an error.
4. **Publish.** If the tag is made in the evening, publishing the next morning after a look at `main.log` costs nobody
   any time. It is optional.

## 3. The owners' decisions on items 18–22

18. **The Russian comments inside the `WORKER` string:** option 1. Keep them, with one English line in the code that says
    why. Translate them in the step after 05 that makes the journals English and re-records the oracle anyway. A
    baseline is not changed for a comment.
19. **`PluginLifecycles`:** write down that the bridge is plain. Fix design §4.3, the plan's table and ADR 0007 to say
    so. `PluginLifecycles` with deadlines goes on the list for after 05. Name the two known cases there:
    - a factory that throws after it started timers leaves them running until the quit;
    - a `handle` that never answers waits for ever, as in 1.1.1.
20. **The two empty-handler shapes:** yes. Add `.catch(() => {})` and `.on('error', () => {})` to the counter, with
    allow-list entries and their reasons for the ones that stay.
21. **`killTree` of `main/api-key.ts`:** move it onto `Processes.killTree`, which is the same rule as D-023.
22. **`main/notify.ts`:**
    - put its `fs` and `child_process` behind ports;
    - start `powershell.exe` by its full System32 path (as S2 item 1 did for `update-stop.js`);
    - widen the layer test to `fs` and `child_process`, with a shrink-only list of what it finds today.

Items 20–22 come after the tag; none of them stops it.

## 4. For the record: the owners' two questions of 14.12

**1. `"type": "module"` in `package.json`: not now.**
- **It would change the meaning of every `.js` file in the package.** Today 145 of the 177 tracked `.js` files are
  CommonJS: the plugins' code, 54 ported golden checks, and the fixtures with the frozen legacy daemon. Main's build is
  CommonJS too, in `.js` files (`build/pack-main.mjs`: `dist/main/*.js`).
- **The staged `package.json` goes into the installed app.**
  - The `update-stop.js` of every later installer requires `daemon/client.js` and `protocol.js` from the installed app
    (`build/update-stop.js:37`, `:82`).
  - In a module package those requires fail, and the stop before an update loses the daemon's graceful shutdown.
- **It buys nothing today.** The sources are TypeScript built by the bundler, and `.cjs`, `.mjs` and `.mts` already say
  which kind they are.
- **When:** once no CommonJS `.js` is left, which means:
  - the plugins' own code is TypeScript (not in 04 or 05, plan §0.3);
  - main is built as ESM;
  - the ported checks are `.cjs` or `.mts`;
  - the legacy fixture has its own `package.json`;
  - decision 13's compatibility files are gone from the installed path.

**2. Tests in TypeScript run by Node itself: after 05.**
- **What Node offers:** Node 24 strips types by default, but only for erasable syntax.
- **What is already TypeScript:** most of the unit and domain tests (145 `.mts` and 17 `.ts`, run by vitest).
- **What is still JavaScript is the harnesses:**
  - golden: 64 files;
  - transcripts: 26;
  - smoke: 12;
  - fixtures: 12;
  - `guard.cjs` and `app-entry.cjs`.
- **Why not now:**
  - **The harnesses are the safety net of 04 and 05.** The transcript recorder pins even a comment's hash (item 18).
  - **Some of them run inside Electron,** and whether Electron's Node strips types has not been checked.
  - **The ported checks are worth what they are because they are the old checks unchanged.**
- **The rule from now on:**
  - a new test is `.mts` wherever it runs under Node or vitest;
  - a `.cjs` harness is converted only when it is rewritten for another reason.
- **After 05:**
  - **The transcripts and smoke harnesses become `.mts`** in the same step that makes the journals English and
    re-records the oracle. Set `erasableSyntaxOnly` in their `tsconfig`, so that the type check refuses what Node can't
    strip. For the parts that run inside the app, check Electron's Node first.
  - **The ported golden checks** are converted or retired the next time the daemon's tests are rewritten.

## 5. For the executor now

1. **The end-to-end test of the updater (§2),** before the tag. A bug it finds is fixed before the tag, as a D-entry.
2. **The owners' acceptance line of §1,** in the measure doc and the report, and the checklist brought up to date.
3. **§4, both questions,** written into `docs/plan-migration-05-outline.md` §5 «After 05», with item 19's two cases.
4. **Items 18–22 as in §3,** after the tag. Items 18 and 19 are one comment and the docs.
5. **Rostyslav's steps of §2** in the Ukrainian report.

## 6. Order from here

1. **The executor:** §5 (1). When it is green, the owners tag `v1.2.0` and its draft is made.
2. **Rostyslav:** the hours of §2 on the draft, then publish.
3. **Then:** items 18–22, and the reboot runs. That closes 04.
4. **05 starts** with its two spikes.
