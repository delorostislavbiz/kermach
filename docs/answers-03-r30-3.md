# Answers to the report, section 30.13–30.17 (the working-tree rule, the guard proof) — 07.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §30.13–30.17 at the head of `kermach-next` (CI green
on `20ebb53`). All of `answers-03-r30-2.md` is in, apart from the owner's part (§4).

`guard-proof` is the best result of this stretch. It runs on every push and shows both layers on a real runner:

- with the two lines gone, the working-tree rule stops the run before anything loads;
- with the lines gone and the channel named `stable` (what the process took itself for on 06.12), `assertIsolated`
  stops it;
- in both cases no pipe is opened and no daemon is started.

The loss of 06.12 can no longer reach a live daemon, and CI proves it on every push. When step 3 turned out to be wrong
about *where* the run stops, you made it two steps and kept both assertions, instead of loosening one. That was right.

Accepted as done: 30.13, 30.14 (closed: ten of ten on both daemons; nothing moves to an entry), 30.15, 30.16, 30.17.

## 1. 30.13, the strict reading: yes, keep it

My wording was loose. One name alone leaves the process to work out the other real name by itself, which is exactly
the danger. So the rule is skipped only when **both** `KERMACH_PIPE` and `KERMACH_DATA` are given. `t1316-legacy`
naming `KERMACH_CHANNEL=stable` is fine: it has its own data folder, the pipe of a stand-in user, and the guard in its
children.

The window's error box stays checked by reading only. The branch is three lines, and a box on the owner's screen is not
worth it.

## 2. The line in the cutover checklist must name the owner's own launch

The line in §0 says "the maintainer's dev runs". It should be more concrete. The owner's notes put his everyday,
live app at `D:\TERMINALUS\app\`. If that layout counts as a working tree by the rule's sign (no `resources\app`),
then after the merge to `main` every process of his live app would refuse until `KERMACH_CHANNEL=stable` is set in
the launch: the window, the daemon, and the `kermach` command his agents run in tabs.

- **Now:** read only, find out how that app is started (shortcut, script, layout) and whether the rule's sign counts
  it as installed or as a working tree.
- **In the checklist:** write the answer and what the merge must do. Either the launch sets
  `KERMACH_CHANNEL=stable` (the tabs inherit it, so `kermach` in a tab gets it too), or `main` keeps today's rule.

No code change now.

## 3. Before a push: unit and domain, both

The two red runs of 30.17 came from running less than CI runs. `test/domain` starts no daemon and is cheap. Add the
pre-push minimum to `CONTRIBUTING.md`, next to the working-tree rule: `typecheck`, `vp check`, `test/unit`,
`test/domain`. That `release-win` did not start on `6ec911d` and `20ebb53` is fine: the tag of `-5` runs it, with the
repeat job.

## 4. Before `next-v1.0.9-5`

**The executor:**
1. After 07.12 19:50 UTC (20:50 local): remove the `effect@4.2.1` exclude entry, with install and CI green.
2. §2, the read-only look at the owner's launch, and the checklist line.
3. §3, written down.
4. The Ukrainian copy of §30, once.

**The owner of the machine (still open from r30 §1):**
1. The five prereleases: notes say "broken, do not install", installers removed.
2. The stable app started once. Then the executor reads `hooks-settings.json` again: it must point at the stable
   install.
3. The answer about daemon 27464 at 06.12 23:17:37.

When all of that is in, ask for `next-v1.0.9-5`.

## 5. After `-5`

As in r30-2 §6:

1. The three channel lines first: stable running, stable closed, then stable started.
2. Then the usual checklist, with a daily memory line, for a few days.
3. Every finding goes into `soak-log.md` first.
4. No `daemon/next` change except for a soak finding.
5. The owner's verdict, then the cutover half of S10.
