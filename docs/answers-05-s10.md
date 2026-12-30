# Owners' answers: S10 as two drafts (#427, #428), 25.12.2026

Reviewed: #427 at `18db1b2` and #428 at `fb87999`, both on top of #417 (`000bb08`). `origin/main` = `689c49c`.

## 1. What is accepted

1. **Both drafts, as they are.** They stay drafts until §4.2. The CI of both heads is green (51707796628, 51720831052).
2. **The records are the answers of the legacy pages.** We made the 28 records of `test/fixtures/legacy-pages/` again from the legacy
   code, on another computer (Linux): not one byte differs. We did not make the records of the live windows again.
3. **The tests still notice a fault with the legacy pages gone.** On #428 we broke the new pages in seven places on purpose (the menu
   of a tab twice, a layout twice, the zoom keys, Shift+Enter in the terminal, a pasted text): all seven are red.
4. **The unit and domain tests** have the same nine failures on Linux before and after the removal. None comes from S10.
5. **No weakening found.** The baselines `test/transcripts/main/*.jsonl` are untouched, there is no new `.skip` or `.only`, and nothing in
   `main/`, `plugins/` or `renderer/` still needs one of the five channels of D-070.
6. **The list "Held by nothing"** (§5 of #428) is accepted. Point 2 of it changes by §3.2 below.

## 2. The ten questions of #427

1. **`theme.js`, `i18n.js`, `icons.js`:** yes, they stay until the plugins' own windows move.
2. **The start of main after S10:** yes, against 1.3.0, each build on its own pages. S10 itself is not timed: it only removes code, so the
   trace of the modules is enough. The limit for later work belongs to the plan after 05. The comparison with 1.1.1 ends.
3. **Invalid data (§3.12):** yes, decided from the journals of 1.3.0, in an entry of its own. It does not hold S10.
4. **The key `pages` and the switch `--pages`:** yes, one line in the journal and no message window.
5. **`@xterm/xterm`, `addon-fit`, `addon-webgl`:** yes, in a pull request of their own after S10, and this is our consent. What the build of
   the pages imports moves to `devDependencies`; what nothing imports is deleted. The packages of the daemon stay. The check is on the
   built installer: these three are not in it, and the terminal works.
6. **The texts of the plugins' parts:** yes, a pull request of its own after the removal, still in 05.
7. **The import of the old settings (`storage:legacy`):** it stays as long as `release-stable.yml` tests an update from 1.2.0 or older
   (`--from`). Taking it out is our decision, not a cleanup.
8. **The hash of the Russian texts:** drop it in #428. `ru.json` does not change in S10, and after it the file is a source like the other
   dictionaries. The check that every key has a Russian text stays.
9. **The title `Kermach — Projects` for 0.1 s:** fix it in #428, not in #417. `projects.html` gets the title `Kermach`, as `project.html` has
   it. No entry in the register.
10. **The repeat of #280 for the phase `upgrade`:** yes, by the same rule: only when `main.log` says that the storage was not read, three
    starts at most. Any other red stays red.

## 3. The five questions of #428

1. **D-069 and D-070:** accepted as written.
2. **The 100 ms from the window to its first paint stays.** An empty window is the fault that a person saw, so the limit must not go with
   the comparison. When the start is measured again (§2.2), both sides show their windows (`--show`), and a median of
   `fp_ms − window_ms` over 100 ms on the new build stops the release. Until then `test/smoke/first-picture.cjs` holds it.
3. **A tree without the built pages:** the start refuses, in a working tree only: one line in the console that names the command
   (`pnpm run build`), and an exit code other than 0. A packaged app has no such check.
4. **The numbers of the legacy pages** come with our measurement (§6), in the measure document on `main`.
5. **The release notes** of the version with S10 say that the way back is gone: yes.

## 4. The order

1. **Until the tag `v1.3.0` nothing but documents and fixes for 1.3.0 is merged into `main`.** 1.3.0 is built from `main`, and we measure
   the code of `000bb08`. Any other code there would ship unmeasured and without a word in the notes. This holds for the branch `improve/board`
   (the search and the new keys of the board) too: it waits for the tag.
2. **#427 and #428 are merged when we say so,** after 1.3.0 is published and used. Until then a person needs the way back.
3. **The `macos` branch** changes five of the removed files and adds its Conversation view beside them. Its merge onto the new pages is
   planned after 05 (plan §8). We tell the owner of that line before S10 is merged.

## 5. How long the records live

They prove the removal. They are not a rule for the look of the program from then on.

- **The unit records** (`legacy-pages/`) stay as plain expected values. The audit after S10 decides about each.
- **The records of the live windows** (`legacy-smoke/`) go when the redesign of their window starts. Nobody edits a drawing by hand to keep
  an old look.

## 6. The measurement of 1.3.0 is shorter

This changes answers-05-s9 §3.2 and §3.5 and §11 of the measure document, for 1.3.0. The full measurement takes about 4 hours of our desktop;
this one takes about half an hour.

1. **The pages A/B:** one sitting (sitting 1, both windows new), so 9 values a side instead of 18. A row stops only over +50 %, and that shows
   in 9 values. The empty window over 100 ms stops as before.
2. **The terminal A/B:** one block a side (sitting 0), 3 starts of each kind. The limit is +50 % here too.
3. **`sum` does not pass a run with so few values,** and that is right. We read the raw rows and write the medians and the ranges into the
   measure document by hand, with the legacy numbers. The scripts do not change.
4. **The start of main against 1.2.0 (+3 %) is not timed.** That measure holds main on the legacy pages, and nobody sees those in 1.3.0; what a
   person waits for is in the pages A/B. The trace in #417 stands for it: 2 modules more for the Projects window and 7 for the project
   window, each at most 0.9 ms.
5. **The memory hour** stays an hour, because it looks for a leak. It is no measure of speed, so it does not need our desktop: the executor runs
   it on the laptop, on the build of `000bb08`, hidden, and gives the result file in #417.
6. **What this trades:** a loss of a few percent will not be seen before 1.3.0 ships. That is what §3 of answers-05-s9 already accepts.
