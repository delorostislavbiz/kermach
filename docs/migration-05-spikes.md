# Migration 05: the spikes before the plan

The findings of the spike branch of `docs/answers-05-outline.md` §6 (2). The branch is
`m05/spike-csp-adapter`, pushed without a pull request; it is never merged. Commit `f7dbe44` holds the CSP and adapter
checks (§1, §2); commit `b376ed1` adds the workbench of §3.13 (§3) and runs the CSP probe again. It was cut from
`main` at `9d5852f`. Effect was read at `main` of `effect` (`a6b739c299`, 15.12) and every API called was checked at
the tag `effect@4.2.1` (`97bb35b0d0`), the version in the lockfile.

**Result: the CSP check passes on both windows, the adapter check passes, and the workbench answers over MCP. Nothing calls for the `MessagePort`
spike of plan 04 §0.2.** One finding changes how the adapter is typed (§2.2), and the owners have three questions (§4).

## 1. The CSP check (notes §4.1)

### 1.1 What the branch builds

- `renderer/next/`: two pages, `project.html` and `projects.html`, each with its production CSP in a `<meta>` tag,
  and their TypeScript under `src/`. Vite (through `vp build -c renderer/next/vite.config.ts`) builds them as ESM into
  `renderer/dist/`, which the scheme already serves as `kermach-app://app/renderer/dist/`.
- With `KERMACH_NEXT_PAGES=1`, `main/project-window.ts` loads `dist/project.html` and `main/projects-window.ts` loads
  `dist/projects.html`, both from the scheme. **The projects window moves off `file://`** (`loadURL` in place of
  `loadFile`). Without the switch both windows load the legacy pages as on `main`.
- `test/spike-csp/run.cjs` starts the app hidden twice, with its own data folder and pipe each time (the guard of
  `test/guard.cjs`): once with the new pages, once with the legacy pages. `test/spike-csp/probe.cjs` records every
  address the scheme answers, the console of each page and what the pages found. The output of the run is in
  `test/spike-csp/results/` on the branch.

The CSPs:

| Page | CSP |
|---|---|
| `dist/project.html` | `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'none'` (as `renderer/index.html`) |
| `dist/projects.html` | `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'none'; connect-src 'none'` |

The legacy `projects.html` has neither `connect-src 'none'` nor `worker-src` (`default-src 'self'` covers both). The new
projects page gets `connect-src 'none'` like the project page, and `worker-src 'none'` because it has no Worker.

### 1.2 The checklist of §6 (2)

| Check | Result | Proof (in `results/next.json` unless said) |
|---|---|---|
| Module scripts and their chunks load | yes, on both pages | `served`: `200` for each page, its entry, the shared chunk `checks-*.js`, the CSS and the dynamic chunk `lazy-*.js`; `results.chunk` = `lazy-chunk-loaded` on both pages; no address answered other than `200` |
| xterm and its WebGL addon load from the bundle | yes | `results.xterm` = `opened`, `webglContext` = `loaded` (the addon was loaded with no throw, no context loss), two canvases in the mount, `xtermParsed` = `spike green`; **no request to `/node_modules/@xterm/`** in `served` |
| The user plugin Worker starts | yes | a `blob:` Worker that imports `renderer/plugin-worker.js`, as `project-page.js` `loadOwn` makes it, loads `kermach-app://app/own/spike-own/plugin.js` from the run's data folder: `ready setup=true`, `log: setup ran`, `started ok=true` |
| No `unsafe-eval` | yes | `eval` and `new Function` refused (`EvalError`) with a `script-src` violation, in the page and in the Worker (`log: eval refused EvalError` and the Worker's own refusal line) |
| No Node built-in | yes | in the page `require`, `process` and `module` are `undefined`; the bundle has no `require(` and no `node:` import (see below) |
| `connect-src 'none'` is kept | yes | `fetch` of the page's own origin refused (`TypeError`) with a `connect-src` violation, on both pages; `import()` over the network refused (`script-src-elem`), in the page and in the Worker |
| The sender check accepts exactly the new pages | yes | `results.sender`: 17 addresses, 0 mismatches (§1.3); the legacy run (`results/legacy.json`) still gets its answers |
| Each scheme privilege added is named, with its reason | none added | `main/app-scheme.ts` still registers `standard` and `secure` only; nothing was refused for lack of a privilege |

What the bundle holds, read in `renderer/dist/assets/` (built with `minify: false`):
- `eval(` and `new Function`: only the spike's own refusal checks in `checks.ts`.
- `node:`: one guarded lookup inside Effect, `globalThis.process?.getBuiltinModule?.("node:async_hooks")`. Under the
  sandbox `process` is `undefined`, so it returns `undefined`. It is not a bundled built-in; it stays a runtime probe.
- `fetch(`: only the spike's check. The module-preload polyfill is off (`build.modulePreload.polyfill: false`):
  Chromium has `modulepreload`, and the polyfill would `fetch` the chunks against `connect-src 'none'`.
- `importScripts`: xterm's own feature tests and the spike's Worker blob.

The one control that is **not** a CSP refusal: `import('file:///C:/Windows/win.ini')` fails with Chromium's «Not
allowed to load local resource», and no violation event fires. The result is the same, a refusal.

The console of the new pages has 14 lines, all of them the controls' refusals above. The legacy run has none.

WebGL: the terminal is opened before `loadAddon(new WebglAddon())`. The addon throws when it gets no WebGL2 context,
so `loaded` with no throw and no `onContextLoss` means the context was obtained. The window was hidden (`show: false`
and the probe stubs `show`); a shown window was not tried.

The origin of the projects window changes from `file://` to `kermach-app://app`, the project window's origin. Of the
legacy projects page's scripts only `theme.js` uses `localStorage` (the one-time `terminalus.*` → `kermach.*` move);
`projects-page.js` keeps nothing there. The `kermach-app://app` storage is the one the t1409 carry-over already fills
for the project window, so the move loses nothing the projects page keeps.

### 1.3 The sender check

`main/sender.ts` today accepts **any file under `renderer/`** as a page (`path.relative(PAGES, file)` inside the
folder): `renderer/plugin-worker.js` or a `.js` of the folder loaded as a main frame would get the bridge. The branch
narrows it to a list:
- the legacy `index.html` and `projects.html`, from `file://` or the scheme, as today;
- `dist/project.html` and `dist/projects.html`, **from the scheme only** (their module scripts do not run from
  `file://`).

Refused, each with a journal line: the new pages from `file://`, another `.html` of `dist/`, a chunk, the sources in
`renderer/next/`, `plugin-worker.js`, `projects-page.js`, an own plugin's file, another host of the scheme, `https:`, and
a subframe of a new page. Query and hash do not matter (`dist/project.html?x=1#y` passes).

How it was proved: the acceptance of the two new pages goes through real IPC (their `term:list` and `projects:list`
answered, §2.1). The 17 addresses of `results.sender` go through main's own `sender.allowed` with events built by the
probe (a frame with the address; the subframe case has a frame other than `mainFrame`); no foreign page was loaded
in a window.

### 1.4 What the spike did not check

- The packaged app: `build/stage.mts` and NSIS are untouched; the run uses the tree. §3.7's test that every staged page
  carries its production CSP is for the plan.
- The dev server and the dev CSP (`ws://localhost:*`) of §3.7.
- First-window time (§4.1 of the answers): the spike does not measure.
- Lint: `vite.config.ts` lists `renderer/**` in `LEGACY`, so `vp check` skips `renderer/next/`. §3.7 wants 0 type-aware
  lint warnings there; the plan has to carve `renderer/next/` out of that pattern.

## 2. The adapter check (§3.3)

### 2.1 What it does

- `renderer/next/src/adapter/bridge.ts` is the only reader of `window.kermach`. An invoke becomes an Effect: the
  `{ error }` inside the success becomes `Denied` (the refusal text of `sender.refused()`) or `IpcError`, on the error
  channel. A rejected invoke is an `IpcError` too. Reads are retried (`Schedule.spaced('100 millis')`, twice, only on
  `IpcError`); nothing else is.
- `renderer/next/src/adapter/terminals.ts`: `TermList`, a `UiRpc.QueryService` for `term:list`, with `staleTime:
  'Infinity'` and `reactivityKeys: () => ['term:list']`. Its client service holds a flat function `(tag, payload) =>
  Effect` (`UiRpc.Client`).
- `ChangeEvents` subscribes once to `term:changed` and publishes the key `term:list` (`Reactivity.invalidateUnsafe`); its
  finalizer unsubscribes. `Reactivity.layer` is provided to the mount, so the mount's query cache finds it.
- A control query, `TermListUnkeyed`, is the same read without `reactivityKeys`.

The run: the window mounts with an empty list (`before`). The probe then creates a shell tab through the daemon's own
client, not through the window. Main emits `term:changed`; `TermList` refetches and shows the new tab; the control
keeps the old empty list (`results.adapter`: `after.keyed.sids` is the new `sid`, `after.unkeyed.sids` is empty). The
sender check accepted the new page's `term:list` (`access: 'project'`) and the new projects page's `projects:list`
(`access: 'app'`, `results.projectsList`).

**So `term:list` over the adapter, kept fresh by `term:changed`, works over today's IPC.** No transport would make it
simpler; the `MessagePort` spike stays dropped.

### 2.2 The finding: the contract's Rpc cannot carry the adapter's errors

`UiRpc.QueryService` derives the query's error schema from the Rpc (`resolve` in `UiRpc.ts`), and the type `Client`
lets a flat client fail only with the Rpc's error, `RpcClientError` or a middleware's client error. The contract's
`term:list` has `{ error }` inside its success (`orError`) and `Schema.Never` as its error. Over the contract's group:
- the client cannot fail with `Denied` (`direct.typecheck.ts`: `Denied extends Effect.Error<ReturnType<Flat>>` is
  `false`, and the control `true` does not compile);
- the query's success keeps `{ error: string }`.

So the branch **lifts** the contract's Rpc into a renderer-side Rpc: the same tag and payload schema, the success
schema without `{ error }` (`successSchema.members[0]`), and `Schema.Union([Denied, IpcError])` as the error. A type
assertion keeps the lifted success plus `{ error }` equal to the contract's answer, and the payloads equal. This is the
renderer side of §3.4 («the adapter turns the errors inside the success unions into the `error` channel»); once errors
move onto the wire (§3.4, last item), the lift goes.

### 2.3 A side finding: the bridge type takes `never[]`

`KermachBridge['term']['list']` is `(...a: never[]) => Promise<…>`, so the adapter restates its own type from the
contract (`terminals.ts`). The same holds for `projects.list`, `projects.add` and `layout.set`; `term.create`,
`term.attach`, `term.hide` and `term.reorder` have real parameters. The members seen as `never[]` are those of the
table `BRIDGE` declared without `fields`, which go through `ChannelArgs` (`contract/bridge.ts:204`, used at `:216`).
The cause is a suspicion, not traced. The effect: `satisfies KermachBridge` at `main/preload.ts:271` cannot catch
wrong arguments on those members, since any parameter list is assignable to `never[]`. Not fixed in the spike.

### 2.4 Effect APIs called, checked at `effect@4.2.1`

| API | `@since` |
|---|---|
| `UiRpc.QueryService`, `UiRpc.Client` | 4.2.1 |
| `Query.Service` option `reactivityKeys` (through `UiRpc.QueryService`; the cache reads `Reactivity` from its context) | 4.2.0 |
| `Html.component`, `BrowserHost.mount` | 4.2.0 |
| `AsyncResult.match` (`effect/reactivity`) | 4.0.0 |
| `Reactivity.Reactivity`, `Reactivity.layer`, `invalidateUnsafe` | 4.0.0 |
| `Rpc.make`, `RpcGroup.make`, `RpcGroup.Rpcs`, `Rpc.Payload`, `Rpc.Success`, `Rpc.Error` | 4.0.0 (as in the contract) |
| `Context.Service` | 4.0.0 |
| `Schema.TaggedError`, `Schema.Union` | 3.10.0 |
| `Effect.retry`, `Schedule.spaced` | 2.0.0 |

`node_modules/effect` is 4.2.1, so the 0 errors of `tsc` below cover every call, `Layer.*` and `Effect.*` included.
Between the tag and `main` (`a6b739c299`), `UiRpc.ts` changes only `UiRpcError` (a `status` for a rejected WebSocket
upgrade) and `Query.ts` adds `Query.invalidate` and `Cache.invalidate`; `reactivityKeys` and the type `Client` are the
same.

Not used: `Query.invalidate` (`@since 4.2.2`, not released). At 4.2.1 the query class's own `invalidate(args?)` and a
Command's `invalidates` exist too; `reactivityKeys` was chosen because the adapter, not a component, owns the event.

`tsc -p renderer/next/tsconfig.json` (`strict`, `exactOptionalPropertyTypes`): 0 errors. It reports 23 warnings in
`renderer/next/` (9 `experimentalApiUsage` for `effect/ui`, 14 `unstableApiUsage` for `effect/rpc` and
`effect/reactivity`) and 2 suggestions (`schemaClassMissingBrand` on the two error classes). `contract/tsconfig.json`
turns `unstableApiUsage` off; the plan decides the same for `renderer/next/` (§5, question 2).

## 3. The workbench (§3.13)

### 3.1 What the branch adds (commit `b376ed1`)

- **Two dev dependencies**, pinned to `effect`: `@effect/ui-devtools` 4.2.1 (npm, 06.12) and its peer
  `@effect/platform-node` 4.2.1. They were not in the lockfile. Read at the tag `effect@4.2.1`
  (`packages/ui/devtools`); between the tag and `main` the package changes only `internal/inspector.ts`. pnpm also
  installs `redis` 6.4.0, a required peer of `@effect/platform-node` (dev only, §5 question 4).
- `renderer/next/vite.dev.config.ts`: `vp dev` serves `renderer/next/` on `127.0.0.1:5174` (`strictPort`) with
  `DevToolsVite.plugin({ overlay: true, hot: true, dispatch: false })` (`@since 4.2.0`). The build config is unchanged.
- `renderer/next/workbench.html` and `src/workbench.ts`: the project page's screen, moved to `src/screens/terms.ts`, over
  a fake adapter (`src/adapter/fake.ts`). The fake is a layer of the same `TerminalsClient` service that answers two
  fixture tabs; it never reads `window.kermach`. Under a dev CSP: the production one with `connect-src 'self'
  ws://127.0.0.1:5174 http://127.0.0.1:4774 ws://127.0.0.1:4774`.
- `test/spike-csp/workbench.cjs` starts `vp dev`, opens the page in a hidden Electron window used as a plain browser
  (no preload, no scheme, no app code), talks MCP (Streamable HTTP) to `http://127.0.0.1:4774/mcp`, and kills both
  processes by PID tree. Its output is `test/spike-csp/results/workbench.json`.

### 3.2 What it found

| Check | Result | Proof (`results/workbench.json`) |
|---|---|---|
| `vp dev` serves the workbench with `DevToolsVite` on | yes | the page carries `<meta name="effect-ui-devtools" content='{"url":"http://127.0.0.1:4774","size":1000}'>` and the scripts `/@effect-ui/devtools` and `/@effect-ui/hot` before the entry; the entry module is untouched |
| The MCP server answers | yes | `initialize` → `effect-ui-devtools` 0.1.0; `tools/list` → 16 tools |
| `list_instances` | yes | `list_sessions`: one session, app `Terms`, host `browser`, `connected: true`, `controllable: true`; `list_instances`: `{ instance: 0, path: "/Terms", component: "Terms" }` |
| `get_state` | yes | instance 0: `model: {}`, `props: {}`, and the results of both queries, `keyed` and `unkeyed`, each with the two fixture tabs |
| `dispatch` stays off | yes | the tool answers «Dispatch is off» |
| Loopback only | yes | while it ran, the only listeners on the two ports were `127.0.0.1:4774` and `127.0.0.1:5174`; a POST to `/mcp` with an `Origin` header got `403` |
| Killed by PID at the end | yes | `after`: no listener on either port; no process of the run left |
| Nothing of devtools in the build | yes | `vp build -c renderer/next/vite.config.ts` builds `project.html` and `projects.html` only; no `ui-devtools`, `@effect-ui` or `4774` in `renderer/dist/` |

With the dev CSP the page's console has only Vite's `connecting` / `connected` lines. Without a CSP (the first run),
Electron warned «Insecure Content-Security-Policy»; the dev CSP above is enough for the dev client, the overlay and the
MCP link. The overlay itself (its panel and Pick) was not looked at: the window is hidden and no screenshot was taken.

The CSP probe of §1 was run again after the screen moved to `src/screens/terms.ts`: the same results (0 sender
mismatches, no request to `/node_modules/`, only `200` answers, the adapter refetch and the control as before).

### 3.3 What it did not do

- No `Case` and no workbench page (`DevToolsVite`'s `workbench` option): §6 (2) asks for `list_instances` and
  `get_state` only. The Cases come with the screens (§3.13).
- `@effect/tsgo patch` (the `prepare` script) did not run in the spike's own `node_modules`, so `vp lint` and the
  Effect diagnostics there fail with «Unknown plugin: 'effecttsgo'». They were run with the patched toolchain of the
  working copy instead: 0 errors in `renderer/next/`, now 26 warnings (11 `experimentalApiUsage`, 15
  `unstableApiUsage`) and 2 suggestions.

### 3.4 What §3.5 and §3.13 of the answers change for the spike

- §3.5 (main keeps the four shell keys; the plugins' keys stay in `localStorage`, D-021 open for them after 05): the
  spike stores no state, so nothing changes. §1.2's note on the projects window holds: its page keeps none of the four.
- §3.13 (a dev-only browser workbench, not the Electron window): followed. The Electron window used here is only the
  browser of the test, and the Kermach windows and the sender check are not touched.

## 4. The branch's changes to main

| File | Change |
|---|---|
| `main/app-scheme.ts` | `nextPages()`: the switch `KERMACH_NEXT_PAGES=1` |
| `main/project-window.ts` | `dist/project.html` under the switch |
| `main/projects-window.ts` | `loadURL(pageUrl('dist/projects.html'))` under the switch, `loadFile` otherwise |
| `main/sender.ts` | the list of pages of §1.3 |

`tsc -p main/tsconfig.ts.json`: 0 errors in `main/`. The legacy run (`results/legacy.json`): `term:list` answers
`{"sessions":[]}` and the projects window on `file://` answers `projects:list`.

## 5. For the owners

1. **The sender list now or later.** The narrowed `sender.allowed` (§1.3) also closes «any file under `renderer/`» for
   the legacy pages. Should it land on `main` before 05's first page, or with it?
2. **Effect's experimental and unstable warnings in `renderer/next/`.** 23 warnings at 0 errors. Turn
   `experimentalApiUsage` and `unstableApiUsage` off for `renderer/next/` as `contract/` does, or keep them visible?
   §3.7 asks for 0 type-aware lint warnings.
3. **The lift of §2.2** is the adapter's way to put `Denied | IpcError` on the error channel over a contract whose errors
   are in the success. Accept it for 05, or move the errors onto the wire earlier (§3.4)?

4. **`redis` in the dev tree.** `@effect/platform-node` 4.2.1 declares `redis` as a required peer, so pnpm installs
   `redis` 6.4.0 and its five `@redis/*` packages with the devtools. Accept it, or mark the peer optional for pnpm
   (`peerDependencyRules`)?

No newer Effect API or devtools release was needed; no upgrade is asked for.
