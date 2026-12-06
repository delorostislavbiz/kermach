# Daemon core — design note (plan 03, step S2)

Status: **approved by the owner on 04.12.2026 with changes A–G** (`docs/answers-03-s2.md`); they are applied below and
marked `[A]`…`[G]`. Written against the code at `75603b1`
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

**Not built in plan 03: one `Model` value** (`docs/answers-03-s6b.md` §6). The records of the tabs are a map of
the daemon (`tabs`), but `clients`, the sleep limit (`sleepMin`) and "stopping" stay cells of the program, not
fields of one value that `update` returns: nothing of what a test or a window sees depends on it, and moving them
would touch every command of a client. They fall under the single-writer guard (§7a).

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
| `OutputSeen { sid, at }` **[C]** — *not built: every chunk is a message of its own, §6* | tab runtime: output activity (`outAt`, `dataAt` — used by sleep, warm and the Codex busy line), **coalesced**: at most one per tab per dispatcher turn, never one per chunk | fields written in `onData` |
| `ScreenLooked` (rows the rules asked for: busy line, input field) **[2]** | the interpreter, as the continuation of `LookScreen` in the **same dispatcher turn** — not a queue entry | read synchronously inside `Session` |
| `TimerFired { sid, name }` | tab runtime | `Tab` closure from `later()` |
| `Tick { what: 'sleep' \| 'warm' \| 'idle' }` | daemon schedules | `Look`, `Idle` |
| `SaveDue` | store | `Save` |
| `TreeKilled` | interpreter, result of a long command | callback |

**Not signals: `SnapshotTaken`, `ReadDone`** (`docs/answers-03-s6b.md` §2). The answers of `read`, of the snapshot
of `attach` and of the check of the Codex hook are written where their result comes, in the callback. For `attach`
that is required: the follower joins at one point of the write queue of the screen, and `data` after that point
goes through the interpreter. A reply with the snapshot that went through the inbox could reach the window after
`data` frames queued meanwhile — the window would draw output on a screen it has not received. `read` and the hook
check gain nothing from the inbox. The conditions, both under test (`test/domain/late-answers.test.mts`): a throw
there is a line in the journal and the daemon goes on (`read`, the hook check: «необработанная ошибка»; the
snapshot: the guard of the screen, t633, «снимок для подписки не отправлен»); they write to sockets only.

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
| `LookScreen { sid, what }` | the interpreter reads the xterm buffer synchronously and feeds `ScreenLooked` to `update` at once, before the next queued signal. Rule: a decision that **writes to the pty** because of screen content (warm text and Enter, held input on wake) uses rows read in that same turn |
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
 ├─ pump     NOT BUILT (§6, 05.12): output goes through the inbox and `update`. Was: pty output → Screen → subscribers
 └─ timers   FiberMap<TimerName>: StartTimer = FiberMap.run(name, sleep(after) then emit TimerFired);
             a second StartTimer with the same name replaces the first; CancelTimer = FiberMap.remove
```

Waking a sleeping tab closes nothing but the pty: the runtime swaps the `Pty` inside a child Scope and bumps the
generation, so late signals of the old process are dropped by `update`.

The daemon-level schedules (`Tick`) are fibers of the daemon Scope on `Clock`: sleep look every
`min(30 s, max(5 s, sleepMin/4))`, restarted when the setting changes; warm look every `WARM_LOOK_MS`; idle exit.

## 6. Output path and attach

**Decided on 05.12.2026 (`docs/answers-03-s6.md` §1): output goes through `update`, chunk by chunk.** `pty.onData`
posts the signal `PtyOutput` into the inbox of the daemon; the dispatcher gives it to `update`, and `update` returns
the commands: the chunk goes into the copy of the screen and from there to the subscribers, the answer to a terminal
request (DA1) goes to the process, and what the rules derive from the chunk follows in the same step. There is no
pump beside the dispatcher. (The first version of this section had one: `pty.onData → Screen.write → subscribers`,
with only derived facts as signals.)

Why:

- **Arrival order.** In legacy every callback runs to completion on one event loop: a hook, a command or a title that
  arrived before a chunk of output is already applied when `onData` runs. So the legacy order is the arrival order,
  and that is exactly the order of the inbox. A pump that writes at once would put a chunk ahead of signals that
  arrived earlier and still wait in the inbox — an order neither legacy nor `next` has ever had.
- **The speed is inside the budget without the pump** (report §19–21: 20 MB of output in about a second, the echo of
  a key in about 0.4 ms).
- So the coalesced `OutputSeen` of §3 is not needed: every chunk is a message of its own.

**The price, and how it is watched.** The single dispatcher is the one place the output of every tab passes through,
so one slow step (a look at the screen, a read of a journal) delays the output of all tabs. S9 measures it: the echo
median and p95 on one tab while four other tabs flood output, `next` against legacy, budget +10 % like the others. If
it fails the budget, that is reported — a pump is not built without a decision.

**The screen.** `attach`, `read` and the end of a tab need the one moment when the screen holds exactly what was
written before it: the callback of an empty xterm write (xterm parses asynchronously, ADR 0003). That fact lives
behind the adapter (`infra/Screen.ts`, S6 (1)); outside nobody knows about the callback:

- `subscribe(key, follower)` — at one point of the write queue the snapshot is given to the follower and the follower
  joins the subscribers: no chunk is in both, none is lost. Inside it is two passes of the write queue (`t465`) and
  the output held between them;
- `unsubscribe(key)`, `followers()`;
- `read(format, done, failed)` — the text of the screen at a point of the write queue.

**Order per client.** A client gets a tab's `data` and that tab's events in the order they happened: all output
before `exit`, and the chunk that held a title before the `state`/`updated` event derived from it. One path gives
this: the interpreter of the commands writes `data`, replies and events into the socket of the client in the order
`update` returned them; no `PubSub` and no forwarding fiber in between. Two golden scenarios pin it on legacy and on
`next` (`test/golden/scenarios/output-order.test.mts`): an output burst followed at once by exit → every `data`
frame before `exit`; a chunk holding a title → before its `state` event.

The subscription of a client that closed its connection is removed when the signal of the closed connection is
applied. **No loss, no limit:** terminal data is never dropped or slid; a client that does not read grows the memory
of the daemon, as in legacy — recorded in the divergence register as "kept".

Ordering kept by the single dispatcher fiber: (a) replies to one client come in the order of its commands; (b) an event
caused by a command is sent before the reply to that command where legacy does so (in the recorded conversation
`created` comes before the reply to `create`); the transcript test fixes the order for every request of the record;
(c) signals of different tabs are applied in arrival order — and now the chunks of output are among them.

The answers of the long commands (`read`, the snapshot of `attach`, the check of the Codex hook) are written when
their callback comes, not through the inbox (report §21.6, an open question).

## 7. Layers

```
DaemonLive = Dispatcher ← { PipeServer, HookServer, TabRuntimes, SessionStore, HookFiles, ProcessTree, Log, DaemonConfig, Clock }
DaemonTest = Dispatcher ← { fake PipeServer (in-memory clients), fake Pty factory, real headless Screen,
                            in-memory SessionStore, fake HookFiles, fake ProcessTree, Log to an array, TestClock }
```

Each service is a `Context.Service`; `DaemonLive` is a `Layer` of them. **One way to run [F]:** the entry point runs
the daemon program with `Effect.provide(DaemonLive)` under a single `Effect.runFork` and leaves the process when the
program ends — no `Layer.launch` (it never ends by itself, and the end of the daemon is part of the contract) and no
`ManagedRuntime` in the shipped code. Only the domain harness builds a `ManagedRuntime`, because a test has to reach
the `TestClock` from outside the program. Building a layer writes nothing to disk and takes no pipe: the program
does both in its own order (§7a). The six existing tags keep their interfaces.

## 7a. Start, shutdown and defects

**One writer, checked** (`docs/answers-03-s6b.md` §3). The records of the tabs, the map of them, the handles, the
lifetimes, the clients, `sleepMin` and "stopping" change only in a turn of the dispatcher. The daemon tells a
probe (`infra/Probe.ts`) about its collections and its turns; in the shipped daemon the probe does nothing, in the
tests a write outside a turn is the line «ДЕФЕКТ — запись вне хода диспетчера: …», and a test fails on it. There
is no exception: at the stop every tab is closed (`Kill`) in the turn of the stop, and only the kill of its tree
waits for its number in a fiber. A step of a tab that is over goes to the record its handle keeps, in a turn too.
The same probe reports the sizes of what the daemon keeps, so the tests see that nothing grows
(`test/domain/leaks.test.mts`).

**The dispatcher drains the inbox, woken by a microtask** (`docs/answers-03-r26.md` §3, `docs/answers-03-r27.md` §1).
The daemon runs on Effect's `MixedScheduler('sync')` (`infra/Scheduler.ts`, ADR 0003). The rule: the dispatcher is
woken by a microtask after the callback that put a signal into the inbox, applies every signal that is there, and
gives the event loop back when the inbox is empty (`Queue.take` suspends the fiber;
`Effect.forever(…, { disableYield: true })`). Effect's budget of operations (`maxOpsBeforeYield`) no longer gives the
event loop back: on this scheduler it is a microtask too.

Two measurements stand behind it. Report §26.1: `Effect.forever` without the option runs `yieldNow` after every step,
so the dispatcher applied one signal per turn of the event loop — with three tabs pouring output the inbox grew by
100–500 signals a second, a keystroke waited 1.4 s and then 11.4 s for its echo, and the private bytes went from
332 MB to 1354 MB. Report §27.4: with the default scheduler the dispatcher was woken by `setImmediate`, so the write
to the socket that a signal causes was one turn of the event loop late — the echo of a keystroke took 31–32 ms
against 21–23 ms in legacy while tabs poured into a window, all of it in the one hop from `sock.write` to the client.

What it changes besides the speed: a fiber forked from a turn (the snapshot of `attach`, the check of a folder, the
stop of a tree) runs in the same turn of the event loop, after the signals that were already in the inbox; a signal
is applied before the next callback of the platform can post one, so in the shipped daemon the inbox is empty
between callbacks. The order of the signals is the same.

**The failure mode this creates.** A fiber that loops without waiting for something from outside, or a signal whose
handling always posts another signal into the same drain, no longer makes a busy loop that still serves the pipe —
it hangs the daemon. Two checks guard against it. Every loop of Effect in `daemon/next` (`forever`, `repeat`,
`whileLoop`, `loop`, `iterate`, `schedule`) is listed in `test/unit/layers.test.mts` with what it waits on, and a new
loop fails the test until its wait is named. The harness of the domain tests counts the signals of one drain, and
more than 10 000 with no turn of the event loop between them is a defect line, which fails the test. No fiber runs
outside the scheduler: the fibers started from callbacks take the context of the program (`Effect.runForkWith`).

What pins the rest: `test/domain/inbox-turns.test.mts` (300 signals posted in one turn are applied within a few
turns, the probe sees 299 waiting, the drain limit); the length of the inbox, which the daemon tells its probe at
every signal and `test/golden/scenarios/inbox.test.mts` keeps under a limit in the real daemon (there the peak is
now 0, so the scenario has no lower bound: it checks that the probe wrote its file and that the window got the
output); and one journal line, at most once a minute, when more than 1000 signals wait (D-010) — a safety net that
should never fire. The inbox is not bounded: a bound means dropping output or pausing the pty, and legacy does
neither.

**The known cost of the single writer** (`docs/answers-03-r28.md` §3). A keystroke in a quiet tab is echoed 0.07 ms
later than in legacy (0.325 → 0.395 ms, report §28.5). The split by hop (report §28.6) shows where: socket →
`pty.write` is 0.03 ms in legacy and 0.10 ms in next, `onData` → `sock.write` is 0.00 ms and 0.02 ms — 0.09 ms
together. That is what one signal costs on its way through the inbox, `update` and the interpreter of commands,
twice per keystroke: the price of the single writer, not a defect. It is about 1/240 of a frame at 60 Hz. It is
not chased; if someone wants it back, it goes on the list of what comes after the cutover, next to the lazy
`Schema` of a hook body.

**Facts from outside are never refused** (`docs/answers-03-r24.md` §1). The life table (`core/life.ts`) may refuse a
decision of ours — a command, a timer, a rule. It cannot refuse a fact from outside: the exit of a process, the
number of a process, the end of a write. The process is gone whatever the table says. A fact that comes in a stage
where the model says it cannot come is a defect line (it shows a bug in the model) **and** is still applied (the
windows are told the truth). Today there is one such edge: `End` from an asleep tab with held input or from a tab
closed while asleep ends the tab and writes the line. A timer of ours is not a fact: `Rest` in `starting` is refused
and nothing moves. A future edge of this kind follows the same rule.

**Start** stays an explicit sequence inside the program, not in layers: the legacy pipe check → take the pipe → only
then what writes to disk (keep the previous sessions, the key file, the hook settings). A second daemon leaves
before it touches the files of the working one (domain test in S3).

**Shutdown [A]** is an explicit program started by `update` — on `ClientLine(shutdown)` (a window or the tray) and on
the idle `Tick` — through one command `Shutdown`. It keeps the order of the contract:

1. `phase` becomes `'stopping'`; close the pipe and the hook receiver first (a window that connects now must get
   "no daemon", not a closed channel in the middle of hello);
2. persist the descriptions *before* any kill (after the kills the tabs leave the list, the descriptions must stay
   for the restart);
3. for every tab: wait for its pid (t1013 — without the pid only the console is closed), with the existing limit,
   then kill its tree; a failure of one tab is a log line and does not stop the others;
4. end the client connections;
5. leave only after the tree kills ended, or after the overall cap (pid wait + pid check + tree kill + 1 s);
6. 0.5 s more, so that the answers reach the clients, then the program ends.

In `update`, `phase: 'stopping'` means: every command but `shutdown` is refused with `демон останавливается`; a
`DirChecked` or `PidReady` of a `create` in flight refuses instead of opening; `PidReady`/`PtyExited` are still
applied (the shutdown waits for them); nothing is persisted on exit of a tab; `Tick`s are ignored; a second
`shutdown` is a no-op. Closing the daemon Scope afterwards is a safety net, not the order (plan 02: do not rely on
finalizer order). The `Pty` release of a tab Scope waits for the pid with the same limit.

**Defects [B].** `update` is meant to be total, but a bug in it or in a command must not end the single dispatcher
fiber — the daemon would hang with every tab in it. Each signal is applied under a defect guard: the failure is
logged as `необработанная ошибка: …` (as legacy does after the start, t116), the previous model is kept, the
dispatcher goes on. Before the daemon serves (`host.serving()`) a failure is `упал: …` and exit with code 1 — also after the pipe is
taken, where legacy only writes a line (D-011). Domain test: an
injected throwing step, after which the daemon keeps answering.

**Timers have one source of truth [D].** `Tab.timers` in the model and the keys of the tab's `FiberMap` must agree:
`TimerFired` removes the name, `CancelTimer` removes it, and the domain harness asserts equality after every step.
Ownership (to be pinned by a domain test per timer in S4):

| Timer | Belongs to | Why |
|---|---|---|
| `busy-timer` | pty generation | watches the screen of the running agent; meaningless after the pty is gone |
| `jolt`, `jolt-back` | pty generation | a resize pair sent to the current pty |
| `warm-enter` | pty generation | writes Enter to the pty that got the warm text |
| `sleep-stuck` | tab | spans the swap: waits for the old process to leave while the tab falls asleep |
| `wake-input` | tab (started with the new generation) | delivers the input held while waking to the new pty |

Timers of a pty generation are cancelled when sleep/wake swaps the pty; timers of the tab end with its Scope.

## 8. Tests

- **`update` unit tests**: signal in, model and commands out. The existing two-provider tests of `core/*` stay.
- **Domain tests** (`test/domain`, new): `DaemonTest`, a scripted fake pty, `TestClock`. A test advances the clock by
  an hour in a millisecond and asserts commands and wire frames. Every time rule of plan S5 gets one: warm every
  `WARM_MIN` up to `WARM_MAX_H`, only on an empty input field, no Enter in Ctrl+R search, `--agent` and named sessions,
  a `claude` started by hand, the skip reason, the log line after 3 misses; sleep and wake; idle exit; the busy line;
  redraw. They run on every push and close the gap of `t-warm-tab` on GitHub runners.
- **Scope test**: after `CloseTab` no fiber, timer, pty or screen of the tab exists (`Tab.timers` empty, the fake pty
  killed, the Scope closed), in every `life` state.
- **xterm's own scheduling [E]:** the headless xterm parses writes on its own timers, which `TestClock` does not
  move. The test `Screen` has `settle()` (awaits the write callback of every screen); a domain test calls it after
  feeding output and before looking at anything derived from the screen.
- **Golden scenarios and ported checks**: unchanged, green after each step on both runtimes.

## 9. Budget

**Measured fairly [G]:** every number is the median of at least 5 runs on the same machine, on Effect 4.2.0, with
the spread reported; one run over budget is not a failure, a median over budget is.

No worse than +10 % against today's `next` on `GOLDEN_PERF=1` (20 MB of output: 1 030 ms; echo median 0.41 ms — both measured on 4.1.7, to be taken again on 4.2.0 before S6), start
within +10 % (173 ms on Electron-as-Node), bundle size reported. Measured at S6 and S9.

## 10. Order of the steps

As in the plan, with one change: **S7 before S6.** Moving the decisions into `update` (S7) only rearranges code that
the domain tests of S5 already pin down; the output path (S6) is the one step that can cost throughput, and it is
safer to change it last, when `Session` no longer exists and the pump is the only thing left in the runtime.

S3 layers and harness → S4 tab Scope and named timers → S5 time rules on `Clock` with domain tests → S7 `update`
takes over → S6 output path → S8 edges and errors.

## 11. Points for the owner — answered on 04.12.2026 (`docs/answers-03-s2.md`)

All five approved: 1 with the per-client order and the no-loss rule (§6), 2 with the same-turn look (§3, §4), 3–5 as
written. The text below is the original wording.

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
