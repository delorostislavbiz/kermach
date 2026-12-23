# Owners' answers: the S8 section of the report, and what closes S8 (#379–#393), 23.12.2026

Reviewed on `origin/main` = `ef72fb8` (the merge of #393; its main run 51241502498 is green). Open: #383, #386 and the draft
#274.

## 1. What is accepted

1. **The S8 section of the report (#388).** The merge commits, run ids and colours of its 23 runs match GitHub. The English and
   Ukrainian texts have the same rows, pull requests and runs.
2. **#379, #380, #384 and #387–#393.** Every main run since `d4da8db` is green in attempt 1.
3. **The weakening check, `d4da8db..ef72fb8`, is clean.** No baseline, divergence, workflow or quarantine changed. The two new
   expectations in `renderer-project-tabs.test.mts` (P25, P38) are right: we read `sync` and `show` of the legacy page.
4. **#385 after 05,** as you marked it.

## 2. A correction: answers-05-s8 §1.4 was wrong

We wrote that no part was missing. We had compared names, ids, texts, listeners and styles, and those cannot show what the page
does. Your search from the code found nine parts. `renderer-project-list-legacy.test.mts`, the legacy functions run beside the
new page on drawn steps, is the right way to look, and §4.3 asks for more of it.

## 3. #386: mend the page first, then merge

**The new page starts its 500 ms too early.** This is read in the code, not measured. It should answer your experiment.

| | Legacy page | New page |
|---|---|---|
| Done before the clock starts | `project:info`, the font, `layout:get`; `plugins:list` is asked; the settings are read (`project-page.js:39`, `:219`, `:222`, `:2731`, `:2801`) | the font only (`area.ts`: `loadFont`, then `settled`) |
| Inside the 500 ms | the answer of `plugins:list` and the plugins' tags | `project:info` (`places.ts`: `begin` waits for the project), `plugins:list`, the browser's tag, then the plugins' tags |
| The browser's `window.js` | has run already (`index.html:215`) | is the first tag in the queue |

- **What a person gets:** the first terminals start with 70x21 and are made 69x20 at once, while the program writes its first
  lines. #231 shows what that can do to the screen. By your count it is 3 of 7 launches on the new page and 0 of 5 on the old one,
  so it is worse than 1.2.0.
- **The change:** the clock starts when `plugins:list` is asked, the settings are read, and the browser's tag has run or failed.
  The limit stays 500 ms. A window whose project never comes asks for no terminals, as the legacy page (`:40`).
- **Red first:** a fake bridge whose `project:info` answers after 600 ms. The first `term:list` comes after the plugins' tags.
- **Then count again,** five runs of `project-three-tabs` as before, and merge #386. Its rule stays, for both pages. If the count
  is no better, stop and tell us.
- No row in the register: this is what the legacy page does. It replaces "no change to either page" of answers-05-s8 §2.1.

## 4. What closes S8

1. **Six of the seven parts left are built:** P14, P19, P24, P36, K4 and N7.
2. **B5 is not built; it becomes D-060.** On the legacy page an agent that a cancelled Ctrl+Tab only passed gets the next
   screenshot. The new page gives it to the agent the person chose last, and that is what they expect. Take it out of
   `S8_PARTS_NOT_DONE`.
3. **The drawn test covers the rest of the tab model.** Four of the parts were hidden by its stubs and missing steps: `markSeen`
   and `frameOn` do nothing, `isAgent` is always false, and no tab goes to the background.
   - Take those stubs out, and compare the calls of `term.seen` and the agent that gets a screenshot (with D-060 as its one
     exception).
   - Add the steps that are not there: hide and unhide, a program that ends, a new tab made here, a page tab that changes or
     goes, a tab moved in the strip or dropped into a part, and a tab shown beside a page.
   - Do this before P19, P24 and P36 are built: it is their red test. What else it finds goes on the list and is built in S8.
4. **#383 merges** (B6, B7, K15, N14), and the report gets its last S8 rows, #387 onward. Its opening still says that
   answers-05-s8 §3.2 and §3.3 are open, and #390 and #391 did them.

## 5. The owners' desktop session waits for the close of S8

- §3 moves the moment when the project window asks for its terminals, so a measure of that window made before it would not count.
- We run the whole session (answers-05-s8 §4.2) on the commit that closes S8. Name that commit in the report.
- The flip in channel next stays as in answers-05-s8 §4.3.
- S9's preparation (the memory hour, the parity list in Ukrainian) can start when the parts are done.
