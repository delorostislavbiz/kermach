# Notes for Migrations 04 and 05 (main process, UI)

> **Not a plan, and not a task for the executor of plan 03.** These are carry-forward notes for when
> `plan-migration-04.md` (main process, tray, `bin/`) and `plan-migration-05.md` (UI on Effect UI) are written.
> Written 04.12.2026 by the project owner from: an external architecture review (`review-03-1`, checked critically,
> corrections below), the discussion of the plugin interface (19.11), and plan 03 §8.
> The goal they serve (plan 03 §0.2): replace the app's JavaScript with TypeScript, Effect where it makes sense,
> UI on Effect UI, then return to `main`.

---

## 1. Facts checked on 04.12.2026

| Fact | Checked how |
|---|---|
| `effect@4.2.0` is in `package.json`, the lockfile and (after `pnpm install`) `node_modules`. It exports `effect/ui`, `effect/ui/html`, `effect/ui/kit`, `effect/ui/testing`, `effect/ui/html/testing` | package contents |
| There is no `@effect/ui` npm package; the import paths are `effect/ui…` | package contents |
| Exist in 4.2.0: `Mount.make`, `Mount.makeStream`, `BrowserHost.mount`, `BrowserHost.mountEffect`, `BrowserHost.defineElement`, `Component.noop`, `Html.ref`, `HtmlCommand`, `Stream.callback`, `Stream.groupedWithin` | `.d.ts` of the package |
| **Do not exist** in 4.2.0: `Query.make`, `Query.invalidate`, `Effect.async`. Queries are classes (`Query.Service`, `Query.StreamService`) invalidated through tags; the v4 name of `Effect.async` is `Effect.callback` | `.d.ts` and `ai-docs/src/90_ui` of the package |
| Effect UI needs `strict` and `exactOptionalPropertyTypes` in `tsconfig` | `ai-docs/src/90_ui/01_basics` |
| The package ships AI docs for Effect UI (`node_modules/effect/ai-docs/src/90_ui/…`: basics, composition, data, state, forms, browser, routing, testing, kit, hosts). **Use them as the reference** instead of memory or blog posts | package contents |
| Preload subscriptions (`term.onData`, `onExit`, `onChanged`, `onLost`, `projects.onChanged`, …) return the result of `ipcRenderer.on(...)`. The listener is wrapped inside the preload, and `contextBridge` drops prototype methods, so **the page cannot unsubscribe today** | `main/preload.cjs` |
| The custom scheme `kermach-app` is registered with privileges `{ standard: true, secure: true }` only | `main/app-scheme.js` |
| Main: 53 files, 97 `ipcMain.handle`/`on` handlers, 315 type errors in the recorded baseline; `bin/`: 46 | code, `docs/migration-02-report.md` |

Effect UI is a public preview (announced 26.11.2026, in the Effect monorepo as `effect/ui` since 01.12). Expect API changes.

---

## 2. Principles carried forward

1. **Keep the process split:** daemon = terminals, sessions, hooks; main = Electron orchestration and the only daemon client
   (plus the tray); preload = the only bridge; renderer = sandboxed UI. Keep `contextIsolation`, `sandbox`, no Node in the
   renderer, the custom scheme, the strict CSP (`connect-src 'none'`, no `unsafe-eval`).
2. **TypeScript everywhere; Effect selectively.** These are two different decisions. All of main, tray, preload and `bin/` become
   TypeScript. Effect only where the code has a lifetime, concurrency, retries, timeouts or cleanup (plan 03 §2). A handler that
   calls an Electron API and returns stays plain TypeScript.
3. **Contract first.** The IPC contract is typed in one place before the renderer is rebuilt against it.
4. **Order stays 04 → 05.** The renderer adapter needs the typed contract that main implements; main carries no preview risk;
   Effect UI is a week-old preview.
5. **Terminal bytes never enter UI state or Effect UI's model.**

---

## 3. Migration 04 — main process, tray, preload, `bin/`

### 3.1 Build and runtime

- Main and preload in TypeScript, built with `vp pack` (tsdown) like the daemon. **Not `vite-plugin-electron`**: it wants to own
  main/preload bundling, overlaps `build/stage.mts` + NSIS, and its renderer helper is built for the Node integration Kermach forbids.
  Revisit only for dev-time hot restart, never as the production build.
- Watch for what bundling changes: `require` order in `main/main.js` matters (`hang-watch.wrapSync()` must run before modules take
  `fs`/`child_process`), the `--automation` branch exits before the app loads, `node-pty` and `electron` stay external, plugins'
  `main.js` are loaded from disk at run time and stay unbundled.
- **One `MainRuntime`** for Effect modules, created after `app.whenReady()`, closed on `will-quit`. **Never `NodeRuntime.runMain`** in
  main: Electron owns the process lifecycle and exit. Electron APIs that Effect modules need get thin `Context.Service` wrappers
  (`ElectronApp`, `Windows`, `Dialog`, `Tray`, `Ipc`, …) with `Layer`s; only the ones actually used.
- Candidates for Effect (they pass the rule in §2.2): daemon link and reconnect (`daemon-link.js`), agent-limit and Codex-limit
  pollers (`main/agent-limits/*`, `codex-limits.js`, `claude-limits.js`), Telegram relay, updater, worktrees, `exec-worker`, hang watch,
  plugin main-part lifecycles (`plugin-bridge.js`: instances, `stop()`). Plain TypeScript: window buttons, clipboard, dialogs, settings
  reads, most of `projects*.js`.
- `@effect/platform-node` (`FileSystem`, `Path`, `ChildProcessSpawner`, …) may be used for **new** Node-side code in main, after checking
  that its child-process options cover what the code needs on Windows (hidden windows, verbatim arguments, process trees). Not for
  Electron APIs, not in the renderer. Not a reason to rewrite the daemon's adapters.
- Electron was upgraded to 45.6.1 during plan 03 (04.12, own commits, tests green). Left for 04: the manual check of Windows
  notifications on Electron 45 if the soak hasn't covered it, and any later upgrade only with the owner's OK (`answers-03-s7.md` §5).

### 3.2 The IPC contract (core deliverable of 04)

- One module (e.g. `contract/ipc.ts`) describes every channel: name, kind (invoke / send / event / sync), arguments, answer.
  Control messages get `Schema`; `term:data` gets a plain type (no per-chunk validation).
- The preload, main's handlers and (in 05) the renderer adapter are all typed from it. A handler without a contract entry fails the type check.
- Preload subscriptions return an **unsubscribe function** (`() => ipcRenderer.removeListener(channel, wrapped)`); nothing returns
  `ipcRenderer` or its results across `contextBridge`.
- Keep the few synchronous reads (`sendSync`: theme, locale, version, tab icons) only where the page needs the value before first paint.
- `term:changed` stays a coarse "something changed, ask again" signal; `term:lost` stays owned by main (`daemon-link.js` reconnects; the
  renderer never starts a second reconnect loop).

### 3.3 Plugins (interface frozen in 04, implementation typed)

- Publish types for the plugin interface: window part `kermachPlugin((host) => …)`, main part `(ctx) => ({ handle, stop })`, and the
  user-plugin Worker message protocol.
- Add `apiVersion` to `plugin.json`; today's behaviour = v1. Few or no third-party plugins exist, so tightening the contract is cheap now
  and expensive later.
- Mark `host.bridge` (the whole `window.kermach` given to built-in plugins) as deprecated; list which built-in plugins use which parts of
  it, so 05 can replace it with named capabilities.
- User plugins stay in their Web Worker sandbox with the existing message protocol; no Effect runtime there.

### 3.4 Done when (draft)

TypeScript for all of main, tray, preload, `bin/` with 0 type errors; the IPC contract covers every channel; preload unsubscribes work
(test: a window closed and reopened leaves no listeners); Effect modules under one `MainRuntime` with tests; golden and smoke tests green;
installer and soak as in plan 03.

---

## 4. Migration 05 — UI on Effect UI

### 4.1 Before anything: a one-day check

In a branch of its own: a blank Effect UI mount built by Vite, loaded under `kermach-app://` with the **production** CSP. Pass only if:
module scripts and their chunks load (the scheme has only `standard`/`secure` privileges today — add `supportFetchAPI`/`codeCache` etc. only
if needed and reviewed), no `unsafe-eval`, no Node built-ins in the bundle, `connect-src 'none'` kept. A dev-only CSP for hot reload
(`ws://localhost:*`) never ships. If it fails, stop and decide.

### 4.2 Shape

- New subtree `renderer/next/` in TypeScript with `strict` + `exactOptionalPropertyTypes`, its own `tsconfig`, included in
  `scripts/typecheck.cjs`. The legacy `renderer/*.js` are replaced screen by screen, not converted.
- **Vite builds the renderer only** (through Vite+), output e.g. `renderer/dist/` as ESM; `build/stage.mts` calls the renderer build;
  NSIS packaging unchanged.
- Incremental: `BrowserHost.mount` into a region of the existing page, a feature flag, the legacy page as fallback until parity.
  One Effect runtime per window; all subscriptions in component/mount scopes, so closing a window removes them.
- **One adapter is the only door to `window.kermach`:** services per domain (`Terminals`, `Projects`, `Settings`, `Plugins`) typed from the
  04 contract; tagged errors (`IpcError`, `DaemonUnavailable`, `Timeout`, `Denied`). Components, commands and queries never touch
  `window.kermach`. Tests provide a fake adapter layer.
- Reads as `Query.Service` classes with tags; writes as commands that declare which tags they invalidate. Coarse change events
  (`term:changed`, `projects:changed`) invalidate by tag, or become a `Query.StreamService`. Never retry non-idempotent calls
  (`create`, `close`, `write`); retry idempotent reads with a short schedule.

### 4.3 The terminal island (the critical part)

xterm lives in a `Mount` (created on mount, disposed with the element). Requirements — the external review's sketch got these wrong:

- **Split output by tab once**, in the adapter (one subscription to `term:data`, a queue or `PubSub` per `sid`). Not one subscription per
  terminal filtering the whole stream.
- **No fixed batching delay** on the way to xterm. Echo of one typed character is ~0.4 ms in the daemon today; a "group within 8 ms" adds
  up to 8 ms per keystroke. xterm already batches drawing per frame. If batching is needed, drain what is already queued, don't wait.
- **No false backpressure claims.** The source is `ipcRenderer.on` into a queue; waiting for xterm's write callback only buffers in renderer
  memory. That equals today's behaviour and is acceptable; just don't design as if pressure reaches main or the daemon.
- **Snapshot then follow on attach:** a mounted terminal gets the replayed screen and then the live output with nothing lost and nothing
  twice — the same race the daemon design solved (`answers-03-s2.md`, answer 1). Specify how main delivers the replay and how the adapter
  holds live data until the replay is written.
- Hidden tabs: keep receiving (today) or pause and replay on show — a product decision, made explicitly.
- Focus, measuring, scrolling through `Html.ref` + `HtmlCommand`; fit addon, links, images inside the mount.

### 4.4 Plugins in the new shell

- Plugin slots (`host.side`, `right`, `bottom`, `pages`) stay imperative islands: mounted with `Mount` or as custom elements
  (`BrowserHost.defineElement`). The plugin interface seen by plugins stays v1 (or v2 if 04 introduced it).
- **What must change behind the interface:** `host.pages.addButton`/`removeButton` edit the shell's own DOM today (`$('adds')`,
  `getElementById(id).remove()`). Once Effect UI owns the tab strip and menus, they become messages into the shell's model.
- **`host.bridge` contradicts "no `window.kermach` outside the adapter".** Either replace it with named capabilities (preferred, using the
  04 inventory) or record it as the one allowed exception, limited to built-in plugins.
- Devtools for agents: Effect UI ships a message timeline and an MCP server for coding agents (as Foldkit did); worth wiring in development
  builds.

### 4.5 Go / no-go for 05 (draft)

Strict CSP with no `unsafe-eval` and no Node built-ins; terminal throughput and echo latency at least as good as today; no lost data;
memory stable over a long session; no `window.kermach` outside the adapter (or the documented `host.bridge` exception); every subscription
removed on window close; built-in and user plugins work; `pnpm dist:win` produces a working installer with the renderer bundle; the preview
risk contained (pinned `effect` version, feature flag, legacy fallback until parity).

---

## 5. After 05

Protocol v2 for the daemon (sequence numbers, snapshot on reconnect) — it also simplifies the renderer's reconnect after `term:lost`.
Then the return to `main`.

## 6. Open decisions for the owner

1. `host.bridge`: replace with named capabilities, or keep as a documented exception for built-in plugins?
2. Plugin `apiVersion` in 04 (recommended) or later?
3. Hidden terminal tabs in the new UI: keep streaming, or pause and replay?
4. ~~Electron upgrade inside 04, or as its own small migration?~~ Done in plan 03 (45.6.1, 04.12).
