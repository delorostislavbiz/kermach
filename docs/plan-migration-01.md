# Plan: Migration 01 — TypeScript toolchain, golden tests, daemon on Effect (proof of concept)

> **For the LLM executor.** This document is your task. Read it fully before you change anything.
> Work only on the branch **`kermach-next`** (already exists, local and `origin`). Never commit to `main`.
> When this plan and the code disagree, the code's current behaviour wins; stop and report the discrepancy.
> Reference docs (written by a human reviewer, may lag the code): `docs/architecture.md`,
> `docs/daemon-effect-design.md`.

---

## 0. What we are doing and why

**Kermach** is a Windows Electron app that hosts CLI coding agents (Claude Code, Codex, …) in terminals.
Three process types matter here:

- **daemon** (`daemon/daemon.js`, started as `ELECTRON_RUN_AS_NODE=1 Kermach.exe daemon/daemon.js`)
  owns all PTYs (node-pty), survives windows closing, talks JSON-lines over a named pipe (protocol v1, `daemon/protocol.js`),
  and receives agent hooks over HTTP on 127.0.0.1;
- **main process** (`main/`) — windows, IPC, the only daemon client (`daemon/client.js`, `main/daemon-link.js`);
- **renderers** (`renderer/`, `plugins/*/window.js`) — vanilla DOM + xterm.js.

The code is ~72k lines of plain CommonJS with `// @ts-check` + JSDoc, no build, no tests in the repo,
no TS config. Most of it is AI-written.

**Long-term direction** (NOT all in this plan):
1. TypeScript everywhere, typechecked in CI.
2. Effect 4 for the back end (daemon, then main process): typed errors, scoped resources, schedules, Schema-validated contracts.
3. UI framework decision (Solid 2 vs Foldkit) — **later, separate plan. Do not touch renderer or plugin UI code.**

**This plan (Migration 01)** proves the approach on the smallest self-contained piece, the daemon:

| Phase | Goal | Changes runtime behaviour? |
|---|---|---|
| 1 | TypeScript/build/test toolchain in the repo | No |
| 2 | Golden (black-box) tests of the current daemon | No |
| 3 | New daemon implementation on Effect behind a switch, passing the same golden tests | No by default (legacy daemon stays the default) |
| 4 | Docs, metrics, handoff report | No |

Success = the Effect daemon passes the full golden suite on Windows, can be selected by an env switch,
and the legacy daemon remains the default and untouched.

---

## 1. Ground rules (apply to every phase)

1. **Branch and commits.** Work on `kermach-next`. Small commits, one logical step each, message format:
   `migration-01: <phase>.<step> <what>` (English is fine; the maintainer's own commits are in Ukrainian — don't rewrite history).
   Push after each green step.
2. **No behaviour change** to the shipped app unless a step says so. If you find a bug, **write it down in the
   report (§6), do not fix it** in this plan.
3. **Respect the codebase conventions.**
   - Code comments are in **Russian**, with ticket references (`t1013`, `d427`). Keep existing comments verbatim when
     moving code; write new comments in Russian in the same terse style. Keep ticket refs next to the logic they explain.
   - 2-space indent, LF (`.editorconfig`, `.gitattributes` already in place).
   - **No mass reformatting** of files you don't otherwise change. Formatter/linter apply to new and converted files only.
4. **Scope fence.** Do not modify `renderer/`, `plugins/`, `main/` (except the one daemon-selection switch in Phase 3 and
   `package.json`-level wiring), `bin/`, the xterm/node-pty dependency versions, or user data formats.
5. **Windows first.** Every test must run on Windows 10/11 x64. Keep existing macOS branches in `platform.js` etc.
   (there is an `origin/macos` branch — don't break or delete mac code paths).
6. **Secrets.** Never log or print the pipe key (`daemon.key`), the hook token, API keys. Existing rule (t33): even
   64 hex chars in `daemon.log` is a failure. Test fixtures use fake keys.
7. **Third-party notices.** Every new runtime dependency that ships in the app → add its license to
   `THIRD-PARTY-NOTICES.txt` (dev-only tools don't ship, no entry needed).
8. **Stop and ask the human** when: a compatibility contract (§2) would have to change; a dependency version
   doesn't exist or is incompatible; a golden scenario is non-deterministic after reasonable effort; you need the
   installer/release scripts (they are not in the repo); any step would touch more than its stated files.

---

## 2. Compatibility contracts — must not break

The daemon **outlives app updates**: a silent update (`/S`) replaces files while the old daemon keeps running
(commit c6a4134). So at any moment an old daemon may serve a new main process and vice versa, and a new daemon
may read `sessions.json` written by an old one. Therefore these are frozen:

- **Protocol v1** (`daemon/protocol.js`): JSON per line; request `{id, cmd, …}`, reply `{id, ok, …}` / `{id, ok:false, error}`,
  events `{ev, …}`; first request `hello` with `v` and `key`; refusal strings `'version'`, `'key'`, `'сначала hello'`;
  all 14 commands (`attach create detach kill list read resize runs seen shutdown sleep update write codexHook`) and
  7 events (`data created updated state hook seen exit`) with their current fields. Extra unknown fields must be ignored.
- **Pipe names** incl. the legacy `terminalus-<user>` fallback; `daemon.key` file location; macOS socket paths.
- **Env vars** `KERMACH_*` with `TERMINALUS_*` fallback (`platform.envOf`), incl. test hooks `KERMACH_DATA`, `KERMACH_PIPE`,
  `KERMACH_IDLE_MS`, `KERMACH_SLEEP_MIN`, `KERMACH_WARM_MIN`, `KERMACH_WARM_MAX_H`.
- **Hook receiver**: `POST /hook/claude|codex`, headers `X-Kermach-Token`/`X-Terminalus-Token` and `X-Kermach-Tab`/`X-Terminalus-Tab`,
  1 MB body cap, 5 s timeout, `hooks-settings.json` content and location.
- **Files**: `sessions.json` format (read and write), `logs/daemon.log` location and rotation.
- **The `упал: …` line** in `daemon.log`: main shows it to the user when the daemon fails to start (t1456). Early logging
  must happen before loading native modules (`need()` — installers 1.0.0/1.0.1 shipped without `node_modules`).
- **Launch**: main starts the daemon via `daemon/client.js` (`spawnDaemon`) with `ELECTRON_RUN_AS_NODE=1`; the daemon is a
  single per-user instance; exits after `IDLE_MS` with no terminals and no clients.
- **Shutdown order** (see comments in `shutdown()`, t1013/t72): pipe closed first, descriptions persisted before kill,
  terminate only after pidReady, exit only after taskkill finished, overall time cap.

---

## 3. Phase 1 — Toolchain

### Target versions (verify at execution time with `npm view <pkg> version`; use the latest of the stated line)

| Tool | Version line | Notes |
|---|---|---|
| TypeScript | `typescript@^7.0.2` | Native (Go) compiler, `tsc` entry point. If a tool needs the old TS JS API, add `@typescript/typescript6` side by side; don't downgrade. |
| Vite+ | `vite-plus@^1` (latest 1.x; 1.6.x as of 2026-11-21) | There is **no Vite+ 2** yet. Gives `vp check` (Oxlint + Oxfmt + typecheck), `vp test` (Vitest), `vp pack` (tsdown). Requires Node ≥ 22.18 for tooling. |
| Effect | `effect@^4` (latest 4.x) | Stable LTS line since 2026-09-30. Install in Phase 3 only. **Only stable modules** — no `effect/unstable/*` (HTTP, RPC, etc. are unstable in v4). Any `@effect/*` package must share the exact same version. |
| Electron | ask the maintainer which version ships today | Latest stable is 45.x (45.3.3 as of 2026-11-14). Add as exact-pinned `devDependency` equal to **the shipped version** first; an Electron upgrade is a separate, later commit with its own verification. |
| `@electron/rebuild` | latest | node-pty is native and must be built for Electron's ABI. |
| `@types/node` | major matching Electron's Node (24.x) | |

### Steps

**1.1 `package.json`** — add `devDependencies` above (except Effect), `engines`, and scripts:
`start` (electron .), `rebuild` (electron-rebuild for node-pty), `typecheck`, `check` (vp check), `test` (vp test),
`test:golden`, `build:daemon`. Keep `dependencies` unchanged. Commit `package-lock.json`.

**1.2 TypeScript configuration** — project references, one per area:
- `tsconfig.base.json`: `strict`, `module`/`moduleResolution` suitable for Node CJS output, `target` ES2023+, `noEmit` for checking.
- `daemon/tsconfig.json`: `allowJs` + `checkJs` on the existing JS. **Goal: zero errors**, fixing only JSDoc/types, never logic.
- `main/`, `bin/`: `allowJs` + `checkJs`, errors allowed for now; record the count as a baseline in the report.
- `renderer/`, `plugins/`: excluded in this plan.
- Root `tsconfig.json` referencing them; `npm run typecheck` = `tsc -b`.

**1.3 Lint/format** via `vite.config.ts` (Vite+). Apply to `daemon/next/**`, `test/**` and config files only. Existing files ignored.
Lint rule `no-empty` (empty `catch {}`) as **warning**, not error.

**1.4 Build for the daemon** (used in Phase 3): `vp pack` (tsdown) → `dist/daemon-next.cjs`, platform node, format CJS,
target Electron's Node, **externals: `node-pty`, `@xterm/headless`, `@xterm/addon-serialize`, `electron`**, source maps on.
`dist/` gitignored.

**1.5 CI** — GitHub Actions on `windows-latest`: checkout, setup Node (or `voidzero-dev/setup-vp`), `npm ci`, rebuild,
`typecheck`, `check`, `test`, `test:golden`. Runs on pushes to `kermach-next`.

**1.6 Developer docs** — short "Development" section in `README.md`, **in Ukrainian** like the rest of the README:
install, rebuild, start, typecheck, test.

**Acceptance:** fresh clone on Windows → `npm ci && npm run rebuild && npm start` launches the app exactly as before;
`npm run typecheck` passes for `daemon/`; VS Code resolves `require('electron')`; CI green; zero runtime file changed
except JSDoc fixes in `daemon/*.js`.

---

## 4. Phase 2 — Golden tests for the current daemon

Black-box tests that talk to a real daemon process over the real pipe and hook port. They are the safety net for
Phase 3, so they test **observable behaviour**, not internals. Location: `test/golden/`.

**2.1 Isolated daemon launcher** (`test/golden/harness.ts`):
- temp data dir via `KERMACH_DATA`, unique pipe via `KERMACH_PIPE` (both already supported for checks),
  short `KERMACH_IDLE_MS`, fractional `KERMACH_SLEEP_MIN` / `KERMACH_WARM_MIN` for timing scenarios;
- run with **the Electron binary in Node mode** (`ELECTRON_RUN_AS_NODE=1`), because node-pty is built for Electron's ABI;
- parameter `impl: 'legacy' | 'next'` → `daemon/daemon.js` or `dist/daemon-next.cjs`;
- reads `daemon.key` from the temp dir, connects, performs `hello`; collects all frames with timestamps; always kills
  the daemon and its tree in teardown (no leaked processes between tests — assert it).

**2.2 Fake agent** (`test/golden/fake-agent.js`): a Node script used as the terminal program (`file`) instead of claude.
Driven by a JSON scenario: print text, set title (OSC 0/2), emit OSC 9, echo stdin, wait, POST hooks to the daemon's
hook port using the token and tab key from its env (same as the real hook programs), spawn a grandchild (for tree kill),
exit with a given code.

**2.3 Transcript format**: JSONL `{dir: 'c2d'|'d2c'|'hook', msg}`; normalize volatile values (sid, pid, timestamps, ports,
paths, keys) to placeholders. Compare **semantically**: per-terminal event order and fields; terminal content via the
`read` command's text, not raw `data` chunking. Baselines recorded against `legacy` are committed.

**2.4 Scenarios** (minimum):
- handshake: ok, wrong version, wrong key, command before hello, malformed JSON line ignored;
- create shell/fake agent, write, read, resize, list, update meta, two clients see the same terminal;
- attach/detach and snapshot on attach;
- state detection: title-based, OSC 9, hooks `UserPromptSubmit→working`, `PermissionRequest→waiting`, `Stop→done`,
  `StopFailure→error`, `Notification` with `permission_prompt` vs `idle_prompt`; hook with wrong token rejected (403);
- `prompt`/`reply` fields with secret masking (fake secrets in input);
- `unseen` set on done, cleared by `seen` and by new turn;
- exit code 0 → `exited`, non-zero → `error`; `kill` removes the whole process tree incl. grandchild;
- persistence: `sessions.json` written; restart daemon → descriptions available as today;
- sleep after threshold and wake on input (Claude-kind fake), cache-warm tick (warm meta);
- idle exit; `shutdown` command order observable effects (pipe refuses, file written, processes gone).

**2.5 Existing checks**: the code refers to "проверки" and `spikes\` that are not in the repo. Ask the maintainer for them;
port useful ones into this suite.

**Acceptance:** `npm run test:golden` (impl=legacy) passes **10 runs in a row** on Windows locally and in CI;
each test < 30 s; no leaked processes; baselines committed.

---

## 5. Phase 3 — Daemon on Effect (proof of concept)

Design reference: `docs/daemon-effect-design.md` (layers: pure core → adapters → domain → edges; session as actor).

**Placement:** new code in `daemon/next/` (TypeScript), built to `dist/daemon-next.cjs`.
**The legacy `daemon/daemon.js` is not modified.** Shared modules `daemon/protocol.js`, `platform.js`, `client.js`,
`secrets.js`, `own-root.js` are used by main and `bin/` — leave them as they are; the new daemon may import them or port
them (duplication is acceptable during the PoC; note it in the report).

**Selection switch:** in `daemon/client.js` `spawnDaemon`, env `KERMACH_DAEMON_IMPL=next` launches `dist/daemon-next.cjs`;
anything else → legacy. This is the **only** change outside `daemon/next/`, `test/`, config. Default stays legacy.

**Steps** (each ends with golden suite green for `legacy`, and for `next` from 3.4 on):

- **3.1 Pure core, no Effect**: protocol schemas (Effect `Schema` may be introduced here), agent-state reducer
  (from `setState`/`titleState`/`busyState`/`onHook`/`TITLE_RULES`/`HOOK_STATE`), hook payload parsers
  (`permOf`, `talkOf`, `askOf`), secret masking. Unit tests (`vp test`) with recorded titles/screens/hook bodies.
- **3.2 Adapters as Effect services** with test fakes: `Pty` (node-pty; spawn is a scoped resource whose finalizer
  releases sockets and kills the tree), `Screen` (@xterm/headless + serialize), `ProcessTree` (taskkill + own-root check,
  batched), `SessionStore` (sessions.json, debounced, same format), `DaemonConfig`, `Logger` (same file and line format,
  early `упал:` handling).
- **3.3 Domain**: `EventBus`, `SessionRegistry` (one child Scope per session), `Session` actor (single inbox for output,
  input, hooks, titles, ticks, exit), Sleep/Warm/Idle policies as scoped fibers.
- **3.4 Edges and lifecycle**: `PipeServer` (protocol v1 exactly; decode failures → `{ok:false, error:'bad request'}`
  only where legacy would also not crash — check against golden results), `HookReceiver` on `node:http` wrapped in Effect
  (not `effect/unstable/http`), `AgentIntegration` (hooks-settings.json, Codex hook args/trust), explicit `shutdown` program
  preserving the order in §2, entry via Effect's Node runtime.
- **3.5 Cross-version checks**: legacy main/client.js ↔ next daemon (that is the normal case after a silent update);
  next daemon reading a `sessions.json` written by legacy and vice versa.
- **3.6 Manual soak** (human-assisted, write a checklist in the report): real Claude Code and Codex tabs, close/reopen
  window, reboot-resume, sleep/wake, update over running daemon, Stop All.
- **3.7 Metrics vs legacy**: daemon cold start time, RSS idle and with 10 terminals, CPU idle, bundle size.

**Rules for Effect code:** stable modules only; one Effect version; typed errors with `Data.TaggedError`; no empty catches —
either a typed error or explicit logged ignore; no `Effect.runPromise` scattered inside — one runtime at the entry point.

**Acceptance:** golden suite passes for `impl=next` 10/10 on Windows; cross-version checks pass; legacy unchanged;
metrics recorded; soak checklist done by the human with no blocker.

---

## 6. Phase 4 — Docs and handoff

- `docs/migration-01-report.md`: what was done per step, typecheck baselines, golden scenario list, metrics table,
  **bugs found but not fixed** (with file:line and reproduction), duplications to resolve, open questions.
- Update `docs/architecture.md` sections that changed (toolchain, tests, daemon switch).
- Short ADRs in `docs/adr/`: 0001 TypeScript 7 + Vite+; 0002 golden tests as migration gate; 0003 Effect in daemon.
- Proposed next plan outline (Migration 02: cutover of daemon default + removal of legacy; main process to TS/Effect).

---

## 7. Open questions for the maintainer (ask before or during Phase 1)

1. Which Electron version does the current release ship, and how are the installer/`Kermach-Setup.exe` built
   (scripts are not in the repo)? Will `dist/` need to be included in packaging?
2. Where are the existing checks ("проверки", `spikes\`)? Can they be added to the repo?
3. Is macOS a real target now (`origin/macos` branch)? Should CI add a macOS job?
4. Is a later protocol v2 (sequence numbers + snapshot on reconnect) acceptable, or must v1 stay forever?
5. Preferred language for new docs and commit messages (Ukrainian / Russian / English)?

## 8. Deliverables checklist

- [ ] Toolchain committed; app runs unchanged; CI green on Windows
- [ ] `daemon/` typechecks with zero errors (JSDoc-only fixes)
- [ ] Golden suite + fake agent + committed baselines, 10/10 green on legacy
- [ ] `daemon/next/` Effect implementation, `KERMACH_DAEMON_IMPL=next` switch, 10/10 green
- [ ] Cross-version checks, metrics, soak checklist
- [ ] Report, ADRs, updated architecture doc
