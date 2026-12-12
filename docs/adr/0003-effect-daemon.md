# ADR 0003 — The daemon on Effect

Status: accepted as a direction; **superseded in part by ADR 0005** (the cutover, 11.12.2026): there is no second entry
point and no switch any more. The Effect daemon is the only daemon of the app, and the legacy file is a frozen copy for
the tests (`test/fixtures/legacy-daemon/`). The rest of this record — Effect 4, the pure core, services with fakes, a
Scope per tab — stands, with the updates below. Design: `docs/daemon-effect-design.md`, then `docs/daemon-core-design.md`.
Plan: `docs/plan-migration-02-corrected.md`, §7, then `docs/plan-migration-03.md`.

## Context

`daemon/daemon.js` is one file of about 2 560 lines: a class per terminal that owns the pty, the screen copy, the
timers, the agent state and the hook handling, and module-level state around it. Its failure modes are of one kind: a
callback changes the state in the middle of another change (races between the exit of a process, a timer and a command
of a window), an error is swallowed by an empty `catch`, a resource (a pty, a timer, a child tree) outlives its owner.
None of these can be tested without a real terminal.

## Decision

Rewrite the daemon in TypeScript on **Effect 4** (stable modules only, one version), as a second entry point
(`daemon/next/main.ts` → `dist/daemon-next.cjs`) beside the legacy one. The legacy file is not changed. Which daemon
starts is a switch; the cutover happens only inside `kermach-next`, after the gates of ADR 0002 and a manual soak.

The intended shape:

- **pure core** — parsers, the rules of agent states, the arguments of a pty: no clock, no I/O, unit-tested against
  the legacy code;
- **services with fakes** — the pty, the screen, the process tree, the sessions file, the settings, the log;
- **one inbox per session**, a Scope per session, so that everything that changes a session goes through one place and
  everything a session owns is released with it;
- typed errors (`Data.TaggedError`), no empty catches, one runtime, explicit shutdown.

## State on 03.12.2026

The **behaviour** is ported: every scenario and ported check of ADR 0002 is green on `next`. The **shape** is partly there:

| Part | State |
|---|---|
| One runtime, one `Effect.runFork`, explicit `shutdown` | done |
| Commands, hooks, timers of sleep and warm, terminal exit as signals in one queue of the daemon | done |
| Pure core: hook parsers, input field, tab environment, pty arguments, meta merge, cursor keeping, title and state rules, **agent-state reducer** | done, unit-tested on two sources |
| Services with fakes: `Log`, `ProcessTree`, `SessionStore`, `DaemonConfig` | done; they are passed as plain values, not yet provided as Effect layers |
| Services `Pty`, `Screen` | done since 02.12: `infra/Pty.ts` is the only file that touches node-pty, `infra/Screen.ts` the only one that builds an xterm terminal |
| Protocol schemas (Effect `Schema`) | done since 03.12 for what the daemon sends (`core/protocol.ts`, used by tests only); what it receives is read leniently by `core/command.ts` |
| `Session` as an actor with one inbox and its own Scope | partly: everything that changes a tab goes through one queue of the daemon (see the update below); `Session` is still the legacy class ported method by method and has no Scope of its own — plan 03 replaces it |
| "No empty catches" | not met: `catch {}` with a comment, ported as they were |

## Why the port came before the shape

A scenario cannot tell a rewrite that changed the behaviour from one that only changed the shape. Porting method by
method kept every step comparable with the legacy daemon and green. Now the net exists (ADR 0002), and the shape can be
changed under it one part at a time.

## Consequences

- (Written before the update below; since 02.12 the output, the title, OSC 9 and the timers go through the queue.)
  Until `Session` has one inbox, the class of races named in the context is still possible in `next`. The
  order of events is not the same as in the legacy daemon: there everything ran in Node callbacks, here a part goes
  through the queue and a part does not. Whether that makes races more or less likely was not measured.
- The bundle is one file (`dist/daemon-next.cjs`, 326 kB) with Effect inside; `node-pty` and xterm are loaded at
  run time. Effect is listed in `THIRD-PARTY-NOTICES.txt`.
- The group kill outside Windows is written and unit-tested with fakes, but has never run on a real system.
- Two daemons live in the tree until the cutover; a fix of behaviour has to go into both, with a scenario.

## Update, 02.12.2026 (night): one inbox for everything that changes a tab

The plan (7.3) asks for an inbox per `Session`. What is built is one inbox for the daemon, shared by all tabs: the same
queue that already carried client commands. Everything that changes a tab from outside a command now comes into it as a
`Tab` signal — pty output and exit, the ready pid, the title, OSC 9, the scroll of the alternate screen, every timer.

Why one queue and not one per tab: the legacy daemon applies commands strictly in the order they arrive, and a client
sees an event and the answer to its command in a constant order. A fiber per tab would have to keep that order across
tabs and against the list of sessions (`create`, `list`, `kill`, shutdown); one queue keeps it for free. The cost: a tab
with heavy output delays signals of the other tabs — as it did in the legacy daemon, which is one Node thread.

What is checked when a signal is applied, not when it came: "is this still the pty of the tab" (a tab can be woken with
a new process while a signal of the old one waits) and "was this timer dropped".

Kept out of the inbox on purpose: the callbacks of an empty xterm write in `attach`, `read` and `finish`. They run at
the one moment when the screen holds exactly what was written before them. A snapshot taken later, from a signal,
could already hold output that xterm parsed in the same pass after the callback — and the same output would also be in
the held list of the subscriber: it would reach the window twice. So the snapshot is taken and the held output is sent
inside the callback, as in the legacy daemon. Unit tests fix this: output that comes while the snapshot is made is
neither lost nor sent twice. Measured after the change (one run, 02.12): 20 MB of output
reach a client in 970 ms against 927 ms in the legacy daemon; one typed character comes back in 0.39 ms (median)
against 0.32 ms. The slice was written under unit tests of `Session` on a fake terminal process and then run in a real
daemon: 75 of 75 scenarios on Node and on Electron-as-Node.

## Update, 05.12.2026: a tab is data and one pure function (plan 03 S7)

`Session` is gone. A tab is an immutable record (`core/tab.ts`). Everything it decides is `update(tab, msg, env)` in
`core/update.ts`: it returns the new record and a list of commands. `openTab` in `domain/Tab.ts` holds the current
record and runs the commands — the one interpreter. What is not data (the process and its generations, the copy of
the screen, the subscribers) is `domain/TabShell.ts`; the timers belong to the Scope of the tab
(`domain/TabRuntime.ts`).

Where this is not what the decision above says: there is still one inbox for the daemon, not one per tab; a command
with a continuation (`Feed`, `WakeUp`, `LookBusy`, the outcome of `SpawnWake`) goes back to `update` in the same
turn, not through the inbox; the callbacks of an empty xterm write stay out of the inbox for the reason given above,
now inside `TabShell` and `infra/Screen.ts`. Details: `docs/migration-03-report.md` §16–§19.

## Update, 06.12.2026: the scheduler of the daemon

The daemon runs on Effect's `MixedScheduler('sync')` (`daemon/next/infra/Scheduler.ts`), given to the program in
`main.ts` and to the harness of the domain tests, one value for both. A woken fiber runs in a microtask after the
callback that woke it, not in a `setImmediate` a turn of the event loop later.

Why: the split of the echo by hop (`docs/migration-03-report.md` §27.4, `scripts/perf-hops.cjs`). With tabs pouring
into a window the echo of a keystroke took 31–32 ms against 21–23 ms in legacy, and the whole difference was in one
hop — from `sock.write` to the client reading the frame, 10.9–11.8 ms against 1.3–2.2 ms: the dispatcher was woken
one turn of the event loop after the signal came, so the write waited for the next phase of input and output. The
length of the write queue of the socket and the CPU profiles were the same in both daemons.

The rule (design note §7a): the dispatcher is woken by a microtask after the callback that posted the signal, drains
the inbox, and gives the event loop back when the inbox is empty. The budget of operations of Effect does not give
the loop back any more. So a loop that waits for nothing, or a signal whose handling posts another one into the same
drain, hangs the daemon instead of making a busy loop: every loop of Effect in `daemon/next` is listed with what it
waits on (`test/unit/layers.test.mts`), the harness limits one drain to 10 000 signals, and the fibers started from
callbacks run with the services of the program (`Effect.runForkWith`), so no fiber is on the default scheduler.
