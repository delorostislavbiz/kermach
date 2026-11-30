# Plan: Migration 02 — kermach-next: pnpm + Vite+ + TS 7 toolchain, Windows installer CI/CD, golden tests, daemon on Effect

> **For the LLM executor.** This document is your task. Read it fully before changing anything.
> It **supersedes `plan-migration-01.md`** (kept for history). Section 0.2 lists what changed and why.
> Work only on the branch **`kermach-next`** (local and `origin`). Never commit to `main`; never merge `kermach-next` into `main`.
> When this plan and the code disagree, the code's current behaviour wins: stop and report the discrepancy.
> Reference docs (may lag the code): `docs/architecture.md`, `docs/daemon-effect-design.md`,
> maintainer's answer `docs/ВІДПОВІДЬ-товаришу-демон-3011_v3.md` (Ukrainian; summarized in 0.2).

---

## 0. Context

### 0.1 What Kermach is

Windows Electron app (macOS build exists on a separate branch) that hosts CLI coding agents (Claude Code, Codex, …) in terminals.

- **daemon** (`daemon/daemon.js`, ~2.55k lines; `daemon/` ~3.9k) — started as `ELECTRON_RUN_AS_NODE=1 Kermach.exe daemon/daemon.js`,
  owns all PTYs (node-pty), survives windows closing, JSON-lines over a named pipe (protocol v1, `daemon/protocol.js`),
  receives agent hooks over HTTP on 127.0.0.1.
- **Daemon clients:** the main process (`main/`, via `daemon/client.js` / `main/daemon-link.js`) **and, since 22.11,
  the tray process `Kermach.exe --tray`** (`hello` with `role: 'tray'`).
- **renderers** (`renderer/`, `plugins/*/window.js`) — vanilla DOM + xterm.js. **Out of scope.**

The maintainer develops in a **private repo ("terminalus")**: code lives in `src/`, plus `build/` (NSIS installer scripts) and
`spikes/` (~757 black-box checks run by `spikes/gate/run.js`). The public repo (`main`) is a copy of `src/` only.
`kermach-next` already contains the maintainer's code as of 30.11.2026 (`main` @ `a22099c`, merged in `852e53c`).

### 0.2 Decisions (what changed since plan 01)

| Topic | Plan 01 | Now | Why / source |
|---|---|---|---|
| Nature of the branch | Careful side-by-side, no build | **Standalone experimental branch with its own build system and installer.** `main` and the maintainer's release pipeline are not affected. | Owner of this plan |
| Package manager | npm | **pnpm 11.x with `nodeLinker: hoisted`** | Owner's decision. Maintainer chose npm because his installer copies `node_modules` as-is and checks direct paths; `hoisted` gives a flat, real-directory `node_modules`, and this branch builds its own installer and verifies that layout in CI (Phase 2). Orca and T3 Code also use pnpm with Electron. |
| Electron | ask | **44.5.1 pinned** (what ships). Upgrade = separate later step. | Maintainer, answer §1 |
| Daemon clients | "only main" | main **and tray** (`role: 'tray'`, not counted for idle exit) | Maintainer |
| Tests | write from scratch | **Port selected private checks (`spikes`) that serve the golden suite**, not all 757 | Owner; maintainer will hand over daemon checks |
| Installer | out of scope | **CI/CD builds `Kermach-Setup.exe` with NSIS** from this branch | Owner |
| Daemon cutover | never in this plan | Allowed **inside `kermach-next`** after all gates pass (Phase 4.8) | Owner ("all-in") |
| Comments | Russian | **New comments in English, short.** Existing Russian comments copied verbatim when code moves. | Maintainer, answer §5 |
| README | Ukrainian section | `README.md` **English**, `README-uk.md` Ukrainian copy; "Development" section in both | Maintainer |
| Docs, commits | open | **English**. Phase 5 report also gets a **Ukrainian copy** (the maintainer reads it). | Maintainer |
| Protocol | v1 | v1 only; v2 later, separate plan | Maintainer |
| macOS | keep paths | Keep mac code paths and socket paths; no macOS CI job yet | Maintainer |

### 0.3 Phases

| # | Goal | Result |
|---|---|---|
| 1 | Toolchain: pnpm (hoisted), Vite+, TypeScript 7, project scripts | App runs from the branch exactly as before |
| 2 | CI/CD: checks on every push; Windows installer `Kermach-Next-Setup.exe` built with NSIS | Downloadable installer artifact, smoke-tested in CI |
| 3 | Golden tests of the current daemon, built on ported `spikes` | Gate that any daemon implementation must pass |
| 4 | Daemon rewritten on Effect 4, behind a switch, then default in this branch | Effect daemon passes golden + cross-version + soak |
| 5 | Docs, metrics, report | Report (EN + UK), ADRs |

Phases 2 and 3 can run in parallel after Phase 1. Phase 4 needs Phase 3.

---

## 1. Ground rules

1. **Branch and commits.** `kermach-next` only. Small commits, one logical step each. Message: `migration-02: <phase>.<step> <what>` (English).
   Push after each green step. Merges from `main` follow §3.
2. **No behaviour change in the legacy code paths** unless a step says so. Bugs found in the legacy code: record in the
   report (§8) and tell the maintainer; do not fix here (he fixes in `main`, it arrives via §3).
3. **Conventions.** New comments: English, short. When moving or copying existing code, keep its Russian comments and
   ticket refs (`t1013`, `d427`) **verbatim** next to the logic they explain. 2-space indent, LF (`.editorconfig`,
   `.gitattributes`). No mass reformatting: formatter and linter run on new and converted files only.
4. **Scope fence.** Don't touch `renderer/`, `plugins/`, `bin/`, xterm and node-pty versions, user data formats.
   `main/` only where a step says so (daemon switch, channel identity in 2.3).
5. **Windows first.** Tests run on Windows 10/11 x64. Keep macOS branches in `platform.js` and socket paths.
6. **Secrets.** Never log or print `daemon.key`, the hook token, API keys, signing secrets. Even 64 hex chars in a log is a failure (t33).
7. **Process hygiene** (rules from the maintainer's checks, they exist for real incidents):
   kill only processes you started, by PID and **as a tree** (`taskkill /T /F /PID <pid>`); **never by image name**
   (`/IM`, `Stop-Process -Name`) — the developer's own agents run under the same names. After each test assert that no
   electron/node/cmd/pwsh children of the test are left.
8. **Private material.** `build/` scripts and selected `spikes` come from the private repo. Port **only the files this plan
   lists**, and only after the maintainer confirms they may become public (open question 1). Keep their original comments.
9. **Third-party notices.** Any new dependency that ships inside the installer → license in `THIRD-PARTY-NOTICES.txt`.
10. **Stop and ask the human** when: a §2 contract would have to change; a version doesn't exist or is incompatible;
    a golden scenario stays flaky after reasonable effort; a step needs files outside its stated scope;
    anything would install, overwrite or stop the developer's **real** Kermach (see 2.3).

---

## 2. Compatibility contracts (frozen)

The daemon **outlives app updates**: a silent update (`/S`) replaces files while the old daemon keeps running (installer exits
with code 4 if processes are busy; `/S /CLOSEAPP` stops them). So an old daemon can serve a new main process, and a new daemon
can read files written by an old one.

- **Protocol v1**: JSON per line; request `{id, cmd, …}`, reply `{id, ok, …}` / `{id, ok:false, error}`, events `{ev, …}`;
  first request `hello` with `v`, `key`, optional `role` (`client` default, `tray`) and `name`; refusals `'version'`, `'key'`,
  `'сначала hello'`; commands `attach create detach kill list read resize runs seen shutdown sleep update write codexHook`
  (+ `hello`); events `data created updated state hook seen exit`, with current fields. Unknown fields ignored.
- **Idle exit**: daemon exits after `IDLE_MS` when there are no terminals and **no clients other than `tray`**.
- **Pipe names** incl. legacy `terminalus-<user>` fallback; `daemon.key` location; macOS socket paths.
- **Env vars** `KERMACH_*` with `TERMINALUS_*` fallback (`platform.envOf`): `KERMACH_DATA`, `KERMACH_PIPE`, `KERMACH_IDLE_MS`,
  `KERMACH_SLEEP_MIN`, `KERMACH_WARM_MIN`, `KERMACH_WARM_MAX_H`, and the rest used by the daemon.
- **Hook receiver**: `POST /hook/claude|codex`, headers `X-Kermach-Token`/`X-Terminalus-Token`, `X-Kermach-Tab`/`X-Terminalus-Tab`,
  1 MB cap, 5 s timeout; `hooks-settings.json` content and location.
- **Files**: `sessions.json` format; `logs/daemon.log` location and rotation; settings/record writes that survive a failed write (18.11 change).
- **`упал: …` line** in `daemon.log` (main shows it when the daemon can't start, t1456); early logging before native modules load (`need()`).
- **Text encoding**: sockets use `setEncoding` so Cyrillic isn't split across chunks (21.11 change) — keep for pipe, hook and child output.
- **Launch** via `daemon/client.js` `spawnDaemon` with `ELECTRON_RUN_AS_NODE=1`; one daemon per user.
- **Shutdown order** (`shutdown()`, t1013/t72): pipe closed first, descriptions persisted before kill, terminate only after pidReady,
  exit only after taskkill finished, overall cap.
- **Cache-warm behaviour** as of `a22099c` (most daemon changes since 17.11 are here): warm for manual claude in a shell tab,
  for `--agent` and named sessions; no Enter inside Ctrl+R history search; only with empty input field; input field detected by
  `❯` and `>`; skip reason shown, log line after 3 misses.

---

## 3. Upstream sync (recurring, every time `main` moves)

`main` keeps receiving the maintainer's changes (he publishes his private `src/` and sends a short list of daemon changes).

1. `git fetch && git merge origin/main` into `kermach-next` (merge, not rebase: the branch is shared and pushed).
2. Resolve conflicts in favour of `main` for legacy files; your new files rarely conflict.
3. `git diff <previous-merge-base> origin/main -- daemon/` → list every daemon change.
4. For each change: add or update a golden scenario that captures it (Phase 3) → re-record the legacy baseline for that scenario
   only → port the change to the Effect daemon (Phase 4) → golden green for both.
5. Note the merge, the daemon changes and their ported state in `docs/migration-02-sync-log.md`.

Golden baselines are recorded against the daemon of the **latest merged `main`**, never older.

---

## 4. Phase 1 — Toolchain

### Versions (check with `pnpm view <pkg> version` at execution time; use the latest of the stated line)

| Tool | Line | Notes |
|---|---|---|
| Node (dev + CI) | 24.x LTS (≥ 22.18 minimum) | Vite+ and pnpm 11 need Node ≥ 22. The maintainer's machine has 22.14 — README must say this; `vp env` can pin Node per project. The app itself runs on Electron's Node. |
| pnpm | 11.x latest | Set `"packageManager": "pnpm@11.x.y"` in `package.json`. pnpm 12 (Rust CLI) only after a separate trial. |
| Vite+ | `vite-plus@^1` latest (1.6.x on 2026-11-30) | `vp check` (Oxlint, Oxfmt, typecheck), `vp test` (Vitest), `vp pack` (tsdown). No Vite+ 2 exists. |
| TypeScript | `typescript@^7` latest (≥ 7.0.2) | Native `tsc`. If a tool needs the old TS JS API, add `@typescript/typescript6` side by side. |
| Effect | `effect@^4` latest | Phase 4 only. Stable modules only, no `effect/unstable/*`. All `@effect/*` packages on the same version. |
| Electron | **44.5.1 exact** | Same as shipped. |
| `@types/node` | 24.x | Electron 44 runs Node 24. |

### Steps

**1.1 pnpm with hoisted layout.** `pnpm-workspace.yaml` (pnpm 11 reads its own settings there, **not from `.npmrc`**):

```yaml
nodeLinker: hoisted
allowBuilds:
  electron: true      # postinstall downloads the Electron binary
  node-pty: true      # verify: prebuilds should make the build a no-op; keep allowed for the fallback
```

Delete `package-lock.json`, commit `pnpm-lock.yaml`. Verify and record in the report:
`node_modules/node-pty/prebuilds/win32-x64/conpty.node` and `node_modules/@xterm/headless/package.json` exist as **real files, no symlinks**
(the maintainer's installer checks exactly these two paths); `node_modules/electron/dist/electron.exe` exists.

**1.2 node-pty and Electron ABI.** node-pty 1.2 ships Node-API prebuilds (the maintainer's mac CI relies on this), so it should
load in both plain Node and Electron-as-Node **without `@electron/rebuild`**. Prove it: load node-pty and spawn `cmd /c echo ok`
under `node` and under `ELECTRON_RUN_AS_NODE=1 electron`. Only if that fails, add `@electron/rebuild` and a `rebuild` script.

**1.3 `package.json` scripts** (thin wrappers over `vp` where it fits):
`start` (build daemon-next if present, then `electron .`), `typecheck` (`tsc -b`), `check` (`vp check`), `test` (`vp test`),
`test:golden`, `build:daemon` (`vp pack`), `dist:win` (Phase 2). Keep `dependencies` unchanged; tools go to `devDependencies`.

**1.4 TypeScript projects.** `tsconfig.base.json` (`strict`, CJS-compatible `module`/`moduleResolution`, `target` ES2023+, `noEmit` for checks).
- `daemon/tsconfig.json`: `allowJs` + `checkJs` over existing JS → **zero errors**, JSDoc/type fixes only, never logic.
- `main/`, `bin/`: `allowJs` + `checkJs`, errors allowed; record counts as a baseline.
- `renderer/`, `plugins/`: excluded.
- `daemon/next/` and `test/`: TypeScript, strict.
- Root `tsconfig.json` with references.

**1.5 Lint/format** in `vite.config.ts`: only `daemon/next/**`, `test/**`, `build/**` (new files), config files. `no-empty` = warning.

**1.6 Daemon bundle config** (used from Phase 4): `vp pack` → `dist/daemon-next.cjs`, platform node, CJS, target Node 24,
externals `node-pty`, `@xterm/headless`, `@xterm/addon-serialize`, `electron`; source maps on. `dist/` gitignored.

**1.7 READMEs.** `README.md` in English (translate the current Ukrainian README) + `README-uk.md` (current text). Both get
"Development": prerequisites (Node ≥ 22.18, pnpm via corepack or `vp`), install, start, typecheck, test, build installer.

**Acceptance:** fresh clone on Windows → `pnpm install && pnpm start` → app works as before (projects window, project window,
Claude/Codex/shell tab, close/reopen keeps tabs, tray icon); `pnpm typecheck` clean for `daemon/`; editor resolves `require('electron')`.

---

## 5. Phase 2 — CI/CD and Windows installer

### 2.1 Port the build scripts (from private `build/`, after maintainer's OK)

- `build/kermach-setup.nsi` (NSIS script: per-user install to `%LOCALAPPDATA%\Programs\<NAME>`, safe update through
  `resources\app.new` / `electron.new`, `/S`, `/CLOSEAPP`, exit code 4 when busy, uk/ru/en/de strings),
- `build/make-setup.js` (runs `makensis` with `NAME`, `VERSION`, `APPDIR`, `SRCDIR`, `ICON`, …; checks node-pty/xterm paths),
- `build/update-stop.js` (stops running app and daemon before update, `check|busy|stop|ready|failed|note`),
- the exe preparation script from `spikes/t396-rename/exe/make-exe.js` (rename `electron.exe` → `Kermach.exe`, icon, version info)
  and the icon `spikes/t432-icon/icon/kermach.ico` → `build/icon/`.

Adapt paths only (no `app\` folder of the developer's machine, no electron-builder cache dependency): inputs come from the CI
staging below. Keep their logic and comments; mark every adaptation with a short English comment.

### 2.2 Staging layout (script `build/stage.ts`, run by `pnpm dist:win`)

```
out/stage/electron/   ← node_modules/electron/dist/* , electron.exe renamed to Kermach.exe, icon + version info set
out/stage/app/        ← runtime code: main/ daemon/ renderer/ plugins/ bin/ fonts/ icons/ package.json, LICENSE, notices
                         + dist/daemon-next.cjs (Phase 4)
                         + production node_modules installed with pnpm (hoisted, --prod, frozen lockfile)
out/Kermach-Next-Setup.exe
```

Exclude from `app/`: `docs/`, `test/`, `daemon/next/` sources, `build/`, dev configs, `.git*`. The staging must satisfy the
installer's own path checks (1.1).

### 2.3 Channel identity — the experimental build must not hijack the real Kermach

The stable app uses install folder `Kermach`, data dir `%APPDATA%\Kermach`, pipe `kermach-<user>`, AUMID `electron.app.Kermach`.
A `kermach-next` build installed with the same identity would replace the developer's working app and share its daemon.
**Stop and ask the maintainer before implementing**, then (proposed): a `channel: "next"` field in `package.json`, read in
`daemon/platform.js` / `daemon/protocol.js` → data dir `Kermach-Next`, pipe prefix `kermach-next`, installer `NAME=Kermach-Next`,
separate AUMID and shortcuts. Default (no field) = today's behaviour. This is the one intended change to shared modules in this phase.

### 2.4 Workflows (`.github/workflows/`)

- **`ci.yml`** — on push and PR to `kermach-next`, `windows-latest`: checkout, setup Node 24, enable pnpm (corepack or
  `voidzero-dev/setup-vp`), `pnpm install --frozen-lockfile`, `typecheck`, `check`, `test`, `test:golden` (from Phase 3),
  pnpm store cache.
- **`release-win.yml`** — manual (`workflow_dispatch`) and tags `next-v*`: everything in `ci.yml`, then `pnpm dist:win`,
  upload `Kermach-Next-Setup.exe` as artifact (14 days); on tags also a GitHub **pre-release** on this repo.
  NSIS: use the runner's `makensis` if present (check `makensis /VERSION`), otherwise install it (`choco install nsis`);
  the maintainer's script was made for NSIS 3.04 — record the version used. The `WinShell` plugin (AUMID on shortcuts) comes
  from the electron-builder `nsis-resources` bundle the maintainer uses: download a pinned version and verify its checksum.
- **Smoke test job** after build: silent install with a test `NAME` into a temp dir, check files, start the installed exe in
  Node mode against an isolated `KERMACH_DATA`/`KERMACH_PIPE`, connect with `daemon/client.js`, `hello`, `create` a shell tab,
  `shutdown`, silent uninstall, assert no processes left.
- `.github/workflows/mac.yml` exists only in the private repo; don't add a mac job.

**Code signing:** none today as far as we know (open question 3). Leave a disabled signing step with a clear TODO.

**Acceptance:** CI green on a push; `release-win` produces an installer; the installer installs side by side with a stable
Kermach (after 2.3), runs, updates itself over a running instance (`/S` → code 4; `/S /CLOSEAPP` → updated), uninstalls cleanly.

---

## 6. Phase 3 — Golden tests

Black-box: real daemon process, real pipe, real hook port, fake agents. Location `test/golden/`.
Run under **both** plain Node and Electron-as-Node (node-pty is Node-API).

### 3.1 Harness (`test/golden/harness.ts`)

- isolated `KERMACH_DATA` (fresh temp dir per test), unique `KERMACH_PIPE`, short `KERMACH_IDLE_MS`, fractional `KERMACH_SLEEP_MIN` / `KERMACH_WARM_MIN`;
- parameter `impl: 'legacy' | 'next'` → `daemon/daemon.js` or `dist/daemon-next.cjs`; `runtime: 'node' | 'electron'`;
- reads `daemon.key`, connects with the real `daemon/client.js` (and a raw socket for malformed-input cases), records frames;
- teardown kills the daemon tree by PID and asserts nothing is left (rule 1.7).

### 3.2 Port selected `spikes` (not all of them)

Many daemon checks already run "own daemon on own pipe and data dir" and several accept `--daemon <file>`, so they can target
`dist/daemon-next.cjs` with little change. Port into `test/golden/ported/<name>/` with their fake agents and fixtures, wrapped as
Vitest tests (keep the original check logic and Russian comments; the original `result.txt` / `ИТОГ:` output may stay as a secondary artifact).

**Tier A — port first (in the maintainer's gate, headless daemon):**

| Check | Covers |
|---|---|
| `t85-daemon` (+ `fake-title.js`) | daemon basics t85/t86/t88; accepts `--daemon` |
| `t333-title` (+ `fake-grok.js`, titles fixture) | title rules, autoTitle, no spurious `updated`, sessions.json write count; `--daemon` |
| `t334-states` | agent state detection; `--daemon` |
| `t1210-hooks` | Codex hook states, menu before conversation; `--daemon` |
| `t82-clear` | new Claude session id after `/clear` via status line |
| `t1013-race` | pidReady races on create/shutdown |
| `t1216-launch` | launch paths |
| `t1316-legacy` | exit when a live daemon listens on the legacy `terminalus-<user>` pipe |
| `t1315-moved` | data dir move handling (verify scope when porting) |
| `t1464-redraw` | daemon redraws full-screen agent after foreign output (alt screen) |
| `t2152-field-mark` | input-field mark detection (cache warm, recent changes) |
| `t141-own` | 10 terminals, tree kill on shutdown, own-root check |
| `t1181-resize` | conpty resize behaviour |

**Tier B — port as unit tests of the pure core (Phase 4.1) or when time allows:**
`t1469-prompt` (talkOf/lastReply), `t2032-agent-warm` (input box rule on real snapshots), `t284-t13` (fake Claude/Codex state agents),
`t580-codex-done` (OSC 9), `t628-kind` (kind change resets state), `t1752-memleak` (memory growth; also used for metrics), `t1133-perm` (PermissionRequest).

**Not now:** checks with windows/UI, real claude/codex (`t609`, `t1676`…), roadmap/plugins, installer-on-developer-machine probes,
anything needing the developer's `app\` folder.

### 3.3 New scenarios (not covered by ported checks)

- handshake: ok, wrong version, wrong key, command before hello, malformed line ignored, `role: 'tray'`;
- **idle exit with only a tray client connected → exits; with a normal client → stays**;
- hook with wrong token → 403; `Notification` `permission_prompt` vs `idle_prompt`;
- `prompt`/`reply` with secret masking; `unseen` set/cleared;
- Cyrillic split across chunks on pipe, hooks and child output (21.11 change);
- sleep after threshold and wake on input; cache-warm tick incl. the 17–25.11 rules (§2 last bullet);
- persistence across daemon restart; failed write doesn't lose records (18.11 change);
- exit code 0 → `exited`, non-zero → `error`; `kill` removes grandchildren; `shutdown` order effects.

### 3.4 Transcripts

JSONL `{dir: 'c2d'|'d2c'|'hook', msg}` with volatile values normalized (sid, pid, time, port, path, key). Compare semantically
(per-terminal event order and fields; screen text via `read`). Baselines recorded from legacy at the latest merged `main` (§3), committed.

**Acceptance:** `pnpm test:golden` (legacy) green **10 runs in a row** locally and in CI, both runtimes; each test < 30 s; no leaks.

---

## 7. Phase 4 — Daemon on Effect

Design: `docs/daemon-effect-design.md` (pure core → adapters → domain → edges; one actor per session).
Code in `daemon/next/` (TS), bundled to `dist/daemon-next.cjs`. Legacy `daemon/daemon.js` unchanged (it keeps receiving the
maintainer's fixes via §3). Shared `protocol.js`, `platform.js`, `client.js`, `secrets.js`, `own-root.js` stay JS (used by main, tray, `bin/`);
next may import or port them; record duplications.

**Switch:** `daemon/client.js` `spawnDaemon`: `KERMACH_DAEMON_IMPL=next` → `dist/daemon-next.cjs`, otherwise legacy.

- **4.1 Pure core** (no Effect needed): protocol schemas (Effect `Schema`), agent-state reducer (`setState`, `titleState`, `busyState`,
  `onHook`, `TITLE_RULES`, `HOOK_STATE`), hook parsers (`permOf`, `talkOf`, `askOf`), input-field/warm detection, secret masking. Unit tests incl. Tier B.
- **4.2 Adapters as services with fakes:** `Pty`, `Screen` (@xterm/headless), `ProcessTree` (taskkill + own-root, batched),
  `SessionStore` (same format, failure-safe writes), `DaemonConfig`, `Logger` (same file/lines, early `упал:`).
- **4.3 Domain:** `EventBus`, `SessionRegistry` (child Scope per session), `Session` actor (single inbox), Sleep/Warm/Idle policies
  (Idle counts clients except `tray`).
- **4.4 Edges + lifecycle:** `PipeServer` (v1 exactly, `role` handling), `HookReceiver` on `node:http`, `AgentIntegration`
  (hooks-settings.json, Codex hook args/trust), explicit `shutdown` program in the §2 order, one runtime at the entry point.
- **4.5 Golden for `impl=next`**, both runtimes, 10/10.
- **4.6 Cross-version:** legacy client ↔ next daemon; next ↔ legacy `sessions.json` both ways; tray + main connected together.
- **4.7 Manual soak** (human, from the installer of Phase 2 with `channel: next`): real Claude and Codex tabs, close/reopen,
  reboot-resume, sleep/wake, cache warm over an hour, update over running daemon, Stop All, tray "stop daemon".
- **4.8 Cutover inside `kermach-next`:** when 4.5–4.7 pass, make `next` the default in this branch (legacy selectable by
  `KERMACH_DAEMON_IMPL=legacy`, kept for golden comparison until a later plan removes it). Never in `main`.

**Effect rules:** stable modules only; one Effect version; `Data.TaggedError`; no empty catches (typed error or explicit logged ignore);
no `runPromise` scattered in code.

**Metrics vs legacy:** cold start, RSS idle / 10 terminals, CPU idle, bundle size, memory growth (`t1752`).

---

## 8. Phase 5 — Docs and handoff

- `docs/migration-02-report.md` (English) + `docs/migration-02-report.uk.md` (Ukrainian copy): steps done, version table actually used,
  typecheck baselines, golden list (ported vs new), installer notes, metrics, **legacy bugs found** (file:line, repro), duplications, open questions.
- `docs/migration-02-sync-log.md` (§3).
- Update `docs/architecture.md` (toolchain, installer, tests, daemon switch).
- ADRs in `docs/adr/`: 0001 pnpm hoisted + Vite+ + TS 7; 0002 golden tests as migration gate; 0003 Effect daemon; 0004 channel identity.
- Outline of the next plan (main process to TS/Effect; protocol v2; UI framework decision).

---

## 9. Open questions for the maintainer

1. May `build/kermach-setup.nsi`, `make-setup.js`, `update-stop.js`, the exe/icon scripts and the Tier A/B checks become public in this repo?
2. Channel identity for experimental builds (2.3): agree with `Kermach-Next` data dir, pipe prefix, install name, AUMID?
3. Is the release signed today? If yes, how should CI sign (secret, certificate type)?
4. NSIS 3.04 + WinShell from electron-builder's cache: any reason not to use a newer NSIS in CI?
5. How will the daemon checks be handed over (2. in his answer) — is the Tier list above the right subset?

## 10. Deliverables checklist

- [ ] pnpm (hoisted) + Vite+ + TS 7 toolchain; app runs unchanged; `daemon/` typechecks clean
- [ ] READMEs (EN + UK) with Development section
- [ ] CI green on Windows; `Kermach-Next-Setup.exe` built by `release-win`, smoke-tested, side by side with stable
- [ ] Golden suite (ported Tier A + new scenarios), 10/10 on legacy, both runtimes
- [ ] Effect daemon behind switch, 10/10 golden, cross-version, soak; cutover in branch
- [ ] Sync log, report (EN + UK), ADRs, updated architecture doc
