# Design

**[`kermach.fig`](kermach.fig) is the one drawing of the whole app.** Open it in OpenPencil (`open-pencil/open-pencil`).

- **A page for each part:** the project window, Roadmap, History with Git and Files, the Dashboard with Tasks and Automations, the Projects
  window, Settings. The first page, "Parts", has the shared parts and the colours; a change there changes every page.
- **Each board is drawn once.** Change the first one of a row: Light and Dark follow it.
- **A change of the look is drawn there first.** Both owners say yes, then it is built. If the finished window comes out different, the drawing is
  mended in the same release.
- **A page or a board with "draft" in its name is not accepted yet.** Now that is only "Sizes (draft)" on the first page.
- **The pages with "(1.6.0)" are accepted** by both owners on 01.01.2027 and are not in the program yet: Roadmap with importance, documents, the
  goal and what a person does with it; the Projects window; all sections of Settings.
- **Only one person edits the file at a time,** because git cannot merge it.
- **What to build from:** the README of the version (now [`1.5.2/README.md`](1.5.2/README.md)) and the variables of the program. A size that is
  missing there is read from the drawing with [`board.mjs`](board.mjs), see below; OpenPencil need not be open.

`kermach.pen` and `1.5.2/kermach-1.5.2.fig` are records of what was accepted for 1.5.0 and 1.5.2. Nobody changes them any more.

## Reading a board, and comparing it with the real window

The boards "Roadmap", "Projects window" and all those of "Settings" have the names of the code in their layers: `Search field · .rsearch` says
what it is and gives its selector. The other boards get their names when their windows are built.

| Command | What it gives |
|---|---|
| `node docs/design/board.mjs` | the boards |
| `node docs/design/board.mjs "Roadmap"` | every part with its place, size, padding, corner, text and the variables of its colours; pictures in the three themes in `.sandbox/design/` |
| `node docs/design/board.mjs "Roadmap" --probe` | an expression; run it in the window (`executeJavaScript`) and write the answer into a file |
| `node docs/design/board.mjs "Roadmap" --compare <file>` | the size the window had and the size it needs; what differs from the drawing by more than 1 px (the free side of a word: 6 px, because fonts differ) |
| `node docs/design/board.mjs --css` | the colours and the sizes as CSS |
| `node docs/design/board.mjs --sample <folder>` | the made-up project of the board, in a new folder |
| `node docs/design/board.mjs --sample <folder> "Documents"` | the same project with what that board of 1.6.0 shows: the importance of cards, documents, the goal. Beside it stands `<folder>-outside`, for the document that leads out of the project |

- **The window must show what the board shows:** the project of `--sample` with the name `shop-backend`, the Ukrainian language, the panel
  380 px wide, Termius Dark. Its height does not matter.
- **For "Projects window"** take the case of the workbench with the drawn projects, 1,200 by 900 px, in Ukrainian. **For "Settings"** open the
  section in the real window; its parts are looked for inside `.dlg.set`. Other data than ours differ, and that is no fault: the agents that are
  installed, a folder, a saved key.
- **What moved together with its part is not said again,** only counted. So is a part that stands lower only because the one over it is higher,
  and a row at the bottom of a higher window.
- **It sees** places, sizes, corners, sizes and weights of text, colours of text. **It does not see** the colour of a ground or a line, a line
  drawn by `::before`, the pointer and the focus. So look at the picture too.
- **The drawing decides the look, the code decides the behaviour** (keys, focus, loading, long texts). If the drawing is wrong, say so: it is
  mended first.

# The project window of 1.5.0

The pattern for steps 10, 11 and 12 of [`docs/plan-1.5.0.md`](../plan-1.5.0.md). If a picture and the plan disagree, the plan wins.
If the build has to differ from a picture, say so in the request, and we change the drawing. pen.dev is not required,
but you may use it to compare the drawing with the build.

| Picture | Step | What it shows |
|---|---|---|
| [`window-termius-dark.png`](pictures/window-termius-dark.png) | 10, 11 | The whole window, Termius Dark |
| [`window-light.png`](pictures/window-light.png) | 10, 11 | The same, Light |
| [`window-dark.png`](pictures/window-dark.png) | 10, 11 | The same, Dark |
| [`list-of-tabs.png`](pictures/list-of-tabs.png) | 10 | Every kind of row, the signs, the marks, a row under the pointer and the keyboard, a narrow window |
| [`bottom-line.png`](pictures/bottom-line.png) | 11 | All that the line can say, with much room and with little |
| [`new-tab.png`](pictures/new-tab.png) | 12 | The menu, the two lists beside it, the keys |

The pictures are one and a half times the real size. All names, numbers and words of agents in them are made up.

## What is not exact in the pictures

- **The font** is Inter. The program keeps its own list of fonts.
- **A dashed square** with two letters stands for the icon of an agent, which the program has.
- **The text in the terminal** is the agent's own. We do not draw it.
- **The window's own buttons** stay as in 1.4.0, up to the very corner of the window.
- **The frame of the project** stays as in 1.4.0.

## Colours

The drawing names a colour by its role. Take the variable, never a value from a picture: the values of the three themes do not change,
and where they differ from the drawing by a shade, the variable is right.

| In the drawing | In the program | Where |
|---|---|---|
| `$bg` | `--bg` | the window, the bottom line |
| `$panel` | `--side` | the left panel, the line over the terminal |
| `$terminal` | `--term` | the terminal |
| `$card` | `--menu` | menus and hints |
| `$selected` | `--selected` | the open row, a row under the pointer |
| `$text`, `$muted` | `--text`, `--muted` | names; everything that is quiet |
| `$line` | `--line-strong` | the borders of the panels, lines between groups |
| `$field` | `--muted` | a line of 1 px around the open row, a menu, a button without a fill |
| `$accent`, `$on-accent` | `--accent`, `--on-accent` | "New tab" |
| `$focus` | `--focus` | the ring of the keyboard: 2 px, inside |
| `$needs-reply`, `$working`, `$error` | `--warn`, `--ok`, `--danger` | signs and bars |
| `$needs-reply-text` and the other two | the same, **in Light `--text`** | the words of a state, "Needs you" |

In Light the colours of the states are too pale for words: 2.8 to 3.6 to 1 on the panel. So there the sign has the colour and the words
have the colour of the text.

**The tile of a project** (the header, "Projects", the small tile of a tab with a colour of its own), in both windows. `--p` is the
project's colour:

| Theme | Tile | Icon on it |
|---|---|---|
| Termius Dark, Dark | `oklch(from var(--p) calc(.30 + .22 * l) calc(c * .8) h)` | `color-mix(in oklab, var(--p) 35%, white)` |
| Light | `oklch(from var(--p) calc(.72 + .14 * l) calc(c * .5) h)` | `color-mix(in oklab, var(--p) 35%, black)` |

With it the icon has about 5 to 1 on the tile at the lowest, on all 30 colours. A picture that the person gave to the project stays as
it is.

## Sizes

Text and what stands beside it is in `rem`; paddings, borders and corners are in px. Nothing that holds text has an exact height.

| Part | Size |
|---|---|
| Left panel | 288 px wide, 240 px in a window narrower than 1,200 px; padding 8 px on all sides (12 px in 1.5.0), corners 12 px, 14 px between groups, 4 px between the rows of a group |
| Side panel (Roadmap, History, Files, Git) | 12 px on both sides for fields, buttons, frames and lines; 16 px for text; 8 px for the background of a row. The scrollbar is 8 px wide, stands inside these margins and its place is always kept, so nothing moves when it appears. The last icon of a row stands under the cross; icon buttons in the top row 28 px, 2 px apart. Buttons that take a row of their own start on the left. On the inner pages (the goal, the documents, from 1.6.0) the signs stand in one column with the tick of the top row, at 16 px, and their words in the next one, at 40 px |
| "New tab", the button that hides the panel | 2rem high with 8 px above and under, so that they stand on one line with the name over the terminal (2.5rem and 12 px in 1.5.0); corners 8 px; text 0.875rem, 600; the plus 1rem |
| Heading of a group | 0.8125rem, 600; the arrow 1rem, `--muted` |
| Row | padding 8 px, corners 8 px, 10 px after the sign; sign 1.25rem, name 0.875rem, state and agent 0.8125rem, marks 0.875rem, own tile 1.125rem, cross 1.25rem |
| Weight of a name | 600 in "Needs you" and for a finished tab that has not been opened; else 400 |
| Row of "Projects" | tile 1.5rem, name 0.875rem, words 0.8125rem, in 600 when it needs the person |
| Handle over "Projects" | 28 by 3 px, on the line of the section, `--muted` at 0.6 |
| Header | 2.375rem and 16 px high, which is 54 px; tile 2.25rem, name 1rem and 600, path 0.8125rem; a section 0.875rem, padding 8 and 12 px, 4 px between two, 24 px from the last word to the buttons of the window |
| Line over the terminal | at least 48 px high; sign 1.25rem, name 1rem and 600, state 0.8125rem, buttons 0.875rem; "Layout" and "Panel" padding 6 and 10 px, the globe and "⋯" 32 px wide, the arrow of "Layout" 1rem, `--muted`, 6 px after the word |
| Bottom line | at least 32 px high; text 0.8125rem, signs 1rem, bar 4rem by 0.375rem, 20 px between the parts, 16 px at the left and the right side, no line above it |
| Menu | 22rem wide, padding 6 px, corners 10 px; an item has a padding of 6 and 10 px, which makes it 50 px high with one line under its name, corners of 6 px, an icon of 1.25rem, a name of 0.875rem in 600 and a line of 0.8125rem |

## Signs and marks

They are drawn after [Lucide](https://lucide.dev) (ISC licence): 24 by 24, lines of 2. These are its names.

| What | Icon |
|---|---|
| Needs you | `message-square-warning`, filled, the mark cut out |
| Stopped with an error, did not start | `octagon-x` |
| Working | `loader-circle` |
| Ready | `check` |
| Finished | `power` |
| Connecting | `loader-circle`, quiet |
| No connection | `unplug` |
| A plain terminal, a page, a document | `terminal`, `globe`, `file-text`; a page of a plugin keeps its own icon |
| No permission prompts | `shield-off`, amber |
| Warm-up; warm-up left out | `flame`; the same with an amber "!" |
| Main tab, companion | `star`, `diamond` |
| Nobody to tell | `triangle-alert`, amber |
| Panel, headings, row | `panel-left`, `chevron-down`, `chevron-right`, `ellipsis`, `x` |
| Bottom line | `git-branch`, `rotate-ccw` |
| "New tab" | `bot`, `terminal`, `globe`, `files`, `messages-square`, `coins`, `shield-off`, `plus`; in "Another page" `file-plus`, `folder-open`, `book-text`, `layers`, `columns-2` |

- **Take them with the Iconbuddy MCP:** `get_icon`, the collection `lucide`, the names above; all of them are there. The drawing goes
  into `shared/icons-data.ts` or `shared/states.ts`, beside the other icons of the program. No icon font and no package.
- **Not with `save_project_icon`:** it writes `iconbuddy.json` and a folder `.iconbuddy`, and the program keeps its icons in one place.
- **In the Projects window** the same signs are 16 px, not smaller: below that the mark in the bubble cannot be read.
- **Motion:** the ring of "working" turns in steps, as the icon of a page with an agent blinks today (`kTabBusy`), and stands still in a
  hidden window and with reduced motion. The bubble does not blink: its group is on top.

## The source

`kermach.pen` is the file of [pen.dev](https://pen.dev). It has two pages:

- **"1.5.0":** the boards above and their parts.
- **"Kermach windows":** drafts of 25.12.2026 for later versions: the Projects window, the colour in the top bar, the question of an
  agent as a card. Do not build from them.

After a change: export the boards of the page "1.5.0" as PNG at 1.5, and take the line `"fileToken"` out of the end of the file. pen.dev
writes it at each save, and nobody says what it opens, so it does not go into a public repository.
