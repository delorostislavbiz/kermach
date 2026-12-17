# Renderer inventory (Migration 05, step 6.3)

Read-only inventory of the two windows of the app's own renderer, for the parity list of `docs/answers-05-outline.md` §4.3 and the Mac line of §5.5. It lists every visible behaviour with its t-number, the `window.kermach` calls, the keys and menus, the `localStorage` keys and sync reads, the plugin host API in use, and the test that covers each item. Nothing was changed and nothing was run.

- **Taken on:** `main` at `9d5852fd3c723f2dd724281c34ed9f9908a6fbee` (merge of PR #119, 15.12.2026). The `macos` section is taken from `origin/macos` at `38c9faf`, against the merge base `c76abc0`.
- **Code read:** `renderer/*.js`, `renderer/index.html`, `renderer/projects.html`, and `plugins/browser/window.js` (the browser's window part, loaded by `index.html:215`). The `.css` files were not read, except where a script names a rule.
- **How it was searched:** `git` and `grep` only, inside this worktree (no `node_modules`, no `test/golden/**/data`). The t-numbers are the ones written in code comments (`grep -E '\bt[0-9]{2,4}\b'`); `FUNCTIONS.md` has almost none (2 lines), so it was used for names only. Calls of `window.kermach` were found by the aliases `t`, `window.kermach`, `bridge`, `up` and `bridgeIcons`; the kind and the channel of each member come from the table `BRIDGE` in `contract/bridge.ts`. Tests were found by searching `test/` (outside the data folders) for the t-number, for the element ids and for the file names of the renderer.
- **Not done:** the CSS was not inventoried (a behaviour that lives only in CSS, such as the blinking of a state dot, is named only when a script's comment names it). The plugins' own window parts (`plugins/*/window.js` other than the browser's) were not read: they are outside 05 (`answers-05-outline.md` §3.1) and reach the page only through the host of section 8. Texts were not compared with the dictionaries. Tray and application menus are in `main/`, not in the renderer: the renderer has no menu of its own that the system draws, and its context menus are all `Dialogs.menu` (section 7.2).
- **A t-number is the number in the comment, not a promise that it is the only one.** A behaviour changed by several cards lists all numbers found on its code. A row with `-` has no t-number in the code; it is then named by what it does. The "D-" and "d" numbers (divergence and decision records) are written as found.

## 0. How to read the tables

Every behaviour table has the columns `ID | Behaviour | t-numbers | Code | Test`. `Code` is `file:line` in the snapshot. `Test` is a test id of the list below plus what it checks, or `none`.

**No test drives the renderer's clicks.** The only checks that read the page's DOM are three golden/smoke scripts that use a hidden window and read a few ids. Everything else is read by a person. This is the main fact for the parity list: for almost every row, parity means a person looks, or a new test is written.

| Test id | File | What it touches in the renderer |
|---|---|---|
| T1 | `test/golden/ported/t1315-moved/ui.js` (run by `ported.cjs`) | Both windows open hidden. Reads the Projects window row `.row[data-id]`, the project window plugin row `#plugin-roadmap` and its `.on` class, the `localStorage` keys `kermach.moved`, `kermach.roadmapTab`, `terminalus.*`. Asserts no warnings or errors in the windows' console, no window shown, no error dialog. |
| T2 | `test/golden/ported/t-warm-tab/win.js` | Projects window: click on `.row[data-id]` opens the project. Project window: waits for `#addCodex`, reads `#tabs .tab[data-sid]`, right-click on a tab, reads `.dlg-menu .item` ids and texts, clicks one (the warm-up item). Asserts no console warnings or errors, no window shown. Skipped on the GitHub runner (the window is narrower). |
| T3 | `test/golden/ported/t1216-launch/quit.js` | Opens and closes the Projects window; reads only main's journal (no DOM). Covers the exit and relaunch of the app, not the page. |
| T4 | `test/smoke/app-smoke.cjs` | Waits until a window has loaded (page file name only), no window visible, no error dialog. A shell tab is made through the daemon client, not through the page. Since S5 PR 7 it also runs with `--pages=projects:next,project:legacy` and checks which page the projects window loaded. |
| T5 | `test/smoke/listeners.cjs` | Opens and closes the Projects window, the Dashboard, the Tasks window, the Automations window and a project window with three shell tabs, several times; counts listeners and timers in main. For the project window it also counts one `term:changed` delivery per daemon `updated`. It does not read the DOM. Since S5 PR 7 it also runs with `--pages=projects:next,project:legacy`. |
| T6 | `test/smoke/plugins-pre04.cjs` | Project window with two user plugins: reads `#bottom [data-plugin]` (the `show` lines of the Worker host). |
| T7 | `test/smoke/theme-moved.cjs` | Runs the copy block cut out of `renderer/theme.js`, and `shared/moved.ts` of the new pages, on 300 random key sets. |
| T8 | `test/unit/i18n-keys.test.mts` | Every literal `I18n.t` / `I18n.n` key and every `data-i18n*` attribute in `renderer/` exists in the English and Ukrainian dictionaries (a ratchet file, `i18n-missing.json`). `renderer/next/` is covered, its build `renderer/dist/` is left out (#161). Keys built at run time are out of scope. Applies to every row that has a text; it is not repeated below. |
| T9 | `test/unit/plugin-contract.test.mts` | `renderer/plugin-worker.js` run in a `vm`: the host keys of a user plugin and the Worker message tags; also that the tags `project-page.js` (`loadOwn`) reads and sends are those of `contract/plugin.ts`. |
| T10 | `test/unit/plugins-no-bridge.test.mts` | Static: the code of `plugins/**` (the browser's `window.js` among it) never reads `window.kermach` or `window.terminalus`. |
| T11 | `test/unit/preload-bridge.test.mts` | Each member of the table `BRIDGE` calls the channel of its row, with its arguments in order, and the built preload requires nothing but `electron`. This covers the member, not the renderer's call site. |
| T12 | `test/unit/page-log.test.mts` | The limit of `term:log` (the main side of `t.log`, D-022). |
| T13 | `test/unit/infra/keep-cursor.test.mts`, `test/unit/infra/screen.test.mts` | The daemon's copy of the cursor and height rules (t465, t1181, t1851). The renderer's own copy in `terminal.js` is not run by any test. |
| T14 | `test/domain/warm.test.mts`, `test/golden/scenarios/warm*.test.mts`, `test/unit/core/input-box.test.mts` | The daemon side of the cache warm-up and of the agent's input line (t2029, t2046, t1474). The window's drawing of them is not run. |

`ported/*` scripts that carry t-numbers of the renderer (`t1181-resize`, `t465`, `t58-links`, `t82-clear`, `t85-daemon`, `t333-title`, `t334-states`) test the daemon or main. They never load a renderer file; they are not listed as tests of the rows. `test/golden/ported/t58-links/` has no script, only `fake-claude.py`, used by T1.

## 1. Pages and files of each window

| File | Project window (`index.html`) | Projects window (`projects.html`) | Role |
|---|---|---|---|
| `theme.js`, `i18n.js`, `icons.js`, `states.js`, `keys.js`, `dialogs.js` | yes | yes | Shared layer (section 2). |
| `agent-logos.js` | no | yes | Agent icons of the rows. |
| `paste-safe.js`, `terminal.js`, `right-resize.js`, `layout.js` | yes | no | Terminal and window layout. |
| `plugins/browser/window.js` | yes (`index.html:215`, a fixed tag) | no | The site tabs (section 9). |
| `project-page.js` | yes | no | The page logic (2815 lines). |
| `projects-page.js` | no | yes | The page logic (1357 lines). |
| `plugin-worker.js` | loaded as a `blob:` Worker by `project-page.js` | no | Host of a user plugin (section 8.3). |
| `xterm`, `addon-fit`, `addon-webgl`, `addon-unicode11` | yes (`index.html:209-212`, from `node_modules`) | no | The terminal. |
| `*.css` (`theme.css`, `ui.css`, `ui-kermach*.css`, `ui-deck.css`, `ui-glass.css`, `ui-studio.css`) | linked from both pages | | Not read. |

Both pages: no `type="module"`, plain `<script src>` tags, one inline `<style>` each, a `Content-Security-Policy` meta tag (`index.html:5`: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'none'`; `projects.html:5`: the same without `worker-src` and `connect-src`). The project window is opened on the scheme `kermach-app://app` (t1404, `main/project-window.ts:158`; its `localStorage` is a new origin, carried over once from `file://` by t1409, section 7.3). The Projects window is loaded with `loadFile` from `file://` (`main/projects-window.ts:795`), so its `localStorage` is that of `file://`.

## 2. The shared layer (both windows)

These files are loaded by both pages. Parity here is needed once, not twice.

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| S1 | Window theme: before the first paint it reads `settings.look()` (a sync read) and sets the colours as CSS variables on `<html>`, plus `data-ui` (interface theme: kermach, termius, studio, deck, glass) and `data-mode` (light or dark). It re-reads on every `settings:changed`; `null` means the plugin is off and the page keeps `theme.css` (Termius Dark). It pauses endless animations while the window is hidden (class `k-hidden`). Public API `window.Theme`: `color`, `ui`, `mode`, `onChange`, xterm theme. | t257, t185, t651, t506, t1582, t654, t753 | `renderer/theme.js:28-122` | new page: `renderer-look.test.mts` (the same `<html>` as `theme.js` on every look and change), `renderer-globals.test.mts` (`window.Theme`), `pages-look.cjs` (the first visible frame, a change of the theme, `k-hidden`) |
| S2 | One-time copy of `localStorage` keys `terminalus.*` to `kermach.*` (the old keys stay), guarded by the key `kermach.moved`. | t1307, t1315, D-001 | `renderer/theme.js:8-25` | T7 (both copies: the legacy block and `shared/moved.ts`), T1 (the mark and a closed tab that must not return), `renderer-shared.test.mts` |
| S3 | Window language: the dictionary comes from `settings.dict()` (a sync read) before the first paint; `data-i18n`, `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-aria-label` are translated by the file; `I18n.t(key, ru, vars)`, `I18n.n` (plural by `Intl.PluralRules`, `I18n.form`), `I18n.onChange`. Without a dictionary the Russian text in the call is shown. Text drawn by JS is redrawn by each page's `onChange` handler. | t258, t184, t287, t328 | `renderer/i18n.js:1-100` | T8 (keys exist in en and uk); main's part: `i18n-ru.test.mts` (the Russian texts of the projects window and the shared layer equal `ru.json`), `page-answers.test.mts` and `pages-next.cjs` (the dictionary of `settings:first`, D-037) (#161); new page: `renderer-shared.test.mts`, `renderer-globals.test.mts` (`window.I18n`), `pages-look.cjs` (the first visible frame, the title, a change of the language) |
| S4 | Icons: `window.Icons` (`svg`, `tilePNG`, `projectArt`, `PALETTE`, `DEFAULT_COLOR`, `cleanSvg`, own icons `setOwn`, `ownList`). Own svg tab icons are read once with the sync `tabIcons.list()` before the first render; a change in any window fires `tabIcons:changed`, and the page dispatches the DOM event `kermach-icons`, which both pages and the Settings dialog listen to. | t2117 | `renderer/icons.js:420-430` | new page: `renderer-icons.test.mts` (data, markup, `cleanSvg` and own icons equal `icons.js`; the picture that cannot be read, t1659), `renderer-globals.test.mts` (`window.Icons`), `pages-look.cjs` (`kermach-icons`); `tilePNG`: none |
| S5 | The five terminal states table (colour, icon, words in one and many forms, order that puts "waits for the person" first). Dots: working is green with a ring, needs an answer is orange and pulses, done and exited are an empty grey circle, error and no connection are red. | t13, t662, t27 | `renderer/states.js:1-56` | new page: `renderer-look.test.mts` (the table equals `states.js`); the daemon codes: T14 in part |
| S6 | Key predicates (`Keys.mac`, `mod`, `zoom`, `tab`, `clip`, `tabCmd`, `project`); the platform comes from `navigator.platform`. Table of keys: section 7.1. | t228, t739, t2073 | `renderer/keys.js:1-74` | `mac`, `mod`, `zoom` on the new page: `renderer-shared.test.mts` (equal to `keys.js`); the rest: none (a check on Windows in the closed repo, `spikes\t222-mac`, is not in this repository), moved from S5 to S6 and S7 on 16.12.2026: the Projects window has no tabs and no terminal |
| S7 | `Dialogs.menu(x, y, items)`: the one context menu of the app. Items: `{id, label, icon, kbd, disabled, danger}`, a `{head}` group label (not selectable, a click on it does not close), `'-'` as a separator; Esc and a click outside close it; returns the chosen id or `null`. | t666, t2081, t2143 | `renderer/dialogs.js:279-326` | T2 (reads `.dlg-menu .item` of the tab menu and clicks one); new page: `renderer-dialogs.test.mts`, `dialogs-next.cjs` (the place, real presses) |
| S8 | `modal()`: the frame of every dialog (`.dlg-back`, Esc, a click on the cross). `imageFromFile`: a picture file is size-checked before reading (20 MB) and shrunk to a 128-point icon. | t1678, D-680 | `renderer/dialogs.js:327-407` | new page: `renderer-dialogs.test.mts` (the keys, the focus, one at a time, the limit of 20 MB), `dialogs-next.cjs` (a png and an svg read for real, D-039) |
| S9 | "Colour, icon and name" dialog (`Dialogs.colorIcon`, and `Dialogs.rename` with an icon): 30 colours in three rows plus "Own colour", a check mark that contrasts with the colour, an icon grid with search, "My icons" and "Own icon..." (add and delete own svg), "Upload picture" for a project. | t484, t1662, t1678, t2117, t1212 | `renderer/dialogs.js:408-540` | new page: `renderer-dialogs.test.mts`, `dialogs-next.cjs` |
| S10 | `Dialogs.rename`: a name field (36 px, 2 px accent frame); an empty name is not accepted by "Done"; used for tabs, groups, layout presets, bookmarks. | t668, t1212 | `renderer/dialogs.js:541-567` | new page: `renderer-dialogs.test.mts`, `dialogs-next.cjs` |
| S11 | `Dialogs.confirm`: title, text, note, OK and Cancel, a `danger` OK button. | - | `renderer/dialogs.js:568-585` | new page: `renderer-dialogs.test.mts`, `dialogs-next.cjs` |
| S12 | `Dialogs.ctxWin`: "Context window" of a Claude tab: "Same as all", 400k, 1M, "Own..." (100k to 1M, in thousands); takes effect on the tab's restart. | t2081 | `renderer/dialogs.js:586-633` | none; moved from S5 to S7 on 16.12.2026: the Projects window has no tabs |
| S13 | Settings state of the page: `Dialogs.watch(t)` subscribes once, `onSettings(fn)` gives the current settings at once and on each `settings:changed`, `change(t, patch)` writes with `settings.set`. | t181 | `renderer/dialogs.js:634-669` | new page: `renderer-shared.test.mts` (`changeSettings`), `renderer-shell.test.mts` (the first read, the event, a component) |
| S14 | `Dialogs.zoomKeys`: Ctrl and plus, minus, 0 (Cmd on Mac) change the window zoom (`uiZoom`); in the project window the terminal font is divided by the zoom. | t228, t181 | `renderer/dialogs.js:670-690` | the steps on the new page: `renderer-shared.test.mts` (`zoomPatch`); the keys in the Projects window: `renderer-projects-search.test.mts`; the terminal font: none, moved from S5 to S6 and S7 on 16.12.2026 |
| S15 | Settings dialog, frame: 780 by 640, sections on the left, cards on the right, changes apply at once, no "Apply"; "Reset" gives 100 %, font 17, Markdown shift 0, sound on, copy on select on. Sections (`SECTIONS`, `dialogs.js:968`): Appearance, General, Plugins, Browser, Agents, API credits, Telegram. The version and the update check are in the dialog footer, not a section. | t669, D-19, t245, t1097 | `renderer/dialogs.js:963-1140` | new page: `renderer-settings.test.mts`, `settings-next.cjs` (beside the legacy window: the look, the places, the calls); the session `settings` on the new page, `test/transcripts/next/` (S5 PR 13b) |
| S16 | Settings, Appearance: one "Theme" list (layout themes, schemes of the Themes plugin, system look); window zoom; terminal font size (stepper); frame thickness (4, 6, 8 px) of the "Project frame" plugin. | t723, t181, t484 | `renderer/dialogs.js:807-860`, `:896-962` | new page: `renderer-settings.test.mts`, `settings-next.cjs` (beside the legacy window: the look, the places, the calls), D-042 |
| S17 | Settings, General: program language (Russian built in plus the languages of enabled plugins; turning that plugin off returns the language to Russian in the same call); sound; notifications; copy selection at once; sleep of a Claude tab (minutes or never, with a line when the daemon is too old, `term.sleepState`); folders for new projects and the "Inbox" (path field, "Choose...", the main process checks the path and the error is a line under the field). | t184, t1097, t1771, t1836, t1286 | `renderer/dialogs.js:862-900`, `:1098-1128`, `:1317-1330` | new page: `renderer-settings.test.mts`, `settings-next.cjs` (beside the legacy window: the look, the places, the calls), D-042 |
| S18 | Settings, Plugins: a switch per plugin (the project windows turn it on or off at once, no reload); the Browser's switch is added by this dialog; a user plugin is off until turned on, shows its permissions under the switch, and has a second checkbox for its main part; the Themes plugin has no switch. | t182, t188, t723, t855, t1384 | `renderer/dialogs.js:1143-1203` | new page: `renderer-settings.test.mts`, `settings-next.cjs` (beside the legacy window: the look, the places, the calls) (T9 covers the Worker side of a user plugin) |
| S19 | Settings, Browser: sizes of the "Mobile" and "Tablet" views, own sizes (name, width by height, delete, "Add"; at most 8 with the two); shown only while the Browser plugin is on; written with `plugin.call('browser', 'browser:views-set')`. | t207, t1146, t1226, t1241, t1678 | `renderer/dialogs.js:688-806` | new page: `renderer-settings.test.mts` (`S19:`), `settings-next.cjs` (beside the legacy window: the sizes, a refusal, own sizes up to the eighth, the calls with their arguments) |
| S20 | Settings, Agents: rows of agents found in the system with a switch (built-in ones fixed on), "Manage..." and "Connect an agent..." open the Agents dialog; the Codex hook line with "Check again" (`codexHook.status`, `recheck`). | t183, t1150, t407, t797 | `renderer/dialogs.js:1204-1316` | new page: `renderer-settings.test.mts` (`S20:`), `settings-next.cjs` (the switch, Manage, Connect an agent, the hook line and Check again: the painted window and the calls) |
| S21 | Agents dialog: the whole catalog, installed ones first, how to install (a PowerShell line, a macOS or Linux line, the agent's page; only fixed addresses are opened), copy command (`clipWrite`), open page (`openLink`). | t407, t1150 | `renderer/dialogs.js:1577-1696` | new page: `renderer-settings.test.mts` (`S21:`, the table equals the one of `dialogs.js`), `settings-next.cjs` (the window opened from Manage and Connect an agent: copy, the page of an agent, the row shown) |
| S22 | Settings, API credits: the key is saved with `apiKey.save` (the window sees only the masked form), checked with `apiKey.check`, a command that gives the key, a budget, a model; credit grants (amount, from which day, expiry) go through `plugin.call('credits', 'credits:grants')`. | t1356, t1357, t1521 | `renderer/dialogs.js:1332-1413` | `renderer-settings.test.mts`, `settings-next.cjs` |
| S23 | Settings, Telegram: token (`settings.set({telegramOp})`, masked after saving), found chat and owner, a code for the group (shown while there is no group and no owner). | t1496, t1527 | `renderer/dialogs.js:1415-1465` | `renderer-settings.test.mts`, `settings-next.cjs` |
| S24 | Settings footer: version from `settings.version()` (a sync read); "Check for update" only on a click: `update.check`, a download with a progress bar (`update.onProgress`), `update.install`, `update.open` for the release page; closing Settings cancels a running download and deletes the file unless an install is running. | t1264, t1623, t1648 | `renderer/dialogs.js:1467-1575` | `renderer-settings.test.mts` (red first), `settings-next.cjs` |
| S25 | "Stop everything" at the bottom of Settings (in the Kermach and Termius Dark looks): `app.stopAll`; the main process asks if an agent is busy; the old header button in the Projects window stays in the old looks. | t2153, t147 | `renderer/dialogs.js:118`, `:1556-1568` | `renderer-settings.test.mts`, `settings-next.cjs`, `pages-menu.cjs` (the button of the header) |
| S26 | Paste cleanup (`cleanPasteText`): ESC becomes a visible mark, other control characters are removed, all line breaks become LF. Used by the terminal paste, the file drop and the browser's paste of a page text. | t75, t39 | `renderer/paste-safe.js:1-21` | none; moved from S5 to S6 on 16.12.2026: `projects.html` does not load this file |

## 3. The project window (`index.html`, `project-page.js`, `terminal.js`, `layout.js`, `right-resize.js`)

The look with the new frame (header sections, groups in the left list, right-panel tabs, card header) is drawn only in the Kermach and Termius Dark interface themes (`frameOn`, `project-page.js:69`); the other themes show the older frame. Parity has to say which themes are kept.

### 3.1 Frame, header and panels

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| P1 | Own window buttons: minimise, maximise, close (`win.minimize`, `maximize`, `close`); on macOS they are native, on the left, and the own ones are hidden (class `mac`). | t233 | `project-page.js:20-24` | none |
| P2 | Header and project look: the project colour and picture in the title (`pColor`, `pIcon`, `pName`), the side header tile tinted with the colour, name and path (tooltip); repainted on `project:changed` and `kermach-icons`; the window's icon is made as a 256-pixel PNG (`tilePNG`) and sent with `project.setIcon`. | t655, t2117 | `project-page.js:27-46` | none |
| P3 | Hide and show the left panel (buttons `sideHide` and `sideShow`); the choice is kept per project in `localStorage` key `kermach.sideOff:<project path>`. Only in the two new looks. | t678 | `project-page.js:241-250` | none |
| P4 | Right click on the side header: one item "Turn on change history", only if the project can have a history (`projects.canHistory`); it opens the same question as the Projects window. | t1678, D-374, t1171 | `project-page.js:1359-1366`, `:1340-1357` | none |
| P5 | "Settings" row at the bottom of the left panel: opens `Dialogs.settings`. | t660 | `project-page.js:237-238` | none |
| P6 | Buttons "+ Claude", "+ Codex", "+ Shell" under the list click the same items of the "+" menu. | t677 | `project-page.js:239-240` | none |
| P7 | "Projects" section in the left panel: every project with a state dot (waiting, working, quiet) and the number of its tabs (a dash if it has no window); a click brings that project's window forward or opens it (`rail.open`); the list is refreshed on `projects:railChanged` and on window focus. The "..." menu: show (all, only pinned, only with an open window), height (by project count and at most half, full, collapsed to the heading), order (waiting first then recent, or as in the Projects window); a handle above the heading drags the height; a click on the heading collapses and expands; the settings are shared by all windows through `localStorage` key `kermach.rail` (old key `kermach.railOff` read once and removed) and synchronised by the `storage` event. | t2073, t2084, t2082 | `project-page.js:252-422` | none |
| P8 | Header sections of the new frame: "Projects" (`projects.window`), "Dashboard" (`plugin.call('dashboard','dashboard:open')`), "Tasks" and "Automations" (taken from the plugin rows in the hidden `#sideFoot`, with their counters and the dot of a new result; absent when the plugin is off), "Settings". | t2108, t2113, t252 | `project-page.js:1980-2030` | none |
| P9 | The right panel host `#right`: the tabs "Roadmap", "Files", "History", "Git" (one panel at a time, each tab clicks its plugin's row), "..." with the other plugin rows, "Expand" (class `rwide`) and "Close"; the "Panel" button above the terminal opens the last panel; the strip squeezes (padding 8 to 4 px, then ellipsis) when the panel is narrow, measured once per change of place or markup and on `fonts` and theme changes. The "N waiting" icon of the History row is copied to the "Panel" button and to the History tab. | t2108, t2113, t2120, t2130, t2136, t2143, t1117 | `project-page.js:2030-2160` | none |
| P10 | Width of the right panel: the left edge `#rightGrip` is dragged; the width is kept in `localStorage` key `kermach.rightWidth`; the default is not written (380 px in Kermach and Termius Dark, 350 in the others); the panel shrinks in a narrow window so that the tab keeps 400 px; the terminals refit on the change. | t347, t2143 | `renderer/right-resize.js:1-85` | none |
| P11 | The line above the terminal: a colour dot, the name, "· state" of the open tab; the "Layout: single" button and the "..." button (the tab menu, same as a right click). | D-9, t2108 | `project-page.js:2194-2205`, `:2166-2176` | none |
| P12 | Bottom line `#bottom`: the terminal counter ("N terminals", live ones only, and "· N waiting for you"), the cache countdown of a Claude tab ("cache about N min", refreshed every 15 s), plus the items plugins put there (Limits and others, `host.bottom`). The line is hidden when it has no visible child. The body gets the class `waiting` when a tab waits. | t1708, t1274, t2131, d407 | `project-page.js:189-217`, `:917-929` | none |

### 3.2 The tab list, the strip and the tabs

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| P13 | The tab list on the left in groups "Agents" (terminals), "Pages" (site and plugin pages), "In background" (hidden); a group heading has a counter and "N waiting" and collapses by a click (`localStorage` key `kermach.grpOff`, one for all windows). In the old looks the same tabs are the strip only. | t2108, D-307 | `project-page.js:848-940`, `:2177-2185` | none |
| P14 | A row or strip tab shows: a tile tinted by the tab colour, the name, a state word (tooltip), the failure reason for a tab that did not start, a site tab's address as the second line, a lightning sign for Claude without permission questions, the cache warm-up sign (grey with "!" and the reason when skipped), a star for the main tab, a diamond for a companion session (with a "nobody to tell" mark), a blinking icon while an agent works in a site tab, a frame in the tab colour when it is not the colour its kind gives, a cross that closes without choosing. | t656, t349, t172, t851, t1795, t2046, t1485, t1486, t1514, t1961, t1053, t171 | `project-page.js:848-935` | none |
| P15 | The strip `#tabs`: tabs in opening order, a site tab at its own place (`pos`); many tabs scroll with the wheel (a vertical wheel scrolls sideways), edges fade, the chosen tab is scrolled into view. | t133, t1072 | `project-page.js:536`, `:1392-1458` | none |
| P16 | A click on a tab or row shows it; a click on its cross closes it without choosing it; a right click opens the tab menu (also the "..." button above the terminal). | t171 | `project-page.js:1368-1390` | T2 (a right click on `#tabs .tab[data-sid]` and a click on a menu item) |
| P17 | Tab menu items (live ones only where noted): "Colour and icon", "Rename" (F2), "Main tab" or "Remove the Main mark" (a live agent tab, only when the Roadmap plugin is on), "Hide to background", "Cache warm-up: on or off" (a live Claude tab, or a terminal where claude was started by hand), "Hand over to another agent..." (kinds claude, codex, grok, antigravity, only when the History plugin is on), "Context window..." (a live Claude tab; grey for a card tab), "Close terminal" (Ctrl+Shift+W). A page tab has "Colour and icon" (if its plugin gives `look`) and "Close tab". An error tab has no look or rename. | t739, t1485, t1475, t1795, t2029, t2081, d307, t220 | `project-page.js:1194-1272` | T2 (the warm-up item text "Cache warm-up: on" is read and clicked); the rest none; T14 for the daemon side of the warm-up |
| P18 | Close a tab: a site or plugin tab closes without a question (a plugin may refuse, for example a document with unsaved changes); a live Claude, Codex, credits or agent tab asks first ("it is still working and will stop", a note that the Claude conversation stays in history); an error tab only drops; otherwise `term.close`. A plugin closes a tab silently with `caps.tabs.closeSilently`. | t220, t705, t171 | `project-page.js:1097-1135` | none |
| P19 | After a close the window shows the previously opened tab, otherwise a neighbour (in a layout: inside the focused part, skipping tabs seen in other parts); places of site tabs to the right shift by one. | t76, t397, t133 | `project-page.js:944-1035` | none |
| P20 | Reorder tabs with the mouse in the left list and in the strip (one shared order, `term.reorder`); in a layout a tab can be dropped on a part (highlighted), and the tab that was there goes to the old place; Esc or a blur cancels; the click that ends a drag neither chooses nor closes. | t211, t408 | `project-page.js:1459-1612` | none |
| P21 | Rename (the dialog; nothing is sent if the name did not change, so a Claude topic is not frozen); colour and icon (`term.update`). | t739, t668 | `project-page.js:1087-1095`, `:1196-1210` | none |
| P22 | State of a tab: the daemon state code or `exited`, `failed` (did not start, with the reason), `lost` (no link), `error`; "connecting" shows at once and the tab under a new id replaces it; on a lost link the window attaches again (`term:lost` then `term.attach`). | t13, t349, t281, t778, t192, t150 | `project-page.js:129-135`, `:2207-2360` | none |
| P23 | Hidden tabs ("in background"): not drawn in the strip; the "in background: N" button after "Layout" opens a list with "show" (`term.unhide`) and a word for waiting or stopped ones; the same rows are the "In background" group on the left; the CLI sees and closes them. | t1059, t1061, t1076, t1099, d307 | `project-page.js:1937-1980`, `:2177-2195` | none |
| P24 | "Looked at" mark: when a tab is opened on screen, the window tells the daemon (`term.seen`) once per change; it does not when the window is minimised or unfocused (`win.onFocus` and `win.onBlur` from main, since focus in a site page looks like a blur). | t1470, t154, t131 | `project-page.js:80-90`, `:848-852`, `:1037-1044` | none |
| P25 | The terminal area: one `.pane` per tab, all kept in `#panes` (never moved in the DOM), the size for the daemon is measured with the same xterm and font before the first tab exists (`size()`), a new tab is fitted and focused, the terminal font follows the setting divided by the zoom. | t277, t181 | `project-page.js:427-465`, `:552-583` | none |
| P26 | An error tab: when no terminal can start (no program, the daemon refused) the window shows its own "Error" tab; a refused new tab also gets its own "Error" tab. | t1211, D-158 | `project-page.js:467-478`, `:1624` | none |
| P27 | The empty window: "What to run?" with the buttons Claude, Codex, Terminal and "Other >", shown only after the first list has arrived; with `KERMACH_AUTOSTART` set (`app.autostart`) an empty window opens that kind itself. | t360 | `project-page.js:1760-1795`, `:2798-2815` | none |
| P28 | The "+" menu (button `plus`, or "+ New tab" on the left): Claude, Claude without permission questions, Claude Agent on credits (only when a key is set), Codex, Terminal, "Companion session..." (a topic dialog, an agent menu), "Agents >" (named Claude agents of `~/.claude/agents`, the project's `.claude/agents`, and the main agents of enabled Claude Code plugins), found system agents after a divider (searched when the menu opens and on settings change), "Other >" (in an empty window), "Turn on change history" (last, while there is none), plugin items after the divider (`host.pages.addButton`, "Browser" always first). The menu closes on Esc, on a click outside, on blur. | t199, t251, t291, t183, t204, t360, t851, t1357, t1486, t1678, D-374, t1121, t2028, t304, D-7 | `project-page.js:1636-1865` | T2 reads `#addCodex` only |
| P29 | New tab: `term.create` with `human: true` for a tab a person opened (so the project's "no permission questions" setting applies), the answer `{session}` or `{error}`; a plugin's `openTab` may not set `human` or `bypass`. | t851, t253, t706, t768 | `project-page.js:1616-1735` | none |
| P30 | Main tab and companions: the window asks the Roadmap plugin (`mainGet`, `companions`) and listens to its events `main` and `companions` to draw the star and the diamonds; "Main tab" calls `mainSet`; "Companion session" calls `companion`. | t1485, t1486, t1514 | `project-page.js:1296-1335`, `:1739-1758` | none |
| P31 | "Hand over to another agent": the window only fires the DOM event `kermach:handoff` with the tab's kind and conversation ids; the History plugin shows the dialog. | t1475 | `project-page.js:1296-1300`, `:1254-1258` | none |
| P32 | "Context window..." of a Claude tab: the dialog, `term.ctxWin`, an optional restart with the same conversation (`term.restart`), `term.ctxDefault` for the shown default; the label shows the short form ("400 thousand", "1 million"). | t2081 | `project-page.js:1267-1295` | none |
| P33 | Change-history question from the project window: the same confirmation and call (`projects.enableHistory`) as in the Projects window. | t1678, D-374, t1171 | `project-page.js:1336-1357` | none |

### 3.3 Layouts and the Ctrl+Tab walk

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| P34 | Layouts: Single, 2 columns, 3 columns, 1 + 2, 2 by 2; parts and dividers (the shares limited to 0.15 to 0.85, pointer capture, site pages ignore the mouse while dragging), a part without a tab shows the tab list to choose from; the focused part receives new tabs; "Layout" menu with presets (up to 20, shared by all projects in the settings key `layoutPresets`, they also carry the Files panel open state and width), "Save as preset...", "Delete preset...". | t397, t398, t408, t1214, t422 | `project-page.js:575-846`, `:1866-1935`, `renderer/layout.js:1-146` | none |
| P35 | The layout is kept per project: read before the first tabs (`layout.get`), written after a change with a 5-second retry pause on a failed write (`layout.set`), and at once on `beforeunload`; a tab is found again by its sid, or after a daemon restart by kind and index; keys of tabs that did not come are still written. | t397, t398, t399 | `project-page.js:221-228`, `:739-846`, `:2813` | none |
| P36 | Ctrl+Tab walk ("recent" order, Shift goes back): a choice list is painted while Ctrl is held and committed on Ctrl release or Tab release; Esc or a blur cancels; tabs seen in other parts are skipped; in the new frame it follows the left list order. Ctrl+PgUp and PgDn step to the neighbour, wrapping. | t78, t397, t398, t2108 | `project-page.js:983-1086` | none |

### 3.4 Events and data flow

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| P37 | The terminal list is read with `term.list`; events `term:changed` re-read it, at most once every 250 ms (`SYNC_GAP`); `term:data` goes to the tab's xterm, or to `pending` if the tab does not exist yet; `term:exit` sets the state at once; `term:show` shows a tab that a plugin's main part asked for (waiting for it to arrive); `term:hide` hides; `term:lost` marks tabs as without link. | t63, t13, t281, t253, t150 | `project-page.js:2207-2360` | T5 (one `term:changed` per daemon update to a new window, counted in main); T4 (a shell tab made through the daemon) |
| P38 | `term:show` coupling: main polls the project window's DOM for `[data-sid="<sid>"]` before it sends `term:show` (up to 15 s). The new page must keep a `data-sid` attribute on the element of each tab, or main's code changes. | t253 | `main/project-window.ts:170-195` | none |
| P39 | Language change redraws the labels JS drew (`I18n.onChange`); settings change updates the font (`setFont`); scheme change repaints the state words and tab crosses; own icons change repaints tabs. | t184, t185, t2117 | `project-page.js:2341-2345`, `:940` | none |
| P40 | Journal lines: 52 calls of `t.log(...)` (first tab: font loaded or not, renderer, unicode version, size; plugin load and failure; refused actions). The main side limits them. | D-022 | `project-page.js` (52 sites) | T12 (the limit, in main) |

## 4. The terminal (`terminal.js`, inside every tab of the project window)

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| X1 | xterm options shared by a tab and the measuring of the area; the theme is the Themes plugin's scheme or Termius Dark; the minimum contrast ratio of text is 4.5 for a light background and 1 for a dark one; the cursor row reflows on a width change. | t277, t257, t693, t1145, t448 | `terminal.js:181-218` | none |
| X2 | Cursor and size rules copied from the daemon: put the cursor back after a reflow (`keepCursor`), keep the bottom on a height change (`keepBottom`, Windows ConPTY), a width change together with a height change; the empty-write callback to avoid a race. | t451, t465, t1181, t1851 | `terminal.js:259-345` | T13 tests the daemon's copy; the renderer's copy none |
| X3 | WebGL only for visible tabs (Chromium allows 16 contexts per window); a tab gives its context back after leaving the screen (after a delay); on context loss a journal line and a redraw with the DOM renderer; a reset of the shared letter texture after sleep or a DPI change and after a tab is shown (at most once a minute); letter widths of the DOM renderer shared by all terminals; a slow tab switch writes its steps to the journal. | t1074, t1214, D-271, t1225, t1687, t1732, t2132 | `terminal.js:343-640` | none |
| X4 | Keys inside the terminal: Ctrl+Tab and Ctrl+PgUp, PgDn (tab keys, not sent to the program), Ctrl+Shift+W (close this tab), Ctrl+C (copy with a selection, else the program gets ^C), Ctrl+Shift+C (copy), Ctrl+V and Shift+Insert (paste), Ctrl+Shift+R (redraw terminal), Shift+Enter (a new line in the Claude Code input: ESC and CR). On macOS Cmd replaces Ctrl for copy, paste, close, redraw. F2 and Ctrl+W go to the program. | t228, t739, t1225, t1230 | `terminal.js:690-750` | none |
| X5 | Paste: a multi-line paste into a program with no bracketed paste asks first; the trailing newline of a paste is removed so the person presses Enter; foreign text goes through `cleanPasteText`; a right click copies and clears a selection, else pastes (the press itself does not reach xterm, so Claude Code does not paste twice); the `paste` event of the page is intercepted (macOS Edit menu). | t104, t2098, t75, t222 | `terminal.js:660-690`, `:700-780` | none |
| X6 | A mouse selection goes to the clipboard at once (a drag, a double or a triple click; Shift in mouse mode), on the release of the left button; Shift+click extends and the clipboard follows; controlled by the `copySelect` setting. | t1097, t1239 | `terminal.js:751-768` | none |
| X7 | A file dropped on the terminal sends its full path to the program (Windows paths quoted as Orca does, a macOS path starts at the root); a row of the "Files" panel drags the full paths in the data type `application/x-kermach-paths`; the window never navigates to the file. | t62, t61, t222, t1147 | `terminal.js:42-70`, `:779-797` | none |
| X8 | Links in a screen row: an http(s) address; a full Windows path; a project path (`src\a.js`, `./a.js`); a bare document name is a link only when the Markdown plugin is on; a "word/word" path with no extension is a link only if it exists on disk (asked from main, cached 3 s); "and/or" and "10/21" are not links; OSC 8 addresses are read from the cell. | t58, t162, t326, t220, t1203, D-128, t1209, D-387, t1232 | `terminal.js:75-180`, `:896-914` | none |
| X9 | Opening a link: a plain click or Ctrl+click (Cmd on Mac); an http(s) address shows an "embedded browser or system browser" menu, Shift goes to the system browser; an `.md` or `.txt` opens a document tab when the Markdown plugin is on, else its choice dialog; a folder path shows a menu "Open as project", "Open in terminal" (a new shell tab with that folder), "Open folder", "Copy path"; a file opens in its program; a failure writes a line in the terminal; the mouse press held back from a program in mouse mode is handed over if the click was not a link click. | t58, t326, t61, t348, t1203, D-147, t2167, t2188, t892 | `terminal.js:798-870`, `:1002-1030` | none |
| X10 | Hover hint on a link (a tooltip), a link under the mouse when xterm did not report a hover. | t1209, D-126, t326 | `terminal.js:849-895` | none |
| X11 | The Claude Code "[Image #N]" picture: a hover (after 250 ms) or a click shows a small card with the picture in the terminal (`term.image`). | t1148 | `terminal.js:109`, `:915-1000` | none |
| X12 | Redraw terminal (Ctrl+Shift+R): the tab's WebGL is rebuilt, the letter texture is reset in all tabs, and the screen is rebuilt from a daemon snapshot (`term.attach`). | t1225, t1230 | `terminal.js:633-650`, `:1045`; `project-page.js:440-455` | none |

## 5. The Projects window (`projects.html`, `projects-page.js`)

The new look (header sections, left column of sections, table, tiles, notices) is drawn only in the Kermach and Termius Dark themes (`secOn()`, `tableOn()`, `frameOn()`: `projects-page.js:44`, `:179`, `:643`); in the other themes the older header and list stay. Terminal state words and icons come from `states.js`; the agent icons from `agent-logos.js` (t325).

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| W1 | Own window buttons (minimise, maximise, close); hidden on macOS where they are native. | t233 | `projects-page.js:69-72` | `test/unit/renderer-projects-list.test.mts` (S5, #169: each button its call, the mark of macOS); `test/smoke/pages-list.cjs` (S5, #169: drawn as on the legacy page); the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the step `quit`, the button "close") |
| W2 | The project list is read with `projects.list` and redrawn on `projects:changed`; daemon events (a terminal theme change, a terminal opened or closed) come in bursts, so the redraw is at most once per short pause (`refreshSoon`). A row shows counts of terminals, of agents (Claude, Codex, agents from the system), the kinds, the states by daemon code, and hidden tabs apart. An old main process that sends no states gives rows without states. | t63, t13, t325, t330, t1238 | `projects-page.js:10-18`, `:500-535` | T1 (reads that the row `.row[data-id]` exists); T2 (clicks it); `test/unit/renderer-projects.test.mts` (S5, #162: the query of the list and its update on `projects:changed`); `test/unit/renderer-projects-list.test.mts`, `test/smoke/pages-list.cjs` (S5, #169: the view, one redraw for a burst, an older main); the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: every step reads the rows) |
| W3 | Row layouts: the table (columns Project, Folder, Waiting, Working, Done, Background, Agents; in a narrow list a sign replaces the word), tiles (colour stripe or project icon, name, who runs, states as icons), and the older two-line row; "List" and "Tiles" buttons (`projects.setMode`). | t2164, t2171, t27, t325, t328 | `projects-page.js:176-278`, `:469-480` | `test/unit/renderer-projects-list.test.mts`; `test/smoke/pages-list.cjs` (S5, #169: the table, the tiles, the older rows and tiles, as on the legacy page); the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the step `mode`) |
| W4 | Search `#q`: filters by name or path over all projects whatever the section; the hint "Ctrl K" (Cmd K on Mac) stays while there is room; Esc clears; an empty result shows a phrase and "Clear search". | t679, t2171 | `projects-page.js:282`, `:569`, `:612-620` | `renderer-projects-search.test.mts` (the query, the count, a collapsed group, nothing found, Esc, the button, the placeholder: D-040); `pages-list.cjs` compares the field and the states `search` and `nothing` with the legacy page |
| W5 | Counters: how many projects, how many agents run, how many conversations wait for an answer (`#total`, `#allAgents`, `#allNeed`, separate elements). A collapsed group's summary: "N projects, M agents, K needs an answer". | t330, t2171 | `projects-page.js:291-298`, `:447-458` | `test/unit/renderer-projects-list.test.mts`; `test/smoke/pages-list.cjs` (S5, #169) |
| W6 | Left column of sections (wide window): "Waiting for an answer", "Working", a divider, "All projects", "Pinned", the groups in order, "No group", each with a count; the chosen section is kept (`projects.setSection`); under 900 px the column hides behind the `#secBtn` button and opens over the list; keys: arrows, Home, End, Enter, Space, Shift+F10 or the menu key, Esc closes the overlay. | t2155, t2171 | `projects-page.js:36-47`, `:377-445`, `:1215-1285` | `renderer-projects-sections.test.mts` (the counts, the saved section, a search, the keys, the open column); `pages-list.cjs`, phases `side-old` and `side-new`, compare the window and the calls of main with the legacy page; the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the step `section`) |
| W7 | Groups (in the feed and in the column): a group heading shows a collapse arrow (animated in the new look); a click collapses and expands (`projects.collapse`); "Collapse unpinned" collapses all groups; collapsing is off during a search; "New group" (`projects.groupAdd`); a right click on a heading, or "..." in the column, opens the group menu: Rename, Up, Down, Delete group (projects stay, under "No group"; "No group" and "Pinned" have no menu). | t774, t791, t664, t2155 | `projects-page.js:885-935`, `:1031-1070` | `renderer-projects-sections.test.mts` (a heading, "Collapse unpinned", "New group", the menu, the question before deleting); `pages-list.cjs`, phases `side-old` and `side-new`; the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the steps `group-*` and `collapse`) |
| W8 | Drag a project onto a group block or onto a group row in the column to move it (`projects.setGroup`), with mouse events (not HTML5 drag, which fails on Windows after `dragstart`); the list is not redrawn during the gesture; Esc or blur cancels; dragging a group row in the column reorders groups (`projects.groupPlace`). | t774, t803, t791, t2155 | `projects-page.js:938-1030`, `:1285-1347` | `renderer-projects-drag.test.mts` (no redraw during a drag, Esc, a blur, a drop on a group, on a row of the column, the order of the groups); `pages-list.cjs`, phases `side-old` and `side-new`; the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the step `group-place`: a group dragged in the column) |
| W9 | Open a project: a click on a row or tile (`projects.open`, the second click of a double click opens nothing); Arrow keys select (`kb` class) and Enter opens, when focus is in the search or the list. | t2168 | `projects-page.js:573-612`, `:928-937` | T2 (a click on `.row[data-id]` opens the project window; its twin on the new page, by `rowOf`); T1 and its twin; `renderer-projects-search.test.mts` (the second click of a double click, the arrows, Enter, the tiles by their places); `pages-list.cjs` states `chosen` and `chosenTiles` |
| W10 | Order "recent first" uses a snapshot of `openedAt` so rows do not move under the pointer; it is renewed when the window comes to the front by keys or the taskbar and the mouse was not pressed for 0.5 s, or at once when the window is hidden. | t2168 | `projects-page.js:20-24`, `:306`, `:714-737` | `test/unit/renderer-projects-list.test.mts` (S5, #169: the rule with a played clock, and the order on the page) |
| W11 | Project menu (right click on a row or tile): Create copy (git worktree, only for projects under git), Turn on change history (while none), Pin or Unpin, Colour and icon (with name field), Claude without permission questions (a check mark when on; the question asks before turning on), "To group >" submenu, New group..., Delete copy (only for a copy; a second "delete anyway" question if it has unsaved changes), Remove from list (a question names the agents that keep running). In the new look the items are under group captions. | t916, t1071, t1171, t851, t1761, t774, t2171 | `projects-page.js:1071-1214` | `test/unit/renderer-projects.test.mts` (S5, #162: the channel and the arguments of every command of the menu); `test/unit/renderer-projects-menu.test.mts`; `test/smoke/pages-menu.cjs`, phases `menu-old` and `menu-new` (S5 PR 10: the view, with the real main, git and files); the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the steps `project-to-group`, `copy`, `remove-copy`, `history`) |
| W12 | "Add folder" (`projects.pickFolder`, `projects.add`): the added project is scrolled into view, its collapsed group is expanded, and for a new folder the "Colour, icon and name" dialog opens at once (cancel keeps the folder name and grey). A project folder already in the list opens no dialog. | d150, t2155 | `projects-page.js:752-775`, `:428` | `test/unit/renderer-projects-menu.test.mts`; `test/smoke/pages-menu.cjs`, phases `menu-old` and `menu-new`; the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the steps `add-folder-*`) |
| W13 | "New project" button (before "Add folder"; the "+ Project" button `addMenu` is a menu with "New project" and "Add folder", `projects-page.js:678`): a dialog with a tile per variant (`projects.presets`; a variant may have a `label`), a name, a folder (default `<new projects folder>/<name>` until edited by hand), a "history" checkbox; Esc closes, Enter in the name field creates (`projects.create`). | t1174 | `projects-page.js:776-885` | `test/unit/renderer-projects-menu.test.mts`; `test/smoke/pages-menu.cjs`, phases `menu-old` and `menu-new`; the session `projects-window` on the new page, `test/transcripts/next/` (S5 PR 14: the step `create`) |
| W14 | Empty list (first run): what a project is, "Add folder", a pointer to the guide, and a button "Move projects from Orca" only when Orca is found (`projects.orcaHas`, `orcaImport`); a clean data folder does not read Orca by itself. | t1266, t1206, t2171 | `projects-page.js:481-500` | `test/unit/renderer-projects-list.test.mts`; `test/smoke/pages-list.cjs` (S5, #169) |
| W15 | Notices: an error bar with a cross (`#error`); in the new look it is a bar with a sign and a "Close" cross. | t2171 | `projects-page.js:551-566` | `test/unit/renderer-projects-list.test.mts`; `test/smoke/pages-list.cjs` (S5, #169) |
| W16 | "Waiting for you" icon per project: counts from the History plugin (`plugin.call('history','history:waits')`), refreshed on its `changed` event and on a daemon event; zero means no icon. | t1127, t1117 | `projects-page.js:125-137`, `:536-548`, `:1349` | `test/unit/renderer-projects.test.mts` (S5, #162: the query of the counts and the `fresh` one); `renderer-projects-header.test.mts` (when it is asked and with which `fresh`, the badge in the rows and the tiles of both lists, 99+); `pages-list.cjs` compares the badges with the legacy page; T5 counts the Projects window's instance of the plugin in main only |
| W17 | Header buttons: "Dashboard" (`plugin.call('dashboard','dashboard:open')`, hidden when there is no plugin bridge), "Tasks" with a counter (`tasks:summary`, polled every 30 s and on focus, `tasks:open`), "Automations" with a counter and a green mark for an unopened run (`auto:summary`, `auto:open`, refreshed on the plugin's `changed` event; absent when the plugin is off), "Settings" (the shared dialog), "Stop everything" (see below). What does not fit is hidden one at a time ("Kermach", "Projects", then the sections into a "..." menu). | t1402, t252, t287, t2153, t181 | `projects-page.js:622-760`, `:640-700`, `:920-925` | T5 opens and closes the Dashboard, Tasks and Automations windows from main, not these buttons; `test/unit/renderer-projects.test.mts` (S5, #162: the queries of the two counters and the commands that open the three windows); `renderer-projects-header.test.mts` (the counters and when they are asked, the buttons, their errors: D-041, what does not fit, the menu); `pages-list.cjs` compares the header and the open menu «...» with the legacy page in six widths and presses the buttons. «Settings» does nothing until PR 11 |
| W18 | "Stop everything": disables the button, `app.stopAll`; `true` means the stop is on its way, `false` the person declined, `{error}` shows in the bar. | t147 | `projects-page.js:911-919` | `renderer-projects-header.test.mts` (off while main answers; `true`, `false`, `{error}`; on again after a rejected call: D-041); `pages-list.cjs` (asks main once, on again after «no», with the answer replaced). The real question and the real stop: none |
| W19 | Window zoom keys (Ctrl and plus, minus, 0); the Projects window has no terminals, so the terminal font is not touched. | t181, t228 | `projects-page.js:920-924` | `renderer-projects-search.test.mts` (Ctrl with plus, minus, 0, the keypad, other keys go on) |
| W20 | Language and theme changes redraw the labels and rows; own icons changes redraw the project icons. | t184, t185, t2117 | `projects-page.js:479`, `:1351-1354` | `test/unit/renderer-projects-list.test.mts` (S5, #169) |

## 6. The calls of `window.kermach`

The kind and the channel are from the table `BRIDGE` in `contract/bridge.ts` (invoke: a promise; send: no answer; sync: a value, `sendSync`; on: a subscription that returns an unsubscribe). The preload also exposes the same object as `window.terminalus` (the old name); no renderer file of these two windows reads it. Window: P is the project window, W the Projects window, B both. The test of every row at member level is T11 (member to channel); the column `Call site test` says whether the renderer's call is run by something.

| Member | Kind and channel | Called from (file:line) | Window | Call site test |
|---|---|---|---|---|
| `win.minimize`, `win.maximize`, `win.close` | send `win:min`, `win:max`, `win:close` | `project-page.js:20-22`; `projects-page.js:69-71` | B | none |
| `win.onBlur` | on `win:blur` | `project-page.js:1043`, `:2630` (caps) | P | none |
| `win.onFocus` | on `win:focus` | `project-page.js:420`, `:2631` (caps) | P | none |
| `app.stopAll` | invoke `app:stop-all` | `dialogs.js:1560`; `projects-page.js:916` | B | none |
| `app.autostart` | invoke `app:autostart` | `project-page.js:2806` | P | none |
| `projects.list` | invoke `projects:list` | `projects-page.js:502`; `project-page.js:2610` (caps) | B | T1 (reads the rows it draws) |
| `projects.pickFolder` | invoke `projects:pick` | `projects-page.js:753`, `:877` | W | none |
| `projects.presets` | invoke `projects:presets` | `projects-page.js:814` | W | none |
| `projects.create` | invoke `projects:create` | `projects-page.js:848` | W | none |
| `projects.add` | invoke `projects:add` | `projects-page.js:755` | W | none |
| `projects.orcaHas`, `projects.orcaImport` | invoke `projects:orcaHas`, `projects:orcaImport` | `projects-page.js:484`, `:491`, `:495` | W | none |
| `projects.open` | send `projects:open` | `projects-page.js:583`, `:936`, `:1159`; `project-page.js:2611` (caps) | B | T2 (a row click) |
| `projects.window` | invoke `projects:window` | `project-page.js:1992` | P | none |
| `projects.update` | invoke `projects:update` | `projects-page.js:772`, `:1136`, `:1140`, `:1148`; `project-page.js:2614` (caps) | B | none |
| `projects.remove` | invoke `projects:remove` | `projects-page.js:1210` | W | none |
| `projects.canCopy`, `projects.isCopy` | invoke `projects:canCopy`, `projects:isCopy` | `projects-page.js:1085`, `:1087` | W | none |
| `projects.copy` | invoke `projects:copy` | `projects-page.js:1156`; `project-page.js:2612` (caps) | B | none |
| `projects.removeCopy` | invoke `projects:removeCopy` | `projects-page.js:1183`, `:1195`; `project-page.js:2613` (caps) | B | none |
| `projects.canHistory` | invoke `projects:canHistory` | `projects-page.js:1089`; `project-page.js:1361`, `:1662`, `:1734` | B | none |
| `projects.enableHistory` | invoke `projects:enableHistory` | `projects-page.js:1171`; `project-page.js:1350` | B | none |
| `projects.collapse` | invoke `projects:collapse` | `projects-page.js:460`, `:763`, `:902` | W | none |
| `projects.setMode` | invoke `projects:mode` | `projects-page.js:471` | W | none |
| `projects.setSection` | invoke `projects:section` | `projects-page.js:432`, `:443` | W | none |
| `projects.groupAdd`, `groupRename`, `groupMove`, `groupRemove`, `groupPlace`, `setGroup` | invoke `projects:groupAdd`, `groupRename`, `groupMove`, `groupRemove`, `groupPlace`, `setGroup` | `projects-page.js:891`, `:1051`, `:1053`, `:1065`, `:1311`, `:899` | W | none |
| `projects.onChanged` | on `projects:changed` | `projects-page.js:1348` | W | none |
| `project.info` | invoke `project:info` | `project-page.js:39`, `:43`, `:45`; `:2626` (caps) | P | none |
| `project.setIcon` | send `win:icon` | `project-page.js:37` | P | none |
| `project.onChanged` | on `project:changed` | `project-page.js:43`; `:2627` (caps) | P | none |
| `rail.list`, `rail.open`, `rail.onChanged` | invoke `projects:rail`; send `projects:railOpen`; on `projects:railChanged` | `project-page.js:400`, `:408`, `:417`, `:419` | P | none |
| `layout.get`, `layout.set` | invoke `layout:get`, `layout:set` | `project-page.js:222`, `:793` | P | none |
| `term.list` | invoke `term:list` | `project-page.js:2212`, `:2803` | P | T5 (the daemon side count) |
| `term.sleepState` | invoke `term:sleepState` | `dialogs.js:1116` | B | none |
| `term.create` | invoke `term:create` | `project-page.js:1620` | P | none |
| `term.attach` | invoke `term:attach` | `project-page.js:448`, `:2239`, `:2252` | P | none |
| `term.write` | send `term:write` | `project-page.js:436`, `:471`, `:1177`; `terminal.js:273`, `:318`, `:653`, `:1041` | P | none |
| `term.paste` | invoke `term:paste` | `project-page.js:2765`, `:2771`; `terminal.js:663` | P | none |
| `term.image` | invoke `term:image` | `terminal.js:957` | P | none |
| `term.resize` | send `term:resize` | `project-page.js:437`; `terminal.js:599` | P | none |
| `term.update` | invoke `term:update` | `project-page.js:1088` | P | none |
| `term.close` | invoke `term:close` | `project-page.js:1114`, `:1130`, `:1151` | P | none |
| `term.reorder` | invoke `term:reorder` | `project-page.js:1511` | P | none |
| `term.unhide`, `term.hide` | invoke `term:unhide`, `term:hide` | `project-page.js:1971`, `:2189`; `:1232`, `:1254` | P | none |
| `term.seen` | send `term:seen` | `project-page.js:85` | P | none |
| `term.warm` | invoke `term:warm` | `project-page.js:1234`, `:1250` | P | T2 (the menu item that calls it, up to the click) |
| `term.ctxWin`, `term.ctxDefault`, `term.restart` | invoke `term:ctxWin`, `term:ctxDefault`, `term:restart` | `project-page.js:1237`, `:1280`; `:1275`; `:1291` | P | none |
| `term.onData`, `onExit`, `onChanged`, `onLost`, `onShow`, `onHide` | on `term:data`, `term:exit`, `term:changed`, `term:lost`, `term:show`, `term:hide` | `project-page.js:2324`, `:2331`, `:2340`, `:2356`, `:2347`, `:2349`; `terminal.js:517` (`onData` for the link check) | P | T5 (`term:changed` delivery count) |
| `plugins.list` | invoke `plugins:list` | `project-page.js:2731`; `dialogs.js:1146` | B | T6 (loads the list of two user plugins) |
| `plugin.call(id, cmd, ...args)` | invoke `plugin:call` | `project-page.js:1261`, `:1319`, `:1328`, `:1332`, `:1749`, `:1993`, `:2644`, `:2662`, `:2753`; `projects-page.js:539`, `:624`, `:627`, `:633`, `:700`, `:705`; `dialogs.js:726`, `:750`, `:803`, `:1161`, `:1373`. Pairs used: `roadmap` mainSet, mainGet, companions, companionNamed, companion; `dashboard` dashboard:open; `history` history:waits; `tasks` tasks:open, tasks:summary; `automations` auto:open, auto:summary; `browser` browser:views, views-set, disable, and the browser's own commands (section 9); `credits` credits:grants | B | T6 (call, handle, answer for a user plugin's main part), T10 (no direct bridge in plugins) |
| `plugin.on(id, event, cb)` | on `plugin:event` | `project-page.js:1304`, `:1325`, `:2677`, `:2754`; `projects-page.js:748`, `:1349` | B | T6 (the event reaches the plugin) |
| `settings.get`, `settings.set` | invoke `settings:get`, `settings:set` | `dialogs.js:650`, `:661`, `:1424`; `project-page.js:2602`, `:2603` (caps); `browser/window.js:1460` | B | none |
| `settings.pickDir`, `settings.dir` | invoke `settings:pickDir`, `settings:dir` | `dialogs.js:1330`, `:1321` | B | none |
| `settings.look` | **sync** `settings:look` | `theme.js:102` | B | T7 and T1 only for the key copy next to it; the read: none |
| `settings.dict` | **sync** `settings:dict` | `i18n.js:82` | B | none |
| `settings.schemes` | **sync** `settings:schemes` | `dialogs.js:906` | B | none |
| `settings.version` | **sync** `settings:version` | `dialogs.js:1467` | B | none |
| `settings.onChanged` | on `settings:changed` (whole payload) | `theme.js:105`, `i18n.js:85`, `dialogs.js:649`, `project-page.js:1863`, `:2604` (caps), `projects-page.js:737`, `:749`, `:1350`, `browser/window.js:1493` | B | none |
| `update.check`, `download`, `cancel`, `install`, `open`, `onProgress` | invoke `update:check`, `update:download`, `update:cancel`, `update:install`, `update:open`; on `update:progress` | `dialogs.js:1501`, `:1527`, `:1541`, `:1572`, `:1548`, `:1516`, `:1523` | B | none (the updater itself: `test/smoke/updater-e2e.cjs`, a different path, not the dialog) |
| `apiKey.get`, `save`, `check` | invoke `apikey:get`, `apikey:save`, `apikey:check` | `dialogs.js:1364`, `:1359`, `:1409`; `project-page.js:1803` | B | none |
| `agents.list`, `agents.named` | invoke `agents:list`, `agents:named` | `dialogs.js:1212`, `:1619`; `project-page.js:1804`, `:1825`, `:2621` (caps); `browser/window.js:156` | B | none |
| `codexHook.status`, `recheck` | invoke `codexHook:status`, `codexHook:recheck` | `dialogs.js:1291`, `:1295` | B | none |
| `tabIcons.list` | **sync** `tabIcons:list` | `icons.js:427` | B | none |
| `tabIcons.add`, `remove` | invoke `tabIcons:add`, `tabIcons:remove` | `dialogs.js:486`, `:496` | B | none |
| `tabIcons.onChanged` | on `tabIcons:changed` | `icons.js:428` | B | none |
| `log(text)` | send `term:log` | 52 sites in `project-page.js`; `browser/window.js` through `host.log` | P | T12 (the limit, in main) |
| `filePath(file)` | local (`webUtils.getPathForFile`, no channel) | `terminal.js:792` | P | none |
| `openLink(target, from)` | invoke `link:open` | `terminal.js:810`, `:820`, `:836`, `:838`; `project-page.js:2598` (caps `links.open`); `dialogs.js:1654` | B | none |
| `linkHas(target)` | invoke `link:has` | `terminal.js:174`, `:824`; `project-page.js:2599` (caps) | P | none |
| `linkProject`, `linkTerminal` | invoke `link:project`, `link:terminal` | `terminal.js:834`, `:835` | P | none |
| `clipRead`, `clipWrite` | invoke `clip:read`; send `clip:write` | `project-page.js:438`, `:439`, `:2607` (caps); `dialogs.js:1644` | B | none |

Also read by the preload, before the page's scripts: `ipcRenderer.sendSync('storage:legacy')` (section 7.3). It is not a member the page calls.

Nothing in the renderer calls a member by a name that is not in `BRIDGE`. Members of `BRIDGE` with no caller in the two windows' own files: none found (every member above has at least one call site, the plugins' window parts other than the browser's were not read).

## 7. Keys, menus, storage, sync reads and page hooks

### 7.1 Keys

Mac replaces Ctrl by Cmd where the table says so (`keys.js:12`, `mod`). Letters are matched by the physical key (`ev.code`) so a Russian layout works.

| Keys | Action | Where it acts | t-numbers | Code | Test |
|---|---|---|---|---|---|
| Ctrl+Tab, Shift+Ctrl+Tab | Walk the recent tabs (the choice list, committed on Ctrl release) | project window, in the terminal (xterm handler) and outside it (window handler, capture phase); in a site page main catches it and sends it back | t78, t131, t397 | `keys.js:26-32`; `terminal.js:696-705`; `project-page.js:1029-1056` | none |
| Ctrl+PgUp, Ctrl+PgDn; Mac also Cmd+Shift+[ and ] | Neighbour tab, wrapping | same | t78, t228 | same | none |
| Esc | Cancels the walk; cancels a tab drag; closes the "+" menu; closes the right-panel "..." menu and dialogs; clears the search of the Projects window; closes the section overlay; cancels group drags | both | - | `project-page.js:1035`, `:1601`, `:1669`; `projects-page.js:569`, `:1025`, `:1275`, `:1343` | the Projects window: `renderer-projects-sections.test.mts` (the open column), `renderer-projects-drag.test.mts` (the drags), `renderer-projects-search.test.mts` (the search); the project window: none |
| F2 | Rename the open tab (not in a terminal: the program gets it; not in an input field) | project window | t739 | `keys.js:57`; `project-page.js:1060-1068` | none |
| Ctrl+Shift+W (Mac Cmd+Shift+W) | Close the open tab (with the question for a live agent) | project window, in the terminal and outside | t739 | `keys.js:58`; `terminal.js:708`; `project-page.js:1060` | none |
| Ctrl+1 to Ctrl+9 (Mac Cmd) | Open row 1 to 9 of the Projects section in the left panel (ignored while a dialog is open; caught before xterm) | project window | t2073 | `keys.js:67-72`; `project-page.js:411-419` | none |
| Ctrl+C, Ctrl+Shift+C, Ctrl+V, Shift+Insert (Mac Cmd+C, Cmd+V) | Copy (Ctrl+C only with a selection), paste | terminal | t104, t228 | `keys.js:40-49`; `terminal.js:712-725` | none |
| Ctrl+Shift+R (Mac Cmd+Shift+R) | Redraw the terminal | terminal | t1225, t1230 | `terminal.js:727-732` | none |
| Shift+Enter | Send ESC and CR (a new line in the Claude Code input) | terminal | - | `terminal.js:734-739` | none |
| Ctrl and plus, minus, 0 (Mac Cmd; `Equal`, `NumpadAdd`, `Minus`, `NumpadSubtract`, `Digit0`, `Numpad0`) | Window zoom (`uiZoom`) | both | t228 | `keys.js:14-22`; `dialogs.js:670-690` | `renderer-projects-search.test.mts` (the Projects window) |
| Ctrl+K (Mac Cmd+K) | Focus the search and select its text; not while a dialog or menu is open | Projects window | t679 | `projects-page.js:612-620` | `renderer-projects-search.test.mts` (Ctrl K, Cmd K, with Shift not) |
| Arrows, Enter | Select a row or tile (the nearest one by the middle of the cell in tiles) and open it | Projects window | - | `projects-page.js:573-611` | none |
| Arrows, Home, End, Enter, Space, Shift+F10, ContextMenu | Section column: move, choose, open the group menu | Projects window | t2155 | `projects-page.js:1236-1262` | `renderer-projects-sections.test.mts`; `pages-list.cjs`, phases `side-old` and `side-new` |
| Enter, Esc | New project dialog: create, close | Projects window | t1174 | `projects-page.js:860-863` | none |
| Enter, Esc | Address field of a site tab; Esc closes the bookmark folder list; the "What to change" field of a mark | project window (browser part) | t1474, t1959 | `browser/window.js:807`, `:1401`, `:1437` | none |
| Enter, Shift+Enter, Esc | "Conversation" input: send, newline, Esc stops a working agent | project window (macos branch only) | - | `chat.js:313-318` on `origin/macos` | none |

### 7.2 Menus

Every menu is `Dialogs.menu` (S7) or a hand-made list that follows the same rules. There is no menu drawn by the system in the renderer (main may set the application menu; not read).

| Menu | Opened by | Items | Code | Test |
|---|---|---|---|---|
| Tab menu | Right click on a row or strip tab; the "..." above the terminal | P17 | `project-page.js:1212-1272` | T2 |
| "+" menu | `plus`, "+ New tab", the empty window's "Other >" | P28 | `project-page.js:1636-1865` | none |
| "Agents >" list | The item "Agents" in the "+" menu | Named Claude agents | `project-page.js:1640-1645`, `:1821-1860` | none |
| "Layout" menu | `layoutBtn` | Five layouts, presets, save, delete | `project-page.js:1866-1935` | none |
| "In background: N" list | `bgBtn` | Hidden tabs with "show" | `project-page.js:1937-1980` | none |
| Projects section "..." | `sideProjMore` | Show, height, order | `project-page.js:343-368` | none |
| Right-panel "..." | `data-act="more"` in `#rtabs` | Plugin rows not in the tabs | `project-page.js:2131-2148` | none |
| Side header menu | Right click on `#sideHead` | Turn on change history | `project-page.js:1359-1366` | none |
| Link menus | Click on a link in the terminal | Where to open an address; what to do with a folder | `terminal.js:798-840` | none |
| Project menu | Right click on a row or tile of the Projects window | W11 | `projects-page.js:1071-1214` | `test/unit/renderer-projects-menu.test.mts`; `test/smoke/pages-menu.cjs`, phases `menu-old` and `menu-new` |
| Group menu | Right click on a group heading or group row; the "..." on it | W7 | `projects-page.js:1033-1070` | `renderer-projects-sections.test.mts`; `pages-list.cjs`, phases `side-old` and `side-new` |
| "+ Project" menu | `addMenu` | New project, Add folder | `projects-page.js:678-686` | `test/unit/renderer-projects-menu.test.mts`; `test/smoke/pages-menu.cjs`, phases `menu-old` and `menu-new` |
| "..." of the header | `navMore` | Sections that did not fit | `projects-page.js:688-698` | none |
| Browser's menus | Bookmarks, folders, views, custom sizes, agent choice, permissions, "..." of the tab panel | section 9 | `browser/window.js` | none |

### 7.3 `localStorage` keys, and the carry-over reads

`localStorage` is per origin: the project window's is that of `kermach-app://app`, the Projects window's is that of `file://`. The renderer never uses `sessionStorage`, cookies or IndexedDB (searched).

| Key | Used by | Value | Window | t-numbers | Code | Test |
|---|---|---|---|---|---|---|
| `kermach.moved` | `theme.js` | `'1'` after the one-time copy of `terminalus.*` to `kermach.*` | B | t1315 | `theme.js:8-25` | T1, T7 |
| `kermach.legacy` | the preload (not the renderer scripts) | `'1'` after the snapshot of `file://` storage was copied into the `kermach-app` origin; read once with `sendSync('storage:legacy')` | P | t1409 | `main/preload.ts:11-25` | none (the main side: `main/legacy-storage.ts`) |
| `kermach.sideOff:<project path>` | `project-page.js` | `'1'` when the left panel is hidden (key removed when shown) | P | t678 | `project-page.js:241-249` | none |
| `kermach.rail` | `project-page.js` | JSON `{show, height, px, order, back}` of the Projects section; read again on the `storage` event | P | t2073, t2084 | `project-page.js:259-396` | none |
| `kermach.railOff` | `project-page.js` | Old collapsed flag, read once and removed on the next save | P | t2084 | `project-page.js:260`, `:272`, `:280` | none |
| `kermach.grpOff` | `project-page.js` | JSON map group id to collapsed, for the groups of the tab list | P | t2108 | `project-page.js:66`, `:2183` | none |
| `kermach.rightWidth` | `right-resize.js` | Width in px of the right panel; the default is not written | P | t347, t2143 | `right-resize.js:7-83` | none |
| `terminalus.roadmapTab`, `kermach.roadmapTab` | the Roadmap plugin's window part | The remembered open tab of the Roadmap (the plugin writes it; the renderer core only copies keys) | P | t1315 | not in these files | T1 |
| `kermach.cv.<sid>`, `kermach.cv.effort.<sid>`, `kermach.cv.model.<sid>` | `chat.js` on `origin/macos` | The chosen view (chat or terminal), effort and model of a tab | P | - | section 10 | none |

Other keys written by plugin window parts (for example the Roadmap's) are not in these files and were not inventoried.

### 7.4 Sync reads, and what the page reads before its first paint

| Read | By | Why it is sync | Used for |
|---|---|---|---|
| `settings.look()` | `theme.js:102` | Colours before the first paint, so a light theme gets no dark flash | S1 |
| `settings.dict()` | `i18n.js:82` | The dictionary before the first paint | S3 |
| `tabIcons.list()` | `icons.js:427` | Own icons before the first render | S4 |
| `settings.schemes()` | `dialogs.js:906` | The Theme list when Settings opens | S16 |
| `settings.version()` | `dialogs.js:1467` | The version line in the footer | S24 |
| `sendSync('storage:legacy')` | preload, `main/preload.ts:14` | The old origin's `localStorage` before the page's scripts | section 7.3 |

Six sync reads in all, as in `docs/answers-05-outline.md` §3.6; `renderer/next/` must make none (a first read before the mount).

### 7.5 Globals and DOM events the page offers or listens to

| Name | Direction | What it is | Used by | t-numbers | Code | Test |
|---|---|---|---|---|---|---|
| `window.kermachPlugin(setup)`, `window.terminalusPlugin` | Page offers | Registration of a built-in plugin's window part; the tag's `data-plugin` is checked against the list the window itself inserted | the plugins' window parts | t1307, t1671, D-530 | `project-page.js:2572-2586` | T9 (the Worker equivalent), T10 |
| `window.kermachPluginCore(setup)` | Page offers | Second hook, called at load whether the plugin is on or not (Markdown's helpers) | plugins | - | `project-page.js:2639-2650` | none |
| `window.KermachTermTabs()`, `KermachTermClose(sid, force)` | Page offers, **called by main through `executeJavaScript`** | The window's tabs in strip order; close a tab (also hidden ones) | `plugins/browser/cli.js:1063`, `:1070`, `:1112` (`kermach tab list`, `tab close`) | t1052, t1099 | `project-page.js:1136-1166` | none |
| `window.KermachTermBuffer(sid)` | Page offers, called by main through `executeJavaScript` | The visible xterm rows as text and cells | `plugins/browser/cli.js:1135` (`kermach tab buffer`) | t1231 | `project-page.js:1167-1192` | none |
| `window.KermachBrowserTabs`, `KermachBrowserAgentOpen`, `KermachBrowserAgentClose`, `KermachBrowserAct`, `KermachBrowserBusy`, `KermachBrowserReveal`, `KermachBrowserAskOpen` | Browser window part offers, called by main through `executeJavaScript` | The CLI of the browser drives the site tabs | `plugins/browser/cli.js` (lines 227, 1229, 1257, 1285, 1367, 1380, 1419) | t381, t382, t387, t1954, t1961, t2112 | `browser/window.js:309`, `:1526-1600` | none |
| `window.KermachBrowserOpen(url)` | Browser part offers | A link from the terminal becomes a site tab | `terminal.js:805`, `:819`; Markdown plugin | t58 | `browser/window.js:1526` | none |
| `window.KermachMarkdownHas`, `KermachMarkdownOpen`, `KermachMarkdownOff` | Markdown plugin offers | Bare document names and document links in the terminal | `terminal.js:160`, `:808`, `:864` | t220, t326, t348 | the plugin | none |
| `window.KermachLimits`, event `kermach:limits` | Limits plugin offers | Used by the Mac conversation view only | `chat.js` on `origin/macos` | - | section 10 | none |
| DOM event `kermach-icons` | Page fires, page and dialogs listen | Own icons changed | S4 | t2117 | `icons.js:428`; `project-page.js:45`, `:422`, `:2345`; `projects-page.js:1354` | `pages-look.cjs` (the new page fires it) |
| DOM event `kermach:handoff` | Page fires | "Hand over to another agent" | History plugin | t1475 | `project-page.js:1257` | none |
| DOM event `kermach:rtabs` | Page fires | The right-panel tabs were redrawn | plugins | t2113 | `project-page.js:2078` | none |
| `window.Theme`, `I18n`, `Icons`, `States`, `Keys`, `Dialogs`, `AgentLogos`, `RightResize`, `Layout`-object `L` | Page offers | The shared objects; plugins and `dialogs.js` read them | all | - | each file's end | none |
| Element ids that main or tests read | Page offers | `[data-sid]` per tab (main waits for it before `term:show`); `#addCodex`, `#tabs .tab[data-sid]`, `.dlg-menu .item`, `#plugin-roadmap`, `.row[data-id]`, `#bottom [data-plugin]` | main, T1, T2, T6 | t253 | `main/project-window.ts:186` | T1, T2, T6; the testids of the new pages: `renderer-testids.test.mts` |

## 8. The plugin host API in use

The project window gives plugin window parts three things: the built-in host (`kermachPlugin(host => ...)`), the core hook (`kermachPluginCore`), and the Worker host of a user plugin. The window parts of the built-in plugins are loaded as `<script>` tags that the window inserts itself; the browser's is the one fixed tag in `index.html`. Plugin code never reads `window.kermach` (T10).

### 8.1 The built-in host (`makeHost`, `project-page.js:2652-2690`)

| Member | What it gives | Used by (grep of `plugins/*/window.js`, a count of mentions, not of behaviours) | Code | Test |
|---|---|---|---|---|
| `host.id`, `host.project` (`id`, `name`, `path`, `color`, `icon`) | The plugin id and the project | credits, files, git, history, markdown, prompts, roadmap, stream | `:2654-2655` | none |
| `host.bottom`, `host.right`, `host.side` | The bottom line, the right panel host, the bottom of the left panel (all `hidden`; the plugin removes `hidden` itself) | bottom: git, limits; right: credits, files, git, history, roadmap, stream; side: credits, files, history, prompts, roadmap, stream (a row `#plugin-<id>` and its panel `#plugin-<id>-panel`) | `:2656-2658` | T1 reads `#plugin-roadmap`; T6 reads `#bottom [data-plugin]` |
| `host.terminals()`, `host.onTerminals(cb)` | The window's terminals (`sid`, `kind`, `title`, `color`, `icon`, `alive`, `state`, `claudeSessionId`, `codexSessionId`) and a change callback, called after each redraw | history, markdown, prompts, roadmap | `:2659-2662`, `:2203-2210` | T9 for the user-plugin form |
| `host.log(text)` | A line in the program journal, prefixed `plugin <id>:` | all | `:2663` | T12 (limit) |
| `host.call(cmd, ...args)` | `plugin.call(id, cmd, ...)`: the plugin's own main part; the answer or `{error}` | browser, files, git, history, limits, markdown, prompts, roadmap, stream, credits | `:2666` | T6 (call, handle, answer) |
| `host.on(event, cb)` | `plugin.on(id, event, cb)`; subscriptions are removed when the plugin is turned off | browser, history, limits, markdown, roadmap | `:2674-2681` | T6 |
| `host.openTab({kind, args, cwd, env, title, prompt, focus, agent, resume})` | A new terminal tab, switched to unless `focus: false`; `human` and `bypass` are refused; the answer `{session}` or `{error}` | files, history, others | `:2664-2673` | none |
| `host.pages` = `{addTab, removeTab, setTab, show, isActive, addButton, removeButton}` | A page tab in the shared strip (its own `pos`, `look`, `close`), a "+" menu item. `setTab` takes `title`, `url`, `color`, `icon`, `busy` | credits, git, history, roadmap, browser | `:2365-2417` | none |
| `host.caps` (section 8.2) | The capabilities | browser, frame, git, history, markdown, roadmap, stream, files | `:2587-2625` | T10 (no bridge); no test of the capabilities themselves |
| Browser-only members of its host: `agentTarget`, `tabKey`, `pastePath`, `pasteText`, `agents`, `newAgent`, `onChange`, `icons` | The receiving agent tab, tab keys from a site page, paste into an agent, the open agents that understand images, start a new agent and wait until it is ready, a tab-list change callback | browser | `:2745-2800` | none |

### 8.2 The capabilities (`makeCaps`, `project-page.js:2587-2625`)

Each is a thin function over a `window.kermach` member; subscriptions are collected per activation and removed with the plugin.

| Capability | Over member | Used by | Test |
|---|---|---|---|
| `links.open(target, from)`, `links.has(target)` | `openLink`, `linkHas` | browser, git, markdown, roadmap | none |
| `settings.get`, `settings.set`, `settings.onChanged` | `settings.*` | browser, markdown | none |
| `clipboard.write` | `clipWrite` | history, roadmap, stream | none |
| `projects.list`, `open`, `copy`, `removeCopy`, `update` | `projects.*` | git, history | none |
| `tabs.closeSilently(sid)` | the window's `closeFromPlugin` (`term.close`, then the tab leaves the strip) | roadmap | none |
| `agents.list` | `agents.list` | browser | none |
| `project.info`, `project.onChanged` | `project.*` | frame | none |
| `window.onBlur`, `window.onFocus` | `win.*` | frame | none |

### 8.3 The user plugin Worker (`plugin-worker.js`, `project-page.js` `loadOwn`)

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| H1 | A user plugin (a user folder) runs in a Web Worker made from a `blob:`; the Worker has no `fetch`, `XMLHttpRequest`, `WebSocket`, nested Worker or `importScripts` (removed before the code loads); the CSP forbids `import()` over the network and `eval`; the window answers only a short list of its own commands. The plugin's host has `log`, `project`, `terminals`, `onTerminals`, `call`, `on`, `show` (a text line, or a button). Messages: window to Worker `load`, `start`, `stop`, `terms`, `reply`, `event`, `click`; Worker to window `ready`, `started`, `log`, `call`, `on`, `show`, `failed`. `show` places go into `#bottom`, `#right` or `#sideFoot`. | t1289, t1384, t1400, t1404, t855 | `plugin-worker.js:1-127`; `project-page.js:2471-2570` | T9, T6 |
| H2 | A user plugin stays unloaded while it is off in Settings, and its code loads when it is turned on; its main part loads only with the second checkbox. | t855, t1384 | `project-page.js:2446`, `:2713-2728` | T6 (a pre-04 plugin loads, a plugin with `apiVersion` 2 is skipped) |
| H3 | Plugin loading: `<script>` tags in list order (the order of rows at the bottom of the left panel is fixed), the first terminal request waits at most 500 ms for them; a tag that the window did not insert is not run; an error in plugin code reaches the journal with the plugin name; a plugin that failed to start is marked. | t277, t520, t1671, D-530, t188, t195 | `project-page.js:2434-2470`, `:2730-2744` | T6 (partly) |

## 9. The browser plugin's window part (`plugins/browser/window.js`, 1626 lines)

It is loaded by a fixed tag (`index.html:215`) and started by `project-page.js:2745` with the "Browser" switch. Its main-side commands are `plugin.call('browser', ...)`: `browser:list`, `save`, `shot`, `pick`, `download-answer`, `view`, `views`, `marks`, `marks-set`, `perms`, `perms-set`, `shared`, `shared-set`; events `open`, `views`, `marks`, `perms`, `shared` (`window.js:205-225`). No behaviour of this file is run by a test; T10 only checks it does not use the bridge.

| ID | Behaviour | t-numbers | Code | Test |
|---|---|---|---|---|
| B1 | A site tab in the shared strip: an address bar, back, forward, reload, a `<webview>` that fills the tab; tabs and addresses are saved per project (`browser:save`, empty tabs are not saved; the place `pos` counts without them). | t133 | `window.js:1194-1300` | none |
| B2 | A link opened in a new window (`target=_blank`, `window.open`) arrives from main as the event `open` and becomes a new site tab; it inherits the "only for me" and "opened by the agent" marks of the parent tab; an address from the terminal opens a new site tab at the end (`KermachBrowserOpen`). | t58, t1975 | `window.js:1506-1530` | none |
| B3 | Views: Desktop, Mobile, Tablet and custom sizes from Settings; the tag has the width and height of the view, centred, and the tab scrolls if it does not fit; applied on every new page; a deleted custom size returns the tab to Desktop; changing sizes in Settings resizes open tabs. | t207, t1146 | `window.js:435-480`, `:565`, `:1474-1485` | none |
| B4 | Developer panel of the page: a separate window; a second click closes it; closing the tab destroys it. | t208 | `window.js:574` | none |
| B5 | "Screenshot": the visible part becomes a PNG in a temporary folder and its path goes to the agent's terminal (no Enter); a cancel in the screenshot editor is not an error. "Pick element": a highlight under the mouse, a click sends the cleaned description to the agent's terminal. | t38, t39, t201, t406 | `window.js:700-760` | none |
| B6 | Marks ("Mark element"): numbered marks drawn on the page by the guest preload, a list on the tab panel (number, short description, caption, cross, "Send to agent", "Clear"), at most a set number per tab; "Send to agent" lists the open agents that understand images and "New Claude Code" and "New Codex" (a new agent starts only when chosen, and the text waits until it is ready). | t1474 | `window.js:117-135`, `:749-900` | T14 covers the daemon side of the agent's input line only |
| B7 | Bookmarks: a strip under the address with a star (filled when the address is a bookmark), a list in an empty tab, folders (expand under the strip, rename, delete if empty, new folder, move by mouse, drag out of a folder), right-click menus, kept per project and shared between the project's windows. | t881, t1959, t890 | `window.js:44`, `:900-1190`, `:1366-1400` | none |
| B8 | "For the agent" (the agent may act only in marked tabs), "Only for me" (its own storage; the tag is recreated), "Open in the Windows browser" (http and https only), "Shared login with other projects" (the tags move to the new store), the agent permission menu (one switch gives "For the agent" and "All sites" to a tab the agent opens), the question line "The agent wants to open the site ...". | t382, t885, t884, t1953, t2036, t1995, t2112, t1954 | `window.js:272-330`, `:394-432`, `:499-565`, `:1535-1575` | none |
| B9 | "Agent: ..." line under the address (the agent's last action, a click shows the action list); the tab icon blinks while the agent works (`KermachBrowserBusy`, stops 4 s after the last command, 60 s without an end); the reveal styles for the agent's screenshots of a hidden tab (`KermachBrowserReveal`, counted per guest). | t1236, t1961, t381, t387 | `window.js:591`, `:249`, `:333`, `:1586-1605` | none |
| B10 | Downloads: a line by the address for a file saved to Downloads; "Save the file?" for a download that waits in a temporary folder. | t132, t2096 | `window.js:639-700` | none |
| B11 | Tab keys from a site page: main catches Ctrl+Tab, Ctrl+PgUp, Ctrl+PgDn, end and cancel of the choice, and close (Ctrl+Shift+W), and `host.tabKey` switches the tabs; Esc closes an open bookmark folder. | t131, t59, t1198 | `window.js:1227-1232`, `:1401` | none |
| B12 | The "Browser" item in the "+" menu and the "Browser" button in the tab strip (always first after the divider); labels follow the language on the fly, without reopening tabs; turning the Browser off closes every site tab and removes the button. | t188, t304, t323, t287, t1121 | `window.js:1453-1470`, `:1607-1625` | none |
| B13 | The tooltip of "Screenshot" and "Pick element" names the receiving agents (read from the catalog 2 s after a site tab opens, or on hover; not read when the window opens). | t438, t443, t416 | `window.js:144-165`, `:1416-1426` | none |

### 9.1 What the plugins' other window parts add to the project window (not read, named only)

The window parts of Roadmap, Files, History, Git, Credits, Prompts, Stream, Limits, Markdown, Frame, Themes, Translate, Tasks and Automations draw their own rows in `#sideFoot`, panels in `#right`, items in `#bottom` and page tabs through the host of section 8.1. They are outside 05 (`answers-05-outline.md` §3.1); the new shell must give them the same places and the same host (§3.10).

## 10. What the `macos` branch adds to the renderer

The branch `origin/macos` has 17 commits that are not on `main` (12.10 to 18.11.2026); 12 of them touch `renderer/`. Compared with the merge base `c76abc0` it changes 10 files under `renderer/` (993 insertions, 24 deletions): the new `chat.js` (690 lines) and `chat.css` (209 lines), and edits in `dialogs.js`, `icons.js`, `index.html`, `project-page.js`, `projects-page.js`, `terminal.js`, `ui-kermach-project.css`, `ui-kermach-projects.css`. The Mac branch's `main/` (plain JS, not the TypeScript of `main`) holds the other half: `main/chat.js` and its preload members. Nothing is ported in 05 (`answers-05-outline.md` §5.5). Described in words; no code is copied here. The tests of the branch were not looked at.

| ID | What it adds | Files | Needs from the host or the bridge |
|---|---|---|---|
| M1 | The "Conversation" view of an agent tab (Claude and Codex): a layer on top of the tab's terminal that shows the conversation read from the agent's session journal (main part of the Mac branch). Replies are Markdown; the agent's steps are folded into a summary line ("Reading 3, Edits 1, Commands 2") with a progress state and can be opened by hand; the human's messages show thumbnails of attached pictures and fold a very long pasted text; a live line says what the agent is doing now ("Thinking", "Writing", the running step) with a seconds counter; when the agent ended the layer says so and how to go to the terminal. | `renderer/chat.js`, `renderer/chat.css`; `index.html` (loads `marked.umd.js` from `../plugins/markdown/` and `chat.js`, and links `chat.css`) | A new bridge namespace `chat` (`watch`, `unwatch`, `onEvents`, `onReset`, `keepDefaults`, `image`) that `main` does not have; the Markdown library `marked` as a script; the CSS rule for the layer inside `.pane` |
| M2 | A switch "Conversation / Terminal" on every Claude and Codex tab; the choice is remembered per tab in `localStorage` (`kermach.cv.<sid>`); the default is the setting `agentView`, and a change of the setting applies at once to tabs without an own choice. The terminal under the layer keeps running. | `chat.js`, `project-page.js` (attach on `addTab`, detach on close and on a replaced tab, focus, state), `dialogs.js` | Setting `agentView`; the tab's `pane`, `x` (xterm), `state` |
| M3 | The input field of the Conversation: Enter sends (text goes to the terminal as a bracketed paste, then Enter 60 ms later), Shift+Enter is a newline, Esc stops a working agent; the field grows up to 220 px; pasting a file from Finder or a picture from the clipboard puts the file path into the field (a clipboard picture is written to a temporary file by main, `chat.image`); a file dropped on the field puts its path; each attached picture shows a thumbnail above the field with a cross that removes the path. Commands that open menus (`/model`, `/resume`) switch the view to the terminal. | `chat.js` | `term.write`, `chat.image`; `clipWrite`, `openLink` |
| M4 | Model and effort pickers by the field: for Claude, two selects that send `/model <alias>` and `/effort <level>` to the same terminal (the current model is read from the journal, before the first answer from the user's settings; the effort is the last one chosen in the tab); for Codex, the model and effort come from the journal and the button opens Codex's own model menu in the terminal. A pick is only for that tab (`chat.keepDefaults` makes main restore the user's defaults). | `chat.js` | `chat.keepDefaults`; keys `kermach.cv.effort.<sid>`, `kermach.cv.model.<sid>` |
| M5 | Limits under the field: the 5-hour and weekly numbers of the agent, from the Limits plugin (`window.KermachLimits` and the event `kermach:limits`), refreshed every 30 s. | `chat.js` | The Limits plugin's window part |
| M6 | A permission card above the field: "Claude asks permission: <step>" with Allow, Allow always (only when such an item is on the terminal screen; Codex always has it), Deny, and "Open terminal". The choice is made by sending the digit of the item read from the terminal screen (Claude Code), because the set of items differs and "down + Enter" picked No in the mode that bypasses permissions; Codex gets `y`, `a`, `n`. A question that came before the first message (trust the folder, sign in) shows "Claude waits in the terminal" with an "Open terminal" button. | `chat.js` | Reading the xterm buffer of the tab (`tab.x.term`); `term.write` |
| M7 | The state of the agent in the Conversation header (working, waits for an answer, done) follows the tab's state; a context-compacted divider; links of a reply open in the system browser; a code block has a copy button. | `chat.js`, `project-page.js` (`render` pushes `state`) | Tab state |
| M8 | The terminal's mouse, clipboard and file-drop listeners on `.pane` skip events that come from the Conversation layer (`.cv`), so Cmd+V, a file drop and a right click in the field do not go to the hidden terminal. | `terminal.js` (a wrapper `onPane` in place of 11 `addEventListener` calls) | None; it is a rule of the pane |
| M9 | New settings in Settings, section Agents: "Open agent tabs as: Conversation or Terminal" (`agentView`) and "Claude permissions: Without asking or Ask" (`claudeBypass`, for new and restarted Claude tabs; when on, the "Claude without permission questions" item of the "+" menu, `#addClaudeBypass`, is hidden because it would repeat "Claude"). Texts say "copy" with the Cmd key and "macOS Keychain" instead of Windows protection for the API key and the Telegram token. | `dialogs.js`, `project-page.js` | Settings fields `agentView`, `claudeBypass` |
| M10 | Logos of Claude and OpenAI as two new filled icons (`claude`, `openai`) with their own fixed colours (Claude orange, OpenAI the text colour); the "+" menu items Claude and Codex use them. | `icons.js`, `index.html` | none |
| M11 | The project window is tinted by the project colour (the side panel, the tab row, a 3 px band at the top; for a grey project a stable colour from the palette chosen by the project id); terminals and the Conversation are not tinted. | `project-page.js` (injects a `<style id="projTintCss">`), `ui-kermach-project.css` | The palette from `icons.js` |
| M12 | macOS window frame: the left panel header gets a 34 px top padding under the native buttons and drags the window; the tab row has the 84 px offset only when the panel is hidden; in the Projects window the header stays a 40 px strip under the native buttons. | `ui-kermach-project.css`, `ui-kermach-projects.css` | Class `mac` |
| M13 | The new-project dialog shows a variant's `label` before its `name`; the first-run text points to `FUNCTIONS.md` in the repository instead of a guide next to the installer; the bottom line's terminal counter does not shrink. | `projects-page.js`, `project-page.js` | `projects.presets` may give `label` |

The Mac line also changes `main/` (Conversation reader, preload members, Keychain storage, restart with the same windows, an error journal and the Cmd-key menus); those are in `docs/` of the Mac line, not in this inventory.

## 11. Counts, and what was not found

| Part | Items | Without any test (`none`) |
|---|---|---|
| 2. Shared layer (S1 to S26) | 26 | 23 |
| 3. Project window (P1 to P40) | 40 | 35 |
| 4. Terminal (X1 to X12) | 12 | 11 |
| 5. Projects window (W1 to W20) | 20 | 17 |
| 6. `window.kermach` call rows | 69 rows (all members of `BRIDGE`, some rows hold several) | 59 |
| 7.1 Keys | 16 | 16 |
| 7.2 Menus | 14 | 13 |
| 7.3 `localStorage` keys | 9 | 7 |
| 7.4 Sync reads | 6 | not applicable (no test reads them) |
| 7.5 Globals, events, element ids | 13 | 11 |
| 8.1 Host members | 10 | 4 |
| 8.2 Capabilities | 8 | 8 |
| 8.3 Worker rows (H1 to H3) | 3 | 0 |
| 9. Browser window part (B1 to B13) | 13 | 12 |
| 10. `macos` branch (M1 to M13) | 13 | not applicable (no code on `main`) |

Rows without a test: 98 of the 114 behaviour rows (S, P, X, W, B and H). Counting also the call rows, keys, menus, storage keys, globals, host members and capabilities, 216 of 253 rows have no test (98 + 59 + 16 + 13 + 7 + 11 + 4 + 8). A row with a test is covered only as the table says (a DOM read, a count in main, a static check). No test does what the new page has to do, which is to draw the page and answer a click.


**Not found, said directly**
- No test clicks through the project window or the Projects window. The DOM is read by three scripts (T1, T2, T6) and only for the ids named in section 0.
- No test of `terminal.js`: its link finder, paste, selection, keys and cursor rules have none. The daemon's copy of the cursor rules has (T13).
- No test of any `localStorage` key except `kermach.moved` and the Roadmap's open-tab key (T1).
- No test of the dialogs (Settings, Agents, colour and icon, rename, confirm, context window).
- The t-number of the "Context window" is t2081, of the "Terminal" link menu t2167 and t2188, but `FUNCTIONS.md` mentions none of these; the numbers come from code comments only. Which card a number belongs to was not looked up (the board is outside this repository).
- Only one behaviour row has no t-number in the code: S11 (`Dialogs.confirm`). Many rows list d-numbers or none of the t-numbers of the card that first made the behaviour: the comment in the code may name only the latest change.
- The CSS was not read, so styling-only behaviour (hover, animation, truncation) is not listed.
- `plugins/*/window.js` other than the browser's were not read; the host usage in 8.1 is a grep of mentions.
- The Mac branch's `main/` and its tests were not read.
