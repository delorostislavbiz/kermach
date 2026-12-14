# The measure of Migration 04 (S10) — main against the baseline

Measured 14.12.2026, 07:12–07:51, for plan 04 S10 and `docs/main-design.md` §10: main at `2068d6f` (all of S3–S9 merged)
against a fresh build of `v1.1.1` in the same sitting, and against `docs/migration-04-baseline.md`. Medians; `n` is the
number of samples. No product code was changed for it.

**Result: the perf gate is not met.** Three of the four start rows are over the limit of +10 % against a fresh 1.1.1:
the first window is 13–15 % later, cold, warm and with three tabs. The echo, the memory, the first line of JavaScript and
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
