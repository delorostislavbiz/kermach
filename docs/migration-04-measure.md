# The measure of Migration 04 (S10) — main against the baseline

Measured 14.12.2026, 07:12–07:51, for plan 04 S10 and `docs/main-design.md` §10: main at `2068d6f` (all of S3–S9 merged)
against a fresh build of `v1.1.1` in the same sitting, and against `docs/migration-04-baseline.md`. Medians; `n` is the
number of samples. No product code was changed for it.

**Result: the perf gate is not met.** Three of the four start rows are over the limit of +10 % against a fresh 1.1.1:
the first window is 13–15 % later, cold, warm and with three tabs. (Fixed afterwards: the section "The fix" at the end
has the cause and the new numbers, within the limit by 1 to 6 ms; "The second fix" has the profile the owners asked for,
the source maps taken out of the production build, and the measure of `main` after it: +7.1 %, +8.0 % and +5.6 %.) The echo, the memory, the first line of JavaScript and
the daemon are within it. The start after a reboot is not measured yet: it needs six reboots of the owner (see the end).

## The numbers

Two sittings of the same method, one after the other; the verdict is on both pooled (n = 18 a side). The limit is the fresh
1.1.1 × 1.10 (§10: "the build under work must be within +10 % of that run").

| Measure | Baseline (12.12) | v1.1.1 now | main now | main vs v1.1.1 now | Within +10 %? |
|---|---|---|---|---|---|
| program start → first window ready, cold (no daemon) | 590 ms | 576 ms [558..976] | 653.5 ms [626..1084] | **+13.5 %** | **no** (limit 634) |
| the same, warm (daemon alive) | 563 ms | 542 ms [527..967] | 622 ms [599..1061] | **+14.8 %** | **no** (limit 596) |
| the same, the project window with 3 tabs | 675 ms | 751 ms [642..1188] | 855 ms [727..1361] | **+13.8 %** | **no** (limit 826) |
| program start → the third tab attached ("three tabs back") | 1111 ms | 1432.5 ms [1075..1616] | 1502.5 ms [1150..1809] | +4.9 % | yes |
| echo of a key press under load, median of the run medians (6 runs a side) | 21.53 ms | 20.96 ms [20.21..21.39] | 21.81 ms [20.26..22.39] | +4.1 % | yes |
| memory 8 s after the first window, the app, cold: working set / private | 539 / 383 MB | 532 / 378 MB | 553 / 390 MB | +3.9 % / +3.1 % | yes |
| the same, warm | 603 / 386 MB | 612 / 392 MB | 633 / 417 MB | +3.5 % / **+6.5 %** | yes |
| the same, tabs | 828 / 588 MB | 833 / 580 MB | 833 / 589 MB | −0.1 % / +1.5 % | yes |
| program start → first line of JavaScript | 59 ms | 56.5 ms [55..97] | 56 ms [54..65] | −0.9 % | yes |
| the daemon alone, warm start (control) | 191 ms | 176 ms [173..191] | 176 ms [173..193] | 0.0 % | yes |

Two more rows, not budget rows of §10, because they show where the time goes:

| | Baseline | v1.1.1 now | main now | main vs v1.1.1 now |
|---|---|---|---|---|
| program start → connected to the daemon, cold | 601 ms | 591.5 ms [578..838] | 655 ms [631..685] | +10.7 % |
| the same, warm | 337 ms | 325.5 ms [311..348] | 397.5 ms [387..412] | **+22.1 %** |

The sittings one by one, main against v1.1.1 now:

| | sitting 1 (1.1.1 first in every pair) | sitting 2 (main first in every pair) |
|---|---|---|
| first window, cold | +18.6 % | +9.7 % |
| first window, warm | +12.9 % | +15.0 % |
| first window, 3 tabs | +33.1 % | +10.1 % |
| third tab attached | +4.5 % | +7.5 % |
| connected, cold | +10.6 % | +10.7 % |
| connected, warm | +22.3 % | +22.3 % |

Warm is over the limit in both sittings. Cold and the project window are over it in sitting 1 and at the limit in
sitting 2 (+9.7 %, +10.1 %); pooled, all three are over it.

What the numbers say:

- **The extra time is main's own, between its first line of JavaScript and the connect to the daemon.** The first line of
  JavaScript is the same on both (56 ms), the daemon starts in the same 176 ms, and yet main connects to a live daemon
  about 72 ms later (warm: 311..348 against 387..412 ms; the ranges do not overlap in 36 starts). The first window comes
  78 ms later cold, 80 ms warm and 104 ms in the project window with three tabs. The memory moves little.
- **The cause is not investigated here** (S10 measures; nothing was tuned). The candidate the design names itself is
  `process.setSourceMapsEnabled(true)` in `main/hang-watch-first.ts`, whose start cost §3.7 left "not verified", with 95
  `.js.map` files beside the built `dist/main/`; the loading of `dist/effect-main.cjs` (893 KB) and
  `dist/contract-main.cjs` (406 KB) is another. Not verified.
- **The step where it came in is not known.** S4 measured against a fresh 1.1.1 and was within (report, S4: 586 / 550 /
  654 ms against 577 / 562 / 698). S6, S8 (`terminals.js`) and S8 (the windows) measured each against the main before
  them, not against 1.1.1 as §10 asks (`s6-proof\stage-main`, `be28707`, "A B A B against main"); S8 (`terminals.js`)
  alone reported warm +5.8 % and connected +6.5 %. Small steps against the step before can add up unseen.

**A fresh 1.1.1 is more than 10 % away from the page on two rows**: the project window (+11.3 %) and the third tab
(+28.9 %). Cold, warm, the memory and the first line of JavaScript are within 5 % of it, and the daemon control is 8 %
faster than on 12.12. §10 says to repeat the sitting then; it was repeated once, in the other order, with the same
drift (+11.6 % and +29.4 % in sitting 2). So the start of three shell tabs costs more on this machine today than on
12.12 for both builds alike; the gate compares the two builds in the same sitting, so it stands. S8 (`terminals.js`)
saw the same: 1483 ms for the third tab on its base build.

## Method

| | |
|---|---|
| **Code** | **main**: `2068d6f`, worktree `m04/s10-measure`. **1.1.1**: tag `v1.1.1` (`1504980`), detached worktree. Each: `vp pack`, then `node build/stage.mts --channel next --stage-only` → `out/stage/app` (Kermach-Next 1.2.0 and 1.1.1, `"channel": "next"`; main's entry `dist/main/main.js`, 1.1.1's `main/main.js`) |
| **Dependencies** | one `node_modules` for both, a junction to `next-work\node_modules`: between `v1.1.1` and main the lockfile differs only in `@effect/tsgo` (0.77.1 → 0.78.0, a dev tool, installed 0.78.0). The staged apps have their own production `node_modules` (`pnpm install --prod --frozen-lockfile` of each tag's lockfile, done by `stage.mts`). `build/tools` (rcedit, WinShell) copied from `next-work`, so the staging downloaded nothing |
| **Runtime** | Electron 45.7.0 from `node_modules/electron`, the same binary for both builds; Node 24.23.0 (nvm) for the scripts, as the baseline |
| **Scripts** | of main: `scripts/perf-baseline.cjs` (with the new `--first-only`, not used in these runs), `scripts/perf-start.cjs`, `scripts/perf-hops.cjs` |
| **Order** | the start: blocks of 3 rounds (one warm-up start, then cold, warm, tabs × 3), A B A B A B — sitting 1 with 1.1.1 first, sitting 2 with main first; 9 rounds a side a sitting, 18 pooled. The daemon: `perf-start.cjs --runtime electron --rounds 13` with both bundles, the order reversed every round, first round dropped; 12 a side a sitting. The echo: `perf-hops.cjs v1.1.1 40` and `perf-hops.cjs HEAD 40`, alternating, three a side a sitting |
| **When to stop** | three blocks a side, fixed before sitting 1. A fresh 1.1.1 row more than 10 % off the page repeats the sitting (§10); the rest was fixed after sitting 1, before sitting 2: one more sitting in the other order, the verdict on both pooled, no third sitting |
| **Driver** | `D:\AI-PROJECTS\Kermach\s10-proof\run-sitting.sh`, medians by `s10-proof\sum.cjs s1 s2`; the raw rows, outputs and the machine log are in `s10-proof\s1\` and `s10-proof\s2\` |

`perf-hops.cjs` packs the daemon of the commit in a temporary worktree and runs it with the harness of main; the echo is
the daemon's (Migration 04 changes the daemon in 8 files, 10 lines). It writes its bundles and a `package.json` into
`node_modules/.kermach-perf/hops/` and `node_modules/.kermach-perf/`, which existed from earlier steps: through the
junction that is `next-work\node_modules`. Nothing else in `node_modules` was written.

## The machine

The same machine as the baseline: HP OMEN 17-ck0xxx, Intel Core i9-11900H, 32 GB, on AC power, power plan «Максимальная
производительность»; Windows 11 Pro 10.0.26300.

- **Available memory** (`AvailableMBytes` of `Win32_PerfFormattedData_PerfOS_Memory`, before each block): 11,151–12,532
  MB, against 14.5–16.9 GB free on 12.12.
- **Processor** (`LoadPercentage` before each block): 1–28 %, once 99 % (sitting 2, before the first 1.1.1 block; a
  one-off, the outliers of that block — 976, 967 ms — are in the ranges above, not in the medians).
- **Beside it**: the owner's live Kermach with 10 processes (agents in tabs), Chrome, a PDF reader's update service and
  the usual services; never touched.
- **Never touched**: the installed Kermach and Kermach-Next and their data. Every start had its own data folder, pipe
  (`kermach-perf-…`) and `APPDATA` in TEMP, windows hidden, the tray a stub (`scripts/perf-baseline-main.cjs`). After the
  runs no process of the runs was left and no folder of theirs in TEMP.

## What is left: the start after a reboot

The start with the files not in the disk cache needs real reboots (§10: one build per reboot, alternating 1.1.1, 1.2.0,
1.1.1, 1.2.0, 1.1.1, 1.2.0; three samples each; the limit is the same). `scripts/perf-reboot.cjs` is ready:

```
node D:\AI-PROJECTS\Kermach\s10-measure\scripts\perf-reboot.cjs
```

The owner runs it by hand once after each logon, six times. Each run:

- refuses when a sample (or a failed start) of this boot is there already: a second start after one boot is warm. Use
  Restart, not shut down and power on — with Fast Startup a power-on is not a new boot;
- waits until the machine has been up 120 s and the processor is at ≤ 25 % twice;
- runs one cold start (`perf-baseline.cjs --first-only`: no warm-up start) of the build of its turn from
  `D:\AI-PROJECTS\Kermach\s10-proof\reboot\apps\{v111,main}` — copies of the two staged apps of this measure, so the
  1.1.1 worktree could be removed — with the same isolation as above;
- writes `s10-proof\reboot\sample-N.json` (the boot time, uptime, available memory, processor, the owner's Kermach
  processes, and the row); at the sixth it prints both medians and the verdict and writes `summary.txt`.

It needs the folder `D:\AI-PROJECTS\Kermach\s10-measure` (the script, `test/guard.cjs`, the `node_modules` junction with
Electron) until the sixth run. Tested here with `--any-boot` (two real starts under Node 24.23.0: 602 and 651 ms, then a
refusal in the same boot, then the summary over copied samples; the exact command above under the default Node 26.14.0:
633 ms; a refusal after a failed start of the same boot); those test samples were moved to `s10-proof\reboot-test-samples\`, so the
owner starts from sample 1.

## The fix

Found and fixed 14.12.2026 (branch `m04/perf-fix` from `0eb36cd`). Evidence: `D:\AI-PROJECTS\Kermach\perf-fix-proof\`.

**Result: the three start rows are within +10 % now, by 1 to 6 ms.** This is the stop rule of S10: two sittings pooled,
n = 18 a side, no third sitting. In sitting 2 alone two rows are still over: cold +10.1 % and three tabs +11.2 %. The
connect to a live daemon is still +14.8 % (it was +22.1 %). No behaviour was changed for it.

### Where the time went

The bisection: the first-parent merges, each built in its own worktree and staged as above, two ABAB blocks of three
rounds, one sitting (`perf-fix-proof\bisect.txt`). The row is the warm connect (311..348 ms against 387..412 ms in S10).

| Merge | warm connected | warm first window |
|---|---|---|
| v1.1.1 | 322 ms [319..335] | 543 ms [533..552] |
| `f002dbe` S4 (the build) | 329.5 [321..340] | 546.5 [533..559] |
| `8c979c5` S9 | 332.5 [327..340] | 547 [541..555] |
| `732b99a` S7-1 (the daemon link on Effect) | **365 [355..376]** | **581.5 [573..589]** |
| `be28707` S6 (the IPC adapter) | 374.5 [372..385] | 597.5 [585..1033] |
| `2068d6f` S8 (the split of terminals.js and the windows) | 394.5 [380..399] | 611 [598..969] |
| `0eb36cd` main | 394.5 [391..400] | 609.5 [605..1021] |

Only S9 → S7-1 is separated by the ranges: about +33 ms. S7-1 → S6 (about +10 ms) and S6 → S8 (about +20 ms) overlap;
the four merges between `732b99a` and `be28707` were not measured one by one.

A trace of one warm start of each build (every `require` timed, and a CPU profile; `perf-fix-proof\traces\`) shows where:

- **The Effect bundle.** `dist/effect-main.cjs` was 0.89 MB: `export * as Effect from 'effect/Effect'` keeps every member
  of each module, so the bundler could drop nothing. It took ~14 ms to compile and ~6 ms to run at every start, before the
  connect, plus the first run of Effect's fiber runtime (the hang watch and the link, ~10 ms more than 1.1.1's `start()`).
- **More files.** Main loads 114 modules before the first window against 1.1.1's 78 (the split of S6, S7 and S8). The
  CPU profile has +22 ms in compiling (`wrapSafe`) and +19 ms in the stat, lstat and read calls of the module loader. Each
  extensionless `require('./x')` costs a failed stat of `x` before `x.js` is found.
- **Source maps** (§3.7): `process.setSourceMapsEnabled(true)` costs about 5 ms (a staged copy without it: warm connect
  380..387 against 388..403 ms). It stays: without it the stacks in `main.log` would name the lines of `dist/`.
- `dist/contract-main.cjs` is not loaded at the start (the adapter loads it 1.5 s after the first payload), and the
  adapter's queue costs nothing before it.

### What was changed

1. `build/effect-main.ts`: each module is an object of only the members main uses, not `export * as`. The bundle is
   0.28 MB, ~6 ms to compile and ~3 ms to run. The types still come from the real `effect`, so tsc cannot see a member
   missing from the bundle; a missing one hung the start with no line in `main.log` (seen once while making this; since
   #83 it writes a failure line, or leaves the window and the link working: `docs/s7-core.md`, «A fiber that fails»). A new
   case of `test/unit/main-build.test.mts` reads every use `<binding>.<Module>.<member>` in `dist/main/` and fails on one
   that the bundle lacks (checked: with `Scope.Scope` removed it fails).
2. `build/pack-main.mjs`: an extensionless relative require gets the extension Node would find (`./x` → `./x.js`,
   `../daemon/platform` → `../../daemon/platform.js`). The script builds of the same `vp pack` are named by their list
   (`SCRIPT_BUILDS` of `main/paths.js`), not by a stat, so the output does not depend on which config finished first. A
   folder (`./agent-limits`) stays as written.

Each measured on a staged copy against main in ABAB (`perf-fix-proof\r3-sh.txt`, `r4.txt`): the bundle about −11 ms on
the warm first window and −13 ms on the warm connect; the extensions about −11 ms on both.

Checks on the fix: `node scripts/typecheck.cjs` (main 0), `vp check` (0 errors), `vp test run` (127 files, 1697 tests),
`node test/transcripts/replay.cjs` (8 sessions green), the smoke of both channels, `APP_PORTED` on both daemons
(13 and 5 checks). `dist/daemon-next.cjs` is byte-identical to `0eb36cd`'s.

### The numbers after the fix

The method of S10 (`perf-fix-proof\run-sitting.sh`, medians by `perf-fix-proof\sum.cjs`): the fix and a fresh v1.1.1
(`v1.1.1` built and staged the same day), three blocks of three rounds a side a sitting, sitting 1 with 1.1.1 first in
every pair, sitting 2 with the fix first; pooled n = 18 a side. Node 24.23.0, the same Electron 45.7.0. Available memory
before the blocks 10,563–12,152 MB, processor 3–34 %, the owner's Kermach with 10 processes beside it, never touched.

| Measure | v1.1.1 now | fix | fix vs v1.1.1 | Within +10 %? |
|---|---|---|---|---|
| program start → first window ready, cold | 572 ms [561..632] | 623.5 ms [611..662] | +9.0 % | yes (limit 629) |
| the same, warm | 543 ms [535..564] | 596 ms [586..2431] | +9.8 % | yes (limit 597) |
| the same, the project window with 3 tabs | 664 ms [639..791] | 727 ms [699..822] | +9.5 % | yes (limit 730) |
| program start → the third tab attached | 1097.5 ms [1036..1246] | 1159 ms [1131..1262] | +5.6 % | yes |
| echo of a key press under load | not re-run | — | — | — |
| memory 8 s after the first window, cold: working set / private | 537 / 385 MB | 554 / 391 MB | +3.1 % / +1.6 % | yes |
| the same, warm | 605 / 387 MB | 614 / 401 MB | +1.5 % / +3.8 % | yes |
| the same, tabs | 846 / 601 MB | 858 / 614 MB | +1.4 % / +2.1 % | yes |
| program start → first line of JavaScript | 58 ms [56..65] | 58.5 ms [56..65] | +0.9 % | yes |
| the daemon alone, warm start (control) | 175.5 / 176.1 ms | 176.1 / 176.5 ms | +0.3 % | yes |
| program start → connected to the daemon, cold | 592 ms [581..634] | 631 ms [615..667] | +6.6 % | — |
| the same, warm | 327.5 ms [321..341] | 376 ms [371..2205] | +14.8 % | — |

The sittings one by one, the fix against v1.1.1:

| | sitting 1 (1.1.1 first) | sitting 2 (fix first) |
|---|---|---|
| first window, cold | +8.6 % | +10.1 % |
| first window, warm | +7.9 % | +9.6 % |
| first window, 3 tabs | +9.3 % | +11.2 % |
| third tab attached | +4.6 % | +7.2 % |
| connected, cold | +6.9 % | +6.1 % |
| connected, warm | +11.2 % | +15.0 % |

- **The echo was not re-run.** `perf-hops.cjs` writes into `node_modules` through the junction, and the daemon bundle of
  the fix is byte-identical to `0eb36cd`'s, so the S10 number (+4.1 %) stands. The daemon control row is the two
  sittings' medians.
- **Two outliers, in the ranges, not in the medians.** A warm start of the fix at 2431 ms (sitting 1, block 2) had its
  first line of JavaScript at 1869 ms: the machine was busy before main ran (available memory fell to 10,563 MB before
  that block). A warm start of the fix counted 13 processes and 2156 MB (normally 4–6 processes): the memory sum of
  `perf-baseline.cjs` took foreign processes into the tree, probably through a reused pid.
- **What is still over 1.1.1** is mostly the Effect link and its thirty-odd extra modules, and the source maps (~5 ms).

### If more margin is wanted

Not done: each changes what the app writes or shows, so it needs the owner's word.

- **V8 compile cache** (`module.enableCompileCache(<data folder>\compile-cache)` in `main/main.ts` after the branches,
  before `require('./app')`): on a staged copy the warm first window went from 589 to 574.5 ms and the warm connect from
  372.5 to 361.5 ms (`perf-fix-proof\r4.txt`). It writes about 1.4 MB into the data folder, one subfolder per Node
  version; the first start after every update and after a fresh data folder runs on a cold cache (not measured, nor the
  start after a reboot with it).
- **Source maps off at the start** (~5 ms): Node maps only the files loaded after `setSourceMapsEnabled(true)`, so turning
  them on later leaves the stacks of the modules of the start on the lines of `dist/`.

## The second fix

Done 14.12.2026, by the owners' order (`docs/answers-04-s10.md` §1 and §3 (1)). Evidence:
`D:\AI-PROJECTS\Kermach\perf2-proof\`. The older numbers above stay as they were measured.

**Result: the perf gate is met.** Main at `88b89e6` is measured against a fresh v1.1.1, two sittings pooled
(n = 18 a side). The first window is 7.1 % later cold, 8.0 % warm and 5.6 % with three tabs. The limit is +10 %, so
the margin is 17, 11 and 30 ms. Each sitting alone is within the limit too. One cause was found and fixed: the source
maps (#88). The rest of the gap has no fix of the same kind (below). The warm connect to a live daemon is still
+14.4 %; that row is not a budget row of §10.

### The profile

A CPU profile of main's warm start on both builds, from the first line of the entry to the connect line of `main.log`.
The builds were main at `aa9b3c4` (after #80) and a fresh v1.1.1, 9 warm starts each, in one sitting. The profile came
from the inspector in the main process and sampled every 0.1 ms (`prof-entry.cjs`, `analyze.cjs`, `prof2\`). A second
run had no profiler: it timed each module and the calls around the hello (`trace-entry.cjs`, `antrace.cjs`, `trace\`).
The profiler slows the start, so its milliseconds are larger than in the plain runs. They are good for comparing the
two builds, not as absolute values.

| | v1.1.1 | main |
|---|---|---|
| entry → connect, with the profiler | 283 ms | 343 ms |
| modules compiled before the connect | 73 | 110 |
| all of `require` before the connect, inclusive | 129 ms | 179 ms |
| of it: compile (`wrapSafe`) | 49 ms | 70 ms |
| of it: the resolver (`_resolveFilename`) | 37 ms | 48 ms |
| frames of `dist/effect-main.cjs` | — | 23 ms |
| `maybeCacheSourceMap` (the source maps) | — | 7.5 ms |
| without the profiler: `hang-watch.start`, synchronous | 3.0 ms | 11.7 ms |
| without the profiler: `daemon-link.create`, synchronous | 0.7 ms | 4.1 ms |
| without the profiler: `dist/effect-main.cjs`, compile and top level | — | 10.6 ms |

The four candidates of §1, one by one. Only the source maps could be tested by taking them out of a staged copy (the
sitting below). The other three were timed in the trace against v1.1.1, not taken out:

- **The source maps.** They cost time. With `setSourceMapsEnabled(true)`, Node runs `maybeCacheSourceMap` for every
  file loaded after it. It scans the lines of the file (`lineLengths`) and keeps them. The `.map` files themselves are
  not read at the start.
- **The load of `dist/effect-main.cjs`.** About 10.6 ms to compile and run its top level. It is loaded early,
  by `daemon-link.js`, which `app.js` requires at its top, as in 1.1.1.
- **The number of files.** 37 more modules load before the connect: `app.js` and the split of `terminals.js`, the IPC
  adapter, `runtime.ts` with the modules of its layers, and the daemon link in four files. Each file costs a resolve,
  a read and a compile of its own. What `main.js` and `terminals.js` lost, their new parts carry: the modules that
  both builds have cost 2.3 ms less together.
- **What `MainRuntime` and `DaemonLink` build before the hello.** `makeMainRuntime` takes 0.9 ms, because nothing is
  built until the first run. The first run is `inAppScope` in `hang-watch.start`. It builds the layer of the runtime
  and runs Effect's fiber runtime for the first time, cold: 11.7 ms against the 3.0 ms of 1.1.1's `start()`.
  `daemon-link.create` then runs `makeDaemonLink` under `runSync`: 4.1 ms against 0.7 ms.

Two things in the profile were not causes. `node:http` and `node:https` load before the connect in both builds.
Rolldown's `__toESM` copies the properties of `fs`, `path` and the rest at each import, but it is not a cause either
(the test below).

### The candidates in one sitting

Staged copies of main at `aa9b3c4`, each with one change, against a fresh v1.1.1 in one sitting. There were
4 blocks of 3 rounds, and the order of the five apps was reversed every block, so n = 12 a side (`ab1\`, `make-vars.cjs`,
`abab.cjs`). The memory sample was at 1 s, not 8 s, so this sitting has no memory rows.

| | cold window | warm window | 3 tabs window | warm connect |
|---|---|---|---|---|
| v1.1.1 | 592.5 ms | 560 ms | 710.5 ms | 334 ms |
| main | 645.5 ms (+8.9 %) | 607.5 ms (+8.5 %) | 768 ms (+8.1 %) | 384.5 ms (+15.1 %) |
| main, the maps off | 637 ms (+7.5 %) | 602 ms (+7.5 %) | 759 ms (+6.8 %) | 383 ms (+14.7 %) |
| main, the maps on, no `.map` files | 641 ms (+8.2 %) | 615 ms (+9.8 %) | 804 ms (+13.2 %) | 392 ms (+17.4 %) |
| main, `__toESM` once per module | 648.5 ms (+9.5 %) | 627 ms (+12.0 %) | 764 ms (+7.5 %) | 388 ms (+16.2 %) |

The maps off: 5.5 to 9 ms earlier on the first window. Only removing the `.map` files changes nothing, and neither
does making `__toESM` run once per module. Those two were not changed.

**That sitting was disturbed, so the maps were measured again.** Another agent ran tests on the machine from 12:22 to
12:31 local time, while the quiet flag stood. That covers blocks 1 and 2 of the sitting. The maps were measured again
the same day, 14:13–14:26 local time, with the flag held and three apps (`ab2\`):
- v1.1.1;
- main at `aa9b3c4`;
- main with the maps off.

The rest was as before: 4 blocks of 3 rounds, the order reversed every block, n = 12 a side. The processor was busier
than in the final sittings (13–46 %).

| | cold window | warm window | 3 tabs window | warm connect |
|---|---|---|---|---|
| v1.1.1 | 606.5 ms | 579 ms | 697 ms | 346 ms |
| main | 678.5 ms (+11.9 %) | 628 ms (+8.5 %) | 779 ms (+11.8 %) | 400.5 ms (+15.8 %) |
| main, the maps off | 650.5 ms (+7.3 %) | 622.5 ms (+7.5 %) | 769 ms (+10.3 %) | 396.5 ms (+14.6 %) |

The maps off are again earlier on every row: 28 ms cold, 5.5 ms warm, 10 ms with three tabs and 4 ms on the warm
connect. The ranges of the two builds overlap. The verdict of the gate rests on the final sittings below, not on these.

### What was changed (#88)

The build split of §1 item 2, as the owners wrote it:

- `build/pack-main.mjs`: main is built with `sourcemap: false`. This is the default `vp pack`, which CI tests and the
  installer ships.
- `package.json`: a new script `build:dev` (`vp pack && vp pack -F main --sourcemap`), and `pnpm start` runs it.
  The script picks the build, not an environment variable. The dev build's code is the same as production, line for
  line: each of the 97 files gets one `//# sourceMappingURL` line at the end and nothing else (`dev-vs-prod.txt`).
- `main/hang-watch-first.ts`: the maps are on only when the entry's own map is there, so only in a dev build. The
  comment «as in 1.1.1» is gone: 1.1.1 had no maps.
- `build/app-files.mts` copies no map. `build/smoke-install.cjs` checks that the installed `main.js.map` is absent.
- `release-win.yml` and `release-stable.yml` build main again with maps after the installer. They keep
  `dist/main/**/*.map` as the artifact `main-source-maps` for 90 days. The first runs on `main` after #88 are green,
  and the artifact is 575 KB.
- `test/unit/main-build.test.mts`: the build has no map beside any file, and a map counts as an extra file.
- `docs/main-design.md` §3.7 and §12 item 6, and the start diagram of `docs/architecture.md`.

In the production build, `process.sourceMapsEnabled` is false. After `build:dev` it is true, and `module.findSourceMap`
finds the map of `dist/main/paths.js` (`pr1-dev\`).

### What is still over 1.1.1, and why it is not fixed

About 47 ms of the warm connect, and 38 to 44 ms of the first window. Most of it is the Effect link: its bundle,
its first fiber run, and its four files. The rest is the split of main into more files.

These follow from decisions already taken:
- design §3.2 builds main file by file and does not bundle it;
- §3.4 bundles Effect into `dist/effect-main.cjs`;
- S7 put the link and the hang watch on `MainRuntime`.

Trimming them further would be tuning without one cause behind it, and answers §1 (4) rules that out. The «If more
margin is wanted» list above still holds. The V8 compile cache is one item of it, and it needs the owners' word.

### The numbers

The S10 method (`run-sitting.sh`, medians by `sum.cjs`):
- main at `88b89e6` is `origin/main` after #88, with #83, #84, #85, #86 and #87 too;
- v1.1.1 is a fresh build of the tag, built and staged the same day;
- three blocks of three rounds a side in each sitting;
- sitting 1 had v1.1.1 first in every pair, and sitting 2 had main first;
- pooled, n = 18 a side.

The stop rule was written before sitting 1 (`stop-rule.txt`): no third sitting, and no sitting dropped. A first sitting
1 on `37cc11c` was stopped after two minutes, because main moved to `88b89e6` during it. It is not used
(`sit-s1-aborted-37cc11c\`).

Other conditions:
- Node 24.23.0 and Electron 45.7.0, as before;
- the quiet flag `perf-quiet.flag` was held for each sitting, with three minutes of wait before it;
- available memory before the blocks (`AvailableMBytes` by CIM) was 12,275–13,331 MB, and the processor load 1–32 %;
- the owner's Kermach ran beside it with 10 processes and was never touched.

| Measure | v1.1.1 now | main now | main vs v1.1.1 | Within +10 %? |
|---|---|---|---|---|
| program start → first window ready, cold | 579 ms [560..1693] | 620 ms [604..686] | +7.1 % | yes (limit 637) |
| the same, warm | 547 ms [530..997] | 591 ms [584..1027] | +8.0 % | yes (limit 602) |
| the same, the project window with 3 tabs | 690 ms [640..1112] | 728.5 ms [689..1217] | +5.6 % | yes (limit 759) |
| program start → the third tab attached | 1167.5 ms [1047..1514] | 1162.5 ms [1104..1633] | −0.4 % | yes |
| memory 8 s after the first window, cold: working set / private | 531 / 377 MB | 548 / 387 MB | +3.2 % / +2.5 % | yes |
| the same, warm | 616 / 404 MB | 619 / 399 MB | +0.5 % / −1.3 % | yes |
| the same, tabs | 838 / 593 MB | 848 / 607 MB | +1.1 % / +2.4 % | yes |
| program start → first line of JavaScript | 57.5 ms [55..999] | 57 ms [55..70] | −0.9 % | yes |
| the daemon alone, warm start (control), sitting 1 / 2 | 176.3 / 175.6 ms | 176.6 / 178.7 ms | +0.2 % / +1.8 % | yes |
| program start → connected to the daemon, cold | 599.5 ms [578..1579] | 629.5 ms [617..689] | +5.0 % | — |
| the same, warm | 327.5 ms [317..348] | 374.5 ms [367..410] | +14.4 % | — |

The sittings one by one, main against v1.1.1:

| | sitting 1 (1.1.1 first) | sitting 2 (main first) |
|---|---|---|
| first window, cold | +6.7 % | +9.1 % |
| first window, warm | +8.3 % | +8.0 % |
| first window, 3 tabs | +3.4 % | +9.6 % |
| third tab attached | +2.0 % | −3.5 % |
| connected, cold | +3.3 % | +8.5 % |
| connected, warm | +14.0 % | +15.4 % |

- **The echo was not re-run.** `perf-hops.cjs` writes into `node_modules` through the junction. The S10 number
  (+4.1 %) is the last one.
- **A fresh v1.1.1 is within 10 % of the page** on every row this time, so §10 needs no repeated sitting.
- **The outliers are in the ranges, not in the medians.** Two cold starts of v1.1.1 took 1562 and 1693 ms, and one of
  them had its first line of JavaScript at 999 ms: the machine was busy before main ran.
- **The start after a reboot:** the two apps of `s10-proof\reboot\apps` are staged again, from these two builds
  (v1.1.1 and main at `88b89e6`). Each was started once with the line `perf-reboot.cjs` runs (`perf-baseline.cjs
  --first-only`, output outside `reboot\`): 661 and 691 ms, no errors (`reboot-check-*.jsonl`). The command is the same
  as above, and `reboot\` holds no sample.

## The final sitting before v1.2.0

Done 14.12.2026, 18:21–18:51 local time, for the tag v1.2.0. Evidence: `D:\AI-PROJECTS\Kermach\final-measure-proof\`. The older
numbers above stay as they were measured. The gate is the owners' (`docs/answers-04-s10.md` §1): start → first window not
worse than +10 % against a fresh v1.1.1.

**Result: the gate is not met. The project window with three tabs is +11.2 % pooled (limit +10 %).** Cold is +6.9 % and
warm is +9.2 %, both within. Nothing was tuned; these are the numbers as they came out.

**Status:** accepted by the owners on 14.12: the three-tab row at +11.2 % in the final sitting on a loaded machine, +5.6 % in #89
(`docs/answers-04-s11.md` §1). After that decision a quiet re-measure was run (#107, the section «The quiet re-measure
before v1.2.0» below): all three rows are within +10 % (cold +8.8 %, warm +9.8 %, three tabs +8.7 %).

The builds:
- **main**: `658d64f` (origin/main after #100; with paths.ts #96, the Electron adapters #93, the listener probe #95 and the
  issue-97 watcher #100). Worktree `final-measure`, `vp pack` (no source maps: `dist/main` has no `.map` file), then
  `node build/stage.mts --channel next --stage-only`.
- **v1.1.1**: the shared tree `v111-tree` (tag `1504980`), built and staged the same way. It stays for later PRs.
- Node 24.23.0, Electron 45.7.0 (one binary for both), as before. The method is that of S10 (`final-measure-proof\run-sitting.sh`
  is `perf2-proof\run-sitting.sh` with the paths changed, `sum.cjs` is unchanged): three blocks of three rounds a side in
  each sitting, A B A B A B; sitting 1 had v1.1.1 first in every pair, sitting 2 had main first; pooled n = 18 a side.
  The stop rule is the one of the second fix: no third sitting, no sitting dropped.

The machine (the quiet flag `perf-quiet.flag` held for each sitting, two minutes of wait, then the line; the flag removed
right after):

| | sitting 1 | sitting 2 |
|---|---|---|
| after the wait: available memory / processor | 11,060 MB / 6 % | **6,648 MB** / 45 % |
| available memory before the blocks | 9,641–11,093 MB | 6,679–11,158 MB |
| processor before the blocks | 21–51 % | 12–36 % |
| the owner's Kermach beside it | 10 processes | 10 processes |

In sitting 2 the first block (main) ran with 6.7 GB available (cause not known); it recovered to 8.9 GB for the next
block and to 11 GB after. Available memory also fell during sitting 1, to 9.3 GB at its end. Both are noted, not corrected.

| Measure | v1.1.1 now | main now | main vs v1.1.1 | Limit | Within +10 %? |
|---|---|---|---|---|---|
| first window, cold | 621.5 ms [588..662] | 664.5 ms [632..784] | **+6.9 %** | 683.7 | yes |
| first window, warm | 575 ms [556..683] | 628 ms [590..750] | **+9.2 %** | 632.5 | yes (by 4.5 ms) |
| first window, the project window with 3 tabs | 714 ms [681..843] | 794 ms [728..895] | **+11.2 %** | 785.4 | **no** (by 8.6 ms) |
| program start → the third tab attached | 1199 ms [1116..1418] | 1256.5 ms [1180..1411] | +4.8 % | 1319 | yes |
| program start → connected to the daemon, warm (not a budget row) | 347.5 ms [332..415] | 397.5 ms [375..431] | +14.4 % | — | — |
| memory 8 s after the first window, cold: working set / private | 531 / 376 MB | 548 / 386 MB | +3.2 % / +2.5 % | | yes |
| the same, warm | 619 / 400 MB | 616 / 401 MB | −0.4 % / +0.2 % | | yes |
| the same, tabs | 842 / 597 MB | 857 / 617 MB | +1.8 % / +3.3 % | | yes |
| program start → first line of JavaScript | 60 ms | 62.5 ms | +4.2 % | | yes |
| the daemon alone, warm start (control), sitting 1 / 2 | 183.7 / 177.4 ms | 182.9 / 178.8 ms | −0.4 % / +0.8 % | | yes |

The sittings one by one, main against v1.1.1:

| | sitting 1 (1.1.1 first) | sitting 2 (main first) | pooled |
|---|---|---|---|
| first window, cold | +6.5 % | +6.4 % | +6.9 % |
| first window, warm | +8.5 % | **+11.1 %** | +9.2 % |
| first window, 3 tabs | **+14.6 %** | +7.9 % | **+11.2 %** |
| third tab attached | +11.2 % | +1.3 % | +4.8 % |
| connected, warm | +14.7 % | +14.3 % | +14.4 % |

The medians of each side in the sittings: cold 613 / 653 ms and 625 / 665 ms; warm 566 / 614 and 579 / 643; three tabs 697 / 799
and 731 / 789 (v1.1.1 / main).

What the numbers say:
- **The three-tab window decides it, and it is the row that moves most between sittings** (+14.6 % and +7.9 %). In sitting 1
  main's median is 799 ms with a range of 728..895; in the earlier perf2 sitting the same row was 728.5 ms. The same row on
  v1.1.1 is 714 ms now, against 690 ms in perf2. Each sitting alone is over the limit on one row (warm in sitting 2, three tabs
  in sitting 1), so the verdict does not rest on one of them. The pooled medians of the first-window rows are 6–36 ms above
  perf2's for main (cold 664.5 against 620, warm 628 against 591, tabs 794 against 728.5) and 5–25 ms above for v1.1.1
  (621.5 against 579, 575 against 547, 714 against 690). The machine was busier than in perf2 (available memory down to
  6.6 GB at the start of sitting 2, against 12.3–13.3 GB then), and main moved more than v1.1.1 did.
- **The warm connect is +14.4 %,** as in perf2 (+14.4 %) and in the fix (+14.8 %). It did not change; the first-window gap
  that is new is on the rows with more work in them (warm +9.2 %, three tabs +11.2 %).
- Memory, the first line of JavaScript and the daemon control are within the limit as before.
- **Not re-run:** the echo (`perf-hops.cjs` writes into `node_modules` through the junction). The S10 number (+4.1 %) is the last.
- No row had an error; every tab row had three tabs attached. The outliers are in the ranges, not in the medians.
- **A fresh v1.1.1 against the page of 12.12:** cold +5.3 %, warm +2.1 %, three tabs +5.8 %, third tab +7.9 %; none is over 10 %, so
  §10 needs no repeated sitting.

No tuning was done and no third sitting was run, by the stop rule (`docs/answers-04-s10.md` §1 (4)): the numbers go to the owners.

## The quiet re-measure before v1.2.0

Done 14.12.2026, 20:17–21:02 local time. Evidence: `D:\AI-PROJECTS\Kermach\quiet-measure-proof\`. This is an additional measure
after the owners' decision on speed for 1.2.0 (`docs/answers-04-s11.md` §1); it changes no earlier number and no decision.

**Why.** The sitting above ran on a loaded machine (sitting 2 began at 45 % processor and 6.6 GB available) and its
three-tab row jumped between sittings (+14.6 % / +7.9 %). The owner asked to measure again in quiet. If the three-tab row
were over +10 % again, the cause would be looked for later; this was not part of the task.

**Method.** The same as the sitting above: main `658d64f` code (the tree is origin/main with docs only after it; worktree
`quiet-measure`, `vp pack` without `.map`, `node build/stage.mts --channel next --stage-only`) against the same v1.1.1 tree
`v111-tree` (not rebuilt), Node 24.23.0, Electron 45.7.0, `scripts/perf-baseline.cjs`, three blocks of three rounds a side per
sitting, A B A B A B; sitting 1 had v1.1.1 first in every pair, sitting 2 had main first; n = 18 a side, nothing tuned, no
third sitting. `sum.cjs` is the same file. The difference is the quiet rule: before **each** block of nine runs
`wait-quiet.ps1` waited until the mean processor load over 60 s (a sample every 5 s) was under 15 % and the available memory
(`Win32_PerfFormattedData_PerfOS_Memory`) over 9000 MB; the flag `perf-quiet.flag` was held for the whole run. The owner's
Kermach and sessions stayed running beside it, as a background.

**The machine.**

| Block | wait for quiet | available memory / processor at the first start (one sample) |
|---|---|---|
| sitting 1, block 1 / 2 / 3 | 72 / 73 / 72 s | 11,539 / 11,715 / 11,549 MB; 10 / 12 / 4 % |
| sitting 2, block 1 / 2 / 3 | **709** / 199 / 110 s | 11,550 / 11,142 / 11,171 MB; 7 / 11 / **58** % |

The waits sum to 1,235 s (20.6 min); the longest was the first block of sitting 2 (processor load of other programs, up to
46 % in single samples, until the 60 s mean fell). Available memory was 9.97–11.7 GB in every reading (the lowest at the end of sitting 1). The one-sample
processor reading was above the rule's 15 % in some pairs after the wait (23 % before start-new-3 of sitting 1, 32 % before
start-v111-2 and 58 % before start-new-3 of sitting 2): the rule is checked before a block, not between its runs, and the
runs themselves load the machine. The owner's Kermach had 10 processes in sitting 1 and 11 in sitting 2 (one more from
the second pair of block 1 on). Noted, not corrected.

**Result: the gate rows are within +10 % on the pooled medians of the two quiet sittings.**

| Measure | v1.1.1 now | main now | main vs v1.1.1 | Limit | Within +10 %? |
|---|---|---|---|---|---|
| first window, cold | 586.5 ms [564..705] | 638 ms [618..828] | **+8.8 %** | 645.2 | yes |
| first window, warm | 555.5 ms [534..645] | 610 ms [581..2310] | **+9.8 %** | 611.1 | yes (by 1 ms) |
| first window, the project window with 3 tabs | 685.5 ms [656..815] | 745 ms [688..849] | **+8.7 %** | 754.1 | yes (by 9 ms) |
| program start → the third tab attached | 1154 ms [1075..1411] | 1196 ms [1107..1316] | +3.6 % | 1269 | yes |
| program start → connected to the daemon, warm (not a budget row) | 333 ms [314..381] | 386 ms [370..482] | +15.9 % | — | — |
| memory 8 s after the first window, cold: working set / private | 533 / 378 MB | 554 / 392 MB | +3.9 % / +3.5 % | | yes |
| the same, warm | 602 / 387 MB | 609 / 397 MB | +1.2 % / +2.5 % | | yes |
| the same, tabs | 846 / 604 MB | 868 / 624 MB | +2.6 % / +3.4 % | | yes |
| program start → first line of JavaScript | 61 ms | 62.5 ms | +2.5 % | | yes |

The sittings one by one, main against v1.1.1:

| | sitting 1 (1.1.1 first) | sitting 2 (main first) | pooled |
|---|---|---|---|
| first window, cold | +8.2 % | +9.4 % | +8.8 % |
| first window, warm | +8.0 % | **+10.6 %** | +9.8 % |
| first window, 3 tabs | +4.9 % | +10.0 % | +8.7 % |
| third tab attached | +2.3 % | +5.3 % | +3.6 % |
| connected, warm | +13.1 % | +17.5 % | +15.9 % |

The medians of each side in the sittings: cold 586 / 634 ms and 596 / 652; warm 553 / 597 and 556 / 615; three tabs 710 / 745 and
677 / 745 (v1.1.1 / main).

What the numbers say:
- **The three-tab row is back within the limit (+8.7 % against +11.2 %), and it moved less between sittings** (+4.9 % and
  +10.0 %, against +14.6 % and +7.9 %). The v1.1.1 medians are lower than in the loaded sitting on all three window rows
  (586.5 / 555.5 / 685.5 ms against 621.5 / 575 / 714), and so are main's (638 / 610 / 745 against 664.5 / 628 / 794): the
  load explained part of the earlier gap, not all of it.
- **The warm row is within the limit by 1 ms** (610 against 611.1), and sitting 2 alone is over it (+10.6 %). One warm main
  run of sitting 2 took 2310 ms; it is in the range, not in the median. The cold row (+8.8 %) is within with 7 ms to spare.
- **The warm connect is +15.9 %,** as before (+14.4 % in the loaded sitting, +14.4 % in perf2, +14.8 % in the fix). It is not a
  budget row and did not change.
- Memory and the first line of JavaScript are within the limit. No row had an error; every tab row had three tabs attached.
  The echo and the daemon control were not re-run (as in the sitting above; the daemon control was not part of this task).
- **All four sittings pooled** (this run's two and the two of the loaded sitting, via `sum.cjs` without any change, n = 36 a
  side; `sum-all4.txt`): cold +8.6 %, warm +9.9 %, three tabs **+10.3 %** (769 against 697 ms, limit 766.7), third tab +6.0 %. The
  pooled number mixes the loaded and the quiet sittings and is not the gate's measure; it is given for completeness. The
  quiet pair alone is the answer to the owner's question.

No tuning was done and no third sitting was run.

## The measure of items 21 and 22 (D-031)

Done 15.12.2026, 12:38–13:23 local time. Evidence: `D:\AI-PROJECTS\Kermach\items-21-22-proof\` (`run-all.sh`, `run-block.sh`,
`wait-quiet.ps1`, the two sittings `sit-s1`, `sit-s2`, `sum-all.txt`).

**Why it was measured.** `main/notify.ts` `whoOwns` runs once at the start of a built program (`register`), and it now loads
two small modules at that call (`adapters/node/files.ts`, `processes.ts`, the latter already loaded by the runtime) and reads
the registry through `Processes.execFile` with the System32 path of PowerShell; `update.installLocations` takes the same path.
Nothing is added at the load of `notify.ts`, `api-key.ts` or `update.ts` (every new `require` is inside a function). The code
changes nothing that should be visible; the measure is there because the path is on the start.

**Method.** That of «The quiet re-measure before v1.2.0»: this PR's commit `1e9959b` (`vp pack` without `.map`,
`node build/stage.mts --channel next --stage-only`) against the same `v111-tree`, Node 24.23.0, Electron 45.7.0,
`scripts/perf-baseline.cjs`, three blocks of three rounds a side per sitting, A B A B A B (sitting 1: v1.1.1 first; sitting 2:
this build first), n = 18 a side, a quiet wait before each block (60 s mean processor load under 15 %, over 9000 MB available;
the waits were 218, 73, 459, 116, 78 and 289 s), the flag `perf-quiet.flag` held for the run and removed after it. Available
memory was 9.0–10.6 GB at the starts; the owner's Kermach had 8 processes. No tuning, no third sitting.

| Measure | v1.1.1 now | this PR now | vs v1.1.1 | Within +10 %? |
|---|---|---|---|---|
| first window, cold | 590.5 ms [570..683] | 639.5 ms [616..868] | **+8.3 %** | yes |
| first window, warm | 574.5 ms [546..643] | 608 ms [583..706] | **+5.8 %** | yes |
| first window, the project window with 3 tabs | 712 ms [655..861] | 776 ms [716..901] | **+9.0 %** | yes |
| program start → the third tab attached | 1155 ms [1066..1379] | 1225.5 ms [1142..1366] | +6.1 % | yes |
| program start → connected to the daemon, warm (not a budget row) | 341 ms [328..408] | 389.5 ms [370..434] | +14.2 % | — |
| memory, cold / warm / tabs: working set | 531 / 615 / 842 MB | 551 / 624 / 857 MB | +3.7 / +1.3 / +1.8 % | yes |
| program start → first line of JavaScript | 64 ms | 63.5 ms | −0.8 % | yes |

Sitting by sitting (this PR against v1.1.1): cold +12.9 % / +7.6 %, warm +7.1 % / +8.8 %, three tabs +11.4 % / +7.0 %, warm
connect +16.1 % / +13.5 %. The cold and three-tab rows of sitting 1 are over +10 % alone, as in the earlier sittings, where one
sitting alone was over on one row; the gate's number is the pooled one, and it is inside the limit on every row.

**Against the quiet re-measure before v1.2.0** (cold +8.8 %, warm +9.8 %, three tabs +8.7 %, warm connect +15.9 %): the rows
are the same within the spread between sittings (+8.3 / +5.8 / +9.0 and +14.2 %). The start is not slower because of items 21
and 22; the warm connect gap is the known one and does not come from this PR (the code of the daemon connect is untouched).
