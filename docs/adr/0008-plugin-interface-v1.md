# ADR 0008 — Plugin interface v1

Status: **Accepted, 14.12.2026** (`docs/answers-04-s10.md`, with items 7 and 11 of its §2 written in below, «The old
names»). Proposed 14.12.2026 in S12 of `docs/plan-migration-04.md`. The interface was made in S5 (#63, #66, #67, #69) and
its subscriptions finished in S6 (#74). Details: `docs/plugins-api.md` (for plugin authors), `contract/plugin.ts` (the
types), `docs/main-design.md` §8.

## Context

Up to 1.1.1 a plugin had no declared interface:

- the window part of a built-in plugin got `host.bridge`, the whole `window.kermach`: 24 lines of code, about 85 calls of
  its members, 12 groups of capabilities (the S1 inventory, `docs/main-inventory.md`);
- the preload carried namespaces for single plugins (`markdown`, `auto`, `browser`, …);
- plugins owned 105 IPC channels of their own (S1 inventory), many through wrappers of `ipcMain.handle`;
- `plugin.json` had no version, so nothing could tell an old plugin from one written for a changed interface.

User plugins (`%APPDATA%\Kermach\plugins`) already ran in a Web Worker and never had `host.bridge`.

## Decision

- **v1 is the plugin interface of 1.1.1, typed and frozen.** `contract/plugin.ts` publishes the window part
  (`kermachPlugin((host) => …)`, the `UserHost`), the main part (`(ctx) => ({ handle, stop })`, the `MainCtx`), the events,
  and the Worker message protocol of user plugins, which is unchanged. `docs/plugins-api.md` explains it. Adding an
  optional field is not a change of v1; a change that breaks a v1 plugin is v2, with a new `apiVersion` and its own types.
- **`"apiVersion": 1` in `plugin.json`.** Missing or the number `1` loads the plugin as v1. Any other value (`2`, the string
  `"1"`, `null`, …) skips it with one journal line, and none of its code runs (D-026). All 14 built-in plugins carry the
  field.
- **`host.bridge` is deleted.** Built-in plugins get named capabilities, `host.caps`: links, settings, clipboard, projects,
  tabs (close without a question), agents, project, window. A built-in tag also gets `kermachPluginCore((core) => …)`,
  called at load whether the plugin is on or not, with the same `caps` and `call`. `test/unit/plugins-no-bridge.test.mts`
  holds it.
- **Channels owned by plugins move behind `plugin:call` and `plugin:event`.** A plugin's command is a call to its own
  main part's `handle`; the command's name is the full old channel name, so the sender check's refusal lines stay as they
  were. The preload keeps only the generic `plugin.call` and `plugin.on`. The plugins' own windows (automations, tasks,
  dashboard, the snapshot editor) have their own preloads, on the same two channels and the shared chrome channels
  `pluginWin:look`, `pluginWin:dict`, `pluginWin:win` (D-027).
- **`plugin:call` is served from the start of the app** (D-025), because the Projects window calls core parts before any
  project window is open.
- **What is not in v1:** capabilities and permissions for user plugins; `BuiltInHost`, `Caps` and `CoreHook`, which
  describe the built-in host and change with the program; a plugin that reaches past its host, for example by requiring
  files of the program.

## Why not

- **Keep `host.bridge` as a documented exception for built-in plugins:** it contradicts "no `window.kermach` outside the
  adapter", which Migration 05 needs, and it ties the preload to single plugins.
- **Type the 105 plugin channels in the contract:** they would be typed twice, once in `contract/` and again when they
  moved behind `plugin:call`. S5 went before S6 for this reason.
- **A version only when v2 comes:** a plugin written before the field would then be indistinguishable from a broken one.
  Missing means 1, so every plugin of 1.1.1 keeps loading.

## Consequences

- A plugin written for 1.1.1 still loads: the fixture `test/fixtures/plugins-pre04/` and its smoke `run-plugins-pre04`.
- A sender sees the changes recorded in the register:
  - sends that became invokes answer `null` (D-018);
  - crooked calls from the Projects window now get an answer instead of Electron's rejection (D-025);
  - the plugin windows' chrome is three channels (D-027).
- Three events that sent no payload now send `payload: undefined`, because the frozen `PluginEvent` requires the key. The
  pages read `m.payload`, so they see the same (#74).
- Built-in plugins still require main's modules by path (`dist/main/…`). This is outside v1, and it is what keeps main
  from being one bundle (ADR 0007).

## The old names

Items 7 and 11 of `docs/migration-04-report.md`, «For the owners' decision», decided in `docs/answers-04-s10.md` §2:

- **`terminalusPlugin` is part of v1, deprecated** (item 7). It works as long as v1 does and may go only with
  `apiVersion` 2. `contract/plugin.ts` types it as `TerminalusPlugin`, marked `@deprecated`; `docs/plugins-api.md` says
  "deprecated, works in v1".
- **The Worker messages are renamed** (item 11): `WorkerToPlugin` is now `WindowToWorker` (the window's messages to the
  Worker) and `PluginToWorker` is now `WorkerToWindow` (the Worker's messages to the window), with their key lists
  `WINDOW_TO_WORKER` and `WORKER_TO_WINDOW`. The old names stay as `@deprecated` aliases of the same types and lists, so
  code written against them still compiles; the compiler and `test/unit/plugin-contract.test.mts` hold that.
