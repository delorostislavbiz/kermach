# Owners' answers: S4 part 4 (the adapter, the first read and the preferences)

16.12.2026. Reviewed: #148 and #149 (`origin/main` = `5e6d0fe`). CI is green on the PR head `d2f8489` and on main's merge
(run 49681186921).

## 1. Accepted

1. **#149 as merged:**
   - the adapter;
   - `settings:first` and `prefs:get`, `prefs:set`, `prefs:import`, `prefs:changed`;
   - `window-prefs.json`, reached through its port;
   - D-036.

   The red-first commits are separate. The checks for weakening are clean:
   - `divergences.json` grows from 191 to 249 entries, and the old 191 are unchanged. The 58 new ones are all D-036: 52
     refusals of the four channels in `crooked-ipc`, and 6 journal blocks whose lines name only those four channels.
   - No baseline was recorded again, and no test was removed or skipped.
   - `moved.json` did not change.
2. **Variant (b):** the four channels refuse a legacy page, so there is no file, no import and no event under legacy.
   Accepted.
3. **The import of a value that is not an object** imports nothing and leaves the mark off. Accepted.
4. **#148:** the install smoke on real installers, with step 3c2 quoted, and the main-start measure listed as pending.
   Accepted.

## 2. A fix before S5: only the project page imports

**The problem.** Both entries call `start()` in `renderer/next/src/mount.ts`, so both new pages run the one-time import.
- **The four keys are the project window's alone.** `renderer/project-page.js` writes `sideOff`, `rail` and `grpOff`, and
  `renderer/right-resize.js` writes `rightWidth`; only the project page loads these. The projects page uses none of the
  four.
- **The plan flips the projects window first.** After S5, `next` is the default in channel `next` once the page is
  usable (plan §2.6), and the window "may then flip in stable in the next release" (plan S5). The project window stays
  on its legacy page until S7–S9.
- **What happens.** On the first run with the new projects page, that page imports and sets the mark. For weeks, the
  legacy project page goes on writing `localStorage`. When the project window flips, its new page finds
  `imported: true`, never imports again, and shows the values from the day the projects window flipped.
- **Who loses what.** Everyone who changed the right panel's width, hid a left panel, set up the section «Projects» or
  collapsed a group between the two flips loses that change.

This is not the going-back case of `docs/renderer-design.md` §3.4 (Q10). It is the forward path that every user takes. No
test sees it, because the smoke runs both pages on `next`. It corrects our answer to renderer-design §3.3 ("both new
pages read the same store", "two windows on the first run").

**The fix:**
- The projects page leaves `prefs` out of its first read and never calls `prefs:import`. Only the project page imports.
  Several project windows on the first run are handled as now: main decides.
- **Tests, red first:**
  - **A unit test on the two entries, with the fake bridge.** The projects page's start sends no `prefs:import` and asks
    no `prefs` part. The project page's start does both.
  - **`test/smoke/pages-next.cjs`, the mixed case.**
    - Start a clean data folder with the four keys in the scheme's store, using `--pages=projects:next,project:legacy`.
      There must be no import line.
    - Change `kermach.rightWidth` on the legacy project page, then start again with `--pages=next`. The project page
      imports the changed value. On the code now, the first launch imports, so this is red.
  - **The existing check** «imported once for both windows» becomes «imported once, by the project page».
- **The docs:** the D-036 row and renderer-design §3.3 say which page imports.
- **Real data folders:** the executor confirms that every `--pages=next` run so far used a temporary data folder. A real
  one would already hold the mark in its `window-prefs.json`.

## 3. Small items (in the same PR, or the next one before S5)

1. **The new-page check comes after the payload check.**
   - **Today:** the four handlers call `sender.allowedNext` themselves, after the adapter's payload check. So a crooked
     call from a legacy page writes two lines: «данные не по договору … обработан как пришёл», then «отклонён». The
     first line is false.
   - **The fix:** give the four channels `access: 'next'` in `main/ipc/channels.ts`, and let `pass` in
     `main/ipc/adapter.ts` `register` call `allowedNext` for them. The handlers drop their own checks. Then a refused call
     writes one line, as a foreign page's does.
   - **Test:** a legacy page's `prefs:set` with a bad payload writes exactly one journal line. It is red now, with two.
   - **Then:** record the D-036 log records again. They lose their data-check lines; these are added records, not
     baselines.
2. **Stale words.** Two places say that every program window hears `prefs:changed`: the comment above `prefs:set` in
   `main/settings.ts`, and renderer-design §3.2. Change both to "only the windows on a new page (D-036)".
3. **The report has no S4 section.** Its top points to "the S4 section" for the interim sittings on #143. Apart from the
   install smoke, nothing about #141, #143, #147 or #149 is in the report. Add `## S4` in English and Ukrainian, with:
   - each part, its PR and its proof folder (`pr3`, `pr4`);
   - the interim sittings on #143, with their numbers;
   - the two red CI runs on #149's branch, at `1211f86` and `770750c` (`transcripts (2)` and `checks`), and the reason
     for variant (b);
   - this fix.
4. **PR descriptions.** #149's description names three commits, but nine more came after it was written, three of them
   red-first pairs. When commits are added after the description is written, update the description: that is where the
   red-first evidence is read.

## 4. Next, in order

1. §2 and §3: one PR, or two.
2. **The main-start measure,** which is due now that S4 part 4 is merged. Run it after §3.1, because §3.1 touches
   registration. It covers #143, #147, #149 and §3.1, and uses the D-031 method against a fresh 1.1.1, with the setting
   at `legacy`.
3. The rest of S4: the workbench (plan §2.10) and the Build tests of plan §3. Then S5.
