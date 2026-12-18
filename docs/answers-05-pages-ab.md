# Owners' answers: the desktop measures at `e21189c` (PR #243)

Written 18.12.2026. They answer the three measures that `docs/answers-05-s5.md` §7 and the S6 close asked of the owners. The
numbers are in PR #243, `docs/migration-05-measure-desktop.md` §8.1, §9.1 and §10.1. The raw files are on the owners' desktop in
`C:\tmp\.test\kermach-measure\e21189c\`.

## 1. §9 and §10 are accepted as measured

1. **§9.1, main against 1.2.0:** every gate row is within +3 % (−0.8 % to +2.1 %). Main's start gate is met for everything up to
   `e21189c`. #240 and #242, merged after it, do not touch main's start.
2. **§10.1, the terminal A/B:** every row is within +10 % (echo −14 %, pour1 +6 % MB/s, pour3 +4 % MB/s). This closes S6. S8
   repeats the measure on the full window.

## 2. §8 used the wrong key for the new page, and the right key puts two rows over

1. **What §8 compares.** The rule compares the legacy page's `ready-to-show` with the new page's `data-ready` (renderer-design
   §2.6, Q4 (a); answers-05-s2 §4). Q4 (a) gives the reason: "It compares the moments the person sees a drawn frame." That
   reason holds only if the window can be shown before its data, with only the background on screen. Renderer-design §11, item
   2, left this "not verified".
2. **What the measure shows.** On the new projects page, `data-ready` comes before `ready-to-show` in every start. The gap is
   −50 to +1 ms (pooled −40 ms cold, −36.5 ms warm). The S4 measure on the laptop was negative as well (−4.5 and −37 ms).
   - Main shows the window at `ready-to-show` (`main/projects-window.ts:788`).
   - The page's body stays hidden until `data-ready` (`renderer/next/projects.html`).
   - So on both pages the person sees the drawn frame at `ready-to-show`. On the new page, `data_ms` is a moment that nobody
     sees.
3. **The two rows, by `ready-to-show` on both sides,** from the same raw files (`raw-pages/s1`, `s2`, 18 values a side):

   | Row | legacy | next | next vs legacy | sitting 1 | sitting 2 |
   |---|---|---|---|---|---|
   | first window ready, cold, ms | 333 | 378 | **+13.5 %** | +16.1 % | +12.4 % |
   | first window ready, warm, ms | 319 | 355 | **+11.3 %** | +12.5 % | +10.7 % |

   - The new page is level with the legacy page until `data-ready` (335 against 333 ms cold, 322 against 319 ms warm). The
     difference lies between `data-ready` and `ready-to-show`. What happens in that time was not looked into.
   - The other eight rows stand as §8.1 has them.
   - Against 1.1.1 the new page is about +26 % cold and +22 % warm. Those 1.1.1 values come from §9.1's blocks on the same
     night, so this is only a rough reading. Either way it is past the "about +20 %" of answers-05-outline.
4. **So the S5 A/B does not pass:** two rows are over +10 %. By plan §4 and answers-05-s5 §7.2, the projects window's flip
   stops and the owners decide (section 3).

## 3. The decision: the flip goes ahead in channel next, but not yet in stable

1. **PR 17 goes ahead.** The new projects page becomes the default in channel `next`. Next is where the new pages are tried,
   and answers-05-s5 §7.3 makes it the soak before the stable flip. The trade: until this is fixed, people on next see the
   projects window about 40 ms later than they do on the legacy page.
2. **The stable flip of the projects window (S9)** needs both rows within +10 % by the key of section 4. They are measured
   on the owners' desktop, on the flip build. If they are still over then, the owners decide at S9, with the trace of 3.3 in
   hand.
3. **The executor finds where the time between `data-ready` and `ready-to-show` goes.** It takes one Chromium trace of a cold
   start of the new projects page, covering style, layout, paint, and font and CSS loads. The laptop is fine for this, because
   it is a breakdown of the time, not a timing. The executor reports what it finds and does no tuning in S7. A fix comes as
   its own pull request, and the owners re-run the A/B on the desktop.

## 4. The key is fixed in `perf-gate.cjs` (the executor, a small PR now)

1. **The key:** for a new page, the first-window value of each start is the later of `window_ms` and `data_ms`, and the
   median is taken of those values. A legacy page stays `window_ms`. This holds for every new-page first window, so the A/Bs
   of S7, S8 and S9 use it too.
2. **The table prints both of the new page's numbers,** `window_ms` and `data_ms`, beside the key, as answers-05-s2 §4 asked
   ("both numbers reported for both pages"). Today `sum --ab pages` prints only `data_ms`, which is why nobody saw this.
3. **The gap line stays.** A pooled gap over 100 ms is still a question for the owners.
4. **Red first** in `test/unit/perf-gate.test.mts`: made-up rows where the new page's `data_ms` comes 40 ms before its
   `window_ms`, and its `window_ms` is 12 % over the legacy one, must not pass. Today they pass.
5. **The text:** the key table of measure doc §8, renderer-design §2.6 and §11 item 2 (now measured: `ready-to-show` waits
   for the visible body), and a line in the S5 section of both reports.
6. **The owners then sum again** on `C:\tmp\.test\kermach-measure\e21189c\`, with no new sitting, and add the result as §8.2.
   Section 2.3 predicts the outcome: it does not pass on cold and warm.

## 5. PR #243

PR #243 is merged as the record of what `sum` printed. Before the merge it gets one line under §8.1's verdict: "By the moment
the window can be seen, cold and warm are over +10 %; see docs/answers-05-pages-ab.md." This file goes into the same pull
request.
