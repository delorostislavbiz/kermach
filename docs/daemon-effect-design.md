# Daemon on Effect — proposed service layout (draft for discussion)

Companion to `architecture.md`. Target: `daemon/` (3.7k LOC, `daemon.js` 2.4k) rebuilt on Effect 4.x
**without changing the wire protocol** (v1), so `daemon/client.js` and the whole main process keep working.
Code below is an illustrative sketch (Effect 4.1-style API as used in the Foldkit repo), not final code.

## 0. Independence from the UI choice

The daemon is a separate OS process. Its only clients are the main process (`daemon/client.js`) and the hook
programs (HTTP). No renderer ever talks to it. Therefore this design is **identical** for Solid 2, Foldkit or
the current frameworkless UI, and can ship before any UI decision. Coupling points that do exist:

- **Shared protocol package.** If the protocol is defined with `Schema`, main (and optionally renderer) can
  import the same definitions. The current renderer loads plain `<script>` files, so it can only use them
  after it gets a build step; until then it keeps working on plain JSON as today.
- **Effect version alignment.** Foldkit pins `effect ~4.1`. If renderer = Foldkit and the protocol package
  depends on `effect`, the whole repo must use one Effect version (monorepo, single lockfile). With Solid or
  vanilla there is no such pin.
- **Event semantics** (seq numbers, snapshots on reconnect — see §6) help any UI equally.

## 1. What daemon.js does today (responsibility inventory)

| Responsibility | Where today | Notes |
|---|---|---|
| Config from env (`IDLE_MS`, `SLEEP_MIN`, `WARM_MIN`, `WARM_MAX_H`, paths) | top of daemon.js, platform.js, protocol.js | parsed ad hoc |
| Logging | `log()` appendFileSync | |
| Pipe server, `Client`, hello + version + key auth, JSON lines | `net.createServer`, `handle()` | 14 commands |
| Hook receiver | `http.createServer`, `onHook()` | token, `/hook/claude|codex`, 1 MB cap, 5 s timeout |
| Claude/Codex integration | `writeHooksSettings`, `makeCodexHookArgs`, `codexAsk`, `codexHookCheck` | settings file, trust hashes, app-server probe |
| Session registry | `sessions` Map, `createSession` | pidReady races (t909, t1013, t1027) |
| Session = PTY + headless xterm + state + sleep/wake + cache warm + jolt + busy detection | `class Session` (~950 lines, ~45 methods) | 6+ independent timers per session |
| Agent state detection | `setState`, `titleState`, `busyState`, `onHook`, `TITLE_RULES`, `HOOK_STATE` | priorities hook > osc9 > title > input > screen |
| Persistence | `saveSessions` debounce → `sessions.json` | |
| Process tree kill | `killTree`, `terminateGroup`, `own-root.js` (PowerShell start-time check, 20 ms batching) | |
| Idle exit + shutdown order | `checkIdle`, `shutdown()` | strict ordering documented in comments |
| Secrets masking | `secrets.js`, `hideCmdSecrets` | pure |

## 2. Layering

```mermaid
flowchart TB
  subgraph Pure["Pure core (no Effect needed, unit-tested first)"]
    P1[protocol schemas]
    P2[AgentState reducer]
    P3[title / screen / hook parsers]
    P4[secrets masking]
  end
  subgraph Infra["Infrastructure services (adapters)"]
    CFG[DaemonConfig]
    LOG[Logger → daemon.log]
    PL[Platform paths/pipe names]
    PTY[Pty — node-pty adapter]
    SCR[Screen — @xterm/headless]
    PT[ProcessTree — taskkill + own-root, batched]
    FS[SessionStore — sessions.json]
  end
  subgraph Domain["Domain services"]
    BUS[EventBus — PubSub of DaemonEvent]
    REG[SessionRegistry]
    SES["Session (scoped, one per terminal)"]
    AI[AgentIntegration — Claude hooks file, Codex hook args/trust]
    POL[Policies — Sleep, Warm, Idle]
  end
  subgraph Edges["Edges (servers)"]
    PIPE[PipeServer — v1 protocol]
    HOOK[HookReceiver — HTTP]
  end
  PIPE --> REG & BUS & AI
  HOOK --> REG
  REG --> SES
  SES --> PTY & SCR & PT & BUS & P2 & P3
  REG --> FS
  POL --> REG
```

Rule: edges depend on domain, domain on infrastructure interfaces, pure core on nothing. Every
infrastructure service has a test implementation (FakePty, in-memory store, fake clock via `TestClock`).

## 3. Services (sketch)

```ts
// infra/Pty.ts — the only file that touches node-pty
export class Pty extends Context.Service<Pty, {
  readonly spawn: (o: SpawnOptions) => Effect.Effect<PtyHandle, SpawnFailed, Scope.Scope>
}>()("kermach/Pty") {}

export interface PtyHandle {
  readonly pid: number                         // resolved only after pidReady (node-pty 1.2, t909)
  readonly output: Stream.Stream<string>
  readonly exit: Effect.Effect<number>         // Deferred under the hood
  readonly write: (d: string) => Effect.Effect<void>
  readonly resize: (cols: number, rows: number) => Effect.Effect<void>
}
// Live impl: Effect.acquireRelease(spawn+awaitPid, p => releasePty(p) *> tree.kill(p.pid).pipe(Effect.timeout(...)))
// → a session's PTY can no longer outlive its scope; zombie/orphan classes of bugs move into one finalizer.

// infra/ProcessTree.ts — taskkill /T + own-root start-time verification
export class ProcessTree extends Context.Service<ProcessTree, {
  readonly isOwn: (pid: number, spawnedAt: number) => Effect.Effect<boolean, ProbeFailed>
  readonly kill: (pid: number) => Effect.Effect<void, TreeKillFailed>
}>()("kermach/ProcessTree") {}
// The current "gather requests for 20 ms, one PowerShell call" logic = Effect request batching (RequestResolver).

// domain/EventBus.ts
export class EventBus extends Context.Service<EventBus, {
  readonly publish: (e: DaemonEvent) => Effect.Effect<void>
  readonly subscribe: Effect.Effect<Stream.Stream<DaemonEvent>, never, Scope.Scope>
}>()("kermach/EventBus") {}

// domain/SessionRegistry.ts
export class SessionRegistry extends Context.Service<SessionRegistry, {
  readonly create: (req: CreateRequest) => Effect.Effect<SessionInfo, SpawnFailed>
  readonly get: (sid: Sid) => Effect.Effect<SessionHandle, NoSuchSession>
  readonly list: Effect.Effect<ReadonlyArray<SessionInfo>>
  readonly kill: (sid: Sid) => Effect.Effect<void, NoSuchSession>
  readonly count: SubscriptionRef.SubscriptionRef<number>   // drives idle shutdown
}>()("kermach/SessionRegistry") {}
// Each session lives in its own child Scope; kill = close that scope.
```

## 4. Session as an actor

Today `Session` is a class with ~45 methods and fields like `sleepTimer`, `wakeTimer`, `joltTimer`,
warm timers, busy timers — mutated from PTY callbacks, hook HTTP requests, client commands and intervals.
Proposed: one scoped fiber group per session, **all state changes go through one inbox**, so ordering is
explicit and async gaps (await pid, codex probe) can't interleave half-done updates.

```ts
type Signal = Data.TaggedEnum<{
  Output:  { data: string }
  Input:   { data: string; human: boolean }
  Hook:    { event: HookEvent }          // already Schema-decoded by HookReceiver
  Title:   { title: string }
  Osc9:    { text: string }
  Tick:    { now: number }               // policies: busy / sleep / warm checks
  Exited:  { code: number }
}>

// Pure, the heart of state detection, unit-tested with recorded transcripts:
const step = (s: SessionState, sig: Signal): readonly [SessionState, ReadonlyArray<Out>] => ...
// Out = Publish(event) | WritePty(data) | Sleep | Wake | Persist ...

const makeSession = (req: CreateRequest) => Effect.gen(function* () {
  const pty    = yield* (yield* Pty).spawn(spawnOptions(req))
  const screen = yield* Screen.make(req.cols, req.rows, SCROLLBACK)
  const inbox  = yield* Queue.unbounded<Signal>()
  const state  = yield* SubscriptionRef.make(initialState(req))

  yield* pty.output.pipe(Stream.runForEach((data) => Queue.offer(inbox, Signal.Output({ data }))), Effect.forkScoped)
  yield* Stream.fromQueue(inbox).pipe(Stream.runForEach((sig) => applySignal(state, sig)), Effect.forkScoped)
  yield* SleepPolicy.run(state, inbox).pipe(Effect.forkScoped)   // "done" > SLEEP_MIN → stop tree, keep screen
  yield* WarmPolicy.run(state, inbox).pipe(Effect.forkScoped)    // cache warm every WARM_MIN, max WARM_MAX_H
  yield* pty.exit.pipe(Effect.flatMap((code) => Queue.offer(inbox, Signal.Exited({ code }))), Effect.forkScoped)
  return makeHandle(req, pty, screen, inbox, state)
})
```

Sleep/wake fits this especially well: "sleep" = close the PTY child scope while keeping `Screen` and the
session scope; "wake" = open a new PTY child scope with the `claude --resume` recipe and flush held input.

## 5. Edges

- **PipeServer**: per connection a scoped fiber. Lines → `Schema.decodeUnknown(Request)`.
  Decode failure → `{ id, ok:false, error:'bad request' }` instead of silent drop/throw. Excess fields are
  ignored (v1 compatibility: old/new clients add optional fields). `hello` gate (version, key with
  timingSafeEqual) stays as is. Attach = subscribe to `EventBus` filtered by sid + snapshot.
- **HookReceiver**: same token check, body cap, timeout via `Effect.timeout`; decodes `HookEvent` per
  source and offers `Signal.Hook` to the session found by `X-Kermach-Tab`.
- **AgentIntegration**: writes `hooks-settings.json` once the hook port is known (layer dependency makes
  "port first, then settings, then pipe" an explicit order instead of callbacks + `startPipe(port)`).

## 6. Lifecycle and shutdown

Entry: `NodeRuntime.runMain(Layer.launch(DaemonLive))`, bundled to CJS and still launched as
`ELECTRON_RUN_AS_NODE=1 Kermach.exe daemon/daemon.js`.

The current `shutdown()` encodes a strict order (comments t1013, t72): close the pipe first, persist
descriptions before killing, terminate only after pidReady, exit only after taskkill finished, overall cap.
Do **not** rely on implicit layer finalizer order for that: write it as one explicit `shutdown` Effect,
with `Effect.timeout(cap)`, run from the `IdlePolicy` fiber and from the `shutdown` command.

Idle policy = watch `SessionRegistry.count` and client count (`SubscriptionRef` changes),
`Effect.sleep(IDLE_MS)` and interrupt the wait when either changes.

Optional improvement (protocol v2, later): `seq` on every event + `snapshot` on reconnect, so main
(and any UI) can detect gaps instead of guessing.

## 7. Errors

`Data.TaggedError`: `SpawnFailed`, `PidTimeout`, `NoSuchSession`, `BadRequest`, `VersionMismatch`, `BadKey`,
`HookRejected`, `PersistFailed`, `ProbeFailed`, `TreeKillFailed`. Edges map them to the existing wire
strings (`'version'`, `'key'`, …). Empty `catch {}` becomes either a typed error or an explicit
`Effect.ignoreLogged` — visible in review.

## 8. Migration order (strangler, protocol frozen at v1)

1. **Golden tests first.** Record protocol transcripts against today's daemon with a fake agent program
   (create/attach/write/hook/exit/kill/sleep). Without these nothing below is safe.
2. **Extract pure core, no Effect yet**: protocol schemas, `step` reducer (from `setState/titleState/
   busyState/onHook`), parsers, secrets. Unit tests with recorded screens/titles.
3. **Adapters**: `Pty`, `Screen`, `ProcessTree`, `SessionStore` as Effect services with fakes.
4. **Session actor + SessionRegistry.**
5. **Edges + lifecycle**, swap entry point. Golden tests must pass unchanged.
6. `credits-tab.js`, `claude-statusline.js`, `codex-hook.js` are separate programs: migrate later or never.

## 9. Open questions for the maintainer

- Where do the existing checks ("проверки", `spikes\`) live — can they become the golden suite?
- Is macOS support real (platform.js has branches) or aspirational? Affects `Platform`/`ProcessTree` scope.
- Is a protocol v2 (seq + snapshot) acceptable, or must v1 stay forever for old windows/daemons in the wild?
