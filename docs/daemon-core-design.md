# Daemon core — design note (plan 03, step S2)

Status: **proposal, waiting for the owner's approval.** No code of S3–S8 is written. Based on the code at `75603b1`
(`daemon/next`, 4 140 lines; `domain/Session.ts` 1 331 lines) and on Effect 4.1.7 as installed then (4.2.0 since the upgrade of 03.12; the names were checked again). Module names below were
checked against the installed package: `Scope`, `Layer`, `FiberMap`, `Schedule`, `Stream`, `PubSub`, `Queue`, `Clock`,
`Ref`, `ManagedRuntime`, `Context.Service`, `Effect.acquireRelease`; `TestClock` is in `effect/testing`.

## 1. What stays and what goes

Stays as it is: the wire contract (plan §3.1), `core/*` (pure), the adapters of `infra/*` as the only code that touches
node-pty, xterm, the file system and the process list, the one queue of the daemon (ADR 0003), the golden scenarios.

Goes: the class `Session` (527 `this.` mutations, 50 methods, 6 named timers kept by `later()`/`drop()` with a
`cancelled` flag, cleanup in a loop of `finish()`), the services passed as plain values, `setTimeout`/`setInterval` in
`main.ts` (6 places), the 22 empty `catch` blocks.

## 2. Model

Plain immutable data, one value for the daemon. `update` returns a new one; nothing else writes it.

```ts
interface Model {
  readonly tabs: ReadonlyMap<Sid, Tab>;
  readonly clients: ReadonlyMap<ClientId, ClientState>; // role as given in hello (the tray is told apart by it), ready, subscriptions
  readonly settings: { readonly sleepMin: number; readonly sleepFromEnv: boolean };
  readonly phase: 'running' | 'stopping';
}

interface Tab {
  readonly sid: Sid;
  readonly desc: TabDesc;                 // what sessions.json keeps: title, color, icon, project, cwd, file, args, meta, …
  readonly size: { readonly cols: number; readonly rows: number };
  readonly life: 'starting' | 'running' | 'asleep' | 'waking' | 'exited';   // replaces ready / sleep / ptyExited / killed
  readonly pid: number;                   // 0 while asleep
  readonly agent: AgentState;             // state, stateBy, stateAt, unseen, hook, prompt, reply, runs, runsKind, menu
  readonly busy: BusyObservation;         // today's busyOn / busyOff / busySeen / busyRow / workingAt / settleUntil
  readonly warm: WarmBook;                // last warm, misses in a row, the skip reason, humanAt
  readonly input: InputBook;              // enterAt, the held input while waking, the DA1 window
  readonly timers: ReadonlySet<TimerName>; // which named timers are running — data, so a test can assert it
}
```

`AgentState`, `BusyObservation`, the input field and the warm rules already have pure code (`core/agent-state.ts`,
`codex-busy.ts`, `input-box.ts`); their fields move from `Session` into these records unchanged.

Not in the Model: the pty handle, the xterm screen, fibers, sockets. They live in the tab's runtime (§5) and are
reached by `sid`.

## 3. Signals

Everything that can happen, as one tagged union. Today's 12 tags stay; the catch-all `Tab` signal (a closure applied
later) is replaced by named ones, so that a signal is data and can be written down in a test.

| Signal | From | Today |
|---|---|---|
| `ClientOpened`, `ClientClosed`, `ClientLine` | pipe server | `Open`, `Close`, `Line` |
| `HookReceived` | hook server | `Hook` |
| `DirChecked` | folder check of `create` | `Dir` |
| `PidReady`, `PidFailed`, `PtyExited` | tab runtime | same, and `Exited` |
| `TitleChanged`, `Osc9`, `AltScrolled` | tab runtime, from the pty output | `Tab` closure |
| `ScreenLooked` (rows the rules asked for: busy line, input field) | tab runtime | read synchronously inside `Session` |
| `TimerFired { sid, name }` | tab runtime | `Tab` closure from `later()` |
| `Tick { what: 'sleep' \| 'warm' \| 'idle' }` | daemon schedules | `Look`, `Idle` |
| `SaveDue` | store | `Save` |
| `TreeKilled`, `SnapshotTaken`, `ReadDone` | interpreter, results of long commands | callbacks |

A signal carries the generation of the pty it belongs to; `update` drops a signal of an old generation. This replaces
today's check "is this still the pty of the tab" made when a signal is applied.

## 4. `update` and Commands

```ts
const update: (model: Model, signal: Signal, now: number) => readonly [Model, readonly Command[]];
```

Pure and total: no clock (the time comes as an argument), no I/O, no exceptions. It contains every decision `Session`
and `onLine` make today. Commands are data and are run by the interpreter in the order returned:

| Command | Runs |
|---|---|
| `Reply`, `Fail`, `Send` (to one client), `Broadcast` (to ready clients, or to the subscribers of a tab) | pipe server |
| `SpawnTab`, `KillTree`, `CloseTab` | tab runtime: open or close the tab's Scope |
| `WritePty`, `ResizePty` | tab runtime |
| `StartTimer { sid, name, after }`, `CancelTimer { sid, name }` | tab runtime, `FiberMap` keyed by the name |
| `LookScreen { sid, what }` | tab runtime; the answer comes back as `ScreenLooked` |
| `Attach`, `Detach`, `ReadScreen` | tab runtime, §6 |
| `Persist` (debounced), `PersistNow` | session store |
| `Log { line }` | log |
| `CheckDir`, `CheckCodexHook`, `FindCodexRollout` | file adapters; results come back as signals |
| `Exit { code }` | runtime |

### Where today's methods go

| `Session` / `main.ts` today | Becomes |
|---|---|
| `setState`, `titleState`, `agentChanged`, `setRuns`, `model`, hooks handling (`domain/hooks.ts`) | `update` (extends `core/agent-state.ts`) |
| `lookBusy`, `busyState`, `busyScreen`, `busyReset`, `onInput` | `update` on `ScreenLooked` / `TimerFired('busy-timer')` (extends `core/codex-busy.ts`) |
| `maySleep`, `sleepBlock`, `fallAsleep`, `fellAsleep`, `sleepStuck`, `wakeUp`, `drainWake`, `hold` | `update` on `Tick('sleep')`, `ClientLine(write)`, `TimerFired('sleep-stuck' \| 'wake-input')`; the held input is `Tab.input` |
| `mayWarm`, `warmOn`, `warmOver`, `warmBy`, `missBox`, `showWarm`, `humanAt` | `update` on `Tick('warm')` and `ScreenLooked('input-field')`, `TimerFired('warm-enter')` |
| `altScrolled`, `onAltScroll`, `jolt` | `update` on `AltScrolled`, `TimerFired('jolt' \| 'jolt-back')` |
| `onTitle`, DA1 answer in `onData` | tab runtime turns output into `TitleChanged` / `Osc9`; the DA1 reply is a `WritePty` command |
| `input`, `feed`, `noteInput`, `resize`, `read`, `attach` | `update` on `ClientLine`, returning `WritePty` / `ResizePty` / `ReadScreen` / `Attach` |
| `spawnPty`, `terminate`, `killTree`, `finish` | tab runtime: acquire and release of the Scope |
| `info` | a pure function `tabInfo(tab)`, checked against `core/protocol.ts` |
| `codexRollout`, `claudeVersion` | file adapters behind `FindCodexRollout`, results as signals |
| `onLine` in `main.ts` (hello, shutdown, the 14 commands) | `update` on `ClientLine`; `core/command.ts` stays the reader |

## 5. Tab runtime

One per tab, owned by a `Scope`. Opening a tab = `Scope.make` + acquire; closing = closing the Scope. Nothing of a tab
can outlive it, and nothing has to be remembered for cleanup.

```
TabRuntime (Scope)
 ├─ Pty      acquireRelease: spawn → release sockets, then kill the process tree (ProcessTree)
 ├─ Screen   acquireRelease: headless xterm → dispose
 ├─ pump     forkScoped: pty output → Screen → subscribers (§6); derives TitleChanged / Osc9 / AltScrolled
 └─ timers   FiberMap<TimerName>: StartTimer = FiberMap.run(name, sleep(after) then emit TimerFired);
             a second StartTimer with the same name replaces the first; CancelTimer = FiberMap.remove
```

Waking a sleeping tab closes nothing but the pty: the runtime swaps the `Pty` inside a child Scope and bumps the
generation, so late signals of the old process are dropped by `update`.

The daemon-level schedules (`Tick`) are fibers of the daemon Scope on `Clock`: sleep look every
`min(30 s, max(5 s, sleepMin/4))`, restarted when the setting changes; warm look every `WARM_LOOK_MS`; idle exit.

## 6. Output path and attach

Hot path, not through `update`: `pty.onData → Screen.write → subscribers`. Only derived facts become signals.

Today `attach`, `read` and `finish` run inside a callback of an empty xterm write, because xterm parses
asynchronously and that callback is the one moment when the screen holds exactly what was written before it (ADR 0003).
The proposal keeps this fact and moves it behind the adapter: `Screen` gets two operations that are atomic with
respect to its own write queue —

- `Screen.subscribe(): Effect<{ snapshot: string; follow: Stream<string> }>` — the snapshot and the start of the stream
  are taken at the same point of the write queue: no chunk is in both, none is lost;
- `Screen.read(format): Effect<string>` — text of the screen at a point of the write queue.

Inside the adapter they are still the xterm write callback (two passes, as `t465` requires); outside nobody knows.
Subscribers are a `PubSub` per tab; a client's subscription is a fiber in the client's Scope that forwards `follow` to
its socket, so a closed client cannot leave a subscriber behind. **If the measurements of S6 show that `PubSub` costs
more than the budget, the fallback is the present hold list inside the adapter; the interface stays.**

Ordering kept by the single dispatcher fiber: (a) replies to one client come in the order of its commands; (b) an event
caused by a command is sent before the reply to that command where legacy does so (in the recorded conversation `created` comes before the reply to
`create`); the transcript test fixes the order for every request of the record; (c) signals of different tabs are
applied in arrival order. `data` events are outside this order, as today.

## 7. Layers

```
DaemonLive = Dispatcher ← { PipeServer, HookServer, TabRuntimes, SessionStore, HookFiles, ProcessTree, Log, DaemonConfig, Clock }
DaemonTest = Dispatcher ← { fake PipeServer (in-memory clients), fake Pty factory, real headless Screen,
                            in-memory SessionStore, fake HookFiles, fake ProcessTree, Log to an array, TestClock }
```

Each service is a `Context.Service` with a `Layer`; `main.ts` becomes `Layer.launch(DaemonLive)` on one
`ManagedRuntime`. The six existing tags keep their interfaces.

## 8. Tests

- **`update` unit tests**: signal in, model and commands out. The existing two-provider tests of `core/*` stay.
- **Domain tests** (`test/domain`, new): `DaemonTest`, a scripted fake pty, `TestClock`. A test advances the clock by
  an hour in a millisecond and asserts commands and wire frames. Every time rule of plan S5 gets one: warm every
  `WARM_MIN` up to `WARM_MAX_H`, only on an empty input field, no Enter in Ctrl+R search, `--agent` and named sessions,
  a `claude` started by hand, the skip reason, the log line after 3 misses; sleep and wake; idle exit; the busy line;
  redraw. They run on every push and close the gap of `t-warm-tab` on GitHub runners.
- **Scope test**: after `CloseTab` no fiber, timer, pty or screen of the tab exists (`Tab.timers` empty, the fake pty
  killed, the Scope closed), in every `life` state.
- **Golden scenarios and ported checks**: unchanged, green after each step on both runtimes.

## 9. Budget

No worse than +10 % against today's `next` on `GOLDEN_PERF=1` (20 MB of output: 1 030 ms; echo median 0.41 ms), start
within +10 % (173 ms on Electron-as-Node), bundle size reported. Measured at S6 and S9.

## 10. Order of the steps

As in the plan, with one change: **S7 before S6.** Moving the decisions into `update` (S7) only rearranges code that
the domain tests of S5 already pin down; the output path (S6) is the one step that can cost throughput, and it is
safer to change it last, when `Session` no longer exists and the pump is the only thing left in the runtime.

S3 layers and harness → S4 tab Scope and named timers → S5 time rules on `Clock` with domain tests → S7 `update`
takes over → S6 output path → S8 edges and errors.

## 11. Open points for the owner

1. **Attach behind the Screen adapter (§6)** instead of removing the xterm-callback exception altogether: xterm's write
   is asynchronous by design, so the exception cannot disappear, only be hidden in one adapter. Acceptable?
2. **`ScreenLooked` as a signal.** Today the rules read the screen synchronously while deciding. As a signal the
   decision is made one queue turn later on rows that may be a few milliseconds old. The busy line and the warm check
   already tolerate that (they are polled); if a scenario shows a difference, the rows are attached to the signal that
   triggered the look. Acceptable?
3. **Order S7 before S6 (§10).**
4. **Effect 4.2.0.** Done on 03.12 as its own commit, before S3: the new core is written against one version.
5. **Runtime `Schema` for incoming commands** stays out (lenient reader `core/command.ts`), as answered for plan 02;
   `Schema` at run time only for hook bodies and `sessions.json` (S8).
