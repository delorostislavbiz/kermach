# Owners' answers: 1.4.0 and the start of the new look, 26.12.2026

Read: `main` at `416b431`, `improve/design` at `0823ed3`, #436 at `2d14dff`, `effect` at the tag `effect@4.2.2`.

## 1. What 1.4.0 is

1. **1.4.0 comes after one or two days of 1.3.0 in use, with the first part of the new look.** This replaces "the design goes into
   `main` after the tag of 1.4.0".
2. **In it:** S10, the three themes (#436), the updates of the tools and of `effect`, and the restyle of `improve/design`.
3. **The restyle is what the style sheets can give:** sizes, round corners, the panels of the project window with gaps of 8 px,
   the panels and pages of the plugins. The values of Termius Dark do not change. (Corrected on 27.12.2026: the owners and Rostyslav
   agreed on the mockups. Before that this point said "straight corners" and "from edge to edge".)
4. **Not in it:** what needs new markup. From the mockups: the tabs grouped by their state, the list of what needs the person, the status
   line, the agent's question as a card, the new pages of Settings. These come after 1.4.0, window by window.
5. **Before the tag:** a build `next-v1.4.0-1`, and one planned hour of the owner on `pnpm start` at the commit of the build.
   Rostyslav has installed the build and looked through its windows, with clean logs: that is enough for the tag.
   **Before the publishing:** Rostyslav's couple of hours of ordinary work with agents, on the draft of `v1.4.0`. He closes his
   usual Kermach, makes a copy of `%APPDATA%\Kermach`, installs `Kermach-Setup.exe` from the draft over 1.3.0 and works in it; at
   least once he makes a copy of a project and merges it back. Then the logs are read and the draft is published. If he finds a
   fault, the draft is deleted, the fault is fixed and the tag is made again. (Corrected on 27.12.2026: before that this point put
   his couple of hours before the tag, on the installed build.)

## 2. How it is built: the restyle first, the components beside it

1. **Speed decides.** The restyle changes about 320 lines of the app and exists already. Components first would hold 1.4.0 for days.
2. **The components start now, in a branch of their own, only in new files and in the workbench:** the menu, the dialog, the list to
   choose from, the switch. They stand on `effect/ui/kit` of 4.2.2, which gives the keys, the roles and the focus.
3. **They keep today's props and class names** (`shared/menu.ts` and the dialogs), so the style sheets of the restyle serve them too and
   nothing is styled twice. No Tailwind and no second set of styles.
4. **Each one replaces today's in a pull request of its own, after 1.4.0.** The focus of the terminal stays as D-050, D-051 and D-053
   say.
5. The new structure of §1.4 is then built from them.

## 3. The tests while the look is changing

`improve/design` has 319 new lines in the app and 12,120 in the tests. That is the cost to cut, not the time of CI (8 to 9 minutes a run).

1. **No new tables or records of sizes, corners and places** until the new look is ready. Those on the branch stay only if a step of the
   restyle does not have to write them again; otherwise they go.
2. **The records of the live windows** (`legacy-smoke/`) go, window by window, as answers-05-s10 §5 says: the redesign of a window starts
   now with its first change of markup.
3. **What stays:** the behaviour (unit, domain, smoke, transcripts), what the plugins' pages ask main for, and the colours of the three
   themes (`theme-colours.json`).

## 4. The devtools in the app's own windows, for development

Effect UI's inspector, its MCP server and live edits work in the real windows of Kermach: we tried it. One sees each change with real data,
without a build.

1. **We make it, not you.** It becomes a package of its own (`electron-effect-ui-devtools`, by `frappe64`). Do not start it, and do not wait for
   it: the restyle goes on without it.
2. **You get two files from us** when they work on Windows, with a command for them. They are for a run from a working tree only and change no
   file of the app.
3. **The window keeps its address** `kermach-app://app/renderer/dist/…`; only the files behind it come from Vite. The preload and the sender
   check do not change. This corrects answers-05-outline §3.13 and plan §8, where we said that the check must widen.
4. **Never in a build.** `renderer-check.cjs` keeps refusing `4774` and `ui-devtools`.

## 5. The reference sources

1. Pull `effect` first, then `tsgo`, `website`, `docs-effect` and `effectcn`, with `--ff-only`, and write the commits into
   `docs/for-context.md`. Ours: `effect` `81616e7816`, `tsgo` `5fa15bcd`, `website` `b16d7301`, `docs-effect` `a125036`, `effectcn` `8b7c954`.
2. **`effect` there is 63 commits after 4.2.2,** and `docs-effect` is built from it, so both show things that are not on npm (`@since 4.2.3`
   and `4.3.0`). After the update of `effect`, look an API up at the tag `effect@4.2.2`.

## 6. Effect 4.2.2 (#437): merge it, the long runs are not needed

1. **We read the same as you:** `Scheduler.ts`, `Queue.ts`, `MutableList.ts`, `Deferred.ts` and the fiber loop are the same in both versions. The
   new call under `catchCause` is made only when a handler fails.
2. **We measured the part that changed,** on another computer (Linux, Node 24), 28 processes a side, A B B A: the pattern of the dispatcher
   (`Daemon.ts`, `Queue.take`, `ensuring`, `catchDefect`) on `infra/Scheduler.ts`.

   | Median | 4.2.1 | 4.2.2 |
   |---|---|---|
   | a signal in a burst | 519 ns | 511 ns |
   | a signal alone, from the offer to its handler | 1126 ns | 1140 ns |
   | a signal whose handler fails | 4043 ns | 4058 ns |
   | 30 layers built and closed | 50.7 µs | 53.2 µs |

3. **The long runs could not see this.** The echo of a key is about 21.5 ms, and its median moves by 0.4 ms from run to run
   (`docs/migration-04-baseline.md`). The change here is about 0.00001 ms for a signal.
4. **The rule of answers-03-r30 §5 from now on:** the long runs are for a change in the scheduler, the queue or the fiber loop. For any other
   change on the path, a short measure like this one and a green `ci` are enough.
