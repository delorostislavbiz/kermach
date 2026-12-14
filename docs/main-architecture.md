# The architecture of main (target)

Status: accepted with ADR 0007 (`docs/adr/0007-main-architecture-and-ipc-contract.md`, accepted in
`docs/answers-04-s10.md`); written as the draft for S2 of `docs/plan-migration-04.md` (§3.4, last bullet). It gives the direction. Migration 04 carries it
out only where it converts code anyway. The rest is "Main Architecture Evolution", after Migration 05 (plan §8).

## 1. What main is

Main is the Electron main process of Kermach. It:

- holds the windows (Projects, project windows, the Dashboard), the tray icon and the menus;
- is the only client of the terminal daemon (`daemon/next`), apart from the CLI, the tray holder and the installer's
  stop script;
- hosts the main parts of plugins;
- touches the machine: files in the data folder and in project folders, git, the Task Scheduler through plugins,
  notifications, the registry, the network (updates, Telegram, agent limits).

It does not hold terminals. Terminal bytes pass through it on the way from the daemon to a window and never enter its
state.

## 2. Layers

Four layers, plus the entry. IPC and windows call the application. The application calls the domain. Both reach the machine only through ports they declare. The adapters implement those ports, and only the entry connects an adapter to a port.

| Layer | What it holds | May import |
|---|---|---|
| **Entry** (`main/main.ts`) | the start-up order, the process modes (`--automation`, `--automation-batch`, `--tray`), the `MainRuntime`, the wiring of ports to adapters | everything |
| **IPC and windows** (`main/ipc/`, `main/windows/`) | IPC adapters: decode with the contract, the sender check, the project taken from the sender's window, one call into the application, encode. Window creation, the tray, menus, dialogs, the clipboard | `electron`, `contract/`, the application layer |
| **Application** (`main/<domain>/service.ts`, Effect modules) | the use cases: open, restore, close a tab; add a project; make a copy; the pollers; the daemon link | the domain layer and the ports it declares; Effect |
| **Domain** (`main/<domain>/*.ts`, pure) | rules as pure functions: the launch spec of a tab, the tab view, the flag and path checks, the parsing of a process table or of a screen | nothing with I/O; `effect` `Schema` only |
| **Adapters** (`main/adapters/`) | the real ports: files (atomic write), child processes and process trees, the registry, PowerShell, HTTP, the daemon wire client and starter, and the thin Electron services | Node, `electron` (in `adapters/electron/` only) |

The rules:

1. Nothing in the domain or application layers imports `electron`, `node:fs`, `node:child_process` or `node:net`, or
   reads `process.env`. The test is `test/unit/main-layers.test.mts`. For `electron` it holds today: the modules that
   may load it are listed in `test/unit/main-electron.ts` (the entry, the windows, the IPC layer, the Electron
   adapters), with no application module among them and the list `IN_PLACE` empty. An application module converted in
   place that needs Electron declares a port, and its live one is a file of `adapters/electron/`, loaded at the first
   use (Migration 04 part B, item 14: settings, projects, notify, attention, tasks-badge, sound).
2. An IPC handler holds no algorithm. It calls one application function. The contract (`contract/`) types it.
3. A port is declared where it is used: in the application or domain module, as a TypeScript interface (plain code) or a
   `Context.Service` (Effect code). An adapter implements it. Tests give a fake.
4. Main reaches `plugins/`, `daemon/`, `renderer/`, `icons/` and `bin/` only through `main/paths.ts` (`appPath`). There are
   no relative paths across the app root and no `__dirname` outside that module. Whether a tree's build is older than its
   sources is asked of `build/stale-build.cjs` (plain JavaScript: its other loaders run before any build); the entry
   loads it through `appPath('build', …)`, and only where `main/` exists, so the installed app never does.
5. Effect only where code has a lifetime, timers, retries, timeouts or cleanup (plan §2). An Effect module keeps a plain
   facade for plain callers. No Effect module uses `setTimeout`, `setInterval`, a hand-made `new Promise` or an empty
   `catch`.
6. One `MainRuntime` in the app process (`main/runtime.ts`). The facades are the only places that run effects. The short
   processes (`--automation`, `--tray`, the CLI) make their own small runtime.

## 3. Folder layout (target)

```
main/
  main.ts                entry: order, modes, runtime, wiring
  app.ts                 the app after the mode branches (today main.js :44-679)
  hang-watch-first.ts    wrapSync, the first import
  paths.ts               APP_ROOT, appPath
  runtime.ts             MainRuntime, the facades' edge
  ipc/                   one adapter per RpcGroup of the contract:
                         projects.ts terminals.ts settings.ts plugins.ts windows.ts app.ts
  windows/               project-window, projects-window, dashboard-window, tray, menus, dialogs, window-state
  adapters/
    electron/            ElectronApp, ElectronNet; the live ports of settings, projects and the signals
    node/                files, processes, process-table, registry, powershell, http
    daemon/              wire client (successor of daemon/client.js), starter
  terminals/             launch-spec.ts (pure), tab-view.ts (pure), service.ts, store.ts,
                         dispatch.ts, agent-task.ts, codex-install.ts, conversations.ts
  daemon-link/           DaemonLink.ts (Effect), facade.ts
  projects/              projects.ts, new-project.ts, project-files.ts
  worktree/              Worktree (Effect), copy rules (pure)
  plugins/               plugins.ts (catalogue), lifecycles (Effect), bridge.ts (ctx for plugins)
  settings/              settings.ts, ui-themes.ts, tab-look.ts, i18n.ts
  limits/                CodexLimits, AgentLimits (Effect), providers/, claude-limits.ts
  telegram/              Telegram (Effect), messages (pure)
  updater/               Updater (Effect), release rules (pure: parseVersion, pickRelease, urlOk)
  agents/                catalogue, shell watcher
  notify/                notify.ts, toast-reg.ts, sound.ts, attention.ts
  diag/                  HangWatch (Effect), ExecWorker (Effect), diag-cpu.ts
  stop/                  stop-all.ts, own-daemon.ts (pure)
```

A domain gets its own folder where it has more than one file or a split between pure and I/O code. Small modules that are
only an adapter (`win-icon`, `window-buttons`, `paste-files`) stay single files in `windows/` or `adapters/`.

## 4. Per domain

| Domain | Pure part | Application | Adapters | Effect |
|---|---|---|---|---|
| terminals | launch spec, tab view, flag and folder rules, screen checks of the agent task | create, restore, close, restart, reorder, update; plugin calls; agent tasks | daemon port (through DaemonLink), tab store on files, conversation index, Codex install probe | no in 04 (waits on a `clock` port); later the waits of the agent task |
| daemon link | error mapping, the poll interval rule | ensure, the D-014 wait, t1220, reconnect, stop | wire client, starter | yes |
| projects | the v1→v2 migration, look checks (`checkLook`), path normalization | add, remove, remember, open a folder as a project | files | no |
| worktree | slug, target, the copy rules | create, remove, diff, save, merge a copy | git through processes | yes |
| plugins | `plugin.json` reading and `apiVersion` (S5) | the catalogue, the bridge `ctx`, instance lifecycles | `require` from disk | yes (lifecycles) |
| settings | defaults, limits of a plugin's bag | read, write, watch | files | no |
| limits | the parsing of each provider's answer | polls every 5 min | processes, HTTP, files | yes |
| telegram | message text, `scrub`, `askOf` | poll while something waits, send, the answer by button | HTTP, files (DPAPI through PowerShell) | yes |
| updater | version rules, the allowed URLs and pages | check on request, download, install | Electron `net`, files, the installer process | yes |
| diag | the summary of a profile | the hang watch, the exec worker threads | worker threads, inspector | yes |
| stop | `treeOf`, `sameNow`, `ownDaemon` | the full stop | process table, kill | no |

## 5. What Migration 04 carries out

Only where it converts code anyway (plan §3.4):

- the entry, `paths.ts`, `runtime.ts`, `hang-watch-first.ts` (S4, S7);
- `ipc/`: every handler as an adapter typed from `contract/` (S6);
- `daemon-link/`, `limits/` (the polls), `telegram/`, `updater/`, `worktree/`, `diag/`, the plugin lifecycles: the
  Effect modules of plan §2, each in its domain folder with its pure part split off where the code already has one (S7);
- `adapters/electron/` with `ElectronApp` and `ElectronNet`, and `adapters/node/` and `adapters/daemon/` for what those
  modules use (S7);
- `terminals/`: the split of `terminals.js` into the six parts (S8);
- `stop/own-daemon.ts`, for the full-stop fallback (S7);
- the import test, with an allowlist that only shrinks.

Every other module is converted to TypeScript **in place** in S8. That covers `projects*.js`, `settings.js`, `agents.js`,
`notify.js`, the windows and the tray. They are not moved or split.

## 6. Main Architecture Evolution (after 05)

- Move the remaining modules into their domain folders and split their pure parts (`projects-window.js` 648 lines,
  `settings.js` 629, `agents.js` 832).
- Built-in plugins reach main only through their `ctx` and the capabilities, never by `require('../../dist/main/…')`.
  When that holds, main can be one bundle (`dist/main.cjs`, plan §5) with the shared modules given to plugins by the host.
- Effect for the waits that stay plain in 04: the agent-task typing in `terminals/`, the shell watcher of `agents/`, the
  tray poll.
- The RPC transport decided by the spike at the start of 05 (plan §3.1, §8).
