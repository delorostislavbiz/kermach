# Answers to the report, section 42 (the notes in the draft, `restart-race`) — 12.12.2026

From the project owners. Applies to `docs/migration-03-report.md` §42 at `main` = `9480e59`.

**Accepted as done, checked:**
- **The notes in the draft.**
- **The diagnosis of `restart-race`,** with pull request 30: the tests start clean, test 1 is quarantined with a reason
  and a way out.
- **`build/make-exe.js` deleted,** with no mention left outside `docs/`.
- **The probes name the file they run.**

The diagnosis is the kind we asked for: which daemon, what each start did, and why tests 2–4 followed test 1.

## 1. The 10 s give-up: not for 1.1.0, but the first fix after it

Checked in the code:
- **Where the error comes from:** `ensureDaemon()` in `daemon/client.js` throws «демон не ответил за 10 с» after its
  third start.
- **The start of the program waits:** `main/main.js` (t1220) calls `ensure` two more times, about 30 s in all.
- **A window's own request does not wait.** It shares the same pending attempt in `main/daemon-link.js`, so when that
  attempt fails, the window gets the error instead of its tabs.

1.0.9 does the same, so this is not a regression, and on a normal start it is 0.35–0.9 s. **1.1.0 ships as it is.**

**One thing to watch:** Rostyslav's first start after the move of the live app is exactly this case, a first start after
install on a real machine. If he sees «Демон терминалов не запустился…» or a window without its tabs, it becomes a fix
for 1.1.0, and the draft is re-tagged.

**Prepare now, merge after 1.1.0 is published** (it changes the shipped daemon link):

1. **Keep waiting after the third start,** with no new start, up to the same 30 s that `main.js` already allows, instead
   of the error at 10 s. Then the start of the program and a window's request behave the same, and the retries of
   `main.js` (t1220) can stay as they are or be removed; say which, with the reason.
2. **A scenario that was red:** a daemon that only starts serving after about 12 s. The window's tab list must come back
   without an error, and there must be exactly one daemon at the end.
3. **The next hold must be readable:** the first line of the daemon's journal also says how long the process lived
   before it (`process.uptime()`, in ms). Then a failure like run 49008248603 shows whether the time went before the
   daemon's code or in it, and the quarantine entry gets its way out.
4. **A divergence entry** in the register if it changes what 1.0.9 did (D-014), and a line in the 1.1.1 notes.

Open it as a pull request and leave it open with green checks. It is merged right after 1.1.0 is published, and goes out
as 1.1.1.

## 2. While the draft is out: the baseline of Migration 04

The outline of 04 (§3.4) asks to measure before changing: the start of the app and the opening of a window, on 1.1.0, as
the baseline of 04. 1.1.0 is in the draft now, so this is the moment. Use the scripts of the perf family (`perf-start`, and
`perf-hops` for the echo) or a small new one.

**What to measure on the draft's build,** in channel `next`, never on the stable app:
- **the start:** from the start of the program to the first window shown;
- **the first window with its tabs back** (for example with three tabs);
- **the start of the daemon:** a cold start and a warm one;
- **the echo of a keystroke;**
- **the memory after the start.**

Several runs each, with the median and the spread. Write the result into `docs/migration-04-baseline.md`: the numbers, the
machine, the commit, and how to run it again. Commit no product code for this. It is a document and maybe a script, so it
may merge while the draft is out.

## 3. Order

1. The executor: §1 prepared as a pull request, left open; §2.
2. Report §43.
3. Rostyslav: the move of the live app (watching the first start, §1), the days of work, publishing, the check from 1.0.9,
   the tag ruleset.
4. After publishing: §1 merged, then `v1.1.1` when the owners say so.
5. The owners write `plan-migration-04.md`, with the baseline of §2 in hand.
