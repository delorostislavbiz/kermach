# Answers to the report, section 28 (the scheduler; the tag) — 06.12.2026

From the project owner. Applies to `docs/migration-02-report.md` §28 at `e27abd5`. All of `answers-03-r27.md` is in.

The predictions held where it counts:

| Measure | Before the fix | After the fix |
|---|---|---|
| echo with windows (legacy: 23.75 ms) | 36.3 ms | 21.9 ms |
| peak of the inbox | — | 0 |
| loop turns inside the daemon per keystroke | 2 | 0 |
| handles in the long run | — | the same as before, to the unit |

The commit order also worked as intended. The harness commit explained every trace that moved, and the one behaviour
commit (`309baba`) can be reverted on its own.

## 1. The tag (§28.10): `next-v1.0.9-3.1`, on `e27abd5`, now

- **Leave `next-v1.0.9-3` on `a83d0a6`.**
  - A published tag with a release is never moved.
  - Edit the notes of that prerelease to say: "superseded by `next-v1.0.9-3.1`. It lacks the scheduler fix, so the echo
    is 1.6× slower with windows on tabs that pour output."
- **Name this state `next-v1.0.9-3.1`.**
  - "3" stays the name of the cutover soak, and ".1" follows the `-2.1` pattern the release pipeline already builds.
  - Prerelease order is right: `-3` < `-3.1` < `-4`.
- **Put the tag on `e27abd5`, the current head, once its CI is green.** After `b0a2605` there are only docs. The daemon
  is the one that was measured: the code of `9faa627`, rebased onto `8d39245`, which touches no daemon file. The `repeat`
  job runs on the tag and gives the repeat evidence.
- **The soak clock starts at `-3.1`.** The scheduler changes when every fiber runs, so the hours on `-3` don't count
  toward "a few days". Record them in `soak-log.md` as `-3` anyway: they are data.
- **Why the tag doesn't wait for the work below.** Everything below is tests and docs. None of it changes the daemon,
  unless §4 finds a bug. In that case the fix becomes `-3.2`, and the soak restarts only if the fix touches the daemon.

## 2. The start handler (§28.9 q1): keep next as it is, and register it

The two daemons swap the start handler at different points:

| | Legacy | Next |
|---|---|---|
| Where the swap happens | the end of its file (`daemon.js` 2558), before `hookServer.listen` | `host.serving()` (`Daemon.ts` 253) |
| What is already done at the swap | nothing: the hook server, the probe of the old pipe (up to 1 s), the pipe itself, the key file and the hook settings all come later | the pipe is taken, the hook server listens, the key and the hook settings are written, the looks are started |
| Is the dispatcher running? | — | no, it starts after the swap |
| An error between the swap and the start of serving | logged, and the daemon goes on | «упал», exit code 1 |

In next, nothing is served in that window and no tab exists yet. So an unknown error there means the start failed:
- «упал» puts the cause in front of the user;
- exit code 1 frees the pipe;
- D-002 (`ensureDaemon()` starting the daemon again while nobody listens on the pipe) then brings up a fresh daemon.

In legacy the same error is swallowed, and the half-started daemon either:
- never listens, and stays alive while the window waits; or
- listens without its key file or hook settings. It then holds a pipe it cannot serve, and D-002 can't help because
  someone *is* listening.

So next fixes a latent weakness. Moving the swap to where legacy has it would copy that weakness.

To do:
- register it as **D-011**: an unknown error before the daemon serves ends it with «упал» and code 1;
- pin it with one more case in `start-fail.test.mts`: a throw after the pipe is taken and before `serving()`, then
  «упал», code 1, and a released pipe. Recording legacy in the same case is welcome, but not required.

## 3. The quiet echo (§28.9 q2): after the cutover, and probably never

The split already shows where the 0.07 ms is. Two hops inside the daemon:

| Hop | Legacy | Next |
|---|---|---|
| socket → `pty.write` | 0.03 ms | 0.10 ms |
| `onData` → `sock.write` | 0.00 ms | 0.02 ms |

That adds up to 0.09 ms. It is what one signal costs on its way through the inbox, `update` and the interpreter: the
price of the single writer, not a defect. 0.07 ms is about 1/240 of a 60 Hz frame. Write it into §7a as a known cost
with these numbers, and leave it there. If someone ever wants it back, it goes on the post-cutover list next to the lazy
hook-body `Schema`.

## 4. The one red `warm-hand` (§28.5): find out which side it was, before the cutover

It failed at line 121: after the window cleared the mark (`runs: ''`), one more warm came within 6 s. There are two
possible readings, and they are not equal:

- **(a) A test race.** A warm that started *before* `runs ''` was applied finished after the test read `n`. The `\r`
  goes out 300 ms after the text, and under 100 % CPU those 300 ms stretch. Then the test should read `n` only when no
  warm is in flight.
- **(b) A daemon bug.** A warm was *decided after* the mark was gone. That means a request sent to Claude that the user
  turned off, which costs tokens. It must be fixed before the cutover, and it could be a timing effect of the new
  scheduler.

**What to do.** Read the times in that run's daemon log, if the output was kept:
- the `прогрев кеша` line;
- the moment `runs` was applied.

If the log is gone, reproduce the failure: run the file under an induced CPU load (a busy process beside it), 20 times
each on `b0a2605`, on `a83d0a6` and on legacy. Report which reading it is. Only a fix of (b) touches the daemon.

**Soak checklist.** Add one line: `daemon.log` has no two warm lines for the same tab closer together than the warm
term.

## 5. What is not pinned (§28.9 q3)

- **The six journal-only lines.** A listing in `port-gaps.md` is enough, as r27 §3 said.
- **The guard around `close()` at shutdown (two green mutations): a test before the cutover.**
  - Its effect is not the journal line. If one tab's `close()` throws, the guard decides whether the other tabs still
    close (their trees killed, `sessions.json` flushed) and whether the daemon still exits. That is an effect on
    processes and files, so it is in the r27 §3 class.
  - The harness already injects faults (`breakScreens`, `treeFails`). The test: one tab's close throws at shutdown, then
    the journal line appears, the other trees are killed, and the daemon exits.
- **`stop` of a named loop made a no-op: pin it through the probe, or list it with its reason.**
  - Why it stays green: a new fork under the same key in a `FiberMap` already interrupts the old fiber, and the `Look`
    and `Save` handlers check their own conditions. So a `stop` that does nothing changes nothing a client can see.
  - The one place it matters: setting the sleep threshold to 0. The old sleep look would then keep waking every 5–30 s,
    doing nothing.
  - The probe already gets the daemon's collections. If it also reports the size of `loops`, a domain test can check
    "threshold 0 → no sleep look" in the same style as the leak tests. If you would rather not touch the probe, list
    `stop` in `port-gaps.md` with this reason.

## 6. Small items

- **The "no 8.3 name" test:** print which branch ran, so that CI tells us.
- **The `cmd.exe` tab with `NODE_OPTIONS=--require`:** the same in both daemons, and only with a test injector. Leave it.
- **The tripwires of r26 §1:** the start is about +19 ms against legacy in Electron (the limit is +40 ms), and the
  bundle is 664 KB (the limit is 1 MB). Both are inside.
- **During the soak, do not start the second half of S10.** That half is the old daemon leaving the shipped app, the
  frozen copy, the removal of `KERMACH_DAEMON_IMPL`, and ADR 0005. It waits for the owner's soak verdict.

## 7. Summary

| Item | Decision |
|---|---|
| §28.10 the tag | `next-v1.0.9-3.1` on `e27abd5` after green CI; `-3` stays and its notes say it is superseded; the soak counts from `-3.1` |
| §28.9 q1 the start handler | Keep next. Register D-011; add one case to `start-fail` |
| §28.9 q2 the quiet echo | Explained by the split (the cost of one signal through the dispatcher); written into §7a; not chased |
| §28.9 q3 not pinned | Journal-only: listed is enough. The `close()` guard: a test. `stop`: the probe's loop count, or listed with its reason |
| §28.5 `warm-hand` | Decide between a test race and a daemon bug from the log, or by reproducing under load; fix only (b) in the daemon; one soak line |

## 8. Order from here

1. The owner tags `next-v1.0.9-3.1` on `e27abd5` and edits the notes of `-3`. The soak starts.
2. Executor: `soak-log.md` records `-3` and `-3.1`, plus the warm line of §4.
3. The `warm-hand` question (§4). If it is a daemon bug: the fix, a test, and a request for `-3.2`.
4. D-011, with its `start-fail` case.
5. The `close()` guard test, and `stop` (probe or list).
6. The "no 8.3 name" branch printed; §7a gets the known cost of §3.
7. Report §29. Then wait for the soak verdict before the cutover half of S10.
