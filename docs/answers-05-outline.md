# Answers to the outline of Migration 05: the owners' decisions for the plan — 15.12.2026

From the project owners. Applies to `docs/plan-migration-05-outline.md` as it is on `main` at `5eba39b` (written in S12
of plan 04, 14.12). Checked against the code at `5eba39b`, against `effect` at the tag `effect@4.2.1`, and against `main`
of `effect` at `a6b739c299` (15.12).

The outline is input. This document is what the owners decided from it. The owners write `docs/plan-migration-05.md`
from these decisions, the spike's findings and the renderer inventory (§6). **Until that plan is on `main`, the executor
does only §6.**

## 1. What holds in the outline, and what is out of date

**Holds:** the scope table (§2), the three decisions of 13.12 (§1), the draft go/no-go (§4), and the after-05 list (§5).
They are carried below, some of them changed.

**Out of date.** The plan replaces the outline, so the outline is not edited.
- **§0:**
  - S10 is done, with the D-031 measure too;
  - ADR 0007 and ADR 0008 are Accepted (#95, #85);
  - items 1–22 are answered and done.

  What is open of 04 is not code: publishing 1.2.0, the six reboot runs and two ticks in the report. None of it holds
  05 back (§5.2).
- **§3:** items 1–3, 5 and 7–10 are done. Two items remain: 4, the lint warnings (§4.5), and 6, D-021 (§3.5).

## 2. Corrections, checked in the code

1. **The projects window is still on `file://`.** `main/projects-window.ts:795` calls `loadFile`. Only the project window
   is on `kermach-app://app` (t1404, `project-window.ts:158`). Vite builds ES modules, and Chromium does not load module
   scripts from `file://`. So the new
   projects page moves to the scheme, and `sender.allowed` (`main/sender.ts`), which accepts `index.html` and
   `projects.html` from the renderer folder, must accept the new pages and nothing else.
2. **`renderer/index.html:215` loads `../plugins/browser/window.js` by a fixed tag.** The new shell has to load the browser
   plugin's window part too, through the plugin loader or its own tag (§3.10).
3. **The four plugin windows have a `window.kermach` of their own.** These are the windows of `automations`, `dashboard`
   and `tasks`, and the browser's snapshot editor. Their preloads (`plugins/*/preload.cjs`, `editor-preload.cjs`) expose a
   small `kermach` object beside their own names.
   - The outline's «no call of `window.kermach` in `plugins/`» holds only for plugin code.
   - So the go/no-go rule needs a scope (§4.4).
4. **The transcript sessions click the page's own elements.** `test/transcripts/drive.cjs` clicks through
   `executeJavaScript` and polls the DOM; it does not call the bridges. The conclusion holds anyway: a new page needs its
   own driver (§4.2).
5. **The go/no-go has no start row,** but the gate measures `ready-to-show` of the first window, and the new page is on
   that path (§4.1).
6. **Nothing measures the terminal in the renderer.** `scripts/perf-hops.cjs` measures the echo at the daemon's client.
   No tool measures a key typed into xterm until its echo is drawn, or the time for a large output to be drawn. So
   «at least as good as today» has no number yet (§3.9).
7. **Four things are missing from the outline:**
   - the refusal of bad payloads, decided in 05 from the journal (`answers-04-s2.md` #4; §3.12);
   - English as the source language, a step of 05 after 1.2.0 (`answers-04-s3.md` §3; §3.11);
   - Effect UI's devtools (notes §4.4; §3.13);
   - the `macos` line's renderer work (§5.5).
8. **Effect, checked at the tag and at `main` of `effect`:**
   - **There is no `MessagePort` protocol.** `RpcServer` has the Socket, WebSocket, HTTP, Stdio and Worker-runner
     protocols, and `RpcClient` has HTTP, Socket and Worker. It is the same at `main`.
   - **`UiRpc` needs no RPC protocol at all.** `QueryService`, `StreamService` and `CommandService` take a client service.
     Its value may be an object client or a flat function `(tag, payload) => Effect | Stream` (`UiRpc.ts`, type `Client`,
     `@since 4.2.1`). So `UiRpc` runs over today's IPC through the renderer adapter.
   - **The docs run ahead of the release.** `Query.invalidate` is `@since 4.2.2`: it is on `main` (#11646) and not
     released. At 4.2.1 there is `Query.invalidatesEntry` and a Command's `invalidates`.
   - **4.2.1 is still the latest `effect` on npm** (published 06.12). `main` is 60 commits ahead, several of them in
     `effect/ui`: VirtualList, Toast, Router and MarkdownParser fixes.

## 3. The owners' decisions: what 05 builds

### 3.1 Goal and scope

- **05 rebuilds the app's own two windows** in `renderer/next/` on Effect UI:
  - the project window: `index.html`, `project-page.js`, `terminal.js`, `dialogs.js`, `layout.js` and the rest;
  - the projects window: `projects.html`, `projects-page.js`.
- **Same look, same behaviour. Not a redesign.**
  - Every visible change is a D-entry. The register goes on at D-032.
  - Every visible change needs Rostyslav's OK, asked for in the Ukrainian report.
- **The plugins' own windows are not in 05.** These are `automations`, `dashboard` and `tasks`, the browser's snapshot
  editor, and their preloads.
  - They are plugin code, and they already speak only through `plugin:call`.
  - They are rebuilt with «the plugins' own code in TypeScript» after 05.
  - This replaces «05, which rebuilds those windows» in `answers-04-s2.md` #2.
- **Not in 05 either:**
  - daemon protocol v2;
  - Main Architecture Evolution, with the 57 files of `test/unit/main-node-debt.ts`;
  - i18n beyond §3.11;
  - capabilities for user plugins;
  - `PluginLifecycles`;
  - D-021 for the plugins' keys (§3.5);
  - `"type": "module"`;
  - the journals in English;
  - the `macos` merge.

### 3.2 Whole windows behind a setting, the channel `next` first

- **A window loads either the legacy page or the new one.** Old and new code never share one page. This replaces notes
  §4.2, «mount into a region of the existing page»: the tab state would live in two places.
- **The switch is a setting** (for example `ui: "legacy" | "next"`). Main reads it when it opens a window, and a command
  line switch sets it for tests.
- **The defaults:**
  - in the channel `next`, the new page, from the first window that is usable;
  - in stable, the legacy page until that window's parity list is green (§4.3).
- **No control in the interface,** unless Rostyslav asks for one. The Ukrainian release notes say how to go back.

### 3.3 The transport: the adapter over today's IPC; no `MessagePort` spike

This replaces the transport spike of plan 04 §0.2 and §8.
- **The renderer adapter is a `UiRpc` client over `window.kermach`:** a flat function from an operation's tag and payload
  to an Effect, typed from the six `RpcGroup`s.
- **What the spike was for becomes a check in the CSP branch (§6):** `term:list` as a `UiRpc.QueryService`, kept fresh by
  `term:changed`, over the adapter.
- **Why a `MessagePort` transport is dropped:**
  - it would mean writing a protocol by hand on `effect/rpc`, which ships none;
  - it would repeat the sender check for every port;
  - it would have to be simpler than a client of a few dozen lines that already works;
  - the data plane stays raw either way.
- **Only if the check fails for a reason a transport would fix** does the `MessagePort` spike come back, and then the
  owners decide.
- **The sender check stays as it is:** `sender.allowed`, and the project taken from the sender's window, never from the
  payload.

### 3.4 The adapter and errors

- **The adapter is the only reader of `window.kermach`.** One folder, `renderer/next/adapter/`. A test checks this, the
  way the layer tests do in main.
- **One service per domain, tagged errors.** Never retry `create`, `close` or `write`. Idempotent reads are retried on a
  short schedule.
- **The error shape on the wire stays as in 1.2.0 through 05.** The legacy page reads the same channels until it goes.
  The adapter turns the errors inside the success unions into the `error` channel, on the renderer side.
- **Errors move onto the wire,** into `Rpc.make`'s `error` (design §1.3), with the step that removes the legacy page
  (§5.1), or after 05. The plan says which.

### 3.5 Window state, and D-021

Main already keeps most of a window's state, in the data folder:
- its place and size (`windows.json`);
- its tabs (`tabs\<project id>.json`);
- its split layout (`tabs\<project id>.layout.json`);
- the settings (`settings.json`).

Only four small preferences of the shell are in the page's `localStorage` today:
- `kermach.rightWidth`: the width of the right panel, one for all windows;
- `kermach.sideOff:<project path>`: whether the side panel is hidden, per project;
- `kermach.rail`, with the older `kermach.railOff`: the rail's settings, one for all windows;
- `kermach.grpOff`: the collapsed groups of the tab list, one for all windows (t2108).

**Main keeps these four for the new pages,** beside the files above, and writes them the way settings are written.
- They are read as a query, through the `settings` group and the first read (§3.6), and they are changed by a command.
- In Effect UI's terms, main owns the value. A component's Model holds only the interaction, such as a drag in progress,
  and sends the command when the drag ends (`ai-docs/src/90_ui/05_state/10_who-owns-the-state.ts`).
- On its first run, the new page imports the four from its own `localStorage`, once. The origin is the same,
  `kermach-app://app`.

**The plugins' window parts keep their own `localStorage`.**
- `history`, `prompts` and `roadmap` keep a filter and their open tab there (`plugins/*/window.js`).
- That is plugin code under the frozen v1, so it stays.
- The new pages keep the same origin, so these values survive the switch.

**D-021:**
- the shell's own state leaves `localStorage`, so the cut-off risk no longer touches it;
- for the plugins' keys, the risk stays as it is in 1.2.0. D-021 stays open with that narrower scope and goes on the
  after-05 list, with the plugins' own code;
- the carry-over in the preload (`storage:legacy`, t1409) is left as it is. The new page's own code never reads it.

**The alternative is rejected:** keeping all of it in `localStorage`, and fixing D-021 in 05 (`legacy-storage.done` only
once a later launch sees the mark, about 150 runs red first). It keeps the cut-off risk for the shell and costs more.

### 3.6 The first paint: one read before the mount

- **The new pages get one async first read** before they mount: the look, the dictionary, the schemes, the version, the
  tab icons, the window state and the setting of §3.2.
  - It is a new contract entry.
  - `renderer/next/` makes no `sendSync`.
- **The condition:**
  - no flash of the wrong colours (t257);
  - no untranslated first frame (t258);
  - no later first window (§4.1).

  If the async read costs first-window time, the new page may read `settings:look` and `settings:dict` sync, and the
  report says so with the numbers.
- **The six sync channels** stay for the legacy page until it goes. `settings:schemes` and `settings:version` are not
  read sync by the new page.

### 3.7 The build

- **Vite, through Vite+, builds the renderer only,** as ESM. The output lies under the renderer root, so the pages are
  served from `kermach-app://app` (the same origin as today).
- **Packaging:**
  - `build/stage.mts` builds it, and NSIS is unchanged;
  - the staged app carries the bundle, not `renderer/next`'s sources;
  - xterm and its addons come from the bundle in the new page.
- **Types and lint:** `renderer/next/` has its own `tsconfig`, with `strict` and `exactOptionalPropertyTypes`. It is in
  `scripts/typecheck.cjs` at 0 errors from its first pull request, and it has 0 type-aware lint warnings.
- **The CSP:**
  - the Vite dev server is for the browser workbench only (§3.13). The app's windows always load built pages;
  - a test asserts that every staged page carries its production CSP.

### 3.8 The look: Kermach's own CSS

- **Today's CSS and theme variables stay:** `theme.css`, the `ui-*.css` skins, the `themes` plugin and user themes.
  *Replaced on 26.12.2026 by D-090: three themes, no schemes; `ui-studio.css`, `ui-deck.css` and `ui-glass.css` are gone.*
- **No Tailwind.**
- **`effect/ui/kit` components may be used,** styled by Kermach's CSS.
- **`effectcn` is read** for how the kit is used, and nothing is copied from it.

### 3.9 The terminal island

As notes §4.3 and the outline, made exact:
- **The output:**
  - one subscription to `term:data`, split by `sid` once, in the adapter;
  - no fixed batching delay;
  - terminal bytes never enter the UI model.
- **Snapshot, then follow on attach,** written down in the design note. A test writes output during the attach and
  checks that nothing is lost and nothing comes twice; it is red first against a wrong order.
- **Hidden tabs keep streaming** (13.12).
- **What keeps working:**
  - the reattach (Ctrl+Shift+R, t1230);
  - the tab buffer read (t1231);
  - images, links, fit and focus inside the mount.
- **Measured first, on the legacy page,** with a new script (§6):
  - the echo in the renderer: a key into xterm by `sendInputEvent`, until its echo is drawn;
  - throughput: a few MB poured into one tab and into three, the time until xterm has parsed it, and the renderer's
    CPU.

  Then legacy against new, in the same build and the same sitting. The gate is that of §4.1.

### 3.10 Plugins in the new shell

- **v1 is frozen (ADR 0008).** The new shell implements the v1 host exactly.
- **Slots and buttons:** the slots are imperative islands (`Mount` or custom elements).
  `host.pages.addButton`/`removeButton` become messages into the shell's model.
- **Every plugin works in the new shell:**
  - every built-in plugin's window part, the browser's among them (§2.2);
  - the pre-04 fixture;
  - user plugins in their Worker, unchanged (`worker-src 'self' blob:` kept).

### 3.11 English as the source language

This is the scripted pass of `answers-04-s3.md` §3, and it gets steps of its own, not mixed with UI work:
- the text in the code of `main/` and `plugins/` becomes English, from `en.json`;
- `ru.json` is written from today's texts;
- under `--lang ru` the texts are the same, so no transcript moves;
- the strings the recorder pins are skipped: check `test/transcripts/record.cjs` first (the `WORKER` string stays, item 18).

The new pages are written with English texts, and the i18n keys test covers `renderer/next/`.

### 3.12 The refusal of bad payloads

- **Through 05, report mode stays (D-017).** The new pages encode with the contract's schema before they send.
- **Refusing is decided at the step that removes the legacy page,** from the journals of 1.2.0 and later. If the app's
  own pages wrote no D-017 line, invalid payloads are refused, as a D-entry, red first.

### 3.13 Devtools: a browser workbench for development

`@effect/ui-devtools` is on npm at 4.2.1 (06.12), the same version as `effect`. Its README still says to install it
from a snapshot; that is out of date. It has three parts:
- **an overlay in the page:** the message timeline, each component's Model and what changed, the chain of cause and
  effect, Pick (click an element to find the component that drew it) and time travel;
- **`DevToolsVite.plugin`,** active during `vite dev` only. It:
  - adds the overlay without touching the entry module;
  - redraws an edited component in place, keeping its Model and query results;
  - starts the MCP server;
  - can serve a workbench page that shows one `Case` at a time;
- **a local MCP server** (`http://127.0.0.1:4774/mcp`). Its tools let an agent:
  - list the instances;
  - read a Model and the query results, and diff them;
  - find which component drew an element;
  - paint the page as it was at an earlier entry;
  - only with `dispatch: true`, send messages.

**It is used in development, in a browser, not in the Electron window.**
- `vp dev` serves `renderer/next/` at a loopback address. The fake adapter layer of §4.2 and fixture data stand in for
  `window.kermach`.
- That is the workbench where screens are built and where the executor's agent reads their state through MCP.
- **Why not in the Electron window:** the pages there come from `kermach-app://app`.
  - The devtools server accepts WebSocket connections only from loopback origins (`allowed` in
    `packages/ui/devtools/src/internal/server.ts`).
  - The sender check refuses a page served by the dev server.
  - Making both work would widen the sender check, which is a security change. It is not part of 05. If the owners want
    it later, it is a separate decision, for runs from a source tree only.

**The states of a screen are written once, as `Case`s** (`ai-docs/src/90_ui/10_testing/80_case.ts`), next to the
component.
- The same Cases run as Plays under vitest and show in the workbench.
- The states the inventory lists become Cases.

**Two dev dependencies, in their own commit:** `@effect/ui-devtools`, and `@effect/platform-node` (its peer for
`/node`).
- They are pinned to the version of `effect` and upgraded with it (§5.3).
- They are not runtime dependencies: nothing of them ships.

**Never in a staged build.**
- The plugin is active only in `vite dev`, and no production entry imports `DevTools`.
- A test asserts that the staged bundle holds no devtools code and that every staged page carries its production CSP
  (§3.7).

**Safe defaults:**
- `dispatch` stays off unless a step needs an agent to drive a screen;
- the workbench uses fixtures only, never the user's data or secrets;
- the server listens on loopback and has no token, like the Vite dev server itself;
- the agent's MCP entry (`http://127.0.0.1:4774/mcp`) is the executor's own session setting and is not committed.

## 4. How 05 is checked

### 4.1 The perf gate

- **The rule of 14.12 stays.** A pull request that touches main's start, with the setting at `legacy`, is measured
  against a fresh 1.1.1, within +10 %.
  - The headroom is small. In the D-031 measure (#115), main is +8.3 % cold, +5.8 % warm and +9.0 % with three tabs.
    That leaves 10, 24 and 7 ms.
- **Added for the new pages: an A/B of the setting.** It runs on the same build, in the same sitting, alternating:
  - the rows: the first window cold, warm and with three tabs; the third tab attached; the memory; the echo and the
    throughput of §3.9;
  - the limit: each pooled median of the new page is within +10 % of the legacy page's. A row over it stops the flip
    of that window;
  - optimizing is not a goal of 05. It comes later, if the numbers or the users ask for it;
  - together with 04's drift, the new pages may end up at about +20 % against 1.1.1. The owners accept that (15.12);
  - the flip's build is also measured against a fresh 1.1.1, and that number is reported, not gated.
- **Why not the +10 % against 1.1.1 for the flip:** 7 ms of headroom would make a new page that is exactly as fast as
  the old one fail on noise. It would also measure 04's drift, not 05's work.

### 4.2 Tests and the oracle

- **Component tests** with `effect/ui/testing` (story, scene, play) and a fake adapter layer. They are `.mts`, under
  vitest, on every push.
- **The transcript baselines are never re-recorded.**
  - The sessions run unchanged on the legacy page while it exists.
  - For the new pages, a second driver over stable `data-testid`s replays the same user steps.
  - The daemon commands, the files and the edges of the machine are compared with the same baselines.
  - How the IPC part is compared is written in the design note (the first read of §3.6 changes the order of calls).
    Each accepted difference gets its D-number.
- **The checks that click the window run against both pages while both exist.** These are three ported checks
  (`t-warm-tab`, `t1315-moved`, `t334-states`) and four smoke harnesses (`app-smoke`, `listeners`, `plugins-pre04`,
  `theme-moved`).
  - The old checks stay unchanged for the legacy page.
  - Each gets a twin for the new page.
- **The listener test** (close and reopen leaves none) runs for the new pages.
- **«Memory stable over a long session»** is a scripted run of an hour: tab churn and output, with the memory sampled.
  It is a script, not a testing day.

### 4.3 Parity

- **The parity list of a window is its part of the renderer inventory (§6).** A window has parity when every item is
  done in the new page, or dropped by Rostyslav.
- **The executor proposes the drops in the Ukrainian report.**

### 4.4 Go / no-go

The outline's list, with these changes:
- **The start:** the A/B of §4.1 within its limit.
- **`window.kermach`:** read only by `renderer/next/adapter/`. The plugin windows' own preloads are outside this rule
  (§2.3, §3.1).
- **The sender check:** `sender.allowed` accepts the new pages and refuses a foreign page (a test).
- **The CSP:** every staged page carries its production CSP (a test).
- **Parity:** both windows' lists are green.
- **The end state:** the legacy page is removed and the stable flip is published.
- **i18n:** the keys test covers `renderer/next/`.

### 4.5 What 04 left

- **The 62 lint warnings of converted code:**
  - their count becomes a ceiling now, which only goes down, like the type ratchet;
  - they are fixed file by file when 05 touches a file;
  - a fix that changes behaviour (an empty `catch` that starts to log) is a D-entry.
- **The shrink-only lists** stay for Main Architecture Evolution.

## 5. Order, releases and references

### 5.1 The order (the plan numbers the steps)

1. **Housekeeping:**
   - `package.json` 1.3.0;
   - `docs/migration-05-report.md` (+ `.uk.md`), with the done list as a checklist;
   - the register opened at D-032;
   - the ratchet for `renderer/next/` and the lint ceiling;
   - pull requests titled `m05: <step> <what>`.
2. **The design note → STOP for the owners' OK.** It covers:
   - the contract additions: the first read, the window state, the setting;
   - the adapter;
   - the island's attach;
   - the plugin host;
   - the second driver and how its IPC is compared;
   - the build;
   - the order, if it differs from this.
3. **English as the source language** (§3.11).
4. **The build and the frame:**
   - empty new pages for both windows behind the setting;
   - the projects window on the scheme, the sender check and the CSP test;
   - the adapter and the first read.
5. **The projects window** to parity. It is the smallest, and it has no terminals.
6. **The terminal island,** measured against the legacy terminal.
7. **The project window:** the tab strip, the panels, the dialogs and the layout.
8. **The plugin host.**
9. **Parity, the A/B measure,** and the stable flip in a release.
10. **The legacy page removed,** with:
    - the errors onto the wire (§3.4);
    - the payload decision (§3.12);
    - the sync reads gone.
11. **Docs:**
    - the report;
    - ADR 0009, the renderer;
    - `architecture.md`;
    - the register.

### 5.2 Releases during 05

- **1.2.0 is published on its own.** 05 does not wait for it.
  - A 1.2.x hotfix is made on `release/1.2.x` from `v1.2.0` and cherry-picked to `main`.
- **`main` stays releasable,** with stable on the legacy page. The owners may tag 1.3.0 from `main` whenever they want: it
  also ships items 21–22.
- **The install smoke of every release** updates from 1.0.9, 1.1.1 and, once published, 1.2.0.
- **The pre-releases of the channel `next`** carry the new pages, on by default, for the owners to use.
- **The stable flip of a window** comes in a release whose draft Rostyslav installs by hand and uses for a couple of
  hours, as with 1.2.0.
- **The legacy page is removed** in the release after the flip, once the flip is published.

### 5.3 The version of `effect`

- **The renderer and the daemon use one `effect`:** one entry in the lockfile, pinned.
- **An upgrade is its own pull request,** and it needs:
  - the owners' OK (a runtime dependency);
  - the full golden suite;
  - the perf gate;
  - a published release, never a snapshot.
- **Expected at most twice:** at the start of 05, if 4.2.2 is out by then, and before the stable flip.

### 5.4 The Effect references: use the freshest, check at the tag

- **Pull `for-context`:**
  - before the design note, and before each step that writes Effect UI code;
  - `effect` first, `tsgo` second, then `docs-effect`, `effectcn` and `website` with `--ff-only`; `opencode` stays at its
    commit;
  - write the new commits into `docs/for-context.md` and into the report;
  - on 15.12 the owners' copy has `effect` at `a6b739c299` and `tsgo` at `ec086cd0`. The table still says `7e44af16a1` and
    `99d3616e`, of 11.12.
- **Read the freshest sources first:**
  - `effect/ai-docs/src/90_ui` and `effect/packages/effect/src/ui`, with its tests, at `main`;
  - `effectcn` for how the kit is used;
  - `effect/packages/ui/devtools/README.md` for the devtools (§3.13), because `docs-effect` only names the package;
  - then `docs-effect`, which was built on 10.12: where it and the `effect` repository differ, the repository wins.

  Do not write from memory, from blog posts, or from the API facts of notes §1 (they are of 4.2.0 and already partly out
  of date).
- **The code calls only what the bundled version has.**
  - Look each API up at the tag of the version in the lockfile:
    `git -C ../for-context/effect show effect@4.2.1:packages/effect/src/ui/Query.ts`.
  - The `@since` line of each export says when it came (§2.8: `Query.invalidate` is `@since 4.2.2`).
  - Where the freshest docs need an API the bundled version lacks, use what the tag has, or ask for the upgrade (§5.3)
    in the report.
- **`tsgo`** is read for the checks of the Effect language service. `@effect/tsgo` 0.78.0 is the latest on npm, so there
  is no upgrade today.

### 5.5 The Mac line

- **The `macos` branch changes the renderer.** In its 17 commits that are not on `main` (12.10–18.11), it adds the
  «Розмова» view (`renderer/chat.js`, 690 lines, and `chat.css`) and edits 8 more files under `renderer/`.
- **These are ported onto the new pages** when the line merges after 05, not onto the legacy page.
- **The inventory lists the Mac renderer's features** (§6), so that the new shell leaves room for them.
- **No Mac work in 05.**

## 6. For the executor now, before the plan

1. **Pull `for-context` as in §5.4:** `effect`, then `tsgo`. Update the table in `docs/for-context.md`.
2. **One spike branch, `m05/spike-csp-adapter`, pushed without a pull request and never merged:**
   - the one-day CSP check of notes §4.1, on both windows, with the projects window moved to `kermach-app://app`. It
     checks that:
     - module scripts and their chunks load;
     - xterm and its webgl addon load from the bundle;
     - the user plugin Worker starts;
     - there is no `unsafe-eval` and no Node built-in;
     - `connect-src 'none'` is kept;
     - the sender check accepts exactly the new pages;
     - any scheme privilege added is named, with its reason;
   - the adapter check of §3.3, with `term:list` and `term:changed`;
   - the workbench of §3.13: `vp dev` with the fake adapter for that screen, `DevToolsVite` on, and the MCP server
     answering `list_instances` and `get_state`.

   The findings go in `docs/migration-05-spikes.md`, in a docs pull request that names the branch and its commit.
3. **The renderer inventory, read only** → `docs/renderer-inventory.md`. For both windows, it lists:
   - every visible behaviour, with its t-number;
   - the `window.kermach` calls;
   - the keys and the menus;
   - the `localStorage` keys and the sync reads;
   - the plugin host API in use;
   - the test that covers each item, or none;
   - and, apart, what the `macos` branch's renderer adds.
4. **The terminal measure of §3.9, on the legacy page,** as a script with its first numbers. It changes no product code.
5. **What is left of 04:**
   - tick «install smoke on a release» with the tag run `49406894547`;
   - after 1.2.0 is published, add `v1.2.0` to the `--from` list of `release-stable.yml`.

Not yet: `renderer/next/` on `main`, the version bump, and the English pass. They wait for the plan.

## 7. For the owners

**Decided here against an earlier word, and confirmed by the owners on 15.12:**
- §3.3: no `MessagePort` spike (plan 04 §0.2, §8);
- §3.1: the plugin windows are out of 05 (`answers-04-s2.md` #2);
- §3.2: whole windows, not regions (notes §4.2);
- §3.5: the shell's four preferences move to main. It fits Effect UI: the state is read like any other query through
  `UiRpc`, and it is written by a Command. D-021 is narrowed to the plugins' keys and moves after 05 (corrected 15.12,
  16:50: the first version said «superseded»);
- §4.1: the A/B gate for the new pages, at +10 % against the legacy page.

**For the second owner:** before the first 05 code lands, tell him about §5.5.

**Unchanged:**
- publish 1.2.0, then the tag ruleset;
- auto-merge;
- delete `kermach-next` (`92cd838`);
- the release entries of the five broken pre-releases;
- the `@effect/tsgo` age-exclude block;
- the six reboot runs.
