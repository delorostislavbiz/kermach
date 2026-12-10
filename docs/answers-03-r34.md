# Answers to the report, sections 33–34, and the way from here to `main` — 10.12.2026

From the project owners. Applies to `docs/migration-02-report.md` §33–34 and `docs/soak-log.md` at `688ff5d`.

**The owners' decision:** the soak looks good, and `kermach-next` returns to `main`. Below is what is left of the
soak, what has to be known and decided before the merge, the merge itself, and the work after it.

## 1. §33 and §34: accepted

- **D-013 is the model of how a finding should go.**
  - The cause was measured with no daemon: one reader alone makes 604 of 1000 renames fail with `EPERM`.
  - The retry is sized by that measurement.
  - The real failure path was run before the tag: `daemon.key` made a folder, exit 1 after 1.9 s, and the window
    connected after 3.5 s through D-002.
  - It has a scenario, and a journal line that tells a day on `-6` whether the retry was ever needed.
- **§34 gives the facts the order below is built on:** `main` has 0 commits since `da4fc02`, so the merge is a
  fast-forward, and it lists what each order needs.

## 2. Finish the soak: small, one to two days

Not all of the verdict criteria of r31 §2 are met yet:

- the third day is reached on 11.12 at 07:58;
- `-6` is not installed;
- no line of group 3 is ticked in the log, although some are done in fact (stable closed and started on 08.12;
  Windows restarted the machine on 09.12 at 05:21).

What is left:

1. **The owner installs `-6` over the running `-5`, with the stable app open.** That ticks «stable running», «update
   over a running daemon» and the channel lines on `-6`.
2. **The once-lines, in about an hour:**
   - close and reopen the window;
   - Stop All, and stop from the tray;
   - a clean exit;
   - sleep and wake;
   - a Codex tab doing a real task;
   - a Windows notification.

   For the restart of 09.12: did the tabs come back and the conversations resume? If yes, that line is ticked from the
   journals. The executor reads the journals and ticks each line.
3. **One full day on `-6`**, with the daily lines and memory lines that give the number of live terminals.
4. **`688ff5d`** is the owners' dev-tool bump made during the soak (pnpm 12.28.0, `@effect/tsgo` 0.76.2, `vite-plus`
   pinned to 1.9.0). Its lockfile change touches only the pnpm and tsgo entries. Confirm on CI that
   `dist/daemon-next.cjs` built at `688ff5d` is byte for byte the one of `-6` (`a9b9681`), so the soak is not
   affected.
5. **The `--automation` part of r32 §2 does not apply** while the scheduler task is disabled. Mark it so in the
   checklist; it is not a condition of the verdict.
6. **The verdict:** the owner's word in `soak-log.md`, with the criteria read against the log.

## 3. The archive of the old `main`: done by the owners, not the executor

Before the merge the owners keep the old `main` for history, at the branch point `da4fc02`:

- a branch `archive/main-v1`;
- an annotated tag `main-v1-final`;
- both protected on GitHub against moving and deleting.

The executor writes it into `cutover-checklist.md` §0 ("the way back: the code") and into the draft of ADR 0005. It
does not push them.

## 4. Before the merge: two facts and two decisions

**Fact A (executor, read only, now): where is the live app delivered from?**

§30.19 says the owner's everyday app is delivered from `D:\TERMINALUS\src\`, a private repository. Compare its HEAD
with `da4fc02`: the same commit, an ancestor, or diverged? List what is in `src` and not in GitHub's `main`, and the
other way round. If the tree he delivers from is not GitHub's `main`, or has moved on, the merge plan must say how the
merged code reaches it. Keep it to one page.

**Fact B (executor, read only): how a stable release is made today, and what it needs after the merge.**

`release-win` builds channel `next` only, on `next-v*` tags. Describe how the stable app is built and delivered today:
by hand from `src`, a GitHub release, the stable updater's feed. Then list what a stable release from the merged
`main` needs:

- the workflow for the stable channel, on `v*` tags;
- `smoke-install` on the real names for the stable channel;
- the updater's feed.

**Decision 1 (owners): the working-tree rule on `main`.**

Recommended: keep it on `main`. Then the owner's own check runner in `D:\TERMINALUS\src` sets `KERMACH_CHANNEL=stable`
once, at its top, and its children inherit it. It is the protection that would have saved the 15 tabs of 06.12, now
for his own checks.

**Decision 2 (owners): merge before or after the cutover.**

Recommended: merge right after the verdict, as a fast-forward, and make the cutover the first change on `main`. That
unfreezes `main` now, and it splits the risk for stable users in two:

1. the first stable release from `main` brings the new toolchain, Electron 45 and D-012, still on the legacy daemon;
2. the next one brings the Effect daemon.

The cutover is small and fully listed in the checklist, and channel `next` stays as the pre-release channel for it and
for Migrations 04 and 05.

The alternative is the cutover on the branch first, then the merge: `main` stays frozen about a week longer, and stable
users get both changes in one release.

## 5. The merge: the owners, after the verdict, the two decisions and the two facts

- **A fast-forward of `main` to `kermach-next`, with green CI on that commit.** For example
  `git push origin origin/kermach-next:main`. Git refuses that push if it is not a fast-forward, so nothing can be
  overwritten by mistake.
  - The commits keep their ids, so the `next-v*` tags lie on `main`'s history.
  - Do not squash and do not use "Rebase and merge": both rewrite the 292 commits.
- **After it:**
  - protect `main` (pull requests, required checks `ci` / `checks` and `golden`);
  - `kermach-next` stays until the cutover lands, then it is deleted (its history is `main`'s);
  - `CONTRIBUTING.md` and the README say that `main` is where work happens.

## 6. After the merge, on `main`

1. **The cutover, as a pull request:** `cutover-checklist.md` §1–§4, with ADR 0005 accepted. Then a short soak of the
   cutover build in channel `next` (`next-v1.0.9-7`), with the legacy daemon gone from the shipped app.
2. **The stable release pipeline** of fact B, before the first stable release from `main`.
3. **Stable releases** in the order of decision 2, each installed on the owner's live app first.
4. **S11:**
   - `docs/migration-03-report.md` (+ `.uk`): move §14–§34 of this report there, with a one-page summary on top;
   - ADR 0006;
   - "superseded in part" on ADR 0003;
   - `architecture.md` §13–§14 ("the daemon", not "a second daemon");
   - the register complete.
5. **Migration 04** (the main process and `bin/` to TypeScript and Effect), in slices on `main`, each soaked through
   channel `next`. Then **Migration 05** (the UI), starting with the one-day check of `notes-migration-04-05.md` §4.1;
   that is where effectcn is looked at.

## 7. Order for the executor now

1. §2: the bundle-identity check of `688ff5d`; after the owner installs `-6`, the journals read and the lines ticked;
   the `--automation` part marked "does not apply".
2. §4: facts A and B, one page each.
3. **Prepare the cutover, without merging it:** a branch `cutover-03` from `kermach-next` with
   `cutover-checklist.md` §1–§4 done and ADR 0005 filled in up to the date of the verdict. CI green, not tagged.
   Whichever order the owners choose in decision 2, it is ready.
4. The drafts of r31 §3 that are left: `architecture.md` §14, ADR 0006.
5. Report §35. Then wait for the verdict and the owners' two decisions.
