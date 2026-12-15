# Plan: Migration 04 — main process, preload, tray and `bin/` to TypeScript; the IPC contract; plugin interface v1

> **For the LLM executor.** This is your task and the **only plan to execute** once the owners have accepted it. Read it fully
> before changing anything. Earlier plans are history; their ground rules still apply unless §1 changes them.
> **Read first:**
> - `docs/migration-04-outline.md` (your own input to this plan);
> - `docs/notes-migration-04-05.md` §1–§3;
> - `docs/migration-04-baseline.md`;
> - `docs/adr/0005-cutover-to-the-effect-daemon.md` and `0006-test-gates-and-flake-policy.md`;
> - `CONTRIBUTING.md`;
> - the Effect references in `../for-context/` (`docs/for-context.md`), at the tag of the `effect` version Kermach bundles.
>
> If this plan and the code disagree, the code wins: stop and report.

---

## 0. Why this plan exists

### 0.1 Where Migration 03 left us (checked 13.12.2026, `main` = `deb1fad`)

- **The daemon is Effect** (`daemon/next`, shipped as `dist/daemon-next.cjs`). It goes out as stable 1.1.1, the first public
  release after 1.0.9 (`docs/answers-03-r43.md`).
- **Main is JavaScript:**
  - 61 files and about 15,600 lines in `main/`; the largest are `terminals.js` (2,560), `agents.js` (832),
    `worktree.js` (700), `main.js` (680), `projects-window.js` (648), `telegram.js` (644) and `settings.js` (629);
  - a recorded type baseline of 313 errors, not enforced;
  - started as `main/main.js` straight from the source tree: no bundle.
- **The preload** (`main/preload.cjs`, 276 lines):
  - 23 subscriptions that return the result of `ipcRenderer.on(...)`, so a page cannot unsubscribe;
  - 6 synchronous reads: `storage:legacy`, `settings:look`, `settings:schemes`, `settings:dict`, `settings:version`,
    `tabIcons:list`;
  - namespaces for single plugins (`markdown`, `auto`, `browser`, …).
- **IPC:** 133 `ipcMain.handle`/`on` handlers. About 40 of them are channels that plugins register themselves (`browser` 20,
  `dashboard` 7, `tasks` 5, `auto` 5, `markdown` 2, `history`, `credits`). A generic `plugin:call` to a plugin's own
  main part already exists (`main/plugin-bridge.js`).
- **Plugins:**
  - 14 built-in, 11 with a main part;
  - user plugins run in a Web Worker (`%APPDATA%\Kermach\plugins`, t855, t1289);
  - **7 built-in plugins get the whole `window.kermach` through `host.bridge`**: about 30 call sites, in `automations`,
    `browser`, `git`, `history`, `markdown`, `roadmap` and `stream`.
- **`bin/`:** `bin/lib/kermach.js` (2,364 lines), the `kermach` command run in tabs by `Kermach.exe` in Node mode.
- **JavaScript still under `daemon/`** (ADR 0005), used by main, `bin/` and the agents' hooks: `client.js`, `protocol.js`,
  `platform.js`, `channel-arg.js`, `own-root.js`, `secrets.js`, `claude-statusline.js`, `codex-hook.js`,
  `credits-tab.js`.
- **The baseline** (`docs/migration-04-baseline.md`, on the 1.1.0 code; medians):

  | Measure | Median |
  | --- | --- |
  | start → first window | 590 ms |
  | three tabs back | 1,111 ms |
  | the daemon alone | 191 ms |
  | echo | 21.4–21.9 ms |
  | memory, app / daemon | 539 / 82 MB |

  The start with files not in the disk cache was not measured.
- **How work flows now:**
  - `main`, through short pull requests, with required checks `checks` and `golden`;
  - the executor merges its own pull requests when they are green;
  - the owners tag;
  - a stable release goes out as a draft, and the draft on the owner's live app is the soak.

### 0.2 Decisions of the owners (13.12.2026)

| Topic | Decision |
|---|---|
| Scope | Main process, preload, tray, `bin/`, and the JavaScript left under `daemon/` → TypeScript. Effect only where code has a lifetime, concurrency, retries, timeouts or cleanup (notes §2.2). |
| `host.bridge` | **Replaced in 04.** Built-in plugins get named capabilities; channels owned by plugins move behind `plugin:call`; `host.bridge` is deleted; the preload stops knowing individual plugins. |
| Plugin `apiVersion` | **In 04.** `"apiVersion": 1` in `plugin.json`; missing means 1, today's behaviour; the v1 interface is typed, frozen and published. User plugins keep working unchanged: they never had `host.bridge`. |
| Hidden terminal tabs (for 05) | **Keep streaming.** Pause-and-resume only on protocol v2, and only if measured CPU asks for it. Recorded here so 05 inherits it. |
| Where the work happens | **On `main`, in small pull requests, the app releasable after each one.** No long-lived branch: main cannot run beside itself the way the daemon did, so the safety net is the transcript oracle (§3.3) and the gates (§4). |
| Main's inner architecture | **Boundaries in 04, wherever the code is converted anyway** (§3.4): thin IPC handlers, application code free of `electron`, and `terminals.js` split along boundaries fixed in S2. The full target structure is **designed in S2** (`docs/main-architecture.md`) and carried out after 05, as "Main Architecture Evolution". |
| Effect RPC | **The contract takes the form of `RpcGroup` now; the transport is decided later** (§3.1). In 04 it is served over the existing Electron IPC. Whether Effect RPC over `MessagePort` replaces that is decided by a measured spike at the start of 05. |
| Releases | `package.json` goes to 1.2.0 in S0. The end of 04 is stable **1.2.0**, soaked as its draft on the owner's live app. A hotfix during 04 is made on `release/1.1.x` from the tag `v1.1.1` and cherry-picked to `main`. |

### 0.3 Not in this plan

- The renderer and Effect UI (Migration 05).
- Daemon protocol v2.
- The i18n of strings: log lines, UI text and the prompts the app loads.
- Turning the plugins' own code into TypeScript: only the edits that the capability switch needs are made.
- Capabilities for user plugins and their permissions.
- The `macos` line (its owner's).

---

## 1. Ground rules

Unchanged:
- English commits and comments (`CONTRIBUTING.md` «Comments»); strings stay as they are.
- Windows first.
- Secrets are never logged.
- Process hygiene: kill by PID as a tree, never by image name, and assert that nothing is left.
- Never touch the stable app or the owner's live data. Every test entry point goes through `test/guard.cjs`.
- A dependency upgrade is its own commit; a runtime dependency change needs the owners' OK; `effect` stays pinned.

Changed or new:

1. **Pull requests on `main`,** titled `m04: <step> <what>`, each green on the gates of §4, merged by the executor
   (`--merge --delete-branch`, never a bypass). Tags and releases are the owners'.

   **CI must not set the pace:**
   - **Auto-merge.** `gh pr merge --auto --merge --delete-branch`: the pull request merges itself once its checks are green,
     and the executor goes on with the next piece of work without waiting. On the first one, check that it waited for the
     checks. If the next piece depends on an open pull request, branch from that pull request's branch; GitHub retargets it
     to `main` when the first one merges.
   - **Size.** A pull request is a reviewable sub-step: hours of work, many small commits inside. It is never one file per
     pull request.
   - **Check locally first.** Before pushing, run the fast checks that the change touches: the type check, lint, unit and
     domain tests, the transcripts, the one scenario concerned. A red run in CI costs a full cycle. The heavy suites stay in
     CI, so that the owner's machine is not loaded.
   - **Red after merge:** a revert or a fix within the hour, before anything else. Nothing is tagged from a red `main`.
2. **Behaviour is preserved.** Every intended change of behaviour, and every legacy bug fixed on the way, gets an entry in
   `docs/divergence-register.md` (it continues at D-015) with a test that was red first.
3. **The scope fence:** `main/`, `bin/`, the JavaScript in `daemon/`, a new `contract/`, `build/`, `scripts/`, `test/`,
   CI and `docs/`. In `plugins/` and `renderer/`, only what §3.2 needs. `daemon/next` only if the contract forces it.
4. **Stop and ask** when:
   - the design note (S2) is ready;
   - the wire protocol with the daemon would change;
   - a step needs more than twice the effort it looked like;
   - a behaviour decision comes up;
   - anything would touch the edges of a real machine outside a test double: the Task Scheduler, autostart, shortcuts,
     the agents' settings files, notifications.
5. **Reports** go to `docs/migration-04-report.md` (with a `.uk.md` copy), a section per step.

---

## 2. What "Effect where it makes sense" means in main

| Concern | Use | Not |
|---|---|---|
| The daemon link: connect, the wait of D-014, the `hello` retry of t1220, reconnect, `term:lost` | an Effect service (`DaemonLink`) with `Schedule`, `Scope`, typed errors | promise chains with hand-written retries |
| Pollers: agent limits, Codex and Claude limits, the updater's checks | `Schedule` on `Clock`, one fiber each, ended with its scope | `setInterval` and flags |
| Telegram relay, worktrees, `exec-worker`, the hang watch | `Scope`, `acquireRelease`, `FiberMap` where they own processes, timers or sockets | cleanup by hand |
| The lifecycles of plugin main parts (`plugin-bridge.js`: instances, `stop()`) | not built in 04: the bridge is plain and the plugins keep their own timers; `PluginLifecycles` with deadlines is on the list for after 05 (`docs/plan-migration-05-outline.md` §5; `docs/answers-04-s11.md` §3, item 19) | |
| Window buttons, clipboard, dialogs, settings reads, most of `projects*.js` | plain TypeScript | Effect for its own sake |
| The runtime | **one `MainRuntime`,** made after `app.whenReady()`, disposed on `will-quit`; thin `Context.Service` wrappers only for the Electron APIs the Effect modules use | `NodeRuntime.runMain`: Electron owns the process |

`@effect/platform-node` may be used for new Node-side code, after checking that its child-process options cover Windows: hidden
windows, verbatim arguments, process trees.

---

## 3. Contracts and the oracle

### 3.1 The IPC contract (the core deliverable)

- **One place, `contract/`, describes every channel:** its name, its kind (invoke, send, event or sync), its arguments and its
  answer. Control messages get a `Schema`; `term:data` gets a plain type, with no validation per chunk.
- **The preload, main's handlers and, in 05, the renderer's adapter are typed from it.** A handler without a contract entry fails
  the type check, and a test checks that the set of channels main registers is exactly the set in the contract.
- **Every preload subscription returns an unsubscribe function,** and nothing returns `ipcRenderer` or its results across
  `contextBridge`. A test: a window closed and opened again leaves no listener behind.
- **Synchronous reads stay** only for values a page needs before its first paint. The six of today are checked one by one.
- **`term:changed` stays a coarse signal,** and `term:lost` stays owned by main: the renderer never runs a reconnect loop of its own.
- **The wire protocol with the daemon is frozen** (v1). `DaemonLink` speaks it exactly as `daemon/client.js` does.
- **The control plane takes the form of Effect RPC: one `RpcGroup` per domain** (projects, terminals, settings, plugins,
  windows, app). Each operation is an `Rpc.make` with its payload, success and error schemas.
  - This is the form that `UiRpc` (`effect/ui`) turns into Query, Command and Stream services in 05, so the renderer gets
    them without describing each call again.
  - **In 04 it is served over the existing Electron IPC** by a small adapter: one channel per operation; decode, authorize,
    handler, encode. Today's renderer keeps calling `window.kermach`, typed from the groups.
  - `effect/rpc` is marked *unstable* in 4.2.1, so the contract uses only `Rpc.make`, `RpcGroup` and `Schema`, never the
    server's internals.
  - Events are either `stream: true` operations or typed event channels; S2 decides which.
- **The data plane stays raw:** `term:data`, `term:write` and `term:resize` get plain types, with no schema per chunk and no
  RPC framing.
- **The transport is not changed in 04.** Effect RPC over a `MessagePort` bound to its window's `WebContents` is the first
  spike of 05 (§8). Today's sender check (`sender.allowed`, and the project taken from the sender's window, never from the
  payload) is kept whichever transport carries the calls.

### 3.2 Plugin interface v1

- **`"apiVersion": 1`** in all 14 `plugin.json`. A missing value means 1. Any other value: the plugin is not loaded, with a
  journal line.
- **Published types** in `contract/plugin.ts`, with a short `docs/plugins-api.md`:
  - the window part, `kermachPlugin((host) => …)`;
  - the main part, `(ctx) => ({ handle, stop })`;
  - the user plugins' Worker message protocol, which is unchanged.
- **Named capabilities instead of `host.bridge`,** for built-in plugins. The exact list comes from the S1 inventory; it is
  expected to be about ten:
  - opening a link;
  - writing to the clipboard;
  - projects: list, open, copy, remove a copy, update;
  - settings: read, and watch for changes;
  - closing a tab without a question (t705).
- **Channels owned by plugins move behind `plugin:call`** to their own main part's `handle`: `browser`, `dashboard`, `tasks`,
  `auto`, `markdown`, `history`, `credits` and any other the inventory finds. The preload keeps only the generic `plugin.call`
  and the plugin event.
- **`host.bridge` is deleted.** Whether user plugins may get capabilities, and with which permissions, is decided later.

### 3.3 The oracle: transcripts of main (outline §3.1, adopted)

The daemon had its frozen copy to compare against; main has none. So, **before any main code moves**, what main does at its
edges is recorded on the code of 1.1.1, the way `test/golden/transcripts` recorded the daemon:

1. **IPC:** channel, arguments and answer, for scripted window sessions: open the app, a project with three tabs, settings,
   plugins, close and reopen.
2. **The daemon:** the commands main sends and the answers it gets.
3. **Files** main writes in its data folder: names and normalized content.
4. **The edges of the machine,** through test doubles only: the Task Scheduler (`SCHTASKS`), notifications, autostart and
   shortcuts.

A runner replays the same sessions against the main under work and compares the two, with documented normalizations (times,
pids, paths). For the channels that §3.2 moves, the comparison is made where it still holds: the calls that reach the
plugin's main part. The S2 design note says how the recording is done (shims only in test builds) and which normalizations
are allowed.

### 3.4 Boundaries inside main

They apply wherever 04 converts code anyway. Modules that 04 does not otherwise touch are not reorganized.

- **An IPC handler is an adapter.** It decodes (the contract's schema), authorizes (the sender check; the project comes from
  the sender's window), calls one application function and encodes the answer. No algorithm lives in a handler.
- **Application code does not import `electron`.** It gets what it needs through the thin services of §2 or as parameters.
  A test checks the imports, as `test/unit/layers.test.mts` does for the daemon: only the entry, the windows and the
  Electron adapters may import `electron`.
- **`terminals.js` is split in S8 along boundaries fixed in S2,** without changing its algorithms. The expected parts:
  - a pure **launch spec**: the command line of a Claude or Codex tab from settings, permission mode, MCP servers and plugins;
  - the **terminal application service**: create, restore, close, reorder;
  - the **tab store**: persistence;
  - the **window event dispatch**;
  - `DaemonLink` (S7).

  Then "create a terminal" can be tested without Electron, with test layers for the daemon, the files and the settings.
- **The full target structure** (application, domain, adapters, IPC and windows, per domain where it pays) is written in S2
  as `docs/main-architecture.md`. It gives 04 a direction; carrying it out across the rest of main is the later "Main
  Architecture Evolution" (§8).

---

## 4. Test gates (ADR 0006 holds)

| Layer | What | When |
|---|---|---|
| Unit | contract types, pure helpers, the channel-set test (§3.1) | every push |
| **Main domain** (new) | the Effect modules of §2 with test layers and `TestClock`: `DaemonLink` (D-014 wait, the t1220 `hello` retry, which has no test today, reconnect), pollers, the updater's decisions, Telegram's back-off, plugin lifecycles | every push |
| **Transcripts** (new) | the replay of §3.3 | every push |
| Golden and ported | unchanged | every push |
| Smoke | the app smoke in both channels; the unsubscribe test (§3.1); the entry modes: normal, `--automation`, `KERMACH_NODE` for the CLI | every push |
| Install smoke | `release-stable` and `release-win`, including the update from 1.0.9 and from the last 1.1.x; and what main writes **outside** its data folder on the real names (outline §3.2) | on installer changes and tags |
| Types | 0 errors in every folder already converted, ratcheted: a folder at 0 stays at 0 | every push |
| Perf | against `docs/migration-04-baseline.md`: start → first window, three tabs back, echo, memory after the start; **no worse than +10 %** | S4, S6, S8, S10 |

The flake policy, the leftover guard and the quarantine are as in ADR 0006. The quarantined `restart-race` test 1 and
`t1210-hooks` leave by their own notes.

---

## 5. Target shape

- **Sources:** `main/**/*.ts`, `contract/**/*.ts`, `bin/**/*.ts` and the TypeScript successors of `daemon/*.js`, all strict
  (the base `tsconfig` of `daemon/next`).
- **Build:** main and the preload are bundled with `vp pack`, like the daemon: `dist/main.cjs` and `dist/preload.cjs`; `package.json`
  `main` points at the bundle. What the bundle must keep:
  - `electron` and `node-pty` stay external;
  - the plugins' `main.js` are loaded from disk at run time, unbundled;
  - **the order of start-up stays as it is:** `hang-watch` wraps before any module takes `fs` or `child_process`, and the
    `--automation` branch exits before the app loads;
  - paths that were relative to `__dirname` (the preload, the pages, `plugins/`, `daemon/` scripts) are made explicit and
    tested from the installed layout.
- **The agents' hook scripts** (`claude-statusline.js`, `codex-hook.js`) and `credits-tab.js` are run by other programs. They
  become standalone bundles at the **same installed paths**, and the install smoke already asserts that they exist.
- **`bin/`** becomes TypeScript, built to the same place the wrappers (`kermach.cmd`, `kermach`) call. Plain TypeScript;
  Effect only where it waits or retries.

---

## 6. Steps

Each step ends green on the gates of §4. After S4, S6 and S8, a `next` pre-release lets the owner run the bench for an hour of
real use. The soak that counts is the draft of 1.2.0 (S11).

**S0 — Housekeeping,** started only after `v1.1.1` is tagged: the release check needs `package.json` to match the tag.
`package.json` 1.2.0; `docs/migration-04-report.md` (+ `.uk.md`); the register opened for D-015; the
type ratchet in `scripts/typecheck.cjs`; the plan's done list (§7) as a checklist in the report.

**CI wall time cut,** as its own pull request, with the times before and after in the report (today about 6 min for `checks`
and 8 min for `golden`, which run side by side):
- **Split into parallel jobs.** The repository is public, so runner minutes cost nothing. The names `checks` and `golden`
  stay as small jobs that wait for their parts, so the required checks are unchanged.
- **Path-scope the daemon's own suites.** These are the golden scenarios on Electron-as-Node and on the frozen legacy copy,
  and the ported checks that only drive the daemon. They run on a pull request only when daemon-side files change
  (`daemon/**`, `test/golden/**`, the daemon build, the lockfile); always on a push to `main`, nightly, and before a tag.
  The ported checks that drive the app or the preload (S1 finds them; `t1315`, `t1316`, …) always run.
- **Turn on «Allow auto-merge»** in the repository's settings (the owners: `gh repo edit --enable-auto-merge`).

**S1 — Inventory (read only)** → `docs/main-inventory.md`:
- every IPC channel: name, kind, callers (which page, plugin or window), the shapes of arguments and answers as observed,
  and its owner (main or a plugin);
- the 23 subscriptions and the 6 synchronous reads;
- every use of `host.bridge`, giving the capability list;
- the daemon commands main sends;
- the files main writes;
- the edges of the machine it touches.

**S2 — Design note → STOP for the owners' OK** → `docs/main-design.md`. It covers:
- the contract: the `RpcGroup` per domain, the adapter over Electron IPC, the events, and the raw data plane (§3.1);
- the boundaries of §3.4, the split of `terminals.js`, and `docs/main-architecture.md`;
- the build: the bundles, the externals, how the start-up order and the entry modes are kept, and the paths;
- `MainRuntime` and the service graph;
- which modules become Effect, each with its reason;
- `DaemonLink`: D-014, t1220, reconnect and `term:lost`;
- the transcript oracle: what is recorded, how, and the allowed normalizations;
- the capability list and the move to `plugin:call`;
- the order of conversion, if it differs from below;
- the perf budget;
- how `bin/` and `daemon/*.js` fit.

**S3 — Transcripts recorded on 1.1.1 main,** and the replay runner green on the unchanged JavaScript. This proves the oracle
before it is needed.

**S4 — The build switch, with the code still JavaScript.** Main and the preload are bundled from the current JavaScript, and
`package.json` `main` points at the bundle. Done when the transcripts, smoke and install smoke are green and the start is within
budget. This keeps the risk of bundling apart from the risk of conversion.

**S5 — Plugin interface v1** (§3.2):
- `apiVersion`, the published types, the capabilities;
- the channels owned by plugins moved behind `plugin:call`, one plugin per pull request;
- `host.bridge` deleted, and the preload freed of plugin namespaces.

Done before S6, so those ~40 channels are never typed in the contract.

**S6 — The contract and the preload in TypeScript** (§3.1): the contract module; the preload rewritten from it, with
unsubscribe functions; main's handlers typed against it; the channel-set test and the unsubscribe test.

**S7 — The Effect core of main** (§2), several pull requests:
- `MainRuntime`;
- `DaemonLink`, which takes over `daemon/client.js` and `daemon-link.js`, with the domain tests, including the missing test of
  the t1220 retry;
- the pollers, the updater, Telegram, worktrees, `exec-worker`, the hang watch, the plugin lifecycles.

The register's candidate, «the full stop cannot stop a daemon that answers nobody», is fixed here: a fallback that finds the
processes of the install folder by path, as `build/update-stop.js` does. That is a D-entry with a test that was red first.

**S8 — The rest of main to plain TypeScript,** folder by folder, each brought to 0 type errors and ratcheted. `terminals.js` goes
last, split by concern.

**S9 — `bin/` and the JavaScript left under `daemon/`.** The CLI in TypeScript; `platform.js`, `channel-arg.js`, `own-root.js`
and `secrets.js` as shared TypeScript; the hook scripts and `credits-tab.js` as standalone bundles at the same installed paths.

**S10 — Measure** against the baseline. Include the start after a reboot, with the files not in the disk cache, which the
baseline lacks.

**S11 — The release soak.**
1. The owners tag `v1.2.0`; its draft goes onto the owner's live app.
2. The once-lines still open from Migration 03: a real Codex task; the window closed and opened again; sleep and wake; stop
   from the tray; a Windows notification on Electron 45.
3. Two or three days of work.
4. Publish.

**S12 — Docs:**
- the report;
- ADR 0007 (the architecture of main and the IPC contract) and ADR 0008 (plugin interface v1);
- `architecture.md`;
- the register;
- an outline of Migration 05, carrying the hidden-tabs decision (§0.2).

---

## 7. Definition of done (checked by script where possible)

- [ ] **No JavaScript left** in `main/` or `bin/lib/`, and none of the old `daemon/*.js`: the shipped hook scripts are
      bundles built from TypeScript. `scripts/typecheck.cjs` has no baseline project left, and every project is at 0 errors.
- [ ] **The contract is complete:**
  - [ ] every channel is in `contract/`, and the channel-set test is green;
  - [ ] no `ipcMain` handler sits outside it;
  - [ ] no channel is owned by a single plugin in the preload.
- [ ] **The boundaries of §3.4:**
  - [ ] the import test finds no `electron` outside the entry, the windows and the adapters;
  - [ ] the handlers hold no algorithms;
  - [ ] the launch spec of a tab is pure and unit-tested;
  - [ ] `docs/main-architecture.md` is written.
- [ ] **Every preload subscription returns an unsubscribe,** and the window close/reopen test leaves no listener behind.
- [ ] **The plugin interface is v1:**
  - [ ] `host.bridge` is gone;
  - [ ] all 14 `plugin.json` have `apiVersion`;
  - [ ] `contract/plugin.ts` and `docs/plugins-api.md` are published;
  - [ ] a user plugin from before 04 still loads (a test fixture).
- [ ] **One `MainRuntime`,** and no `NodeRuntime.runMain`. Outside the thin Electron wrappers, the Effect modules have no
      `setTimeout`, `setInterval`, hand-made `new Promise` or empty `catch` (a script counts them). Every module of §2 has
      domain tests on `TestClock`.
- [ ] **The test gates are green,** with each quarantine entry justified:
  - [ ] transcripts, golden, ported, smoke and install smoke;
  - [ ] the update from 1.0.9 and from 1.1.x.
- [ ] **Perf is within +10 % of the baseline,** and the start after a reboot is measured.
- [ ] **1.2.0 is out:** soaked as its draft on the owner's live app, with the once-lines ticked, then published.
- [ ] **The docs are done:**
  - [ ] the report in English and Ukrainian;
  - [ ] ADR 0007 and ADR 0008;
  - [ ] the register;
  - [ ] `architecture.md`;
  - [ ] the outline of 05.

---

## 8. After this plan (not to do now)

| Next | Scope |
|---|---|
| 05 | The UI on Effect UI: renderer pages and plugin windows behind one adapter typed from `contract/`; hidden tabs keep streaming (§0.2). **It starts with two spikes:** the one-day CSP check (notes §4.1), and the transport spike. The transport spike is an `RpcServer`/`RpcClient` protocol over a `MessagePort` bound to its `WebContents`, with the sender check kept, and `UiRpc` on one vertical (`term:list` with `term:changed`). It is measured against today's IPC, and adopted only if it is not slower and is simpler than the adapter |
| — | **Main Architecture Evolution** (after 05): main moved, domain by domain, to the structure of `docs/main-architecture.md`, where it pays |
| — | Protocol v2 for the daemon (sequence numbers, a snapshot on reconnect); pause-and-resume for hidden tabs only if 05's numbers ask for it |
| — | The i18n of strings; capabilities and permissions for user plugins; the plugins' own code in TypeScript; the merge of the `macos` line |
