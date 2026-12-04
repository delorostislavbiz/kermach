## Short version

1. **Keep the current process split.** The daemon owns PTYs/sessions/hooks; Electron main owns windows, IPC, settings, plugins and the daemon client; preload is the only bridge; the renderer is sandboxed UI. Effect UI does not change any of that.
2. **Effect belongs in the daemon, and selectively in main.** Do not rewrite main into Effect. The daemon has long-lived resources and concurrency — Effect is a natural fit. Main is mostly Electron event glue and short IPC handlers — Effect adds ceremony there unless a module has real lifecycle/retry/cancellation needs.
3. **`effect/platform-node` is useful for the daemon and Node-side services in main, not for Electron APIs and not for the renderer.** It gives you `FileSystem`, `Path`, `ChildProcessSpawner`, `Stdio`, `Terminal`; it does not give you `BrowserWindow`, `app`, `dialog`, `Tray`, `ipcMain`, `webContents`.
4. **Renderer Effect UI should talk to the rest through one typed adapter over `window.kermach`.** Keep xterm and plugin slots as imperative islands; terminal bytes never go into UI state.
5. **`vite-plugin-electron` is not the right first move.** You need a renderer bundler regardless, but the plugin wants to own main/preload bundling, overlaps your `build/stage.mts` + NSIS pipeline, and its renderer helper encourages Node integration that your sandbox/CSP forbids. Use Vite for the renderer only; keep packaging where it is.

---

## 1. How the app is split today

```mermaid
flowchart LR
  subgraph Electron app
    M["Electron main<br/>main/main.js<br/>Node 24 + Electron APIs"]
    P["Preload<br/>main/preload.cjs<br/>window.kermach"]
    R["Renderer<br/>sandboxed Chromium<br/>kermach-app://"]
  end
  D["Daemon<br/>ELECTRON_RUN_AS_NODE<br/>Node 24<br/>PTYs + sessions + hooks"]
  PTY["claude / codex / pwsh<br/>(node-pty)"]

  R <-- "contextBridge" --> P
  P <-- "ipcRenderer / ipcMain" --> M
  M <-- "named pipe, JSON lines<br/>protocol v1 + key" --> D
  D --- PTY
```

| Process | Runtime | What lives there now | Effect today |
|---|---|---|---|
| **Daemon** | Node 24 inside Electron (`ELECTRON_RUN_AS_NODE=1`), one per OS user | PTYs via `node-pty`, 5000-line scrollback via `@xterm/headless` + serialize, `sessions.json`, HTTP hook receiver, `hooks-settings.json`, named-pipe server | **Yes** — `daemon/next/*` uses `Effect`, `Schema`, `Queue`, `Deferred`, bundled to `dist/daemon-next.cjs`. Legacy `daemon/daemon.js` is still default. |
| **Electron main** | Electron 44.5.1, Node 24.21.0, plus Electron APIs | Windows, ~100 IPC handlers, daemon client (`daemon-link.js`), settings, tray, notifications, Telegram, updates, worktrees, agent/limit pollers, plugin host | **No** |
| **Preload** | Isolated world, limited Electron/Node | `contextBridge.exposeInMainWorld('kermach', …)`; wraps `ipcRenderer.invoke`, `send`, `on`, a few `sendSync` reads; one-time localStorage migration | **No** |
| **Renderer** | Chromium 152, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, strict CSP | Vanilla IIFEs, `createElement`/`innerHTML`, globals, xterm per tab, manual repaint; one project window per project; projects window, dashboard, plugin windows | **No** |
| **Helpers** | `worker_threads`, `utilityProcess`, Web Workers | `exec-worker`, hang watch, codemap indexer, user-plugin sandbox | No |

Key point: **main is not a separate “Node app” beside Electron** — it is Electron's main process, which happens to run Node 24 and Electron APIs in one event loop. The separate Node process is the daemon.

The current IPC patterns are:

- request/response: `ipcRenderer.invoke('term:list', …)` → `ipcMain.handle`
- fire-and-forget: `ipcRenderer.send('term:write', …)`, `term:resize`
- events: `ipcRenderer.on('term:data' | 'term:exit' | 'term:changed' | 'term:lost')`, with an unsubscribe return
- a few synchronous reads: theme, locale, version, tab icons

That boundary is deliberately small and security-reviewed. Preserve it.

---

## 2. Should Effect run in main and in Node?

### The daemon: yes

The daemon is the best Effect candidate in the whole app:

- PTYs, sessions, scrollback, hook server and client connections are long-lived resources.
- Multiple clients, concurrent commands, cancellation, retries and structured shutdown are real concerns.
- `@effect/platform-node` covers the Node-side services you need: `FileSystem`, `Path`, `Stdio`, `Terminal`, `ChildProcessSpawner`.
- The daemon outlives app updates, so Effect and platform-node should be **bundled into `dist/daemon-next.cjs`**, not loaded lazily from `node_modules` (the current `noExternal: ['effect']` already does this for Effect).

Keep `node-pty` for PTYs. `ChildProcessSpawner` is for ordinary child processes, not terminal emulation.

### Electron main: selectively

Effect in main is useful when a module has:

- long-lived concurrent work (update download, Telegram relay, agent-limit pollers, daemon reconnect),
- resource cleanup on quit,
- retries/timeouts/cancellation,
- typed error handling across several async steps.

It is not useful for thin handlers like `win:min`, `clipboard:read`, or `project:info`, which are already one-liners over Electron APIs. Converting ~14k LOC of working CJS into Effect would be a large rewrite with little functional gain.

A good rule:

> If a main-process module is mostly “call an Electron API and return”, leave it imperative. If it is a small state machine with concurrent work and cleanup, Effect is worth it.

You do **not** need Effect in both main and the daemon for the architecture to work. Effect at the edges — daemon + renderer — with an imperative main in the middle is coherent. The contract is IPC, not a shared runtime.

If you do adopt Effect in main:

- Create **one** `MainRuntime` with a small set of layers.
- Wrap Electron APIs as services: `ElectronApp`, `ElectronWindows`, `ElectronDialog`, `ElectronClipboard`, `ElectronTray`, `ElectronIpc`.
- Provide them with `Layer.succeed` / `Layer.effect`.
- Run new handlers with `runtime.runPromise`, and bridge Electron events into `Stream`/`Queue` where needed.
- Do not convert everything at once.

### `effect/platform-node`: what it gives and what it does not

Verified at `@effect/platform-node@4.2.0`:

- `NodeServices.layer` provides `ChildProcessSpawner | FileSystem | Path | Stdio | Terminal`.
- It also has `NodeRuntime`, `NodeContext`, Node HTTP client/server pieces.
- It requires `effect ^4.2.0`.

**Good fits:**

- daemon: session files, paths, logs, TTY detection, non-PTY child processes
- main: new services that do file/HTTP/child-process work, if you decide to make them Effect services

**Bad fits:**

- `BrowserWindow`, `app`, `dialog`, `shell`, `clipboard`, `Menu`, `Tray`, `ipcMain`, `webContents`, `safeStorage`, `protocol`, `session`
- the sandboxed renderer (no Node at all)

Electron APIs need your own `Context.Service` wrappers and layers. `platform-node` cannot know about Electron's lifecycle.

**Do not use `NodeRuntime.runMain` as the Electron main entry.** It installs signal handlers, owns process exit, and assumes it controls the process lifecycle. Electron owns that lifecycle: `app.whenReady()`, `window-all-closed`, `before-quit`, `will-quit`, async teardown. Use explicit runtimes (`Effect.runFork`, `runPromise`, or `Layer.launch` with a `Scope`) and close the scope on `will-quit`.

For the daemon, `runMain` is also optional: the daemon has custom idle-exit and shutdown semantics, so its explicit runtime is reasonable.

### Version issue you need to fix first

`package.json` declares `effect: ^4.2.0`, but the installed `node_modules/effect` is **4.1.7**, and `effect/ui` does not resolve. `effect@4.2.0` is the version that exports:

- `effect/ui`
- `effect/ui/html`
- `effect/ui/kit`
- `effect/ui/testing`
- `effect/ui/html/testing`

`@effect/ui` itself is not on npm. The published import path is `effect/ui` / `effect/ui/html`.

So before any UI work:

1. Upgrade/pin `effect` to 4.2.x and refresh the lockfile.
2. Re-run the daemon scenarios — 4.1.7 → 4.2 may have API changes.
3. Verify `import { Html } from "effect/ui/html"` works in a browser build.
4. Add `@effect/platform-node@4.2.0` only if you actually use it in the daemon/main.

---

## 3. Renderer Effect UI: how it should interoperate

```mermaid
flowchart LR
  subgraph Renderer
    UI["Effect UI components"]
    Q["Query / Command"]
    A["Ipc adapter<br/>(only door)"]
    X["xterm island"]
  end
  P["preload<br/>window.kermach"]
  M["Electron main"]
  D["daemon"]

  UI --> Q --> A
  A <-- "invoke / send / on" --> P
  P <-- "ipcRenderer / ipcMain" --> M
  M <-- "named pipe" --> D
  A -->|"term:data stream"| X
```

### 3.1 One adapter, no direct `window.kermach` in components

Create a small Effect service layer in the renderer:

- `Ipc` — raw `invoke`, `send`, `subscribe`
- `Terminals` — typed wrappers for `term.*`
- `Projects`, `Settings`, `Plugins` — typed wrappers per domain
- `IpcError`, `DaemonUnavailable`, `Timeout`, `Denied` — tagged errors

Every component, Command and Query depends on these services, never on `window.kermach`. Tests can provide a fake `Ipc` layer.

```ts
// renderer/next/ipc/Ipc.ts
import { Context, Data, Effect, Stream, Queue } from "effect"

export class IpcError extends Data.TaggedError("IpcError")<{
  readonly op: string
  readonly cause: unknown
}> {}

export class Ipc extends Context.Service<Ipc, {
  readonly call: <A>(op: string, f: () => Promise<A>) => Effect.Effect<A, IpcError>
  readonly send: (f: () => void) => Effect.Effect<void>
  readonly stream: <A>(
    register: (emit: (a: A) => void) => () => void
  ) => Stream.Stream<A>
}>()("kermach/Ipc") {}
```

Implementation sketch:

```ts
const call = <A>(op: string, f: () => Promise<A>) =>
  Effect.tryPromise(f).pipe(
    Effect.mapError((cause) => new IpcError({ op, cause })),
    Effect.timeout("10 seconds")
  )

const stream = <A>(register: (emit: (a: A) => void) => () => void) =>
  Stream.callback<A>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => register((a) => Queue.offerUnsafe(queue, a))),
      (off) => Effect.sync(off)
    )
  )
```

`Stream.callback` + `acquireRelease` gives you automatic unsubscription when the mount/component scope closes. The preload's `onData`/`onExit`/`onChanged` already return the `ipcRenderer.on` emitter, so `removeListener` is available.

### 3.2 Request/response

Use `Query` for reads:

- `term.list`, `term.sleepState`
- `projects.list`, `project.info`
- `settings.get`, `plugins.list`

```ts
const tabs = yield* Query.make({
  name: "tabs",
  query: Terminals.list()
})
```

Invalidate on the coarse change signals:

- `term:changed` → invalidate tab/terminal queries
- `projects:changed` → invalidate project queries
- `term:lost` → mark stale and show a banner; main reconnects

Do not retry non-idempotent operations (`term.create`, `term.close`, `term.write`). Retry only idempotent reads, with a small exponential schedule.

### 3.3 Events

Wrap each preload subscription as a `Stream`:

- `term:data` → per-terminal byte stream
- `term:exit` → terminal exit
- `term:changed` → coarse invalidation signal; debounce 250 ms
- `term:lost` → daemon connection lost

`term:changed` is already debounced in the legacy renderer with a 250 ms `syncSoon`. Keep that behavior:

```ts
ipc.stream("term:changed").pipe(
  Stream.debounce("250 millis"),
  Stream.runForEach(() => Query.invalidate(tabs))
)
```

`term:lost` should not start a second reconnect loop. `main/daemon-link.js` owns reconnection. The renderer should show “daemon unavailable”, invalidate, and refetch when `term:changed` arrives again.

### 3.4 Terminal data: keep xterm imperative

This is the most important boundary. **Do not put terminal bytes into the Effect UI Model or Query cache.** A terminal can produce megabytes per second; storing chunks in UI state will cause re-renders, memory growth and input lag.

Effect UI gives you the right tool: `Mount.make` / `Mount.makeStream`. A mount gets the host DOM node and runs in the component's scope, so it can own xterm and dispose it automatically.

```ts
const AttachTerminal = Mount.make(
  "AttachTerminal",
  { args: { sid: Schema.String } },
  (node: HTMLDivElement, { sid }) =>
    Effect.gen(function* () {
      const ipc = yield* Ipc
      const term = new Terminal({ /* font, theme, ... */ })
      term.open(node)

      yield* Effect.addFinalizer(() => Effect.sync(() => term.dispose()))

      yield* ipc.stream<{ sid: string; data: string }>("term:data").pipe(
        Stream.filter((m) => m.sid === sid),
        Stream.groupedWithin(64, "8 millis"),
        Stream.runForEach((chunks) =>
          Effect.async<void>((resume) => {
            term.write(chunks.map((c) => c.data).join(""), () => resume(Effect.void))
          })
        )
      )
    }).pipe(Effect.as(Component.noop))
)
```

In the view:

```ts
h.div.key(sid).onMount(AttachTerminal({ sid }))
```

Why this shape:

- xterm is created once per terminal and disposed with the component.
- `term:data` is filtered and batched, not stored.
- `term.write(data, callback)` gives natural backpressure: the stream does not pull the next batch until xterm has consumed the previous one.
- hidden tabs can keep receiving, or you can pause and rely on daemon scrollback + `term:attach` replay; that is a product decision, not a UI-framework decision.

For the rest of the terminal integration, use Effect UI's `Html.ref` + `HtmlCommand` for focus/measure/scroll, and `Mount` for xterm, links, images and the fit addon.

### 3.5 Plugins

Do not rewrite the plugin ABI during the UI migration.

- Built-in plugins receive a synchronous `host` object: `host.side/right/bottom/pages`, `host.terminals`, `host.onTerminals`, `host.call`, `host.on`, `host.project`, `host.bridge`.
- Keep that object. Wrap it in a `PluginHost` service for the Effect UI shell.
- Plugin slots are imperative islands: mount them with `Mount.make`/`makeStream`, or `BrowserHost.defineElement` if you want a custom element per slot.
- User plugins stay in Web Workers with the existing message protocol. No Effect runtime there.
- `plugin:call` / `plugin:event` stay as they are.

### 3.6 Security and lifecycle

Keep all current invariants:

- `contextIsolation: true`
- `sandbox: true`
- `nodeIntegration: false`
- custom scheme `kermach-app://`
- strict CSP, `connect-src 'none'` in production
- no Node built-ins in the renderer bundle
- no `eval` / `unsafe-eval`

`BrowserHost` uses event delegation, not inline handlers, so it fits the CSP. Vite dev mode will need a dev-only CSP for HMR (`ws://localhost:*`, inline dev scripts); never ship that config.

Lifecycle:

- one Effect runtime per `BrowserWindow`, not one shared across windows
- subscriptions forked in the mount/component scope
- finalizers unsubscribe from `ipcRenderer`
- on window close, the runtime scope closes; main's daemon client remains the single long-lived client

### 3.7 Rendering approach

Effect UI can be adopted incrementally:

- `BrowserHost.mount(App, props, container, { head: false })` mounts a component tree into an existing DOM node without taking over the document head.
- `BrowserHost.defineElement(...)` creates a custom element backed by a component, useful for plugin slots or widgets.
- `Mount.make` / `Mount.makeStream` is the sanctioned “imperative widget” boundary for xterm and third-party DOM.

This means you can keep the current `renderer/index.html` shell and mount the new UI into a specific region, then grow it. You do not need a big-bang page rewrite.

### 3.8 TypeScript prerequisite

Effect UI requires `strict` and `exactOptionalPropertyTypes`. The current renderer is plain JS with `// @ts-check`, and the repo uses TypeScript 7.0.2 for checking. Plan for:

- a new `renderer/next/` TypeScript subtree,
- a separate `tsconfig.renderer.json` with the required flags,
- adding it to `scripts/typecheck.cjs`,
- a bundler for that subtree.

Do not convert the legacy `renderer/*.js` files as part of this. They are explicitly excluded from formatting/linting and are not the migration target.

---

## 4. Is `vite-plugin-electron` useful?

### What it is good at

`vite-plugin-electron@1.2.0`:

- supports Vite 7 and 8 (uses `rolldownOptions` on Vite 8),
- hot-restarts the main process,
- hot-reloads preload,
- gives renderer HMR,
- bundles main/preload,
- peer deps: `vite >=6`, `vite-plugin-electron-renderer`.

It is designed for a greenfield Electron app where Vite owns the whole build.

### Why it is not a drop-in fit here

1. **Your build is already owned by `vite-plus` + `build/stage.mts` + NSIS.**
   - `vite.config.ts` currently configures fmt/lint/test and a `pack` step for `daemon/next/main.ts` → `dist/daemon-next.cjs`.
   - `build/stage.mts` stages `main/daemon/renderer/plugins/bin/fonts/icons` into `out/stage/app`, copies Electron, and builds `Kermach-Next-Setup.exe`.
   - The renderer is not bundled at all today: plain `<script>` tags, xterm from `node_modules`, served by `kermach-app://`.
   - `vite-plugin-electron` does not solve staging or NSIS. Adopting it wholesale would create two build systems.

2. **It wants to bundle main/preload.**
   Main is ~14k LOC of CJS with dynamic `require`, native `node-pty`, Electron APIs, custom scheme registration and a carefully ordered lifecycle. Replacing that with a Vite bundle is a large, risky change with little payoff for the UI work.

3. **The renderer helper is the wrong direction.**
   `vite-plugin-electron-renderer` exists to make Node integration work in the renderer. Kermach explicitly forbids that: sandbox, `contextIsolation`, CSP, no Node. You would have to configure around its main feature.

4. **The local Vite is a fork.**
   `node_modules/vite` is `@voidzero-dev/vite-plus-core@8.3.8001`, not standard `vite`. `vite-plugin-electron` may work because the API is compatible, but it is another compatibility variable you do not need for the first UI step.

### Recommendation

- **Use Vite for the renderer bundle only.** Vite is already available through Vite+. Add a renderer entry (e.g. `renderer/next/main.ts`) and build it to `renderer/dist` as ESM.
- **Keep `build/stage.mts` and NSIS as the packaging owner.** Add a `build:renderer` step that `stage.mts` calls before staging.
- **Do not add `vite-plugin-electron` yet.** Revisit it only if main/preload restart friction becomes a real bottleneck. If you do, use it for **dev only** (main/preload HMR), not as the production build owner.
- A renderer bundler is required for Effect UI regardless. That decision is independent of `vite-plugin-electron`.

Go/no-go if you spike it:

- it must build only the renderer,
- emit no Node built-ins,
- work with the Vite+ fork,
- leave `build/stage.mts` and NSIS untouched,
- keep the production CSP strict.

If any fails, skip it.

---

## 5. Recommended sequence

### Phase 0 — prerequisites

- Pin/upgrade `effect` to 4.2.x; refresh the lockfile.
- Verify `effect/ui` and `effect/ui/html` resolve in a browser build.
- Re-run the daemon scenarios after the Effect upgrade.
- Add `renderer/next/` with `strict` + `exactOptionalPropertyTypes`.
- Add a Vite renderer build and a blank Effect UI mount behind a flag.
- Verify it loads under `kermach-app://` with the production CSP.

### Phase 1 — one vertical slice

Pick a small surface: “About”, a settings panel, or the tab strip.

- Build the `Ipc` adapter.
- Wrap 3–5 request/response calls and 1–2 event streams.
- Use `Query` for reads and a `Command` for one write.
- Keep the legacy renderer as fallback.
- Measure bundle size, startup time and typing latency.

### Phase 2 — terminal island

- Implement the xterm mount (`Mount.make`) with `term:data` batching and `term.write` backpressure.
- Prove throughput, memory stability and hidden-tab behavior.
- Do not move terminal bytes into Model state.

### Phase 3 — shell

- Move project-page chrome (tab bar, layout, dialogs) incrementally.
- Keep plugin slots and xterm as imperative islands.
- Keep the plugin `host` API unchanged.

### Phase 4 — main, only if needed

- Introduce one `MainRuntime` for new long-lived services.
- Wrap Electron APIs in layers.
- Do not use `NodeRuntime.runMain`.
- Add `effect/Schema` contracts at the IPC boundary for control messages, not for `term:data`.

### Phase 5 — packaging and soak

- Add the renderer build to `build/stage.mts`.
- Audit CSP, sandbox, plugin loading, multi-window and update flow.
- Run the migration soak with the new daemon bundle.
- Keep a feature flag and the legacy renderer until parity.

### Go/no-go criteria

- Effect UI bundle loads under `kermach-app://` with strict CSP, no `unsafe-eval`, no Node built-ins.
- Terminal throughput and input latency are at least as good as today; no dropped data; memory stable over a long session.
- No direct `window.kermach` access outside the adapter; all subscriptions unsubscribe on window close.
- Plugin `host` API unchanged; built-in and user plugins still work.
- `pnpm dist:win` still produces a working installer with the renderer bundle included.
- Effect UI preview risk is contained: pinned version, feature flag, legacy fallback.

---

## Bottom line

- **Process split: keep it.** Daemon = PTYs/sessions/hooks; main = Electron/Node orchestration; preload = one bridge; renderer = sandboxed UI.
- **Effect in the daemon: yes.** **Effect in main: selectively**, for new long-lived modules, not a rewrite.
- **`effect/platform-node`: yes for the daemon/Node services; no for Electron APIs or the renderer.** And do not use `NodeRuntime.runMain` in Electron main.
- **Renderer Effect UI: viable and incremental.** One adapter over `window.kermach`, `Query` for reads, `Command` for writes, streams for events, `Mount.make` for xterm, plugin slots as islands.
- **`vite-plugin-electron`: not now.** Use plain Vite for the renderer and keep `stage.mts` + NSIS as the build owner.
- **First concrete blocker:** the installed `effect` is 4.1.7, so `effect/ui` does not exist yet. Fix the version and lockfile before planning the UI work.