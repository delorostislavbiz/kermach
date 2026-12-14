# Migration 05 — an outline, as input for the owners

> **Not a plan.** Written by the executor in S12 of `docs/plan-migration-04.md`, 14.12.2026, on `main` after #77. The
> owners write `plan-migration-05.md`. Built from plan 04 §0.2 and §8, `docs/notes-migration-04-05.md` §4–§6, and what
> Migration 04 left. Where it proposes something, it says so.

## 0. Before 05 starts

Migration 04 is not finished. These steps are open, and 05 should not start before them:

- S10, the measure against `docs/migration-04-baseline.md`, with the start after a reboot (files not in the disk cache);
- S11, the soak of the draft of 1.2.0 on the owner's live app, with the once-lines carried from Migration 03, and the
  publication of 1.2.0;
- the owners' answers to «For the owners' decision» in `docs/migration-04-report.md` (items 1–17), and the acceptance of
  ADR 0007 and ADR 0008.

## 1. Decided already (plan 04 §0.2, 13.12.2026)

- **Hidden terminal tabs keep streaming.** A hidden tab keeps receiving `term:data`, as it does today
  (`docs/architecture.md` §6). Pause-and-resume comes only with daemon protocol v2, and only if measured CPU asks for it.
  05 must keep this behaviour in the new terminal island: no pause on hide, no replay on show.
- **The UI goes onto Effect UI,** with renderer pages and plugin windows behind one adapter typed from `contract/`
  (plan 04 §8).
- **The transport is decided by a measured spike** at the start of 05 (plan 04 §3.1, §8).

## 2. Scope (from plan 04 §8 and notes §4)

| Part | What | Where it stands after 04 |
|---|---|---|
| The one-day CSP check | a blank Effect UI mount built by Vite, under `kermach-app://` with the production CSP: module scripts load, no `unsafe-eval`, no Node built-ins, `connect-src 'none'` kept (notes §4.1) | not started |
| The transport spike | an `RpcServer`/`RpcClient` protocol over a `MessagePort` bound to its `WebContents`, the sender check kept, `UiRpc` on one vertical (`term:list` with `term:changed`), measured against today's IPC; adopted only if it is not slower and is simpler than the adapter | `effect/rpc` 4.2.1 has no `MessagePort` protocol (design §1); the contract uses only `Rpc.make`, `RpcGroup` and `Schema`, so it can be served either way |
| The renderer | `renderer/next/` in strict TypeScript, built by Vite; screens replaced one by one behind a feature flag, the legacy page as the fallback until parity (notes §4.2) | `renderer/*.js` unchanged by 04, apart from what S5 needed |
| One adapter | the only door to `window.kermach`: services per domain, typed from the six `RpcGroup`s; tagged errors | `contract/bridge.ts` types `window.kermach` today (`KermachBridge`); errors are still inside the success unions (design §1.3) |
| The terminal island | xterm in a `Mount`; the output split by tab once in the adapter; no fixed batching delay; snapshot then follow on attach; hidden tabs keep streaming (section 1) | `term:data` is a raw typed event (`contract/data-plane.ts`) |
| Plugins in the new shell | the slots stay imperative islands; `host.pages.addButton`/`removeButton` become messages into the shell's model (notes §4.4) | v1 is frozen (ADR 0008); `host.bridge` is gone, and `git grep` finds no call of `window.kermach` in `plugins/` (14.12.2026) |

Two items of 04 wait for 05:

- `settings:schemes` and `settings:version` become async (design §1.6);
- errors move into the `error` channel of `Rpc.make`, once the renderer adapter is the only reader of `window.kermach`
  (design §1.3).

## 3. Left over from Migration 04

The owners' answers of 14.12 (`docs/answers-04-s10.md`) moved most of these into 04 («04-finish», on `main` before 05
starts). What is done, and what is left for 05, with the pull requests:

1. **The limit providers' `fetch` and `https.get` go through the `Http` adapter,** and `ps()` of `telegram.ts` through
   `Processes`. Done in 04 (part B, item 7; #87).
2. **`main/ipc/terminals.ts`: the wire and the handlers are split.** Done in 04 (part B, item 3; #86): the file is only the
   wire, and the bodies are in `main/terminals/handlers.ts`.
3. **Ports for the launch spec.** Done in 04 (part B, item 4; #86): `main/terminals/launch-spec.ts` gets `LaunchPorts`, and
   `test/unit/launch-spec.test.mts` names it.
4. **The lint warnings of converted code:** 62 new warnings since the type-aware lint sees the old code (`no-empty`,
   `restrict-template-expressions`, `no-floating-promises`, …), left to keep the code text unchanged (#76). Each fix that
   changes behaviour, for example an empty catch that starts to log, is a D-entry. Left for 05, as the owners said.
5. **Electron in application modules → adapters.** Done in 04 (part B, item 14; #93): settings, projects, notify, attention,
   tasks-badge and sound take Electron through ports, and both lists (`debt` of `test/unit/main-electron.ts`, `IN_PLACE`
   of `test/unit/main-layers.test.mts`) are empty.
6. **The D-021 fix.** The owners decided: not in 04, with 05 (report item 8). Write `legacy-storage.done` only when a later
   launch reports that it sees the mark; its red-first case needs about 150 runs. The carry-over has shipped since `v1.0.7`,
   so only an update from 1.0.6 or older can lose it, but the wider finding stays: under load a launch's `localStorage` can
   be cut off from the disk. 05 decides where the UI keeps its settings, and if it is still `localStorage`, the fix comes
   with it. The new renderer relies on the same carry-over.
7. **`main/paths.js` to TypeScript.** Done in 04 (part B, item 1; #96, option 2): `main/paths.ts`, and the stale-build check
   in `build/stale-build.cjs`.
8. **The copy-poll race of the Projects window** (`syncCopies`). Fixed in 04 as D-028 (#82): the poll skips the copies in
   `copying`.
9. **The plan 04 §7 items:**
   - a test that closes and reopens a window and counts the listeners (design §1.8): done (#95, `test/smoke/listeners.cjs`);
   - a script that counts timers and hand-made promises in main's Effect modules: done (#84,
     `scripts/check-effect-hygiene.cjs`); whether it also counts `.catch(() => {})` and `on('error', () => {})` is the
     owners' to say (report item 20);
   - TestClock tests for the plugin lifecycles: done for the bridge as it is (#91). `PluginLifecycles` of design §4.3
     itself was never built (report item 19);
   - the Russian comments of `main/hang-watch.ts` stay open until the owners choose (report item 18).
10. **Rule 1 and `notify.ts`, and `killTree` of `api-key.ts`** (report items 21 and 22), if the owners want them.

## 4. Go / no-go for 05 (from notes §4.5, brought up to date)

- Strict CSP with no `unsafe-eval` and no Node built-ins.
- Terminal throughput and echo latency at least as good as today.
- No lost data.
- Memory stable over a long session.
- No `window.kermach` outside the adapter. `host.bridge` is already gone, so no exception is needed.
- Every subscription is removed on window close.
- Built-in and user plugins work, the pre-04 fixture among them.
- The installer builds with the renderer bundle.
- The preview risk is contained: a pinned `effect`, a feature flag, the legacy fallback until parity.

The transcript oracle of 04 (`test/transcripts/`) records main's IPC and can serve as the check that the new renderer
calls main the same way. This is a proposal: the sessions drive the pages through their bridges, so a new renderer needs
its own driver.

## 5. After 05 (plan 04 §8)

- **Main Architecture Evolution:** main moved, domain by domain, into the folders of `docs/main-architecture.md` §3, where it
  pays.
- **Daemon protocol v2:** sequence numbers, a snapshot on reconnect. Pause-and-resume for hidden tabs only if 05's numbers
  ask for it.
- The i18n of strings; capabilities and permissions for user plugins; the plugins' own code in TypeScript; the merge of
  the `macos` line.
- **`PluginLifecycles` with deadlines** (design §4.3; report item 19, `docs/answers-04-s11.md` §3). The bridge is plain in
  04 and the lifecycles are not on Effect scopes. Two cases are known and stay until this is built:
  - a factory that throws after it started timers leaves them running until the quit;
  - a `handle` that never answers waits for ever, as in 1.1.1.
- **`"type": "module"` in `package.json`: not now** (`docs/answers-04-s11.md` §4, question 1). It would change what every
  `.js` file means: 145 of 177 tracked `.js` files are CommonJS (the plugins, 54 ported golden checks, the frozen legacy
  daemon fixtures), and main is built as CommonJS `.js`. The staged `package.json` goes into the installed app, and the
  `update-stop.js` of every later installer requires `daemon/client.js` and `protocol.js` from it; in a module package
  those requires fail, and the stop before an update loses the daemon's graceful shutdown. It buys nothing today. The time
  is when no CommonJS `.js` is left:
  - the plugins' own code is TypeScript;
  - main is built as ESM;
  - the ported checks are `.cjs` or `.mts`;
  - the legacy fixture has its own `package.json`;
  - decision 13's compatibility files are gone from the installed path.
- **Tests in TypeScript run by Node itself** (`docs/answers-04-s11.md` §4, question 2). The rule from 14.12: a new test is
  `.mts` wherever it runs under Node or vitest, and a `.cjs` harness is converted only when it is rewritten for another
  reason. After 05:
  - the transcripts and smoke harnesses become `.mts`, in the same step that makes the journals English and re-records
    the oracle (report item 18), with `erasableSyntaxOnly` in their `tsconfig`, because Node strips only erasable syntax;
    for the parts that run inside the app, check Electron's Node first;
  - the ported golden checks are converted or retired the next time the daemon's tests are rewritten.

  Not before 05: the harnesses are the safety net of 04 and 05 (the recorder pins even a comment's hash), and the ported
  checks are worth what they are because they are the old checks unchanged.
