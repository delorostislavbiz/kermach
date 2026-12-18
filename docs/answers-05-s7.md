# Owners' answers: S7 so far (#244–#264), 18.12.2026

Reviewed on `origin/main` = `c96b7e4` (the merge of #266). Open: #265 (request 7, closing a tab and the tab menu), not
reviewed yet.

## 1. What is accepted

1. **The answers of `docs/answers-05-pages-ab.md` are done:** #245 (the key of a new page's first window is the later of
   `window_ms` and `data_ms` per start, both printed, red first in `perf-gate.test.mts`), #251 (the trace of §3.3) and #252
   (PR 17: `DEFAULTS.next.projects` is `next`; stable and the project window stay legacy; the smoke page checks follow the
   channel default; the transcripts keep `--pages=legacy`; the trace has no new module).
2. **The S7 merges since the last review** (#241, #246, #250, #254, #258, #259, #260, #261, #263, #266) are accepted on their
   tests and CI. They were not read line by line. After #266, `S7_NOT_DONE` holds 35 rows (requests 7, 8, 10, 12–16 and 18)
   and P40.
3. **The S7 decisions in the report** (the K/N/L ids are the lead's; T4 and T5 in S7; items 3–5 of the S6 close kept as on
   the legacy page; D-055; request 18b) are accepted.
4. **The move of `makeCaps`, `kermachPluginCore` and the start of the browser with its host from S8 to S7 is accepted.** The
   report calls it «Rostislav's answer of 18.12». Asked, Rostyslav is not sure he gave it. The report says instead: "the
   lead's proposal, accepted by the owners on 18.12 (answers-05-s7 §1.4)". Do not credit a decision to an owner unless he
   gave it in words you can quote.
5. **Weakening check, `bb9d5a0..c96b7e4`: clean.**
   - No workflow change, no `.skip` or `.only`, no deleted file.
   - `test/transcripts/main`, `divergences.json`, `moved.json` and `test/quarantine.json` are untouched.
   - The five removed test cases are each replaced by a stricter or equal one: the `pages` default, the three
     `perf-gate` key cases, and the testids check, which is now an exact list (`AWAITING`, each with its request).
   - The hook-files check still fails on any fake left alive, and now names it.
   - #263 and #266 remove no test case and no assert; #266's inventory meta-check only takes P4 as its sample row instead of
     P3, which it closed.
   - #263's change to `plugins/frame/window.js` does the same on the legacy page: the parent of `#title` there is `<body>`,
     and a missing title still appends, as before.
6. **CI on main.** 14 of 17 runs are green in attempt 1, and none was re-run. The three red runs:
   - the scheduled run 50243782541: hook-files (#248);
   - 50255868352 on `362a83d`: W11 (#256);
   - 50277913552 on `723b1ca`: X11 (#244).

   Each had an issue before the next merge. The runs on `1501028`, `abd5160` and `c96b7e4` are green.

## 2. X11 (#244): the check moves the pointer before the line is drawn

The comment of 10:46 on #244 reads "main had no picture for 7" as a new symptom. That reading is wrong:

1. **The picture was never missing in main.** `term:image` is a fake in the smoke: `images.next.shift() ?? { missing: true }`
   (`term-next.cjs:117`).
   - The hover queues one answer with a picture (`:957`). Its first ask took it. The second ask, after the card was taken off,
     found the queue empty and got `{ missing: true }`.
   - The click queues `{ missing: true }` on purpose (`:997`), and expects no picture.
2. **The wait passed before the draw.** `__x11last` starts when the observers are put on the page. The page log of the red run
   has no render between the write and 574 ms. So "300 ms with no render" was true at 304 ms, before the written line had
   been drawn even once. Then the pointer moved at 304 ms, the ask came at 559 ms, and the first draw at 574 ms took the card
   off.
3. **The fix is in the check only:**
   - wait for a render that comes after the write, then 300 ms with no render;
   - keep `asked === '[7]'` exact;
   - put no second picture in the queue.

   Run X11 locally at least 20 times after the change (it failed 1 run in 4 before) and give the count in the pull request.
   Correct the comment on #244. Why the first draw came 574 ms late is not asked; the check must not depend on it.

## 3. A second red of a unit or smoke check

The report (S7, «Red runs of `main`») says "as the owners say for a second red: an issue, no quarantine". The owners never
said that.

- **What the owners did say** (answers-05-s5 §6.4, for #188, a ported check): a second red means quarantine as ADR 0006 says.
- **Why that does not apply here:** `test/quarantine.json` lists only scenarios and ported checks. A unit or smoke check
  cannot be quarantined.
- **So, for a unit or smoke check:** a second red means the check gets fixed now, either the cause or the check itself
  (ADR 0006, the flake policy).

For W11 (#256), the next red carries #257's step names:

- if a step waits for something that never comes, it is a bug: fix it;
- if every step moves and only the sum runs past 5 s, give W11 its own timeout, with the reason written beside it.

Fix the report line.

## 4. #262: an exception in a view takes the window down

**Decision (c), in its smallest form, now, for both new pages.** Each page's root gets the `fallback` option of
`BrowserHost.mountEffect` (effect 4.2.1, `ui/html/BrowserHost.ts` `MountOptions`: "shown in the root's place when the root
itself fails").

1. **What the fallback does:**
   - shows a short error text from the dictionary;
   - writes one journal line with the cause through `bridge.log`, so a report from a person carries it.
2. **Red first:** the frame with a session without `color` shows the fallback and writes the line. Today it draws nothing.
3. **What is not done:**
   - no guards on single reads (`tabColor` and the like);
   - no decoding of answers in 05: it costs time on every answer, and errors on the wire are after 05.
4. **Child components:** where S7 already makes a part a keyed child component, the part gets a `fallback` as well (each
   child is a failure boundary in Effect UI). No part is rewritten into a component for this.
5. **A line in `docs/renderer-design.md`** where the start of a page is described.

The trade: one bad field still takes the whole window, where the legacy page loses one render. Now the person sees an error
and `main.log` has the cause, where before there was a blank window and no trace. The risk is small: main's answers are typed
against the contract (`HandlerOf<K>`, #138 and #147), so a wrong shape needs a bug in main.

## 5. The first-window mark becomes the first contentful paint

#251 shows that `ready-to-show` can come before the content is drawn. On the laptop, in 11 of 13 cold starts, the window
showed only its background, and the content came a frame after `data-ready`. That frame holds the font work, and neither
`window_ms` nor `data_ms` covers it. On the desktop `data-ready` came before or with `ready-to-show` (gap −50 to +1 ms), so
`ready-to-show` waited for that frame, and §8.1 and the corrected key hold for `e21189c`. A fix of the fonts (section 6) can turn the order round there too.

1. **`scripts/perf-baseline-main.cjs`:**
   - read the page's `first-contentful-paint` with a `PerformanceObserver` (`type: 'paint'`, `buffered: true`) and note
     `fcp_ms = performance.timeOrigin + startTime`, on both sides and for every page. The entry is buffered, so the time of
     the injection does not matter. A body with `visibility: hidden` paints no content, so on a new page it is the first
     frame with content;
   - fix the race that #251 saw at `:80-86`: today a `data-ready` set before the injection is noted at the time of the
     injection. One `performance.mark('data-ready')` where `mount.ts` sets the attribute, read the same way, is enough.
2. **`scripts/perf-gate.cjs`:**
   - the first-window value of each start becomes the later of `window_ms` and `fcp_ms`, on both sides, legacy too;
   - the table prints `window_ms`, `data_ms` and `fcp_ms`;
   - the gap line becomes `fcp_ms − window_ms`. That is the time the window shows only its background, which is what Q4 of
     answers-05-s2 meant. Over 100 ms pooled, it is still a question for the owners;
   - red first in `perf-gate.test.mts`: rows where the new page's `fcp_ms` comes 40 ms after both other marks must count it.
3. **Proof in the pull request:** a short local run, 6 starts a side, cold and warm, with `fcp_ms` in every start. If any
   start has none, stop and tell us.
4. **The measure doc §8 and renderer-design §2.6:** the new key, from the next sitting on. `e21189c` has no `fcp_ms`, so it
   is not summed again by this key.

## 6. The fonts (#251): the fix may come now

This changes answers-05-pages-ab §3.3, which said "no tuning in S7". The trace found the cause, the stable flip (S9) needs it,
and the fix touches the S5 page, not the S7 work.

1. **One small pull request, fix 1 of #251:** the faces of `Segoe UI Variable Text` that the first frame uses, and the
   characters `⋯` and `▾`, are laid out before `data-ready`, while the thread waits for the first read. The likely way is
   hidden text in the page. `document.fonts.load` reaches only `@font-face` fonts. Nothing the person sees changes.
2. **Proof:** a trace like #251's, showing the font loads before `data-ready` and a smaller frame after it.
3. **The project page:** the same in the same pull request if its first frame uses the same faces; otherwise when S7 closes.
4. **Not now:** fix 2 (other characters) changes what people see on both pages, and fix 3 (fewer faces) changes the look.
   Neither comes without the owners' word.

## 7. The report, #263 and #266

1. **The S7 table** lacks #254, #257, #258, #259, #260, #261, #264, #263 and #266. Main's runs on them:

   | PR | Merge | Main run | Result |
   |---|---|---|---|
   | #254 | `dd59284` | 50260819697 | green |
   | #257 | `1c5a91f` | 50259620449 | green |
   | #258 | `28d4771` | 50264829128 | green |
   | #259 | `35a4039` | 50271157007 | green |
   | #261 | `6393504` | 50274364178 | green |
   | #260 | `723b1ca` | 50277913552 | **red**, X11 (#244) |
   | #264 | `1501028` | 50280556052 | green |
   | #263 | `abd5160` | 50283573769 | green |
   | #266 | `c96b7e4` | 50285273800 | green |

   The red run of #260 goes under «Red runs of `main`» with the excerpt and the reading of section 2. #263's entry names its
   first PR run (50280498401, red on `i18n-keys`, fixed in `15d5c70`) and its change to `plugins/frame/window.js`, which ships
   on the legacy page and in stable too (section 1.5).
2. **#263's body cites "D-530"**, but the register ends at D-053. Fix the reference.
3. **#266, D-036:** yes, add the one line. Going back to a legacy page shows what that page's own `localStorage` had, not
   what the new page wrote through `prefs:set`.
4. **#266, X4 in `renderer-project-page.test.mts`** now sleeps a real 300 ms before it counts the calls. Under a loaded unit
   run that is the same risk as W11. Wait instead until the fake has answered the start reads by name (the list, the layout,
   `project:info`, `prefs:get`), then count. The check itself stays as it is.

## 8. What the owners do

1. **§8.2 is still owed** (answers-05-pages-ab §4.6): `sum --ab pages` on `C:\tmp\.test\kermach-measure\e21189c\` by the
   corrected key. It needs no new sitting.
2. **The next desktop sitting** comes after sections 5 and 6 are merged. It is the pages A/B of the projects window by the
   new key, on a build with the font fix. It decides whether the stable flip can go at S9.
3. **The timing gate on the next `next-v*` build**, the first flip build (answers-05-gate §2), is due when that build is cut.
   It does not block a merge.
