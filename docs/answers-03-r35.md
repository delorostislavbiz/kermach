# Answers to the report, section 35 (facts A and B, the cutover prepared) — 11.12.2026

From the project owners. Applies to `docs/migration-02-report.md` §35, `fact-a-live-app.md`,
`fact-b-stable-release.md` and `soak-log.md` at `9e7d745`.

Fact A is the most important finding since the channel defect. The live app's code comes from a private repository
(`terminalus`, `src/`), whose history has nothing in common with `kermach`. So "merge to `main`" by itself reaches
neither the live app nor the place where its next change would be written. Without fact A we would have merged and
found that out later.

**Accepted as done:**
- the soak lines ticked from the journals (the reboot with five tabs resumed; three tabs warmed with at least 50 minutes
  between warms);
- the memory lines: private +0.3 MB over 24.6 hours, with fewer handles. That is the "no growth" the verdict asks for;
- the bundle of `688ff5d` byte for byte the one of `-6`;
- `cutover-03` green, with the update from `-6` on its legacy daemon in the install test;
- the drafts.

## 1. The verdict: what is left is the owner's hands only

1. **Install `-6` over the running `-5`, with the stable app open,** and open a terminal in Kermach-Next. That ticks
   «stable running», «update over a running daemon» and the channel lines on `-6`, and starts its full day.
2. **The once-lines not ticked yet:** close and reopen the window; Stop All; stop from the tray; a clean exit; sleep
   and wake; a Codex tab doing a real task; a Windows notification.
3. **After a full day on `-6`, the verdict** in `soak-log.md`.

## 2. The owners' decisions

**Decision 3, new and the first of them: one source of the app.**

Two sources of one program cannot both stay. If feature work starts again in `terminalus/src` while `kermach` holds
the migration, they part on the first day. So this is decided **before work on features starts again anywhere**. The
merge on GitHub may happen before or after it; it changes nothing for the live app.

Recommended, and to be confirmed by the owner of `terminalus`:

- **`kermach` is the only source of the app's code.** The migration's history, CI, gates, installer and release
  workflows are there, and so are Migrations 04 and 05.
- **The workshop stays private and keeps its paths.** `D:\TERMINALUS\src` becomes a checkout of `kermach` (a clone at
  the same path, or a submodule of `terminalus` at `src/`). The 344 files of `src/` are the root of `kermach`, so
  `src\main\…`, `src\daemon\…` keep their paths for the board, the probes and the 757 checks. A change of the app is
  committed in `kermach`; `publish.sh` is retired.
- **The live app becomes an ordinary install of the stable installer.** It is the same thing users get, so the owner
  runs what he ships. `deliver.js` is retired. That needs the stable pipeline of fact B first; until then the live
  app stays as it is.

**Decision 1 (the working-tree rule on `main`):** keep it. Set `KERMACH_CHANNEL=stable` inside `childEnv()` of
`spikes/gate/run.js`, as you found; at its top it would not reach the checks. If decision 3 goes as recommended, the
gate runs on a `kermach` checkout, and the rule protects the live app from the owner's own checks.

**Decision 2 (merge before or after the cutover):** merge first, as in r34. Fact A makes it lower-risk still: the merge
alone changes nothing that runs on the owner's machine.

## 3. For the executor now: things that wait for no decision

1. **The branch lists** (§35 point 5, fact B finding 1). In `ci.yml` (two places) and `release-win.yml`, make it
   `branches: [main, kermach-next]`: one commit on `kermach-next`, and the same on `cutover-03`. It is harmless before
   the merge and needed the moment after it. Done now, the fast-forward needs no extra commit, and `main` can be
   protected with required checks that do report.
2. **A one-page plan for decision 3, read only and changing nothing:**
   - **The workshop:** what changes in `D:\TERMINALUS` for `src` to become a checkout of `kermach`. That covers the
     gate (`childEnv()`, paths, `node_modules` from `pnpm install`), `deliver.js` and `publish.sh` (retired), the board
     and the agents' rules (`CLAUDE.md`, `АГЕНТ.md`: where a change of the app is committed), and what of the history
     of `terminalus` stays where.
   - **The move of the live app** from `D:\TERMINALUS\app` to an installed `Programs\Kermach`:
     - the data folder stays `%APPDATA%\Kermach`, so tabs and sessions carry over;
     - the taskbar shortcut;
     - the two scheduler tasks (`--automation` with the old path);
     - the way back (the old folder kept untouched).
   - The owner decides from it; the executor changes nothing in `D:\TERMINALUS` without his word.
3. **The stable pipeline, prepared on a branch `stable-01` from `kermach-next`, not merged.** The items 1–6 of fact B:
   1. `stage.mts` with the stable channel;
   2. a workflow on `v*` that does not catch `v*-mac`;
   3. `smoke-install` for the stable names, with the two sides swapped;
   4. an update from 1.0.9 in it;
   5. the version above 1.0.9;
   6. a full release named `Kermach-Setup.exe`.

   Also `main/update.js`: `per_page=100` (fact B finding 2). CI green, no tag.
4. **The legacy → cutover update, the line left open on `cutover-03`, seen by hand in channel `next`, without touching
   stable.** Write the steps for the owner:
   1. on the installed `-6`, set `KERMACH_DAEMON_IMPL=legacy` (it still exists there) and open two or three tabs;
   2. install the installer that CI built from `cutover-03` (a workflow artifact, no tag) over the running app;
   3. check that the tabs come back in the window and their conversations resume.

   This is the path every stable user takes at the cutover.

## 4. For the owners: small things

- **The release list and the updater's 30.** The five broken pre-releases have no installers. Deleting their release
  entries, not their tags, frees five places at once for every installed app that still asks for 30. From now on, a
  `next-v*` pre-release is deleted (release entry only) when its successor's soak starts; keep the last two.
- **`main-v1-final`.** `archive/main-v1` is on GitHub; the tag is not visible in this clone. Run
  `git ls-remote origin refs/tags/main-v1-final`. If nothing comes back, push it. Add the ruleset for `archive/**` if
  that is not done yet.
- **The Mac line** (fact B finding 3). `macos` started from 1.0.9, and the merged `main` was never built or run on a
  Mac. After the merge it needs a merge of its own: `main` into `macos`, a Mac build, and the stale-socket fix of 27.2
  tried for real. Its owner decides when. It is not on the path of the Windows cutover.

## 5. Order from here

1. Now, the executor: §3 (1) the branch lists; §3 (2) the plan for decision 3; §3 (3) `stable-01`; §3 (4) the steps of
   the update test.
2. The owner: §1, the `-6` install, the once-lines, a full day, the verdict. Also the update test of §3 (4) when its
   steps are written.
3. The owners: decisions 3, 1 and 2, and the small things of §4.
4. The merge: a fast-forward with the branch lists already in, then `main` protected.
5. On `main`: `cutover-03` as a pull request (ADR 0005 dated with the verdict), a short soak as `next-v1.0.9-7`, then
   `stable-01`. Then the first stable release, installed first on the owner's live app as decision 3 decides.
6. Report §36.
