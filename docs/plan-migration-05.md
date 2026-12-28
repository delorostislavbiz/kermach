# Plan: Migration 05 — the app's two windows on Effect UI, behind one adapter

> **For the LLM executor.** This is your task and the **only plan to execute** once it is on `main`. Read it fully before
> changing anything. Earlier plans are history; their ground rules still apply unless §1 changes them.
> **Read first:**
> - `docs/answers-05-outline.md` (the owners' decisions; this plan carries them out and cites them as «answers §n»);
> - `docs/answers-05-spikes.md` («spike answers §n»);
> - `docs/migration-05-spikes.md` (your spike) and `docs/renderer-inventory.md` (your inventory);
> - `docs/plan-migration-05-outline.md` (your own input, superseded wherever the answers differ);
> - `docs/main-design.md` §1 (the contract and the adapter), `docs/main-architecture.md`;
> - `docs/adr/0006-test-gates-and-flake-policy.md`, `0007-main-architecture-and-ipc-contract.md`,
>   `0008-plugin-interface-v1.md`;
> - `CONTRIBUTING.md`;
> - `docs/for-context.md` and answers §5.4: the freshest Effect references, every API checked at the tag of the
>   version in the lockfile.
>
> If this plan and the code disagree, the code wins: stop and report.

---

## 0. Why this plan exists

### 0.1 Where we are (checked 15.12.2026, `main` = `a72fba9` plus `docs/answers-05-spikes.md`)

- **1.2.0 is published** (15.12): main in TypeScript and the typed IPC contract. `main` is ahead of it by items 21–22,
  which ship in the next release.
- **The contract:**
  - `contract/` describes every channel: six `RpcGroup`s, 93 channels, 14 event channels;
  - `main/ipc/adapter.ts` is the only place that registers IPC, and every call passes `sender.allowed`;
  - the preload is typed from the contract (`satisfies KermachBridge`).
- **The renderer is still the legacy JavaScript**, about 8,100 lines:
  - the project window: `index.html` with `project-page.js` (2,815 lines), `dialogs.js` (1,696), `terminal.js`
    (1,049), `layout.js`, `right-resize.js`, the shared layer, and the browser plugin's `window.js` (1,626) by a fixed tag;
  - the projects window: `projects.html` with `projects-page.js` (1,357), loaded from `file://`.
- **The inventory** (`docs/renderer-inventory.md`):
  - 114 behaviour rows and 253 rows in all;
  - 216 of them have no test;
  - no test clicks through either window.
- **The spike** (branch `m05/spike-csp-adapter`, `b376ed1`, never merged) proved three things:
  - the production CSP on both new pages;
  - a `UiRpc` query over the adapter, kept fresh by `term:changed`;
  - the devtools workbench answering over MCP, with nothing of it in the build.
- **Perf:** in the D-031 measure, main is +8.3 % cold, +5.8 % warm and +9.0 % with three tabs against a fresh 1.1.1.
- **`effect` 4.2.1** is in the lockfile and is the latest on npm. `main` of `effect` is ahead (`Query.invalidate`,
  `@since 4.2.2`).
- **Nothing measures the terminal in the renderer yet** (answers §6 (4) is not done). S1 does it.

### 0.2 The owners' decisions (answers of 15.12)

| Topic | Decision | Where |
|---|---|---|
| Scope | The project window and the projects window, rebuilt in `renderer/next/` on Effect UI. Same look, same behaviour: not a redesign. The plugins' own windows (`automations`, `dashboard`, `tasks`, the snapshot editor) are not in 05 | answers §3.1 |
| Switching | Whole windows behind a setting, never old and new code in one page. Channel `next` on the new page first; stable on the legacy page until that window's parity | §3.2 |
| Transport | Today's IPC. The adapter is a `UiRpc` flat client over `window.kermach`; no `MessagePort` | §3.3, spikes §2 |
| Errors | The wire keeps 1.2.0's error shape through 05. The adapter lifts them onto the error channel (one helper, with a type test). Errors move onto the wire **after 05** | §3.4, spike answers §1.3 |
| Window state | Main keeps the shell's four `localStorage` preferences. The plugins' window parts keep their own; D-021 is narrowed to those keys and waits until after 05 | §3.5 |
| First paint | One async first read before the mount; no `sendSync` in `renderer/next/` | §3.6 |
| Build | Vite through Vite+, ESM, into `renderer/dist/`, served from `kermach-app://app`. The new projects page loads from the scheme; the window leaves `file://` with its legacy page (S10) | §3.7 |
| Look | Kermach's own CSS and theme variables; no Tailwind | §3.8 |
| Terminal | The island of §3.9; hidden tabs keep streaming | §3.9 |
| Plugins | The v1 host, exactly; user plugins in their Worker, unchanged | §3.10 |
| Language | English is the source language: a scripted pass, in steps of its own | §3.11 |
| Bad payloads | Report mode through 05. Refusing is decided at the removal of the legacy pages, from the journals | §3.12 |
| Devtools | A browser workbench with the fake adapter. Not in the Electron window; never in a build | §3.13 |
| Perf | The rule of 14.12 for main's start; an A/B of the setting on the stable flip build: only a row more than 50 % worse than the legacy page stops | §4.1, answers-05-s9 §3 |
| Releases | `main` stays releasable. Both windows flip in stable in one release (the owners, 23.12.2026: «Prepare the stable flip as a draft PR, both windows in one release»); S10 removes both legacy pages in one release after it (the owners, 24.12.2026) | §5.2 |

### 0.3 Not in this plan

- The plugins' own windows and their preloads.
- Daemon protocol v2.
- Main Architecture Evolution, with the 57 files of `test/unit/main-node-debt.ts`.
- Errors on the wire (after 05). The lift stays until then.
- D-021 for the plugins' keys.
- `PluginLifecycles`.
- `"type": "module"`.
- The tests in TypeScript run by Node, beyond new tests being `.mts`.
- The journals in English.
- Capabilities and permissions for user plugins.
- The `macos` merge.
- Performance work beyond the gate of §4.

---

## 1. Ground rules

**Unchanged:**
- English commits and comments; the app's strings stay as they are, apart from S3.
- Windows first.
- Secrets are never logged.
- Kill by PID as a tree, never by image name, and check that nothing is left.
- Never touch the stable app, Rostyslav's live data or his working daemon. Every test entry point goes through
  `test/guard.cjs`.
- A dependency upgrade is its own commit. A runtime dependency change needs the owners' OK. `effect` stays pinned.
- Programs are started by their full System32 path (`main/processes.ts`).

**Changed or new:**

1. **Pull requests on `main`, titled `m05: <step> <what>`,** each green on the gates of §3, merged by the executor
   (`--merge --delete-branch`; auto-merge once the owners turn it on). Tags and releases are the owners'.
   - **Size:** hours of work, many commits inside.
   - **Local checks first:** the ones the change touches.
   - **Red after merge:** a revert or a fix within the hour.
2. **Behaviour is preserved.** Every intended change, every legacy bug fixed on the way, and every difference the oracle
   accepts gets a D-entry in `docs/divergence-register.md`, from D-032 on, with a test that was red first.
   - **A visible change** (look, text, a key, a menu, an order) also needs Rostyslav's OK. Ask for it in the Ukrainian
     report, in his words, with a picture where it helps.
   - **The OK is required before the stable flip, not before channel `next`:** that is where he looks at the new window,
     and nobody gets it until we cut a `next-v*` build (`docs/answers-05-s9.md` §3.1, §4.4, §5.6).
3. **The scope fence:**
   - `renderer/next/`;
   - `renderer/` (the legacy pages only in S10, apart from the twins of §3);
   - `contract/` (the first read, the preferences, the setting);
   - `main/`: window loading, `sender.ts`, the settings group for the preferences, the first read's handler, and S3's
     strings;
   - `plugins/`: S3's strings and `plugins/translate/` only;
   - `build/`, `scripts/`, `test/`, CI and `docs/`.

   Not `daemon/`: the wire is frozen.
4. **No environment variable selects the page.** The environment reaches every tab and agent (ADR 0004's reasoning).
   The spike's `KERMACH_NEXT_PAGES` is replaced by the setting and the command-line switch of §2.6.
5. **Stop and ask** when:
   - the design note is ready (S2);
   - a row of the parity list cannot be kept, or a visible change is needed;
   - a perf row is over its limit;
   - the wire with the daemon would change;
   - a v1 host behaviour cannot be kept;
   - an `effect` upgrade is wanted;
   - the workbench or the devtools would need anything in the Electron window;
   - a step needs more than twice the effort it looked like.
6. **Reports** go to `docs/migration-05-report.md` (+ `.uk.md`), a section per step. The Ukrainian copy carries
   Rostyslav's steps: drafts to install by hand, OKs asked for, drops proposed.

---

## 2. What is built

### 2.1 The tree

```
renderer/next/
  project.html, projects.html     the two pages, each with its production CSP in a <meta>
  workbench.html                  development only (S4), never built
  src/adapter/                    the only reader of window.kermach: the flat client, the lift, a service per domain,
                                  the event hub, the term:data split, and fake.ts (the fake layer of tests and the workbench)
  src/shared/                     look, i18n, keys, dialogs, icons: what both windows use
  src/projects/                   the projects window
  src/project/                    the project window: frame, tab list, strip, layout, panels
  src/terminal/                   the terminal island
  src/plugins/                    the v1 host: slots, capabilities, the Worker host of user plugins
  vite.config.ts                  the build (both pages)
  vite.dev.config.ts              the workbench (S4)
  tsconfig.json                   strict, exactOptionalPropertyTypes
renderer/dist/                    the build output (git-ignored by dist/), staged with the app
```

The design note (S2) may change the folders, but not the rules of §2.2–§2.10.

### 2.2 Who owns which state (answers §3.5; `ai-docs/src/90_ui/05_state`)

- **A component's Model** holds interaction only: a drag in progress, an open menu, a typed filter. It is never saved
  and never sent.
- **Window-wide state** (the active tab, the layout in memory) lives in providers: `Component.provide` on the root, or
  rendered around its readers.
- **Data owned by main** is read as a query and changed by a command, through `UiRpc` over the adapter:
  - terminals, projects, settings, the layout file, the four preferences;
  - a change event invalidates by key (`reactivityKeys`, as in the spike);
  - main's answer is the truth, and a component keeps no copy of it.
- **Terminal bytes** live only in the island (§2.7).

### 2.3 The adapter (answers §3.3, §3.4; spike answers §1.3)

- **The flat client.** `(tag, payload) => Effect | Stream` over `window.kermach`, typed from the six groups after the
  `never[]` fix of spike answers §2.
- **The lift is one helper over a group.** For each operation:
  - the same tag and payload;
  - the success without `{ error }`;
  - the error `Denied | IpcError`.

  A type test proves the payloads equal, and that the lifted success plus `{ error }` is the contract's answer, for
  every lifted operation. More error tags (a daemon that is not there, a timeout) only where the design note finds them
  in today's answers.
- **Retries:** reads are retried on a short schedule, on `IpcError` only. `create`, `close`, `write` and every other
  write are never retried.
- **Events:**
  - one subscription per event channel, in the adapter;
  - `term:data` is split by `sid` once, into a queue per terminal;
  - every subscription is removed with its scope.
- **A test:** nothing outside `src/adapter/` reads `window.kermach` or `window.terminalus`, in the way of the layer
  tests in main.

### 2.4 The first read (answers §3.6)

- **A new contract entry** (its name and group in the design note) answers in one call: the look, the dictionary, the
  schemes, the version, the tab icons, the four preferences and the setting of §2.6.
- **The page mounts after it.** No flash of the wrong colours (t257), no untranslated frame (t258).
- **If the A/B shows this costs first-window time,** `settings:look` and `settings:dict` may stay sync for the new
  pages, with the numbers in the report. No other sync read is allowed in `renderer/next/`.

### 2.5 The four preferences (answers §3.5)

- **The keys:** `kermach.rightWidth`, `kermach.sideOff:<project path>`, `kermach.rail` (with the old `kermach.railOff`)
  and `kermach.grpOff`.
- **Main keeps them** in a file of its own in the data folder, written the way settings are written. The design note
  names the file.
- **Reading and writing:** they are read by the first read and as a query, changed by commands, and announced by a
  change event.
  - Today `kermach.rail` is read again on the `storage` event, so another window follows a change. The change event
    keeps that.
- **The import:** on the new page's first run, it imports the four once from its own `localStorage` (the origin
  `kermach-app://app`) and writes a mark in main's file.
- **What does not move:** the plugins' window parts keep their `localStorage`. The preload's carry-over
  (`storage:legacy`, t1409) is unchanged.

### 2.6 The setting, the pages and the sender check (answers §3.2, §3.7; spike answers §1.1)

- **The setting:** `ui: "legacy" | "next"` in the settings. A command-line switch overrides it for tests and the A/B.
  - The default is `next` in channel `next` once a window's new page is usable.
  - The default is `legacy` in stable until that window flips (S9).
- **Each window reads it when it opens** and loads either its legacy page or `renderer/dist/<page>.html` from the scheme.
  - The legacy projects page stays on `file://`, as it is. Moving it would touch main's start, where the cold first
    window has 10 ms of headroom, and that page keeps nothing in `localStorage` apart from `theme.js`'s one-time mark
    (spikes §1.2).
  - The new projects page has the spike's CSP: `worker-src 'none'` and `connect-src 'none'`.
- **No control in the interface,** unless Rostyslav asks for one. The Ukrainian release notes say how to go back.
- **The sender list:** the narrowed list (from the pull request of spike answers §1.1) gets the two new pages, from the
  scheme only, in S4. Its test refuses every address of spikes §1.3.

### 2.7 The terminal island (answers §3.9)

- **xterm lives in a `Mount`,** created on mount and disposed with the element. xterm and its addons come from the bundle,
  not from `node_modules` at run time.
- **The output:** from the adapter's queue for its `sid`. No fixed batching delay: it drains what is queued and never
  waits.
- **Snapshot, then follow on attach.** The design note writes down the order: how main delivers the replay, and how the
  adapter holds live data until the replay is written.
  - A test writes output during the attach and checks that nothing is lost and nothing comes twice. It is red first
    against a wrong order.
  - It runs on the adapter, with a fake writer in place of xterm. The island in a real window is covered by the second
    driver.
- **Hidden tabs keep streaming:** no pause on hide, no replay on show.
- **Kept from `terminal.js`** (inventory §4, X1–X12):
  - WebGL only for visible tabs (Chromium allows 16 contexts a window), given back after leaving the screen;
  - the cursor and size rules copied from the daemon (X2);
  - keys, paste, selection, file drop, links and their menu, the image card;
  - the redraw (Ctrl+Shift+R, t1230), and the tab buffer read (t1231).

### 2.8 The plugin host (answers §3.10)

- **The v1 host of ADR 0008, exactly:** `makeHost` and `makeCaps` of inventory §8.1–§8.2.
- **Slots:** `side`, `right`, `bottom` and `pages` are imperative islands (`Mount` or custom elements).
  `host.pages.addButton`/`removeButton` become messages into the shell's model.
- **Every built-in plugin's window part loads,** the browser's `window.js` among them (today a fixed tag,
  `index.html:215`). The design note says whether through the loader or its own tag.
- **User plugins** run in their `blob:` Worker with `renderer/plugin-worker.js`, unchanged (inventory §8.3), and the
  project page's CSP keeps `worker-src 'self' blob:`. The pre-04 fixture loads.

### 2.9 Look, text and keys (answers §3.8, §3.11)

- **The CSS:** today's CSS files and theme variables (`theme.css`, `ui.css`, `ui-kermach*.css`, `ui-deck.css`,
  `ui-glass.css`, `ui-studio.css`), the `themes` plugin's schemes and user themes.
  D-090 replaces this from 1.4.0 on: three themes, no schemes, and `ui-kermach*.css` are the only sheets of a look.
  - The new pages link the same files.
  - A rule is changed only for a D-entry.
- **No Tailwind.** `effect/ui/kit` components may be used, styled by these files.
- **Text:** the new pages are written with English texts and dictionary keys. The i18n keys test (T8) covers
  `renderer/next/`.
- **Keys and menus:** the keys of inventory §7.1 and the menus of §7.2, one module each, so the Mac line can map Cmd
  later.

### 2.10 The workbench (answers §3.13)

- **`vp dev -c renderer/next/vite.dev.config.ts`** serves `workbench.html` on `127.0.0.1:5174`, as the spike did:
  - `strictPort`;
  - `DevToolsVite.plugin({ overlay: true, hot: true, dispatch: false })`;
  - the dev CSP is the production one, with `connect-src` set to `'self'` and only `ws://127.0.0.1:5174`,
    `http://127.0.0.1:4774` and `ws://127.0.0.1:4774`.
- **It runs the screens over `fake.ts` and fixture data.** It never reads `window.kermach`, a real data folder or a
  secret.
- **The app's windows always load built pages,** never the dev server.
- **Its two dev dependencies** stay at `effect`'s version and are upgraded with it.
- **`Case`s:** the states of a screen are written as `Case`s next to it. The workbench shows them, and the tests use
  them.
- **The MCP server** at `http://127.0.0.1:4774/mcp` is for the executor's own session. It is not committed.
  `dispatch` stays off unless a step needs it, and the report says when.

---

## 3. Test gates (ADR 0006 holds)

| Layer | What | When |
|---|---|---|
| Types | `renderer/next/` in `scripts/typecheck.cjs`, 0 errors. `experimentalApiUsage` and `unstableApiUsage` off there (spike answers §1.2); every other diagnostic on. The `schemaClassMissingBrand` suggestions are followed or answered with a reason | every push |
| Lint | `renderer/next/` out of the `LEGACY` list of `vite.config.ts`: 0 type-aware warnings. The 62 warnings of 04's converted code are a ceiling that only goes down: each is fixed when a step touches its file, and a fix that changes behaviour is a D-entry | every push |
| Unit | the lift's type test; the adapter-only test; the sender test; the import of the preferences; the setting's choice of page | every push |
| Components | Stories, Scenes and Plays (`effect/ui/testing`) over the fake layer, `.mts` under vitest. They run on `TestHost` and `TestHtmlHost`, which need no DOM; a DOM library is added only if a test needs one, in its own commit. **Every inventory row gets a test named by its row id** (S, P, X, W, B, H, the keys, the menus, the storage keys), in the step that builds the row. The inventory's `Test` column is filled in as rows land | every push |
| Transcripts | the sessions, unchanged, on the legacy pages; the baselines are never re-recorded | every push, while the legacy pages exist |
| Second driver | the same sessions' user steps on the new pages, over `data-testid`s. The daemon, files and machine-edge records are compared with the same baselines; the IPC part is compared as the design note says. Every accepted difference is in `divergences.json` under a D-number | every push, from S5 |
| Golden and ported | unchanged | every push |
| Window checks | the checks that read a window's DOM (inventory T1 `t1315-moved`, T2 `t-warm-tab`, T6 `plugins-pre04`) and the smoke that opens windows (T4 `app-smoke`, T5 `listeners`, T7 `theme-moved`) run on the legacy pages unchanged, and each has a twin for the new pages. (Answers §4.2 named `t334-states`; the inventory shows that it never loads a page.) | every push |
| Build | every staged page carries its production CSP; the staged app has `renderer/dist/` and not `renderer/next/`; no devtools code (`ui-devtools`, `@effect-ui`, `4774`) in `renderer/dist/` | every push that builds, and the install smoke |
| Install smoke | `release-stable` and `release-win`: install, run, update from 1.0.9, 1.1.1, 1.2.0, 1.3.0 and 1.4.0, uninstall; the new pages load in the installed app | on installer changes and tags |
| Island | the attach test of §2.7; hidden tabs keep streaming; WebGL given back off screen | every push, from S6 |
| Perf | §4 | the steps named there |
| Memory | `scripts/` gets an hour's run: tab churn and output in a project window, the renderer's working set sampled. It passes when the value at the end is within +10 % of the value at ten minutes, and the listener and timer counts are back to their start | S9, on the flip build |

The flake policy, the leftover guard and the quarantine are those of ADR 0006.

---

## 4. Perf (answers §4.1)

- **Main's start:** main against 1.2.0, the release users run, with the setting at `legacy`: within +3 % on every gate row
  of `docs/main-design.md` §10, the two sittings pooled (answers-05-gate §2; confirmed in answers-05-s5 §4).
  - **The check of a pull request** that touches main's start is a trace in its description: the modules loaded before
    the first window, with their own time, against 1.2.0's.
  - **The timing** is run by the owners on their desktop, at the end of each step that merged such a pull request and on
    the stable flip build before its tag: `scripts/perf-gate.cjs`, whose `sum` prints this verdict first and ends with 1 when
    it does not pass. A row over +3 % stops the next step until the owners decide.
  - **1.1.1 is reported, not gated.** Until 16.12.2026 the rule was +10 % against a fresh 1.1.1.
- **The new pages: an A/B of the setting.** It runs on the same build, in the same sitting, alternating, with the quiet
  wait.
  - **The rows:**
    - the first window, cold, warm and with three tabs;
    - the third tab attached;
    - the memory 8 s after the first window;
    - the echo in the renderer and the throughput (S1).
  - **The limit (answers-05-s9 §3, 23.12.2026):** a row stops the flip only when the pooled median of the new page is more
    than 50 % worse than the legacy page's; exactly 50 % passes. A row from over +10 % to +50 % is written down with both
    numbers, goes into one issue with the label `after-05`, and nobody optimizes it in 05. The gap guards
    against an empty window: `fp_ms − window_ms`, from the window to the page's first paint, on both new pages. It stops the
    flip when its pooled median is over 100 ms (the owners, 24.12.2026, in place of answers-05-s9 §3.4). The time to the
    texts, `fcp_ms − window_ms`, is printed only. Optimizing is not a goal of 05.
  - **When:** one measurement for each stable flip, on the build that ships. Channel next has no speed gate: a flip there
    merges on green CI.
- **The flip's build** is also measured against a fresh 1.1.1. That number is reported, not gated.

---

## 5. Steps

Each step ends green on §3. Pre-releases of channel `next` carry the new pages for the owners to use as they grow.

**Before S0:** the three pull requests of spike answers §4 are merged:
- the narrowed sender list;
- the bridge's `never[]` fix;
- the `@effect/tsgo` exclude removed.

**S0 — Housekeeping.**
- `package.json` 1.3.0.
- `docs/migration-05-report.md` (+ `.uk.md`), with §7 of this plan as its checklist.
- The register opened at D-032.
- If `effect` 4.2.2 or later is published by now, ask for the upgrade (answers §5.3). Otherwise stay on 4.2.1.

**S1 — The terminal measure, on the legacy page** (answers §3.9; it was §6 (4)). A script in `scripts/` measures, in
the built app's project window:
- the echo: a key into xterm by `sendInputEvent`, until its echo is drawn;
- the throughput: a few MB poured into one tab and into three, the time until xterm has parsed it, and the renderer's
  CPU.

It takes the setting from the start, so S6 and S9 run it as an A/B. The first numbers go in the report. No product
code changes.

**S2 — The design note → STOP for the owners' OK** → `docs/renderer-design.md`. It covers:
- the tree and the services (§2.1–§2.3), and the lift helper;
- the first read's contract entry (§2.4);
- the preferences' file and events (§2.5);
- the setting and its command-line switch (§2.6);
- the island's attach order and its test (§2.7);
- the plugin host, with the browser's window part (§2.8);
- the second driver: the `data-testid` scheme, and how the IPC part of a session is compared;
- the build and the staging (§3, «Build»);
- the order of S5–S8, if it differs.

**S3 — English as the source language** (answers §3.11), its own pull requests. It may run beside S4–S5.
- The text in the code of `main/` and `plugins/` becomes English, from `en.json`; `ru.json` is written from today's
  texts.
- Under `--lang ru` the texts are the same, so no transcript moves. Check `test/transcripts/record.cjs` for pinned
  strings first; the `WORKER` string stays.
- The legacy pages are not converted: they go in S10.

**S4 — The build and the frame.**
- **Dependencies, in their own commit:**
  - `@effect/ui-devtools` and `@effect/platform-node` as dev dependencies, at `effect`'s version;
  - `redis` marked an optional peer (spike answers §1.4).
- **The build:**
  - `renderer/next/` with its `tsconfig`, the lint carve-out and the typecheck project;
  - the Vite build into `renderer/dist/`, called by the build and by `build/stage.mts`;
  - `renderer/next` in `SOURCE_DIRS` of `build/app-files.mts`, so its sources are not shipped;
  - the stale-build check covers `renderer/dist/`.
- **The pages:** two empty new pages with their CSP, loaded from the scheme; the legacy projects page stays on
  `file://`. The setting and its switch (§2.6). The sender list grows by the two pages.
- **The adapter** (§2.3), the first read (§2.4) and the preferences (§2.5): the main side and the contract.
- **The workbench** (§2.10).
- **The gates:** the Build tests of §3, and the main-start measure.

**S5 — The projects window to parity** (inventory §5, W1–W20, and the shared rows it uses).
- Every row gets a test with its number.
- The second driver runs the `projects-window` session.
- The twins of T1 and T2 cover its part.
- The A/B of §4.
- Its parity list is green, or the drops are OK'd by Rostyslav.

Its stable flip waits for the project window: both windows flip in one release (S9).

**S6 — The terminal island** (§2.7), inside a minimal new project page.
- The attach test, red first.
- The X rows' tests.
- The echo and throughput A/B of S1's script.

**S7 — The project window:** the frame, the header and panels, the tab list and the strip, the layouts and the Ctrl+Tab
walk, the dialogs, the keys and the menus (inventory §2, §3, §7). Each row gets a test with its number.

**S8 — The plugin host** (§2.8).
- Every built-in plugin's window part, the browser's among them (inventory §9).
- The user plugin Worker and the pre-04 fixture: T6's twin.
- The second driver runs the `plugins` and `project-three-tabs` sessions.
- The A/B of §4 for the project window is not part of S8: it is measured on the stable flip build (`docs/answers-05-s9.md` §3.2).

**S9 — The flips.** Both windows flip in stable in one release. Each window is ready when:
- its parity list is green;
- its A/B is within the limit;
- the memory hour passes (the project window);
- Rostyslav has answered the list `docs/migration-05-parity.uk.md`;
- one planned hour on an installed `next-v1.3.0-3` (`b9c8410c`), aimed at what the tests don't see, has passed. The owners
  tell its result.

The planned hour replaces the days of use of `docs/answers-05-s9.md` §4.4 and §5.6. The owners, 26.12.2026: «the days of use
before the stable flip become one planned hour on an installed next-v1.3.0-3 (b9c8410c), aimed at what the tests don't see».

The flip is one release:
- the owners tag it;
- Rostyslav installs the draft's installer by hand and uses it for a couple of hours;
- the install smoke updates from 1.0.9, 1.1.1 and 1.2.0;
- the flip build is measured against a fresh 1.1.1 and reported;
- if `effect` has a newer release, the upgrade is asked for before the tag (answers §5.3).

**S9 is closed.** 1.3.0 was published on 26.12.2026 (tag `v1.3.0` on `36b5b71`). Three things of this list went another way:
Rostyslav's couple of hours on the draft did not happen before the publishing, `effect` 4.2.2 was not raised before the tag,
and the short measurement had no 1.1.1 side (`docs/answers-05-s10.md` §6). The report says it in «S9».

**S10 — The legacy pages removed,** both in one release, after the stable flip is published (the owners, 24.12.2026).
- **When it is merged** (the owners, 26.12.2026; this changes `docs/answers-05-s10.md` §4.2): «the merge no longer waits for the
  use of 1.3.0, the next release does». #427 goes first, then #428.
- **Deleted:** the legacy page's HTML and scripts. `renderer/plugin-worker.js` stays, and so does the CSS the new pages
  use.
- **The lint list:** take `renderer/next/src/shared/css/**` out of the lint `LEGACY` list (`vite.config.ts`). Once the legacy
  CSS is gone, those files are no longer copies of it (answers-05-s5 §6.3).
- **The sessions** now run only through the second driver, against the same baselines.
- **The sync channels the new pages do not use** leave the contract, and the channel-set test follows. `storage:legacy`
  stays with the carry-over.
- **The payload check** is decided from the journals of 1.2.0 and later (answers §3.12): refused, as a D-entry, red
  first, or kept in report mode with the reason.
- **The legacy window checks** and their twins become one set, on the new pages.

**S11 — Docs** (it does not have to wait for the flips: the owners, 23.12.2026):
- the report in English and Ukrainian;
- ADR 0009, the renderer: Effect UI, the adapter, the setting and the workbench;
- `docs/architecture.md`;
- the register;
- `docs/renderer-inventory.md` with its `Test` column filled in;
- `docs/for-context.md` at the commits last read;
- the outline of what comes after 05 (§8).

---

## 6. Releases during 05 (answers §5.2)

- **`main` stays releasable,** with stable on the legacy pages until the stable flip (1.3.0). The owners may tag a release from
  `main` at any step; 1.3.0 also ships items 21–22.
- **A fix of 1.3.x** is made on `release/1.3.x` from the tag `v1.3.0` and cherry-picked to `main` (the owners, 26.12.2026). From S10
  on, `main` has no legacy pages, so a fix of 1.3.x is not released from `main`.
- **1.4.0 was published on 28.12.2026** (tag `v1.4.0` on `7e5e166`), so both removals of S10 are out. `main` is open for 1.5.0.
- **A fix of 1.4.0** is made on `release/1.4.x` from the tag `v1.4.0` (the owners, 28.12.2026).
- **Every release's install smoke** updates from 1.0.9, 1.1.1, 1.2.0, 1.3.0 and 1.4.0. Once a release is published, it joins the
  `--from` list.
- **The stable flip of both windows is one release, and each removal is its own release.** Its Ukrainian notes say what
  changed for the person and how to go back (the setting while the legacy page exists, the previous installer after).

---

## 7. Definition of done (checked by script where possible)

- [ ] **Both windows run on Effect UI** from `renderer/dist/`, in stable and in `next`. The legacy pages and their
      scripts are gone; `renderer/plugin-worker.js` stays.
- [ ] **The adapter:**
  - [ ] only `src/adapter/` reads `window.kermach` (a test);
  - [ ] the lift is one helper with its type test;
  - [ ] no write is retried;
  - [ ] `renderer/next/` makes no `sendSync`, apart from those of §2.4, if the numbers kept them.
- [ ] **The preferences:** the four are in main, imported once, followed across windows. The plugins' `localStorage` is
      untouched.
- [ ] **Parity:**
  - [ ] every row of both windows' lists is done with a test named by its id, or dropped by Rostyslav in the
        Ukrainian report;
  - [ ] the inventory's `Test` column is filled in.
- [ ] **The island:**
  - [ ] the attach test (red first) is green;
  - [ ] hidden tabs stream;
  - [ ] WebGL is used only on screen;
  - [ ] the X rows are kept.
- [ ] **Plugins:** every built-in window part, the pre-04 fixture and user plugins in the Worker work; the v1 host is
      unchanged.
- [ ] **Security:**
  - [ ] the sender list accepts exactly the app's pages;
  - [ ] every staged page carries its production CSP;
  - [ ] no devtools code is in a build;
  - [ ] the projects window is off `file://`.
- [ ] **Text:** the source language is English, `ru.json` exists, and the i18n keys test covers `renderer/next/`.
- [ ] **The gates of §3 are green,** the second driver and the window checks' twins among them. No transcript baseline
      was re-recorded.
- [ ] **Perf:**
  - [ ] no row of the A/B of the stable flip build is more than 50 % worse than legacy, for both windows; the rows over +10 % are
    in the `after-05` issue;
  - [ ] the main-start rule held on every pull request that touched the start;
  - [ ] the stable flip build's numbers against 1.1.1 are reported;
  - [ ] the memory hour passed.
- [ ] **Releases:** the stable flip of both windows is published, and the removals are published.
- [ ] **Docs:** the report (English and Ukrainian), ADR 0009, `architecture.md`, the register, the inventory and
      `for-context.md`.

---

## 8. After this plan (not to do now)

| Next | Scope |
|---|---|
| — | **Errors on the wire:** into `Rpc.make`'s `error`, and the lift goes |
| — | **Main Architecture Evolution:** `docs/main-architecture.md`, and the 57 files of `main-node-debt.ts` |
| — | **The plugins' own code in TypeScript:** their windows (`automations`, `dashboard`, `tasks`, the snapshot editor) on the adapter's model, D-021 for their keys, then capabilities and permissions for user plugins |
| — | **`PluginLifecycles`** with deadlines (its two known cases) |
| — | **Daemon protocol v2;** pause-and-resume for hidden tabs only if the numbers ask |
| — | **The journals in English,** with the oracle recorded once more; the `.cjs` harnesses as `.mts` |
| — | **`"type": "module"`,** when no CommonJS `.js` is left |
| — | **The `macos` merge,** onto the new pages: the Conversation view and the rest of inventory §10, with `kermach.cv.<sid>` kept by main like the four preferences |
| — | **The workbench inside Electron,** only if the owners decide it: source-tree runs, a wider sender check, and its own tests |
