# Answers to the report, section 43 (the live app on 1.1.0, D-014, the baseline) — 13.12.2026

From the project owners. Applies to `docs/migration-03-report.md` §43, `soak-log.md`, `divergence-register.md` and
`migration-04-baseline.md` at `main` = `deb1fad`.

**Accepted, checked:**
- **The move of the live app to the 1.1.0 draft,** with its first start clean, without a re-tag. The soak log of the move
  is thorough: data copied, the tasks and hooks re-pointed, Claude and Codex tabs answering.
- **D-014.** `START_WAIT_MS` = 30 s in `ensureDaemon`; the scenario was red at 11.8 s; the register entry; the journal
  line with the process's lifetime.
- **The narrowed t1220 retry.** It now covers only the `hello` timeout. It has no test of its own; that is carried over
  to Migration 04, which brings tests of `main.js`.
- **The baseline,** and the repair of `perf-hops.cjs`, broken since D-012. The start after a reboot, with the files not
  in the disk cache, can be measured later on any reboot of the owner's machine.

## 1. Pull request 36 is merged: the first public release is 1.1.1, not 1.1.0

PR 36 was merged on 12.12 at 23:51, by an owner and not by the executor, before 1.1.0 was published. So `main` now holds
1.1.0 plus the D-014 fix, which was planned as 1.1.1. Nothing is undone. The `v1.1.0` draft is pinned to `ee136e5` and
did not change.

Instead of publishing 1.1.0 and 1.1.1 one after another, **1.1.0 is not published, and 1.1.1 is the first public
release.**
- **Users of 1.0.9 get one update,** with the fix in it. `release-stable` tests the update from 1.0.9 on every tag.
- **The days already worked on 1.1.0 still count** for everything except D-014, which is one wait in `daemon/client.js`
  and one line of the journal.
- **Rostyslav's live app goes from the 1.1.0 draft to the 1.1.1 draft** by running the installer over the running app.
  That is the first in-place update with the Effect daemon on the stable names, the path of every later update (1.1.x →
  1.1.y). It gets tested on the build that ships.

**Steps:**
1. **The executor, one pull request, merged when green:**
   - `package.json` 1.1.1;
   - `docs/release-notes/1.1.1.md` made the notes of a first release from 1.0.9: the text of `1.1.0.md`, plus the D-014
     line, in Ukrainian and English;
   - the top of `docs/stable-release.md` and of `soak-log.md`: the first public release is 1.1.1, by this answer.
2. **Rostyslav:** `v1.1.1` on `main` after that pull request. Type the whole name.
3. **The executor, after the `v1.1.1` draft is green:**
   - its notes pasted in (`gh release edit --notes-file`, keeping the lines of version, commit, NSIS and SHA-256; a
     draft, not a pre-release);
   - **the `v1.1.0` draft deleted:** the release entry only, never published. The tag `v1.1.0` stays, as the record of
     what was soaked; the updater reads releases, not tags.
4. **Rostyslav:**
   1. the 1.1.1 draft's installer, run over the running 1.1.0, with tabs open (sha256 from the draft). The tabs come back,
      and the journal has the new line «процесс жил N мс»;
   2. a day of work, with the once-lines still open;
   3. publish 1.1.1;
   4. the check from a 1.0.9 install;
   5. the tag ruleset for `v*`.

## 2. Branches

`fix/ensure-wait-30` (merged in the GitHub window, so its branch stayed), `docs/answers-03` and `deps/2026-12-12` are wholly
in `main`: delete them. Turning on «Automatically delete head branches» stops this for every merge, whoever makes it:
```
gh repo edit delorostislavbiz/kermach --delete-branch-on-merge
```

## 3. Order

1. The executor: §1 (1).
2. Rostyslav: §1 (2).
3. The executor: §1 (3); report §44.
4. Rostyslav: §1 (4).
5. The owners: `plan-migration-04.md`, with the baseline in hand.
