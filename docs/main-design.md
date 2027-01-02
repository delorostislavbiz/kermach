# Design note: Migration 04 (S2)

This is step S2 of `docs/plan-migration-04.md`. It is written from the code at main 1b4b18d and from `docs/main-inventory.md`.
The Effect APIs are read at the tag `effect@4.2.1`. The executor STOPS here for the owners' OK before S3.

How to read it. "Section N" is a section of this note. "Plan §N" is a section of `docs/plan-migration-04.md`. "Decision N" is an
item of the list below. Line numbers are of the code that the inventory describes. Anything not checked in the code is marked
**not verified** in the text and is collected in section 12. The target layering and folder layout are in
`docs/main-architecture.md`. The note was written in two parts (the contract, plugins, the oracle and the perf budget; the
boundaries, build, runtime and DaemonLink) and put together here. Where the two parts disagree on a fact, both are kept and a
line "Note on the build" says so: they hold for either build, and which one is decision 1.

## Decisions for the owners

1. **The build.** The plan's single bundle `dist/main.cjs` (§5) cannot work as written: the plugins and bin/ require main's modules by path (129 lines in 34 files under plugins/, 3 in bin/), so one bundle would load a second copy of stateful modules. Recommended: S4 builds one file per module into dist/main/ (CJS) and moves those require paths mechanically; a test asserts each module is loaded once; the single bundle moves to the later Main Architecture Evolution. The reasoning is in section 3.1 and 3.2. Moving the plugin and CLI requires from `../../main/` to `../../dist/main/` is outside the plugin fence of plan §1 (3), so it needs your OK too.
2. **S5 is about 2.5 times the plan.** The inventory counts 105 plugin-owned channels, not about 40; 72 of them come from the plugins' own windows, the snapshot editor and a `<webview>` guest. Recommended: move all of them as in section 8.3 (core parts, `pluginWin:*`, the guest entry), in the ten pull requests of section 8.4.
3. **Core parts with an internal `handle(cmd, args, caller)`** for the built-in code that registers channels today, beside the published `(ctx) => ({ handle, stop })`. Recommended: yes. The alternative, per-project factories, cannot serve the Projects window, plugin windows or the answers of a plugin that is off (section 8.3).
4. **Payload check in report mode in 04** (a journal line, the call still runs) instead of refusing a bad payload. Recommended: report mode in 04; decide on refusing in 05 from the soak's journal (section 1.3).
5. **Four D-entries from the contract and the plugin move:** the boolean channels answer `false` on refusal (D-015); authorize runs before the payload is read, so a foreign page with a bad payload gets the refusal, not a throw (D-016); the report-mode journal line (D-017); the four plugin send channels become invokes (D-018). Recommended: all four, each with its red-first case from the crooked sweep. D-016 and decision 7 are one decision (sections 1.3, 8.3). Decisions 14 and 15 take D-019 and D-020.
6. **`settings:schemes` and `settings:version` stay sync in 04**, because making them async edits `renderer/dialogs.js`, outside the fence. Recommended: keep them sync in 04, change them in 05 (section 1.6).
7. **The adapter departs from the plan's wording in two places:** it authorizes before it checks the payload (plan: "decode, authorize"), and in the product it does not encode the answer by the schema (plan §3.4: "encodes the answer"); the transcripts check the answers' schemas instead. Recommended: both, as written in section 1.3.
8. **`main.log` is part of the oracle** (normalized, per step, as a set). Recommended: yes, with the normalizations of section 7.5.
9. **The start after a reboot** needs six reboots by the owner. Recommended: yes. Flushing the standby list with an elevated tool is the alternative, but it is a machine edge outside a test double (section 10).
10. **The perf gate is a fresh run of 1.1.1 in the same sitting**, not the numbers of the baseline page. Recommended: yes (section 10).
11. **`MainRuntime` is made in `start()` before `whenReady`**, so the daemon connect is not delayed; plan §2 says "after". Recommended: yes (section 4.1).
12. **The close in two phases:** pollers at `will-quit` with today's bounds, the link and `dispose` at `quit` in today's order, instead of "disposed on `will-quit`". Recommended: yes (section 4.1).
13. **Keep `daemon/protocol.js` and `daemon/client.js` as generated compatibility bundles at their installed paths** for the `update-stop.js` of later installers, with `daemon/claude-statusline.js`, `daemon/codex-hook.js` and `daemon/credits-tab.js` at their paths too. They move from S9 to S7 (section 9). Recommended: yes. Making `update-stop.js` self-contained can come later (section 11).
14. **The full-stop fallback** by the daemon's own journal, the command line and the start time, not by the install folder alone: a D-entry, Fix 1 (section 6.7). Recommended: yes. Candidate D-019 (section 6.7).
15. **A 15 s limit on `codexHook`** as a D-entry, Fix 2, candidate D-020 (section 6.8), after a check that the daemon does not queue asks past 15 s. Recommended: yes.
16. **The CLI moved to `dist/bin/kermach.cjs`, with the wrappers changed.** Recommended: yes. The other way is to allow a generated file in `bin/lib/` (section 11).
17. **A window's own `ensure` stays without the t1220 hello retry**, as today. Recommended: keep. No D-entry (section 6.4).
18. **`tray.js` and the shell watcher of `agents.js` stay plain TypeScript in 04**, though they have timers. Recommended: yes. They are candidates for Main Architecture Evolution (section 5).
19. **The channel-check exit of `protocol.js:50-52` is extended to the built CLI entry**, with the app root passed in. Recommended: yes. Without it a misconfigured `kermach` prints a stack (section 11).

## Where this note departs from the plan

- One bundle `dist/main.cjs` (plan §5) becomes one file per module in `dist/main/`: section 3.2, decision 1.
- S4 also moves the plugin and CLI require paths, outside the plugin fence (plan §1 (3)): section 3.3, decision 1.
- The `MainRuntime` is made before `whenReady`, not after (plan §2): section 4.1, decision 11.
- The close has two phases, not "disposed on `will-quit`": section 4.1, decision 12.
- `terminals.js` splits into six parts, not five (the agent-task typing is the sixth): section 2.2.
- The adapter checks the sender before it decodes the payload (plan §3.4 says "decode, authorize"): section 1.3, decision 7.
- The adapter does not encode answers by the schema in the product; the transcripts decode them instead: sections 1.3, 7.6, decision 7.
- The payload check runs in report mode in 04, it does not refuse: section 1.3, decision 4.
- `settings:schemes` and `settings:version` stay sync in 04: section 1.6, decision 6.
- Plugin-owned channels number 105, not about 40, so S5 is about 2.5 times the plan; core parts and `pluginWin:*` are new: sections 8.2, 8.3, decisions 2, 3.
- `daemon/client.js` and `daemon/protocol.js` move from S9 to S7 and stay at their old installed paths as generated bundles: sections 9, 11, decision 13.
- The perf gate is a fresh 1.1.1 run in the same sitting, not the baseline page's numbers: section 10, decision 10.
- The plugin send channels become invokes (D-018): section 8.3, decision 5.

## 1. The contract

Effect sources read at the tag `effect@4.2.1` (the version in `node_modules/effect/package.json`):

| What | Path at the tag |
|---|---|
| `Rpc.make`, `Rpc.Payload`, `Rpc.Success`, `rpc.annotate`, the fields `payloadSchema`/`successSchema`/`errorSchema` | `packages/effect/src/rpc/Rpc.ts:78-110, 466, 315, 985-1036` |
| `RpcGroup.make`, `group.requests`, `toLayer`, `prefix`, `annotate` | `packages/effect/src/rpc/RpcGroup.ts:38-160, 419` |
| `RpcServer.Protocol` (custom transports), `makeNoSerialization`, the shipped protocols | `packages/effect/src/rpc/RpcServer.ts:108, 1196-1229, 1239-1858` |
| `RpcClient.Protocol`, `RpcClient.make`, `FromGroup` | `packages/effect/src/rpc/RpcClient.ts:207, 643, 936` |
| `RpcSerialization` (`json`, `ndjson`, `jsonRpc`) | `packages/effect/src/rpc/RpcSerialization.ts:62, 168-341` |
| `UiRpc.QueryService`, `StreamService`, `CommandService`, `UiRpc.Client`, `UiRpcError` | `packages/effect/src/ui/UiRpc.ts:137, 194-217, 604, 657, 703` |
| `Schema.Struct`, `Tuple`, `Union`, `Literals`, `Unknown`, `Void`, `NullOr`, `optionalKey`, `Array`, `TaggedError`, `decodeUnknownExit` | `packages/effect/src/Schema.ts:3607, 4486, 5031, 5091, 3071, 3290, 5133, 2406, 4728, 17763, 1604` |
| `ParseOptions.onExcessProperty` | `packages/effect/src/SchemaAST.ts:491, 540` |

Facts at the tag that the decisions below rest on:
- The import path is `effect/rpc` (`packages/effect/package.json` exports `./rpc`), not `effect/unstable/rpc`. Every
  module in it is marked `@stability unstable` (`rpc/index.ts`). `effect/ui` `UiRpc` is `@stability experimental`, since 4.2.1.
- There is **no `MessagePort` protocol** at the tag. `RpcServer` ships socket, WebSocket, HTTP, stdio and worker-runner
  protocols; `RpcServer.Protocol.make` and `RpcClient.Protocol` are the hooks for a custom one (05's spike).
  `git grep MessagePort effect@4.2.1 -- packages/effect/src/rpc packages/effect/src/workers` finds only the
  `Transferable.MessagePort` schema (`workers/Transferable.ts:183`).
- `onExcessProperty` is only `"ignore"` (the default: unknown keys are **stripped**) or `"error"`. There is no "keep".
- `UiRpc.Client<R, Tag>` is structural: an object `{ [tag]: (payload, options?) => Effect | Stream }`, or one flat
  function (`UiRpc.ts:194-217`). It does not need `RpcClient`.
- `UiRpc.StreamService` reconnects by itself after a transport failure: 500 ms growing to 5 s (`UiRpc.ts:634-645`).

### 1.1 Domains and their channels

Main owns 89 channels: 71 invoke, 12 send, 6 sync (inventory §1.1). They split into six `RpcGroup`s. The cut follows
the plan's six names. Two choices: `agents:*` go to `terminals`, because they answer "what can a tab be started with".
`storage:legacy*` go to `windows`, because they are the page's start-up, not a setting.

| Group | Channels (today's names, kept as the `_tag`) | invoke / send / sync |
|---|---|---|
| `projects` (30) | `projects:list`, `:collapse`, `:mode`, `:section`, `:pick`, `:add`, `:orcaHas`, `:orcaImport`, `:update`, `:remove`, `:canCopy`, `:copy`, `:isCopy`, `:removeCopy`, `:canHistory`, `:enableHistory`, `:presets`, `:create`, `:groupAdd`, `:groupRename`, `:groupMove`, `:groupPlace`, `:groupRemove`, `:setGroup`, `projects:open` (send), `projects:rail`, `projects:railOpen` (send), `project:info`, `layout:get`, `layout:set` | 28 / 2 / 0 |
| `terminals` (22) | `term:sleepState`, `:list`, `:create`, `:attach`, `:update`, `:unhide`, `:hide`, `:warm`, `:ctxWin`, `:ctxDefault`, `:restart`, `:reorder`, `:close`, `:paste`, `:image`, `codexHook:status`, `codexHook:recheck`, `agents:list`, `agents:named`; send: `term:seen`, and the raw `term:write`, `term:resize` (section 1.5) | 19 / 3 / 0 |
| `settings` (14) | `settings:get`, `:set`, `:pickDir`, `:dir`, `apikey:get`, `apikey:save`, `apikey:check`, `tabIcons:add`, `tabIcons:remove`; sync: `settings:look`, `:dict`, `:schemes`, `:version`, `tabIcons:list` | 9 / 0 / 5 |
| `plugins` (2) | `plugins:list`, `plugin:call` | 2 / 0 / 0 |
| `windows` (7) | `projects:window`; send: `win:min`, `win:max`, `win:close`, `win:icon`, `storage:legacy-done`; sync: `storage:legacy` | 1 / 5 / 1 |
| `app` (14) | `app:stop-all`, `app:autostart`, `update:check`, `:download`, `:cancel`, `:install`, `:open`, `clip:read`, `link:has`, `link:open`, `link:project`, `link:terminal`; send: `clip:write`, `term:log` | 12 / 2 / 0 |
| **Sum** | 89 | **71 / 12 / 6** |

After S5 the `windows` group gets three more main-owned channels for plugin windows (`pluginWin:look`, `pluginWin:dict`,
`pluginWin:win`, section 8.3). `plugins` gets `browser:picked` as the one guest entry (section 8.3). The 105 plugin-owned channels are
not typed: S5 removes them before S6.

Event channels are a seventh table, not a group (section 1.4). There are 17 of them: 16 shared ones and `plugin:event`.
Entries are keyed by kind and name, because `term:hide` is both an invoke and an event name.

### 1.2 How an operation is written

- Each channel is one `Rpc.make(<channel name>, { payload, success })`. The `_tag` is the channel name, so the
  channel-set test compares strings, and the wire name never changes.
- **The payload follows today's wire exactly.** One object argument (`term:create({kind, cols, rows, opts})`) is a
  `Schema.Struct`. Positional arguments (`projects:update(id, look)`, `plugin:call(id, cmd, args)`) are a
  `Schema.Tuple`, and the adapter spreads it. No argument is `Schema.Void`. For 05 this is fine: `UiRpc` gives a
  struct payload its fields as args, and any other payload one `payload` arg (`UiRpc.ts:242-250`).
- **The kind is an annotation**, not a second schema: `rpc.annotate(IpcKind, "send")` with a `Context.Reference`
  `IpcKind` (`"invoke" | "send" | "sync"`, default `"invoke"`). A send or sync channel has `success: Schema.Void` or its
  return value.
- **The access rule is an annotation too:** `Access` = `"app"` (SA), `"project"` (SA + PO: the project of the sender's
  window, or the refusal), and after S5 `"pluginWindow"`, `"editor"`, `"guest"` (section 8.3). Migration 05 adds `"next"`: the
  two new pages only (`sender.allowedNext`, before the payload check; D-036). The adapter checks only what the
  event alone can tell. Two rules need the payload and stay in the handler, which gets the sender as `from`:
  - the window must be attached to the `sid` (`term:write`, `term:paste`, `term:resize`); today it runs after the
    early-input queue `queueOf` (`main/terminals.js:2521-2525, 2530-2532`), and that order stays;
  - only the Projects window may change `bypass` in `projects:update` (`main/projects-window.js:243`); git's rename from
    a project window (`plugins/git/window.js:365`) must keep working.
- **The refusal answer is an annotation:** `Refusal` = the exact value today's handler returns on a failed
  `sender.allowed`: `{ error: 'вызов не из окна программы' }` (`main/sender.js:57`), `false` (`term:paste`,
  `main/terminals.js:2530`), `null` or `[]` (the sync reads, `main/settings.js:616-621`, `main/tab-look.js:129`), or
  nothing (send).
- Errors stay **in the success schema** (section 1.3). `error` is `Schema.Never` for every operation in 04.
- Schemas have **no transformations** in 04 (no `Schema.decodeTo`, no defaults, no classes). Then the decoded type
  equals the wire type, and the adapter can pass the arguments on as they came (section 1.3).

The contract uses only `Rpc.make`, `RpcGroup.make`, `rpc.annotate`, `Schema.*` and the type helpers `Rpc.Payload`,
`Rpc.Success`. Nothing of `RpcServer` or `RpcClient` is used in 04 (plan §3.1: `effect/rpc` is unstable).

### 1.3 The adapter over Electron IPC

One module, `main/ipc/adapter.ts`, is the only place that calls `ipcMain.handle` or `ipcMain.on`. A function
`serve(group, handlers)` registers one Electron channel per operation of the group. It is called where today's module
calls `register()` (for example `main/project-window.js:42-57`), so the moment a channel appears does not change.

The steps of one call, in this order:

1. **Authorize.** `sender.allowed(e, ch)` as today (`main/sender.js:27`), then the `Access` rule: the project comes from
   `projectOf(e.sender)`, never from the payload. On refusal: the `Refusal` value and no further step.
   *This is not the plan's order* ("decode, authorize"). Today every handler checks the sender first and reads the
   arguments after (except the four of inventory §8, which throw first). A foreign page must get the refusal and its
   journal line, not a decode error. The check needs only the event, not the payload.
2. **Check the payload** against the schema with `Schema.decodeUnknownExit`. In 04 this runs in **report mode**: a
   failure writes one journal line (at most once a second per channel, as `sender.js:47-52` does), and the handler
   runs with the arguments **as they came**. Reason: today's handlers are lenient (`String(id)`, `!!force`,
   `x || ''`), and a decoded value would lose unknown keys (`onExcessProperty: "ignore"` strips them, and there is no
   "keep" at the tag). `settings:set`, `layout:set` and `term:create`'s `opts` pass on fields the handler cleans by
   itself. Refusing a bad payload is a behaviour decision (decision 4).
   The line names the channel and the path of the issue (`term:create: opts.cols: expected number`), **never a value**:
   `apikey:save` carries the API key and `settings:set` can carry the Telegram token (plan §1, secrets). It is a new
   `main.log` line, so it is a D-entry (candidate D-017). The UI never sends such a payload; plugin code in the page can.
3. **Handler.** A plain function `(payload, from) => value | Promise<value>` or an `Effect`. `from` is
   `{ webContents, project? }`, given by the adapter. No algorithm is in the handler (plan §3.4).
4. **Answer.** The handler's value goes to Electron as it is (Electron clones it). It is not encoded by the schema in
   the product. The schemas of the answers are proved against the wire by the transcripts instead: the replay runner
   decodes every recorded answer with the contract schema (section 7.6). This keeps the hot path free of a schema walk.

**The error shape on the wire stays as it is in 1.1.1.** The shapes found in the code are not uniform, and each is part
of the success union of its operation:
- `{ error: string }`: most invokes, and the refusal;
- `{ error, mainOff: true }` (`plugin:call`, `main/plugin-bridge.js:274`), `{ field?, error }` (`projects:create`),
  `{ error, dirty? }` (`projects:removeCopy`), `{ has: false, error? }` (`link:has`), `{ ok: false, error }`
  (markdown, until S5);
- `false` (`term:paste` on refusal), `null` / `[]` (sync reads on refusal);
- a thrown error. An invoke rejects with Electron's "Error invoking remote method" text. A send or sync listener that
  throws is an uncaught exception in main; `main/main.js` sets no `uncaughtException` handler (not verified what
  Electron 45 shows then). The adapter does not catch either case: same behaviour.

`contract/errors.ts` defines the shared schemas (`ErrorAnswer`, `Refused`) used in the unions. Moving errors into the
`error` channel of `Rpc.make` (tagged errors) is a wire change between main and the page. It has no user in 04, so it
waits for 05, where the renderer adapter is the only reader of `window.kermach` (notes §4.2).

**Two defects of inventory §8 touch the adapter.** Both are pinned first by the crooked sweep (section 7.3, session 7). Each
fix is a D-entry, made in S6 only if the owners say yes (decision 5); until then the answer stays as in 1.1.1:
- the boolean channels `projects:canCopy`, `:isCopy`, `:orcaHas`, `:canHistory` answer `{ error }` on refusal
  (`main/projects-window.js:231, 280, 311, 358`), which a page reads as true. Candidate D-015: they answer `false`.
- `term:write`, `term:resize`, `term:seen`, `term:create` destructure the payload in the handler's signature
  (`main/terminals.js:2190, 2343, 2521, 2547`), so an undefined payload throws before the sender check. Authorize
  first (step 1) makes a foreign page with a bad payload get the refusal instead of a throw. So the order of step 1
  and candidate D-016 are one decision (decisions 5 and 7). If the owners want the throw kept, these four channels
  must read their payload before the sender check, as today.

### 1.4 Events: typed event channels, not `stream: true`

**Decision: events stay `webContents.send` channels, described in `contract/events.ts` as `{ name, payload }` with a
`Schema` for control events and a plain type for `term:data`.** An event is not an `Rpc`.

Why:
- A `stream: true` operation starts with a request from the page and needs subscribe, ack and cancel messages. Today an
  event is a push without a request. Serving streams over Electron IPC would add those messages, which is a wire change,
  in a step whose transport is not changed (plan §3.1).
- 05 does not need it on the wire. `UiRpc.Client` is structural (`UiRpc.ts:194`): the 05 adapter can expose an event
  channel as a `Stream` on its own side and give it to `UiRpc.StreamService`, with no change between main and the page.
  If the 05 transport spike adopts `RpcServer`, a `stream: true` operation can be added then.
- `term:changed`, `projects:changed`, `project:changed`, `projects:railChanged` are coarse void signals: "ask again".
  A `StreamService` stores each element as the entry's value. That fits a value, not a void tick. In 05 these signals
  invalidate `Query.Service` tags (notes §4.2).
- `term:lost` stays owned by main (`main/daemon-link.js` reconnects). `StreamService` retries by itself after a
  transport failure (500 ms to 5 s). A stream of `term:lost` would put a second reconnect loop into the renderer, which
  plan §3.1 forbids. The 05 adapter must not wrap `term:lost` in a retrying stream.

The 17 main-owned event channels (inventory §1.3): `settings:changed`, `projects:changed`, `project:changed`,
`projects:railChanged`, `win:blur`, `win:focus`, `term:data` (raw), `term:attached`, `term:exit`, `term:changed`, `term:lost`, `term:show`,
`term:hide`, `update:progress`, `tabIcons:changed`, `prefs:changed`, `plugin:event`. Main sends them through one typed function,
`emit(wc, event, payload)`, so a send without a contract entry fails the type check as a handler does.

**Every preload subscription returns an unsubscribe function** (`() => ipcRenderer.removeListener(ch, f)`), as 12 of
the 23 already do (`main/preload.cjs:130-134`). The 11 that return `ipcRenderer` today (inventory §2.2:
`main/preload.cjs:25, 27, 65, 71, 77, 114-120`) change. That is a change of what a page receives, from an object to a
function. No page uses the old return value (not verified by a full search; S6 searches `renderer/` and `plugins/`).

### 1.5 The raw data plane

`term:data` (event `{ sid: string, data: string }`, `main/terminals.js:1863-1866`), `term:write` (send
`{ sid: string, data: string }`) and `term:resize` (send `{ sid: string, cols: number, rows: number }`) are plain
TypeScript types in `contract/data-plane.ts`. There is no schema check per chunk and no RPC framing. The adapter
registers `term:write` and `term:resize` through a separate `serveRaw()`: authorize (`"subscribed"`), then the
handler. No report-mode check runs on them, because they are on the path of every key press (echo 21.5 ms, section 10).

### 1.6 The six sync reads, one by one

| Read | Decision | Why |
|---|---|---|
| `storage:legacy` | stays sync | The preload reads it before any page code, else `localStorage` is empty (`main/preload.cjs:6-16`, t1409). |
| `settings:look` | stays sync | `renderer/theme.js` is the first script (`index.html:8`) and sets the colours before the first paint (no dark flash, t257). |
| `settings:dict` | stays sync | `renderer/i18n.js` translates the page before the first paint (t258). |
| `tabIcons:list` | stays sync | `renderer/icons.js:427` calls it in synchronous code that builds the tab strip of restored tabs; an answer later would draw default icons first, then swap them. Its known hang after a reload (`main/tab-look.js:120-121`) has a workaround in place. |
| `settings:schemes` | stays sync in 04, async in 05 | Read in synchronous code when Settings opens (`renderer/dialogs.js:905`). Making it async edits `renderer/`, which is outside the fence of plan §1 (3). Not needed before the first paint. |
| `settings:version` | stays sync in 04, async in 05 | The same (`renderer/dialogs.js:1464`). |

The contract marks the last two `sync` with the note "not before first paint: async in 05". decision 6 asks the
owners whether to break the fence for them in 04 instead.

### 1.7 Where the contract lives, and how each side is typed

```
contract/
  ipc/projects.ts  ipc/terminals.ts  ipc/settings.ts  ipc/plugins.ts  ipc/windows.ts  ipc/app.ts   one RpcGroup each
  annotations.ts   IpcKind, Access, Refusal (Context.Reference keys)
  errors.ts        ErrorAnswer, Refused
  events.ts        the 17 event channels
  data-plane.ts    term:data, term:write, term:resize
  bridge.ts        the window.kermach member table: member name → channel and argument order
  index.ts         Contract = all groups; channels(): every channel name by kind
  plugin.ts        plugin interface v1 (section 8.6)
```

- **The preload** is TypeScript, built to `dist/main/preload.cjs` (S4 builds it file by file like the rest of main, not
  as a bundle `dist/preload.cjs`: `docs/s4-build.md`; `main/preload.ts` since #74). It uses the contract **for types
  only**. It runs sandboxed (`sandbox: true`, `main/project-window.js:112`, `main/projects-window.js:616`) before the first paint, so no
  `Schema` code runs in it. The bridge object is written by hand and ends with `satisfies KermachBridge`.
  `KermachBridge` is a mapped type built from `bridge.ts` and the groups: an invoke member returns
  `Promise<Rpc.Success<R>>`, a send member `void`, a sync member the value, a subscription `() => void`. The coercions the
  preload does today stay in it (`!!force`, `o || {}`, `project || ''`, `main/preload.cjs:53, 87, 139-140`). A table
  keeps the member names that differ from the channel (`pickFolder` → `projects:pick`, `setIcon` → `win:icon`).
  `window.terminalus` stays the same object (`main/preload.cjs:276`).
- **Main:** `serve(group, handlers)` takes a mapped type with one key per `_tag`, typed by `Rpc.Payload` and
  `Rpc.Success`. A missing handler, or a handler for a channel the contract lacks, fails the type check.
- **05's renderer:** its adapter implements `UiRpc.Client` for each group over `window.kermach` (or over the transport
  the 05 spike picks), so `UiRpc.QueryService` / `CommandService` are made from the same groups.

### 1.8 The channel-set test and the unsubscribe test

**Channel-set test (unit and smoke):**
- Static, in `test/unit` like `test/unit/layers.test.mts`: `ipcMain.handle(` and `ipcMain.on(` appear only in
  `main/ipc/adapter.ts`, and not at all in `plugins/` (after S5, except the guest entry served by the adapter).
- At run time, in the app smoke: the test entry wraps `ipcMain.handle` / `ipcMain.on` before main loads (as
  `test/smoke/app-smoke.cjs:7-41` patches `electron`) and collects the names with their kind. Registration is lazy per
  window kind (`main/project-window.js:42`, `main/projects-window.js:162`). So the smoke opens every kind first: the
  Projects window, a project window, one plugin window, the snapshot editor. Then the set of names by kind must equal
  `channels()` exactly.

**Unsubscribe test (smoke; step 2 in channel stable, since 02.01.2027):** a hidden project window with three shell tabs and the built-in plugins on.
1. In the page, for each of the 17 events: subscribe twice through `window.kermach`, check the returned value is a
   function, then call the test's emitter in main (the test entry holds the `webContents`). The callback count must be
   2. After one unsubscribe: 1 more. After both: none.
2. Main side: close the window and open it again five times. After each reopen: `ipcMain.listenerCount(ch)` is the same
   for every channel; one event emitted reaches the page exactly once (a leaked main-side listener per window shows as a
   double delivery or a send to a destroyed `webContents`); the daemon connections seen by the recording proxy (section 7.2)
   do not grow; the journal has the line «главная часть остановлена — окно проекта закрыто» once per main part
   instance per close (`main/plugin-bridge.js:78`).

A closed window's renderer dies with its listeners, so the renderer side of "no listener left" is step 1, not step 2.

**Step 2 as made (14.12.2026, `docs/answers-04-s10.md` §3 part A 3):** `test/smoke/listeners.cjs`, run by
`test/smoke/run.cjs` after its starts, in channel stable. Until 02.01.2027 it ran in channel next too. That run was taken away:
both counted the same, and neither had named a leak since 01.12. What it no longer sees is a leak that only channel next has; by hand
it is `node test/smoke/run-listeners.cjs --channel=next`. It cycles every kind of window main opens from a
page: the Projects window, the Dashboard, the Tasks window, the Automations window and the project window (three shell
tabs), five times each, with another window open so the app stays up. With the window open and after it closed it reads:
the listeners per channel of `ipcMain` and its invoke handlers; the listeners per event of `app`, `nativeTheme`,
`screen`, `powerMonitor`, `process`, the default session, the project's site sessions, the window that stays open, and
the new window and its `webContents`; the adapter's registered channels; DaemonLink's `onClient` subscribers, each live
wire client's listeners, the attach subscriptions not detached and the number of live clients; MainRuntime's running root
fibers; the tables of `main/terminals/state.ts` and the plugin main parts alive; the windows and `webContents` of
Electron. Nothing may grow against the second cycle. For the project window also: one daemon `updated` gives the same
number of `term:changed` to the new window in each cycle, and each close writes «главная часть остановлена — окно проекта
закрыто» once per main part it ends. It wraps main's exports from outside (`Module._load`), so main's code has no test
seam. Red first with leaks planted in main for one run (`D:\AI-PROJECTS\Kermach\listeners-proof\`). Not cycled: the
snapshot editor of the Browser plugin (it opens only over a captured site page); the 1 × 1 owner window of `main/stop-all.ts`
(it holds the system question «Остановить всё?» when no window is visible, and a yes ends the app); the one-time
`legacy-storage` helper; the page-reading and sign-in windows of `plugins/automations/browser.js` (they open in the
process of an automation run, `plugins/automations/run.js`, not in main); Settings is a dialog inside the page (`renderer/dialogs.js`), not a window. The
pure part of a project window's scope, `main/terminals/dispatch.ts`, has its domain test,
`test/main-domain/window-scope.test.mts`.

## 2. Boundaries and the split of `terminals.js`

The target layering, the folder layout and the per-domain table are in `docs/main-architecture.md`. This section holds the rules of plan §3.4 as they apply to the code, and the split of `terminals.js`.

### 2.1 The rules (plan §3.4)

- An IPC handler is an adapter: decode with the contract's schema, `sender.allowed`, the project from the sender's window,
  one call, encode. Today's handlers in `terminals.js:2149-2552` carry algorithms (the attach queue `:2277-2314`, the
  restart loop `:2421-2454`, the close wait `:2483-2517`). These move into the application service.
- Application and domain code do not import `electron`, `node:fs`, `node:child_process` or `node:net`. They get ports
  as parameters (plain TypeScript) or services (Effect modules).
- Only the entry (`main/main.ts`), `main/windows/**`, `main/ipc/**` and `main/adapters/electron/**` import `electron`.

### 2.2 Where the 2,560 lines go

The plan expects five parts. The code has six: the agent-task typing (`:1383-1764`, 380 lines) fits none of the five.

| Part | Lines today | What goes there |
|---|---|---|
| 1. **Launch spec** (pure) | `128-134` withHint, `338` PS_ARGS, `352-430` launch, `439-457` OWN_FLAGS and the context-window rules, `522-568` ALLOW_FLAGS and notAllowed, `650-681` grokConfig, the validation half of `693-814` checkExtra, `830-872` launchWith and wakeOf, `917-924` resumeIdOf, `928-1059` the tab view (pick, pickSaved, entryOf, tabName, titleOf, freeTitle) | One function: `launchSpec(facts, request) → { file, args, meta, env } \| { error }`. |
| 2. **Terminal application service** | `1077-1089` projectSessions, runningConversation; `1098-1203` revive; `1215-1315` openTab, openTabHeld, openTabRun; `1328-1381` openFromPlugin, openAutoContinue, openLinkTerminal; `1772-1820` show and hide; `1879-1915` daemonCause, daemon(); `1924-2013` readTab, writeTab, projectTabs, onState, armFirstList; the bodies of term:update, warm, ctxWin, restart, reorder, close; `286-309` codexHookArgs and the hint | Create, restore (revive), close, restart, reorder, update; the plugin calls (`ctx.openTab`, `readTab`, …). |
| 3. **Tab store** | the calls into `tabs.js` (load, add, replace, patch, remove, arrange, titles, reorder); `996-1004` entryOf; the session-id rule `2044-2056` | `tabs.js` already is the store. The part adds entryOf and the rule "a new conversation id goes to the file even without a window". |
| 4. **Window event dispatch** | `61-74` subs and the early queue; `1064-1071` watchersOf; `1823-1873` detachAll, writeIn, attachTo; `2024-2104` the daemon events to `term:changed`, `term:exit`, `term:lost`; `2199-2274` pushEarly, drain, dropEarly, pasteIn; the `term:write`, `term:paste`, `term:resize` paths | Which window gets which bytes and events. Owns `subs`, `early`, `hiddenS`. |
| 5. **DaemonLink** (S7) | the client swap and `close` in `wire` (`2024-2026`, `2095-2101`), `daemon()` (`1907-1915`), sendSleep `2129-2147`, the `runs` request `2105-2123` | See section 6. |
| 6. **Agent task** | `1383-1764` taskFile, the typing queue, quietOf, typeLine, drawnOf, busyOf, openAgentTask | `kermach agent open` and task typing into a tab. |

Two pieces are adapters, not parts: the Codex install probe (`136-270`: npmShim, codexDirect, codexInstall, codexHelpOf,
codexHelp, codexNoDaemon — it spawns `codex --help`) and the conversation index (`878-910`: claudeHome,
hasConversation — it walks `~/.claude/projects` and `~/.codex/sessions`).

### 2.3 The launch spec is not pure today

`launch` and `checkExtra` read the machine. To make the spec pure, these facts are gathered first and passed in:

- the found programs: `findProgram('claude' | 'codex' | 'node')` (`:354`, `:380`, `:414`) and the unwrapped npm wrapper
  (`codexDirect`, which reads the `.cmd` file through `cmd-shim.unwrap`);
- the Codex help flags of the installation (`codexHelpDone`, `:265-270`);
- the daemon's `hooksSettings` and the Codex hook args (`:292`);
- the bypass ban file (`bypassOff`, `:317-328`, reads four settings files);
- whether a conversation exists (`hasConversation`, `:898-910`) and the Claude agent files (`agents.named`, `:799`);
- whether an API key is set (`api-key.info`, `:405`);
- the data folder (`ctx.dataDir`, `:406`) and the path of `credits-tab.js` (`:408`, today `__dirname`-relative);
- a fresh UUID (`crypto.randomUUID`, `:376`, `:407`), injected so tests can fix it;
- the environment values read inline: `PATH`, `SystemRoot`, `ProgramFiles`, `SHELL`, `GROK_CONFIG`, `CODEX_HOME`,
  `CLAUDE_CONFIG_DIR`, `process.platform`, `process.execPath`;
- the folder checks of `linkCwd` and `autoCwd` (`:472-504`: `statSync`, `realpathSync.native`) and the network-folder
  state (`alive.ok`, `:743`).

`mcpConfig` (`:580-604`) **writes** a file. In the split the spec returns "this MCP file with this content"; the service
writes it and holds it (`mcpHold`, `mcpRelease`, `:610-636`) before it calls the daemon.

### 2.4 The seams and what stays coupled

- The **module maps** `notices`, `fresh`, `exits`, `reviving`, `reviveLeft`, `launching`, `reviveBegun`, `abandoned`,
  `mcpFiles` (`:80-121`, `:610`) are read and written by revive, list, close and the dispatch. They stay together as one
  `TerminalState` object owned by the application service and passed to the dispatch. They are not split further: the
  races they guard (t192, t582, t787, t1353) depend on writes made before the first `await`.
- `hideFromPlugin` removes a window subscription (`:1810-1817`) and `term:list` asks the dispatch for `pickLive`. The
  service talks to the dispatch through a small port (`detach(projectId, sid)`, `show(projectId, sid)`), not through
  `subs`.
- Main imports plugin code: `plugins/browser/cli` (`envFor`, `hintArgs`: the tab environment, `KERMACH_NODE` and the
  `bin` folder in `PATH`, `cli.js:112-125`) and `plugins/roadmap/main` (`enterStateOf`, `fieldOfAnsi`, `:1556`, `:1582`).
  They become ports given by the entry (`TabEnv`, `ScreenParse`), so the application code has no path to `plugins/`.

### 2.5 "Create a terminal" without Electron

The application service takes its ports as one object: `daemon` (list, create, kill, update, read, write, attach),
`store` (the tab store), `settings`, `facts` (the gatherers above), `dispatch`, `log`, `clock` (sleep and now), and
`random` (UUID). A unit test opens a Claude tab with a fake daemon, a tab store in memory and fixed facts, and compares the
`create` frame and the tab record with the transcript of 1.1.1 (S3). The restart loop (`:2442`, 75 × 200 ms), the close
wait (`:2500`, 5 s) and the first-list deadline (`:1994`, 30 s) wait on the `clock` port, so the test does not wait
real seconds.

### 2.6 The import rule and its test

A new `test/unit/main-layers.test.mts`, in the form of `test/unit/layers.test.mts` (it strips comments and greps the
code):

- outside the entry, `windows/`, `ipc/` and `adapters/`: no `electron`;
- in the launch spec and the other pure files: no `node:fs`, `node:child_process`, `node:net`, no `process.env`;
- in the Effect modules (section 5): no `setTimeout`, `setInterval`, `new Promise` or empty `catch` (plan §7);
- no `require` or `import` of `../plugins/` from `main/` outside the entry and the adapters;
- an allowlist of files not converted yet, which may only shrink (the same ratchet as the type check).

## 3. The build

### 3.1 One fact first: plugins and `bin/` load main by path

Main is not a closed program. Code outside it loads main's modules by a relative path at run time:

- the plugins' main parts and plugin code that main itself loads require `../../main/<x>` — 26 modules directly. The most
  used are `terminals` (15 sites), `dir-alive` (15), `settings` (10), `i18n` (10), `project-window`, `plugin-bridge` and
  `find-program` (8 each);
- with what those modules require, **42 of the 61 files of `main/`** are reachable from `plugins/` and `bin/` (a
  read-only script over the literal `require` paths; dynamic requires are not counted, so the real number is not lower);
- main requires plugin code the other way: `main.js:39,41,140,189,193,254`, `terminals.js:33,1556,1582`,
  `project-window.js:18,52,56`, `projects-window.js:162-168,362,369,404`, `dashboard-window.js:22`,
  `worktree.js:210,624`;
- `plugin-bridge.js:203` loads every plugin's `main.js` from disk with `require(pl.main)`;
- `bin/lib/kermach.js` requires `main/worktree.js`, `main/i18n.js`, `main/find-program.js`, `daemon/protocol.js`,
  `daemon/client.js` and many plugin files by `path.join(__dirname, '..', '..', …)` (`:1035`, `:2100-2102`, `:2254`, …);
- `daemon/credits-tab.js:47,87-88` requires `../main/api-key`, `../main/find-program` and `../plugins/credits/main`;
- `build/update-stop.js:29,57` requires the **installed** `resources\app\daemon\protocol.js` and `client.js` of the old
  version.

Inside one process a module must exist once. `terminals.js` keeps its state in module variables (`ctx`, `client`, the
maps at `:57-121`, `:610`). If the app ran a bundled copy and a plugin required the source file, the plugin would get a
second `terminals` whose `ctx` is `null` and would answer «терминалы ещё не готовы». So the build (section 3) is decided by this,
not by the bundler.

### 3.2 Decision: main is built file by file in 04, not into one `dist/main.cjs`

Because of section 3.1, one bundle would put a second copy of every stateful module into the process as soon as a plugin requires
`../../main/<x>`. Externals do not help: the externals must include everything a disk-loaded file requires, which is 42
of 61 files and growing with each require.

So `vp pack` builds main **one output file per source file**, in the same tree, under `dist/main/`. The output extension
is `.js`, CommonJS: `package.json` has no `"type"`, and `agent-limits/index.js:57` filters its providers by `.js`. The
`pack` CLI of `vite-plus` 1.10.0 has the options `--unbundle` and `--root` (`node_modules/vite-plus/dist/pack-bin.js`).
What they produce — file names, the rewrite of relative requires, the `.js` extension — is **not verified**; it is the
first spike of S4. If `--unbundle` does not give one file per module with stable paths, plain `tsc` emit is the fallback
for main.

- `package.json` `main` → `dist/main/main.js`.
- **The preload is built** to `dist/main/preload.cjs` with the other files of main (S4 chose this over a bundle
  `dist/preload.cjs`, `docs/s4-build.md`): it requires only `electron` (`preload.cjs:2`), and a sandboxed preload cannot
  require files anyway. The plugin preloads (`plugins/{automations,dashboard,tasks}/preload.cjs`) stay
  as they are.
- **The daemon bundle is unchanged** (`vite.config.ts` `pack`, entry `daemon-next`). Main's entries join the same
  `pack` block. `clean: true` stays, so one `vp pack` builds all of `dist/`.
- **One bundle for main comes later,** when built-in plugins reach main only through their `ctx` and the capabilities of
  S5, and `bin/` has its own bundle (section 11). That is Main Architecture Evolution (decision 1).

### 3.3 The requires of plugins and `bin/` follow the output

With main built to `dist/main/`, the source `main/` holds TypeScript (plan §7: no JavaScript in `main/`). The plugin and
CLI paths `../../main/<x>` (127 literal sites in `plugins/`; in `bin/lib/kermach.js` 3 to `main/` and 10 to `daemon/`) and `../main/<x>` in `daemon/credits-tab.js` must
point at `dist/main/<x>`. Count note: `git grep` finds 129 lines in 34 files under `plugins/` (decision 1); this paragraph counted 127 literal sites with its own script. This is one mechanical commit in S4. It is outside the scope fence of plan §1 (3) (plugins only for
plan §3.2), so it needs the owners' OK (decision 1). A unit test then forbids the source path `../../main/` (and
`../main/`) in `plugins/`, `bin/` and `daemon/`; `dist/main/` stays allowed. A smoke check asserts that the running app has each main module once in `require.cache`.

### 3.4 Externals

- `electron` (main, preload).
- `node-pty`, `@xterm/headless`, `@xterm/addon-serialize`: the daemon's list (`vite.config.ts:77` `external`); main does not load them (**not verified** beyond a grep of `main/`).
- Everything under `plugins/`: loaded from disk, never bundled. Main reaches it only through `appPath()` (below), so the
  bundler never follows it.
- `effect` is inlined into the daemon bundle on purpose (`noExternal`, so a running daemon is not hit by an update).
- For main, `effect` is not loaded from `node_modules` either: the modules main uses are bundled into one CommonJS file,
  `dist/effect-main.cjs` (`build/effect-main.ts`), and main's `import … from 'effect'` becomes a require of it. Loading
  the barrel from `node_modules` took 514 ms against 19 ms for the bundle (`docs/s7-core.md`); the owners accepted it
  (`docs/answers-04-s10.md` §2, item 4). An earlier version of this bullet said `effect` may stay in `node_modules` for
  main.

### 3.5 The order of start-up

Today, `main/main.js`:

1. `:12` `require('electron')`;
2. `:15` `require('./hang-watch').wrapSync()` — the sync wrappers come before any module takes `fs` or
   `child_process` (t1993);
3. `:24-35` `require('../daemon/protocol')` in `try`: it has import-time side effects — the channel check that may
   `process.exit` (`protocol.js:44-56`), the move of the old data folder (`protocol.js:82-89`) — and a `channel` error
   shows a dialog and quits;
4. `:39`, `:41`, `:43` the branches `--automation`, `--automation-batch`, `--tray`, each with a top-level `return`,
   before `app.setPath` and the single-instance lock;
5. `:44-62` the app modules.

The TypeScript entry keeps this order:

- the first import is a side-effect module `./hang-watch-first.ts` that calls `wrapSync()`. ES module imports evaluate in
  order, and `daemon/next/main.ts:7` already relies on this for `./infra/channel-first.ts`;
- `protocol`, the branch modules and the app are loaded with `require()` inside a `main()` function, not by `import`: an
  import would be hoisted above the `try` and above the branches;
- `main()` replaces the top-level `return`. Whether `vp pack` keeps a top-level `return` is **not verified**, and the
  design does not need it;
- the app itself moves to `main/app.ts` and is required only after the branches.

**`KERMACH_NODE` is not a branch of `main.js`.** `plugins/browser/cli.js:120` puts `KERMACH_NODE = process.execPath` into
every tab. The wrappers run `"%KERMACH_NODE%" "%~dp0lib\kermach.js"` with `ELECTRON_RUN_AS_NODE=1` (`bin/kermach.cmd:11,18`,
`bin/kermach:13`). Electron then runs the CLI script as Node and never loads `package.json` `main`. The CLI mode depends
on the CLI's own built path (section 11), not on main's entry.

Tests: the smoke test of the entry modes (plan §4) starts the built app with no flag, `--automation`, `--tray`, and the CLI
under `ELECTRON_RUN_AS_NODE=1`. A unit test loads `dist/main/main.js` with a fake `electron` and a require hook. It checks
that `fs.readFileSync` is wrapped before `daemon/protocol` loads, and that with `--automation` no module of the app
(`terminals`, `projects-window`, …) is in `require.cache`.

### 3.6 Paths: no `__dirname` outside one module

A new `main/paths.ts` exports `APP_ROOT` and `appPath(...parts)`. `APP_ROOT` is found once, from the file's own place in
the built tree, and checked: `<APP_ROOT>/package.json` must exist, else the entry fails loudly. Every path below goes
through it:

| Today | Points at |
|---|---|
| `app-scheme.js:14` `SRC = path.join(__dirname, '..')` | the app root served by `kermach-app://` |
| `sender.js:12` `PAGES` | `renderer/` — the base of the sender check, security-relevant |
| `project-window.js:112`, `projects-window.js:616` | `preload.cjs` → `dist/main/preload.cjs` (`TARGETS.preload`, S4) |
| `projects-window.js:629` | `renderer/projects.html` |
| `legacy-storage.js:47` | `main/legacy-storage.html` → it must be copied next to the output, or moved to `renderer/` |
| `dashboard-window.js:24` | `plugins/dashboard` |
| `plugins.js:107` | the built-in `plugins/` |
| `notify.js:64`, `tray.js:25-26`, `win-icon.js:15` | `icons/` |
| `terminals.js:408` | `daemon/credits-tab.js` |
| `hang-watch.js:308` | `diag-cpu.js` for the watch thread (the worker code is a string, `:35-113`) |
| `exec-worker.js:427` | `new Worker(__filename)`: the file starts itself as the thread. File-by-file output keeps this; a single bundle would start the whole app in the thread |
| `agent-limits/index.js:57,60` | `readdirSync(__dirname)` and `require` of each provider |
| `tray.js:129` | `app.getAppPath()` for the relaunch in a dev run (already explicit) |

Outside `main/`, loaded by main: `daemon/client.js:252-256` (the daemon entry `../dist/daemon-next.cjs` and the
"installed" test), `daemon/platform.js:63,94,146` (the own `package.json` and `isInstalled`), `daemon/protocol.js:50-52`
(the entry check by `require.main`), `plugins/browser/cli.js:32` (the `bin` folder put first in the tabs' `PATH`).
`platform.js:57-63` finds `package.json` by a fixed depth ("daemon/ and dist/ are one level below"). From `dist/main/` the
depth is 2, and from a CLI bundle in `bin/` it is different again: a wrong depth reads the wrong `package.json` — the D-012
class of defect. So `readOwnPackage` takes the root from its caller in S9, and `test/unit/bundle.test.mts` gets one case
per bundle: the package read is the app's, and no repository `package.json` is inlined.

The paths are tested from the installed layout: one list of `appPath` targets is checked in a unit test after the build,
and the same list by `build/smoke-install.cjs` on the installed app. That smoke test asserts `resources/app/main/main.js`
today (`:174`). S4 changes it to the new entry. `build/stage.mts:133-137` copies only `dist/daemon-next.cjs` from `dist/`.
S4 copies all of `dist/` and stops copying the `main/` sources (`CODE_DIRS`, `:46`).

### 3.7 Source maps

**Two builds** (owners' answer of 14.12, `docs/answers-04-s10.md` §1; measured in `docs/migration-04-measure.md`, "The
second fix"):

- **Production, the default.** `vp pack` — what CI tests and what the installer ships — builds main with
  `sourcemap: false`. The app has no `.js.map` in `dist/main/` (`build/app-files.mts` copies none, and
  `build/smoke-install.cjs` checks that the installed `main.js.map` is absent), and `process.setSourceMapsEnabled` is never
  called. Reason: with the maps on, Node scans the lines of every file main loads (`maybeCacheSourceMap`), about 5 ms
  before the first window in Electron 45 on Windows; 1.1.1 had no maps.
- **Development, by script.** `pnpm run build:dev` (and `pnpm start`, which runs it) builds main a second time with
  `vp pack -F main --sourcemap`. The code is the same, line for line; only a `//# sourceMappingURL` line is added at the end
  of each file, with its map beside it. The entry (`main/hang-watch-first.ts`) turns the maps on when its own map is there,
  so the stacks that main writes to `main.log` («демон не запустился: <stack>») name the TypeScript lines. The build is
  chosen by the script, not by an environment variable, so CI always tests the build that ships.
- **The check of the build** (`test/unit/main-build.test.mts`) takes the tree as it is: after `pnpm start` the
  development build is in `dist/main/` until the next `vp pack`, so locally either build passes when it is whole (every
  file names its map and has it beside it, or none does and no map is there). A map beside a file that does not name it
  is an extra file, red. On CI (GitHub sets `CI`) only the production build passes: no file names a map, no map is
  there.
- **The release keeps the maps.** `release-win.yml` and `release-stable.yml` build main again with maps after the
  installer and keep `dist/main/**/*.map` as the workflow artifact `main-source-maps` (90 days). Main is built file by
  file and not minified, so an unmapped stack from a user's `main.log` already names the same file; the artifact maps its
  line to the TypeScript one.

### 3.8 S4 with the code still JavaScript

S4 changes the build and nothing of the behaviour:

1. `paths.js` and every `__dirname` of the table go through it;
2. `main/main.js` gets the order-keeping shape (side-effect first module, `main()`, the app required after the branches);
3. `vp pack` builds `main/**/*.js` file by file to `dist/main/`, the preload with them to `dist/main/preload.cjs`;
4. `package.json` `main` moves to `dist/main/main.js`; staging copies `dist/`;
5. the plugin and CLI require paths move to `dist/main/` (if the owners agree);
6. the tests that start main by its source path move to the built path. These are the ported checks `t-warm-tab`
   (`win.js:362`), `t1216-launch` (`launch.js:55`), `t1315-moved` (`ui.js:222`), `t334-states` (`shot.js`), and
   `test/smoke/app-smoke.cjs`.

Done when the transcripts, smoke and install smoke are green and the start is within +10 %. With one file per module the
number of files read at start is the same as today, so no start-up gain is expected from S4.

## 4. MainRuntime and the service graph

### 4.1 Where the runtime is made

- **One `ManagedRuntime` in the app process** (`ManagedRuntime.make`, `ManagedRuntime.ts:325`), never
  `NodeRuntime.runMain`.
- **It is made in `start()`, right after the single-instance lock (`main.js:102-108`), not after `app.whenReady()`.** Today the
  daemon link starts at `main.js:154` and `ensureLogged()` at `:184`, both before `whenReady` (`:197`, `:597`). The
  baseline connects at 337 ms (warm) and shows the window at 563 ms. Waiting for `whenReady` would move the connect behind
  it. `ManagedRuntime` builds its layers on the first run, not at `make` (`ManagedRuntime.ts:359-382`: `buildFiber`
  is forked on the first use), so making it early costs nothing until it is used. The
  Electron services that need a ready app (Tray, `net`, `Notification`) wait for `ElectronApp.whenReady` inside. This
  differs from the wording of plan §2 (decision 11).
- **The close has two phases, in today's order:**
  - `will-quit` (`main.js:225-266`): the pollers' scope is closed. Each stop keeps its bound — 6 s for the Codex and agent
    polls (`CODEX_STOP_MS`, `:222`) and the 8 s settle of `exec-worker` — and keeps its journal line
    («лимиты Codex: опрос не остановился за 6 с — выход его не ждёт»). It runs beside the plain waits that are not converted
    yet. The handler keeps `preventDefault` and `setImmediate(() => app.quit())`.
  - `quit` (`main.js:645-678`): `tray.handOff()`, `tabs.flush()`, then the link is closed exactly where `link.stop()`
    is today — then the relaunch and the self-kill check. `runtime.dispose()` (`ManagedRuntime.ts:220`) is the last
    call, not awaited.
  - The link's close must be synchronous, as today. Whether interrupting the sleeping poll fiber finishes synchronously
    under `runSync` at 4.2.1 is **not verified**. So the facade's `stop()` does the synchronous part itself, in plain
    code: it sets the stopped flag, `end()`s the wire client's socket and drops a late connection. Then it interrupts the
    poll fiber without waiting for it (`Fiber.interrupt` run with `runFork`). The poll checks the flag before each try.
- **Other processes.** `--automation`, `--automation-batch` and `--tray` exit before the app loads, and the CLI is its own
  process. Each of them makes a small runtime of its own, with only the layers it uses (Telegram in
  `plugins/automations/run.js:1370,2287`, the wire client in the tray holder `tray.js:210`), and disposes it before exit.
  "One `MainRuntime`" means one in the app process.

### 4.2 Services

Each service is a `Context.Service` class (`Context.ts:210`), the way the daemon does it
(`class Log extends Context.Service<Log, { readonly log: LogFn }>()('kermach/Log')`, `daemon/next/infra/Log.ts:22`), with a
live `Layer` and a test `Layer`.

- `Log`: the `main.log` writer of `main.js:84-86`, unchanged format.
- `MainConfig`: `DATA_DIR`, the channel, and the `KERMACH_*` switches read today at the call sites
  (`CODEX_LIMITS`, `AGENT_LIMITS`, `TG_POLL_MS`, `TG_API`, `GIT_ADD_MS`, `FIRST_LIST_MS`, `CODEX_HELP_MS`).
- `ElectronApp` (wrapper): `whenReady`, and the lifecycle events the runtime needs.
- `ElectronNet` (wrapper): `net.request` for the updater (`update.js:186,272`).
- `DaemonWire` (adapter): connect a pipe and say hello. It returns the plain wire client (section 6).
- `DaemonStarter` (adapter): `spawnDaemon` through `rundll32` (`client.js:269-289`).
- `ProcessTable` (adapter): the snapshot of `proc-table.js` and the kill by pid and start time of `stop-all.js:88-98`.
- `Processes` (adapter): child processes with `windowsHide` and the `taskkill /T /F` by full path, for the Codex and
  agent polls and `worktree`. `@effect/platform-node` is not used for this in 04: its Windows options (hidden window,
  verbatim arguments, process trees) are **not verified**.
- `Http` (adapter): `https.request` for Telegram (`telegram.js:20-21,225-233`) and the agent-limit providers.
- `Clock`: Effect's own. Tests use `TestClock.layer()` (`testing/TestClock.ts:589`, imported from `effect/testing` as
  `test/domain/harness.ts:17` does).

Only the Electron APIs that Effect modules use get a wrapper: `ElectronApp` and `ElectronNet`. Windows, dialogs, the
clipboard and the tray stay plain TypeScript in `windows/`.

### 4.3 The graph

```
MainRuntime (app process)
├── Log, MainConfig                     (no dependencies)
├── ElectronApp, ElectronNet            (wrappers)
├── DaemonWire, DaemonStarter           (adapters)
├── ProcessTable, Processes, Http       (adapters)
├── DaemonLink        ← DaemonWire, DaemonStarter, Log, MainConfig, Clock
├── CodexLimits       ← Processes, ProcessTable, Log, MainConfig, Clock
├── AgentLimits       ← Processes, Http, Log, MainConfig, Clock
├── Telegram          ← Http, Log, MainConfig, Clock
├── Updater           ← ElectronNet, Log, MainConfig, Clock
├── Worktree          ← Processes, Log, Clock
├── ExecWorker        ← Log, Clock              (worker threads)
├── HangWatch         ← Log, MainConfig, Clock  (watch thread; wrapSync stays plain, before the runtime)
└── PluginLifecycles  ← Log                     (one Scope per plugin instance; NOT built in 04)
```

`PluginLifecycles` is not built in 04: the plugin bridge (`main/plugin-bridge.ts`) is plain, with no timers or deadlines of
its own, and the plugins keep their own timers (report item 19, `docs/answers-04-s11.md` §3). `PluginLifecycles` with
deadlines is on the list for after 05: `docs/plan-migration-05-outline.md` §5, with its two known cases.

### 4.4 Test layers

`test/main-domain/` with a harness in the form of `test/domain/harness.ts`. It uses `TestClock.layer()`, `TestClock.adjust`
and `TestClock.setTime` (`TestClock.ts:665,703`), and `Layer.succeed` for each service:

- a scripted `DaemonWire`: each connect is an outcome on the test clock — no listener, a hello answer after N ms, no
  answer, a version or key refusal, a close during hello;
- a recording `DaemonStarter`;
- a fake `ProcessTable` and `Processes`;
- an `Http` that answers from a table;
- a `Log` that collects lines.

No pipe, no process and no file is touched. Every test entry point still goes through `test/guard.cjs`.

## 5. Which modules become Effect

They follow plan §2. A module becomes Effect because it has a lifetime, timers, retries, timeouts or cleanup. Each keeps a
plain facade with today's exports, because plain callers outside the runtime use it.

| Module | Why Effect | The plain facade keeps |
|---|---|---|
| `daemon-link.js` + `daemon/client.js` (`ensureDaemon`, `connectSettled`) | the 30 s start wait, restarts at 3 and 6 s, the hello timeout and the t1220 retry, the poll after a loss, the stop | `{ ready, ensure, current, onClient, stop }` of `daemon-link.js:106-122`, used by `main.js`, `terminals.js`, `projects-window.js`, `dashboard-window.js`, `tray.js startMain` |
| `codex-limits.js` | a poll every 5 min (`:303`) with an abort, a 3-5 s kill and a bounded stop | `start`, `readOnce`, `save` |
| `agent-limits/index.js` | a poll every 5 min (`:219`), a per-provider timeout (`:108`), a bounded stop | `start`, `run`, `readFile` |
| `telegram.js` | the poll loop while something waits (`:491-498`), the API wait. No back-off is seen in `:491-498`; the rest of the file is **not verified** | `init`, `op`, `send`, `notice`, `close`, `watch`, `poll` (used by `settings.js:573`, `plugins/roadmap/main.js:89`, `plugins/automations/run.js:411,1370,2287`) |
| `update.js` | the download: the stall timer (`:303`), cancel, removal of the part file; the check's `API_WAIT` (`:189`). Checks run on request (`update:check`, `:459`); no timer of its own was found | `register`, `check`, `download`, `cancel`, `install` |
| `worktree.js` | git with timeouts (`GIT_MS`, `GIT_ADD_MS`, `:20,27`) and the EBUSY/EPERM retry, 10 × 300 ms (`:318`) | all 17 exports (used by `bin/lib/kermach.js:2100` and plugins) |
| `exec-worker.js` | thread lifetime: idle end after 60 s, a 3 s stop, settle on quit, killing the children of a dead thread | the exports `plugins/files/main.js:11` imports (`STOP_MS`, `watchKids`, `hold`, `diskThread`, …) |
| `hang-watch.js` (the watcher) | a thread and a 200 ms tick, started and ended with the app | `start`, `wrapSync` (stays plain and first), `sync` |
| `plugin-bridge.js` (instances) | a plugin instance is a resource: made at the first call, `stop()` on window close or switch-off (`:64-77`, `:245-255`, `:342-344`), with `ctx.onState` unsubscribed | the `ctx` given to plugins, unchanged |

Plain TypeScript in 04, with the reason:

- `claude-limits.js`: a pure reader of a file; no timer.
- `stop-all.js`: a sequence of bounded waits. It stays plain and calls `DaemonLink` through the facade. The new fallback of
  section 6 is a pure function plus an adapter.
- `tray.js`: one 5 s poll (`:95`) and a 3 s connect race (`:210`). Not in the list of plan §2. It is a candidate later.
- `agents.js`: the shell watcher (a thread, a 10 s poll with back-off to 300 s, `:331-336`) passes the rule but is not in
  plan §2's list. It stays plain in 04, with its timers behind a `clock` port so tests do not wait. It is a candidate later.
- `terminals.js` after the split: plain TypeScript with ports (section 2). Its waits use the `clock` port.
- The rest of `main/`: windows, `projects*.js`, `settings.js`, `sound.js`, `notify.js`, `tab-look.js`, `i18n.js`,
  `os-rules.js`, `find-program.js`, `cmd-shim.js`, the IPC adapters.

## 6. DaemonLink

### 6.1 What it takes over

- `daemon/client.js` splits in two:
  - **The wire client, plain TypeScript.** The successor of `DaemonClient` (`:29-136`) and `connectTo` (`:151-182`).
    It stays plain because the `DaemonClient` object is handed to plain code: `sound.attach`, `git/auto-points`,
    `automations/events` (`main.js:187-193`), the CLI (`kermach.js:2254`), `stop-all.js:171`, the tray holder
    (`tray.js:210`), `update-stop.js:57`.
  - **The Effect part.** `ensureDaemon` (`:189-214`), `connectSettled` (`:227-241`), `spawnDaemon` (`:269-289`, behind
    `DaemonStarter`) and `daemonEntry` (`:251-260`) go into the `DaemonLink` service.
- All of `main/daemon-link.js` goes into the service: `take`, `poll`, `ensure`, `onClient`, `stop`.
- The t1220 retry of `main.js:166-185` (`ensureLogged`) goes into the service.

### 6.2 What must not change on the wire (frozen v1)

`DaemonLink` speaks exactly as `daemon/client.js` does. The S3 transcripts of the daemon commands are the check.

- A frame is one line of JSON and `\n` (`protocol.js:123`). Broken lines are skipped (`protocol.js:106-120`). The socket
  reads strings (`setEncoding('utf8')`, `client.js:47`, t2099).
- The ids start at 1 for each connection (`client.js:41,87`). `send` has no id (`:104-106`).
- `hello` is `{ v: 1, role, name, key }`. The key is read from `daemon.key` on every connection (`:25-27`, `:162`). The
  pipe is `PIPE` first, then `LEGACY_PIPE` (`:144-148`).
- **`attach` calls its `sync` callback inside the frame parser** (`:66-67`, `:113-120`), so the snapshot is written before
  the next frame is parsed. There is no queue, stream or fiber between the socket and the dispatch of a frame. A hop there
  could lose or double output at attach.
- A hello timeout destroys the socket (`:170`): a soft `end` does not reach a hung daemon.
- On close, every pending request fails with «канал к демону закрыт», and later requests fail at once (`:49-54`, `:86`).
  A late answer after a timeout is dropped (`:62-63`).
- The daemon is started with `[entry, '--channel', next|stable]` (`:298-300`), through `rundll32` on Windows.

### 6.3 Typed errors that keep today's texts

Callers match on the error text and code: `client.js:235` (`message !== 'канал к демону закрыт'`), `terminals.js:297`
(`/неизвестная команда/`), `terminals.js:2118` (`/нет терминала/`), `main.js:175` (`code === 'timeout'`). The journal
lines quote them. So every typed error carries the same `message` and `code` as today:

| Error | `code` | `message` |
|---|---|---|
| `DaemonClosed` | — | «канал к демону закрыт» |
| `RequestTimeout { cmd, ms }` | `timeout` | «демон не ответил за N с» |
| `VersionMismatch { v }` | `version` | «у демона версия договора V, у клиента 1» |
| `KeyRefused` | `key` | «демон не принял ключ канала» |
| `DaemonRefused { reply }` | — | the daemon's own `error` text |
| `NoDaemonFile` | `nodaemon` | «нет файла демона … — …» (`client.js:258-259`) |
| `StartTimeout` | — | «демон не ответил за 30 с» |
| `Stopped` | — | «программа выходит, демон не поднимается» (`daemon-link.js:92,96`) |

They are `Data.TaggedError` classes (`Data.ts:777`). How `message` is set on such a class at 4.2.1 is **not verified**;
the facade rejects with an `Error` that has exactly these `message` and `code` values.

### 6.4 The waits, with today's lines

- **D-014, the start wait** (`client.js:189-219`). No listener: spawn. Then every 100 ms `connectSettled`, a restart at
  3 s and at 6 s (`RESTART_AT`, `:217`), and the give-up at 30 s from the first start (`START_WAIT_MS`, `:219`). Written
  as a loop on `Clock` and `Effect.sleep` (`Effect.ts:5132`), the same steps in the same order. It is not a combination
  of `Schedule`s: the restarts depend on the time since the first start, not on the number of tries.
- **`connectSettled`** (`:227-241`): up to 50 tries 100 ms apart while the error is «канал к демону закрыт» (a daemon that
  is leaving) or a key refusal (a new daemon still writing its key). A key error is raised after the tries; any other
  error at once. `Effect.retry` (`Effect.ts:4420`) with `{ schedule, while }` (the `Retry.Options` fields `times`, `while`,
  `until`, `schedule`, `Effect.ts:4320-4334`), the schedule being `Schedule.max([Schedule.spaced('100 millis'),
  Schedule.recurs(49)])` (`Schedule.ts:638,1247,1217`: `max` goes on while both go on, with the longer delay).
- **The hello timeout**: `ANSWER_MS = 15000` (`client.js:22`). The inventory says line 25; it is line 22. `DaemonLink`
  sends `hello` without the wire client's own timer and applies `Effect.timeout` (`Effect.ts:4948`, failing with
  `Cause.TimeoutError`, `Cause.ts:1448`), mapped to `RequestTimeout { cmd: 'hello' }`. Then the socket is destroyed. Plain
  callers keep the wire client's `ms` timer (`client.js:91-97`).
- **t1220, the hello retry** (`main.js:66-67` `HELLO_RETRIES = 2`, `:166-185`). On the start path only, the whole `ensure`
  is tried again twice when it fails with `code === 'timeout'`:
  - the first retry writes «демон не ответил на приветствие, жду»;
  - a success after more than 10 s writes «демон ответил через N с»;
  - the final failure writes «демон не запустился: <stack>»;
  - a second launch shares the same attempt (`waiting`, `:167-169`);
  - in the service this is `Effect.retry({ times: 2, while: isHelloTimeout })` around `ensure`.

  **A window's own `ensure` gets no hello retry**, as today (`terminals.js:1911-1912` → `daemon-link.js:89-101`; it
  shares the pending attempt and gets the error of its first try). Kept, and pinned by a test.
- **Reconnect** (`daemon-link.js:11-16`, `:58-83`). After a close, the daemon is not started. A poll connects every 1 s for
  the first 30 s, then every 5 s. While an `ensure` is pending the poll waits. A version error is written once; other
  errors at most once a minute. The poll is one fiber in the link's scope, a loop on `Effect.sleep` with the delay picked
  by the time since the loss.
- **Stop** (`daemon-link.js:116-121`, `:38-39`): no line «связь с демоном потеряна». A connection that arrives after the
  stop is closed and not handed out.

### 6.5 `term:lost` stays owned by main

The service publishes "a new client" and "the client closed" to its subscribers (the `onClient` facade, plus a close
listener). The window dispatch (section 2 part 4) sends `term:lost` to every project window on a close (`terminals.js:2095-2101`)
and `term:changed` when the link comes back (`:2103`). The renderer never reconnects by itself.

### 6.6 Domain tests on `TestClock`

Each test is in `test/main-domain/daemon-link.test.mts`.

1. A held start (D-014 at domain level): no listener until 12 s after the first spawn. Spawns at 0, 3 and 6 s, connected
   at 12 s, no error, no fourth spawn.
2. No start ever serves: «демон не ответил за 30 с» at 30 s, three spawns.
3. **t1220 — the missing test.** A daemon takes the connection and does not answer `hello`. At 15 s
   «демон не ответил на приветствие, жду», a retry, at 30 s another, and at 45 s «демон не запустился: …». A variant: the
   second `hello` is answered at 20 s → connected, «демон ответил через 20 с», no failure line. The register says
   (D-014, "Covered by") that the narrowed retry has no test because nothing starts `main.js` with such a daemon. This
   test covers it without a process.
4. A window's `ensure` during the start: it shares the attempt and gets the first try's error, with no retry of its own.
5. Reconnect: after a close, connects at 1 s steps for 30 s and then at 5 s steps, never a spawn. A version error is one
   line; other errors are one line a minute.
6. `connectSettled`: a close during hello is retried every 100 ms; a key refusal that persists fails after 50 tries.
7. Stop: no "lost" line; a connection that arrives late is closed and not handed out.
8. The `attach` order: a scripted socket delivers the attach answer and a `data` frame in one chunk. The snapshot comes
   first, the data once (a unit test of the wire client).

### 6.7 Fix 1 (a D-entry): the full stop cannot stop a daemon that answers nobody

Today (`stop-all.js:168-175`, `:233-236`):

- the full stop learns the daemon's pid only through a `hello`;
- when `connect` fails (key refused, the 2 s limit) it writes «полная остановка: демона нет» and quits;
- a daemon that refuses every window (08.12, before D-013) stays alive.

The fallback, when there is no client:

1. **Which pid.** Read the tail (64 KB) of the app's own `DATA_DIR/logs/daemon.log`. Take the pid of the last «слушаю …»
   line (`Daemon.ts:234`; the prefix is `[pid]`, `infra/Log.ts:18`).
2. **Is it ours.** In a process snapshot, that pid's command line must name this app's daemon entry (`daemonEntry()`), and
   the process must have started before that log line.
3. **The kill.** Kill it and its tree by pid **and start time**, as `killDaemon` does (`stop-all.js:88-98`), never the shared
   Codex server. Not by a bare `taskkill /PID` as `update-stop.js:50` does.

Why not only "the processes of the install folder" as `build/update-stop.js:40-49` does:

- the daemon's command line is only `[entry, --channel]`, the same for every daemon of one exe;
- test and perf daemons with their own `KERMACH_PIPE` and `KERMACH_DATA` run the same exe;
- a path match alone could stop them — the 06.12 class of incident.

The data folder's own journal tells them apart. `proc-table.js` gives no exe path (`:11`), only the command line. That is
enough for step 2.

The order of work:

- a red test first: `stopAll` with a fake connect that rejects with `key` kills nothing today;
- with the fix it kills the pid from the log and writes one new journal line;
- a pure `ownDaemon(logTail, snapshot, entry)` gets its own unit tests: another data folder, a reused pid, a younger
  process.

The register number is given when it is registered (from D-015).

Numbers: the four D-entries of sections 1.3 and 8.3 take D-015 to D-018 (decision 5); Fix 1 is candidate D-019 and Fix 2 candidate D-020. A number is final when it is registered.

### 6.8 Fix 2 (a D-entry): `codexHook` has no time limit (inventory §8)

`terminals.js:292` sends `d.request('codexHook', …)` with no `ms`. The comment at `:282` says «до 5 с на вопрос». The daemon
asks Codex at most twice with 5 s each (`daemon/next/infra/HookFiles.ts:32`, `:362`, `:374`). A hung daemon keeps the
Codex tab from opening forever.

The fix: `ms = ANSWER_MS` (15 s). On a timeout the existing `catch` (`:295-298`) gives `[]`: the tab opens without the
hook flags, as for any other failure.

Proof: a test that was red first — a fake daemon that never answers `codexHook` — leaves `openTab` pending today, and opens
the tab at 15 s after the fix.

**Not verified:** whether the daemon serializes several `codexHook` asks so that a third tab in a queue waits longer than
15 s on a live daemon. If it does, the limit cuts a live daemon, and the limit must be larger.

## 7. The transcript oracle

Note on the build: this section and section 10 were written for the plan's single bundle (they say `dist/main.cjs` and "the bundle of S4", section 7.2 says "once main is one bundle" and section 7.6 names `dist/main.cjs`). Section 3 builds one file per module into `dist/main/` and the entry is `dist/main/main.js`. Read "the bundle of S4" as the S4 build. Which of the two the oracle runs against is not decided here (decision 1).

### 7.1 What is recorded

1. **IPC:** every call from a page (channel, kind, window, arguments, answer or return value or thrown text) and every
   event main sends (channel, window, payload).
2. **The daemon:** every frame between main (and the tray, and `kermach` in a tab) and the daemon, per connection.
3. **Files:** the data folder and the project folders at checkpoints: names and normalized contents.
4. **The machine edges, through doubles:** processes main starts, notifications, `shell.*`, dialogs, the clipboard,
   login items and shortcuts (which must stay empty: the inventory found none, §6).

What the transcripts **cannot cover**, said here so nobody counts on it:
- The registry key of notifications is written only by a packaged app (`main/notify.js:65`, baseline "Never touched"),
  and the Task Scheduler is off in channel next (`plugins/automations/schedule.js:91`). Both stay with the install
  smoke on the real names (plan §4). The scheduler is covered once, in one session run in channel stable (section 7.3, 6).
- The cold start in which main starts the daemon (`daemon/client.js:284-287`): the sessions start with the daemon
  running (section 7.2). It is covered by the smoke and by `DaemonLink`'s domain tests.
- The branches that differ by channel. 1.2.0 ships in both channels, so sessions 1, 2 and 4 run in **both** channels
  (stable with both `KERMACH_PIPE` and `KERMACH_DATA` given, D-012 (4)). That covers the automation events attached only
  in stable (`main/main.js:193`) and the updater's check, which in stable goes to the network (`main/update.js:216`)
  and meets the HTTP double. The real download and the installer start stay with the install smoke.

### 7.2 How: shims only in a test entry

The recorder is `test/transcripts/record.cjs`, an Electron main script that runs **before** the app's main, as
`test/smoke/app-smoke.cjs` does (`:7-41`, then `require(main.js)` at `:176`). It hooks only modules that stay
**external** after S4 (plan §5): `electron`, `node:fs`, `node:child_process`, `node:net`. Patching the app's own modules
through the require cache, as `test/golden/ported/t-warm-tab/win.js:80-91` does (`find-program.js`, `notify.js`), stops
working once main is one bundle, so the recorder never does it.

| What | Hook |
|---|---|
| Calls from pages | `electron.ipcMain.handle` and `.on` are wrapped before main loads, so every listener main registers is wrapped too. `main/main.js:12` destructures `ipcMain`, which is the same object. Sync answers are read from `e.returnValue` after the listener returns. |
| Events to pages | `app.on('web-contents-created')`: each new `webContents` gets its `send` wrapped on the instance. |
| The daemon | A recording proxy pipe. The runner starts the daemon on pipe P1 (`startDaemon`, `test/golden/harness.ts:227`), the proxy listens on P2 and forwards bytes both ways, and the app gets `KERMACH_PIPE=P2`. Frames are JSON lines (`daemon/protocol.js` `frame`), recorded as `{dir: 'c2d' \| 'd2c', conn, msg}` like `test/golden/transcript.ts:12-16`. `conn` is named from the `hello` (`role`, `name`). The key file is `DATA\daemon.key` (`daemon/protocol.js:100`), not tied to the pipe, so the proxy is invisible to both sides (not verified by a run). |
| Files | Snapshots at the end of each step: the data folder, the project folders, `%TEMP%\kermach-*`. A snapshot is used instead of wrapping `fs` writes: it survives bundling with no hook, and the atomic `.tmp` + `rename` pairs are noise. |
| Processes | `child_process` (`spawn`, `spawnSync`, `execFile`, `execFileSync`, `exec`, `fork`) and `electron.utilityProcess.fork` are wrapped and recorded. Doubles answer without running: `schtasks.exe`, `reg.exe`, the `powershell` registry reads (`main/notify.js:106-111`, `main/update.js:119`), and `rundll32` starting the tray (the tray is covered by the smoke). Everything else runs for real in the temp folders and is recorded: git, cmd, the process table, DPAPI, `taskkill` of own pids. |
| Notifications, shell, dialogs, clipboard | `electron.Notification` is replaced by a recording class. `shell.openExternal`, `openPath`, `showItemInFolder`, `trashItem`, `beep`, `writeShortcutLink`, `app.setLoginItemSettings`, `app.setAsDefaultProtocolClient` record and do nothing. `dialog.*` answer from the session's script. `clipboard` is an in-memory double: the owner's clipboard is never touched, and `clip:read` answers the same everywhere. |
| Network | `guard.installNetGuard()` (`test/guard.cjs:141-163`) refuses only the user's real **pipes**, not HTTP. So the recorder adds an HTTP double: `electron.net.request`, the main process's `fetch` and `http(s).request` are wrapped; a loopback address passes, any other is recorded and answered with a network error. The pollers that would call out are switched off as in the smoke: `KERMACH_CODEX_LIMITS=0`, `KERMACH_AGENT_LIMITS=0` (`test/smoke/app-smoke.cjs:35-36`, `main/main.js:202-210`). No Telegram token is in the fixture settings. |
| The clock | `Date.now` and `new Date()` of main are shifted to a fixed start (for example 27.11.2026 12:00 local) plus the real time since the start, so timers still run. Answers that depend on "today" (`tasks:summary`, deadline parsing in `tasks:parse`) then match the baseline. The pages' clock is not shifted: dates the page computes and sends are normalized as times. |
| Agents and the machine | `PATH` = System32, node's folder, git's folder and a fake folder with `claude.cmd` and `codex.cmd` (node scripts). `main/find-program.js:87-91` takes any `.exe` on `PATH` before a `.cmd`, so the user's own agent folders must not be on `PATH`. `HOME`, `USERPROFILE`, `APPDATA` and `LOCALAPPDATA` point into the run's temp folder (`guard.childOptions`, `test/guard.cjs:168`), so `agents:list`, `agents:named`, `projects:orcaHas` and the `~/.claude` reads answer from fixtures. |

Note on S3 (what the recorder does beyond the table, found while building it):
- **Sync answers.** On Electron 45 the `returnValue` of a `sendSync` event is taken by Electron's native side as it is
  assigned: a JS accessor on it, or a read after the listeners, sees nothing (probed). The listener gets a `Proxy` of the
  event that notes the assignment and passes it to the real event.
- **The clock in worker threads too.** `hang-watch` compares a beat main writes with its worker's clock; two clocks
  read as a stall of days. A worker starts with the same shifted clock before its own code.
- **The screen** is one display of a fixed size (`screen.*` answer 1024×768, work area 1024×720), so the size of a new
  window, and the `cols`/`rows` of its terminals, do not depend on the machine's screen. Windows still keeps a window,
  a hidden one too, within the real screen: the first runner recording had 69×20 terminals where this laptop had
  123×27 under a 1920×1080 double. So the double is no larger than the runner's screen, and a real screen smaller than
  it is recorded as an error of the run.
- **The machine's settings the app reads, pinned** (all machines record the same transcript): the label language
  (`--lang ru`: with no `lang` in `settings.json`, `main/settings.js` `sysLang` takes `app.getLocale()`, which honours
  the switch; the runner's locale gave English labels), the pixel scale (`--force-device-scale-factor=1`, a precaution: no difference was seen from it), and the
  time zone (`TZ=UTC` for the app and the daemon: the month start of "Credits" was one hour apart between the runner
  and this laptop). The data folder stays empty, so the first-launch path (the language chosen by the system) is the
  one recorded.
- `moveTop` and `flashFrame` are no-ops too (`flashFrame` recorded).
- **Worker threads get the process wrappers too.** A worker has a `child_process` module of its own
  (`main/exec-worker.js` starts git and `schtasks` from one): before its own code it runs the same wrappers and doubles
  as main. What it records reaches main through a `BroadcastChannel` and is written there with `thread: true`. Proved by
  `node test/transcripts/probe-worker.cjs` (a `schtasks` through `exec-worker.js` is recorded as doubled and does not
  run; a `cmd` the same way is recorded and runs).
- The daemon of a session is the worktree's build (`dist/daemon-next.cjs`), also when the app root is the `v1.1.1`
  tree: the daemon's code is the same in both.

**How a test build differs from a release build:** it does not. The product has no flag, no variable and no seam for the
recorder. The recorder is only the test entry, and `test/` is not staged (`build/stage.mts:45`). Two checks keep it so:
the install smoke asserts the staged app has no `test\` folder, and that no file of it contains the recorder's marker
string `kermach-transcript`. That the bundle of S4 calls the same `fs` and `child_process` module objects at run time
(and not an inlined copy) is **not verified**. S4 proves it: the transcripts must stay green on the bundle.

Note on the build: the paragraph above says the recorder never patches the app's own modules through the require cache because a single bundle would break it; section 3 keeps one file per module, where that patching still works (see section 13, the `t-warm-tab` item). Which holds depends on decision 1.

Order with `hang-watch`: the recorder patches first, then `main/main.js:15` (`hang-watch.wrapSync()`) wraps the
recorder's functions. Both run; only the cost of one more call frame is added.

Isolation as in every test entry: `guard.assertIsolated`, `mintPipe`, `adopt`, `guardClient` (`test/guard.cjs:71-107`),
`KERMACH_CHANNEL=next`, a new data folder per run, and the leftover guard last (`scripts/leftover-guard.cjs`).

### 7.3 The scripted sessions

Windows never show: `BrowserWindow.prototype.show/showInactive/focus/restore/maximize` are no-ops
(`test/smoke/app-smoke.cjs:41`), and `webContents.setBackgroundThrottling(false)` is set. Steps are driven by
`webContents.executeJavaScript` that **clicks the page's own elements** and polls the DOM, as
`test/golden/ported/t-warm-tab/win.js:113, 193-218` does. So the calls recorded are the ones the real UI makes, not
calls the test invented. Each step writes a `{k: 'step', name}` line, so a difference points to a step.

1. `start`: an empty data folder; the Projects window opens; the start-up calls (`storage:legacy`, `settings:look`,
   `settings:dict`, `tabIcons:list`, `projects:list`, …); quit.
2. `project-three-tabs`: one project; `--project <dir>`; three shell tabs from the "+" menu; `echo <marker>` in each;
   rename one, reorder, hide and show one, close one; close the window; open it again (the tabs come back:
   `term:list` with `open`, `attach`). This is the plan's "close and reopen".
3. `agents`: one Claude and one Codex tab on the fake agents. The `create` frame records the launch command line, which
   the split of `terminals.js` in S8 must not change.
4. `settings`: open Settings; language, font size, theme, sound, the projects folder (dialog double), the API key (a
   fixture key, a secret in the normalization).
5. `projects-window`: create a project (dialog double), groups (add, rename, move, place, remove), mode, section,
   collapse; a copy and its removal in a temp git repository; enable "History".
6. `plugins`: each built-in plugin on and off; for every plugin whose channels S5 moves, at least one call of each of
   its channels: the browser on a `data:` page (marks, perms, shared, view, shot, the editor), markdown (open, edit,
   save, tabs), the automations window, the tasks window, the dashboard, history waits, credits grants. The scheduling of
   one automation runs in **channel stable** with the `schtasks` double. This is allowed for a tree given both
   `KERMACH_PIPE` and `KERMACH_DATA` (D-012 (4)).
7. `crooked-ipc`, in two parts (precedent: `test/golden/transcripts/crooked.json`):
   - **Through the bridge:** for each main-owned `window.kermach` member, calls with wrong types (a number,
     `undefined`, an object, a 100 kB string), from the page. Plugin code can do exactly this.
   - **Raw IPC:** the preload always builds the payload object (`main/preload.cjs:91-105`), so no member can send an
     undefined payload, and the throws of inventory §8 are out of reach through it. A test-only window with a test
     preload, `test/transcripts/raw-preload.cjs`, exposes `invoke`, `send` and `sendSync` of `ipcRenderer` to the page.
     It loads `renderer/projects.html`, which `sender.allowed` accepts, for the SA channels. It loads a `data:` page, which
     `sender.allowed` refuses as «чужая страница» (`main/sender.js:43`), for the **refusal sweep** of every channel.
     The SA + PO channels need a project window: there the raw functions come from an extra preload added to the
     window's session with `session.registerPreloadScript` (part 3 of S3: present in Electron 45.7.0 and used; a
     session preload applies to a page loaded after it, so the project page is reloaded once after the registration).
     The refusal sweep and the raw sweep take the channels from what main registered (`ipcMain._invokeHandlers`,
     `ipcMain.eventNames()`), not from a list; the 100 kB string is normalized (§7.5).
   This pins the refusal answers, the `{error}` of the boolean channels, the throws of inventory §8, the send handlers
   that throw, and the answers to sloppy payloads. These are the red-first cases of D-015…D-018.

Order inside a session: `app:stop-all`, `win:close` and `update:install` end the app or its window, so they come last.
The plan's "plugins" and "close and reopen" are sessions 6 and 2.

### 7.4 The format

One file per session, `test/transcripts/main/<session>.jsonl`, one line per record:

```
{"k":"step","name":"open-project"}
{"k":"ipc","win":"project:<p1>","ch":"term:create","kind":"invoke","args":[{"kind":"shell","cols":100,"rows":30}],"answer":{"session":{"sid":"<sid1>"}}}
{"k":"ipc","win":"projects","ch":"projects:canCopy","kind":"invoke","args":["<p1>"],"answer":false}
{"k":"ipc","win":"foreign","ch":"term:write","kind":"send","args":[null],"threw":"Cannot destructure property 'sid' of 'undefined'"}
{"k":"event","win":"project:<p1>","ch":"term:changed","payload":null}
{"k":"daemon","conn":"window:main","dir":"c2d","msg":{"id":7,"cmd":"create","file":"<exe:cmd>","args":[]}}
{"k":"edge","what":"execFile","file":"schtasks.exe","args":["/Create","/XML","<tmp>\\kermach-<id>-<pid>.xml","/F"],"double":true}
{"k":"edge","what":"notification","title":"...","body":"..."}
{"k":"files","root":"<data>","files":{"projects.json":{"v":2},"icons/<p1>-62b0fa-book.png":"sha256:<hash>"}}
{"k":"log","file":"main.log","lines":["..."]}
```

A window is named by its page: `projects`, `project:<p1>`, `plugin:<id>`, `editor`, `foreign`. JSON files are stored as
parsed values; text as lines; binary as `sha256`.

### 7.5 The allowed normalizations

Each one exists because the value differs from run to run or machine to machine, and the code's behaviour does not
depend on it.

| Normalization | Why |
|---|---|
| ISO times → `<time>`; numbers under time keys (`at`, `openedAt`, `createdAt`, `mtimeMs`, `…At`, as `test/golden/transcript.ts:88-91`) → `<key>` | The clock. |
| Durations in log lines (`\d+ мс`, `\d+ ms`) → `<ms>` | The machine's speed. |
| pids → `<pid>`: a pid from 100 up wherever it stands as a number of its own, a smaller one only where the text names a process (`[8] ` at the start of a journal line, `pid 8`, `демон 8`, the window's name `main 8`); not in the words of the dictionary (the key `dict` of the answers of `settings:dict`, `settings:first` and `pluginWin:dict`; since 17.12.2026) | The OS. The dictionary names no process: a number there that equals a pid of the run is a coincidence (run 49980771239). |
| Paths: the data folder → `<data>`, each project folder → `<project1>`…, the temp folder → `<tmp>`, the app root (the repository or `out\stage\app`) → `<app>`, the home folder → `<home>`, `process.execPath` → `<exe>`; any other absolute path → `<path>` (`WIN_PATH`, `transcript.ts:90`) | The machine. The named ones are kept apart because "written under `<data>`" and "written under `<project1>`" mean different things. |
| `sid`s → `<sid1>`… in the order the daemon names them; project ids (derived from the path) → `<p1>`…; group ids → `<g1>`…; `webContents` ids → window names | Derived from random values or from the path. |
| The daemon key, DPAPI blobs in `api-key.json` and `telegram.json`, the fixture API key → `<secret>` | Random per encryption; never written into a transcript in clear. |
| The app's version (`settings:version`, any `package.json` version) → `<version>` | `package.json` is 1.2.0 from S0, the recording is 1.1.1. |
| Window geometry (`windows.json`, bounds) → `<n>` | The screen of the machine; the windows are hidden. |
| Coarse void events (`term:changed`, `projects:changed`, `project:changed`, `projects:railChanged`) between two steps: compared as "at least one", not by count | They mean "ask again"; their count depends on timer coalescing, and no page counts them. |
| Repeated identical daemon polls (`list` from the Projects window, the tray, the dashboard) between two steps: collapsed to one | Poll timing. |
| `term:data` and daemon `data` frames: not compared chunk by chunk; the joined output per `sid` is compared by its marker lines (`markerLines`, `transcript.ts:123-128`) | Chunking is timing; the shell's banner has the Windows version. |
| The order across windows and across daemon connections: not compared; the order within one window and one connection is | Concurrency. |
| `main.log`: compared per step as a set of lines (time prefix cut, `<ms>`, paths normalized, a stack trace cut to its first line); lines of Electron and Chromium themselves left out | Journal lines are what the owner reads (D-005 treated the daemon's the same way). A line that changes on purpose is a D-entry. |
| **Added in S3, for the owners' OK** (each found by recording the same tree five times; `test/transcripts/normalize.cjs`, `meaning.cjs`): | |
| The run's pipes: `KERMACH_PIPE` and the names main derives from it (`KERMACH_BROWSER_PIPE`, the `kermach` browser pipe in `main.log`) → `<pipe>`; the daemon's → `<daemon-pipe>` | Minted per run by `test/guard.cjs` `mintPipe` (pid and time in the name). |
| The daemon's hook port in `127.0.0.1:<port>/hook/` (the `hello` reply, `hooks-settings.json`) → `<port>` | The daemon listens on port 0 (`daemon/next/infra/HookServer.ts:70`): the OS picks it. |
| The browser command's key (`browser-cli.key`, a tab's `KERMACH_BROWSER_AUTH`) → `<secret>` | Random per start; a secret. |
| The paths of the run's daemon build (the hook scripts it names) → `<app>` | The sessions run with the daemon built from a tree of the repository (`dist/daemon-next.cjs`); its code is the same in 1.1.1 and main. |
| `now` is a time key | The clock (`credits` answers the time of the answer). |
| SQLite databases (`*.sqlite`) by name only; their `-wal`, `-shm`, `-journal` left out | SQLite's page layout and checkpoint timing; the History index is compared through its answers. |
| Files of the data folder: `chromium\` and `logs\` left out | `chromium\` is Chromium's own (`app.setPath('userData')`); the journals are compared as `log` records. |
| The tab-switch journal line (`renderer/terminal.js:389`): its list of parts → `<steps>`; and since part 2 of S3 the line is left out altogether (below) | Each part is a duration without its unit, and which parts are there depends on timing (a WebGL context given back or not). |
| `term:log` calls compared with `main.log`, per step as a set | They are `main.log` lines sent by a page (`main/main.js:437`). |
| The order within one window is compared per channel; within one daemon connection per terminal (calls naming no terminal together). `term:write` of a window on its new page is compared per terminal too (S7, #322; the owners' decision of 22.12.2026, `docs/answers-05-s7-parts.md` §1.3; D-056) | A page runs independent chains at once (the terminal's input, a handler of an event of main), and main sends the calls of all its windows over one connection: how they interleave is concurrency, as across windows. |
| The daemon's `list` of the plugin Limits, in the twin of `plugins` (`limitsLists`, `test/transcripts/meaning.cjs`): the empty `list` calls of main's connection are not compared in a step where the same side has a `limits get`, no `list` has a session and the other side has no `list` at all. Only the session `plugins` on the new project page (S8, #373; confirmed by the owners on 23.12.2026, `docs/answers-05-s8.md` §2.5; `docs/renderer-design.md` §7.3) | The plugin asks its main part on a timer of 30 s, and for each `limits get` main asks the daemon for the `list` twice: the clock says into which step that falls. Not seen any more: in such a step, an empty `list` too many or missing. |
| A D-entry that drops a call of a plugin may take the one empty `list` of that call with it (`lists` beside a `drop`, `listsOf` in `test/transcripts/replay.cjs`). Fewer empty ones than the entries name: the run is refused; one too many stays red (S8, #373, D-057; confirmed by the owners on 23.12.2026, `docs/answers-05-s8.md` §2.5; `docs/renderer-design.md` §7.3) | Main asks the daemon for the `list` for each `roadmap sync` and each `history waitCount`: without the call its `list` is not there either. Not seen any more: in those steps, that one empty `list` missing for another reason. |
| `plugin:call` counts each plugin's method as a channel of its own (for the order per channel above) | It carries the channels of the plugins; S5 moves more of them behind it. |
| The calls a page makes to ask again after a void event (`meaning.cjs` `ASK_AGAIN`: `projects:rail`, `term:list`, `project:info`, `projects:list`, `history:waits`, History's `waitCount`, Roadmap's `sync`; since 17.12.2026 also `pluginWin:look` and `pluginWin:dict` of a plugin's own window, `ASK_AGAIN_PLUGIN`): repeated identical calls (same arguments, same answer) in a step and window count once | Their count follows the count of the void events, which the row above already leaves uncounted (`renderer/project-page.js:43, 419, 2340`, `renderer/projects-page.js:1348`, `plugins/history/window.js:1011`, `plugins/roadmap/window.js:3782`). A plugin's own window asks for its look and its texts again after `settings:changed` (`renderer/theme.js`, `renderer/i18n.js`): the event stays counted, and whether the window has loaded by then is timing. |
| The daemon polls of a step (`list`) apart from the other calls, not at their place in the connection (part 2: only the last one of the step, see below) | A poll comes on a timer; where it falls between other calls is timing (completes "collapsed to one"). |
| The calls of a page's own timer (`meaning.cjs` `timerCall`: `git status`, `limits get`, `tasks summary`, the Projects window's `tasks:summary`) per launch and window as a set | The timer fires in one step or the next by wall-clock time (`plugins/git/window.js:1241`, `plugins/limits/window.js:514`, `plugins/tasks/side.js:29`, `renderer/projects-page.js:712`). |
| **Added in part 2 of S3** (found by the runner's recording and by seven or eight sessions run at once on this laptop): | |
| Lines that measure the machine's load left out of `main.log` and `term:log`: `hang-watch`'s «подвисание главного потока», «пауза N мс, …», «ловушка зависания: главный поток не отвечал …» (`main/hang-watch.js:262, 300, 312`), and the tab-switch line (`renderer/terminal.js:389`, written only when the switch took more than 300 ms) | They appear when the machine is slow, not when the program does something else; the watch's other lines (started, turned off, its thread fell) stay. |
| The screen snapshot of the `attach` main makes right after `create` (a terminal created in the same step) joins the output stream of its `sid`, compared there by its marker lines; the reply keeps `snapshot: '<starting: in the output>'` | It holds what the shell printed before the attach landed, the rest comes as live `data` (`daemon/client.js` `attach`: "the screen snapshot first, then the live output — with no gaps and no repeats"). The runner's own recording had `""` for two new tabs and `"\u001b[?1004h"` for the third. The snapshots of later attaches (show, reopen) stay compared as they are. |
| The daemon polls of a step (`list`): only the last one, the state the step settled in (replaces "as a set" above) | A poll during "hide" sampled the tab hidden but still attached on a loaded machine: the state between two daemon writes. |
| In the joined output, the line of the typed command (`echo <marker>`) left out; the lines the command printed stay | The raw stream has the line being typed drawn again by PSReadLine after the keys it got, and how many keys come between two redraws is the machine's pace. `transcript.ts` reads a drawn screen, where this does not arise. |
| What worker threads start (`thread: true`): per launch as a set of distinct records; the process snapshot of `main/proc-table.js` (`Get-CimInstance Win32_Process`) left out | They reach main by a message, so their place among main's records is the threads' scheduling, and a thread serves timers too (the git plugin's 2 s tick). The snapshot is taken when a program's pipes stay open 1 s after it exited (`main/exec-worker.js` `leftovers`, `EXIT_QUIET_MS`), which a loaded machine does without any descendant. These records are new in part 2: before, nothing a thread started was compared. |
| The Codex hook trust hash (`trusted_hash="sha256:…"` in the `hello` reply) → `<hash of the command>` | `sha256` of the hook command (`daemon/next/infra/HookFiles.ts` `codexHookArgs`), whose text names this machine's node and app paths; the command itself is compared next to it, normalized. |
| A project's window icon: the `win:icon` data URL → `<png W×H>`; the file `icons/*.png` of the data folder → `<png>` | The page's raster (`main/project-window.js:62`): the same on one machine, the machine's rasterizer across machines. Its size is the page's choice and stays. |
| In a launch after the first, a `storage:legacy` call that main answers `null` is left out; the first launch's call stays | Whether the page asks again depends on whether the carry-over mark its preload set in the previous launch (`main/preload.cjs:12`, `localStorage` `kermach.legacy`) is seen by the next launch. It is not, in about 4 runs of 100, and the cause is **the app itself, not the harness** (checked 13.12.2026 with 170 runs, 8 at once, quitting the way a user does; D-021): sometimes a launch writes nothing of its `localStorage` to disk, sometimes a launch reads `null` though the mark is on disk. The row stays after the fix of D-021, because such a launch still asks for the snapshot again. |
| A named folder (the data, project, temp and home folders) in both spellings: as made and as Windows resolves it (`realpathSync.native`) | On the runner the temporary folder is an 8.3 short name (`RUNNER~1`) and a shell prints the long one in its prompt: the runner's snapshot had `PS <path>>` where this laptop had `PS <project1>>`. Checked here with `TEMP` set to a short name: green. |
| **Added in part 3 of S3** (sessions 3–7): | |
| The ids of conversations (every UUID) → `<convN>`, numbered in the order they first appear in the run | A Claude tab starts with `--session-id <uuid>` (`main/terminals.js`), a new random one every launch; the same id in two places stays the same `<convN>`, so what refers to what is still compared. |
| The fixture API key (`KEY` of `sessions/settings.cjs`) and the `enc` fields of `api-key.json` and `telegram.json` → `<secret>` | The key is encrypted with DPAPI by a real `powershell` (`main/api-key.js` `protect`): a new random blob every encryption, and DPAPI's key is the Windows user's. `last4`, `mode`, `budget` stay. |
| In a git repository of a project: Git's own templates (`.git/hooks/*`, `.git/description`, `.git/info/exclude`) left out; `.git/index` (and a worktree's) → `<git index>`; an object `.git/objects/xx/…` → `<git object>` (its name, the content hash, stays) | The templates are the installed Git's, not the program's. The index caches file times and inodes. An object's bytes are zlib's output of that Git. The commits are the same every run because the session sets `GIT_AUTHOR_DATE`, `GIT_COMMITTER_DATE` and `GIT_CONFIG_NOSYSTEM` (`session.cjs`). |
| Git object names (40 hex) → `<shaN>`, numbered first from the repositories' files by file name (loose objects aside), then from the other records; a loose object's file name gets the same `<shaN>` when the name is numbered, else stays; a reflog line's time → `<time>` | A restore point is a commit dated by main's shifted clock (`plugins/git/points.js` `when`, the seconds since the start), so its name and every name that refers to it follow the machine's pace. Numbering keeps what refers to what. Blob and tree names that nothing names stay as they are. |
| The git a list of copies runs (`main/worktree.js` `copies`: `worktree list --porcelain`, `rev-list --count HEAD..kermach/…`, `status --porcelain`): per launch as a set, like the page timers | Main runs it on its own 1 s timer while the Projects window is open (`main/projects-window.js:627` `syncCopies`), and the git plugin from its tick (`plugins/git/multi.js:107`): where it lands among the git of the copy is the timer's. `removeCopy`'s own `status --porcelain` is in the set too, and loses its place in that chain. |
| A project the run made itself (a copy) gets the next `<pN>` after the fixture's projects | Its id is derived from its path (`main/projects.js`), which is under the run folder. |
| `main.log` lines of `hang-watch`'s «синхронный вызов N мс: …» left out (`main/hang-watch.js:189`) | Written when a wrapped synchronous call took longer than its threshold: the DPAPI `powershell` of the API key took more on a loaded machine and less on a quiet one. Same reason as the load lines of part 2. |
| A run of 1000 or more `x` → `<x × N>` | The 100 kB string of `crooked-ipc` (`sessions/crooked-ipc.cjs` `BAD`) and every cut or echo of it in answers and journal lines: its length stays, its bytes are the session's own. Without it the baseline would grow by 100 kB per call. |
| Not a normalization, the recorder (`record.cjs`): a send or sync listener that throws is recorded as `threw` and the run goes on, and an async one that rejects (`term:seen`, `main/terminals.js:2343`) too, its record waiting for the promise at most 2 s; the clipboard double has Electron 45's Promise API; `minimize` is a no-op like `show` | In the app such a throw is an uncaught exception of main, and Electron's default handler shows its error box and goes on (the app has no handler of its own); rethrown, it reached the recorder's handler, which ends the run (`term:resize` and `term:write` with no payload, from a foreign page and from a project page). The old synchronous clipboard double made main's `clipboard.writeText(…).catch` throw. `minimize` of a hidden window may put it on the Windows taskbar (a precaution, not tried), and the raw sweep sends `win:min`. |
| The steps of `settings` and `projects-window` settle after 2.2 s of quiet, not 1.2 s (`quiet` of the step) | Not a normalization: a wait for the steady state. After a change of the projects or the settings the Projects window asks for its "waiting" icons after `WAITS_MS` = 1.5 s (`renderer/projects-page.js:533`): with 1.2 s the call fell into the next step on a loaded machine. |
| A step ends when no record came for its quiet time **and every open window answers** (`test/transcripts/quiet.cjs`); after a page or main stood still the quiet is counted again | Not a normalization: a wait for the steady state. A page that stands still makes no record, so silence alone ended the step and its calls fell into the next one (ci run 49942358728, session `plugins`). The longest time of a step is as before; a window that never answered is named in the run's output. By hand: `TRANSCRIPT_STOP_PAGE=6000`. |
| A session whose `main.log` has «перенос localStorage: не снят (нет ответа за 3 с)», where the baseline has not, begins again in a new data folder, at most three starts (`test/transcripts/starts.cjs`); the output says `<session>: start 2 of 3 (…)`, also when it ends green | Not a normalization. Main gives the snapshot of the old localStorage 3 s (`main/legacy-storage.ts`); when main stands still meanwhile, the page gets `null` (ci run 49950671797, session `agents`). The same order as in `test/smoke/run-pages.cjs`. Only this line with this reason: any other difference, and the line in the third start, is red. A single late snapshot is so a line of the output, not a red run. By hand: `TRANSCRIPT_SLOW_SNAPSHOT=first` or `=always`. |
| **Added in part 4 of S3** (sessions 6a `plugins` and 6b `schedule`, both in channel next): | |
| Automation numbers (`a-<8 hex>`, `plugins/automations/store.js` `ID_RE`) of the automations the run created (the ones that name a folder under `automations` in the data folder) → `<autoN>` in the order the records name them; the task XML's temporary file `kermach-<id>-<pid>.xml` → `kermach-<autoN>-<pid>.xml` | The number is random at creation. The example number in the app's texts (`a-1234abcd`, the dictionaries of `settings`) is not one. The pid follows a `-`, which the pid rule does not take. |
| Who wrote a reflog line of a project's repository (`.git/logs/…`, `.git/worktrees/<name>/logs/…`): compared as `<who>` (in the comparison, `meaning.cjs` `wholess`; the records keep it) | git takes the name and mail from the machine's own git settings and host name; the app sets none. A runner's host name is new on every run (`runneradmin@runnervm97w80.(none)` in the baseline of `projects-window`), so two runner runs differed too. |
| Every start of the `main/exec-worker.js` thread in a launch, the first one too: compared per launch as a set (equal records fold into one: what is compared is that the launch started the thread), not in its step | With no requests for `IDLE_MS` (60 s) the thread ends and the next request starts a new one (`exec-worker.js:19`); in `plugins` it idles while the git plugin is off, so whether a launch restarts it, how often and in which step is the clock's. The starts of other threads (the history scan, started by the session's steps) stay in their steps. |
| The log line «плагин X: главная часть подключена для …» (`main/plugin-bridge.js:209`): compared per launch with the number of times each line came, not in its step | A plugin's main part is attached on the first `plugin:call` for the project (`callIn` → `instOf`), again after the plugin was switched off and on; that call comes from a page's timer (the side panel's polls), so the step is the timer's. A second attach after off and on is still a second line. |
| The history plugin's `progress` events (`plugin:event` with `id: 'history'`): compared per launch and window as a set of distinct events, not in their steps | Besides the scan the session's steps start, the index thread scans again every 60 s (`plugins/history/scan.js:712` `setInterval`), so the number of scans in a launch and their steps are the clock's. |
| Not a normalization, the recorder: a start of the app's own program (its executable, `electron`, `Kermach`) with `--automation…` or `--browser-login` is doubled in every session; in a session with `strictProcesses` (`plugins`, `schedule`) every powershell with `-EncodedCommand` or `-Command -` is doubled too, recorded with its decoded script and its stdin writes (`stdin` records) | Such a run is a detached Electron without the recorder (`plugins/automations/app.js:504, 604`, `events.js:156`): a real `reg query HKLM` (`run.js:901`), a toast, an agent. An encoded or stdin script is not readable by the registry rule of the double. Sessions 1–5 and 7 keep the real DPAPI powershell of the API key (`settings`) so their runner baselines stay valid. Proved by `test/transcripts/probe-automation.cjs`. |
| Not a normalization, the sessions: §7.3 item 6 split in two, both in channel next, no run in channel stable (the coordinator's decision, part 4): `schedule` goes through the app's own seam `KERMACH_SCHTASKS` (`schedule.js:87-94`, in v1.1.1) to `sessions/fake-schtasks.cjs`, which writes its arguments and the task XML into the data folder; `plugins` calls the channels through the pages' own bridges (`window.kermach`, `auto`, `tasks`, `dashboard`), 100 of the 105 of §8.2 | In stable from a source tree, `/Create` is refused before any process starts (`schedule.js:92` `fromSource`), so stable would not record a scheduling. The three windows' forms are many screens. `stream` is not switched on (its server listens on the fixed `127.0.0.1:47821` of the owner's own Kermach); `themes` has no checkbox. The browser editor's four channels and `browser:picked` need the snapshot editor and a `<webview>` guest: not reached here, they are in `crooked-ipc`'s sweeps. |
| **Added in S4** (the build switch): | |
| Main's own folder: `<app>\dist\main` → `<app>\main`, in the separator of each spelling (the worker thread's file `exec-worker.js` in the `edge` record of a thread) | From S4 main runs from its build in `dist\main\`; on v1.1.1 it ran from `main\`. The file is the same module (`docs/s4-build.md`); only its folder moved. |
| **Added for the S4 flakes** (found by replaying `plugins` and `schedule` on a loaded laptop; red the same way on the tree before S4; `test/unit/transcript-meaning.test.mts`): | |
| `auto:changed` and `tasks:changed` are coarse void events (compared as "at least one", above) | `auto:changed` is sent at most once per 300 ms (`changed()` in `plugins/automations/app.js`), and the `fs.watch` of the automation folders calls it too (`watch()` there), so a step whose calls take longer than 300 ms gets two. `tasks:changed` comes from main's poll of the task folders every 2 s (`lap()` in `plugins/tasks/app.js`). |
| The page's answer to such an event, the first call of `auto:list`, `auto:summary` (after `auto:changed`) or `tasks:list` (after `tasks:changed`) in that window after it: only the last one of the step and window is compared; the session's own calls of those channels stay at their place | The page answers each event (`plugins/automations/page.js:2117`, `side.js:35`, `renderer/projects-page.js:748`, `plugins/tasks/page.js:1542`), and it reads the state at the moment the event came. Seen: the 2 s poll fell between the session's `quickMany` and `remove`, and the page read the task with its subtask that `remove` then took away (`plugins/tasks/store.js:427`; `restore` gives back only the task, as asked). This is not a fault of the program. The state the step settled in is still compared, as with the daemon polls. |
| `plugin:call credits list` is a page timer call (per launch and window as a set, above) | The Credits window asks every 3 s while its panel is seen and every 15 s while not (`plugins/credits/window.js:793`); on a slow machine the call moved from step `frame-on` to `frame-off`. |
| Not a new loosening, a fix of the row «Lines that measure the machine's load» (part 2 of S3): the pattern of the pause line also matches the line after normalization, «пауза <ms>, …» | The durations are normalized first (`\d+ мс` → `<ms>`), so the old pattern `пауза \S+ мс, ` never matched a normalized line. |
| Not a new loosening, a fix of the order: in a journal line the folders of the run are named before the durations become `<ms>` (`test/transcripts/normalize.cjs` `namePaths`; `test/unit/transcripts-normalize.test.mts`) | The temporary folder of a run has a random name. One that ended like `7ms` lost its end to `<ms>`, and `<home>` became `<path><ms>\home` (the run 50144899384, session `schedule`). The pids stay after the durations: a run may have a process 4000 and a line «за 4000 мс». |
| Not a new loosening, a fix of the order: the numbers the normalization writes itself, the length in `<x × N>` and the size in `<png W×H>`, are not read as pids (`test/transcripts/normalize.cjs`; `test/unit/transcripts-normalize.test.mts`) | A run may have a process with that number: the length of the folded string became `<pid>` (the run 51191255165, a process 2000). |
| **Added for the hang-watch files** (for the owners' OK; found by `agents` in CI and `settings` on a loaded laptop; `test/unit/transcript-meaning.test.mts`): | |
| The files `diag/hang-*.cpuprofile` and `diag/hang-*.txt` of the data folder are not compared (`test/transcripts/meaning.cjs` `HANG_FILE`); every other file of the data folder is | The hang trap writes them (`main/hang-watch.js:74-84`) when the main thread did not answer, that is under the machine's load, not when the program does something else; the same code as in v1.1.1, and its journal line «ловушка зависания: …» is already left out by the row «Lines that measure the machine's load» (part 2 of S3). |
| **Added for #223** (for the owners' OK, 17.12.2026; found on `main`, run 50140351326, session `project-three-tabs`; `test/unit/transcript-meaning.test.mts`): | |
| The start of the process table's PowerShell (`main/agents.ts` `psRows`: the spawn with `-NoProfile -NonInteractive -Command -`, known by that whole command line): compared per launch as a set, like the starts of `exec-worker`, not in its step; every other start of PowerShell stays in its step | It asks which agent runs in a plain terminal on a timer of 10 s (`SHELL_POLL_MS`), so whether its start falls into a step or the one before is the clock's. A launch without it, or with another command line, is still a difference |
| What the stop of a launch thread finds still running: the thread's own `taskkill /T /F /PID n`; and, only when the journal says that nothing was alive («погашены по снимку: живых уже не было», also with the words after it that the children of that number are left alone, because the thread was stopped before it said when its program ended), that line and main's one look at the process table | In `plugins` the git plugin is switched off while the git of its 2 s tick may be running or just ending (`main/exec-worker.ts` `killKids`, `watchKids`), so it is the clock's: the runs 53184208781 and 53319168720. A line that names a killed program, or a taskkill that failed, is still a difference, and so is every other look at the process table |

No other normalization is allowed. A new one is added only with a line in this table and its reason.

### 7.6 The replay runner

`node test/transcripts/replay.cjs` runs each session against the main under work (`main/main.js` until S4, then
`dist/main.cjs`), normalizes, and compares by meaning with the baselines recorded on the tag `v1.1.1` (in a worktree of
the tag, as `docs/migration-04-baseline.md` "How to run it again" does). It prints the first difference with the
session, step, window and channel. It is red on any difference not covered by:
1. the normalizations of section 7.5;
2. **the rename map of S5**, `test/transcripts/moved.json`: `browser:list` ⇔ `plugin:call('browser', 'list', [])`,
   `auto:look` ⇔ `pluginWin:look`, `browser:views` (event) ⇔ `plugin:event { id: 'browser', event: 'views' }`, and so on.
   The runner rewrites the baseline's record and then compares the window, the arguments and the answer exactly. For a
   moved channel this is the call that reaches the plugin's main part, which is what plan §3.3 asks to compare;
3. an entry of `test/transcripts/divergences.json`: a D-id, the session, step and channel, and the new value. A
   divergence is visible in the oracle, never made by editing a baseline. Besides a new answer, an entry may add a
   record the app now makes (D-025) or drop the baseline's calls of one old channel from one window in one step, when
   several old channels became one (D-027, `pluginWin:*`); an added record the app does not make and a drop that
   takes away nothing are red. A new answer may name a JSON file of the repository, `{ "$file": "<path>" }`, in
   the place of a value (D-037; answers-05-s5 §5). All forms are described in the header of `replay.cjs`.

The runner also decodes every recorded call and answer with the contract's schemas (from S6). A schema that a real answer
of 1.1.1 does not fit is a defect of the contract, not of main.

The baselines are frozen by sha256, like the legacy daemon (ADR 0005, decision 2). Recording them again would remove the
oracle. A session that has to change gets a new name, recorded on `v1.1.1` again.

**Where:** the baselines are recorded on the CI Windows runner, and the replay that gates a pull request runs there too:
the same image, timezone and locale. A developer replays the session a change touches on their own machine before a
push (plan §1 (1)); a difference there only in timezone or locale fields is not a failure. Recording on the owner's
machine is never done: it runs the stable app.

## 8. Plugin interface v1: capabilities and the move to `plugin:call`

### 8.1 The capability list

The inventory found 12 groups (§3.5). Groups 1–10 are capabilities; groups 11 (`auto.*`) and 12 (`browser.*`,
`markdown.*`) are not (see below). Group 1 is split into `links.open` and `links.has`, which gives 11. Reading the window
parts found two more sites that use `window.kermach` without `host.bridge`, missing from the inventory's bypass list.
They add three capabilities (12–14), so v1 has 14:
- `plugins/browser/window.js:154`: `w.kermach.agents.list()`;
- `plugins/frame/window.js:12`: `const t = w.kermach` at the top of the file, then `t.project.info`,
  `t.project.onChanged`, `t.win.onBlur`, `t.win.onFocus`.

The v1 capabilities, for built-in plugins only, on `host.caps`. Each is a thin function over today's preload member,
with today's answer.

| # | Capability | Signature | Today's member | Used by |
|---|---|---|---|---|
| 1 | `links.open` | `(target: string, from?: string) => Promise<{} \| { error: string }>` | `openLink` | browser 1383, git 1236, markdown 698, 706, roadmap 908 (bypass) |
| 2 | `links.has` | `(target: string) => Promise<{ has: boolean, dir?: boolean, error?: string }>` | `linkHas` | markdown 219 (bypass) |
| 3 | `clipboard.write` | `(text: string) => void` | `clipWrite` | history 626, roadmap 1788, stream 80 |
| 4 | `projects.list` | `() => Promise<ProjectsList>` | `projects.list` | history 597 |
| 5 | `projects.open` | `(id: string) => void` | `projects.open` | git 576, history 648, 751 |
| 6 | `projects.copy` | `(id: string) => Promise<{ ok, project, copied } \| { error }>` | `projects.copy` | git 355 |
| 7 | `projects.removeCopy` | `(id: string, force: boolean) => Promise<{ ok, stopped, branch, branchDeleted } \| { error, dirty? }>` | `projects.removeCopy` | git 359, 612 |
| 8 | `projects.update` | `(id: string, look: ProjectLook) => Promise<{ ok: true } \| { error }>` | `projects.update` | git 365 |
| 9 | `settings.get`, `settings.onChanged` | `() => Promise<Settings>`, `(cb) => () => void` | `settings.get`, `settings.onChanged` | browser 1437, 1470; markdown 297, 298 |
| 10 | `settings.set` | `(patch: SettingsPatch) => Promise<Settings>` | `settings.set` | markdown 295, 236 (bypass) |
| 11 | `tabs.closeSilently` | `(sid: string) => Promise<{ ok: true } \| { error }>` | the t705 `term.close` (`renderer/project-page.js:2598`) | roadmap 3863, 3873, 3886 |
| 12 | `agents.list` | `() => Promise<Agent[]>` | `agents.list` | browser 154 (bypass, found here) |
| 13 | `project.info`, `project.onChanged` | `() => Promise<ProjectInfo \| null>`, `(cb) => () => void` | `project.info`, `project.onChanged` | frame (bypass, found here) |
| 14 | `window.onBlur`, `window.onFocus` | `(cb) => () => void` | `win.onBlur`, `win.onFocus` | frame (bypass, found here) |

`settings.set` is given whole, as today. Narrowing it to the plugin's own fields is a permission decision, and plan
§0.3 puts permissions later.

**The namespaces `browser.*`, `markdown.*`, `auto.*` are not capabilities.** They are each plugin's channel to its own
main part, so they become `host.call(cmd, ...args)` and `host.on(event, cb)`. Both exist on the host today
(`renderer/project-page.js:2599, 2613-2619`). `host.on` puts each unsubscribe into `pluginOffs`, so switching a plugin off
removes its listeners.

How the capabilities are handed out:
- `makeHost(id)` (`renderer/project-page.js:2586`) builds `caps` once per activation; every subscription in it goes into
  `pluginOffs` like `host.on`. `host.bridge` is removed from the host in the last S5 pull request.
- **The browser** is started with `bridge: t` (`renderer/project-page.js:2687`): the whole bridge, without the t705
  substitution. It gets `makeHost('browser')` instead, plus its extras (`icons`, `pageApi`, `agentTarget`, `tabKey`).
  `b.*` becomes `host.call`, `b.on*` becomes `host.on`.
- **markdown's always-on helpers** `KermachMarkdownOff` and `KermachMarkdownHas` (`plugins/markdown/window.js:215-252`)
  run while the plugin is off, outside `kermachPlugin(host => …)`, so there is no host. `renderer/terminal.js:160, 808`,
  `plugins/files/window.js:255` and `plugins/roadmap/window.js:903` call them. The page gives built-in tags a second hook,
  `kermachPluginCore((core) => …)`, called at load whether the plugin is on or not, and checked by `ownTags` like
  `kermachPlugin` (`renderer/project-page.js:2575-2577`). `core` has the same `caps` and `call` to the plugin's own
  main part. The two helpers move into it. Line 236 hands the whole bridge to `Dialogs.change(w.kermach, …)`, but
  `change` uses only `t.settings.set` (`renderer/dialogs.js:657-662`), so it gets `{ settings: core.caps.settings }`.
- **roadmap 908** is inside its host scope (`host.log` on line 909), so `w.kermach.openLink` becomes `host.caps.links.open`.
- **frame** takes `w.kermach` at the top of its file, outside `kermachPlugin` (`plugins/frame/window.js:9-12`). Its
  comment says why: the preload's `on` has no removal, and the plugin is switched on and off many times, so it subscribes
  once at load. In S5 it uses `kermachPluginCore` for these four calls, like markdown. After S6, when every
  subscription returns an unsubscribe, the subscriptions can move into `kermachPlugin` and `host.caps`.
- **Order matters here:** S5 comes before S6. In S5, `project.onChanged`, `window.onBlur` and `window.onFocus` wrap
  preload members that cannot unsubscribe yet. Their capability returns an unsubscribe that does nothing until S6, and
  only `kermachPluginCore` (called once per page) may use them in S5. *Done since #74:* the three capabilities return
  the preload's real unsubscribe.

### 8.2 The 105 plugin-owned channels, split by caller

"Move behind `plugin:call`" means different things for different callers. This split decides the work of S5.

| Caller | Channels | Count |
|---|---|---|
| A project window, through `main/preload.cjs` | browser 15 (`list`, `save`, `shot`, `pick`, `download-answer`, `disable`, `view`, `views`, `views-set`, `marks`, `marks-set`, `perms`, `perms-set`, `shared`, `shared-set`), markdown 11, `auto:summary`, `auto:open`, `credits:grants` | 29 |
| The Projects window, through `main/preload.cjs` | `auto:summary`, `auto:open`, `tasks:summary`, `tasks:open`, `dashboard:open`, `history:waits`, `browser:disable`, `browser:views`, `browser:views-set` (the last three also from a project window's Settings) | 4 not counted above (`tasks:*` 2, `dashboard:open`, `history:waits`) |
| A plugin's own window, through its own preload (FW) | automations 27 (incl. `auto:look`, `auto:dict`, `auto:win`), tasks 34 (incl. `tasks:look`, `:dict`, `:win`), dashboard 6 (`look`, `dict`, `win`, `list`, `project`, `tab`) | 67 |
| The browser's snapshot editor (EDITOR) | `browser:edit-open`, `:edit-done`, `:edit-cancel`, `:edit-dict` | 4 |
| A `<webview>` guest | `browser:picked` | 1 |
| **Sum** | 33 through the shared preload, 72 not | **105** |

7 of the 72 are sync: `auto:look`, `auto:dict`, `tasks:look`, `tasks:dict`, `dashboard:look`, `dashboard:dict`,
`browser:edit-dict`.

### 8.3 What `plugin:call` lacks today, and the decision

`plugin:call` (`main/plugin-bridge.js:236-241`) does not fit four of these callers:
1. It refuses a window without a project (`:238-239`), but the Projects window calls automations, tasks, history and
   dashboard.
2. `handle(cmd, ...args)` gets no sender. The browser handlers need it: `guestOf(e.sender, id)`, `e.sender.getZoomFactor()`,
   the download's `hostWebContents` (`plugins/browser/main.js:674, 723-729, 740`). Markdown keeps its allowed files per
   `webContents` (`plugins/markdown/main.js:231, 257`).
3. An off plugin gets `{ error: 'плагин … выключен' }` (`:288-291`). Today's answers when off differ: `{ off: true }`
   (`auto:summary`, `tasks:summary`, `history:waits`), and markdown `has` / `save` work while off (`offOk`,
   `plugins/markdown/main.js:214`).
4. Browser and dashboard have no `plugin.json`. Markdown and automations have no `main` field. Their "main parts" are
   modules that main requires itself (`main/project-window.js:18, 52, 56`, `main/projects-window.js:162-168`,
   `main/main.js:137-145, 273`).

**Decision: two kinds of main part behind the one channel `plugin:call(id, cmd, args)`.**
- **User plugins and today's bridge plugins** (git, limits, roadmap, files, stream, prompts, history, credits, tasks
  `main.js`) keep the published v1 interface `(ctx) => ({ handle, stop })`, per project, loaded at the first call, as
  today. Nothing changes for them.
- **Core parts** for the built-in code that registers channels today: `browser`, `markdown`, `automations`, `tasks`
  (its `app.js`), `history` (its `app.js`), `dashboard`, `credits` (`grants`). The interface is internal and not
  published: `contract/plugin-core.ts`,
  `{ handle(cmd: string, args: unknown[], from: Caller): unknown, stop?(): void }`, where `Caller` is
  `{ kind: 'project' | 'projects' | 'pluginWindow' | 'editor', project?, webContents }`. Main registers them by id at
  the place where their `register()` runs today. The body of each of today's handlers moves into `handle` unchanged,
  with its own "off" answer and its own error wrapper (markdown's `{ ok: false, error }`, `plugins/markdown/main.js:214`;
  the `{ error }` and log line of the automations and tasks wrappers). For a core part the bridge adds **neither** its
  «плагин выключен» check **nor** its catch (`main/plugin-bridge.js:288-299`): a handler that threw before still rejects.
  The sender check is called with the old name, `sender.allowed(e, '<id>:<cmd>')`, so a refusal line still reads
  «вызов browser:list отклонён». So answers and journal lines stay bit-for-bit.
- **The four send channels** (`browser:save`, `markdown:watch`, `markdown:save-tabs`, `browser:edit-cancel`) become
  `plugin:call` invokes whose answer the page does not wait for. What differs: an answer now travels back, and an error
  thrown in the handler is a rejected invoke in the page (the page does not await it) instead of an uncaught exception
  in main. That is a D-entry (candidate D-018), pinned by the crooked sweep.
- **Who may call what**, decided by the bridge from the sender:
  - a project window: any plugin (as today: all plugin code shares the page, `main/plugin-bridge.js:28-29`);
  - the Projects window: only core parts, with `kind: 'projects'`; the history call keeps its `callOutside` instance
    (t1127, `:325-338`);
  - a plugin's own window: **only its own id**. This check is possible here, unlike in the project page, because the
    window's file belongs to the plugin (today's `fromWindow`);
  - the snapshot editor: only `browser`, by today's `editorOf` (`plugins/browser/main.js:923`).

Two things stay outside `plugin:call`, in the contract as main-owned entries:
- **`pluginWin:look`, `pluginWin:dict` (sync) and `pluginWin:win` (send)** replace the 10 window-chrome channels of
  automations, tasks, dashboard and the editor (`*:look`, `*:dict`, `*:win`, `browser:edit-dict`). They are the same
  code in each plugin (`plugins/tasks/app.js:609-611`, `main/dashboard-window.js:215-217`), they must stay sync (the
  window's first paint), and `plugin:call` is an invoke. The access rule is "a plugin window main opened" or "the
  editor".
- **`browser:picked`** (send from a `<webview>` guest, `plugins/browser/main.js:765`). A guest must never reach
  `plugin:call`. It stays one contract entry with `Access: "guest"`, served by the adapter, whose handler calls the
  browser core part.

Events of plugin-owned channels become `plugin:event { id, event, payload }`: `browser:views/marks/perms/shared/open`,
`markdown:changed`, `auto:changed`, `auto:filter`, `tasks:changed`, `tasks:pick`, `history:changed`,
`dashboard:changed`. The guest channels of `<webview>` (`browser:marks-show`, `pick-arm`, `pick-off`, `tab-key`,
`download`) go main → guest, not to a page, and are not IPC of `main/preload.cjs`: they stay as they are.

### 8.4 The move: order, one plugin per pull request

1. `apiVersion` (section 8.5), `contract/plugin.ts` and `docs/plugins-api.md` (section 8.6), the fixture (section 8.7).
2. `host.caps` added beside `host.bridge`. Git, history, roadmap, stream and frame are switched to it. The bypasses of
   roadmap 908, browser 154 and frame are moved.
3. The core-part path in `main/plugin-bridge.js`, the `Caller` model and `pluginWin:*`, proved by **credits** (1
   channel, called from Settings in both window kinds).
4. **history** (1 channel and 1 event; the Projects window caller).
5. **dashboard** (7; the first plugin window and `pluginWin:*`).
6. **tasks** (36).
7. **automations** (29; `side.js` goes from `host.bridge.auto` to `host.call`).
8. **markdown** (11; the "works while off" answers; `kermachPluginCore`).
9. **browser** (20, the editor and the guest entry; the most dependent on the sender).
10. `host.bridge` deleted; the preload loses `auto`, `tasks`, `dashboard`, `history`, `markdown`, `browser` and
    `apiKey.grants`.

Each pull request removes its plugin's `ipcMain` lines and its preload members, and adds its rows to the rename map of
the transcripts (section 7.6). The plugin's own `preload.cjs` (automations, tasks, dashboard, browser editor) changes to
`plugin:call` and `pluginWin:*`.

After the last pull request a static test holds it: no file under `plugins/**` contains `w.kermach`, `window.kermach`,
`.terminalus` or `host.bridge`. The page still exposes `window.kermach` to built-in code, so nothing else stops a
plugin from reaching for it again.

### 8.5 `apiVersion`

- In `main/plugins.js` `full()`, after the `name` check inside the `try` (`main/plugins.js:90-91`): `apiVersion`
  missing or the number `1` is accepted. Anything else (`2`, `"1"`, `null`) throws inside that `try`, so the existing
  catch writes «плагин <id> пропущен: apiVersion <value> не поддерживается (нужна 1) (<plugin.json>)»
  (`main/plugins.js:99`), as for the other faults of `plugin.json`. The new line is a D-entry (journal only).
- All 14 `plugin.json` get `"apiVersion": 1`. `browser` and `dashboard` have no `plugin.json` and get none: they are
  core parts.
- `plugins:list` does not pass the field to the window (`list()` picks its fields, `main/plugins.js:52-58`), so the
  window and the Worker protocol do not change.

### 8.6 `contract/plugin.ts` and `docs/plugins-api.md`

`contract/plugin.ts` (published, frozen as v1):
- `PluginJson`: `name`, `window?`, `main?`, `enabled?`, `lang?`, `apiVersion?: 1`.
- `MainPart = (ctx: MainCtx) => { handle(cmd: string, ...args: unknown[]): unknown; stop?(why?: string): void }`.
- `MainCtx`, as `main/plugin-bridge.js:120-200` builds it: `id`, `project { id, name, path }`, `dataDir`, `log`,
  `settings.get/set`, `send`, `readTab`, `writeTab`, `terminals`, `onState`, `openTab`, `showTab`, `hideTab`, `notify`,
  `agents`. (`notify` exists in the code and is missing from the file's header comment.)
- `UserHost`, the host a user plugin's Worker sees: `log`, `project`, `terminals`, `onTerminals`, `call`, `on`, `show`.
- `WorkerToPlugin` and `PluginToWorker`: the message unions of `renderer/plugin-worker.js:9-11`, unchanged. (Renamed
  since to `WindowToWorker` and `WorkerToWindow`, the old names kept as `@deprecated` aliases: `docs/answers-04-s10.md`
  §2, item 11.)
- `BuiltInHost` (the built-in window host with `caps`, `pages`, `openTab`) is in the same file but marked "built-in
  only, not part of v1".

`docs/plugins-api.md`, short: what v1 is and when it changes; `plugin.json`; a user plugin (Worker, its host and
messages, the "main part" checkbox t1384); the main part and `ctx`; events; what is not in v1 (capabilities for user
plugins, permissions); the `apiVersion` rule.

### 8.7 The fixture "a user plugin from before 04 still loads"

`test/fixtures/plugins-pre04/` holds a user plugin as 1.1.1 would see it: `plugin.json` without `apiVersion`, a
`window.js` that uses `log`, `call`, `on` and `show`, and a `main.js` `(ctx) => ({ handle, stop })` that answers and
sends an event. The files are frozen by sha256, as `test/fixtures/legacy-daemon/` is (ADR 0005, decision 2). A smoke
test copies it to the data folder's `plugins\`, turns it and its "main part" on in `settings.json`, opens a hidden project
window and checks: the journal lines «плагин <id>: загружен» and «главная часть подключена»; the round trip `call` →
`handle` → answer; the event reaches the plugin; the `show` line is in the DOM. A second fixture with `"apiVersion": 2`
must be skipped with its line and be absent from `plugins:list`.

## 9. The order of conversion

The order S3–S12 holds, with three changes:

- **S4 carries the path work.** That is `paths.ts`, the order-keeping entry, and the move of the plugin and CLI require
  paths to `dist/main/` (section 3). Without them the switch breaks plugins.
- **`daemon/client.js` and `daemon/protocol.js` move from S9 to S7.** `DaemonLink` takes over the client in S7. Two clients
  side by side would be two speakers of the wire. The same pull request builds the compatibility files of section 11 for
  `update-stop.js`.
- **The stop fallback (section 6) comes after `DaemonLink`, in S7**, as the plan says. It needs no other step.

`platform.js`, `channel-arg.js`, `own-root.js` and `secrets.js` stay in S9: the daemon bundle imports them
(`daemon/next/main.ts:12-14`), so their change runs the daemon's golden scenarios as well.

## 10. The perf budget

From `docs/migration-04-baseline.md` (1.1.0, channel next, medians of 9 rounds on the owner's machine). The limit is the
baseline × 1.10 on the same machine.

Every measure is taken at S4, S6, S8 and S10 (plan §4). The last two rows are extra: the first line of JavaScript shows
what the bundle of S4 does to loading, and the daemon's own start is a control.

| Measure | Baseline | Limit (+10 %) |
|---|---|---|
| program start → first window ready, cold (no daemon) | 590 ms | 649 ms |
| the same, warm (daemon alive) | 563 ms | 619 ms |
| the same, the project window with 3 tabs | 675 ms | 742 ms |
| program start → the third tab attached ("three tabs back") | 1,111 ms | 1,222 ms |
| echo of a key press under load, median of the 3 run medians | 21.53 ms | 23.68 ms |
| memory 8 s after the first window, the app, cold: working set / private | 539 / 383 MB | 593 / 421 MB |
| the same, warm | 603 / 386 MB | 663 / 425 MB |
| the same, tabs | 828 / 588 MB | 911 / 647 MB |
| program start → first line of JavaScript | 59 ms | 65 ms |
| the daemon alone, warm start (control: 04 does not change the daemon, so a drift here means the machine changed) | 191 ms | 210 ms |

How:
- The scripts are the baseline's: `scripts/perf-baseline.cjs` (9 rounds), `scripts/perf-hops.cjs` (3 × 40 keys),
  `scripts/perf-start.cjs`. They run on the owner's machine under the load flag, never in CI.
- **The gate is a fresh run of `v1.1.1`, staged the same way, in the same sitting:** the build under work must be within
  +10 % of that run. The page's numbers are the reference for the report, and a fresh 1.1.1 run more than 10 % away from
  them means the machine changed: then the sitting is repeated. Reason: the page says its numbers are comparable only on
  the same machine, and its own spread (585..606 ms) shows the machine moves (decision 10).
- A measure over its limit stops the step (plan §1 (4)).

**The start after a reboot** (files not in the disk cache) has no baseline. S10 takes it for both builds:
1. The owner reboots, logs in, waits until the machine is idle, and runs one command by hand:
   `node scripts/perf-baseline.cjs --app <staged app> --rounds 1 --first-only` (a new option: one cold start, no
   warm-up start). Nothing is put into autostart or the Task Scheduler (plan §1 (4)).
2. Both builds use the same `node_modules\electron` binary, so only the first build measured after a reboot finds
   Electron cold. Therefore one build per reboot, alternating: 1.1.1, 1.2.0, 1.1.1, 1.2.0, 1.1.1, 1.2.0 (six reboots,
   three samples each).
3. The limit is the same: 1.2.0's median ≤ 1.1.1's median × 1.10.

## 11. `bin/` and `daemon/*.js`

- **Shared TypeScript.** `platform.ts`, `channel-arg.ts`, `own-root.ts`, `secrets.ts`, and in S7 `protocol.ts` with the wire
  client. They are imported by main, by the daemon bundle, by the CLI and by the hook scripts. Effect only in `own-root`
  if it is converted: it waits (`whenPid`, `QUERY_MS`). Everything else is plain. `readOwnPackage` takes the app root from
  its caller (section 3).
- **One copy of `protocol` and `platform` in the app process.** Plugin code requires them by path:
  `../../daemon/protocol` at 10 sites and `../../daemon/platform` at 7, in 9 files (`plugins/history/main.js`,
  `plugins/roadmap/{accept,grader}.js`, `plugins/automations/{run,schedule,cli}.js`, `plugins/browser/cli.js`,
  `plugins/credits/{cli,batch-cli}.js`). `protocol` runs code at load (the channel check that may exit, the folder move,
  `protocol.js:44-89`). So main does not inline them. Main and the plugins load the same generated `daemon/protocol.js`
  and `daemon/platform.js`, and the main build keeps them external. The test of section 3 "each module once in
  `require.cache`" covers them too.
- **The entry check of `protocol` must learn the new entries.** `protocol.js:50-52` makes the process exit with one line
  only when `require.main` lies under `daemon/`, `bin/` or `plugins/` of the app root (`path.dirname(__dirname)`). The
  app (`process.type === 'browser'`) is not affected. But the CLI at `dist/bin/kermach.cjs` would get a thrown error with
  a stack instead of one line and code 1. The check takes the app root from its caller and adds `dist/bin/`. A unit test
  runs the built CLI with an unnamed channel and expects the one line (decision 19).
- **Standalone bundles at the same installed paths.** These are run by other programs, or written into their settings, by
  path:
  - `daemon/claude-statusline.js` (Claude's status line) and `daemon/codex-hook.js` (Codex's SessionStart hook). Their
    paths are in the settings the daemon writes (`HookFiles.ts:70-71`), and older Claude and Codex sessions still hold the
    old paths;
  - `daemon/credits-tab.js` (`terminals.js:408`, `plugins/credits/main.js:863`);
  - **`daemon/protocol.js` and `daemon/client.js`**, with today's exports (`DATA_DIR`, `connect`). The `update-stop.js` of
    every later installer requires them from the old install (`update-stop.js:29,57`). Without them an update from 1.2.0
    would lose the graceful shutdown, and would write `update.log` to the wrong folder (`:30` falls back to `TERMINALUS`).

  Each bundle is built from `daemon/src/<name>.ts` and emitted as a generated, git-ignored `daemon/<name>.js`. So the
  daemon finds them in a dev tree as well (`daemon/next/main.ts:35`, `SCRIPTS` = `daemon/` beside `dist/`). Whether
  `vp pack` can emit to that place and name is **not verified** (an S9 spike; a copy step in `stage.mts` is the fallback).
  The install smoke already asserts the first two (`smoke-install.cjs:172-173`). It gets the other three, and a case: an
  update over the built 1.2.0 still ends with «shutdown отправлен» in `update.log`.
- **`bin/`.** The TypeScript sources are in `bin/src/`, bundled into `dist/bin/kermach.cjs`. The CLI is a separate process,
  so a copy of `worktree`, `i18n` and `find-program` inside it is harmless. Plugin code stays external, loaded by
  `appPath()`. The wrappers `bin/kermach.cmd`, `bin/kermach` (and the old `terminalus` ones, which call them) run
  `%~dp0..\dist\bin\kermach.cjs`. Plan §7 forbids JavaScript in `bin/lib/`, so the path changes. The wrappers ship with
  the app, and the tabs find them through the same `bin` folder in `PATH` (`cli.js:32`), so old tabs work after an update.
  Plain TypeScript; Effect only where it waits or retries: the 70 s answer of `kermach agent` (`kermach.js` `ask`, per
  `terminals.js:1420`) and the daemon connect.
- The CLI's `--version` reads `../../package.json` (`kermach.js:2295`). It goes through the CLI's root, tested like the
  other bundles.

## 12. Not verified

Every "not verified" item of both parts, with the section it belongs to.

1. Section 1.3: what Electron 45 shows for an exception thrown in an `ipcMain.on` listener (main sets no `uncaughtException` handler).
2. Section 1.4: that no page uses the old return value (`ipcRenderer`) of the 11 subscriptions that return it; S6 searches `renderer/` and `plugins/`.
3. Section 3.2: what `vp pack` `--unbundle` and `--root` produce (file names, the rewrite of relative requires, the `.js` extension); the first spike of S4, with plain `tsc` emit as the fallback.
4. Section 3.4: that main does not load `node-pty`, `@xterm/headless`, `@xterm/addon-serialize` (checked by a grep of `main/` only).
5. Section 3.5: whether `vp pack` keeps a top-level `return` (the design does not need it).
6. Section 3.7: the start cost of `process.setSourceMapsEnabled(true)` in Electron 45. Verified 14.12: about 5 ms before
   the first window, so the production build has no maps (`docs/migration-04-measure.md`, "The second fix").
7. Section 4.1: whether interrupting the sleeping poll fiber finishes synchronously under `runSync` at 4.2.1.
8. Section 4.2: the Windows options of `@effect/platform-node` (hidden window, verbatim arguments, process trees).
9. Section 5: the rest of `telegram.js` beyond `:491-498` (back-off and the API wait).
10. Section 6.3: how `message` is set on a `Data.TaggedError` class at 4.2.1.
11. Section 6.8: whether the daemon serializes several `codexHook` asks so that a third tab in a queue waits longer than 15 s on a live daemon.
12. Section 7.2: that the recording proxy pipe is invisible to both sides (the key file `DATA\daemon.key` is not tied to the pipe); not verified by a run.
13. Section 7.2: that the S4 build calls the same `fs` and `child_process` module objects at run time, not an inlined copy; S4 proves it with the transcripts.
14. Section 7.3: `session.registerPreloadScript` in Electron 45, for the extra preload in a project window.
15. Section 7.4: the exact text a thrown destructure gives in the crooked sweep (the format example is an illustration).
16. Section 11: whether `vp pack` can emit the standalone bundles to `daemon/<name>.js` (an S9 spike; a copy step in `stage.mts` is the fallback).
17. Section 13 (seen on the way, last-but-one item): the other app-starting ported checks besides `t-warm-tab` were not read for require-cache stubs.

## 13. Seen on the way

Items noticed while reading, not checked further and not fixed.

- `build/update-stop.js:44`, `:50` call `powershell.exe` and `taskkill` by short name; `:50` kills a bare `/PID` without checking its start time.
- `docs/main-inventory.md` section 4 says `ANSWER_MS` is at `daemon/client.js:25`; it is `:22`.
- `main/stop-all.js:95` kills one pid without its tree (it checks the start time; maybe on purpose).
- `plugins/credits/main.js:863` starts `credits-tab` by a path from `__dirname`: S9 keeps the file at its place (section 11).
- `docs/main-inventory.md` sections 3.4 and 8 miss two `host.bridge` bypasses: `plugins/browser/window.js:154` (`w.kermach.agents.list()`) and `plugins/frame/window.js:12` (the whole `w.kermach` at the top level). Section 8.1 counts them.
- `main/plugin-bridge.js:12-26`: the header comment of `ctx` lacks `notify`, which the code gives (`:194-199`).
- `test/golden/ported/t-warm-tab/win.js:80-91` stubs main modules through the require cache (`find-program.js`, `notify.js`); a single bundle would break it (the per-module build of section 3 keeps it); the other app-starting ported checks were not read.
- `test/guard.cjs:141-163` `installNetGuard` guards named pipes only, not HTTP; HTTP in app tests rests on `KERMACH_CODEX_LIMITS=0` and `KERMACH_AGENT_LIMITS=0`.
- `main/main.js` has no `uncaughtException` handler, so the destructuring throws of inventory section 8 (`main/terminals.js:2190`, `2343`, `2521`, `2547`) are uncaught in main.
