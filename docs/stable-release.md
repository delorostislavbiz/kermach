# How a stable release for Windows is made

Prepared on the branch `stable-01` (`docs/answers-03-r35.md` §3 (3)), brought up to date with `main` after the cutover (11.12.2026).

**The first public release is 1.1.1** (`docs/answers-03-r43.md` §1). The fix D-014 (pull request 36) was merged into
`main` before 1.1.0 was published, so 1.1.0 is not published: its draft is deleted, its tag `v1.1.0` stays as the record
of what was soaked, and `v1.1.1` is tagged on `main` with `package.json` 1.1.1 and the notes of
`docs/release-notes/1.1.1.md` (the text of 1.1.0 plus the line of D-014). The owner's live app goes from the 1.1.0 draft
to the 1.1.1 draft by running its installer over the running app. The paragraph below is the plan as it was for 1.1.0.

**The first tag is `v1.1.0`, on `main` as it is** (`docs/answers-03-r38-39.md` §1). Its draft is the soak: the owner's live
app moves to the draft's `Kermach-Setup.exe` (part 2 of `plan-decision-3.md`), the once-lines still open in
`docs/soak-log.md` are ticked on it in two or three days of ordinary work, and then it is published by steps 4–5, with the
notes of `docs/release-notes/1.1.0.md`. While the draft is out, `main` takes only documents and fixes; a fix for 1.1.0
means the draft is deleted and `v1.1.0` is tagged again on the fixed `main`. After publishing: a tag ruleset for `v*`, no
update and no deletion.

1. **The number.** A commit on `main` raises `version` in `package.json`. It must be above the last published stable
   release: the updater compares numbers. The first one is `1.1.0`
   (a new Electron and a new daemon), accepted by the owners (`docs/answers-03-r36.md` §2).
2. **The tag.** The owner puts `v<number>` on that commit and pushes the tag. `release-stable.yml` checks the number,
   builds `Kermach-Setup.exe`, installs it on a runner, updates the published 1.0.9 to it, and makes a **draft**
   release. Tags `v*-mac` and `next-v*` do not start it.
3. **The owner's own machine first.** The owner downloads the file from the draft and installs it. A draft is seen only by
   people who can write to the repository, and the updater of the app never sees it.
4. **The notes.** The first line of the draft is replaced by what is new, in Ukrainian and in English.
5. **Publish.** `gh release edit v<number> --draft=false --latest`, or the button on GitHub. From this moment every
   installed app offers the version. The file must keep the name `Kermach-Setup.exe`, and the release must not be marked
   as a pre-release: otherwise the updater passes it by.

**The way back.** Before step 5: delete the draft. After it: mark the release as a pre-release (the updater stops
offering it). Those who have installed it need a release with a higher number: the updater does not go down.

By hand, on a development machine: `pnpm run build:daemon`, then `pnpm run dist:stable`. It only builds. The install smoke
test runs on a runner only.
