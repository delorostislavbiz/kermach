# Fact A: where the owner's live app is delivered from

For `docs/answers-03-r34.md` §4. Read only, 10.12.2026. Nothing was changed in `D:\TERMINALUS`.

## The answer

**The code is the same; the repositories are not.** The live app is delivered from `D:\TERMINALUS\src`, in the private
repository `terminalus`. Its 344 files are byte for byte the ones of GitHub's `main` (`da4fc02`). The two repositories
have no common commit, so a merge on GitHub does not reach `src`: somebody has to carry the code over.

| | Private `terminalus` | Public `kermach`, `main` |
|---|---|---|
| HEAD | `d75a5212b`, 30.11.2026 | `da4fc02` |
| Commits | 934 | 41 |
| Same commit / ancestor / diverged | none of them: unrelated histories | |
| Files of the app | `src/`, 344 | the same 344, at the root |
| Only here | everything outside `src/` (the board, the probes, the build scripts, the Mac workflow) | 8 files: `.editorconfig`, `.gitattributes`, `.gitignore`, `FOR-REVIEWERS.md`, `FUNCTIONS.md`, `LICENSE`, `README.md`, `THIRD-PARTY-NOTICES.txt` |

How it was compared: the blob ids of `git ls-tree -r` on both sides; 344 equal, none different. `src` has no uncommitted
change.

## What runs on the machine is a little older

`D:\TERMINALUS\app\resources\app` holds the code of `f619539c8` (the delivery of 30.11), file by file. `src` is one
commit ahead (`d75a5212b`, two roadmap cards). So the live app is **behind** `main` by that commit.

## How the code gets there today

`spikes/t260-deliver/deliver.js` copies every file of `src` into `app\resources\app` while no window is open, makes a
backup, and compares byte by byte; the daemon takes the new files at its next start. It **leaves out `node_modules`**,
deletes nothing that is only in the app, and does not touch Electron.

## What the merge plan has to add

After the merge this way of delivery is not enough. `main` will differ from `src` by 68 files (52 of
them are the TypeScript sources of the daemon, which are not shipped), and by three things that `deliver.js` does not carry:

1. **The bundle.** `dist/daemon-next.cjs` is built, it is not in git. Before the cutover the stable app works without
   it; after the cutover it does not start a daemon without it.
2. **`node_modules`.** The live app has `node-pty` 1.2.0-beta.15; the branch is on 1.2.0-beta.19.
3. **Electron.** The live app is on 44.5.1; the branch is on 45.6.1.

`cutover-checklist.md` §0 says that for the launch of this app the merge must do nothing. That is true of the *launch*
(the folder is `resources\app`, so the app counts as installed). It is not true of the *delivery*.

**Question to the owners:** how does the merged code reach the live app? Two ways are visible: (a) the live app becomes
an ordinary install of the stable installer, and `src` is no longer its source; (b) `src` takes the code of `main`, and
the delivery learns to carry the bundle, `node_modules` and Electron. Where the next change of the app is written, in
`terminalus` or in `kermach`, follows from the same answer: until it is given there are two sources of one program.

## For decision 1: `KERMACH_CHANNEL=stable` in the owner's check runner

- The runner is `spikes/gate/run.js`, 757 checks. **Set at its top, the variable does not reach the checks:**
  `childEnv()` drops every `KERMACH_*` and `TERMINALUS_*` variable of the parent. It has to be set inside `childEnv()`,
  next to the other defaults.
- Most checks do not need it. The runner already gives each one `TERMINALUS_PIPE` and `TERMINALUS_DATA`, and the
  working-tree rule accepts the pair under the old names too (`platform.envOf`).
- In the table of checks, 45 take one or both away (`DATA` in all 45, `PIPE` as well in 2: `t1920-copy`,
  `t2099-utf8`). These can stop with the line «из рабочего дерева канал не задан …», unless the check names its own
  pair in its code. That was not read check by check, and nothing was run.
