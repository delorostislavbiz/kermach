# Answers to the report, section 36 (the plan for decision 3, `stable-01`, the update test) — 11.12.2026

From the project owners. Applies to `docs/migration-02-report.md` §36, `plan-decision-3.md`,
`update-test-legacy-to-cutover.md` and `soak-log.md` at `a2b6f83`.

Two things change direction today:
- TERMINALUS becomes an archive, so part 1 of the plan (`src` as a clone of `kermach`) is not done (§2).
- The owners waive the full day on `-6`. The testing moves to the build that ships (§1).

**Accepted as done:**
- **The branch lists.** `7187cb4` on `kermach-next`, checked in the diff. `0f8a8c1` on `cutover-03` is not in this clone
  yet (see §4).
- **The plan for decision 3.** Part 2 is kept as written. Its best findings:
  - the scheduler tasks are rewritten only when «Автоматизации» is opened;
  - the installer does not see an app outside its own folder;
  - six copies hold work that was never merged.
- **`stable-01`:**
  - a tag makes a draft, not a release;
  - `per_page=100`;
  - `dxil.dll` was found and removed, with all releases 1.0.0–1.0.9 compared.

  The number **1.1.0** is accepted.
- **`trial/cutover-stable`,** as evidence that 1.0.9 with a running legacy daemon updates to the Effect daemon. It is
  not to be merged. Delete it once `stable-01` is on `main`.
- **The finding about `build/update-stop.js`,** checked in the code:
  - line 120 counts a process as a daemon only if its command line contains `\daemon\`;
  - the Effect daemon runs from `dist\daemon-next.cjs`, so it doesn't match;
  - without a connection, line 134 therefore kills it at once and without its tree.
- **`main-v1-final`.** In this clone it is an annotated tag that resolves to `da4fc02`, the same commit as
  `archive/main-v1`.

**Also checked, for §1 and §2:** the live app's own updater installs nothing by itself.
- `main/update.js` of `da4fc02` (`canInstall`) offers an install only when the program runs from a folder that a
  Kermach installer recorded in the registry.
- `D:\TERMINALUS\app` is not such a folder.
- So a published stable release shows up there as news only.

## 1. The verdict: the full day on `-6` is waived

**Why:**
- `-6` will never ship. What ships is `main` after `cutover-03` and `stable-01`.
- `-5` already gives 47.9 hours, an 11-hour sleep and flat memory. `-6` adds only D-013.
- Users are very few (plan 03 §0.2).

Another day on a build that is about to be replaced proves little. So the remaining checks move to the cutover build.
The real soak goes on after the merge, on `-7` and on the 1.1.0 draft (§5).

**What Rostyslav does today, about an hour and a half, in this order:**
1. **Install `-6` over the running `-5`, with the stable app open.** This is the base for the update test. It also ticks
   «update over a running daemon» and the channel lines.
2. **Run the update test** of `docs/update-test-legacy-to-cutover.md` straight after. Its line «after the full day on
   `-6`» no longer applies. Once the test is done, the cutover build is installed.
3. **Do the once-lines on the cutover build,** not on `-6`, because the cutover build is the code that ships:
   - close and reopen the window;
   - Stop All;
   - stop from the tray;
   - quit with no tabs open;
   - sleep and wake, then use a tab;
   - a Codex tab doing a real task;
   - a Windows notification.
4. **Tell the executor what was not as expected.**

The verdict line in `soak-log.md` then reads: accepted on 11.12, on `-5` (47.9 h), the update test and the once-lines
on the cutover build; the full day on `-6` waived by the owners.

**If anything in steps 1–3 fails, stop there.** A failure is a finding to fix, not something to soak.

## 2. The owners' decisions

**Decision 3: TERMINALUS becomes an archive. This replaces the r35 recommendation.**

r35 proposed keeping `D:\TERMINALUS` as a working place, with `src` as a checkout of `kermach`.
- That was never a backport: nothing would have gone from `kermach` into the history of `terminalus`.
- But it assumed that Rostyslav's board, gate and agent rules would keep running on top of `kermach`.
- That contradicts the decision of 03.12 (plan 03 §0.2: legacy development frozen) and the goal of moving development
  to `kermach`.

The r35 proposal is withdrawn.

What "archive" means:
1. **Nothing is committed in `terminalus` again.** The app's code lives only in `kermach`. Agents work in an ordinary
   clone of `kermach`, and `kermach`'s CI is the gate.
2. **Part 1 of `plan-decision-3.md` is not done.** That means:
   - no clone in `src`;
   - no changes to the gate;
   - no edits of `CLAUDE.md`, `АГЕНТ.md` or `ОРКЕСТРАТОР.md`;
   - no choice to make about the six copies now.
3. **Before the freeze, Rostyslav pushes the six copy branches to the private remote of `terminalus`:** `conveyor-1`,
   `cookie-import`, `credits-c5`, `design-okno`, `modes-1` and `tg-human`. Then the archive holds them off this
   machine. Commit any uncommitted work in them first.
   - None of them is merged.
   - If a feature from one of them is wanted later, it is redone in `kermach` as an ordinary change, with a test,
     starting from its diff.
4. **`D:\TERMINALUS\app` is not part of the archive yet.** It is the live app Rostyslav works in every day. Its taskbar
   shortcut, both scheduler tasks and both hook files point into it.
   - Leave it untouched until part 2.
   - Until then, `deliver.js` stays only as the emergency repair path for the live app, from the frozen `src`.
5. **Part 2 of the plan stands as written.** The live app moves to an ordinary install of the 1.1.0 draft (§5).
6. **Rostyslav confirms, since it is his repository.** His commit of 30.11 (`d75a5212`) says to stop «while the
   colleague rewrites the core», which reads like a pause. The owners should say clearly that it is an end.

**Decision 1 is withdrawn.** It was about running Rostyslav's gate (`spikes/gate/run.js`) on the stable channel. With
the archive, that gate is no longer run.

**Decision 2: merge today, as a fast-forward.** It doesn't wait for §1: the merge changes nothing that runs on anyone's
machine.
```
git fetch origin
git merge-base --is-ancestor origin/main origin/kermach-next && echo fast-forward
git push origin origin/kermach-next:main
```
Then protect `main` with a ruleset:
- no force push;
- no deletion;
- changes by pull request only;
- required checks `checks` and `golden` (the jobs of `ci.yml`).

**The number of the first stable release:** 1.1.0.

**The repair of `update-stop.js`** (§36 point 6): yes, on `cutover-03` before its pull request. It has to be in 1.1.0,
because the bug shows on the first update after it (1.1.0 → 1.1.x), when the installer meets an Effect daemon it
cannot reach.

## 3. For the executor now

1. **`build/update-stop.js` on `cutover-03`.** Also count as the daemon any process whose command line names
   `dist\daemon-next.cjs`, so that it gets its wait and is then killed with its tree.
   - If the install test can make the connection fail (for example, with a wrong key file), add that case.
   - If it cannot, say so.
   - CI green.
2. **`docs/plan-decision-3.md`.** Add a note at the top:
   - decision 3 was taken on 11.12 as an archive;
   - part 1 is not done;
   - part 2 stands.

   Add §2 (3) and (4) of these answers to it.
3. **`docs/update-test-legacy-to-cutover.md`.** The «When» line becomes: «right after `-6` is installed, before the
   once-lines».
4. **After the owners' merge:**
   1. open the pull request of `cutover-03` into `main`, with ADR 0005 dated with the verdict (11.12);
   2. when it is merged, bring `stable-01` onto `main` as a pull request, resolving `build/smoke-install.cjs` as on
      `trial/cutover-stable`.

   CI green on both. The executor does not merge.
5. **`soak-log.md`.** Add the verdict line as in §1, from what Rostyslav reports.
6. **Report §37.**

## 4. For the owners: small things

- **Fetch before the merge.** This clone was pulled on `kermach-next` only:
  - its `origin/cutover-03` is still `83e9484`, not the `0f8a8c1` of §36;
  - `stable-01` is not in it.

  Run `git fetch origin` before anything else.
- **Protect the archive.** Add a ruleset on `archive/**` and on the tag `main-v1-final`: no deletion, no force push.
  Run `git ls-remote origin refs/tags/main-v1-final` once to confirm the tag is on GitHub.
- **`kermach-next` after the merge.** Development goes on `main`, by pull requests. Keep the branch as a reference and
  stop pushing to it. It can be deleted after 1.1.0.
- **The pre-release clean-up of r35 §4 is still open:** the five broken release entries (not their tags).
- **The Mac line.** `terminalus` holds `mac.yml` with `spikes/t222-mac`. If the Mac owner builds from there, that goes
  into the archive too, so tell him. His merge of `main` into `macos` stays his call (r35 §4).

## 5. Order from here

**Today**
1. Owners: `git fetch`, the fast-forward merge, then the rulesets on `main` and the archive.
2. Rostyslav: §1 (the `-6` install, the update test, the once-lines on the cutover build).
3. Rostyslav: confirms the archive and pushes the six copy branches (§2).
4. Executor: §3 (1)–(3), then the pull request of `cutover-03`. The owners merge it once it is green and §1 has passed.
   **From here, development happens on `main`.**

**The next days**
5. Owners: a tag `next-v1.0.9-7` from `main`. Rostyslav installs it over the cutover build and works in it daily. This
   is the soak, now after the cutover.
6. `stable-01` into `main`, by pull request.
7. The tag `v1.1.0` makes a draft. Then part 2 of the plan:
   1. in a quiet hour, Rostyslav's live app moves to the draft;
   2. he works on it for a day or two;
   3. the draft is published for users.
8. S11, then Migrations 04 and 05.
