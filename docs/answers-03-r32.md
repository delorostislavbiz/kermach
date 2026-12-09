# Answers to the report, section 32 (soak days 1–2: the key finding, the stable app) — 09.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §32 and `docs/soak-log.md` at `e8fa6a4`.

Two days on `next-v1.0.9-5`, the owner works only in Kermach-Next, and his word is "everything works, nothing is
slow". The checks bear it out: no D-010 line, no «упал», the right pipe and folder, and a journal end explained by a
Windows restart (System log 1074/6006) instead of being guessed at. The finding of 08.12 is the kind a soak exists to
catch: a defect of both daemons that no test reached.

## 1. Question 1, the key: yes to your proposal, with three additions

**Yes to points 1–4:**
1. a short retry of the rename;
2. if the key still cannot be written, the daemon does not serve;
3. `daemon/daemon.js` is not touched;
4. a register entry (D-013), and a new soak tag.

**On the retry.** This is the known Windows behaviour that `graceful-fs` has worked around for years: `rename` gets
`EPERM` / `EACCES` / `EBUSY` while another process (a reader, an antivirus scanner) holds the file for a moment. So:
- retry only those three codes, with a growing pause, for a total of about 2 s;
- any other code fails at once;
- the unit test drives a `rename` that fails N times and then succeeds, one that never succeeds, and one with another
  code.

**On "does not serve".** Next takes the pipe first and writes the key after it, so that a daemon that lost the pipe
never overwrites the winner's key. Keep that order. But the dispatcher, which answers `hello`, must not start until
the key is on disk. If the retries run out, log the same line, plus «— выхожу», and exit with code 1 **before
serving**. That frees the pipe, and the window's start logic (D-002) starts another daemon. Add a scenario, or a domain
test through the harness's fault injection: the key cannot be written → no `hello` is answered → the process exits →
a second start serves.

**Three additions:**
1. **Find out the cause, cheaply, with no daemon.** Two processes on files in the temporary folder:
   - one reads a key-like file in a tight loop, the way the window does;
   - the other writes a temporary file and renames it over that file, 1000 times.

   Count the `EPERM`s. If the reader alone produces them, the cause is known and the retry is sized by it. If not, say
   so: then the cause is outside us (an antivirus, for example), and the retry covers that too.
2. **No temporary file left behind.** If the rename finally fails, remove `daemon.key.<pid>.tmp`. At start, remove
   `daemon.key.*.tmp` whose pid is not alive. The one of 08.12 is still in the owner's folder: the executor may remove
   that single file (it is the daemon's own leftover).
3. **A candidate for Migration 04, not now.** The window's «полная остановка» could not stop a daemon that refuses
   everyone: it found no daemon, because it learns the pid through a `hello`. `build/update-stop.js` already finds the
   processes of its own install folder by path. Put "full stop falls back to the install folder's daemon by path" into
   the register's candidates for 04 (`main/` is not changed in 03).

**The tag and the clock.** The fix becomes `next-v1.0.9-6`, with the usual gates.

- **The soak clock does not restart.** The change is confined to the start of the daemon and pinned by tests.
- **The verdict then needs at least one full day of work on `-6` itself.**
- **Install `-6` over the running `-5`, with the stable app open.** That ticks three lines at once: «update over a
  running daemon» (group 3), «stable running» (group 1) when a tab is opened in Kermach-Next beside the stable app,
  and the channel lines again on the new build.

## 2. Question 2, the stable app: yes to your proposal, with one addition

The owner working only in Kermach-Next is the strongest signal a soak can give. Asking him to keep a second app open
"all along" only to watch for interference is no longer needed. Three things cover that now: the working-tree rule,
the guard, and the step of `smoke-install` on the real names, which runs on every tag.

- «stable running» is done once, as you propose. The install of `-6` over `-5` with the stable app open (§1) is the
  natural moment.
- «side by side all along» is replaced by that check, plus `smoke-install` on the real names on every tag.
- **The addition:** the owner's two scheduler tasks start the stable app with `--automation`. Every time one fires
  while Kermach-Next runs, the two apps *are* side by side, without anyone doing anything. Read those moments in both
  journals (the stable daemon starts on `kermach-<user>`, the next daemon goes on, nothing crosses), and write them
  under «Days».
- The stable app stays installed and runnable until the cutover verdict: it is the way back.

Change the checklist accordingly, and keep the old line in «Where each line came from».

## 3. Smaller points

- **The memory line.** Write the number of **live** terminals at the moment (from `list`), not "several" or "opened
  since". Without it the lines cannot be compared, and the verdict's "no growth beyond legacy" needs that comparison.
- **The documents of r31 §3** (the "Current state" of the report in both languages, `channel-next.md`, the drafts) are
  not started. Do them during the soak, after the fix of §1.

## 4. §32.4, the return to `main`

This is for the owners to decide, not the executor: the plan stays as it is until they say otherwise. To help them
decide, report the facts, read only:

1. how many commits `main` has since the branch point, and whether a merge of `kermach-next` would be a fast-forward;
2. what of `cutover-checklist.md` would have to be done before the stable app could be built from the merged tree
   (the old daemon leaves the shipped app, the stable channel uses the next daemon, the dev-run rule on `main`);
3. which of the drafts of S11 would have to be finished for a merge.

Keep it to one page in the report.

## 5. Order from here

1. §1: the cause probe (no daemon), then the fix with its tests, D-013 and the clean-up of the temporary files; the
   candidate for 04 in the register.
2. Gates. Then ask for `next-v1.0.9-6`. The owner installs it over the running `-5` with the stable app open.
3. §2: the checklist changed; the `--automation` moments read.
4. §3: the memory line with live terminals; the documents of r31 §3.
5. §4: the one page of facts for the owners.
6. The soak goes on. The verdict by r31 §2, with at least one full day on `-6`.
