# 1.5.2: the new look everywhere, by styles only

**What it is:** every panel and window gets the look that the project window has since 1.5.0, all in one release, so that nothing looks
half done. Both owners accepted the pictures on 31.12.2026. **It may be built now, as drafts; nothing of it goes into `main` before the
tag `v1.5.1`.**

**What it is not:** no rewrite, no new parts, no Effect UI in the plugins. The new Projects window, the new Settings and the first
panels on Effect UI are 1.6.0.

The pattern for sizes, colours and signs is [`../README.md`](../README.md). Where this file says something else, this file wins.

## Pictures and styles

| Picture | Styles of the trial |
|---|---|
| [`roadmap.png`](roadmap.png), [`roadmap-whole-window.png`](roadmap-whole-window.png) | [`roadmap.css`](roadmap.css), also the tabs of the right panel |
| [`history-git-files.png`](history-git-files.png) | [`panels.css`](panels.css) |
| [`dashboard.png`](dashboard.png) | [`dashboard.css`](dashboard.css) |

The pictures are the real windows of 1.5.0 with these sheets laid on top (on Linux, so the font is Inter). The names and texts are made up;
in the Dashboard "working" and "finished" are made up too.

**The same designs as a drawing that can be changed:** [`kermach-1.5.2.fig`](kermach-1.5.2.fig), 21 boards: seven views in Termius Dark, Light and
Dark. Open it in OpenPencil (`open-pencil/open-pencil`). It is made from the real windows, so there are no reusable parts in it: a change on one
board does not reach the others. It is for the owners, to try and to discuss. Sizes and colours come from this file and from the sheets.

**The sheets are a trial, not code to paste.** They win over the old rules with `!important` and in several passes. Change the old rules in
their place and remove what is no longer used. Take the numbers from the sheets.

## The seven rules

1. **Text:** names 0.875rem, everything else 0.8125rem. No text in px, nothing smaller.
2. **Corners:** buttons, fields and rows 8 px; what stands inside them 6 px; menus 10 px; panels and cards of a window 12 px.
3. **Headings:** ordinary letters, 0.8125rem, 600, `--muted`. No capitals and no small capitals. A count stands after a comma: "Ready, 4".
4. **Signs are icons, never text:** no `▾ ▸ ⋯ ▶ ● ○ × ⤢ ‹ +` as a button or a mark (D-066). Numbers stay text: "+3 −2", "390 × 844". A state
   has the sign of the list of tabs: the bubble, the ring, the check, the octagon.
5. **What is chosen looks like the open row of the list of tabs:** `--selected` with a line of 1 px `--muted` inside, 600. `--accent` is only
   for a button that does something. A field with the keyboard in it has one ring: 2 px `--focus`.
6. **One tile of a project,** by the recipe of `../README.md`, wherever a project is named. The name itself has the colour of the text.
7. **Lists and ticks of Windows** get the look of ours by CSS (`appearance: none`). The real parts come with the rewrite.

Two more that the trial showed:

- **In Light** the words of a state take `--text`, only the sign keeps its colour.
- **In high contrast of Windows** (`forced-colors: active`) the signs, the ticks, the switches, the lists and what is chosen stay visible. A
  drawing made by a mask outside of `k-sign` needs the same rule beside it.
- **Green for "added" is `--ok`,** never `--accent`: the accent is blue in Light and Dark.

## Part by part

| Part | What to do |
|---|---|
| **Right panel** | The colour of the left panel (`--side`). Its tabs by rule 5. `⤢` and `×` become icons |
| **Roadmap** | As in the pictures, for the board, the whole window, a card, the passport, a phase, the inbox and the menus. The line "Roadmap · project" goes from the panel; the tick and the buttons stay. No coloured bar at the left of a row. The word "question" beside the button "Answer" goes in the narrow panel only. The labels of a card begin with a capital letter |
| **History** | "Needs you" stands first in the second line, with its sign. The list of agents has a line of its own when it does not fit. The agent's name is quiet |
| **Git, Files** | As in the pictures. The number of a commit is quiet |
| **Prompts** | Rows by rules 1, 2 and 5 |
| **Dashboard** | As in the picture. The line of counts at the top stays only in a window under 900 px, where the left column is gone |
| **Tasks, Automations** | Rules 3, 4, 6 and 7; the header and the left column as in the Dashboard; one kind of button |
| **Projects window** | Rules 1, 3, 4 and 6 only: in the list the tile and the ring of "working" are missing. It gets its new form in 1.6.0 |
| **Settings** | Rule 2 only: today there are corners of 4, 6 and 8 px in one window. The rest waits for its new form in 1.6.0 |
| **Markdown, changes in a file, browser** | Rules 2 and 5: the chosen button of Markdown is blue today; the bar of the browser gets the height of the other fields |
| **Credits, dialogs, a task for several agents** | Rules 5 and 7 |
| **The words** | One form everywhere for a person who is needed: in Ukrainian «Чекають на вас». Today there are three |

**Not in the pictures, so please look at them yourself:** a search with results, the restore points with entries, the menus and dialogs of
History and Git, a refusal and "no connection" in the Dashboard, a card of Roadmap in all its states, the snapshot editor of the browser,
the stream scene. If something does not fit the rules, say so in the request and we decide.

## In the trial a script did this; it belongs into the markup

- took the marks `●`, `○`, `‹`, `/` and `+` out of the texts;
- wrote ", 4" in place of " · 4" in the headings of Roadmap;
- put a frame around each `select` for our arrow;
- changed the title of the Dashboard from "Kermach — Dashboard" to "Dashboard".

## How it is built

1. Small requests, in this order: what is common (the right panel, fields, buttons, ticks, lists); Roadmap; History, Git, Files and Prompts; the
   Dashboard, Tasks and Automations; the rest. Each with pictures of before and after in Termius Dark, Light and Dark.
2. After the tag `v1.5.1` they go into `main` as they are ready, but **1.5.2 goes out only when all of them are in.**
3. No new records of sizes and corners in the tests. What helps: `fallback-font.cjs` also with a board, and one check that no plugin has
   `text-transform: uppercase` or a sign of rule 4 as a mark.
4. Rows are higher than before. Look at the right panel at its smallest width and in German, and at 125 %: nothing may be cut off.
5. Colours come from the variables. The values of the three themes do not change.
6. Then a build `next-v1.5.2-1`, an hour of each owner, and the release.
