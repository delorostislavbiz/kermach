# Answers to Migration 04, S0–S2 (the design note) — 13.12.2026

From the project owners. Applies to `docs/migration-04-report.md` S0–S2, `docs/main-inventory.md`, `docs/main-design.md`
and `docs/main-architecture.md` at `main` = `337a8da`.

**Accepted:**
- **S0:** the version 1.2.0 after the `v1.1.1` tag, D-015 opened, and the type ratchet, checked both ways.
- **The CI cut:** from 7.6 to 5.5 minutes on the full path. The gates fail a cancelled run, and the daemon suites are
  scoped by a list of folders known to be outside the daemon, so a new folder runs everything.
- **S1, the inventory.**
- **S2, the design note and `main-architecture.md`.** They are the plan made concrete: every claim carries a file and line,
  and what is not verified is listed in its own section (§12).

**The design is approved. S3 may start.**

## 1. The decisions (the note's list)

| # | Decision | Answer |
|---|---|---|
| 1 | Main built file by file into `dist/main/`; the plugin and CLI require paths moved in one mechanical commit, outside the plugin fence | **Yes.** The fence is opened for that commit and for the test that forbids the source paths afterwards. The single bundle waits for Main Architecture Evolution. |
| 2 | S5 is about 2.5 times the plan: all 105 plugin-owned channels move, in ten pull requests | **Yes, all of them in 04.** The 72 that plugins' own windows use could wait for 05, which rebuilds those windows. But 04 is the lower-risk place for a move that is mechanical and checked by transcripts, and 05 then starts with one plugin path instead of 72 channels. Do the 33 that go through the shared preload first, as your order does. |
| 3 | Core parts with an internal `handle(cmd, args, caller)` | **Yes.** It is internal and not published. |
| 4 | The payload check in report mode in 04 | **Yes.** Refusing is decided in 05 from the soak's journal. The journal line never carries a value. |
| 5 | D-015 (booleans answer `false` on refusal), D-016 (authorize before reading the payload), D-017 (the report line), D-018 (four sends become invokes) | **Yes, all four,** each red first in the crooked sweep. |
| 6 | `settings:schemes` and `settings:version` stay sync in 04 | **Yes;** async in 05. |
| 7 | The adapter authorizes before decoding, and does not encode answers in the product; the transcripts check the answer schemas instead | **Yes.** |
| 8 | `main.log` is part of the oracle | **Yes,** with the normalizations of §7.5. |
| 9 | The start after a reboot: six reboots, alternating builds | **Yes, in S10 only,** at Rostyslav's convenience. One command per reboot, nothing in autostart or the Scheduler. |
| 10 | The perf gate is a fresh 1.1.1 run in the same sitting | **Yes.** |
| 11 | `MainRuntime` made before `whenReady` | **Yes,** on one condition: nothing in it calls an Electron API before `ready`. A service that needs Electron is acquired after `ready`. |
| 12 | The close in two phases | **Yes.** |
| 13 | `daemon/protocol.js` and `daemon/client.js` kept as generated compatibility bundles at their installed paths; moved to S7 | **Yes.** It matters: every later installer's `update-stop.js` loads them from the installed app. Making `update-stop.js` self-contained is a good later item. |
| 14 | The full-stop fallback by the daemon's journal, the command line and the start time (D-019) | **Yes.** |
| 15 | A 15 s limit on `codexHook` (D-020), after the queue check | **Yes.** |
| 16 | The CLI moved to `dist/bin/kermach.cjs`, with the wrappers changed | **Yes.** |
| 17 | A window's own `ensure` keeps no `hello` retry | **Yes.** It waits for a slow start since D-014. |
| 18 | `tray.js` and the shell watcher of `agents.js` stay plain TypeScript in 04 | **Yes.** |
| 19 | The channel-check exit extended to the built CLI | **Yes.** |

The departures listed at the top of the note are accepted with these decisions, including the six-part split of
`terminals.js`.

## 2. From the note's "seen on the way" (§13)

1. **`build/update-stop.js:44, :50` calls `powershell.exe` and `taskkill` by short name, and `:50` kills a bare `/PID`
   without checking its start time.** The project's rule is to kill by PID as a tree, checked against the start time
   (`own-root`). An installer that kills a reused PID kills a stranger's process. Fix it in S7, with the other stop
   work, as a D-entry with a red-first case. It ships with the 1.2.0 installer.
2. **`main/stop-all.js:95` kills one pid without its tree.** Find out whether that is on purpose. If it is, write the
   reason beside it; if not, fix it in S7 the same way.
3. The two `host.bridge` bypasses that the inventory missed (`browser/window.js:154`, `frame/window.js:12`) are in your
   order of S5 already. The inventory gets the line correction (`ANSWER_MS` at `:22`) when it is next touched.

## 3. For the owners

- **«Allow auto-merge» and «delete branches on merge» are still off.** Rostyslav, from the owner's account:
  `gh repo edit delorostislavbiz/kermach --enable-auto-merge --delete-branch-on-merge`. Until then the executor's pull
  requests wait for a hand merge.
- **1.1.1** (report 03 §44): what is left is Rostyslav's part:
  1. the update again with tabs open (the tabs must come back), and sleep/wake;
  2. a day of work;
  3. publish;
  4. the check from a 1.0.9 install;
  5. the `v*` tag ruleset.

## 4. Next

S3: the transcripts recorded on 1.1.1 main, and the replay runner green on the unchanged JavaScript. Then S4 as the note
describes it; its first spike is what `vp pack --unbundle` produces (§12 item 3), with `tsc` emit as the fallback.
