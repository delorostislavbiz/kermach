# Plan: Migration 02 (corrected, 01.12.2026) — kermach-next: toolchain, Windows installer CI/CD, golden tests, daemon on Effect

> **For the LLM executor.** This is your task and the **only plan to execute**. Read it fully before changing anything.
> It replaces `docs/plan-migration-02.md` (commit `5e5c7c5`) and `docs/plan-migration-01.md`; both stay for history.
> It includes the maintainer's answers of 30.11 and 01.12 (`docs/ВІДПОВІДЬ-товаришу-демон-3011_v3.md`,
> `docs/ВІДПОВІДЬ-товаришу-план-02-0112.md`, Ukrainian). Changes since `plan-migration-02.md` are marked **[01.12]**.
> Work only on **`kermach-next`**. Never commit to `main`; never merge `kermach-next` into `main`.
> **Returning work to `main` is out of scope:** it will be decided after a manual check of the built installer, and you will get
> separate instructions. Until then, keep the rules of this plan.
> If this plan and the code disagree, the code's current behaviour wins: stop and report.
> Background (may lag the code): `docs/architecture.md`, `docs/daemon-effect-design.md`.

---

## 0. Context

### 0.1 What Kermach is

Windows Electron app (a macOS build lives on branch `macos`) that hosts CLI coding agents (Claude Code, Codex, …) in terminals.

- **daemon** (`daemon/daemon.js` ~2.55k lines; `daemon/` ~3.9k): started as `ELECTRON_RUN_AS_NODE=1 Kermach.exe daemon/daemon.js`,
  owns all PTYs (node-pty), survives windows closing, JSON lines over a named pipe (protocol v1, `daemon/protocol.js`),
  receives agent hooks over HTTP on 127.0.0.1.
- **Daemon clients:** the main process (`daemon/client.js`, `main/daemon-link.js`) and the tray process `Kermach.exe --tray`
  (`hello` with `role: 'tray'`).
- **renderers** (`renderer/`, `plugins/*/window.js`): vanilla DOM + xterm.js. **Out of scope.**

The maintainer develops in a private repo (code in `src/`, installer in `build/`, ~757 black-box checks in `spikes/`).
The public `main` is a copy of `src/`. `kermach-next` contains `main` as of 30.11.2026 (`a22099c`, merged in `852e53c`).

### 0.2 Decisions

| Topic | Decision | Source |
|---|---|---|
| Branch | Standalone experimental branch with its own build and installer. `main` and the maintainer's release pipeline unaffected. | Owner |
| Return to `main` | **[01.12]** Not in this plan; decided after manual check of the installer; separate instructions will follow. | Owner |
| Package manager | pnpm 11.x, `nodeLinker: hoisted`. **[01.12]** The "real files, no symlinks" check runs in CI on every build, not once. | Owner; maintainer 01.12 |
| Electron | 44.5.1 exact (shipped version). Upgrade = later, separate step. | Maintainer |
| Channel identity | **[01.12] Agreed:** `channel: "next"` → separate install folder, data dir, pipe, AUMID, shortcuts (§5.3). | Maintainer 01.12 |
| Code signing | **[01.12] None.** The release isn't signed today; don't build any signing for this branch. SmartScreen warning is expected. | Maintainer, owner |
| NSIS | **[01.12]** Current NSIS 3.x in CI (no reason to keep 3.04). Record the version. | Maintainer 01.12 |
| Private material | **[01.12] May be published.** Arrives on branch **`daemon-checks`** after cleanup of local paths (§0.4). | Maintainer 01.12 |
| Tests | Port selected checks (corrected list §6.2), not all 757. | Owner, maintainer |
| Daemon cutover | Allowed inside `kermach-next` after all gates (§7.8). | Owner |
| Comments | New comments English, short. Existing Russian comments copied verbatim when code moves. | Maintainer |
| README | `README.md` English + `README-uk.md` Ukrainian; "Development" section in both. | Maintainer |
| Docs, commits | English. Phase 5 report also in Ukrainian. | Maintainer |
| Protocol | v1 only. | Maintainer |
| macOS | Keep mac code paths and socket paths; no mac CI job. | Maintainer |

### 0.3 Phases

| # | Goal | Needs |
|---|---|---|
| 1 | Toolchain: pnpm (hoisted), Vite+, TS 7 | — |
| 2 | CI on every push; installer `Kermach-Next-Setup.exe` (NSIS), smoke-tested | 1; build scripts from `daemon-checks` |
| 3 | Golden tests of the current daemon (ported checks + new scenarios) | 1; checks from `daemon-checks` |
| 4 | Daemon on Effect 4 behind a switch, then default in this branch | 3 |
| 5 | Report (EN + UK), ADRs, docs | all |

### 0.4 Material from the maintainer — branch `daemon-checks` [01.12]

- Expected on `origin/daemon-checks`: folder `checks/` with raw check folders (as in the private repo, local paths replaced by
  env variables), and the build scripts `build/kermach-setup.nsi`, `build/make-setup.js`, `build/update-stop.js`,
  `spikes/t396-rename/exe/make-exe.js`, `kermach.ico` (exact location as delivered — look, don't assume).
- **Don't merge `daemon-checks`.** Copy the files you need into this branch (`git checkout origin/daemon-checks -- <path>` or copy),
  then commit. Logs, screenshots, result files are not delivered and not needed.
- **If `origin/daemon-checks` doesn't exist yet:** do Phase 1, the CI part of Phase 2 (§5.4 `ci.yml`), the channel identity (§5.3)
  and the harness + new scenarios of Phase 3 (§6.1, §6.3). Then report what is waiting and stop. Re-check with `git fetch` when asked.
- Each check is a standalone Node script that starts its own daemon on its own pipe and data dir and prints `ИТОГ: …` as the last line.
  The maintainer's runner (`spikes/gate/run.js`) is not needed. Paths to the daemon are relative to `src/daemon/daemon.js` in the private
  tree → change to `daemon/daemon.js` here.

---

## 1. Ground rules

1. **Commits.** `kermach-next` only; small commits; message `migration-02: <phase>.<step> <what>` (English); push after each green step.
2. **No behaviour change in legacy code paths** unless a step says so. Legacy bugs: record in the report (§8) and tell the maintainer;
   don't fix here — fixes arrive from `main` via §3.
3. **Conventions.** New comments English, short. Moved/copied code keeps its Russian comments and ticket refs (`t1013`, `d427`) verbatim.
   2-space indent, LF. No mass reformatting: formatter and linter only on new and converted files.
4. **Scope fence.** Don't touch `renderer/`, `plugins/`, `bin/`, xterm/node-pty versions, user data formats. Allowed exceptions:
   the daemon switch (§7), the channel identity (§5.3, incl. the updater and automations items there).
5. **Windows first.** Tests on Windows 10/11 x64. Keep macOS branches.
6. **Secrets.** Never log or print `daemon.key`, the hook token, API keys. Even 64 hex chars in a log is a failure (t33).
7. **Process hygiene.** Kill only processes you started, by PID, as a tree (`taskkill /T /F /PID <pid>`). **Never by image name**
   (`/IM`, `Stop-Process -Name`): the developer's agents run under the same names. After each test assert nothing of yours is left.
   Never install, overwrite or stop the developer's **stable** Kermach: tests use isolated `KERMACH_DATA`/`KERMACH_PIPE` and the `next` channel.
8. **Third-party notices.** New dependency shipped in the installer → license in `THIRD-PARTY-NOTICES.txt`.
9. **Stop and ask the human** when: a §2 contract would change; a version doesn't exist or is incompatible; a golden scenario stays flaky;
   a step needs files outside its scope; anything could affect the stable Kermach.

---

## 2. Compatibility contracts (frozen)

The daemon outlives app updates: a silent update (`/S`) replaces files while the old daemon keeps running (exit code 4 if busy;
`/S /CLOSEAPP` stops them). An old daemon may serve a new main process; a new daemon may read files of an old one.

- **Protocol v1**: JSON per line; request `{id, cmd, …}`, reply `{id, ok, …}` / `{id, ok:false, error}`, events `{ev, …}`; first request
  `hello` with `v`, `key`, optional `role` (`client` default, `tray`) and `name`; refusals `'version'`, `'key'`, `'сначала hello'`;
  commands `attach create detach kill list read resize runs seen shutdown sleep update write codexHook` (+ `hello`);
  events `data created updated state hook seen exit` with current fields; unknown fields ignored.
- **Idle exit**: after `IDLE_MS` with no terminals and no clients other than `tray`.
- **Pipe names** incl. legacy `terminalus-<user>` check (stable channel only, §5.3); `daemon.key` location; macOS socket paths.
- **Env vars** `KERMACH_*` with `TERMINALUS_*` fallback (`platform.envOf`).
- **Tab environment** **[01.12]**: the daemon gives each tab `KERMACH_HOOK_TOKEN`, `KERMACH_TAB_KEY`, `KERMACH_HOOK_PORT`, and **sets its own
  values over inherited ones** before spawning (so Next started inside a stable tab, or the reverse, doesn't leak the other's values). Keep it.
- **Hook receiver**: `POST /hook/claude|codex`, headers `X-Kermach-Token`/`X-Terminalus-Token`, `X-Kermach-Tab`/`X-Terminalus-Tab`, 1 MB cap,
  5 s timeout; `hooks-settings.json`.
- **Files**: `sessions.json` format; `logs/daemon.log` location and rotation; writes that don't lose data on failure (18.11).
- **`упал: …` line** in `daemon.log` (shown by main when the daemon can't start, t1456); early logging before native modules load (`need()`).
- **Encoding**: sockets use `setEncoding`, Cyrillic isn't split across chunks (21.11).
- **Launch** via `daemon/client.js` `spawnDaemon` with `ELECTRON_RUN_AS_NODE=1`; one daemon per user and channel.
- **Shutdown order** (`shutdown()`, t1013/t72): pipe closed first, descriptions persisted before kill, terminate only after pidReady,
  exit only after taskkill, overall cap.
- **Cache warm** as of `a22099c`: warm for manual claude in a shell tab, `--agent` and named sessions; no Enter in Ctrl+R search; only with
  empty input field; field detected by `❯` and `>`; skip reason shown; log line after 3 misses.

---

## 3. Upstream sync (whenever `main` moves)

1. `git fetch && git merge origin/main` into `kermach-next` (merge, not rebase).
2. Conflicts in legacy files → take `main`.
3. `git diff <previous merge base> origin/main -- daemon/` → list daemon changes (the maintainer also sends a short list).
4. Per change: add/update a golden scenario → re-record that legacy baseline → port to the Effect daemon → both green.
5. Log it in `docs/migration-02-sync-log.md`.

Baselines are always recorded against the latest merged `main`.

---

## 4. Phase 1 — Toolchain

### Versions (verify with `pnpm view <pkg> version`; take the latest of the line)

| Tool | Line | Notes |
|---|---|---|
| Node (dev, CI) | 24.x (≥ 22.18) | Needed by Vite+ and pnpm 11. The maintainer's machine has 22.14 — say so in README; `vp env` can pin Node. The app runs on Electron's Node. |
| pnpm | 11.x | `"packageManager": "pnpm@11.x.y"`. Not pnpm 12 (Rust CLI) without a separate trial. |
| Vite+ | `vite-plus@^1` (1.6.x) | `vp check`, `vp test` (Vitest), `vp pack` (tsdown). There is no Vite+ 2. |
| TypeScript | `typescript@^7` (≥ 7.0.2) | If a tool needs the old TS JS API, add `@typescript/typescript6` alongside. |
| Effect | `effect@^4` | Phase 4 only. Stable modules only, no `effect/unstable/*`. Same version for all `@effect/*`. |
| Electron | **44.5.1** exact | |
| `@types/node` | 24.x | |

### Steps

**1.1 pnpm, hoisted.** `pnpm-workspace.yaml` (pnpm 11 reads its settings here, **not** from `.npmrc`):

```yaml
nodeLinker: hoisted
allowBuilds:
  electron: true   # postinstall downloads the Electron binary
  node-pty: true   # prebuilds should make this a no-op; allowed for the fallback
```

Remove `package-lock.json`, commit `pnpm-lock.yaml`. Add `scripts/verify-layout` (run by `pnpm install` postinstall or as its own CI step):
`node_modules/node-pty/prebuilds/win32-x64/conpty.node`, `node_modules/@xterm/headless/package.json`, `node_modules/electron/dist/electron.exe`
exist as **real files, no symlink/junction in their path**. Fails the build otherwise. **[01.12] Runs in every CI job and in `dist:win`.**

**1.2 node-pty ABI.** node-pty 1.2 ships Node-API prebuilds. Prove it loads and spawns `cmd /c echo ok` under plain `node` and under
`ELECTRON_RUN_AS_NODE=1 electron` without `@electron/rebuild`. Only if it fails, add `@electron/rebuild` + `rebuild` script.

**1.3 Scripts:** `start` (build daemon-next if present, then `electron .`), `typecheck` (`tsc -b`), `check` (`vp check`), `test` (`vp test`),
`test:golden`, `build:daemon` (`vp pack`), `dist:win` (Phase 2). `dependencies` unchanged; tools in `devDependencies`.

**1.4 TypeScript.** `tsconfig.base.json` (`strict`, CJS-compatible module settings, ES2023+, `noEmit` for checks).
`daemon/` `allowJs`+`checkJs` → **zero errors**, JSDoc/type fixes only. `main/`, `bin/` `checkJs`, errors allowed, record baseline.
`renderer/`, `plugins/` excluded. `daemon/next/`, `test/`, `build/` new code: TS strict. Root `tsconfig.json` with references.

**1.5 Lint/format** (`vite.config.ts`): only `daemon/next/**`, `test/**`, new `build/**` code, configs. `no-empty` = warning.

**1.6 Daemon bundle** (Phase 4): `vp pack` → `dist/daemon-next.cjs`, node, CJS, target Node 24, externals `node-pty`, `@xterm/headless`,
`@xterm/addon-serialize`, `electron`; source maps. `dist/` gitignored.

**1.7 READMEs:** `README.md` English (translation of the current Ukrainian one) + `README-uk.md` (current text); both with "Development".

**Acceptance:** fresh clone on Windows → `pnpm install && pnpm start` works as before (projects window, project window, Claude/Codex/shell
tab, close/reopen keeps tabs, tray icon); `pnpm typecheck` clean for `daemon/`; layout check passes.

---

## 5. Phase 2 — CI/CD and Windows installer

### 5.1 Build scripts (from `daemon-checks`, §0.4)

Copy `kermach-setup.nsi`, `make-setup.js`, `update-stop.js` to `build/`, `make-exe.js` to `build/`, `kermach.ico` to `build/icon/`.
Adapt only paths/inputs (no developer `app\` folder, no electron-builder cache); keep logic and comments; mark adaptations with short English comments.

### 5.2 Staging (`build/stage.ts`, run by `pnpm dist:win`)

```
out/stage/electron/  ← node_modules/electron/dist/*, electron.exe → Kermach.exe, icon + version info (make-exe.js)
out/stage/app/       ← main/ daemon/ renderer/ plugins/ bin/ fonts/ icons/ package.json (with channel: "next"), LICENSE, notices
                        + dist/daemon-next.cjs (Phase 4) + production node_modules (pnpm, hoisted, --prod, frozen lockfile)
out/Kermach-Next-Setup.exe
```

Exclude `docs/`, `test/`, `daemon/next/` sources, `build/`, dev configs, `.git*`. Run the layout check (1.1) on `out/stage/app`.

### 5.3 Channel identity **[01.12 agreed]**

`"channel": "next"` in the **staged** `package.json` (and settable for dev runs, e.g. `KERMACH_CHANNEL=next` — choose one mechanism and document it).
No field = today's behaviour exactly.

| | Stable (no field) | `next` |
|---|---|---|
| Install folder | `Kermach` | `Kermach-Next` |
| Data dir | `%APPDATA%\Kermach` | `%APPDATA%\Kermach-Next` |
| Daemon pipe | `kermach-<user>` | `kermach-next-<user>` |
| AUMID | as today | separate |
| Shortcuts, "Apps" name | `Kermach` | `Kermach Next` |

Read the channel in `daemon/platform.js` / `daemon/protocol.js` (data dir, pipe), pass `NAME=Kermach-Next` + AUMID to the installer. Also:

- **Legacy pipe check off for `next`**: the daemon's exit-if-`terminalus-<user>`-is-alive check (`LEGACY_PIPE`, `t1316-legacy`) and the
  client's fallback to the legacy pipe don't apply to `next`.
- **Tab environment**: keep the daemon overriding inherited `KERMACH_HOOK_TOKEN`/`KERMACH_TAB_KEY`/`KERMACH_HOOK_PORT` (§2); add a golden scenario.
- **Automations off in `next`**: the plugin registers Windows Task Scheduler tasks under folder `Kermach\<id>` (`plugins/automations/schedule.js`,
  `FOLDER`); two builds would overwrite each other's tasks. Find the smallest change that keeps `next` from creating or touching scheduled tasks
  (e.g. plugin disabled and not enableable in `next`). Automations are wired into `main/` (`main.js`, `project-window.js`, `projects-window.js`),
  so don't delete the folder. If it needs more than a few lines, stop and ask.
- **Updater in `next`** (found 01.12, not yet discussed with the maintainer — report it): `main/update.js` reads releases of
  `delorostislavbiz/kermach`, skips pre-releases and picks `Kermach-Setup.exe`, so a `next` build would offer to "update" itself to the stable app.
  In `next`, turn the in-app update check off (show that updates come as GitHub pre-releases). The stable app is already safe from `next`
  builds: it skips pre-releases, and the asset name differs.

This is the only change to shared modules in this phase.

### 5.4 Workflows

- **`ci.yml`**: push/PR to `kermach-next`, `windows-latest`: checkout, Node 24, pnpm (corepack or `voidzero-dev/setup-vp`), store cache,
  `pnpm install --frozen-lockfile`, layout check, `typecheck`, `check`, `test`, `test:golden` (once Phase 3 exists).
- **`release-win.yml`**: `workflow_dispatch` and tags `next-v*`: as `ci.yml`, then `pnpm dist:win`, artifact `Kermach-Next-Setup.exe` (14 days);
  on tags a GitHub **pre-release** (always `prerelease: true`; GitHub fills the asset `digest`). Release notes: version, commit, NSIS version,
  SHA-256, "unsigned experimental build".
  NSIS: current 3.x (runner's `makensis` or `choco install nsis`), `makensis /VERSION` into the log. `WinShell.dll` **x86-unicode** from a pinned
  source with checksum, placed where the script expects (`Plugins\x86-unicode`).
- **Smoke test** after build: silent install with a test `NAME` into a temp dir; files present; start the installed exe in Node mode with isolated
  `KERMACH_DATA`/`KERMACH_PIPE`; connect via `daemon/client.js`; `hello`, `create` a shell tab, `shutdown`; then **update over a running instance**
  (`/S` → code 4; `/S /CLOSEAPP` → updated — the most fragile part of the installer); silent uninstall; no processes left.
- No signing. No mac job.

**Acceptance:** CI green; `release-win` produces the installer; smoke test green; installer UI strings present in uk/ru/en/de;
`Kermach-Next` installs and runs **side by side** with a stable Kermach without touching it (own data dir, pipe, shortcuts, no scheduled tasks).

---

## 6. Phase 3 — Golden tests

Black-box: real daemon process, real pipe and hook port, fake agents, in `test/golden/`. Runtimes: plain Node and Electron-as-Node
(some ported checks need Electron — §6.2).

### 6.1 Harness (`test/golden/harness.ts`)

Isolated `KERMACH_DATA` per test, unique `KERMACH_PIPE`, short `KERMACH_IDLE_MS`, fractional `KERMACH_SLEEP_MIN`/`KERMACH_WARM_MIN`;
`impl: 'legacy' | 'next'` (`daemon/daemon.js` | `dist/daemon-next.cjs`); `runtime: 'node' | 'electron'`; connects with the real
`daemon/client.js` (raw socket for malformed input); records frames; teardown kills the daemon tree by PID and asserts nothing is left.
Ported checks run as child scripts with `--daemon <file>` and pass when the last line is `ИТОГ: всё прошло`; wrap each as a Vitest test.

### 6.2 Ported checks **[01.12 corrected]**

Put in `test/golden/ported/<name>/` with their fakes and fixtures. Fix daemon paths (`src/daemon/daemon.js` → `daemon/daemon.js`).
`--daemon <file>` exists only in `t85-daemon`, `t333-title`, `t334-states`: **add it** to every other ported check (same convention).
Need Electron in `node_modules`: `t334-states`, `t1216-launch`, `t1315-moved`, `t1464-redraw`.
**Not in the maintainer's daily set, may be stale** — run on the legacy daemon first; port only if green, else report:
`t1216-launch`, `t2032-agent-warm`, `t284-t13`, `t580-codex-done`, `t628-kind`.

**Tier A — port first:**

| Check | Covers |
|---|---|
| `t85-daemon` | daemon basics t85/t86/t88 |
| `t333-title` | title rules, autoTitle, no spurious `updated`, sessions.json write count |
| `t334-states` | agent states (Electron) |
| `t1210-hooks` | Codex hook states (add `--daemon`) |
| `t82-clear` | new Claude session id after `/clear` |
| `t1013-race` | pidReady races |
| `t1216-launch` | launch paths (Electron; verify green first) |
| `t1316-legacy` | legacy pipe check (stable channel) |
| `t1315-moved` | data dir move (Electron) |
| `t1464-redraw` | redraw after foreign output (Electron) |
| `t2152-field-mark` | input-field mark |
| `t141-own` | 10 terminals, tree kill, own-root |
| `t1181-resize` | conpty resize |
| `t2039-warm-tab` **[01.12]** | warm only with empty input field |
| `t2099-utf8` **[01.12]** | Cyrillic across chunks, window/daemon sockets |
| `t2059-safe` **[01.12]** | writes that don't lose data on failure |

**Tier B — unit tests of the pure core (§7.1) or later:** `t1469-prompt`, `t2032-agent-warm`*, `t284-t13`*, `t580-codex-done`*, `t628-kind`*,
`t1752-memleak` (also metrics), `t1133-perm`, `t2101-utf8` **[01.12]** (automations/Credits output; keep only the parts that exercise daemon or
shared code). `*` = verify green first.

**Scenario sources [01.12]** — need Electron windows; don't port as-is, use their fakes and screen snapshots to write §6.3 scenarios:
`t2029-shell-warm` (warm in a shell tab with manual claude), `t2031-search-warm` (no Enter in Ctrl+R), `t2046-warm-show` (skip reason, log after
3 misses), `t2116-tray` (`role: 'tray'`, stop daemon from tray).

**Not now:** UI/window checks, real claude/codex, roadmap/plugins, installer-on-developer-machine probes.

### 6.3 New scenarios

- handshake: ok, wrong version, wrong key, command before hello, malformed line ignored, `role: 'tray'`;
- idle exit: only tray connected → exits; normal client → stays; tray-initiated shutdown (from `t2116`);
- tab env vars override inherited values (§2);
- hook wrong token → 403; `Notification` `permission_prompt` vs `idle_prompt`; `prompt`/`reply` with secret masking; `unseen` set/cleared;
- Cyrillic split across chunks on pipe, hooks and child output;
- sleep after threshold, wake on input; cache warm per §2 incl. `t2029`/`t2031`/`t2046` cases;
- persistence across daemon restart; failed write loses nothing;
- exit 0 → `exited`, non-zero → `error`; `kill` removes grandchildren; `shutdown` order effects;
- channel `next`: data dir and pipe names, no legacy pipe check.

### 6.4 Transcripts

JSONL `{dir: 'c2d'|'d2c'|'hook', msg}`, volatile values normalized (sid, pid, time, port, path, key); semantic compare (per-terminal order and
fields; screen text via `read`). Baselines from legacy at the latest merged `main`, committed.

**Acceptance:** `pnpm test:golden` (legacy) green **10 runs in a row** locally and in CI; each test < 30 s (ported Electron checks: < 60 s); no leaks.

---

## 7. Phase 4 — Daemon on Effect

Design: `docs/daemon-effect-design.md`. Code in `daemon/next/` (TS) → `dist/daemon-next.cjs`. Legacy `daemon/daemon.js` unchanged (keeps receiving
fixes via §3). `protocol.js`, `platform.js`, `client.js`, `secrets.js`, `own-root.js` stay JS (used by main, tray, `bin/`); next may import or port
them; record duplications. **Switch:** `KERMACH_DAEMON_IMPL=next` in `daemon/client.js` `spawnDaemon` → `dist/daemon-next.cjs`, otherwise legacy.

- **7.1 Pure core:** protocol schemas (Effect `Schema`), agent-state reducer (`setState`, `titleState`, `busyState`, `onHook`, `TITLE_RULES`,
  `HOOK_STATE`), hook parsers (`permOf`, `talkOf`, `askOf`), input-field/warm detection, secret masking; unit tests incl. Tier B.
- **7.2 Adapters (services + fakes):** `Pty`, `Screen`, `ProcessTree` (taskkill + own-root, batched), `SessionStore` (same format, failure-safe),
  `DaemonConfig` (incl. channel), `Logger` (same file/lines, early `упал:`).
- **7.3 Domain:** `EventBus`, `SessionRegistry` (child Scope per session), `Session` actor (one inbox), Sleep/Warm/Idle policies (Idle ignores `tray`).
- **7.4 Edges + lifecycle:** `PipeServer` (v1, `role`), `HookReceiver` on `node:http`, `AgentIntegration` (hooks-settings.json, Codex hook args/trust),
  tab env override, explicit `shutdown` program in §2 order, one runtime at the entry point, `setEncoding` on all sockets.
- **7.5** Golden for `impl=next`, both runtimes, 10/10.
- **7.6 Cross-version:** legacy client ↔ next daemon; `sessions.json` both ways; main + tray together.
- **7.7 Manual soak** (human, `Kermach-Next` installer): real Claude and Codex tabs, close/reopen, reboot-resume, sleep/wake, cache warm over an hour,
  update over running daemon, Stop All, stop daemon from tray, side by side with stable Kermach.
- **7.8 Cutover in `kermach-next`:** after 7.5–7.7, `next` becomes default in this branch; `KERMACH_DAEMON_IMPL=legacy` keeps the old one for comparison.

**Effect rules:** stable modules only; one version; `Data.TaggedError`; no empty catches (typed error or explicit logged ignore); no scattered `runPromise`.
**Metrics vs legacy:** cold start, RSS idle / 10 terminals, CPU idle, bundle size, memory growth (`t1752`).

---

## 8. Phase 5 — Docs and handoff

- `docs/migration-02-report.md` + `docs/migration-02-report.uk.md`: steps, versions used (incl. NSIS), typecheck baselines, golden list (ported / new /
  stale-not-ported), installer notes, channel changes (incl. updater and automations), metrics, **legacy bugs found** (file:line, repro), duplications,
  open questions.
- `docs/migration-02-sync-log.md` (§3); update `docs/architecture.md`.
- ADRs in `docs/adr/`: 0001 pnpm hoisted + Vite+ + TS 7; 0002 golden tests as gate; 0003 Effect daemon; 0004 channel identity.
- Don't propose how to return to `main` — that comes separately.

## 9. Deliverables

- [ ] Toolchain (pnpm hoisted, Vite+, TS 7); app runs unchanged; `daemon/` typechecks clean; layout check in CI
- [ ] READMEs EN + UK
- [ ] Channel `next` (data dir, pipe, AUMID, shortcuts, no legacy pipe, automations off, updater off)
- [ ] CI green; `Kermach-Next-Setup.exe` from `release-win`, smoke test incl. update over running instance; side by side with stable
- [ ] Golden: Tier A + new scenarios, 10/10 on legacy
- [ ] Effect daemon behind switch, 10/10, cross-version, soak, cutover in branch
- [ ] Report EN + UK, sync log, ADRs, architecture update
