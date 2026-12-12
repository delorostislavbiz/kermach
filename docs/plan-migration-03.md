# Plan: Migration 03 — an Effect-native daemon core, revised test gates, cutover in kermach-next

> **For the LLM executor.** This is your task and the **only plan to execute**. Read it fully before changing anything.
> Earlier plans (`plan-migration-01.md`, `-02.md`, `-02-corrected.md`) are history. Their ground rules still apply
> unless this plan changes them (§1). Read first: `docs/migration-02-report.md` (§12–13), `docs/adr/0003-effect-daemon.md`,
> `docs/daemon-effect-design.md`, `test/golden/README.md`, `docs/channel-next.md`.
> Work only on **`kermach-next`**. Use the repository's Effect skills (`skills-lock.json`) when writing Effect code.
> If this plan and the code disagree, the code wins: stop and report.

---

## 0. Why this plan exists

### 0.1 Where Migration 02 left us (verified 03.12.2026, commit `9c9e051`)

- Toolchain, CI, the `Kermach-Next` channel and the installer are done and work.
- `dist/daemon-next.cjs` behaves like the old daemon in every test we have (78 of 78 golden scenarios on Node and Electron-as-Node,
  11 of 11 ported checks that depend on the daemon file).
- **But the "Effect daemon" is a TypeScript port of the old code inside a thin Effect event loop:**

| Measure | Value |
|---|---|
| `domain/Session.ts` | 1,331 lines, 527 `this.` mutations, **0 `Effect.` calls** |
| `Context.Service` tags | 6, **no `Layer`** (services passed as plain values) |
| `Scope`, `Schedule`, `Stream`, `FiberMap`, `TestClock` | **0** |
| Effect `Schema` at runtime | 0 (`core/protocol.ts` is used by tests only) |
| Tab timers | hand-written `later()` / `drop()` with `cancelled` flags, cleared by `finish()` |

That port was the right first step: it produced a golden suite that is a written specification of the daemon. It does not yet
deliver what Effect was chosen for: resource lifetimes that can't leak, timers that can't fire for a dead tab, typed errors,
and **time-based behaviour testable without real time**.

### 0.2 Decisions of the project owner (03.12.2026)

| Topic | Decision |
|---|---|
| Legacy development | **Frozen.** `main` gets no feature work. |
| Users | Very few. Higher risk tolerance; the owner's daily use is the soak. |
| Goal | Rebuild Kermach's features on a robust base in this branch: TypeScript everywhere, Effect where it makes sense (§2), Effect UI for the frontend later. |
| Return to `main` | When the app's JS has been replaced: daemon (this plan), main process and CLI (Migration 04), UI on Effect UI (Migration 05). Until then `kermach-next` stays separate. |
| "10 runs in a row" | **Dropped** as a gate. Replaced by the flake policy (§4). |
| Architecture | Shaped by the domain **and** by Effect's strengths, not a method-by-method copy of the old code. The wire contract stays the specification (§3). |

### 0.3 Effect UI — context only, out of scope here

Effect UI (Elm architecture on Effect: Schemas for model and messages, pure `init`/`update`/`view`, side effects as
`Command`/`Subscription` data) was announced 26.11.2026 as a public preview, then moved into the Effect monorepo as `effect/ui`.
It is the planned UI framework (Migration 05). **Don't use it in the daemon.** Do use the same vocabulary in the daemon core
(Model, Message, `update`, commands as data), so the whole app speaks one architecture.

---

## 1. Ground rules (changes against plan 02)

Unchanged: commits on `kermach-next` only, small, `migration-03: <step> <what>`, English; new comments English, moved Russian comments
verbatim (replaced on 12.12.2026: every comment English, `CONTRIBUTING.md` «Comments»); Windows first; secrets never logged; process hygiene (kill by PID as a tree, never by image name, assert no leftovers);
third-party notices; never touch the stable Kermach (tests use isolated data dirs, pipes and the `next` channel).

Changed:

1. **Upstream sync (plan 02 §3) is suspended:** `main` is frozen. If the owner says a fix landed in `main`, port it with a scenario.
2. **Legacy bugs may be fixed in this branch** when the fix is small and covered by a test. Every fix and every intended behaviour
   change goes into `docs/divergence-register.md` (what, why, which test, commit). The old daemon file itself stays as it is (§3.3).
3. **Scope fence:** `daemon/next/`, `test/`, `build/`, `scripts/`, CI, docs; `daemon/client.js` for the switch; `renderer/theme.js` only
   for the `t1315` fix (§4). Main process, `bin/`, `plugins/`, `renderer/` otherwise belong to Migrations 04–05.
4. **Stop and ask** when: a wire contract (§3.1) would change; the design note (step S2) is ready; a step needs more than twice the
   effort it looked like; a soak finding needs a behaviour decision.

---

## 2. What "Effect where it makes sense" means here

| Concern | Use | Not |
|---|---|---|
| Lifetimes: a tab's pty, screen, child process tree, timers | `Scope`, `Effect.acquireRelease`, `FiberMap` | manual cleanup loops, `cancelled` flags |
| Time: cache warm, sleep, wake, idle exit, busy line, redraw | `Clock`, `Effect.sleep`, `Schedule`; tested with `TestClock` | `setTimeout`/`setInterval` outside adapters |
| Streams: pty output → screen → attached clients | `Stream`, `PubSub`, `Queue` | ad-hoc hold buffers |
| Wiring and test doubles | `Context.Service` + `Layer` (`DaemonLive`, `DaemonTest`) | services passed by hand |
| Boundaries: hook bodies, `sessions.json`, incoming commands | `Schema` decoding at runtime (lenient where the contract is lenient) | `JSON.parse` + field poking |
| Failures | `Data.TaggedError`; named ignore helpers for "closed/exited" cases | empty `catch {}` |
| Decisions: states, titles, warm and sleep rules, hook parsing, busy line | **plain pure TypeScript functions** (as `core/*` today) | wrapping pure logic in `Effect` |

Rule of thumb: pure logic stays plain; everything with a lifetime, a clock, I/O or concurrency goes through Effect.

---

## 3. Contracts and the specification

### 3.1 Wire contract — frozen (from plan 02 §2)

Protocol v1 (frames, `hello` with `v`/`key`/`role`, refusals, the 14 commands, the 7 events, unknown fields ignored, the lenient answers
recorded in `crooked.test` / `crooked-create.json`), pipe names per channel, env vars, hook receiver, `sessions.json` format,
`daemon.log` lines including `упал:`, `setEncoding`, tab environment override, idle exit ignoring `tray`, shutdown order.
Reason it still matters with few users: the app's main process and tray (still the old code until Migration 04) are the clients, and the
daemon outlives updates. Wire changes = protocol v2, a later plan.

### 3.2 Behaviour

The golden scenarios and ported checks are the specification of behaviour. A change of observable behaviour is allowed only as a
registered divergence (§1.2) with its scenario updated and marked `divergence: <id>`.

### 3.3 The old daemon as an oracle

At cutover (S10) the old daemon leaves the shipped app. Keep a frozen copy as a test fixture
(`test/fixtures/legacy-daemon/`, with its `daemon/` helper modules), used by: ported checks run on legacy, cross-version scenarios,
and "same as legacy" comparisons. It is never edited again.

---

## 4. Test gates (replace plan 02 §6 acceptance)

| Layer | What | When it runs |
|---|---|---|
| Pure core | unit tests of `core/*` (the existing two-provider tests stay) | every push |
| **Domain** (new) | the daemon core with `DaemonTest` layers: fake `Pty`, real headless `Screen`, **`TestClock`**. Hours of warm/sleep/idle in milliseconds | every push |
| Golden scenarios | real daemon process, real pty, real pipe, both runtimes | every push |
| Ported checks | on legacy (oracle) and on next | every push (`golden` job) |
| Smoke | app smoke both channels; install smoke incl. update over a running instance | every push / `release-win` |
| Repeat | golden scenarios twice in a row | **scheduled nightly job**, not a push gate |

**Flake policy.** A test that fails without a code change is either fixed or **quarantined**: listed in `test/quarantine.json` with the
reason, an owner note and one automatic retry. A quarantined test may not hide a new failure: the retry must pass. Anything flaky that
is not on the list counts as a real failure. No "N runs in a row" gates.

**Leftover guard.** After every test job, CI fails if any process started by the tests (daemon, electron, shell, fake agent) is still alive.

**`t1315-moved`.** With `main` frozen and this branch becoming the future `main`, fix the two lines in `renderer/theme.js`
(collect the `terminalus.*` keys first, then copy) as divergence `D-001`, with the hidden-window repro from report §7.1 turned into a test.
This removes the flake rather than quarantining it.

---

## 5. Target architecture of the daemon core

Direction, not a final design. Step S2 turns it into `docs/daemon-core-design.md` for the owner's approval.

```
                ┌──────────────────────── DaemonLive / DaemonTest (Layers) ────────────────────────┐
 clients ──► PipeServer ─┐                                                                          │
 hooks   ──► HookServer ─┤   Signal (tagged union)                                                  │
 tabs    ──► TabRuntime ─┼──► Dispatcher (one fiber, strict order) ──► update(Model, Signal) ──► [Model', Command[]]
 clock   ──► Schedules  ─┘                                                     │ pure, core/*        │
                                                                               ▼                     │
                                              Interpreter: runs Command[] in order ─────────────────┘
                                              (send/broadcast, write/resize pty, persist, log,
                                               start/cancel named timer, spawn/kill tab, …)
 TabRuntime per tab = Scope { Pty (acquireRelease → release sockets + kill tree), Screen,
                              output pump Stream → Screen → PubSub for attached clients,
                              FiberMap<timerName> on Clock }
```

- **Model** — plain immutable data: tabs (meta, agent state, `stateAt`, `unseen`, prompt/reply, sleep phase, warm bookkeeping, busy
  observation), clients (role, subscriptions), settings (sleep minutes etc.).
- **Signals** — everything that can happen: client line, client open/close, hook received, pty title/OSC 9/exit, pid ready, timer fired,
  screen observation (rows needed by busy line, input field, warm), settings change.
- **`update`** — pure; extends today's `core/agent-state.ts`, `codex-busy.ts`, `input-box.ts` to **all** decisions `Session` makes now.
  Unit-testable on its own.
- **Commands** — data returned by `update`, run by the interpreter in order. Long-running work (a timer, a spawn, a tree kill) is forked
  into the tab's Scope and reports back as a signal.
- **One dispatcher fiber** keeps the old daemon's strict ordering of replies and events (ADR 0003). Per-tab Scopes give resource
  safety; per-tab inboxes are not needed.
- **Hot path:** pty output goes pump → Screen → PubSub → attached clients without passing through `update`; only derived observations
  (title, OSC 9, rows the rules need) become signals. Attach = snapshot then follow, as one Screen operation (this replaces the
  "attach/read/finish stay in an xterm callback" exception of ADR 0003, or the design note explains why it can't).
- **Edges:** runtime `Schema` for hook bodies and `sessions.json` (unknown fields ignored, defaults for missing ones); incoming commands
  keep the lenient reader `core/command.ts`; answers and events validated by `core/protocol.ts` in tests.
- **Errors:** tagged errors inside; edges map them to the existing wire strings and log lines.

Effect version: check the latest 4.x at S0. If a newer minor is out (4.2 is reported to include `effect/ui` and to change where formerly
unstable modules live), upgrade as its own commit with green tests, following its migration notes. Rule: use only modules that the
version in use documents as stable.

---

## 6. Steps

Each step ends green on all push gates (§4) for `next` and for the legacy oracle where it applies. Push after each step.

**S0 — Housekeeping (no behaviour change).**
Consolidate the reports into one dated "current state" section (older sections marked historical); fix stale lines (ADR 0003 table,
the notices line in the status file); flake policy and `test/quarantine.json`; leftover guard in CI; nightly repeat job; remove "10 runs"
from all acceptance text; Effect version check (§5); `docs/divergence-register.md` created; `t1315` fix as `D-001`.

**S1 — Soak build of the current port (in parallel with S2–S9).**
Build `next-v1.0.9-2` with `release-win`: in channel `next` the Effect daemon is the **default**, `KERMACH_DAEMON_IMPL=legacy` switches back.
Install smoke asserts `daemon/claude-statusline.js` and `daemon/codex-hook.js` are installed. The owner uses it daily. Purpose: **validate
the specification**: every real-life problem becomes a golden scenario (green on legacy first) before it is fixed. Collect findings in
`docs/soak-log.md`. Measure daemon memory over the soak days (replaces the separate `t1752` hours run).

**S2 — Design note → STOP for approval.**
`docs/daemon-core-design.md`: Model fields, Signal and Command unions, which `Session` method maps to which part of `update` or of the
interpreter, the ordering guarantees the dispatcher keeps, the hot path, the attach operation, how each timer becomes a named fiber or a
`Schedule`, the Layer graph, the domain test harness, a perf budget (no worse than +10 % against today's `next` on the `perf` scenarios),
and the order of S3–S8 if it differs from below. Wait for the owner's OK.

**S3 — Layers and the domain test harness.**
Real `Layer` wiring (`DaemonLive`), a `DaemonTest` layer (fake `Pty`, headless `Screen`, in-memory store, `TestClock`), first domain tests
for existing behaviour. No behaviour change.

**S4 — Tab lifetime.**
`TabRuntime` with its own `Scope`; `Pty` as a scoped resource (release sockets + kill tree in the finalizer); named timers in a `FiberMap`
on `Clock`. Delete `later()`/`drop()`/`cancelled` flags and the timer loop in `finish()`. Closing a tab = closing its Scope.

**S5 — Time-based rules on `Clock`/`Schedule`, with domain tests.**
Cache warm (every `WARM_MIN`, up to `WARM_MAX_H`, empty input field only, no Enter in Ctrl+R search, `--agent` and named sessions, claude
started by hand in a shell tab, skip reason, log after 3 misses — the `t2029`/`t2031`/`t2039`/`t2046` cases), sleep and wake, idle exit,
busy line timing, redraw. These domain tests run in CI and close the gap of `t-warm-tab` (skipped on GitHub runners).

**S6 — Output path.**
Pump `Stream` → `Screen` → `PubSub`; attach as snapshot-then-follow; held input on wake as a queue. Perf scenarios within budget.

**S7 — `update` takes over `Session`.**
Move the remaining decisions of `Session` into pure `update`; `Session` as a mutable class disappears (tab state is data in the Model).

**S8 — Edges and errors.**
Runtime `Schema` for hook bodies and `sessions.json`; tagged errors; every empty `catch` becomes a named helper or a typed error, with the
same log lines as legacy.

**S9 — Measure.**
Start time, memory idle / 10 tabs, throughput and echo latency (`GOLDEN_PERF=1`), bundle size; against legacy and against the S1 port.
Memory over days from the soak.

**S10 — Cutover soak and cutover.**
Build `next-v1.0.9-3` with the new core as default; the owner uses it for a few days (same checklist as plan 02 §7.7: real Claude and
Codex tabs, close/reopen, reboot-resume, sleep/wake, an hour of warm, update over a running daemon, Stop All, stop from tray, side by side
with stable). Then: the old daemon leaves the shipped app; the frozen copy moves to `test/fixtures/legacy-daemon/` (§3.3);
`KERMACH_DAEMON_IMPL` is removed; ADR 0005 records the cutover.

**S11 — Docs.**
`docs/migration-03-report.md` + `.uk.md`, updated `architecture.md`, ADRs (0003 updated or superseded, 0005 cutover, 0006 test gates and
flake policy), divergence register complete, outline of Migration 04 (main process and `bin/` to TypeScript/Effect).

---

## 7. Definition of done (checked by script where possible)

Ticked in S11 on 12.12.2026, at `main` after the cutover (`f1cd630`; CI green on `bc777b0`, the last commit that
changed code), each with its evidence. Report sections are those of `docs/migration-03-report.md`.

- [x] `daemon/next` outside `infra/`: no `setTimeout`/`setInterval`, no `new Promise`, no empty `catch` (a script in CI counts them)
      — `test/unit/layers.test.mts` («outside infra/»: no timer of the platform, no promise made by hand, no empty
      catch; also nothing imports the file system and nothing touches xterm), on every push in `pnpm run test`.
- [x] No mutable `Session` class; tab state is data; `update` is pure and unit-tested
      — `Session` is gone since S7.9 (no `class Session` in `daemon/next`); a tab is `core/tab.ts`, the decisions are
      `core/update.ts`, tested in `test/unit/core/update.test.mts`; `core/` takes nothing from Effect but `Schema`
      (`test/unit/layers.test.mts`, «core/»). Report §16–§19.
- [x] Every tab owns a `Scope`; pty, screen, timers and the process tree end with it (domain test + golden scenario)
      — `domain/TabRuntime.ts`; domain: `test/domain/tab-runtime.test.mts` («what ends with the tab», «named timers of a
      tab») and `test/domain/leaks.test.mts`; golden: `test/golden/scenarios/lifecycle.test.mts` («kill removes the
      terminal with its grandchildren», «process exit with code …: the terminal leaves the list»).
- [x] `DaemonLive` / `DaemonTest` layers; domain tests on `TestClock` for every time-based rule in §6 S5
      — the harness `test/domain/harness.ts` (fake pty, real headless screen, in-memory store, test clock, the scheduler
      of the shipped daemon). Cache warm: `test/domain/warm.test.mts`; sleep and wake, the busy line (the Codex turn
      line), redraw: `test/domain/time-rules.test.mts`; idle exit: `test/domain/daemon.test.mts` («idle exit on the Effect clock»); the limits of a tab:
      `test/domain/life.test.mts`, `limits.test.mts`. Report §14–§15.
- [x] Runtime `Schema` at the hook and `sessions.json` edges; wire answers unchanged (crooked and transcript tests green)
      — `core/hook-body.ts`, `infra/SessionStore.ts`; `test/domain/hooks-crooked.test.mts`, `sessions-file.test.mts`;
      `test/golden/scenarios/crooked.test.mts`, `crooked-hooks.test.mts`, `transcript.test.mts` on both daemons. The one
      change at the hook edge is registered: D-008. Report §25.
- [x] All push gates green; quarantine list empty or each entry justified; leftover guard green
      — `ci` green on `bc777b0` (jobs `checks` and `golden`, the leftover guard the last step of each) and on pull
      request 10. `test/quarantine.json`: one ported check (`t1210-hooks/probe.js`) and one entry of `infrastructure`, each
      with its reason, note and date; no scenario. ADR 0006.
- [x] Perf within budget; memory over the soak days recorded — **with one exception**, the start and the bundle (below)
      — the `perf` scenarios against S1: the flood +6.6 %, the quiet echo +3.9 %, under +10 % (report §26); against
      legacy the echo with windows is 22.19 ms against 23.75 ms (§28.5). The start (+10 % against S1) and the bundle
      (+95 %) are outside the budget by the letter; the owners made them watch items with tripwires, start +40 ms
      against legacy and the bundle 1 MB (`docs/answers-03-r26.md` §1). At `688ff5d` (`-6`): the start +18.8 ms in Electron and
      +29.2 ms in Node against legacy (§28.5), the bundle 675 526 bytes; not measured again on `main`. Memory:
      `docs/soak-log.md`, «Memory of the daemon», 03.12–11.12.
- [x] S1 soak findings all turned into scenarios; cutover soak passed; old daemon only as a test fixture — **with one
      exception**, the once-lines still open (below)
      — the findings of `docs/soak-log.md`: the Inbox refusal is not a difference; the bundled `package.json` has
      `test/unit/bundle.test.mts` and the real names in `smoke-install`; the key of the channel has D-013 with
      `test/unit/infra/host-key.test.mts`, `test/domain/daemon.test.mts` and `test/golden/scenarios/start-fail.test.mts`.
      The verdict on the soak is of 11.12.2026 (ADR 0005), with the once-lines still open carried over to the 1.1.0 draft
      (below). `daemon/` holds no daemon any more; legacy is `test/fixtures/legacy-daemon/`.
- [x] Report EN + UK, ADRs, divergence register, architecture updated
      — `docs/migration-03-report.md` and `.uk.md` (§14 onward, moved on 12.12), ADR 0003 (superseded in part), 0005
      (the cutover), 0006 (complete, for the owners' acceptance), `docs/divergence-register.md` (D-001…D-013,
      complete), `docs/architecture.md` §1–§4 and §13–§14.

**Not met, carried over to Migration 04** (`docs/migration-04-outline.md`):

- the once-lines of the soak still open — real Codex tabs, the window closed and opened, sleep and wake, stop of the
  daemon from the tray, a Windows notification — are ticked on the 1.1.0 draft (`docs/answers-03-r38-39.md` §1). They
  gate 1.1.0, not this plan; what they find is work of 04;
- the start time and the bundle size, watch items of r26 §1, to be optimized after this plan;
- one value for the whole model (`docs/daemon-core-design.md` §2) is not built;
- the files of `daemon/` that stay JavaScript (`client.js`, `protocol.js`, `platform.js`, `own-root.js`, `secrets.js`,
  `claude-statusline.js`, `codex-hook.js`, `credits-tab.js`) — used by `main/`, `bin/` and the hooks of the agents (ADR 0005);
- the candidate of the register: the full stop of the window cannot stop a daemon that answers nobody;
- the quarantine entries, removed by their own notes.

---

## 8. After this plan (not to do now)

| Migration | Scope |
|---|---|
| 04 | Main process, tray and `bin/` to TypeScript; Effect for the daemon link, windows lifecycle, pollers (`agent-limits`, `codex-limits`), Telegram, updater, worktrees; typed IPC contracts |
| 05 | UI on Effect UI (Elm architecture): renderer pages and plugin windows; plugin API redesign; devtools for agents |
| — | Protocol v2 (sequence numbers, snapshot on reconnect), then return to `main` |
