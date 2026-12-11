# Answers to the report, sections 38–39 (the cutover on `main`, `stable-01`) — 11.12.2026

From the project owners. Applies to `docs/migration-02-report.md` §38–§39 and pull requests 4–7, at `main` = `f530b47`.

**The cutover of plan 03 is done.** Accepted as done:
- **The fast-forward;** pull request 4 (the cutover); the rulesets.
- **`next-v1.0.9-7`.**
- **Pull request 5 (`OpenConsole`), checked:** `update-stop.js:124` now has the kind «консоль вкладки», shown red with the
  old file and green with the new one.
- **Pull request 6 (`stable-01`), checked:**
  - `release-stable.yml` runs only on a whole `vX.Y.Z` tag, not on `-mac`;
  - the tag must equal `package.json` and be above the last stable release;
  - the release is a draft, made with `--verify-tag`;
  - `main/update.js` asks for 100 releases.

  The 1.0.9 updater checks the file against `assets[].digest`, which GitHub fills in for every uploaded file, so it can
  check 1.1.0 too.
- **`docs/for-context.md`.** Your commits are newer than ours; we pull ours to match.
- **Pull request 7:** the update by hand from `-5` on the legacy daemon to `-7`, with the stable app open. The tabs came back.

**§38 point 4 (the working-tree rule): it stays.** It stops a source tree from opening the owner's live pipe and data, and
`CONTRIBUTING.md` line 29 says how to run. Close the checklist line as «kept on purpose».

## 1. 1.1.0: the draft is the soak

`-7` lacks pull requests 5 and 6. Another `next` pre-release would again be a build unlike the one that ships, and the
draft would add a third. So **`v1.1.0` is tagged now, and the draft is what the owner's live app moves to.** The days of
work on it are the soak: the exact file that ships, on the real stable names, with the real data. A draft reaches nobody,
because the updater skips drafts.

1. **The tag** (Rostyslav). Type the whole name; `-7` was first pushed as `next-v1.0.9-`:
   ```
   git fetch origin
   git tag v1.1.0 origin/main
   git push origin v1.1.0
   ```
   - **What this exercises:** the tag steps of `release-stable.yml` (the pattern, the number, the draft) run for the
     first time.
   - **If one fails:** delete the draft and the tag, fix it by pull request, tag again. Nothing was published.
2. **The live app moves** (Rostyslav, about 30 minutes): part 2 of `plan-decision-3.md`, with the draft's
   `Kermach-Setup.exe`. Its sha256 is in the draft's notes. `D:\TERMINALUS\app` is not touched, so the way back of part 2
   holds.
3. **Two or three days of ordinary work on it.** The once-lines still open in `soak-log.md` are ticked there, now in the
   stable channel.
4. **Publish**, as `docs/stable-release.md` steps 4–5, with the notes of §2 (2).

   Then on one machine that still has 1.0.9 (the user's, if he has stable installed), «Проверить обновления» must offer
   1.1.0 and install it. That is the one path no runner covers: the 1.0.9 updater finding and fetching a real release.

   If it fails, mark the release as a pre-release (the way back of `stable-release.md`).
5. **After publishing, a tag ruleset for `v*`:** no update, no deletion. Not before, because the draft's tag may have to
   move.

**While the draft is out, `main` takes only documents and fixes.** If 1.1.0 needs a fix, the draft is deleted and `v1.1.0`
is tagged again on the fixed `main`. Feature work waits on its branch until 1.1.0 is published.

Kermach-Next stays installed as the bench for development builds; nothing to do with it now.

## 2. For the executor now (documents only, each as a pull request)

0. **First, its own pull request: a documents-only pull request runs no heavy checks.**

   Plain `paths-ignore` cannot come back on `pull_request`. `checks` and `golden` are required, and a workflow skipped by
   its paths never reports them, so the pull request would wait for ever. Instead:
   - `ci.yml` still starts on every pull request. A first light job, `changes`, says whether any file outside `docs/**`
     and the root `*.md` changed. It takes seconds and uses no third-party action: `git diff --name-only` against the
     merge base, or `gh pr view --json files`.
   - `checks` and `golden` need it and run only if something did change. A job skipped by its `if:` reports success
     under its own name, so the names stay exactly `checks` and `golden`.
   - Any other file runs everything, `ci.yml` itself and the prompts under `plugins/` included. `push` and
     `workflow_dispatch` run as now.

   Prove it with two pull requests: one that changes only a `.md` in `docs/` (both checks green within a minute, nothing
   heavy ran) and one that changes code (the full run). It changes no file of the app, so it may land while the draft
   is out.
1. **`soak-log.md` and `cutover-checklist.md`:**
   - the open once-lines move to «the 1.1.0 draft, on the owner's live app»;
   - the line of §38 point 4 is closed as kept on purpose;
   - `stable-release.md`: its top paragraph says the first tag is `v1.1.0`, by this answer.
2. **The notes of 1.1.0,** in Ukrainian and English, in `docs/release-notes/1.1.0.md`:
   - what changes for a user;
   - the update: tabs come back, Claude resumes;
   - the way back.

   Short; the owner pastes them into the draft.
3. **Part 2 of `plan-decision-3.md`** for the draft: the download command and the sha256 to compare. The owner follows it
   as written.
4. **S11 of plan 03:**
   - `migration-03-report.md` and `.uk.md`: report §14 onward, §40 included, moved out of `migration-02-report.md`, which
     ends with a pointer. New report sections go into `migration-03-report.md` until plan 04 starts.
   - `architecture.md`, ADRs 0003, 0005 and 0006, the divergence register complete.
   - **Plan 03 §7 (definition of done):** each box ticked with its evidence (the script or the test). What is not met is
     listed as carried over to Migration 04.
   - **The outline of Migration 04,** as input for the owners, who write `plan-migration-04.md`
     (`notes-migration-04-05.md`, header). Built from notes §3, the carry-overs above, and what this migration taught.
     Not a plan.
5. **One small cleanup:** `kermach-next` out of the branch lists of `ci.yml`, `release-win.yml` and `release-stable.yml`,
   after the owner has deleted the branch.
6. **Report §40.**

## 3. For the owners

- **Delete the branches that are wholly in `main`:** `kermach-next`, `cutover-03`, `stable-01`, `dev/ci-skip-docs`.
  `daemon-checks` and `project-image-icons` each hold one commit that is not in `main`: keep or drop, your call. `macos` is
  the Mac line.
- **The broken pre-releases** (`-2`, `-2.1`, `-3`, `-3.1`, `-4`): delete their release entries if not done yet, keeping
  the tags. Apps on 1.0.9 still read only 30 releases.
- **For plan 04,** the open decisions of `notes-migration-04-05.md` §6:
  - `host.bridge`;
  - the plugin `apiVersion` in 04;
  - hidden terminal tabs: stream, or pause and replay.

  They are settled when plan 04 is written.

## 4. Order

1. The user merges these answers: a pull request, merged by an owner's bypass so that it does not wait for the full checks.
2. Rostyslav tags `v1.1.0`, and the draft is built.
3. Rostyslav moves the live app to it, then two or three days of work.
4. The executor, in parallel: §2.
5. Publish, the check from 1.0.9, the tag ruleset.
6. Plan 04, written by the owners from the S11 outline. Migration 04 starts on `main`.
