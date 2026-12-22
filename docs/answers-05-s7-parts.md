# Owners' answers: what S7 still lacks (#316–#334), 22.12.2026

Reviewed on `origin/main` = `943d78b` (the merge of #333; its main run 51061877952 is green). Open: #334 (green) and the
draft #274.

## 1. What is accepted

1. **The report entries of #332.** The merges, run ids, attempts and failed jobs match GitHub, and the English and
   Ukrainian texts say the same.
2. **The weakening check, `d8e5887..943d78b`, is clean.**
   - No `.skip` or `.only`, no deleted file. Nothing changed under `main/`, `daemon/`, `contract/` or `plugins/`.
   - `test/transcripts/main`, `moved.json`, `folded.json` and `quarantine.json` are untouched.
   - In `divergences.json` the 294 old entries are the same. The 42 new ones are all `"pages": "next"` (D-036, D-037,
     D-047).
3. **The comparison rule of #322: yes.** `term:write` of a window on its new page is compared per terminal.
   - Why: the daemon's half of the same sessions has been compared per terminal since S3 (main-design §7.5), and two
     terminals that answer by themselves have no order between them.
   - What it gives up, as the report says: the order of `term:write` between two tabs of one window, on the new page only.
   - Record it as the owners' decision of 22.12 in the report and in renderer-design §7.3. Add it to the row of main-design
     §7.5, and to the head of `meaning.cjs`, which still says that the order in a window is compared per channel.
4. **#330.** The check meant one launch, and now it counts launches.
5. **#333,** with its decision that a list that brings nothing new calls no watcher. `docs/plugins-api.md` already
   promises exactly that: `onTerminals` runs "when the terminal list changes".
6. **#334: P40 closes.** The five lines of a user plugin wait for S8, held by the test that names them.
   `S7_PARTS_NOT_DONE` is the right list, but it lacks the eight parts of section 2.
7. **#328 and #331,** the two dependency pull requests, did what was asked.

## 2. Eight more parts are not on the new project page

#334 names one missing part, "Colour and icon" of a page tab (P17). We found eight more.

**How they were lost.** Each was left to a later request, in a pull request body or a comment. That request merged without
it. The row had already left `S7_NOT_DONE`, because one test with its number is enough for that. We accepted those merges
without reading them line by line, so we missed the parts too.

**How we looked.** We read the "not here" lines of #240–#334. Then we compared the two pages: their classes, ids, texts,
style rules, listeners and calls of main. All of it is read in the code at `943d78b`, not seen in a window. The styles, ids
and classes of the projects window have no gap.

| # | Part | Legacy page | New page today | Left in |
|---|---|---|---|---|
| 1 | **A press or the focus inside a page tab makes its part of the layout the focused one** (P34) | `project-page.js:723-724`: `mousedown` and `focusin` on `#panes` | only the panes of terminals listen (`frame.ts:1808`); `pages.ts:12` says so | #271 |
| 2 | **The styles of the browser's bar and view, and of a divider being dragged** (B1, P34) | `index.html:124-136` and `:153-156`, 16 rules | in no sheet. Without them the bar is not a row, the `<webview>` does not fill the tab, and a site does not ignore the mouse while a divider is dragged | the css test: "S7 brings the rest" |
| 3 | **A new tab in a layout starts with the size of the focused part** (P29, P34) | `size()`, `:552-563` | `measureNow` (`create.ts:50`) measures the whole area, for `host.openTab` too (`places.ts:186`). The first list sends the whole area as well (`frame.ts:854`) | #260, to request 9 |
| 4 | **An agent's tab that a plugin shows goes beside the page, not in its place** (P34, t398) | `:2390`, `place()` `:605-622` | `placed(…, beside)` is ready and tested (`layout.ts:215`), but nothing passes `beside` | #260, to request 16 |
| 5 | **A preset keeps whether "Files" is open, and opens or closes it** (P34) | `:1874-1880`, `:1913` | only the width is set (`frame.ts:1399`), and a preset saved here always says `open: false` (`layout-view.ts:459`) | #260, to request 15 |
| 6 | **The header of each terminal in a layout:** the colour dot, the name, the state (`.phead`, D-9) | `:902-913` | not there; the 48 px for it stay empty (`ui-kermach-project.css:149`) | #261, to request 11 |
| 7 | **The weaker mark of the tabs seen in other parts** (`.vis`), in the list and the strip (P14) | `:871`, `index.html:123` | no class and no rule; the css test leaves it out as "later" | #261, to request 11 |
| 8 | **The icon on the buttons of an empty part** (P34) | `:674` | the name only (`layout-view.ts:383`) | #260, to request 6 |

- **Part 1 closes the wrong tab.** A document stands beside a terminal in a layout. The person clicks into the document
  and presses Ctrl+Shift+W. The focused part is still the terminal's, so the terminal closes, and a plain shell closes
  without a question.
- **Part 3 starts a program at the wrong width.** It gets the width of the whole area and is made narrower at once, while
  it writes its first lines. #231 shows what that can do to the screen.
- **Nobody meets these yet,** unless they switch the page on by hand: the new project page is not the default in any
  channel.

## 3. What to do

1. **Put the eight into `S7_PARTS_NOT_DONE`,** and their words into the cells, in #334 or right after it.
   - A row may have more than one part.
   - B1 is a row of S8, so the test of point 4 holds the browser's styles instead of the list.
2. **Build all nine in S7,** red first, parts 1 and 2 before the others. How they are grouped into pull requests is yours.
3. **Part 1 also gets a live check** in `test/smoke/project-next.cjs`: "2 columns", a terminal and a page tab, a real press
   in the page. Its part has the focus, and Ctrl+Shift+W closes the page and not the terminal. A press in a site reaches
   the window only as `focusin`, so both events are needed.
4. **The styles get the test of the projects page** (`renderer-projects-css.test.mts`): every rule of the `<style>` of
   `index.html` is in the sheets of the new page, in its order. Today 17 of the 112 are missing: the 16 of part 2, and
   `.vis`.
5. **From now on, what a request leaves to another one goes into the list in the same pull request.** A "not here" in the
   body is not enough.
6. **When S7 closes, no Test cell promises a request of S7.** These still do: S7, P11, P13, P14, P17, P18, P20, P23, P28,
   P34, P39 and the row of `host.pages`. P35 still calls the write on `beforeunload` not done, and #260 did it. Each gets
   the test that proves it, or its part goes into the list.

The twins cannot see any of this, because no session has a layout. We do not ask for a new session.

## 4. The register

Two wanted differences have no row yet:

- **D-056:** the new page asks for `term:attach` of all the tabs of a list at once, the legacy page one after another. This
  is why #322 needed its rule. A unit test carries the mark: the second tab asks while the first has no answer. It is green
  today, so the row says that it was not red first.
- **D-057:** the watchers of the plugins are called for a change, not after every redraw (#326, #333). The row names the
  cases that stay silent, from the report's list for #326. The mark goes on the test of #333, "a list with the same
  background tells nobody". renderer-design §6.1 still says "after each render, as the legacy page does".

## 5. Small items, in one pull request of tests and docs

1. **X4 of `renderer-terminal-keys.test.mts`** went over 5000 ms twice on the laptop (#312), and the file takes about 4.6 s
   even alone. Split the test by platform and selection into four. No press is dropped and no limit is raised.
2. **`limits-poll.test.mts:139`,** EPERM in the cleanup, was seen a second time (#322's body; #320). Give that `rmSync`
   `maxRetries` and `retryDelay`, as in `api-key-kill.test.mts:61`. The report does not name #320 yet.
3. **`renderer-inventory.test.mts`** is the only test that imports from `vitest`. Import from `vite-plus/test`, and the new
   line of vite-plus in the unit output goes.
4. **renderer-design §7.2** names only `project-three-tabs` for `projects:next,project:next`. `agents` runs there too.
5. **The checklist at the top of both reports** is of 17.12 and says that the new project window is an empty frame. Bring it
   up to date when S7 closes. Rostyslav reads the Ukrainian one.

## 6. What follows

1. **The order:** #334, the nine parts, the twin of `crooked-ipc`, the close of S7, then S8. S8 starts without waiting for
   us. The flip of the project window in channel next waits for #280 and the A/B, as before.
2. **The owners' desktop session** (answers-05-fcp §6) can run now. #286 is in, #274 merges onto main without a conflict,
   and `perf-gate.cjs` runs every side on one Electron, so 45.8.2 needs nothing extra.
