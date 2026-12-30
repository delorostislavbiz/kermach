# Plan: 1.5.0

> **For the executor.** This is your task, and the only plan in force once it is on `main`. Read it whole before you begin.
> If the plan and the code disagree, the code wins: stop and say so. "We" are the owners' side, a "request" is a pull request.
>
> **For Rostyslav** there is a short version: `docs/plan-1.5.0.uk.md`. The two files change together.

Written on 28.12.2026, on `main` = `7e5e166` (1.4.0, published the same evening).

## 1. What 1.5.0 is

**The program shows first what needs the person.**

- **Roadmap:** the cards that wait for the person stand on top. An agent that stands on a question says so. A command can check a
  card, with the person's consent.
- **The project window:** the tabs that need the person stand on top. The bottom line is short. Menus and dialogs work from the
  keyboard.

**It goes out as soon as steps 1 to 11 are in `main`.** Nothing else holds it. What is not ready by then goes into 1.6.0.

## 2. The steps

| Step | What | Where it is | You merge it | Status |
|---|---|---|---|---|
| 1 | The pin of 1.4.0, the number 1.5.0 | #448 | now, we have read it | done, #448 |
| 2 | The effort of a card in any language | #450 | now, we have read it | done, #450 |
| 3 | Two lines of style (§4.1) | new | on green CI | done, #457 |
| 4 | CI: `static` in parts (§6.1) | new | on green CI, **before 5, 6 and 7** | done, #456 |
| 5 | `kermach code` for Rust, CSS and HTML (§5.1) | #449 | after our word | done, #449 |
| 6 | The board of Roadmap (§5.2) | `improve/board` | after our word | done, #458 |
| 7 | The board by state, the check command (§5.3) | `improve/window` | after our word | done, #468 |
| 8 | The menu on the kit (§4.2) | `parts/kit` | after our word | done, #461 |
| 9 | The dialogs on the kit (§4.2) | `parts/kit` | on green CI | done, #470 |
| 10 | The list of tabs (§4.3) | new | after our word | done, #459 |
| 11 | The bottom line (§4.4) | new | after our word | done, #460 |
| 12 | "New tab" in groups (§4.5) | new | on green CI | done, #467 |
| 13 | The select list and the switch (§4.2) | `parts/kit` | on green CI | done, #465 |
| 14 | Fewer old tests (§6.3) | new, several | on green CI | item 2: done, #464; item 3: done, #469 |
| 15 | The release (§8) | | the owners make it | |

Three lines of work go side by side: the tests (4, 14), Roadmap (5, 6, 7, in this order) and the windows (8 to 13, in this order).
They meet only in the dictionaries, the register and `divergences.json`.

## 3. Rules while it is built

1. **`main` can be released after each merge.** No half of a new look goes in.
2. **A fix of 1.4.0 goes before everything else.** It is made on `release/1.4.x` from the tag `v1.4.0` and comes to `main` too.
3. **"After our word":** a draft request on green CI, then we read it. We look first at what starts a program, at what the folder of
   a project can make the program do, and at what is written to the disk.
4. **What comes with the folder of a project is only text** until the person says yes on this computer. The yes is kept in the data
   folder of the program and ends when the text changes (as in D-097).
5. **Security has a list of its own, which is not public.** Nothing of it goes into a request, an issue or a commit before our word.
6. **Stop and ask** when a step needs more than twice the work it looked like, when the wire with the daemon or a runtime dependency
   would change, or when something of §4.3, point 6, cannot stay.
7. **The register.** The next free number is D-098. `improve/board` keeps D-089, the row of `improve/window` takes D-098. After the
   new record of the sessions (§6.3, point 4) a row is needed only for a change that the sessions show, or one that takes something
   away from a person. A new look, a new text or a new button needs no row.
8. **No report of each merge any more.** The table of §2 is the report: fill in "Status" in the request that finishes the step, in
   both files. A change that people see gets its lines in `docs/release-notes/1.5.0.md` and in `FUNCTIONS.md` in the same request.
9. **The rest stays:** `CONTRIBUTING.md`, and the rules under "Unchanged" in `docs/plan-migration-05.md` §1.

## 4. The windows

**How to build.** `pnpm run build`, then `node scripts/dev.mjs`: the real windows, each edit of `renderer/next/` at once, the
inspector of Effect UI, and an address for agents, `http://127.0.0.1:4775/mcp`.

**The pattern** is [`docs/design/`](design/README.md): six pictures, the sizes, and which variable of the program each colour is. They
follow the mockups that Rostyslav chose (#432) and show what those left out. Where this plan says something else, the plan wins. Where
both are silent, it stays as in 1.4.0. The colours of the three themes and the list of fonts do not change.

### 4.1 Two lines of style (step 3)

You asked in #448 what is to change:

1. The chosen tab at the top of the right panel is square, and the panel is round. Give `#rtabs > div` the corners
   `var(--corner, 6px)`.
2. The three buttons of an empty Roadmap have `height: 32px` (`plugins/roadmap/window.js:329`). In a panel near its least width of
   150 px the words take two lines and are cut. Use `min-height`, with a small padding above and below.

### 4.2 The parts on the kit (steps 8, 9, 13)

1. As in `docs/answers-05-new-look.md` §2: today's props, class names and look. New are the keys, the roles and the focus. One
   request for a part, and the old code of that part goes in the same request.
2. **The menu goes first and alone.** `shared/menu.ts` becomes the menu of the kit in place, so the pages that use it and the
   plugins' `Dialogs.menu` do not change.
3. **The focus is the risk.** After a menu or a dialog has gone (by Esc, by a choice, by a press outside, or because another one
   took its place), the next letters go where they went before: in a terminal, into the program of the tab on the screen. A key that
   is still held down does nothing. D-050, D-051, D-053 and D-055 stay as they are. Real presses check this in the smoke, and we try
   the menu by hand before the merge.
4. The branch has a probe page and four smoke files of its own, about 2,500 lines. They do not come to `main` as one more run. What
   only real presses can show moves into the smoke of the page that uses the part.
5. The select list and the switch stand in Settings, which gets its new design later. They hold nothing.

### 4.3 The list of tabs (step 10)

Pictures: `list-of-tabs.png`, and the whole window in the three themes, `window-termius-dark.png`, `window-light.png`,
`window-dark.png`.

1. **Three groups,** each with its count: "Needs you", "Working", "Quiet". Then "Pages" and "In background", as today. A tab has one
   row, in one group. An empty group is not drawn. "Needs you" cannot be folded.
2. **One rule says who needs the person.** It grows out of `fits` in `plugins/dashboard/collect.js` and moves into one module for
   main, the pages and the Dashboard, so every count in the program is the same.
   - **Needs you:** the agent waits for an answer, stopped with an error or did not start. Also an answer that ended with a
     question, but only until the person has opened the tab: agents often end with a polite question, and those must not stay on top
     for good. For a tab in the background the rule is the same: when it needs the person, it stands here and not in its own group,
     and its words say "in background". A press shows it.
   - **Working:** the agent works, or its question is with the main session (t2125).
   - **Quiet:** all the rest: ready, finished, a plain terminal. A finished tab that the person has not opened yet has a bold name.
   - A lost link to the daemon moves no row. The rows say it where they stand.
   - Main tells the page two things it does not know today: `unseen`, which the daemon sends already (t1470), and `isHushed`
     (`main/sound.ts`).
3. **A row:** the sign of the state, the name with its marks, under it the state in words, at the right the name of the agent. The
   words have the whole second line, and go on to a next one when they do not fit. They come from what main has (`hook`, `reply`,
   `stateAt`): "Asks to run a command", "Asks a question", "Stopped with an error", "Working, 3 min", "Ready, 4 min ago". Minutes, not
   seconds, drawn by the 15-second timer of the bottom line. "Running the tests, 12 s" of the first mockup needs a new hook of the
   agent, so not now.
4. **The signs** (a bubble, an octagon, a ring, a check) replace today's in `shared/states.ts`, so both windows have the same. They
   are drawn after Lucide (ISC licence), in today's colours. A state is always a shape and words, never a colour alone. In Light the
   words take the colour of the text, because the colours of the states are too pale for words there. Lucide's licence goes into
   `THIRD-PARTY-NOTICES.txt`: three of its icons are in the program already, and the file does not name it.
5. **No row jumps under the hand.** Inside a group the order is the person's own, as today. A row goes to "Needs you" at once, and
   to another group when the new state has held for a second. While the pointer moves over the list, and for a second after, nothing
   moves. The row of the open tab does not move because the person looks at it, only when its state changes.
6. **What the first mockup left out, and what must stay.** It is drawn now:
   - the own colour and icon of a tab: a small tile before the agent's name, only when they are not those of its kind;
   - the marks after the name (no permission questions, the warm-up with its reason, the main tab, a companion, "nobody to tell"),
     drawn as icons and not as text. They are quiet in colour; only those that warn are amber;
   - the cross, in the place of the agent's name while the pointer is on the row; the menu by a right click, folding, dragging inside
     a group, a drop on a part of a layout, the mark of a tab that is seen in another part;
   - the button that hides the panel, and the one over the terminal that shows it again;
   - the address of a site tab, and the sign that an agent works in it;
   - "connecting…", and the reason of a tab that did not start;
   - `data-sid` on every row: main looks for it before it shows a tab.
7. **What goes, because no theme shows it since 1.4.0:** the strip of tabs with its "+", the button and the list "in background: N",
   the head "Terminals" with its number, the buttons "+ Claude", "+ Codex" and "+ Shell", the second "Settings" at the bottom of the
   panel, the plain name in the title. Nine smoke files press the tabs of that strip today. From now on they press the rows, as a
   person does.
8. **The keyboard:** one Tab stop for the list; ↑ ↓ Home End move; Enter shows the tab; the Menu key and Shift+F10 open its menu; F2
   renames it; Esc goes back to the terminal. Ctrl+PgUp and Ctrl+PgDn go to the row above or below as the list shows it. One new key
   leads from a terminal to the list: propose one that no program in a terminal needs.
9. **"Projects" below the list** gets the same look: the project's tile, its name, and "1 needs you" or "2 working" in words. Its
   menu, its order, its height and Ctrl+1 to Ctrl+9 stay. The tile has a new recipe (`docs/design/README.md`), in both windows.
10. **The size:** the panel is 288 px wide, as drawn, and 240 px as today in a window narrower than 1,200 px. The text sizes are in
    `rem`, as drawn. Nothing that holds text has an exact height. The header and the line over the terminal take the drawn sizes too,
    so that the window is of one piece. In that line the sign of the state stands in place of the dot in the tab's colour. Nothing
    else of them changes.
11. **The proof** in the request: pictures in the three themes, in Ukrainian and in German, with the text at 125 %, in a window of
    1,000 px, with ten tabs.

### 4.4 The bottom line (step 11)

Picture: `bottom-line.png`.

1. **Left:** git, as today: the branch, the changed files, the commits ahead and behind. **Right:** for a Claude tab the time of the
   cache, then the limits of one agent: its name, a bar, `5h 72% · 1h 40m · 7d 38%`. The middle one is the time to the reset and has
   a sign.
2. **Whose limits:** those of the open tab's agent, also of one that was started by hand in a terminal. With a plain terminal or a
   page open: those of the agent that was open last.
3. **A press on the limits** opens a menu: "This tab's agent" or "All agents", and "Continue after the limit resets…". While that is
   on, or a tab waits for the reset, the line says so as today, with "Cancel".
4. **No number is not a zero.** "No data", "the reset has passed" and old numbers with their time stay three different things, as
   `limitsParts` has them.
5. **Hints:** each part has a full sentence on hover and on keyboard focus, and the same words as its name. One Tab stop for the
   line, ← → between the parts, Esc closes the hint. The kit has `Toolbar`, `Tooltip` and `Meter` for this.
6. **Less room:** the bar goes first, then the agent's icon takes the place of its name, then the words of git are cut.
7. **The number of terminals and "N waiting for you" leave the line,** because the list says it. But when the left panel is hidden,
   the line says "N need you", and a press shows the panel: otherwise nothing in the window would say it.
8. Git and Limits stay plugins and draw in their place `bottom`. The line of a person's own plugin stays. `<body>` keeps the class
   `waiting`: the frame of the project blinks by it.

### 4.5 "New tab" in groups (step 12)

Picture: `new-tab.png`, with the keys and with what makes an item appear.

1. **Groups:** "Agents" (after Codex the other agents that are turned on, then the named ones in a menu beside it), "Without an
   agent", "Special", and "Add an agent…" last. Each item says in a short line what it does. "Claude without permission prompts" is
   marked by a sign and by words.
2. The other items of the plugins (Git, Markdown, Prompts) stand in one menu beside it, "Another page", after "Browser".
3. "Turn on change history" leaves this menu, because it opens no tab. It stays in the menu of the project.
4. **Mend with it:** started with `--project`, the program has no handler for `projects:canHistory` until the Projects window was
   opened once. So "Turn on change history" never shows in that window, and the console says "No handler registered".

## 5. Roadmap

### 5.1 `kermach code` (#449, step 5)

We read it next. One thing before that: its five test files add 2.5 minutes to every run. Three tests of
`roadmap-codemap-web.test.mts` take 48 of the 135 seconds here (Linux), because they start the command anew for each question, one
of them 270 times. Ask the module, and start the command once for each kind of answer. Together the five files should add less than
a minute.

### 5.2 The board (`improve/board`, step 6)

1. **It brings** the search over the cards and the similar titles; who checks a card, and by what command; priority and complexity;
   the goal of a project with its conditions; the list of documents (`kermach docs`); clear refusals of `kermach roadmap answer`;
   and the ground for cards in a copy of the project, which nothing opens yet. D-089 and D-095 are accepted.
2. `main` comes in first (12 files conflict). In `main/worktree.ts` the rule of #445 stays: no settings file outside git gets into
   the history of a project.
3. We read first: what a line of a card, of a goal or of `documents.jsonl` from someone else can make the program do, and
   `main/worktree.ts`.

### 5.3 The board by state and the check command (`improve/window`, step 7)

1. It comes on top of step 6, when that one is in `main`.
2. **We have read how the consent is kept** (`check-allow.js`), and it is right: in the data folder of the program, one file for a
   project; it ends when the command changes; it holds for the command of the whole project too. It stays so.
3. In the request, name every place that starts a check command and where its consent comes from. One test opens a project of
   someone else with all kinds of commands in it, presses nothing, and nothing starts.
4. The row of the register takes D-098 and is accepted.
5. The words for the person are «ви» and "Sie", as in most of the program. Five old Ukrainian texts still say «ти» (one in the
   bottom line, four in the Dashboard); they change with step 10, and the German ones beside them.

## 6. Tests and CI

### 6.1 `static` in parts, first (step 4)

`static` is the longest job, so every request waits for it. Its step with the unit tests took 4 minutes on 27.12 (`5c9478d`) and
takes 7 now (`7e5e166`). By their own runs, `improve/code` adds 2.5 minutes, `improve/board` almost 4 and `improve/window` 2.5. With
all three, a request would wait 17 minutes in place of 8.5.

- **The goal:** no job over 7 minutes, a whole run under 8.
- The tests that start git, a shell or the `kermach` command go into jobs of their own.
- The names of the required checks stay. The check of the life edges still sees the whole set.

### 6.2 New tests

1. One behaviour, one test, at the lowest level that can see it.
2. A test starts a process only when the process is what it checks.
3. No tables of sizes, places and corners.
4. A request says how many seconds it adds to the run. More than 30 needs a reason.

### 6.3 Fewer old tests (step 14)

In this order. Each request names what goes and what holds the same behaviour now. Nothing here holds the release.

1. **The list of old functions,** `renderer-inventory.test.mts`: before step 10. `docs/renderer-inventory.md` stays as the picture
   of the old windows, and nobody updates it.
2. **The runs on the old daemon:** the jobs `scenarios (legacy)` and `ported (legacy)`, and the three tests of `cross-version`. What
   people need of it stays: the installer smoke updates from 1.0.9 while its old daemon runs with a tab open.
3. **The eight unit files that read the text of the old daemon:** their answers become fixed values.
4. **The recorded sessions, again, from the tag `v1.4.0`,** after step 7. The 664 exceptions and the 117 moved entries go. From then
   on a new record is allowed when we have read its difference.
5. **The records of the old windows** go with the part that gets its new form: now the states, the rows of the list, the menu and
   "New tab".
6. **The 21 ported checks,** one by one: the useful ones move to the scenarios.
7. **The copy of the old daemon,** last, when nothing reads it.

## 7. Speed and memory

**The base is 1.4.0 from now on.** The comparison with 1.1.1 and 1.2.0 ends.

1. We measure once, on the build that ships, on our desktop, in about half an hour. For that `perf-gate.cjs` gets two sides,
   `--base` and `--main`, one sitting of nine values a side, and a `sum` that accepts so few.
2. **It stops the release only** when a window is empty for more than 100 ms (the median), or when a start or a new tab is more than
   50 % slower. From +10 % on: an issue, and we decide later.
3. The start of main has no limit of its own any more. A request that makes main load more before the first window shows the list of
   the modules, as today.
4. The memory hour stays, at +10 %. You run it on the laptop, on the build.

## 8. The release (step 15)

1. A build `next-v1.5.0-1` when steps 1 to 11 are in. Rostyslav looks at the board, the list and the bottom line in it. We take an
   hour in `pnpm start`.
2. The tag `v1.5.0` and the draft, with the updates from 1.0.9, 1.1.1, 1.2.0, 1.3.0 and 1.4.0.
3. Rostyslav installs `Kermach-Setup.exe` from the draft, after a copy of `%APPDATA%\Kermach`, and works in it with his agents for a
   couple of hours.
4. **It is published only after both have said how it went.**

## 9. Small faults, on the way

Only when small. None of them holds the release.

1. **#422, the most useful one:** the terminal opens a system font for the signs that `Kermach Mono` lacks (`⎿ ⏺ ⏵ ✻ ✳` and others).
   On our desktop that is about half a second at each opening of a window with an agent. A small font of our own with these signs
   would end it; its licence must allow that.
2. #354 (a rename that fails once leaves `sessions.json` old), #385 (marks for an agent that is being closed), #412 (the hint of a
   link).
   **Done:** #354 and #385. #412 waits: xterm keeps the cell of the last link in a private field, there is no small way.
3. The reason why an agent did not start has a Russian «и» in the other three languages too: "no codex.exe и codex.cmd in PATH"
   (`main/find-program.ts:139`). With step 10, which shows the reason in the row.
4. Automations of a project with a network path can hold the whole program for about 20 seconds when the server does not answer:
   the path is read in the main process. Read it outside the main process, with a limit of time.
   **Done:** the server is asked first, for 3 seconds at most; a silent one is left out of the round.
5. After a restart of the program the tab of a card can come back under a new id. The board knows the tab by its id: when the
   checker returns the card for rework, it does not find the tab and gives the card to the person, and the agent does not go on by
   itself. Nothing is lost. 1.3.0 did the same. The board follows the tab to its new id.
   **Done:** the program tells the board the old id and the new one of each tab that came back.
6. A tab that did not start is counted in the list of its window, but not in the Projects window and not on the Dashboard: these two
   count the sessions of the daemon, and such a tab has none. Main knows the reason only while the window is open
   (`main/terminals/state.ts` `notices`), so the count needs the project of the tab there and a word to both when it changes.

## 10. Not in 1.5.0

- The question of an agent as a card with buttons, the new Settings, the new Projects window, the Conversation view, colours by
  project.
- The plugins' panels on the kit (about 11,000 lines): each with its own rewrite.
- The logs in English: after the new record of the sessions.
- What `docs/plan-migration-05.md` §8 lists.

## 11. Decided here, and still open

**Decided.** Rostyslav sees points 1 to 3 in the build and can still change them. His answers go into the table of the Ukrainian file.

1. An answer that ends with a question needs the person until he has opened the tab. The Dashboard counts it longer today and takes
   the new rule.
2. The own colour and icon of a tab stay, but small.
3. The bottom line shows the limits of one agent, and all of them by a choice.
4. The Conversation view (#432): you bring it onto the new pages after 1.5.0, with its author named in the commits. None of the
   three things that #432 asks about comes with it.

**Open, for Rostyslav:** which line shows that a project needs the person, the numbers 1 to 7 on the board "To choose: the line and
the top bar" of the mockups. Until then the frame blinks as today. It holds nothing.
