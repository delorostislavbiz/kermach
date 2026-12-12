# The baseline of Migration 04 — the 1.1.0 draft, channel next

Measured 12.12.2026, 23:01–23:23, for `docs/answers-03-r42.md` §2: the start of the app and the opening of a window
before Migration 04 changes anything. Medians with the smallest and the largest value; `n` is the number of samples.
No product code was changed for it.

## What was measured

| | |
|---|---|
| **Code** | tag `v1.1.0`, commit `ee136e5` (the commit of the 1.1.0 draft), staged as channel **next** in a worktree of its own: `node build/stage.mts --channel next --stage-only` → `out/stage/app` (`package.json`: Kermach-Next 1.1.0, `"channel": "next"`) |
| **Runtime** | Electron 45.7.0 from `node_modules/electron` — the same binary the installer renames to `Kermach.exe`; the staged `Kermach.exe` itself cannot run a wrapper (the staging removes `resources/default_app`) |
| **Scripts** | `main` at `4068f9c` plus the commits of this pull request: `scripts/perf-baseline.cjs` (new), `scripts/perf-start.cjs`, `scripts/perf-hops.cjs` (repaired, see the end) |
| **Machine** | HP OMEN 17-ck0xxx, Intel Core i9-11900H (8 cores, 16 threads), 32 GB, NVMe Samsung MZVL21T0HCLR; Windows 11 Pro 10.0.26300; on AC power, power plan «Максимальная производительность»; Node 24.23.0 |
| **Beside it** | the owner's live stable app (1.1.0 draft, installed) with two agent tabs, idle during the run; 14.5–16.9 GB of memory free during the runs |
| **Never touched** | the stable app and its data, the installed Kermach-Next and `%APPDATA%\Kermach-Next`: every run has its own data folder, pipe (`kermach-perf-…`, `test/guard.cjs`) and `APPDATA` in the temporary folder. Started under `node_modules` Electron, the app is not packaged, so it writes no registry key (`main/notify.js`) and, in channel next, never calls the Task Scheduler. Checked after the runs: no process and no folder of the runs left; the journals of the stable app have only the lines of its own pid; the journal of Kermach-Next was last written at 22:19, before the runs |

## The numbers

**The start of the app** — `scripts/perf-baseline.cjs`, 9 rounds of three starts (cold, warm, tabs, in that order; one
start before them warms the disk cache and is not counted). "Program start" is the moment the script spawns the process.
"Window ready" is `ready-to-show` of the first window: the windows are hidden, so the moment the window would be shown,
not a painted frame on the screen.

| | cold: no daemon, the app starts it | warm: the daemon is alive | tabs: the daemon holds 3 shell tabs, `--project` |
|---|---|---|---|
| program start → first window ready | **590 ms** [585..606] | **563 ms** [558..580] | **675 ms** [659..781] (the project window) |
| program start → connected to the daemon | **601 ms** [588..630] | **337 ms** [334..343] | 340 ms [336..353] |
| program start → the third tab attached in the project window | — | — | **1111 ms** [1094..1233] |
| program start → first line of JavaScript | 59 ms [55..69] | 61 ms [58..62] | 59 ms [58..63] |

n = 9 in every cell.

**The start of the daemon.**

| | | |
|---|---|---|
| **warm** — the daemon alone, Electron as Node, its file in the disk cache: spawn → «слушаю» in its journal | `scripts/perf-start.cjs --runtime electron --rounds 13` (the first round dropped) | **191 ms** [181..205], n = 12 |
| **cold** — what a start of the daemon costs the app: «connected» of a cold start minus that of a warm one | the table above | **≈ 264 ms** (601 − 337) |

A start with the daemon's files *not* in the disk cache (after a reboot) was not measured: it needs a reboot or a flush of
the cache of the machine, and every run here reads the same files a moment before.

**The echo of a keystroke** — `scripts/perf-hops.cjs v1.1.0 40`, three runs of 40 keystrokes a side, while three tabs
pour output into the window (the method of report §27.4 and ADR 0003). Client sends the key → client reads its echo, ms:

| run | next: median | next: p90 | legacy: median | legacy: p90 |
|---|---|---|---|---|
| 1 | 21.53 | 30.31 | 23.53 | 29.40 |
| 2 | 21.85 | 33.09 | 21.40 | 31.06 |
| 3 | 21.41 | 30.54 | 24.91 | 30.83 |

Next, by hop (median of the three runs' medians): client → socket of the daemon 8.45; pty.write → the echo from the pty
9.44; sock.write → read by the client 2.28; everything inside the daemon (socket → dispatcher → pty.write, onData →
dispatcher → sock.write) under 0.2. The time is in the pipe and in ConPTY, as in §27.4.

**The memory after the start**, 8 s after the first window is ready, summed over the app's process tree and, apart, the
daemon process (working set / private bytes, MB):

| | cold | warm | tabs |
|---|---|---|---|
| the app (4 processes; 6 with the project window) | 539 / 383 | 603 / 386 | 828 / 588 |
| the daemon | 82 / 29 | 82 / 29 | 111 / 107 (+ 3 × OpenConsole and cmd, not counted) |

[min..max] of each: app cold 525–551 / 372–400, warm 595–633 / 381–420, tabs 821–876 / 578–635; daemon 80–84 / 27–31
without tabs, 109–112 / 105–108 with three.

## How to run it again

From a clone of the repository with `pnpm install` done, on Windows, with no load flag set:

```
git worktree add --detach ..\baseline v1.1.0
cmd /c mklink /J ..\baseline\node_modules node_modules
xcopy /E /I build\tools ..\baseline\build\tools      (rcedit and WinShell.dll; without them the staging downloads them)
cd ..\baseline && pnpm run build:daemon && node build/stage.mts --channel next --stage-only && cd -

set KERMACH_PERF_STOP=<a load flag file>
node scripts/perf-baseline.cjs --app ..\baseline\out\stage\app --rounds 9 --out app.jsonl
node scripts/perf-start.cjs --runtime electron --rounds 13 next=..\baseline\out\stage\app\dist\daemon-next.cjs
node scripts/perf-hops.cjs v1.1.0 40          (three times)
```

Then remove the junction first (`rmdir ..\baseline\node_modules`) and `git worktree remove --force ..\baseline`.
`perf-baseline.cjs` refuses a staged app that is not of channel next. For a later build, stage it the same way and pass
its `out/stage/app`; the numbers of this page are comparable only on the same machine.

## Notes on the method

- **Two runs were thrown away, both for a fault of the new script, not of the app,** and are not in the numbers. The first
  counted the tabs of the project by a path compared as text, made three more tabs before each start, and reversed the
  order of the kinds every round, so warm starts met a daemon with tabs. The second stopped the daemon but left
  `sessions.json`, so the project window brought the tabs of the earlier rounds back, as the app does after a reboot (3, 6,
  9 … 27 tabs). The script now stops the daemon and removes what it saved before each cold start; every tabs start of the
  run above attached exactly 3.
- **`scripts/perf-hops.cjs` had been broken since 07.12** (D-012): it copies the next bundle to
  `node_modules/.kermach-perf/hops/`, and the bundle reads the `package.json` one level above its folder; there was none,
  so the daemon left with «упал: cannot read package.json» and the script failed. It now puts the commit's `package.json`
  there. Nothing else in the script changed.
- A hidden window is ready a little earlier than a shown one would be painted; the difference is not measured here.
