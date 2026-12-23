# Owners' answers: the close of S7, and S8 so far (#334–#378), 23.12.2026

Reviewed on `origin/main` = `d4da8db` (the merge of #378; its main run 51207823905 is green). Open: #379 and #380 (both green)
and the draft #274. S8 has no section in the report yet, so the questions were read in the close of S7, in the bodies of #350,
#373 and #376, and in the issues.

## 1. What is accepted

1. **S7 is closed.** The nine parts of answers-05-s7-parts §2 are in the code. In the table of the merges after #332, every
   run id, colour and attempt matches GitHub.
2. **S8 so far.** The user plugin's Worker (H1–H3) does what `loadOwn` of the legacy page does, message by message. The browser
   rows B1–B5 and B8–B13 have their live checks on both pages. #379 and #380 may merge by your usual rule.
3. **The weakening check, `943d78b..d4da8db`, is clean.**
   - No `.skip` or `.only`, no deleted file, no workflow change. Each removed test title has a test of the same row in its place.
   - `test/transcripts/main`, `moved.json`, `folded.json` and `quarantine.json` are untouched.
   - `divergences.json` 336 → 581. For a legacy page nothing got looser: with the `pages` marks taken off, the only change is one
     journal record split in two.
   - Outside `renderer/next/`, the product changed only in `plugins/browser/main.js` (#364, #368). `main/pages.ts` changed in a
     comment.
4. **No part is missing this time.** The classes, ids and i18n keys of `project-page.js`, `terminal.js` and `index.html` all
   have their place in `renderer/next/src`, and every style rule is held by the test of #340. `win:blur` was the one lost
   listener; you found it yourselves (#374, #380).

## 2. The decisions

1. **#339, plugins later than 500 ms: begin the launch again, and read the reason from the record** (§3.1). No new journal line,
   and no change to either page.
2. **A `Case` for each row: we take the condition back** (answers-05-spikes §3, plan §5 S5 and S7).
   - What proves a row is a test with its number. That stays, with no exception.
   - The `Case`s that exist stay. A new screen of ours gets one when it helps to build it.
   - What this trades: the workbench does not show every row. The report counts 116 rows without one, and nobody will add them now.
3. **A live check proves a row of the browser** (B1–B13, K15, N14; #350): yes, on the terms you wrote: the number is in the name of
   the check, and CI runs the script.
4. **The three comparison changes of #345:** yes. A `relog` with `"part": true` stays for a number or an address inside a line,
   not for words.
5. **The two comparison rules of #373** (the `list` of Limits; `lists` beside a `drop`): yes. We read in the code that one
   `limits get` asks for the `list` twice (`agentsOf` and `cont.refresh`) and that the timer is 30 s. Both rules are for one
   session on the new page only.
6. **The register: the added part of D-057, and D-058:** yes.
   - We looked for a second #366. The watchers of History, Markdown, Prompts and Roadmap read only the tabs: which are alive, their
     titles, their places and the active one.
   - The main part of the Roadmap does not wait for the window after its own writes. A new limit, the end of a check, the load flag
     and a change of the board each call `sync` in main. So a wave does not need the calls that went away. This is read in the
     code, not seen in a window.
7. **#280 does not hold the flip any more** (this replaces answers-05-s7-parts §6.1 on that point).
   - In the red run 50382024513 the page saw only `kermach.moved`. The mark `kermach.legacy` was missing too, so
     `prefs-import.ts` put the import off: the run says `"imported":[],"file":null`. The one import was not spent.
     `renderer-adapter.test.mts` holds that rule.
   - So a person loses nothing for good. That one launch shows the default width, and the next one imports.
   - The legacy page reads the same store, so it has the same fault today. After the import the new page no longer depends on it.
   - The issue stays open for its cause. §3.2 says what becomes of the check.
8. **After 05** (label `after-05`): #354 (the rename in the daemon), #351 (a user plugin whose setup throws) and #361 ("Mobile" is
   980 px wide). All three are in 1.2.0 too.

## 3. What to do

1. **#339.** A second reason in `test/transcripts/starts.cjs`: in the run, the first `term:list` with `open: true` of a project
   window comes before a `plugin:call` that is before it in the baseline.
   - First check that no green run has this order, on the twins of the new page too. If one has, compare only with the calls that
     always come first.
   - Three starts at most, each printed, as for the snapshot. After the third the difference stands and is red.
   - It holds for both kinds of pages. A unit test on two made-up records, red first.
   - `renderer-plugin-host.test.mts` still holds the wait itself, so a page that stops waiting is caught there.
2. **The phase `after` (#280).** When the page reads null and nothing was imported, the phase starts once more on the same data
   folder. It passes only if that start imports 433. Both starts and the lines of #315 are printed. A null with the import spent
   stays red at once.
3. **A hidden window with no frame (#216, #230).** These two issues are in three of the five red runs of main in S8. The one run that
   already had the line of #359 (51165610732) shows a window with 0 frames, so the fault there is the window's, not the page's.
   - A phase of `run-pages.cjs` may begin again, on a new data folder, only when `stuck.cjs` has measured it: 0 animation frames in
     1 s and no answer from `capturePage`. Three starts at most, each printed.
   - Every other failure is final in the first start. Red first, with a frame held back on purpose.
   - What it can hide: a page that stops drawing in one start of three. The printed starts are counted in the report.
4. **A red run of main with no record:** 51196365498 on `547144d` (the merge of #369), `smoke (4)`. We found no excerpt in an issue
   or a pull request, and #373 merged after it. Write down what failed. If it is #362 again, say so there.
5. **D-059** for #364 and #368. They change what 1.2.0 does in the browser of both pages: the removal of `kermach-dl-` is
   repeated, a folder that stays gets a journal line, and a broken download is cancelled after its event.
6. **The report gets its S8 section now,** in both languages: the merges from #348 on with their run ids, the five red runs of main
   (51148639092, 51154638510, 51165610732, 51191255165, 51196365498), and these answers.
7. **The words that follow from §2:** plan §4 "the end of S8 (the project window)" stays as the time of the measure. The lines on
   the `Case` in plan §5 go, and so does `S7_NO_CASE`. `main/pages.ts` and renderer-design §4.2 name the A/B only, without #280.
   In main-design §7.5 and renderer-design §7.3 "the owners have not confirmed it yet" becomes this document.

## 4. What follows

1. **The order:** #379 and #380, §3.1–§3.4, request 5 (B6, B7, K15 and the rest of N14), the close of S8. At the close, look for
   missing parts once more, as in answers-05-s7-parts §2.
2. **The owners' desktop session** runs now, beside your work, on `d4da8db`:
   - the pages A/B with `--next-pages next` (§11 of the measure document). It also stands for answers-05-fcp §6.1, because the
     cold and warm starts open the projects window;
   - the same on #274 merged with that commit. #274 merges only if its pooled cold and warm keys are lower;
   - the terminal A/B on the full window.
   - No three-build gate: no `next-v*` build has been cut since 1.2.0.
3. **When the A/B passes and S8 is closed,** a pull request sets `DEFAULTS.next.project` to `next`. It does not wait for us.
   If a row is over +10 %, the flip stops and we decide.
4. **While you wait, prepare S9:** the memory hour of plan §3 has no script yet (tab churn and output for an hour, the working
   set, the listeners and timers at the end), and Rostyslav needs the list of parity in Ukrainian. `effect` 4.2.1 is still the
   newest on npm today, so there is no upgrade to ask about.
