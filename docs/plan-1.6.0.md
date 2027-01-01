# Plan: 1.6.0

> **For the executor.** This is your task for 1.6.0. Read it whole before you begin.
> If the plan and the code disagree, the code wins: stop and say so. "We" are the owners' side, a "request" is a pull request.
>
> **For Rostyslav** there is a short version: `docs/plan-1.6.0.uk.md`. The two files change together.

Written on 01.01.2027, on `main` = `a3a97ba`. 1.5.0 is published; 1.5.1 and 1.5.2 go out before 1.6.0.

## 1. What 1.6.0 is

**You see at once what needs you, and how far the work is.**

- **Roadmap:** how important a card is, the documents of the project, its goal with milestones.
- **The Projects window:** all that needs the person stands on top, from every project.
- **Settings:** a search, eight clear sections, the font and the shell of the terminal, text up to 200 %.
- **Inside:** the first panels on Effect UI.

**How it differs from 1.5.2.** 1.5.2 gives every window the new look by styles alone; what stands where does not change. 1.6.0 brings what
styles cannot do: new parts, new places, new abilities. So Projects and Settings change twice, and that is meant.

**What holds the release: steps 1 to 7.** All the rest goes with it when it is ready, and into the next release when it is not.

## 2. The steps

| Step | What | Where it is on 01.01.2027 | You merge it | Status |
|---|---|---|---|---|
| 1 | Roadmap: the importance of a card (§4.1, D-108) | your branch, built | after our word | on a branch, both owners said yes on 01.01.2027; goes in after the tag `v1.5.2` |
| 2 | Roadmap: the documents (§4.2, D-109) | your branch, built | after our word | on a branch, both owners said yes on 01.01.2027; goes in after the tag `v1.5.2` |
| 3 | Roadmap: the goal, shown (§4.3, D-112, D-113, D-115) | your branch, built | after our word | on a branch, both owners said yes on 01.01.2027; goes in after the tag `v1.5.2` |
| 4 | The Projects window (§5, D-127) | new | after our word | on a branch, both owners said yes on 01.01.2027; goes in after the tag `v1.5.2` |
| 5 | Settings in the new form, with the search (§6.1, §6.2, D-128) | new | after our word | on a branch, built; the last checks are going on |
| 6 | Settings: the font and the shell of the terminal (§6.3, §6.4, D-128) | new | after our word | on a branch, built; the last checks are going on |
| 7 | Settings: text size, zoom, motion (§6.5, D-128) | new | after our word | on a branch, built; the last checks are going on |
| 8 | High contrast in every window (D-118) | your branch, done | after our word | on a branch, ready; its request opens after the tag `v1.5.2` |
| 9 | Prompts, Files and Limits on Effect UI (D-116, D-119, D-121, D-122) | your branches, done | after our word, one request each | on branches, ready; their requests open after step 8 |
| 10 | The limits line for accounts that pay by usage (D-120) | your branch, done | on green CI | on a branch, ready; its request opens after step 9 |
| 11 | The actions of the goal in its window (§4.4, D-123), the goal in the task of an agent (D-124), the check of a condition by a command (D-125) | drawn | after our word | the parts without a window are on branches; both owners said yes to the drawing on 01.01.2027, the window can be built |
| 12 | The left panel can be made wider (§7.1) | not decided | | |
| 13 | The test builds, the hours of use, the release (§9) | | the owners make it | |

**The order.** First your Roadmap parts (1 to 3), then Projects (4), then Settings (5 to 7). 8 to 10 are ready, so their requests can be opened
as soon as 1.5.2 is out, in this order: 8, then 9, then 10.

## 3. Rules while it is built

1. **Nothing of 1.6.0 goes into `main` before the tag `v1.5.2`.** Until then it stays on branches on top of 1.5.2.
2. **After that `main` can be released after each merge.** No half of a new window goes in.
3. **A fix of a published version goes before everything else.** While `main` holds nothing of 1.6.0, it is made on `main`. From the first merge of
   1.6.0 on it is made on `release/1.5.x`, which you cut from the last tag, and comes to `main` too.
4. **"After our word":** a draft request on green CI, then we read it. We look first at what starts a program, at what the folder of a project can
   make the program do, and at what is written to the disk.
5. **What comes with the folder of a project is only text** until the person says yes on this computer.
6. **The drawing decides the look, the code decides the behaviour.** The boards are the pages "(1.6.0)" of
   [`docs/design/kermach.fig`](design/README.md). Both owners accepted them on 01.01.2027. What a drawing does not show (keys, focus, loading, an
   empty list, a long name, a narrow window) you decide after today's window and say it in the request. If a drawing is wrong, say so: it is
   mended first.
7. **The proof of a new window:** a `Case` for each state that is drawn, with the same made-up data; pictures beside the drawing in the three
   themes, in Ukrainian and in German, with the text at 125 %; and the list of `board.mjs --compare`, if your trial shows that it helps.
8. **Stop and ask** when a step needs more than twice the work it looked like, or when the wire with the daemon, a runtime dependency or the
   contract of people's own plugins would change.
9. **The register:** the next free number is D-130. A row only for a change that the recorded sessions show, or one that takes something away
   from a person.
10. **The table of §2 is the report.** Fill in "Status" in the request that finishes the step, in both files. What people see gets its lines in
    `docs/release-notes/1.6.0.md` and in `FUNCTIONS.md` in the same request.
11. **Security has a list of its own, which is not public.** Nothing of it goes into a request, an issue or a commit before our word.
12. **The rest stays:** `CONTRIBUTING.md`, and §3 of `docs/plan-1.5.0.md`.

## 4. Roadmap

Boards: "Roadmap, the milestone", "Roadmap, no goal yet", "The goal of the project", "The goal, an error in the file", "The goal, not written
yet", "Documents", "A card, importance and difficulty"; for §4.4 the eight boards under them, from "The goal, to approve" to "The goal, lists and
states".

**The edges of the inner pages** (the goal, the documents): text at 16 px on both sides; fields, buttons and boxes at 12. The signs stand in one
column with the tick of the top row, their words in the next one, 24 px further. "…" stands under the cross.

### 4.1 The importance of a card (step 1)

1. In the row: an arrow up in the colour of the text, only for a card of high importance. Its hint says "Importance: high" and the reason. Amber
   stays for "needs you" and for a warning.
2. In the open card: two quiet lines, the importance and the difficulty, each with its reason.
3. Important cards stand first in their group, and a wave takes them first. A dependency is stronger than that.

### 4.2 The documents (step 2)

1. "Documents" is a line in "Materials" with its count. It opens a page: a search in the names and the texts, then the name, the date, the
   folder, the kind and the cards of each document. Old ones stand in a group of their own at the end.
2. A file that is gone, or that leads out of the project, says so in words and does not open.
3. The page writes nothing.

### 4.3 The goal, shown (step 3)

1. With a goal: one box above the phases, the milestone in force with its place ("2 of 3") and its conditions ("1 of 3 done, 1 dropped"). A
   dropped condition is never counted as done.
2. Without a goal: nothing above the phases, only the line "The goal of the project, not written" in "Materials".
3. The page of the goal: the result, the milestones, the conditions with their checks and their cards. The milestone in force is open.
4. An error in the file says first what is wrong and then what to do. The words have the colour of the text, only the sign is red. A file that
   was not read is never shown as "no goal".

### 4.4 The actions of the goal (step 11)

1. **One quick button on a condition:** "play" runs its command, the tick says that the person has checked it. All the rest stands behind "…":
   of the condition, of the milestone, of the goal. "Open the file" goes there too; the page with an error keeps its button.
2. **A form stands at its place** and asks what the drawing shows before anything is written. Only the text of the goal has a page of its own.
   What is typed is never lost: not by an error, not when the file changed meanwhile.
3. **A goal that nobody has approved on this computer** is seen by the agents, but none of its commands runs. When the file is changed outside the
   window, the approved goal stays in force until the person accepts the change; "Restore mine" keeps the other text in a file of its own.
4. **Only a press of the person starts a command,** and it needs two consents: the goal, and the command with its pattern, as in a card. The words
   are those of a card.
5. **Files changed after a check:** the condition stays counted and says so. Closing the milestone runs such a check again first and closes only
   when it passes. It names the cards that are not finished and can begin the next milestone.
6. A "done" of the person stays when the check is red later, with a warning beside it. In a copy of the project there are no actions.

## 5. The Projects window (step 4)

Board: "Projects window". The page is on Effect UI already (`renderer/next/src/projects/`), so this is new markup and not a rewrite.

1. **"Needs you" on top, from all projects,** with its count. A row: the tile of the project, the name of the tab, the project and the agent, the
   state in words with its sign, how long it waits, one button. Nothing waits: the whole block is gone.
2. **Who needs the person** is said by the one rule of 1.5.0 (`docs/plan-1.5.0.md` §4.3, point 2), so this window, the list of tabs and the
   Dashboard always have the same count.
3. **The button opens the tab at its question.** "Answer" for a question or a permission, "Open" for an error. Nothing is approved and nothing is
   written to an agent from this window.
4. **A project in the list:** tile, name, path; then its states as signs with words ("1 needs you", "2 working"); at the right its agents ("3 Claude,
   1 Codex, 1 terminal"). Without tabs: "No open tabs". In a wide window the path takes the room that is left over.
5. **On the left:** all, working, pinned, the groups with their counts, "New group". **At the top:** the search (Ctrl+K) and "Add a project".
6. **The bottom line:** how many projects and agents, and the limits of all agents, each with its bar, drawn as in the project window.
7. **A tab that did not start is counted,** here and on the Dashboard. It is what was left of 1.5.0 (§9, point 6 there).
8. **Not drawn, so as today in the new parts:** the tiles in place of the list, a narrow window, the first start without projects, dragging.
9. No row jumps under the hand: the rules of §4.3, point 5, of the plan of 1.5.0 hold here too.

## 6. Settings (steps 5 to 7)

Boards: "Settings, Appearance", "General", "Terminal", "Plugins", "Browser", "Agents", "API credits", "Telegram", "search", "lists and states". The
dialog is on Effect UI already (`renderer/next/src/shared/settings/`).

### 6.1 The form

1. **Eight sections,** seven of today and "Terminal". Each has one "Reset", which touches only that section.
2. **Every setting of today stays,** with its value. A row has a name, under it one line that says what it does, and its control at the right.
3. **Words that protect stand in full:** the warning about a person's own plugins and the consent for their `main.js`; who becomes the owner of the
   Telegram bot; where a key or a token is kept. A key is never shown whole.
4. **A state says what to do:** a plugin that is off has "Turn on" in the place of its settings; a key that does not work, a folder that is gone and
   a Telegram group that was not found say it in words.
5. **"Stop all" is red** and says what it closes: the program, the tabs and the agents.
6. **"Frame" stays as it is today** (none, thin, medium, thick). Only how the line looks when a project needs the person is not decided (§10).

### 6.2 The search

It looks in the names, in the lines under them and in the old names, so "font size" still finds what is called "Text size" now. The answer
shows the real rows with their controls, under the name of their section. Nothing found says so in words.

### 6.3 The font of the terminal

1. **The list:** JetBrains Mono thin (today's, the default), JetBrains Mono normal, JuliaMono, Cascadia Code, Meslo LG S DZ. Beside it the size as
   today, and under both a live example.
2. **How:** each font gives only its letters (Latin, Greek, Cyrillic, punctuation), normal and bold, as woff2. The icons and the signs come from our
   own two files, which stand behind it. JetBrains Mono and Meslo are cut to their letters, 0.1 MB together. JuliaMono and Cascadia Code are the
   whole files of their authors, 2.4 MB: their licences reserve the names, and a cut copy may not carry them.
3. **To try first:** the icons behind another font (a font with icons of its own needs `unicode-range`), the size of a cell after the change in a
   tab that is open, the bold letters.
4. Each licence goes into `THIRD-PARTY-NOTICES.txt`. No font is fetched from the network.

### 6.4 The shell of a terminal tab

1. **The list:** PowerShell 7 and Windows PowerShell, only what is installed. It counts for a new tab; open tabs stay as they are. The tabs of Claude
   and Codex start the agent itself and do not change.
2. **The default is PowerShell 7 when it is installed, after the update too** (both owners, 01.01.2027). The notes of the release say it and say how
   to go back, because the profile and the modules of a person can differ.
3. It is started by its full path, never by a short name. Look where the installer and where the Store put it.
4. The line for `$OutputEncoding` (t875) is for 5.1. The recorded sessions stay with 5.1.

### 6.5 Text, zoom, motion

1. **Text size and zoom are two settings.** The text size is added to the one of Windows and changes only words and what stands beside them. The zoom
   changes everything and goes up to 200 %.
2. That needs every size of text in `rem`. 1.5.2 leaves px in Settings, the dialogs, Markdown and the browser. They go with this step.
3. **At 200 % in a window of 1,280 by 720 nothing is lost:** parts may wrap or scroll, but every button can be reached.
4. **Motion:** "As in Windows" or "Less". Less means no turning ring and no sliding; the signs and the words stay.

## 7. On the way

None of it holds the release.

1. **The left panel can be made wider and narrower** (step 12), like the right one: from 220 to 480 px, never so wide that the terminal has less than
   480 px; a double click brings 288 px back; the arrow keys work on the edge; the width is remembered. It waits for Rostyslav's word.
2. **Sizes by name.** The board "Sizes (draft)" on the page "Parts" has a short list: corners, text, heights, icons, the edges of a panel. When both
   owners have said yes, the new windows use only these names, and a test holds it. Old sheets move over when their window is rewritten.
3. #483: the empty window has little room left to its limit. Measure after steps 4 and 5. #482: the heap grows a little.
4. Started with `--project`, "Tasks" does nothing until the Projects window was open once.

## 8. Tests

1. What only a press can show is pressed in the smoke of its window; no new probe pages.
2. The fixtures of the `Case`s are the made-up data of the drawing, so both show the same.
3. One check goes through all windows in high contrast: no icon, tick, chosen row or bar is lost.

## 9. The release

1. **A test build after step 4 and one after step 7,** `next-v1.6.0-N`. Each owner works in each for 30 to 60 minutes.
2. **One measurement on the build that ships,** against the last 1.5.x: it stops the release at +50 % for the first window or at 100 ms of an empty
   window. The memory hour as before, +10 %.
3. **The draft of 1.6.0:** a copy of the data, then at least one to two hours of real work by each owner, and only then the publishing. Longer
   when there is a reason: a fault was found in that time; a check was red and its cause is not known; or the start of tabs, the daemon, the
   update or a person's files changed after the last test build.
4. **Every version before it (1.5.1, 1.5.2):** 30 to 60 minutes by each owner, on the last test build or on the draft.
5. **The time is short, so it has a list.** With each build we write what to try, first what changed. Some of what only days
   can show is held by the memory hour and by the updates in the install smoke, so neither is left out.

## 10. Open, for the owners

| What | Until then |
|---|---|
| How the line around a window looks when its project needs the person (numbers 1 to 7 on the board "To choose") | it blinks as today |
| The sizes by name (§7, point 2) | the numbers of the drawing |
| The width of the left panel (§7, point 1) | 288 px, 240 px in a narrow window |

## 11. Not in 1.6.0

- The question of an agent as a card with buttons, and the Conversation view (#432): 1.7.0.
- Contrast levels and the tint by project: they need an engine for colours.
- The time and the cost of a card: they need new records.
- The other panels on Effect UI: Git, History, Markdown, Credits, Browser, each in the release that comes next after it is ready. Roadmap is the last.
- Shells of one's own (Git Bash, cmd, WSL), a font installed on the computer, the logs in English, the Mac line.
