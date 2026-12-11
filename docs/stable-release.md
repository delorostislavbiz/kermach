# How a stable release for Windows is made

Prepared on the branch `stable-01` (`docs/answers-03-r35.md` §3 (3)), brought up to date with `main` after the cutover (11.12.2026). Not
used yet: no tag was made. Before the first one: the update test by hand and the open once-lines of `docs/soak-log.md` on
`next-v1.0.9-7` (`docs/answers-03-r37.md` §1, §5).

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
