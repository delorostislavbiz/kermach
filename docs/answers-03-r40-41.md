# Answers to the report, sections 40–41 (1.1.0 tagged, every comment in English) — 12.12.2026

From the project owners. Applies to `docs/migration-03-report.md` §40–§41 at `main` = `1b0ed57`.

**Accepted as done, checked:**
- **Pull requests 10–28 and the deleted branches.** On GitHub there are now only `main`, `archive/main-v1`, `macos`,
  `kermach-next`, `daemon-checks`, `project-image-icons` and the user's merged `deps/2026-12-12`.
- **The proof of the documents-only CI.**
- **`v1.1.0` on `ee136e5`,** with `release-stable` green on every tag step for the first time, the update from 1.0.9
  included.
- **The comments.** Our own count on `1b0ed57` finds, outside the two frozen daemon copies, only the 12 lines of Russian
  literal types in JSDoc. They stay with the strings.
- **The reasoned departures of §41.2,** and the anchor of `t2152-field-mark` moved to code.

The comment work did more than translate: the claims that still named `daemon/daemon.js` were checked against
`daemon/next`.

## 1. The three findings of §41

1. **`build/make-exe.js`: delete it, don't repair it.** It is the TERMINALUS-era tool that renamed `TERMINALUS.exe`
   into `Kermach.exe` and re-pointed shortcuts and the `\TERMINALUS\` scheduler tasks. Nothing builds with it:
   `stage.mts` makes its own rcedit calls, and the other mentions are comments and the lint list in `vite.config.ts`.
   That removes mismatches 1 and 2 with the file. Remove its entry in `vite.config.ts` and the mentions in comments.
2. **`restart-race`, attempt 1 of run 49008248603: fix or quarantine, as ADR 0006 says, after a diagnosis.** The scenario
   is D-002, the start path of the app: up to three starts within one 10 s wait. A first start with no answer for 10.8 s
   means none of the three answered in time. From that run's logs and journals, say which daemon it was (Effect or the
   frozen copy) and what each start did:
   - **The starts happened, and a daemon was slow on a cold runner:** quarantine it with that reason. Then tell us
     whether the 10 s wait is too tight for a cold machine; a user's first start after install is one.
   - **A start was missing, or a started daemon never served:** it is a bug in the start path. Fix it, with a test that
     was red.

   Report the diagnosis even if it is the first: this path decides whether a user's first window gets its tabs.
3. **The probe output lines naming `src\daemon\daemon.js`:** correct them to the frozen copy they actually run, unless a
   golden compares those lines. In that case leave them and say so.

All three touch tests or an unused build file. Nothing in the 1.1.0 installer changes, so they may merge while the draft
is out. If the diagnosis of (2) shows a bug in the app's start path, it is a fix for 1.1.0: say so first. The draft is
then deleted and re-tagged after the fix, as `stable-release.md` says.

## 2. 1.1.0: less for the owners to do by hand

- **The notes:** put the text of `docs/release-notes/1.1.0.md` into the draft with
  `gh release edit v1.1.0 --notes-file …`, keeping its lines of version, commit, NSIS and SHA-256. Check that it stays a
  draft and is not marked as a pre-release. Editing a draft is yours; publishing stays the owners'.
- **Rostyslav's part:**
  1. the move of the live app (part 2 of `plan-decision-3.md`);
  2. two or three days of work on it, with the once-lines of `soak-log.md`;
  3. then publishing;
  4. then the check from a 1.0.9 install;
  5. then the tag ruleset for `v*`.

## 3. Branches

- The user deletes `deps/2026-12-12` (merged), and `kermach-next` when he decides.
- After `kermach-next` is deleted: r38-39 §2 (5), the branch lists of the three workflows.
- `daemon-checks` and `project-image-icons` wait for the owners, as before.

## 4. Order

1. The executor:
   1. §2, the notes into the draft;
   2. §1 (2), the diagnosis of `restart-race`, reported before anything else;
   3. §1 (1) and (3), one pull request each, merged when green.
2. Report §42.
3. Rostyslav: §2, his part.
4. The owners write `plan-migration-04.md` from `docs/migration-04-outline.md`. They settle the open decisions of
   `notes-migration-04-05.md` §6 there.
