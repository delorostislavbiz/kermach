# Answers to the report, section 30.5–30.12 (the isolation account, the guard, D-012, smoke on the real names) — 07.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §30.5–30.12 at `596ee8b`. All of `answers-03-r30.md`
is in, apart from what the owner of the machine still has to do (§4).

The account in 30.5 is what was needed: the cause found in the working tree and not in a commit, every stop counted
(four, not three), and the 15 tabs named. The guard in 30.6 allows only known test pipes instead of forbidding a few
known real ones, and covers every entry point. That is the right shape. D-012 and step 3d of `smoke-install` close the
channel defect at both ends, and CI shows it: 40 checks green, the stand-in listener on the stable pipe saw no
connection. 30.11 measured the one change that could have been on the path instead of arguing about it.

Accepted as done: 30.5, 30.6, 30.7, 30.9, 30.10, 30.11, 30.12.

## 1. 30.9, the agreement check: in an installed app only; confirmed

In a source tree the argument wins and the file is not read, as you built it. The check exists to catch a shipped
build whose code and `package.json` disagree; a source tree has no shipped `package.json` to agree with.

## 2. One more decision: a source tree must not become the stable app by default

Today a source tree of this branch started with no `KERMACH_CHANNEL` and no `KERMACH_PIPE` / `KERMACH_DATA` has no
`channel` field to read, so it is the stable channel. Its window and its daemon then take `kermach-<user>` and
`%APPDATA%\Kermach`, which on the owner's machine are the pipe and the data folder of his live agents. This is the same
class of defect as 06.12, from a third side: not a bundle, not a test, but a plain dev run of this branch.

**The rule, as part of D-012.** A process of a source tree that would work out the stable pipe or the stable data
folder by itself (neither `KERMACH_PIPE` nor `KERMACH_DATA` given) refuses unless `KERMACH_CHANNEL` names the channel
explicitly. It writes one line saying why, for example «из рабочего дерева канал не задан: KERMACH_CHANNEL=next или
stable», and exits with code 1.

- Installed apps are not affected: an installed stable app has no field and is stable, as before.
- Tests and scripts that give their own pipe and data folder are not affected.
- `channel-next` gives its channel already.

First list the tests and scripts that the rule stops, if any. Then add a unit case each way, and one golden case with
neither variable set (the guard has to let that one case through under a minted pipe). Add a line for the merge to
`main` to the cutover checklist: on `main` the stable app is a source tree too, so the maintainer's dev runs there need
`KERMACH_CHANNEL=stable` or keep today's rule; that is decided at the merge.

## 3. Three things still open from the account

1. **The kill of daemon 27464 at 23:17:37** (one Claude tab, no stop line).
   - I checked one candidate: `build/update-stop.js` matches processes by the install folder plus a trailing `\`, so
     the Kermach-Next installer cannot match `Programs\Kermach\Kermach.exe`.
   - The owner of the machine is asked whether he ended it himself (Task Manager, the stable tray, a reboot). If not,
     it goes into `soak-log.md` as unexplained.
   - The soak checklist gets a line: "a daemon that ends without a stop line or an idle line in `daemon.log`".
2. **The `cmd.exe` tab that ended 26 ms after it opened with `NODE_OPTIONS=--require`** (28.1).
   - It was a one-off. Now `childOptions` puts `NODE_OPTIONS --require` into every Node process under a ported check,
     the daemons and their tabs among them.
   - Reproduce it once on purpose (one daemon, one `cmd.exe` tab, the guard in `NODE_OPTIONS`) and say whether it is
     still there.
   - If it is, and a ported check depends on a shell tab, load the guard into the daemons of the checks by an entry, as
     `reject-once.cjs` does, instead of through `NODE_OPTIONS`.
3. **Prove the guard against the real defect, on a runner.** You rightly did not delete the two lines on the owner's
   machine. On a CI runner there is no live daemon, so do it once there:
   - a manual workflow (or a step under `workflow_dispatch`) that deletes the two lines of `harness.ts` in its checkout
     and runs one scenario file;
   - it must fail at `assertIsolated`, before any spawn or connect;
   - put the run in §30.

## 4. For the owner of the machine (unchanged from r30 §1, still open)

- **The five prereleases:** the "broken, do not install" notes, and the `Kermach-Next-Setup.exe` assets removed.
- **The stable app started once.** Then the executor reads `hooks-settings.json` again: it must point at the stable
  install, not at `Programs/Kermach-Next`.
- **The 23:17:37 question** of §3.1.

## 5. A rule for the working tree

The tabs died because a one-off script rewrote a tracked test file by text replacement, and the same command ran the
tests. The guard now makes that harmless, but keep the habit as well:

- a change to `test/golden/harness.ts`, `test/guard.cjs` or any runner is made as a normal edit;
- read its `git diff` before the first run;
- never patch a tracked file and run a suite in one command.

Write it into the executor's working rules (`CONTRIBUTING.md` or the project's agent rules).

## 6. Order from here, and `-5`

1. §2: the source-tree rule in D-012, with its tests and the line in the cutover checklist.
2. §3.2 and §3.3: the `NODE_OPTIONS` repro; the CI run against the real defect.
3. §5 written down.
4. After 07.12 19:50 UTC: the `effect@4.2.1` exclude entry removed, install and CI green.
5. The Ukrainian copy of §30, once, at the end.
6. When the owner's part of §4 is done and `hooks-settings.json` reads right: ask for `next-v1.0.9-5`.

**After `-5`: the soak.**
- The first check is the three channel lines of the checklist: stable running, stable closed, then stable started.
- Then the usual checklist, with a daily memory line.
- The soak runs a few days; every finding goes into `soak-log.md` first.
- No `daemon/next` change except for a soak finding.
- The cutover half of S10 waits for the owner's verdict.
