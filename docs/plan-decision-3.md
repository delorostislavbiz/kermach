# Plan for decision 3: one source of the app

For `docs/answers-03-r35.md` §2 and §3 (2). Read only, 11.12.2026: nothing was changed in `D:\TERMINALUS` and nothing of
this was tried. **[R]** — read in the code or on the machine; **[A]** — an assumption, to be checked on the day.

> **Decision 3 was taken on 11.12.2026 (`docs/answers-03-r36.md` §2): TERMINALUS becomes an archive.** Part 1 below is **not
> done** and is kept only as a record: no clone in `src`, no changes to the gate, no edits of `CLAUDE.md`, `АГЕНТ.md` or
> `ОРКЕСТРАТОР.md`. **Part 2 stands as written.** The owner of `terminalus` still has to confirm that it is an end and not a
> pause (§2 (6) there).
>
> - **The six copies, before the freeze.** The owner commits what is uncommitted in them and pushes their branches to the
>   private remote of `terminalus`: `kermach/conveyor-1`, `kermach/cookie-import`, `kermach/credits-c5`,
>   `kermach/design-okno`, `kermach/modes-1`, `kermach/tg-human`. None is merged. A feature wanted later is redone in
>   `kermach` as an ordinary change with a test, starting from its diff. Seen on 11.12 [R]: none of the six is on the remote;
>   nothing under `src/` is uncommitted in any of them, only outputs of checks.
> - **`D:\TERMINALUS\app` is not part of the archive yet.** It is the live app; the taskbar shortcut, both tasks of the
>   Scheduler and both hook files point into it. It is left untouched until part 2, and until then `deliver.js` stays only as
>   the emergency repair of the live app, from the frozen `src`.

## Part 1. The workshop: `D:\TERMINALUS\src` becomes a clone of `kermach`

**A clone, not a submodule.** A submodule makes every change of the app two commits (in `kermach` and the new pointer in
`terminalus`), and `git worktree`, which `kermach copy` uses, leaves a submodule empty. With a clone `terminalus` stops
tracking `src/` (`git rm -r --cached src`, `/src/` in `.gitignore`); the files stay where they are.

**Before it: six copies hold work that was never merged** [R], each with changes in `src/`: `conveyor-1` (24 files),
`cookie-import` (7), `credits-c5` (9), `design-okno` (8), `modes-1` (16), `tg-human` (12). Once `src` leaves
`terminalus` they cannot be merged by `kermach copy`. For each one the owner decides: merge first, carry over as a patch
(`git diff main...kermach/<name> -- src`, applied in `kermach` with `-p2`), or drop.

| What | Change |
|---|---|
| Order, step 1: the same code | no gate running, no open copy; `src` renamed to `src-old`; `git clone` of `kermach` to `src` at **`da4fc02`**, `node_modules` copied from `src-old`; the 344 files are compared and are the same; the commit in `terminalus`. Nothing that runs has changed, `deliver.js` still works |
| Order, step 2: the merged code | after the merge: `src` goes to the new `main`, `pnpm install`, `pnpm run build:daemon`, a full gate. **From here `deliver.js` must not be run**: it would put new sources into the live app without the bundle, the modules and Electron (`docs/fact-a-live-app.md`). The live app stays as it is until part 2 |
| Gate, environment | `KERMACH_CHANNEL: 'stable'` inside `childEnv()` of `spikes/gate/run.js`; at the top it is dropped [R] |
| Gate, modules | `src\node_modules` comes from `pnpm install`, no longer from npm. The checks start Electron from `D:\TERMINALUS\node_modules` (44.5.1) [R]: raise it to 45.6.1 in the root `package.json`, or the checks run on another Electron than the app |
| Gate, the bundle | after the cutover `src` needs `dist/daemon-next.cjs`: `build:daemon` before every gate |
| Gate, the checks | folders of checks that name `daemon\daemon.js`: 43, and 15 of them read its text; after the cutover it is `test\fixtures\legacy-daemon\daemon\daemon.js`. 11 take `src` out of the git history of `terminalus`. Counted by a search over 695 folders [R]; how many turn red is known only from a full gate [A] |
| `deliver.js`, `spikes\deliver-*` | work during step 1 only; retired with step 2. An urgent repair of the live app after it is made from `src-old` |
| `publish.sh`, `kermach-public` | retired: the change is already in `kermach`; a release is a tag (`docs/stable-release.md` on `stable-01`) |
| `build\` of `terminalus` | retired; the installer is built in `kermach` |
| `mac.yml` of `terminalus` | builds from `src/package-lock.json` with npm [R]; `kermach` has `pnpm-lock.yaml`. It breaks; the Mac line is to be built from `kermach` |
| Copies for agents | `kermach copy new` in `terminalus` gives a copy **without** `src`. A change of the app: a worktree of `src` put at `<copy>\src` [A], or a copy made inside `src` |
| The board's reviewer | `grader.js` reads `git diff` of the project folder [R]; it would see no change of the app. Until the program learns this, an agent attaches the diff of `src` to the card |
| Rules of the agents | `CLAUDE.md` (lines 20, 28–29, 48), `АГЕНТ.md` (40, 49), `ОРКЕСТРАТОР.md` (5, 18–27): the app is committed in `D:\TERMINALUS\src` on a branch and goes to `main` of `kermach` through green CI; everything else is committed in `terminalus`, as today. The path `app\resources\app\plugins\roadmap\…` becomes `src\plugins\roadmap\…` |
| History | 529 commits of `terminalus` touched `src/`; they stay there and are read as before. `kermach` starts with its own 41. The commit that takes `src` out names `da4fc02` as the point where they are equal |

**The way back:** `src-old` back to `src`, and `git revert` of the one commit in `terminalus`. It is clean until the first
change made in `kermach`; after that the change has to be carried back by a patch.

## Part 2. The live app moves from `D:\TERMINALUS\app` to `%LOCALAPPDATA%\Programs\Kermach`

Only after the first stable release is built as a draft. The installer looks only into its own folder [R]: it will **not**
see the old app, not stop it and not warn. So the old one is stopped by hand.

1. **Agents finished; both tasks of the Scheduler disabled** (`\Kermach\a-51b89b9d` is disabled now, `\Kermach\a-c8042108` is
   ready) [R]. «Остановить всё». No `Kermach.exe` from `D:\TERMINALUS\app` is left, the holder of the tray icon
   (`--tray`) included.
2. **A copy of `%APPDATA%\Kermach`** beside it. This folder stays the data of the app: projects, tabs, settings and
   sessions carry over with nothing to move. It is also the one thing the new version writes into, so the way back needs it.
3. **The installer**, default folder. Start; the tabs come back, Claude with `--resume`.
   - **The file of the draft** (added 12.12.2026, `docs/answers-03-r38-39.md` §2 (3)): the draft of `v1.1.0`, built by
     `release-stable` 49002017861 on `ee136e5`. A draft is seen only by people who can write to the repository, so the
     download goes through `gh`, signed in. In PowerShell, in the folder where the file should go:
     ```
     gh release download v1.1.0 -R delorostislavbiz/kermach -p Kermach-Setup.exe
     (Get-FileHash .\Kermach-Setup.exe -Algorithm SHA256).Hash
     ```
   - **The sha256 to compare** (the same is in the notes of the draft):
     `D7EF0516AACA95CE5CA2441FBB3B51424CF12A75127F6EA36BA1182871DE17E8` (135 283 782 bytes). Checked on 12.12: the file
     downloaded with the command above gives this hash. Another hash: do not install, tell the executor.
   - Then run `Kermach-Setup.exe` by a double click: it installs into `%LOCALAPPDATA%\Programs\Kermach`.
     Windows SmartScreen may warn: the installer is not signed.
4. **The window «Автоматизации» is opened once.** Only opening it compares the tasks with the place of the program and writes
   them again [R]; a start alone does not. Until then a task would start the **old** program on the live data. Then
   look in the Scheduler: both tasks name the new path. The program puts back its own on/off state: `a-51b89b9d` is off in it
   and stays off, `a-c8042108` is on and is enabled again [R].
5. **The taskbar:** unpin the old icon (it points to `D:\TERMINALUS\app\Kermach.exe`) [R], pin the new one. Clicking the old
   one by habit would open the old program on the same data.
6. **Check:** `hooks-settings.json` and `codex-hook.json` in the data folder name the new path (both name the old one now
   [R]; the daemon writes the first at its start, the second at the next check of Codex [A]); one Claude tab and one
   Codex tab answer; `kermach` works in a tab; «Проверить обновления» answers.

**The way back:** «Остановить всё», uninstall the new one (the data stay), put the copy of the data folder back if the old program
does not like the new files, start `D:\TERMINALUS\app\Kermach.exe`, open «Автоматизации» once so that the tasks point
back. The old folder is not touched at all; 424 MB, deleted on the owner's word after some weeks.

## What the owner decides

**Answered on 11.12.2026, see the note at the top:** 1 — no, an archive; 2 — none is merged; 3 — part 2 with the 1.1.0 draft.

1. `kermach` as the only source, and `src` as a clone: yes or no.
2. Each of the six copies: merge, carry over, or drop.
3. When: part 1 needs a quiet day without agents; part 2 needs the first stable release.
