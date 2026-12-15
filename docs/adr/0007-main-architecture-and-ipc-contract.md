# ADR 0007 — The architecture of main and the IPC contract

Status: **Accepted, 14.12.2026** (`docs/answers-04-s10.md`, with the owners' decisions of its §2 that concern main
written in below: items 4, 10, 13, 14 and 15, and the note on decision 13). Proposed 14.12.2026 in S12 of
`docs/plan-migration-04.md`, on `main` after #77. Items 7 and 11 of that §2 are the plugin interface's: ADR 0008. S11
(the soak of 1.2.0) is still open. Details: `docs/main-design.md` (the design, with the owners' answers in `docs/answers-04-s2.md`),
`docs/main-architecture.md` (the target), `docs/s4-build.md`, `docs/s7-core.md`, `docs/migration-04-report.md`.

## Context

Up to 1.1.1, main was 61 JavaScript files, about 15,600 lines, started from the source tree with no build, and with a
recorded baseline of 313 type errors. Pages and main talked over 133 `ipcMain` handlers that nothing described: a
handler read its arguments as it liked, and 11 of the 23 preload subscriptions could not be removed. Timers, retries and
the daemon link were hand-written promise chains. Main also had no frozen copy to compare against, as the daemon had.

## Decision

### The oracle first

What main does at its edges was recorded on 1.1.1 before any main code moved (S3): IPC, the daemon commands, the files of
the data folder and the edges of the machine through test doubles, in eight scripted sessions. The replay compares a
run with those baselines by meaning, with the normalizations listed in design §7.5. Every intended difference is an
entry of `docs/divergence-register.md` (D-015 on) with records in `test/transcripts/divergences.json` that are red
without the entry. Since #74 the replay also decodes every recorded call of a main-owned channel with the contract.

### Main is TypeScript, built file by file

- Every module of main is strict TypeScript in place (`main/x.ts`), built to `dist/main/x.js` with `vp pack`, one output
  file per source file (S4, S8). `package.json` `main` is `dist/main/main.js`; the preload is `dist/main/preload.cjs`.
- **Not one bundle `dist/main.cjs`, as the plan wrote.** Plugins and `bin/` require main's modules by path, so one bundle
  would load a second copy of modules that hold state (design §3.1). Their requires point at `dist/main/` instead.
- **Effect for main is one file, `dist/effect-main.cjs`**, not `effect` from `node_modules` (design §3.4). It loads in about
  19 ms, against about 514 ms for `require('effect')` (`docs/s7-core.md`). The owners accepted it on that measurement
  (item 4).
- The order of start-up is kept and tested on the build (`test/unit/main-entry.test.mts`): the sync wrappers of
  hang-watch first, and the `--automation`, `--automation-batch` and `--tray` branches load no module of the app.
- `main/paths.js` was the one JavaScript file left, because the loaders that check for a stale build require it before
  any build. The owners chose option 2 (item 15), and 04 part B carried it out (part B of `docs/answers-04-s10.md` §3):
  `staleBuild` is in `build/stale-build.cjs`, the rest is `main/paths.ts`, and the baseline project `main` has left
  `scripts/typecheck.cjs`.

### MainRuntime and DaemonLink

- **One `ManagedRuntime`, `main/runtime.ts`.** It is made before `app.whenReady()`, so the daemon link connects while
  Electron gets ready. This is allowed only because nothing in its layers imports Electron; a service that needs Electron
  is acquired after `ready`. It closes in two phases: the pollers in `will-quit`, the rest last in `quit`. No
  `NodeRuntime.runMain`.
- Plain callers keep plain facades. A facade finds its service through one host cell in `main/main-clock.ts`. Without a
  host (the CLI, `--automation`, tests) the same layer runs on a small runtime of its own.
- **`DaemonLink`** (`main/daemon-link-core.ts`, `daemon-wire.ts`, the facade) has the D-014 wait, the t1220 hello retry,
  reconnect and `term:lost`, with typed errors that keep today's texts. The wire protocol with the daemon is frozen at v1.
- **Two wire clients exist** (decision 13): `daemon/client.js` and `daemon/protocol.js` stay unchanged, because the tray,
  the CLI, plugins and the stop script of every installed version load them. A test runs both clients on one socket.
  They stay hand-written JavaScript in 04, not generated bundles; building them from TypeScript, and a self-contained
  `update-stop.js`, come after Migration 05 (the owners' note on decision 13).
- **A fiber that fails writes its line** (item 10, D-029): MainRuntime's runner, its pollers and app-scope resources, the
  hang watch's tick and the link's fibers write one journal line with the cause; the start-critical ones (the link's
  start, `start()`, the first window) then go to Electron's uncaught handler. An interruption writes nothing.
- Effect is used where code has a lifetime: the daemon link, the limits polls, Telegram's poll, the updater over an
  `ElectronNet` service, the worktree retry, exec-worker, hang-watch, and the `Processes` and `Http` adapters. The rest is
  plain TypeScript.

### The IPC contract

- **`contract/` describes every main-owned channel:** six `RpcGroup`s (projects 30, terminals 22, settings 14, plugins 3,
  windows 10, app 14: 93 channels), the event channels in `contract/events.ts`, the raw data plane in
  `contract/data-plane.ts`, and the preload's member table in `contract/bridge.ts`. Only `Rpc.make`, `RpcGroup.make`,
  `rpc.annotate` and `Schema` are used, because `effect/rpc` is unstable at 4.2.1.
- **One adapter, `main/ipc/adapter.ts`, is the only module that registers on `ipcMain`**, in `main/` and in `plugins/`
  (`test/unit/ipc-only-adapter.test.mts`). The smoke asserts that all 93 channels are registered. One call goes:
  1. **authorize** first: the sender check, and the project taken from the sender's window, never from the payload. *The
     plan wrote "decode, authorize".* A foreign page must get the refusal and its journal line, not a decode error (D-016);
  2. **check the payload in report mode:** a misfit writes one journal line without any value, and the handler gets the
     arguments as they came (D-017). Refusing a bad payload would be a change of behaviour. The schemas load 1.5 s after
     the first call with a payload, out of the way of the start; the earlier calls are checked from a queue;
  3. the handler;
  4. the answer goes back **as it is, not encoded by the schema.** The replay checks the answers against the schemas
     instead, which keeps the schema walk off the hot path.
- **Events are typed event channels, not `stream: true` operations,** sent through one `emit()`. A stream would add
  subscribe and cancel messages to the wire, in a migration that does not change the transport. `term:changed` stays a
  coarse signal, and `term:lost` stays owned by main.
- **The data plane is raw:** `term:data`, `term:write` and `term:resize` have plain types, no schema per chunk, and are
  registered through `serveRaw()`.
- **The preload is typed from the contract** (`main/preload.ts`, `satisfies KermachBridge`) and uses it for types only, so
  no `Schema` code runs in the sandboxed preload. Every subscription returns an unsubscribe.
- **The transport is not changed:** Electron IPC with today's sender check. Whether Effect RPC over a `MessagePort`
  replaces it is the first spike of Migration 05.

### Boundaries inside main

- A handler is an adapter: authorize, check the payload, one call into the application, answer (plan §3.4, in the order
  above).
- Application code does not import Electron. `test/unit/main-electron.ts` lists every module that may, with its kind (entry,
  window, ipc, adapter, debt, types) and reason, and `test/unit/main-layers.test.mts` holds the rule. Both lists only shrink.
- `terminals.js` is split along the boundaries of design §2 into `main/terminals/*` (launch spec, service, agent task,
  dispatch, tab view, conversations, Codex install, state), the IPC part `main/ipc/terminals.ts` and the tab store
  `main/tabs.ts`, with the algorithms unchanged.
- **Conversion in place, not the target layout.** S8 converts files where they are. The folders of
  `docs/main-architecture.md` §3 (`windows/`, `adapters/node/`, `daemon-link/`, one `ipc/` file per group) are the
  direction for "Main Architecture Evolution" after Migration 05.

- **The plugin bridge stays plain.** `PluginLifecycles` of design §4.3 (one Scope per plugin instance, with deadlines) is not
  built in 04: `main/plugin-bridge.ts` has no timers of its own and the plugins keep theirs. It is on the list for after 05
  (`docs/plan-migration-05-outline.md` §5; item 19 of `docs/answers-04-s11.md` §3).

## Why not

- **One bundle for main:** two copies of stateful modules, as above. It becomes possible only when built-in plugins reach
  main through their `ctx` and capabilities alone (`docs/main-architecture.md` §6).
- **Effect RPC's server and client in 04:** `effect/rpc` is unstable, there is no `MessagePort` protocol at the tag, and the
  renderer that would use `UiRpc` is Migration 05's.
- **Validating and refusing payloads:** today's handlers are lenient and some pass on fields that a decoded value would
  strip (`onExcessProperty` has no "keep"). Refusal would change what pages see.
- **Moving every module into the target folders in 04:** it would mix the risk of the move with the risk of the
  conversion, without the oracle telling them apart.

## Consequences

- A new channel or event must be added to `contract/` first: a handler or an `emit` without an entry fails the type check
  and the channel-set test.
- The contract's answers are proved by the transcripts, not at run time. A handler can answer outside its schema in the
  product; the replay is where it turns red.
- Lines of D-017 written in the first seconds of a launch come up to 1.5 s late (`docs/migration-04-report.md`, «For the
  owners' decision», item 13). The owners accepted it: the call itself is not delayed.
- Debts left by S12, finished in 04 itself as part B («04-finish») of `docs/answers-04-s10.md` §3, on `main` before 05
  starts; part B does not stop the tag `v1.2.0`:
  - Electron in three application modules (settings, projects, notify) and in three `IN_PLACE` modules (attention,
    tasks-badge, sound), behind adapters, so that both lists are empty (item 14: the plan's rule was "boundaries
    wherever the code is converted");
  - the wire and the handlers of `main/ipc/terminals.ts`, which still share closures;
  - the ports of the launch spec;
  - the providers' own `fetch` and `https.get`, and `ps()` of `telegram.js`, past the adapters;
  - `main/paths.js` (option 2, above; done in 04 part B: `main/paths.ts` and `build/stale-build.cjs`).
- Left for Migration 05 (`docs/plan-migration-05-outline.md` §3): the lint warnings of converted code, and D-021.
- Left for after 05: two wire clients until `daemon/client.js` is generated or retired.
- Migration 05 builds the renderer's adapter from the same `RpcGroup`s.
