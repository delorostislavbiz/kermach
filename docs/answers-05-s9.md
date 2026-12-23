# Owners' answers: S8 is closed, and what comes before S9 (#383, #386, #394–#402), 23.12.2026

Reviewed on `origin/main` = `f99b729` (the merge of #402, documents only; the last run with code, 51317996235 on `01e694c`, is
green). Open: only the draft #274.

## 1. What is accepted

1. **S8 is closed on `01e694c`.** In the report's table of the merges after #384, every run id and colour matches GitHub. The
   English and Ukrainian sections name the same pull requests, runs and commits.
2. **The weakening check, `ef72fb8..f99b729`, is clean.** No deleted file, no `.skip` or `.only`, no workflow change. The baselines,
   `divergences.json`, `moved.json`, `folded.json` and `quarantine.json` are untouched, and so are `main/`, `daemon/`, `contract/`,
   `plugins/` and the legacy pages.
3. **#339.** The clock of #396 starts where the legacy page starts it. With the old clock put back, six tests are red.
4. **The drawn test.** We ran it ourselves, on Linux:
   - 3000 new runs of your steps found nothing;
   - 2500 runs with four kinds of step it does not have (a tab that comes dead or failed with the list, an "Error" tab, a preset, a
     lost link, this last one in 1000 of them) found one difference. After an "Error" tab, a new tab stands before it at once; on the
     legacy page it stands after it until the next list. The end is the same, so there is no row and nothing to do.

## 2. The four questions

1. **A refused `settings:get`: it stays as it is.** The window has its terminals, and the legacy one has none.
   - It gets a row, **D-061**, and a test. Today nothing holds it: we made the loader ignore a refusal, and no `renderer-*` unit test
     turned red.
2. **Ctrl released on a plain terminal: yes, the new behaviour.** Add the case to the row of D-060. The test has it already.
3. **The measure scripts and the home folder: no change.** The numbers must compare with 1.2.0. We close our own agents for the
   sittings.
4. **The browser's tag that never answers: it stays as it is.** It gets a row, **D-062**. `renderer-plugins-clock.test.mts` has the test
   (1 s after the list).

## 3. Speed: we measure less often, and only a very big loss stops us

**This replaces the +10 % limit of plan §4 for the new pages, the A/B condition of answers-05-s8 §4.3, and the 100 ms stop of
answers-05-s5 §7.** Optimizing is not a goal of 05, and waiting for measurements has cost us more than the numbers did. In the UI the
real risk is lost behaviour: two searches found nine missing parts each, while the worst speed row so far is +13.5 %.

1. **Channel next: no speed gate.** The flip of the project window merges on green CI, now. `--pages=legacy` and the setting `pages` lead
   back, and no `next-v*` build has been cut since 11.12, so nobody gets it before we cut one.
2. **Stable: one measurement for each flip, on the build that ships.** A row stops the flip only when the new page is more than **50 %**
   worse than the legacy one. The same limit holds for the pages A/B and the terminal A/B.
3. **From +10 % to +50 %: written down, not fixed.** Such a row goes into one issue with the label `after-05`, with both numbers. Nobody
   optimizes it in 05.
4. **The gap has no stop of its own.** The key is the later of `window_ms` and `fcp_ms`, so it counts the empty window already. It is
   still printed.
5. **What does not change,** because it is not optimizing:
   - **the memory hour:** the end within +10 % of minute 10, listeners and timers back to their start. Growth is a leak, and a leak is
     a bug;
   - **main's start:** within +3 % of 1.2.0, measured on the flip build only, and a trace for a pull request that touches it.
6. **Before S10 the numbers of the legacy pages are kept** in the measure document. After S10 there is no legacy page to compare with, and
   "optimize later" needs that baseline.
7. **What this trades:** until after 05 a window may open later than today. At the limit that is about 170 ms on our desktop and about
   twice that on the laptop. What we have measured is about 40 ms.

## 4. What the owners do

1. **An early look at the project window, when convenient:** the pages A/B with `--next-pages next` on `01e694c` or later (§11 of the
   measure document), about 45 minutes. This window has never been measured. Nothing waits for it.
2. **Not now:** the A/B of #274, and the terminal A/B on the full window. The terminal is measured on the stable flip build.
3. **#274 is an optimization.** It stays a draft with the label `after-05`.
4. **After the flip we cut a `next-v*` build,** and Rostyslav and we use the new windows every day. That finds lost behaviour, and no
   measurement does.

## 5. What to do now

1. **The flip of the project window in channel next:** `DEFAULTS.next.project = 'next'`, its tests, and the trace of main's start. It
   merges when green.
2. **The limits of §3** in `perf-gate.cjs --ab pages` and `perf-term-sum.cjs --ab pages`: +50 % stops, a row over +10 % is named, the gap is
   printed only. The words of plan §4 and §7 and of `main/pages.ts` follow. One small pull request.
3. **D-061, D-062 and the words of D-060** (§2), with the test of D-061.
4. **The list of parity for Rostyslav, in Ukrainian,** `docs/migration-05-parity.uk.md`. He reads no code and no English.
   - By window, in plain words: what the person can do, and that it works as before.
   - Apart, and first: what a person will notice is different, from the register (D-032 to D-062). He says yes or no to each.
   - The row ids stand at the end of a line, for us.
5. **Stale words:** the report's item «The adapter» still "waits for S8", so tick it or say what is missing. `renderer-inventory.md`
   still says "S8 not closed yet".
6. **The stable flips (S9)** wait for Rostyslav's answer to that list, for the use of the `next-v*` build, and for §3.2.
