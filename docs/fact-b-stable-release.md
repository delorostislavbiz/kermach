# Fact B: how a stable release is made today, and what one from the merged `main` needs

For `docs/answers-03-r34.md` §4. Read only, 10.12.2026. No script was run.

## Today: by hand, on the owner's machine

Release 1.0.9 (17.11.2026) is the example; the files are in `D:\TERMINALUS\spikes\release-1.0.9`.

1. **The tree** is put together by hand: the code of the release before, the files that were delivered to the live app
   since, the new number in `package.json`.
2. **The installer:** `node build\make-setup.js --src … --out build\out\1.0.9\Kermach-Setup.exe`. It takes Electron from
   `D:\TERMINALUS\app` (44.5.1), the code **with its `node_modules`** from `--src`, NSIS from the cache of
   electron-builder. 122 426 778 bytes, not signed.
3. **The release:** the owner runs `publish.sh`. It pushes the public copy to `kermach` `main`, then
   `gh release create v1.0.9 … --target main` with the notes.
4. **The live app** does not take this installer; it gets the code by `deliver.js` (`docs/fact-a-live-app.md`).

No workflow builds a stable release. **The Mac version** is a separate line: branch `macos` (17 commits that are not in
`main`; `main` has 2 that are not there), tags `v*-mac`, made by the second owner.

**The updater's feed is the list of GitHub releases.** The app asks for the first 30 releases of `kermach`, drops drafts
and pre-releases, reads the number from a tag of the form `v1.2.3`, looks for a file named exactly `Kermach-Setup.exe`,
and takes the highest number. It checks the file against the sha256 that GitHub gives for it.

## What a stable release from the merged `main` needs

| # | What | Why |
|---|---|---|
| 1 | `build/stage.mts` learns the stable channel | the names `Kermach-Next`, the notification id and `channel: 'next'` are fixed in it. Stable: `Kermach`, `electron.app.Kermach`, **no** `channel` field, `Kermach-Setup.exe`. `make-setup.js` and the NSIS script already take these as parameters, and their defaults are the stable ones |
| 2 | a workflow on tags `v*` | `release-win` listens to `next-v*` and `repeat-*` only. The pattern must not catch `v*-mac` |
| 3 | `smoke-install` for the stable channel, on the real names | today it requires channel `next` and treats a pipe `kermach-<user>` as an error. For stable the two sides change places |
| 4 | an update from 1.0.9 in that test | the real users come from 1.0.9: Electron 44, `node-pty` beta.15, a legacy daemon that is running |
| 5 | a number above 1.0.9 in `package.json` | `package.json` says 1.0.9 now; the updater would answer "you have the latest" |
| 6 | a full release, not a pre-release, file name `Kermach-Setup.exe` | otherwise the updater does not see it |
| 7 | the first one installed on the owner's live app | `docs/answers-03-r34.md` §6 (3); it needs the answer to fact A |

## Three things found on the way

1. **`ci` and `release-win` will not run on `main`.** Both have `branches: [kermach-next]`, for pushes and for pull
   requests. After the fast-forward a push to `main` starts nothing, and the required checks of `answers-03-r34.md` §5
   would wait for ever. The branch lists must be changed in the last commit before the merge, or in the first after it
   and before `main` is protected.
2. **Pre-releases push the stable release out of the updater's 30.** There are 29 releases now. v1.0.9 is the eleventh
   from the top, with 10 above it (8 of them `next-v*`). With 20 more releases of any kind above it, an app of 1.0.8
   would be told that there is no release. A new stable release starts the count again. The fix is one line in
   `main/update.js` (ask for 100), but only for versions released with it; for the ones already installed the remedy
   is to delete old pre-releases.
3. **The Mac branch will need a merge of its own.** `macos` started from 1.0.9. The daemon, the toolchain and the pnpm
   layout of the merged `main` were never built or run on a Mac in this project.
