# Answers: the first-window key, the gate after PR 17, and t82 (Migration 05, S7)

The owners' answers to draft #286 (answers-05-s7 §5), one correction of ours, and the items of #278–#292. 18.12.2026.

## 1. What #286 found

1. A window that is never shown has no paint entries: no `first-paint` and no `first-contentful-paint`, on either page,
   although the page reports `visibilityState` "visible". `scripts/perf-baseline-main.cjs` stubs `show`, so `fcp_ms`
   cannot be measured there. The executor stopped, as §5.3 asked. That was right.
2. Our §5.1 assumed the entry exists in a hidden window. It does not: Chromium times a paint when its frame is presented,
   and a window that is never shown presents none. The mistake is ours.

## 2. The key: option 1, the windows shown on the owners' desktop

1. `perf-baseline-main.cjs` gets a switch (`--show`, or `PB_SHOW=1`) that leaves `show`, `showInactive`, `focus` and the
   rest of the stubbed list alone. Main then shows each window at its own `ready-to-show`, as the app does. The tray and
   dialog stubs stay.
2. `perf-gate.cjs --ab pages` always passes it, on both sides. The three-build mode never does, so the main-start gate is
   measured as it has been since 16.12.
3. A start without `fcp_ms` is an error, not a fallback: `sum --ab pages` names those starts and does not pass (exit 1).
   Red first in `perf-gate.test.mts`.
4. The rest of #286 stays as written: the key is the later of `window_ms` and `fcp_ms` on both sides, the gap is
   `fcp_ms − window_ms`, the `data-ready` mark with the buffered observer, `PB_DIAG`, and the renderer-design corrections.
5. **Proof.** The executor does not show windows on the laptop, so the proof in the pull request is the tests, red first.
   The field check is the first block of the owners' next sitting (sitting 0): every start on both sides must have
   `fcp_ms`. If one has none, the owners stop and tell us.
6. **The screen during the A/B** stays on and unlocked, with no screen saver, display sleep off, and nothing else opened on
   top. Windows can report a covered or locked window to Chromium as hidden, and a hidden window has no paint entry.
7. **What this trades.** Windows appear on the desktop's screen during the A/B (the machine is left alone anyway), and the
   new A/B cannot be compared with `e21189c`. In return the key is what people see: a window shown at `ready-to-show`.
8. **Why not the other two.** Option 2 misses the frame after `data-ready` whenever `ready-to-show` comes first (11 of 13
   laptop starts in #251), and that frame is what §5 was for. Option 3 puts the cost of each capture inside the measure.
9. #286 leaves draft with this change and merges when it is green.

## 3. Correction: the main-start gate after PR 17

1. Since #252, main staged with `--channel next` opens the new projects page by default (`main/pages.ts` `DEFAULTS.next`).
   The three-build mode of `perf-gate.cjs` passes no `--pages`, so the next gate would compare the new page on main's side
   with the legacy page of 1.2.0. That mixes the page, which has its own +10 % A/B, into main's +3 % (answers-05-gate §2).
   We missed this when we accepted #252.
2. The three-build mode passes `--pages=legacy` to main's side only. 1.1.1 and 1.2.0 do not know the switch, and they
   show the legacy page anyway. Red first in `perf-gate.test.mts`, on the arguments of each side. It may go into #286.
3. Nothing has been measured since #252, so no result changes.

## 4. #292: t82-clear tests its own copy of the wrapper

1. The check runs the shipped wrapper only if `daemon/claude-statusline.js` contains the text `KERMACH_HOOK_PORT`. The
   shipped wrapper has read the port through `envOf('HOOK_PORT')` since 0.2.9 (v1.1.1 too). So since the check came into
   this repo (migration-02, 01.12) it has run `claude-statusline.proposed.js`, a 133-line copy of its own, not the
   193-line `daemon/src/claude-statusline.ts`. The copy lacks, for example, the `TERMINALUS_STATUSLINE` nesting guard
   (t1307).
2. **Fix now, test only, in its own small pull request.** The check always runs the built `daemon/claude-statusline.js`
   and fails when the file is missing. The regex and the copy go. The first line of `result.txt` then names the shipped
   file.
3. **Proof:** green with the shipped wrapper on both daemons; red with a mutation of the built wrapper (a 1.5 s wait after
   the line, reverted), shown in the pull request body as in #289.
4. If the shipped wrapper fails a point that the copy passed, stop and tell us: that is daemon behaviour.

## 5. Small items

1. **#289 is accepted.** Its limits catch a wrapper that waits after the line, which the old 2.5 s bound missed. What it
   gives up: a slower start of the wrapper, equal in and out of a tab, no longer counts. That is not what t82 is for.
2. **The smoke job's cap counts its setup.** In #289's first pull request run, `smoke (2)` stopped at the job's 10-minute
   cap: its setup took 7.5 min (34 s on the other legs), and the app smoke had run 1.5 min. The pull request comment named
   only the scenarios red. Put the 10 minutes on the step «App smoke test, the scripts of this leg» and give the job 20,
   so a slow runner does not read as a hang. In the next pull request that touches `ci.yml`.
3. **X11 (#278).** `__x11n` counts renders from the install, not from the write. The cursor blinks (`cursorBlink: true`),
   so a blink between the install and `put` would end the wait before the line is drawn. Count a render only once the
   buffer holds `[Image #7]`.
4. **P8 (#283).** The new header logs a failed `projects:window` call, where the legacy page swallows it. The report's S7
   decisions name it as the lead's departure.
5. **#290** may merge as it is (diagnostics only, green).
6. **answers-05-s7 §8.1 is dropped.** The `e21189c` values by the corrected key are already in answers-05-pages-ab §2, and
   the next sitting uses the new key.

## 6. What the owners do

One desktop session after #286 (with §2 and §3) is merged, when convenient and before S9:

1. the pages A/B of the projects window on current main, windows shown (sitting 0 first, §2.5);
2. the same on #274's head merged with main. #274 merges only if its pooled cold and warm keys are below main's;
3. the three-build gate with main pinned to legacy (§3), if a `next-v*` build has been cut by then (answers-05-s7 §8.3).

The stable flip of the projects window (S9) needs 1 or 2 within +10 % pooled and a gap of at most 100 ms. Nothing here
blocks the executor's S7 work.
