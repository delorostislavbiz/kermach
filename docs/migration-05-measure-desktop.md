# Migration 05: the main-start gate on the owners' desktop

**Since S10 a build has one page a window,** so the comparison of the legacy page with the new one (`--ab pages`, `--ui`,
`--next-pages`) is no longer in the scripts. The commands of §8 and §10 and those of the later sections that use it run from a
commit before S10. The gate of three builds (`--v111 --v120 --main`) stays. Since `docs/answers-05-s10.md` §3.2 every build shows its
windows there, each on its own pages, and a median of `fp_ms − window_ms` over 100 ms on main stops the release.

Measured 16.12.2026 for main after #151. A measurement: no product code was changed.

**Result: by the rule fixed before sitting 1, the gate does not pass. Main's warm first window is +13.1 % against 1.1.1 (limit
+10 %).** But 1.2.0 itself is over the limit on the same row (+12.9 %), so the comparison to read first is main against 1.2.0:
**on every gate row main is within ±0.6 % of 1.2.0.** On this machine, main after #151 starts as fast as the released 1.2.0.

The desktop counts: it is not more lenient than the laptop by more than the 3 points allowed (§6).

## 1. The machine

| | |
|---|---|
| **Processor** | AMD Ryzen 5 5600GT, 6 cores, 12 threads |
| **Memory** | 64 GB (2 × 32 GB Kingston KF3200C16D4/32GX, running at 2400 MT/s) |
| **Disk** | drive C: is a Samsung SSD 870 QVO 2 TB (SATA). The builds, the runs' data folders and TEMP are all on it |
| **Board** | Gigabyte B550 AORUS ELITE V2 |
| **Windows** | Windows 10 Pro N, build 19045.7846 |
| **Power** | a desktop on AC, no battery; the plan was already «High performance», and it was not changed |
| **Defender** | `Get-MpComputerStatus` reports real-time protection off |

## 2. The three sides

| Side | Commit | Staged version | Entry |
|---|---|---|---|
| **1.1.1** | `1504980` (tag `v1.1.1`) | 1.1.1 | `main/main.js` |
| **1.2.0** | `46f748a` (tag `v1.2.0`) | 1.2.0 | `dist/main/main.js` |
| **main** | `95cecaa` (the merge of #151) | 1.3.0 | `dist/main/main.js` |

Each side has its own detached worktree and its own `node_modules`. Each was built under Node 24.22.1 with pnpm 12.29.0:

1. `pnpm install --frozen-lockfile`
2. `vp pack`
3. `node -e "require('electron')"`, which downloads the Electron binary (§7)
4. `node build/stage.mts --channel next --stage-only`, which gives `out/stage/app`

Each staged `package.json` has `"channel": "next"`. All three sides ran on one binary, the Electron 45.7.0 of the `95cecaa`
worktree. Main ran with its default pages, which at this commit are still the legacy ones (`main/pages.ts`), so the new pages
are not measured here.

## 3. The method and the driver

The driver is `scripts/perf-gate.cjs`. It was committed before the throwaway blocks, with the verdict rule in it.

- **A block** is `perf-baseline.cjs --app <side> --rounds 3 --out <file>`: one warm-up start that is not counted, then cold,
  warm and tabs, three times. The script is the one of `95cecaa`, for every side, under Node 24.22.1.
- **A sitting** is three blocks a side. Sitting 1 ran 1.1.1 → 1.2.0 → main, three times; sitting 2 ran main → 1.2.0 → 1.1.1,
  three times. That is 9 values a side a sitting and 18 pooled.
- **The quiet rule**, before every block: the processor is sampled every 5 s, and the block starts when the mean of the last 12
  samples is under 15 % and more than 9000 MB is available. A wait of 15 minutes would have stopped the run.
- **Before sitting 1**, one throwaway block a side was run. It is not counted.
- **Isolation**: each start had its own data folder, pipe and `APPDATA` in TEMP, with its windows hidden. No installed Kermach
  was touched. No process and no TEMP folder of the runs was left.

Percentages are computed from the medians before rounding.

The raw rows, the output of each block, every quiet sample and the summary are on the desktop, in
`C:\tmp\.test\kermach-measure\raw\` (`s0` is the throwaway, `s1` and `s2` are the sittings). `node scripts/perf-gate.cjs sum
--dir <that folder>` prints the tables again. The verdict it prints now is the one of §9, not the one of §6.

## 4. The quiet log

The owner closed their apps and left the machine alone. The shortest possible wait is about 71 s (§7), and no block waited longer.

**Sitting 1**

| Block | Side | First start (UTC) | Wait | Mean load in the wait | Processor at the first start | Available memory | Kermach processes |
|---|---|---|---|---|---|---|---|
| 01 | 1.1.1 | 12:16:22 | 71 s | 2.2 % | 4 % | 56,539 MB | 0 |
| 02 | 1.2.0 | 12:19:28 | 71 s | 2.6 % | 1 % | 56,533 MB | 0 |
| 03 | main | 12:22:34 | 71 s | 1.6 % | 1 % | 56,562 MB | 0 |
| 04 | 1.1.1 | 12:25:41 | 71 s | 1.4 % | 1 % | 56,599 MB | 0 |
| 05 | 1.2.0 | 12:28:47 | 71 s | 1.9 % | 2 % | 56,603 MB | 0 |
| 06 | main | 12:31:53 | 71 s | 1.9 % | 1 % | 56,589 MB | 0 |
| 07 | 1.1.1 | 12:34:59 | 71 s | 2.5 % | 0 % | 56,537 MB | 0 |
| 08 | 1.2.0 | 12:38:05 | 71 s | 2.1 % | 2 % | 56,554 MB | 0 |
| 09 | main | 12:41:11 | 71 s | 2.2 % | 1 % | 56,501 MB | 0 |

**Sitting 2**

| Block | Side | First start (UTC) | Wait | Mean load in the wait | Processor at the first start | Available memory | Kermach processes |
|---|---|---|---|---|---|---|---|
| 01 | main | 12:44:18 | 71 s | 1.9 % | 0 % | 56,510 MB | 0 |
| 02 | 1.2.0 | 12:47:24 | 71 s | 1.2 % | 1 % | 56,551 MB | 0 |
| 03 | 1.1.1 | 12:50:30 | 71 s | 1.5 % | 1 % | 56,560 MB | 0 |
| 04 | main | 12:53:36 | 71 s | 1.2 % | 1 % | 56,556 MB | 0 |
| 05 | 1.2.0 | 12:56:42 | 71 s | 1.2 % | 1 % | 56,542 MB | 0 |
| 06 | 1.1.1 | 12:59:48 | 71 s | 1.8 % | 2 % | 56,556 MB | 0 |
| 07 | main | 13:02:54 | 71 s | 1.8 % | 2 % | 56,571 MB | 0 |
| 08 | 1.2.0 | 13:06:00 | 71 s | 1.4 % | 1 % | 56,526 MB | 0 |
| 09 | 1.1.1 | 13:09:06 | 71 s | 1.6 % | 2 % | 56,553 MB | 0 |

## 5. The numbers

Each cell is the median and the range. All 162 counted starts gave a full row: no errors, and three tabs attached in every tabs
start. "Gates" marks the rows the verdict uses; memory is the app's processes, 8 s after the first window is ready.

### 5.1 Pooled, n = 18 a side

| Row | Gates | 1.1.1 | 1.2.0 | main | main vs 1.1.1 | 1.2.0 vs 1.1.1 | main vs 1.2.0 |
|---|---|---|---|---|---|---|---|
| first window ready, cold, ms | yes | 284 [280..290] | 309.5 [304..317] | 309.5 [303..315] | +9.0 % | +9.0 % | +0.0 % |
| first window ready, warm, ms | yes | 272 [268..282] | 307 [291..311] | 307.5 [289..313] | +13.1 % | +12.9 % | +0.2 % |
| first window ready, three tabs, ms | yes | 336 [328..387] | 364 [355..417] | 362 [347..409] | +7.7 % | +8.3 % | −0.5 % |
| third tab attached, ms | yes | 553.5 [543..625] | 585 [575..655] | 585.5 [574..650] | +5.8 % | +5.7 % | +0.1 % |
| app memory, cold, working set, MB | yes | 361.7 [357.4..367.5] | 376.8 [373.7..380.9] | 376.9 [373..385] | +4.2 % | +4.2 % | +0.0 % |
| app memory, cold, private, MB | yes | 271.5 [263.2..278.3] | 276.5 [270.5..283.7] | 276.7 [270.5..284.3] | +1.9 % | +1.8 % | +0.1 % |
| app memory, warm, working set, MB | yes | 410.4 [395.7..465.7] | 414.1 [400..425.2] | 414.2 [403..423.9] | +0.9 % | +0.9 % | +0.0 % |
| app memory, warm, private, MB | yes | 265.6 [259.3..341.4] | 273.2 [264..279.1] | 272.8 [264.9..282.7] | +2.7 % | +2.8 % | −0.1 % |
| app memory, three tabs, working set, MB | yes | 578.1 [559.8..634.4] | 581.3 [571.5..591.7] | 582.6 [566.3..594.1] | +0.8 % | +0.6 % | +0.2 % |
| app memory, three tabs, private, MB | yes | 468.5 [459.7..545.4] | 474.8 [465.9..480] | 475.2 [465.3..480.1] | +1.4 % | +1.3 % | +0.1 % |
| connected to the daemon, cold, ms | no | 322 [320..325] | 349 [346..353] | 349 [346..353] | +8.4 % | +8.4 % | +0.0 % |
| connected to the daemon, warm, ms | no | 162 [159..169] | 190 [187..192] | 190 [187..193] | +17.3 % | +17.3 % | +0.0 % |
| connected to the daemon, three tabs, ms | no | 156.5 [152..167] | 183 [181..186] | 183 [180..188] | +16.9 % | +16.9 % | +0.0 % |
| first line of JavaScript, cold, ms | no | 23 [22..25] | 23 [22..24] | 23 [21..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, warm, ms | no | 23 [22..25] | 23 [23..25] | 23 [22..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, three tabs, ms | no | 23 [22..25] | 23 [22..25] | 23 [22..25] | +0.0 % | +0.0 % | +0.0 % |

### 5.2 Sitting 1 (1.1.1 first), n = 9 a side

| Row | Gates | 1.1.1 | 1.2.0 | main | main vs 1.1.1 | 1.2.0 vs 1.1.1 | main vs 1.2.0 |
|---|---|---|---|---|---|---|---|
| first window ready, cold, ms | yes | 286 [280..289] | 309 [304..312] | 312 [304..315] | +9.1 % | +8.0 % | +1.0 % |
| first window ready, warm, ms | yes | 271 [268..279] | 306 [291..310] | 308 [289..313] | +13.7 % | +12.9 % | +0.7 % |
| first window ready, three tabs, ms | yes | 336 [329..380] | 365 [359..417] | 364 [347..409] | +8.3 % | +8.6 % | −0.3 % |
| third tab attached, ms | yes | 553 [547..619] | 585 [575..655] | 586 [579..647] | +6.0 % | +5.8 % | +0.2 % |
| app memory, cold, working set, MB | yes | 361.6 [357.4..364.7] | 376.9 [374..380.9] | 377.1 [373..380.9] | +4.3 % | +4.2 % | +0.1 % |
| app memory, cold, private, MB | yes | 270.8 [263.5..276.6] | 276.5 [270.7..280.8] | 274.2 [270.5..283] | +1.3 % | +2.1 % | −0.8 % |
| app memory, warm, working set, MB | yes | 409.1 [403.1..465.7] | 415.1 [404.8..420.6] | 414 [403.9..421.3] | +1.2 % | +1.5 % | −0.3 % |
| app memory, warm, private, MB | yes | 263.9 [259.3..341.4] | 272.5 [264..278.8] | 272.3 [264.9..277.8] | +3.2 % | +3.3 % | −0.1 % |
| app memory, three tabs, working set, MB | yes | 576.9 [565.6..589.1] | 582.4 [574.3..591.7] | 582.6 [571.5..593.8] | +1.0 % | +1.0 % | +0.0 % |
| app memory, three tabs, private, MB | yes | 467.9 [463.4..470.9] | 474.7 [469.6..479.7] | 475.2 [470.9..479.9] | +1.6 % | +1.5 % | +0.1 % |
| connected to the daemon, cold, ms | no | 322 [320..325] | 349 [346..350] | 350 [347..352] | +8.7 % | +8.4 % | +0.3 % |
| connected to the daemon, warm, ms | no | 162 [160..165] | 190 [187..192] | 190 [187..193] | +17.3 % | +17.3 % | +0.0 % |
| connected to the daemon, three tabs, ms | no | 157 [153..158] | 183 [181..186] | 184 [180..188] | +17.2 % | +16.6 % | +0.5 % |
| first line of JavaScript, cold, ms | no | 23 [22..25] | 23 [22..24] | 23 [21..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, warm, ms | no | 23 [22..24] | 23 [23..24] | 23 [22..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, three tabs, ms | no | 23 [22..24] | 23 [22..25] | 24 [22..25] | +4.3 % | +0.0 % | +4.3 % |

### 5.3 Sitting 2 (main first), n = 9 a side

| Row | Gates | 1.1.1 | 1.2.0 | main | main vs 1.1.1 | 1.2.0 vs 1.1.1 | main vs 1.2.0 |
|---|---|---|---|---|---|---|---|
| first window ready, cold, ms | yes | 283 [281..290] | 311 [306..317] | 308 [303..314] | +8.8 % | +9.9 % | −1.0 % |
| first window ready, warm, ms | yes | 277 [268..282] | 308 [291..311] | 307 [292..311] | +10.8 % | +11.2 % | −0.3 % |
| first window ready, three tabs, ms | yes | 336 [328..387] | 363 [355..411] | 361 [355..409] | +7.4 % | +8.0 % | −0.6 % |
| third tab attached, ms | yes | 555 [543..625] | 597 [581..655] | 582 [574..650] | +4.9 % | +7.6 % | −2.5 % |
| app memory, cold, working set, MB | yes | 361.7 [357.4..367.5] | 376.3 [373.7..379.3] | 376.7 [375..385] | +4.1 % | +4.0 % | +0.1 % |
| app memory, cold, private, MB | yes | 273.2 [263.2..278.3] | 276.4 [270.5..283.7] | 279 [271.9..284.3] | +2.1 % | +1.2 % | +0.9 % |
| app memory, warm, working set, MB | yes | 411.6 [395.7..414.1] | 412 [400..425.2] | 414.3 [403..423.9] | +0.7 % | +0.1 % | +0.6 % |
| app memory, warm, private, MB | yes | 265.7 [262.5..269.9] | 273.8 [265.6..279.1] | 272.9 [267.1..282.7] | +2.7 % | +3.0 % | −0.3 % |
| app memory, three tabs, working set, MB | yes | 578.2 [559.8..634.4] | 580.1 [571.5..588.7] | 582.2 [566.3..594.1] | +0.7 % | +0.3 % | +0.4 % |
| app memory, three tabs, private, MB | yes | 468.6 [459.7..545.4] | 475.2 [465.9..480] | 474.1 [465.3..480.1] | +1.2 % | +1.4 % | −0.2 % |
| connected to the daemon, cold, ms | no | 323 [321..325] | 350 [348..353] | 348 [346..353] | +7.7 % | +8.4 % | −0.6 % |
| connected to the daemon, warm, ms | no | 164 [159..169] | 190 [188..192] | 190 [187..193] | +15.9 % | +15.9 % | +0.0 % |
| connected to the daemon, three tabs, ms | no | 156 [152..167] | 183 [181..186] | 182 [181..184] | +16.7 % | +17.3 % | −0.5 % |
| first line of JavaScript, cold, ms | no | 23 [22..25] | 23 [23..24] | 23 [22..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, warm, ms | no | 23 [22..25] | 23 [23..25] | 23 [22..24] | +0.0 % | +0.0 % | +0.0 % |
| first line of JavaScript, three tabs, ms | no | 23 [22..25] | 23 [22..25] | 23 [22..24] | +0.0 % | +0.0 % | +0.0 % |

## 6. The verdict

**Does the desktop count?** Yes. The rule: 1.2.0 against 1.1.1 is no more than 3 points below the laptop's quiet re-measure
(`docs/migration-04-measure.md`).

| First window, 1.2.0 vs 1.1.1 | Laptop | Lowest allowed | Desktop | Counts |
|---|---|---|---|---|
| cold | +8.8 % | +5.8 % | +9.0 % | yes |
| warm | +9.8 % | +6.8 % | +12.9 % | yes |
| three tabs | +8.7 % | +5.7 % | +8.3 % | yes |

**Main against 1.2.0.** This comes first because 1.2.0 itself is over +10 % here, on the warm first window (+12.9 %). Pooled,
no gate row of main differs from 1.2.0 by more than 0.6 %: cold +0.0 %, warm +0.2 %, three tabs −0.5 %, third tab +0.1 %, memory
−0.1 % to +0.2 %. The work between 1.2.0 and #151 shows no cost to the start on this machine.

**Main against 1.1.1, the gate.** It **does not pass**: one of the ten gate rows is over +10 %.

| Gate row | Main vs 1.1.1 | Within +10 %? |
|---|---|---|
| first window, cold | +9.0 % | yes |
| first window, warm | **+13.1 %** | **no** |
| first window, three tabs | +7.7 % | yes |
| third tab attached | +5.8 % | yes |
| memory, all six rows | +0.8 % to +4.2 % | yes |

- **The warm row is over in both sittings**: +13.7 % and +10.8 %. For 1.2.0 it is +12.9 % and +11.2 %.
- **In milliseconds** the warm gap is 35.5 ms (272 → 307.5). On the laptop, 1.2.0's gap was 54.5 ms (555.5 → 610), which is a
  smaller percentage because the laptop starts more slowly.
- **The daemon connection**, which does not gate, is +17.3 % on the warm start for both main and 1.2.0 (162 → 190 ms). The laptop
  had +15.9 % for 1.2.0.

No cause was looked for, nothing was tuned and no third sitting was run. What to do about the warm row is for the owners to decide.

## 7. What went differently from the plan

1. **Electron had to be fetched by hand.** `pnpm install` of these versions does not download the Electron binary, so the first
   staging of each side stopped with «no Electron binary». `node -e "require('electron')"`, the command that message gives, was
   run in each worktree, and the staging was run again. `vp pack` was not repeated. `electron.exe` has the same SHA-256 in all
   three worktrees.
2. **The 60 s window is about 71 s long.** It is 12 samples with a 5 s pause between them, and taking each sample adds time.
   The rule is therefore slightly stricter than planned.
3. **The measure folder already existed**, with only a note of the owner's in it. The note was left as it was.
4. **`origin/main` moved during the work**, to `80c7abd` (#152). "Main" in this document is `95cecaa`, as planned; #152 is not
   measured.
5. **The "first line of JavaScript" rows were added** to the tables, because the script records them anyway. They do not gate.

## 8. The A/B of the new pages (S5, one build)

Added in Migration 05 S5 (PR 15, #165) and changed by the owners' decision of 16.12.2026 (below). It was first run on 17–18.12.2026,
at `e21189c`, on this desktop, with the quiet rule of §3; the result is §8.1.

**The decision of the owners, 16.12.2026:** measure what S5 ships, not all-next. The S5 sides are `--pages legacy` against
`--pages projects:next,project:legacy`. The pages of the next side are a parameter, default `projects:next,project:legacy`
(S7 did not change it); `next` (both windows new) is the measure of the stable flip build, §11. Each first-window row takes its key from the page that
window actually loads on that side.

The two sides are one staged build. A block is the same `perf-baseline.cjs --rounds 3`. Sitting 1 is legacy, next, three times
(A B A B A B); sitting 2 is the reverse; 18 values a side pooled. Sitting 0 is one throwaway block a side. The driver passes `--pages`
itself, and `--show` on both sides (`docs/answers-05-fcp.md` §2):

- **The windows are shown.** A window that is never shown has no paint entries (answers-05-fcp §1), so `perf-baseline.cjs --show`
  sets `PB_SHOW=1` and `perf-baseline-main.cjs` leaves `show`, `showInactive`, `focus`, `restore`, `maximize`, `moveTop` and
  `flashFrame` alone: main shows each window at its own `ready-to-show`, as the app does. The tray and the dialogs stay stubs.
- **The screen during the A/B** stays on and unlocked, with no screen saver, display sleep off, and nothing opened on top: Windows
  can report a covered or locked window to Chromium as hidden, and a hidden window has no paint entry (answers-05-fcp §2.6).
- **Sitting 0 first:** every start on both sides must have `fcp_ms`. If one has none, the owners stop (answers-05-fcp §2.5).
- The new A/B cannot be compared with `e21189c`, whose windows were hidden (answers-05-fcp §2.7).

The build is that of §2 with one change: step 2 is `pnpm run build`, which is `vp pack` and then the new pages (`renderer/dist/`).

```
node scripts/perf-gate.cjs run --ab pages --dir <folder> --sitting 0 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --dir <folder> --sitting 1 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --dir <folder> --sitting 2 --app <out/stage/app>
node scripts/perf-gate.cjs sum --ab pages --dir <folder>
```

`--next-pages <v>` is the same on `run` and `sum`; without it, `projects:next,project:legacy`. Valid: `next`, or both windows named,
`projects:K,project:K`, K being `legacy` or `next`, not both legacy. Any other value is refused. `run` writes the value to
`<folder>/s<sitting>/pages.json`; `sum` refuses a run whose record is missing or differs from the value it is given, so a run is never
counted by the rules of another.

- **The key of a first-window row, from the next sitting on** (`docs/answers-05-s7.md` §5): on both sides and for every page, legacy
  too, the value of each start is the later of `window_ms` and `fcp_ms`, and the median is taken of those values. `fcp_ms` is program
  start → the first window's page made its first contentful paint. Main shows the window at `ready-to-show`, and the person sees its
  content at that paint; a body with `visibility: hidden` paints no content, so on a new page it is the first frame with content,
  which can come a frame after `data-ready` (#251). `perf-baseline-main.cjs` reads the paint and the mark `data-ready` that
  `mount.ts` makes from the page's performance buffer (`buffered: true`), so the time of the injection does not matter. The table
  prints `window_ms`, `data_ms` and `fcp_ms` of each side beside the key (a legacy page has no `data_ms`). This holds in S7, S8 and S9.

  | Row | legacy side | next side |
  |---|---|---|
  | first window, cold | the later of `window_ms` and `fcp_ms` | the later of `window_ms` and `fcp_ms` |
  | first window, warm | the later of `window_ms` and `fcp_ms` | the later of `window_ms` and `fcp_ms` |
  | first window, three tabs | the later of `window_ms` and `fcp_ms` | the later of `window_ms` and `fcp_ms` |

  Before (`docs/answers-05-pages-ab.md` §2 and §4, 18.12.2026): a legacy page was `window_ms`, a new page the later of `window_ms` and
  `data_ms`, and a first window on a legacy page `window_ms` on both sides; until then the key of a new page was `data_ms` alone.
  §8.1 holds for `e21189c` by that key. `e21189c` has no `fcp_ms`, so it is not summed again by the new key: a run without `fcp_ms`
  prints `NO fcp_ms` with each start, and it is not a pass.

  The third tab (`three_tabs_ms`) and the six memory rows are the same key on both sides. Every row is in the verdict. A row stops only
  when the pooled median of the next side is more than 50 % over the legacy one (exactly +50 % passes); a row from over +10 % to +50 %
  is named with both numbers and stops nothing (`docs/answers-05-s9.md` §3; until 23.12.2026 the limit was +10 %).
- **The gap** is `fp_ms − window_ms` of each start: the time the window stands empty, from `ready-to-show` to the page's first
  paint (the owners, 24.12.2026). It is for the kinds whose first window is a new page, so in S5 its table has cold and warm; the
  three-tab line says «not applicable». A median over 100 ms stops the stable flip (in place of `docs/answers-05-s9.md` §3.4).
  - The frame makes the first paint, on the project page since D-065 and on the projects page since D-068. Before it, the first
    paint came together with the texts, so the old fault stops the gate.
  - The time to the texts, `fcp_ms − window_ms`, stands beside it in the table and stops nothing.
  - Rows taken before 24.12.2026 have no `fp_ms`: `sum` says `NOT ENOUGH gaps`, and it is not a pass.
  - Before: `gap_ms`, ready-to-show to data-ready (Q4 of answers-05-s2); then `fcp_ms − window_ms` (`docs/answers-05-s7.md` §5).
- **A start without `fcp_ms`** is an error of the run, not a missing value (answers-05-fcp §2.3): `NO fcp_ms` names each such start
  (sitting, block, round, kind), a start of a left-out row too, and the A/B does not pass (exit 1).
- **Fewer than 18 values** of a row on a side prints `NOT ENOUGH values` and is not a pass.
- **The exit code** is 0 when the last line is `the A/B PASSES` and 1 when it is `the A/B does NOT pass`; 2 is a refusal, with no
  verdict. Until 17.12.2026 `sum --ab pages` ended with 0 whatever the verdict was, and a wide gap or a missing gap still passed.
- **`--leave-out`** (`three-tabs`, or rows one by one: `first-tabs,third-tab`) is still in the script. It is not used for S5: every row
  counts.
- `sum` without `--ab pages` is the summary of three builds (§9).

### 8.1 Measured 17–18.12.2026, at `e21189c`: the A/B passes

**Every row of the next side is within +10 % of the legacy side (−0.9 % to +5.8 %), and the gap is negative on both kinds.**
`sum --ab pages` ends with `the A/B PASSES`, exit 0.

By the moment the window can be seen, cold and warm are over +10 %; see docs/answers-05-pages-ab.md.

**The run.**

- **The build** is a clean clone at `e21189c` (the merge of #232), built as in §2 with `pnpm run build`. It ran under Node 24.22.1 and
  pnpm 12.29.0, on Electron 45.7.0.
- **The pages:** the next side is `projects:next,project:legacy`, the default, and every row counts.
- **The run's times** are 23:03–23:48 UTC on 17.12.
- **The waits:** every block of sittings 1 and 2 waited 71–72 s, the shortest possible, with a mean load of 2.0–5.4 % and 0 Kermach
  processes.
- **Sitting 0** had a mean load of 13.2 % and 13.7 %, under the limit of 15 %, and is not counted.
- **The machine:** available memory was about 37,500 MB, against 56,500 MB on 16.12, with the owner's browser open. The
  `daemon-next` of the owner's working checkout, started on 16.12, ran the whole time and was not touched.
- **Every block** gave 9 rows.

| Row | legacy | next | next vs legacy |
|---|---|---|---|
| first window ready, cold, ms | 333 (`window_ms`) | 335 (`data_ms`) | +0.6 % |
| first window ready, warm, ms | 319 (`window_ms`) | 322 (`data_ms`) | +0.9 % |
| first window ready, three tabs, ms | 392.5 (`window_ms`) | 396 (`window_ms`) | +0.9 % |
| third tab attached, ms | 619.5 | 630.5 | +1.8 % |
| app memory, cold, working set, MB | 379.9 | 392.9 | +3.4 % |
| app memory, cold, private, MB | 277 | 288.7 | +4.2 % |
| app memory, warm, working set, MB | 416.2 | 426.3 | +2.4 % |
| app memory, warm, private, MB | 271.1 | 286.9 | +5.8 % |
| app memory, three tabs, working set, MB | 590.4 | 585 | −0.9 % |
| app memory, three tabs, private, MB | 480.8 | 481.1 | +0.1 % |

Pooled medians, 18 values a side on every row.

| Gap, ready-to-show to data-ready, next page | median ms | values |
|---|---|---|
| cold | −40 | 18 |
| warm | −36.5 | 18 |
| three tabs | not applicable: the first window is the legacy page | – |

**The gap is negative.** On the new projects page, `data_ms` comes about 40 ms before `ready-to-show`. The rule is "over 100 ms is a
question", so the gap is within. That the data is ready before the window is shown was not looked into.

The raw files are in `C:\tmp\.test\kermach-measure\e21189c\raw-pages\` on the desktop.

## 9. The gate of main's start against 1.2.0 (the rule from 16.12.2026)

The rule is `docs/answers-05-gate.md` §2: main against 1.2.0, the release users run, within +3 % on every gate row, the two sittings
pooled, 18 values a side. §6 above is the measure of 16.12 under the older rule, +10 % against 1.1.1, and stays as it was written.

`node scripts/perf-gate.cjs sum --dir <folder>` prints this verdict first, since the owners' answers to the close of S5
(`docs/answers-05-s5.md` §4):

- **The verdict:** one line for each of the ten gate rows, `ok` or `OVER`, then `the gate PASSES` or `the gate does NOT pass` with the rows
  that are over. Exactly +3 % is within. A row with fewer than 18 values of main or of 1.2.0 is not a pass: `NOT ENOUGH values`.
- **The exit code** is 0 when the gate passes and 1 when it does not. Before, `sum` ended with 0 whatever the verdict was.
- **Below it,** the tables as they were, then «Report, not the gate: 1.1.1»: main and 1.2.0 against 1.1.1 (+10 %) and this machine against
  the laptop. These lines change neither the verdict nor the exit code.

**main is pinned to the legacy page** (`docs/answers-05-fcp.md` §3). Since #252, main staged with `--channel next` opens the new
projects page by default, and since the flip after S8 the new project page too; the pages have their own A/B (§8, §11). So `run`
passes `--pages legacy` to main's side only; 1.1.1 and 1.2.0 know no `--pages` and show the legacy page anyway. `--show` is never passed here: the windows stay hidden, as measured since 16.12.
Nothing was measured between #252 and this change, so no result changes.

The sittings are the same as in §3 and `sum` reads their files, so a folder measured before this change can be summed again. Checked by
`test/unit/perf-gate.test.mts` on made-up rows; first measured on 17–18.12.2026 (§9.1).

### 9.1 Measured 17–18.12.2026, main at `e21189c`: the gate passes

**Main is within +3 % of 1.2.0 on every gate row (−0.8 % to +2.1 %).** `sum` ends with `the gate PASSES`, exit 0.

**The run.**

- **The sides:** 1.1.1 is `1504980` and 1.2.0 is `46f748a`, each with `vp pack`, as in §2. Main is the build of §8.1, `e21189c`
  with `pnpm run build`, run with its default pages.
- **Electron:** all three ran on the Electron 45.7.0 of main's clone, with the same `electron.exe` in every side.
- **The run's times** are 23:48 UTC on 17.12 to 00:53 UTC on 18.12, right after §8.
- **The waits:** every block of sittings 1 and 2 waited 71–72 s, with a mean load of 1.6–5.8 %, about 37,500 MB available and 0
  Kermach processes.
- **Every block** gave 9 rows: 18 values a side a row.

| Gate row | 1.1.1 | 1.2.0 | main | main vs 1.2.0 | verdict |
|---|---|---|---|---|---|
| first window ready, cold, ms | 300.5 [295..321] | 328 [323..335] | 325.5 [321..364] | −0.8 % | ok |
| first window ready, warm, ms | 290 [283..481] | 317 [313..345] | 317 [310..392] | +0.0 % | ok |
| first window ready, three tabs, ms | 360.5 [345..441] | 389 [378..488] | 397 [374..458] | +2.1 % | ok |
| third tab attached, ms | 598.5 [564..691] | 617 [603..792] | 629.5 [594..707] | +2.0 % | ok |
| app memory, cold, working set, MB | 363.2 | 378.9 | 379.6 | +0.2 % | ok |
| app memory, cold, private, MB | 271.2 | 277.1 | 278 | +0.3 % | ok |
| app memory, warm, working set, MB | 411.7 | 411.5 | 409.6 | −0.4 % | ok |
| app memory, warm, private, MB | 265.6 | 271.6 | 272.6 | +0.3 % | ok |
| app memory, three tabs, working set, MB | 589.5 | 588.3 | 584.9 | −0.6 % | ok |
| app memory, three tabs, private, MB | 476.9 | 479.7 | 479.4 | −0.1 % | ok |

Pooled medians, with the range for the timing rows.

**The sittings.**

- The three-tab first window is +3.5 % in sitting 1 and +0.0 % in sitting 2.
- The third tab is +1.1 % in sitting 1 and +0.5 % in sitting 2.
- The verdict is on the pooled values only.
- The full tables are in `sum`'s output.

**Report, not the gate: 1.1.1.** These lines change neither the verdict nor the exit code.

- **1.2.0 itself is within +10 %** of 1.1.1 on every gate row: +9.2 % cold, +9.3 % warm, +7.9 % three tabs.
- **The laptop rule:** this machine is not more lenient than the laptop by more than 3 points.
- **Main against 1.1.1 is over +10 % on one row:** the three-tab first window, +10.1 %.
- **The warm first window**, the row over on 16.12 (+13.1 %), is +9.3 % here.
- **The other machine counters** are higher than on 16.12 for all three sides alike. For example, 1.1.1's cold first window is 300.5
  against 284 ms.

The raw files are in `C:\tmp\.test\kermach-measure\e21189c\raw-gate\` on the desktop.

## 10. The A/B of the terminal (S6, request 16a)

Added in Migration 05 S6 (request 16a). It is checked by `test/unit/perf-term.test.mts` on made-up rows, and was first run on
17–18.12.2026, at `e21189c`, on this desktop, with the quiet rule of §3; the result is §10.1. The verdict below is that of the made-up
strings of the first terminal page; the repeat on the full window is on the stable flip build (`docs/answers-05-s9.md` §3.2).

- **The sides** are one staged build (§2, with `pnpm run build`): `legacy` is the old terminal of the project page, `next` the new
  one. `perf-term.cjs --ui legacy` starts the app with `--pages=legacy`; `--ui next` with `--pages=projects:legacy,project:next`,
  the project window on the new page and the projects window as it was (the same as the pages A/B of §8 in S5).
- **The window of the page** is found by its address, `renderer/index.html` or `dist/project.html`. The new page puts the class `Terminal`
  of its bundle on `window` at `dom-ready` (S6 request 8), and the marks wrap its `write`, as they do the old one.
- **The size of the terminal is the same on both sides, 120 x 30.** The page of each side has other panels, so the script sets the content
  size of the window from outside by the cell of the screen, up to 8 steps, until the visible terminal is that size. Not reached: an error
  row, and `sum` says no verdict. The size of every tab is also compared in the verdict (a hidden tab of the new page may have another).
- **The order** is that of §8: sitting 1 is legacy, next, three times (A B A B A B), sitting 2 is the reverse, sitting 0 is one block a
  side that is not counted. A block is `perf-term.cjs --ui <side> --rounds 3 --kinds echo,pour1,pour3`: one start of each kind a round.
  That is 18 starts a side and a kind in the two sittings, pooled.
- **The quiet wait** before each block is that of `scripts/perf-gate.cjs`, with the same numbers (copied, that script is not
  changed): load under 15 % over 12 samples 5 s apart, over 9000 MB free, 900 s at most. Not quiet in time: the loaders are printed and
  the run stops with exit 4. A block file is never overwritten; `--from <n>` goes on from block n.

```
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 0 --app <out/stage/app>
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 1 --app <out/stage/app>
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 2 --app <out/stage/app>
node scripts/perf-term-sum.cjs --ab pages --dir <folder>
```

- **The verdict** is the pooled median of the new side against the old one, on three rows, each not more than 50 % worse:
  the echo «key → drawn» (`r − t0`, every key drawn; longer is worse), and MB/s of the pour of one tab and of three tabs (lower is
  worse). Exactly 50 % is within; a row more than 10 % worse is named with both numbers and stops nothing
  (`docs/answers-05-s9.md` §3; until 23.12.2026 the limit was 10 %). Each sitting is printed too. Exit 0 within, 1 not within, 3 no verdict.
- **The processor time** of the renderer per MB is printed beside the pour rows and has no verdict.
- **No verdict, with the reason said**, when: fewer than 18 starts a side and a kind (`NOT ENOUGH`); a kind is missing on a side; a key
  was not drawn or a pour did not parse to the end, whole (the side is left out, not only the key); the terminal has another size
  (cols × rows) on the two sides, or two sizes on one; the sides draw another way (the renderer of xterm, e.g. webgl against dom) or
  run in another render mode; a side has an `error` row; a block of the two sittings is missing.
- **Not measured:** the throughput and the echo of the window with the real project page; it is repeated on the full window on the stable flip build (§11).

### 10.1 Measured 18.12.2026, at `e21189c`: within +10 % on every row

**The new terminal is as fast as the old one or faster on all three rows.** `perf-term-sum.cjs --ab pages` ends with `verdict: within +10 %
on every row`, exit 0.

**The run.**

- **The build** is that of §8.1.
- **The run's times** are 00:53–01:37 UTC, right after §9.
- **The waits:** every block of sittings 1 and 2 waited 71–72 s, with a mean load of 0.9–4.3 %.
- **Every block** ended with exit 0.
- **The starts:** each side has 18 starts of each kind, pooled. That is 720 keys drawn and 54 pours of each of `pour1` and `pour3`.
- **The terminal** was 120 × 30 on both sides, drawn by xterm's `webgl` renderer, in render mode `osr`.
- **No `error` row.**

| Row | legacy | next | next vs legacy | limit | verdict |
|---|---|---|---|---|---|
| echo, key → drawn, ms | 2.17 | 1.87 | −14 % | +10 % | within |
| pour1, MB/s | 42.37 | 44.97 | +6 % | −10 % | within |
| pour3, MB/s | 42.11 | 43.7 | +4 % | −10 % | within |
| pour1, renderer CPU ms per MB (no verdict) | 28.25 | 25.25 | | | |
| pour3, renderer CPU ms per MB (no verdict) | 26.21 | 25.5 | | | |

Each sitting points the same way:

| Sitting | echo, ms (legacy → next) | pour1, MB/s | pour3, MB/s |
|---|---|---|---|
| 1 (legacy first) | 2.12 → 1.96 | 42.37 → 44.94 | 42.05 → 43.4 |
| 2 (next first) | 2.21 → 1.78 | 42.37 → 45.05 | 42.16 → 43.75 |

The raw files are in `C:\tmp\.test\kermach-measure\e21189c\raw-term\` on the desktop.

## 11. The measure of the project window (the stable flip build): the commands

For the owners, on the desktop, when the project window is to become the default. For 1.3.0 it was run in a short form: §12.

**The build** is that of §2 with `pnpm run build`, then `node build/stage.mts --channel next --stage-only`: one staged app for both
parts.

**1. The pages A/B (§8), both windows new.** `--next-pages next` is the same on `run` and on `sum`. It shows the windows: the rules of
§8 about the screen hold, and sitting 0 goes first.

```
node scripts/perf-gate.cjs run --ab pages --next-pages next --dir <folder> --sitting 0 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --next-pages next --dir <folder> --sitting 1 --app <out/stage/app>
node scripts/perf-gate.cjs run --ab pages --next-pages next --dir <folder> --sitting 2 --app <out/stage/app>
node scripts/perf-gate.cjs sum --ab pages --next-pages next --dir <folder>
```

Here the first window of the three-tab start and its third tab are those of the new project page.

**2. The terminal A/B (§10) again, on the full window.** The same commands as in §10, in another folder. Its `next` side is
`--pages=projects:legacy,project:next`, as before: the project page it opens is now the whole window.

```
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 0 --app <out/stage/app>
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 1 --app <out/stage/app>
node scripts/perf-term.cjs --ab pages --dir <folder> --sitting 2 --app <out/stage/app>
node scripts/perf-term-sum.cjs --ab pages --dir <folder>
```

**Checked before this was written** (22.12.2026, at `54be2e8`, on a laptop, nothing on the screen, no figure taken):
- `perf-term.cjs` with `--ui next` and with `--ui legacy`, a short run (`--rounds 1 --keys 5 --pours 1 --mb 0.5`): one start of
  each kind, the terminal is 120 x 30 on both sides, every key is drawn, every pour ends, no `error` row;
- `perf-baseline.cjs --pages next --rounds 1` without `--show`: the cold, warm and three-tab starts end, and the third tab is
  attached in the new project window.

**Not checked:** the windows shown, so `fcp_ms` and the gap; `perf-gate.cjs` itself was not run on these pages.

## 12. The measure of 1.3.0 (the stable flip build), short form, 25.12.2026

The rules are those of docs/answers-05-s10.md §6: one sitting of the pages A/B, one block a side of the terminal A/B, no timing of main's start.
**Both parts pass.** On the new pages every wait of a person is 43 to 51 % shorter.

- **The build** is `689c49c` (`origin/main`), staged in channel next. Its program differs from `000bb08` (#417) only in the pages that
  channel stable opens by itself, and the scripts name the pages of each side.
- **The desktop** is that of §1. Electron 45.8.2. The pages A/B ran under Node 24.24.0 from 20:56 to 21:15 (Warsaw), the terminal A/B under
  the installed Node 26 from 20:35 to 20:41: `perf-term.cjs` does not ask for a version.
- **The load** before each block was 2.1 to 6.9 %, with 28 GB or more available and no Kermach running. Each wait took 71 to 73 s.
- `sum` gives no verdict on so few starts (answers-05-s10 §6.3), so the medians below are taken from the raw rows by the same rules. All 54
  starts of the windows have both `fp_ms` and `fcp_ms`.

### 12.1. The windows (both new: `--next-pages next`), 9 starts a side and a kind

The time a person waits is the later of `window_ms` and `fcp_ms`. In brackets: the smallest and the largest value.

| Row | Legacy | New | Change |
|---|---|---|---|
| First window with its content, cold, ms | 935 [919..999] | 530 [503..589] | −43.3 % |
| First window with its content, warm, ms | 939 [911..991] | 511 [492..574] | −45.6 % |
| First window with its content, three tabs, ms | 959 [941..1031] | 536 [520..582] | −44.1 % |
| Third tab attached, ms | 1542 [1470..1722] | 760 [755..857] | −50.7 % |
| App memory, cold, working set, MB | 421.9 | 429.9 | +1.9 % |
| App memory, cold, private, MB | 264.0 | 267.1 | +1.2 % |
| App memory, warm, working set, MB | 430.2 | 440.4 | +2.4 % |
| App memory, warm, private, MB | 265.6 | 267.1 | +0.6 % |
| App memory, three tabs, working set, MB | 611.8 | 610.7 | −0.2 % |
| App memory, three tabs, private, MB | 485.5 | 480.1 | −1.1 % |
| Not a gate row: `window_ms`, cold / warm / three tabs | 874 / 874 / 918 | 450 / 443 / 466 | |
| Not a gate row: connected to the daemon, cold / warm / three tabs | 354 / 218 / 208 | 374 / 207 / 200 | |

No row is over +10 %, so there is nothing for the `after-05` issue.

**The empty window** (`fp_ms − window_ms`, the median stops the flip over 100 ms):

| Start | Legacy | New | New, the largest |
|---|---|---|---|
| cold | 56 | 77 | 90 |
| warm | 60 | 75 | 109 |
| three tabs (the project window) | 41 | 68 | 114 |

It passes. Two of the 27 new starts are over 100 ms, one warm and one with three tabs.

### 12.2. The terminal, on the full project window, 3 starts a side and a kind

| Row | Legacy | New | Change |
|---|---|---|---|
| Echo, key → drawn, ms (120 keys a side, all drawn) | 1.86 | 1.88 | +1.4 % |
| One tab, 4 MB, MB/s (9 pours a side, all whole) | 40.8 | 38.9 | −4.7 % |
| Three tabs at once, 4 MB each, MB/s (9 pours a side, all whole) | 42.5 | 41.2 | −3.1 % |

Both sides: 120 × 30, WebGL in the visible tab, DOM in the hidden ones.

### 12.3. What was not measured here

- **The start of main against 1.2.0:** the trace of the modules in #417 stands for it (answers-05-s10 §6.4).
- **The memory hour:** on the laptop, its result is in #417.

The raw files are in `.sandbox\measure\` of the owners' clone on the desktop (`pages\s1`, `term\s0`).
