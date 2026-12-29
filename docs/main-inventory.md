# Inventory of main (Migration 04, S1)

This document is step S1 of `docs/plan-migration-04.md`. It records `main` of the current code as it is, at commit 3f25f47 (the code of 1.1.1 plus documents). Nothing was changed and nothing was run. The inventory was made by reading the code: `main/*.js`, `main/preload.cjs`, `plugins/*/{main,app}.js`, `plugins/*/preload.cjs`, `renderer/*`, `daemon/client.js`, `bin/lib/kermach.js`, `test/golden/ported/*`. Paths are relative to the repository root.

Caveats:
- The answers of about 40 `auto:*` / `tasks:*` channels were read from the signatures only (marked "signature only").
- Callers were found by searching `window.kermach.<ns>.<method>` and the aliases (`host.bridge.browser`, `mdb`, `A`, `D`). This is a heuristic: a caller can be missed.
- The roadmap file names under the plugin's data folder (`patterns.js`, `grader.js:374-464`, `prompt.js:901`) were not expanded: only the folder is known. The line ranges of the records in `automations/run.js` are given as a range.
- The ported checks were classified by reading files, not by running them. The border of `t334-states` and `t127-codex` was set by their headers and `require` lines.

## Summary

| What | Count |
|---|---|
| `ipcMain.handle(` / `ipcMain.on(` lines in `main/*.js` | 97 |
| The same lines in `plugins/*` | 36 |
| All registration lines (the "133" of the plan) | 133 |
| Of them: lines that define a `handle(ch, fn)` wrapper (`automations/app.js:648`, `markdown/main.js:214`, `tasks/app.js:627`), not channels | 3 |
| Channels registered directly by `ipcMain.*('name', ...)` | 130 |
| Channels registered through the wrappers: tasks 31, automations 24, markdown 9 | 64 |
| **Channels in total (invoke + send + sync)** | **194** |
| `ipcMain.once`, `ipcMain.handleOnce`, `ipcMain.removeHandler`, `webContents.ipc.*` | 0 |
| By kind: invoke / send / sync | 161 / 20 / 13 |
| By owner: main | 89 |
| By owner: plugins (browser 20, dashboard 7, tasks 36, auto 29, markdown 11, history 1, credits 1) | 105 |
| Main to renderer event names | 28 |
| Preload members: 144 in 21 namespaces + 8 top-level; the one object is exposed twice, as `window.kermach` and `window.terminalus` | 144 + 8 |
| Subscriptions (wrappers over `ipcRenderer.on`) | 23 |
| Subscriptions that can unsubscribe | 12 |
| Subscriptions that cannot unsubscribe | 11 |
| Sync reads in the preload: five members and the `storage:legacy` read in the preload body | 6 |
| `host.bridge` lines in `plugins/*` (code, without 2 comment lines) | 24 |
| `host.bridge` member calls | about 85 |
| Capabilities derived | 12 |
| Daemon commands main sends | 15 |
| Daemon events main listens to | 8 |
| File groups main and plugins write | about 55 (about 45 inside the data folder) |
| Machine edges (rows) | 27 |
| Ported checks: start the app / daemon only / neither / without a script / helper folders | 4 / 13 / 2 / 2 / 3 |

Subscriptions that cannot unsubscribe (11): `win.onBlur`, `win.onFocus`, `projects.onChanged`, `project.onChanged`, `rail.onChanged`, `term.onHide`, `term.onData`, `term.onExit`, `term.onChanged`, `term.onLost`, `term.onShow`.

Sync reads needed before the first paint: `settings.look()` (colours, read first by `renderer/theme.js`), `settings.dict()` (language dictionary, `renderer/i18n.js`), `storage:legacy` (read in the preload before any page code, otherwise localStorage is empty). `tabIcons.list()` is read when `renderer/icons.js` loads, but is not needed at the very start. `settings.schemes()` and `settings.version()` are read only when the Settings dialog opens.

Machine edges that differ in channel next: Task Scheduler (switched off), notification registry key and toast ID (other ID and CLSID), notifications (other ID and CLSID), installer (update check answers "no release"), update check over the network (switched off). Other rows have no difference in code. Details are in section 6.

### Where the plan's numbers differ

- Plugin channels: 105, not "about 40". The plan counts only the direct registrations (20 + 7 + 5 + 5 + 2 + 1 + 1 = 41). The other 64 channels are registered through the `handle(ch, fn)` wrappers inside the plugins, so the search "ipcMain.handle" does not see them.
- tasks: 36 channels, plan says 5 (direct only; 31 more through `handle`).
- auto (automations): 29 channels, plan says 5 (direct only; 24 more through `handle`).
- markdown: 11 channels, plan says 2 (direct only; 9 more through `handle`).
- Capabilities: 12 derived, plan expects about 10.
- `host.bridge` call sites: the plan says "about 30". It matches the number of `host.bridge` lines (24) plus branches. Counted as calls of members it is about 85. The result depends on the way of counting.
- "133" is a number of registration lines, not of channels. Direct channels are 130 (133 minus 3 wrapper-definition lines).

## 1. IPC channels

Source: `main` of the repository, read only. The files viewed: `main/*.js`, `main/preload.cjs`, `plugins/*/{main,app}.js`, `plugins/*/preload.cjs`, `renderer/*`. Paths are relative to the repository root. The line number is the line of the `ipcMain.handle/on` call.

### How to read

- Kinds: **invoke** = `ipcMain.handle`. **send** = `ipcMain.on`; the page calls `ipcRenderer.send`; there is no answer. **sync** = `ipcMain.on` with `e.returnValue` (the page calls `ipcRenderer.sendSync`). **event** = main process to page (`webContents.send`).
- Sender check: `SA` = `sender.allowed(e, ch)` (`main/sender.js`: the main frame of a page from `renderer/` or of the `kermach-app` scheme; a refusal is `{error:'вызов не из окна программы'}` for invoke, `null`/`[]` for sync, a silent exit for send). `FW` = `fromWindow(e, ch)`: only the plugin's own window (`e.sender === win.webContents`, main frame, the file is the plugin page). `PO` = the project is taken from the sender window (`projectWindow.projectOf(e.sender)` / `projectOf(e.sender)`), not from an argument of the page. `GUEST` = the check of a `<webview>` guest by its own code. `EDITOR` = `editorOf` (the window of the snapshot editor).
- Column "callers": who calls the channel. The paths come from the search for `window.kermach.<ns>.<method>` and for the aliases (`host.bridge.browser`, `mdb`, `A`, `D`) in `renderer/` and `plugins/*/`. A plugin window calls a channel through its own `plugins/<id>/preload.cjs`; the shared bridge is `main/preload.cjs`.
- Column "args → answer": from the code. Where only the signature is visible (the body was not read), it is marked "signature only".
- A channel registered by the `handle(ch, fn)` wrapper inside a plugin is counted as a separate channel (the plan does not see such channels with the search "ipcMain.handle").

### 1.1 Totals

#### Count "133 → ?"

| What | Count |
|---|---|
| `ipcMain.handle(` / `ipcMain.on(` lines in `main/*.js` | 97 |
| The same lines in `plugins/*` | 36 |
| All registration lines (this is the "133" of the plan) | **133** |
| Of them: lines inside the `handle(ch, fn)` wrappers. They are not channels but the definition of the wrapper (`automations/app.js:648`, `markdown/main.js:214`, `tasks/app.js:627`) | 3 |
| Channels registered by direct `ipcMain.*('name', …)` | 130 |
| Channels registered through the wrappers: automations 24, markdown 9, tasks 31 | 64 |
| **Channels invoke + send + sync in total** | **194** |
| `ipcMain.once`, `ipcMain.handleOnce`, `ipcMain.removeHandler`, `webContents.ipc.*` | 0 |

The difference to the plan: "133" is the number of LINES, not of channels. Direct channels are 130 (minus 3 wrapper lines), plus 64 channels that plugins register through their `handle(...)` wrappers. In total 194.

Added to this are the "main to page" event channels (a separate table below) and one common pair `plugin:call` / `plugin:event`. The commands of all plugins that have a main part (git, limits, roadmap, files, stream, history…) go through this pair. Their commands (`handle(cmd,…)` in `plugins/*/main.js`) are not in this list of channels: they are not IPC channels, they are commands of one channel.

#### By kind (194 channels)

| Kind | Direct (130) | Through wrappers (64) | Total |
|---|---|---|---|
| invoke (handle) | 97 | 64 | **161** |
| send (on, no answer) | 20 | 0 | **20** |
| sync (on + returnValue) | 13 | 0 | **13** |

In `main/`: invoke 76, send 13, sync 8. In `plugins/`: invoke 21 direct + 64 through wrappers, send 7, sync 5.

Events "main to page" (unique channel names in the events table): 28. They are 14 common ones, `plugin:event`, and 13 of plugins (dashboard 1, auto 2, tasks 2, history 1, markdown 1, browser 6). In addition there are the guest channels of `<webview>` (after the events table).

#### By owner (194 channels)

| Owner | Channels | Of them direct | Where |
|---|---|---|---|
| main | 89 | 89 | `main/*.js` |
| browser | 20 | 20 | `plugins/browser/main.js` (plan: 20, same) |
| dashboard | 7 | 7 | `main/dashboard-window.js` (the file is in `main/`, but the channel is needed only by the plugin; plan: 7, same) |
| tasks | 36 | 5 | `plugins/tasks/app.js` (plan: 5, only direct ones counted; 31 more through `handle`) |
| auto (automations) | 29 | 5 | `plugins/automations/app.js` (plan: 5, only direct; 24 more through `handle`) |
| markdown | 11 | 2 | `plugins/markdown/main.js` (plan: 2; 9 more through `handle`) |
| history | 1 | 1 | `plugins/history/app.js` (plan: 1, same) |
| credits | 1 | 1 | `credits:grants` is in `main/main.js:137`, the body is in `plugins/credits/main.js` (plan: 1, same) |
| **Plugins in total** | **105** | 41 | the plan says "about 40" = only direct (20+7+5+5+2+1+1 = 41) |
| **main** | **89** | | |

So plugins own 105 channels, not about 40. The whole difference comes from 64 channels in the `handle(ch, fn)` wrappers (tasks 31, automations 24, markdown 9).

Some channels are registered by a plugin but called by the shared windows: `browser:disable`, `browser:views`, `browser:views-set` (called by `renderer/dialogs.js`; registration is `registerSwitch`, when the "Projects" window or a project window opens). Also `auto:summary`, `auto:open`, `tasks:summary`, `tasks:open`, `dashboard:open`, `history:waits` (called by `renderer/projects-page.js`).

#### Channels that plugins register themselves (by file)

- `plugins/automations/app.js`, 29: `auto:summary`, `auto:open`, `auto:look`, `auto:dict`, `auto:win`; through the `handle` wrapper (check `FW`): `auto:list`, `auto:spend-limit`, `auto:script`, `auto:script-ok`, `auto:perm`, `auto:perm-ok`, `auto:runs`, `auto:run`, `auto:copies`, `auto:copy`, `auto:save`, `auto:review`, `auto:review-ok`, `auto:templates`, `auto:from-template`, `auto:toggle`, `auto:delete`, `auto:login`, `auto:run-now`, `auto:stop`, `auto:continue`, `auto:compose`, `auto:batch-open`, `auto:folder`.
- `plugins/browser/main.js`, 20 (the list is in the table below).
- `plugins/history/app.js`: `history:waits`.
- `plugins/markdown/main.js`, 11: `markdown:watch`, `markdown:save-tabs` (direct), `markdown:resolve`, `:has`, `:read`, `:save`, `:list`, `:create`, `:pick`, `:image`, `:tabs` (wrapper).
- `plugins/tasks/app.js`, 36: `tasks:look`, `tasks:dict`, `tasks:win`, `tasks:summary`, `tasks:open`; through the wrapper: `list, missedClear, fold, done, quick, quickMany, prefs, parse, filter, get, edit, describe, comment, reopen, card, agents, solve, agentGo, move, sub, attachPick, detach, openFile, openUrl, log, history, remove, restore, undoDone, export, import`.
- `main/dashboard-window.js`, 7 (the dashboard plugin, but the file is in `main/`).
- Plugins with a main part and no own IPC channels (they go through `plugin:call`): git, limits, roadmap, files, stream, prompts, frame, credits (except `credits:grants`), and others. `plugins/history/main.js` also works through `plugin:call` (and from `callOutside`).

### 1.2 Tables by file (invoke / send / sync)

Columns: channel | kind | file:line | callers | args → answer | owner | sender check.

#### main/agents.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| agents:list | invoke | main/agents.js:787 | renderer/dialogs.js, renderer/project-page.js, plugins/browser/window.js | () → array of agents (`listAsync()`), `[]` on error | main | SA |
| agents:named | invoke | main/agents.js:792 | renderer/project-page.js | () → `[{name,description,mode,source}]` (`named(p.path)`), no project → `[]` | main | SA + PO |

#### main/api-key.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| apikey:get | invoke | main/api-key.js:245 | renderer/dialogs.js, renderer/project-page.js | () → `info()` (the key itself is not returned) | main | SA |
| apikey:save | invoke | main/api-key.js:246 | renderer/dialogs.js | patch → `save(patch)` (signature only) | main | SA |
| apikey:check | invoke | main/api-key.js:247 | renderer/dialogs.js | () → `check({cwd: homedir})` | main | SA |

#### main/dashboard-window.js (owner: dashboard)

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| dashboard:open | invoke | main/dashboard-window.js:210 | renderer/project-page.js (`t.dashboard.open`, header button) | () → `{ok:true}` | dashboard | SA |
| dashboard:look | sync | main/dashboard-window.js:215 | plugins/dashboard/preload.cjs → page.js | () → `settings.look()` or `null` | dashboard | FW |
| dashboard:dict | sync | main/dashboard-window.js:216 | plugins/dashboard/preload.cjs | () → `i18n.dict()` or `null` | dashboard | FW |
| dashboard:win | send | main/dashboard-window.js:217 | plugins/dashboard/preload.cjs | `'min'|'max'|'close'` → none | dashboard | FW |
| dashboard:list | invoke | main/dashboard-window.js:223 | plugins/dashboard/page.js | () → `{nodes, daemon, at}` / `{error}` | dashboard | FW |
| dashboard:project | invoke | main/dashboard-window.js:225 | plugins/dashboard/page.js | `id` → `{ok:true}` / `{error}` (the project must be pinned) | dashboard | FW |
| dashboard:tab | invoke | main/dashboard-window.js:237 | plugins/dashboard/page.js | `(id, sid)` → `{ok:true}` / `{error}` | dashboard | FW |

#### main/layout.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| layout:get | invoke | main/layout.js:47 | renderer/project-page.js | () → layout `clean(JSON)` or `null` | main | SA + PO |
| layout:set | invoke | main/layout.js:56 | renderer/project-page.js | data → `{ok:true}` / `{error}` | main | SA + PO |

#### main/legacy-storage.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| storage:legacy | sync | main/legacy-storage.js:63 | main/preload.cjs:8 (when the page loads) | () → `ready` (the localStorage snapshot) or `null` if already moved | main | SA |
| storage:legacy-done | send | main/legacy-storage.js:64 | main/preload.cjs:13 | () → writes the move mark | main | SA |

#### main/main.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| credits:grants | invoke | main/main.js:137 | renderer/dialogs.js (`apiKey.grants`) | `(op: 'list'|'add'|'remove', arg)` → `{...balanceNow, suggest}` / `{error}` | credits | SA |
| projects:window | invoke | main/main.js:276 | renderer/project-page.js | () → `{ok:true}` (opens the "Projects" window) | main | SA |
| projects:rail | invoke | main/main.js:305 (inside `rail()`) | renderer/project-page.js | () → `{current, projects:[{id,name,color,icon,image,openedAt,open,waiting,working,tabs,pinned,place}]}` | main | SA + PO (`current`) |
| projects:railOpen | send | main/main.js:336 | renderer/project-page.js | `id` → opens or brings forward the project window | main | SA |
| term:log | send | main/main.js:437 | renderer/project-page.js, renderer/terminal.js, plugins (through `kermach.log`) | `msg` → a line in main.log | main | SA |
| clip:write | send | main/main.js:444 | renderer/dialogs.js, project-page.js, terminal.js, plugins history/roadmap/stream (window.js) | `text` → into the clipboard | main | SA |
| clip:read | invoke | main/main.js:449 | renderer/project-page.js, renderer/terminal.js | () → `{text}` / `{}` / `{error}` (a picture → a path, by the code) | main | SA |
| link:has | invoke | main/main.js:513 | renderer/terminal.js, plugins/markdown/window.js | `target` → `{has, dir}` / `{has:false, error?}` | main | SA |
| link:open | invoke | main/main.js:521 | renderer/terminal.js, dialogs.js, plugins browser/git/limits/markdown/roadmap (window.js) | `(target, from?)` → `{}` / `{error}` | main | SA |
| link:project | invoke | main/main.js:569 | renderer/terminal.js | `target` → result of `projectsWindow.openFolder` (`{added?, error?}`) / `{error}` | main | SA |
| link:terminal | invoke | main/main.js:582 | renderer/terminal.js | `target` → `{}` / `{error}` | main | SA + PO |
| app:stop-all | invoke | main/main.js:631 | renderer/projects-page.js, renderer/dialogs.js | () → `stopAll()` (boolean or the result of the stop) | main | SA |
| app:autostart | invoke | main/main.js:640 | renderer/project-page.js | () → `''` / `'claude'|'codex'|'shell'` | main | SA |

#### main/plugin-bridge.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| plugin:call | invoke | main/plugin-bridge.js:236 | renderer/project-page.js (`t.plugin.call(id, cmd, ...args)`), plugin code of the page | `(id, cmd, args[])` → what the plugin's `handle(cmd,…)` returns / `{error}` / `{error, mainOff}` | main | SA + PO (the project is from the window; the plugin id is checked by `ID_RE`; the plugin must exist, be enabled and have `main`) |

#### main/plugins.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| plugins:list | invoke | main/plugins.js:111 | renderer/dialogs.js, renderer/project-page.js | () → `[{...plugin.json, enabled}]` | main | SA |

#### main/project-window.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| project:info | invoke | main/project-window.js:57 | renderer/project-page.js, plugins/frame/window.js | () → `{id,name,path,color,icon,image}` / `null` | main | SA + PO |
| win:icon | send | main/project-window.js:62 | renderer/project-page.js (`project.setIcon`) | `dataUrl` (`data:image/png;base64,…`) → sets the window icon, writes the icon file | main | SA + PO |

#### main/projects-window.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| projects:list | invoke | main/projects-window.js:182 | renderer/projects-page.js, plugins/history/window.js | () → `{groups, projects, counts, agents, kinds, states, collapsed, mode, section, bg}` | main | SA |
| projects:collapse | invoke | main/projects-window.js:190 | renderer/projects-page.js | `(keys[], shut)` → `{ok, collapsed}` / `{error}` | main | SA |
| projects:mode | invoke | main/projects-window.js:200 | renderer/projects-page.js | `'list'|'tiles'` → `{ok, mode}` / `{error}` | main | SA |
| projects:section | invoke | main/projects-window.js:208 | renderer/projects-page.js | `section` → `{ok, section}` / `{error}` | main | SA |
| projects:pick | invoke | main/projects-window.js:217 | renderer/projects-page.js | `kind ('new'|…)` → a path or `''` | main | SA |
| projects:add | invoke | main/projects-window.js:226 | renderer/projects-page.js | `dir` → result of `addFolder` (signature only) | main | SA |
| projects:orcaHas | invoke | main/projects-window.js:231 | renderer/projects-page.js | () → boolean | main | SA |
| projects:orcaImport | invoke | main/projects-window.js:235 | renderer/projects-page.js | () → result of `importFromOrca` / `{error}` | main | SA |
| projects:update | invoke | main/projects-window.js:243 | renderer/projects-page.js, plugins/git/window.js | `(id, look)` → `{ok:true}` / `{error}` (`bypass` only from the "Projects" window) | main | SA + "window == the list window" for `bypass` |
| projects:remove | invoke | main/projects-window.js:269 | renderer/projects-page.js | `id` → `{ok:true}` / `{error}` | main | SA |
| projects:canCopy | invoke | main/projects-window.js:280 | renderer/projects-page.js | `id` → boolean | main | SA |
| projects:copy | invoke | main/projects-window.js:287 | renderer/projects-page.js, plugins/git/window.js, plugins/git/multi.js | `id` → `{ok, project, copied}` / `{error}` | main | SA |
| projects:isCopy | invoke | main/projects-window.js:311 | renderer/projects-page.js | `id` → boolean | main | SA |
| projects:removeCopy | invoke | main/projects-window.js:318 | renderer/projects-page.js, plugins/git/window.js | `(id, force)` → `{ok, stopped, branch, branchDeleted}` / `{error, dirty?}` | main | SA |
| projects:canHistory | invoke | main/projects-window.js:358 | renderer/projects-page.js, renderer/project-page.js | `id` → `{git}` / `false` | main | SA |
| projects:enableHistory | invoke | main/projects-window.js:365 | renderer/projects-page.js, renderer/project-page.js | `id` → result of `git/enable.enable` / `{error}` | main | SA |
| projects:presets | invoke | main/projects-window.js:378 | renderer/projects-page.js | () → `{presets, fromFile, base}` | main | SA |
| projects:create | invoke | main/projects-window.js:385 | renderer/projects-page.js | `{name,dir,preset,git}` → `{ok, project, made, warn}` / `{field?, error}` | main | SA |
| projects:groupAdd | invoke | main/projects-window.js:421 | renderer/projects-page.js | `(name, projectId?)` → `{group,…}` / `{error}` | main | SA |
| projects:groupRename | invoke | main/projects-window.js:429 | renderer/projects-page.js | `(id, name)` → `{group}` / `{error}` | main | SA |
| projects:groupMove | invoke | main/projects-window.js:437 | renderer/projects-page.js | `(id, step)` → result of `moveGroup` / `{error}` | main | SA |
| projects:groupPlace | invoke | main/projects-window.js:445 | renderer/projects-page.js | `(id, index)` → `{ok:true}` / `{error}` | main | SA |
| projects:groupRemove | invoke | main/projects-window.js:460 | renderer/projects-page.js | `id` → `{moved,…}` / `{error}` | main | SA |
| projects:setGroup | invoke | main/projects-window.js:469 | renderer/projects-page.js | `(id, groupId|null)` → `{ok:true}` / `{error}` | main | SA |
| projects:open | send | main/projects-window.js:478 | renderer/projects-page.js, plugins/git/window.js, plugins/history/window.js | `id` → opens the project window | main | SA |

#### main/settings.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| settings:get | invoke | main/settings.js:581 | renderer/dialogs.js, plugins/browser/window.js | () → `plain(settings)` (also sets the window zoom) | main | SA |
| settings:set | invoke | main/settings.js:587 | renderer/dialogs.js, plugins/markdown/window.js | `patch` (or `{telegramOp}`) → `plain(settings)` / result of `telegram.op` | main | SA |
| settings:pickDir | invoke | main/settings.js:593 | renderer/dialogs.js | `'inboxDir'|'projectsBase'` → a path or `''` | main | SA |
| settings:dir | invoke | main/settings.js:604 | renderer/dialogs.js | `(key, value)` → settings / `{error}` | main | SA |
| settings:version | sync | main/settings.js:616 | renderer/dialogs.js | () → version from `package.json` / `null` | main | SA |
| settings:look | sync | main/settings.js:617 | renderer/theme.js | () → `look()` / `null` | main | SA |
| settings:schemes | sync | main/settings.js:619 | renderer/dialogs.js | () → `schemes()` / `[]` | main | SA |
| settings:dict | sync | main/settings.js:621 | renderer/i18n.js | () → `i18n.dict()` / `null` | main | SA |

#### main/tab-look.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| tabIcons:list | sync | main/tab-look.js:129 | renderer/icons.js | () → the list of own icons / `[]` | main | SA |
| tabIcons:add | invoke | main/tab-look.js:130 | main/preload.cjs (`tabIcons.add`; the calling page was not found by the alias; no call seen in `renderer/dialogs.js`) | `(text, name)` → `{list}` / `{error}` | main | SA |
| tabIcons:remove | invoke | main/tab-look.js:134 | main/preload.cjs (`tabIcons.remove`; call not found by the alias) | `id` → `{list}` / `{error}` | main | SA |

#### main/terminals.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| term:sleepState | invoke | main/terminals.js:2149 | renderer/dialogs.js | () → `{refused}` | main | SA |
| term:list | invoke | main/terminals.js:2156 | renderer/project-page.js | `{open?, cols, rows}` → `{sessions:[…]}` / `{error}` | main | SA + PO |
| term:create | invoke | main/terminals.js:2190 | renderer/project-page.js | `{kind, cols, rows, opts}` → `{session}` / `{error}` | main | SA + PO |
| term:attach | invoke | main/terminals.js:2277 | renderer/project-page.js | `{sid, cols, rows}` → `{ok:true}` / `{error}` | main | SA + PO |
| term:update | invoke | main/terminals.js:2324 | renderer/project-page.js | `{sid, fields}` → `{ok, fields}` / `{error}` | main | SA + PO |
| term:seen | send | main/terminals.js:2343 | renderer/project-page.js | `{sid}` → none (tells the daemon "was looked at") | main | SA + PO |
| term:unhide | invoke | main/terminals.js:2350 | renderer/project-page.js | `{sid}` → result of `showFromPlugin` | main | SA + PO |
| term:hide | invoke | main/terminals.js:2357 | renderer/project-page.js | `{sid}` → result of `hideFromPlugin` | main | SA + PO |
| term:warm | invoke | main/terminals.js:2364 | renderer/project-page.js | `{sid, on}` → `{ok:true}` / `{error}` | main | SA + PO |
| term:ctxWin | invoke | main/terminals.js:2394 | renderer/project-page.js | `{sid, value}` → `{ok, ctxWin, ctxRun}` / `{error}` | main | SA + PO |
| term:ctxDefault | invoke | main/terminals.js:2412 | renderer/project-page.js | () → `{value}` | main | SA |
| term:restart | invoke | main/terminals.js:2421 | renderer/project-page.js | `{sid, cols, rows}` → `{ok:true}` / `{error}` | main | SA + PO |
| codexHook:status | invoke | main/terminals.js:2458 | renderer/dialogs.js | () → `codexCheck` | main | SA |
| codexHook:recheck | invoke | main/terminals.js:2459 | renderer/dialogs.js | () → `codexCheck` / `{error}` | main | SA |
| term:reorder | invoke | main/terminals.js:2470 | renderer/project-page.js | `{sids[]}` → `{ok, changed}` / `{error}` | main | SA + PO |
| term:close | invoke | main/terminals.js:2483 | renderer/project-page.js (`t.term.close`), plugins/roadmap/window.js | `{sid}` → `{ok:true}` / `{error}` | main | SA + PO |
| term:write | send | main/terminals.js:2521 | renderer/project-page.js, renderer/terminal.js | `{sid, data}` → none (only into terminals the window is attached to) | main | SA (+ the window's subscription to the sid) |
| term:paste | invoke | main/terminals.js:2529 | renderer/project-page.js, renderer/terminal.js | `{sid, text, mode}` → boolean (on a sender refusal `false`, not `refused()`) | main | SA (+ the window's subscription to the sid) |
| term:image | invoke | main/terminals.js:2538 | renderer/terminal.js | `{sid, n}` → a picture / `{missing:true}` | main | SA + PO |
| term:resize | send | main/terminals.js:2547 | renderer/project-page.js, renderer/terminal.js | `{sid, cols, rows}` → none | main | SA (+ the window's subscription to the sid) |

#### main/update.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| update:check | invoke | main/update.js:459 | renderer/dialogs.js (`window.kermach.update`) | () → `{state, …}` | main | SA |
| update:download | invoke | main/update.js:465 | renderer/dialogs.js | () → `{ok,…}` (progress goes as the event `update:progress`) | main | SA |
| update:cancel | invoke | main/update.js:482 | renderer/dialogs.js:1569 | () → `{}` | main | SA |
| update:install | invoke | main/update.js:488 | renderer/dialogs.js | () → `install()` | main | SA |
| update:open | invoke | main/update.js:489 | renderer/dialogs.js | () → `openPage()` | main | SA |

#### main/window-buttons.js

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| win:min | send | main/window-buttons.js:12 | renderer/project-page.js, renderer/projects-page.js | () → minimizes the sender window | main | SA |
| win:max | send | main/window-buttons.js:16 | the same | () → maximizes / restores | main | SA |
| win:close | send | main/window-buttons.js:21 | the same | () → closes the window | main | SA |

#### plugins/automations/app.js (owner: auto)

Direct (5): `auto:summary`, `auto:open` are called by `renderer/projects-page.js` (check SA); `auto:look`, `auto:dict`, `auto:win` by the plugin window (check FW). The other 24 go through the `handle` wrapper (app.js:648), which checks `FW`; an error of the body becomes `{error}` and a line in the log. The answer of the body comes through `fn(...)`.

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| auto:summary | invoke | plugins/automations/app.js:627 | renderer/projects-page.js (`auto.summary`) | `project?` → `summary(project)` / `{off:true}` | auto | SA |
| auto:open | invoke | plugins/automations/app.js:632 | renderer/projects-page.js | `{project?}` → `{ok:true}` | auto | SA |
| auto:look | sync | :639 | plugins/automations/preload.cjs | () → `settings.look()` / `null` | auto | FW |
| auto:dict | sync | :640 | the same | () → `i18n.dict()` / `null` | auto | FW |
| auto:win | send | :641 | the same | `'min'|'max'|'close'` | auto | FW |
| auto:list | invoke | :655 | plugins/automations/page.js (`A.list`) | () → `{...listAll(), agents, codexModels, codexDefault, keySet, spend}` | auto | FW |
| auto:spend-limit | invoke | :657 | page.js (`A.spendLimit`) | `v` → `{ok, spend}` / `{error}` | auto | FW |
| auto:script | invoke | :665 | page.js (`A.script`) | `dir` → `{kind,runner,path,outside,text,hash,code,error,at,net,agent,foreign}` / `{error}` | auto | FW |
| auto:script-ok | invoke | :675 | page.js (`A.scriptOk`) | `(dir, hash, net[])` → signature only (`store.approveScript`) | auto | FW |
| auto:perm | invoke | :685 | page.js (`A.perm`) | `(dir, kind, name)` → signature only | auto | FW |
| auto:perm-ok | invoke | :700 | page.js (`A.permOk`) | `(dir, kind, name, hash)` → signature only | auto | FW |
| auto:runs | invoke | :713 | page.js (`A.runs`) | `dir` → signature only | auto | FW |
| auto:run | invoke | :717 | page.js (`A.run`) | `(dir, stamp)` → signature only | auto | FW |
| auto:copies | invoke | :733 | page.js (`A.copies`) | `dir` → signature only | auto | FW |
| auto:copy | invoke | :739 | page.js (`A.copy`) | `(dir, stamp, what)` → signature only | auto | FW |
| auto:save | invoke | :754 | page.js (`A.save`) | `form` → signature only | auto | FW |
| auto:review | invoke | :811 | page.js (`A.review`) | `dir` → signature only | auto | FW |
| auto:review-ok | invoke | :828 | page.js (`A.reviewOk`) | `(dir, hash)` → signature only | auto | FW |
| auto:templates | invoke | :845 | page.js (`A.templates`) | () → `templates.list(i18n.t,'*')` | auto | FW |
| auto:from-template | invoke | :846 | page.js (`A.fromTemplate`) | `(id, project)` → signature only | auto | FW |
| auto:toggle | invoke | :866 | page.js (`A.toggle`) | `(dir, on)` → signature only | auto | FW |
| auto:delete | invoke | :879 | page.js (`A.remove`) | `dir` → signature only | auto | FW |
| auto:login | invoke | :891 | page.js (`A.login`) | `(project, url)` → signature only | auto | FW |
| auto:run-now | invoke | :901 | page.js (`A.runNow`) | `dir` → signature only | auto | FW |
| auto:stop | invoke | :911 | page.js (`A.stop`) | `dir` → signature only | auto | FW |
| auto:continue | invoke | :985 | page.js (`A.resume`) | `(dir, stamp)` → signature only | auto | FW |
| auto:compose | invoke | :1015 | page.js (`A.compose`) | `(text, project)` → signature only | auto | FW |
| auto:batch-open | invoke | :1055 | page.js (`A.batchOpen`) | `(dir, stamp)` → signature only | auto | FW |
| auto:folder | invoke | :1075 | page.js (`A.folder`) | `(dir, stamp)` → signature only | auto | FW |

For the rows with ":NNN" the file is the same: `plugins/automations/app.js`.

#### plugins/browser/main.js (owner: browser, 20)

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| browser:disable | invoke | plugins/browser/main.js:512 | renderer/dialogs.js | () → `{ok:true}` / `{ok:false}` (confirmation dialog) / `{error}` | browser | SA |
| browser:views | invoke | :539 | renderer/dialogs.js | () → `getViews()` | browser | SA |
| browser:views-set | invoke | :540 | renderer/dialogs.js | `patch` → `setViews(patch)` | browser | SA |
| browser:marks | invoke | :568 | plugins/browser/window.js (`host.bridge.browser.marks`) | () → `marks.state(projectId)` / `{error}` | browser | SA + PO |
| browser:marks-set | invoke | :573 | window.js (`setMarks`) | `list` / `{marks, folders}` → `marks.set(...)` | browser | SA + PO |
| browser:perms | invoke | :582 | window.js | () → `perms.get(id)` / `{error}` | browser | SA + PO |
| browser:perms-set | invoke | :587 | window.js | `patch` → `perms.set(...)` | browser | SA + PO |
| browser:shared | invoke | :608 | window.js | () → `{on, partition}` / `{error}` | browser | SA + PO |
| browser:shared-set | invoke | :613 | window.js | `want:boolean` → `{on, partition, moved}` / `{error}` | browser | SA + PO |
| browser:list | invoke | :646 | window.js | () → `{partition, tabs}` / `{error}` | browser | SA + PO |
| browser:save | send | :654 | window.js | `(tabs[], blank:int)` → none (writes the tabs file) | browser | SA + PO |
| browser:shot | invoke | :672 | window.js | `guestId` → `{path}` / `{error}` | browser | SA + GUEST (`guestOf`: a webview of this window) |
| browser:edit-open | invoke | :699 | plugins/browser/editor.js (editor-preload.cjs) | () → `{image,width,height,scale,look}` | browser | EDITOR |
| browser:edit-done | invoke | :705 | editor.js | `bytes` (PNG) → `{ok:true}` / `{error}` | browser | EDITOR |
| browser:edit-cancel | send | :713 | editor.js | () → none | browser | EDITOR |
| browser:edit-dict | sync | :718 | editor-preload.cjs | () → `i18n.dict()` / `null` | browser | EDITOR |
| browser:view | invoke | :721 | window.js | `(guestId, 'desktop'|kind)` → `{kind,size,zoom,changed}` / `{error}` | browser | SA + GUEST |
| browser:download-answer | invoke | :737 | window.js | `(id, yes)` → `{}` / `{error}` | browser | SA + "the record belongs to this window" |
| browser:pick | invoke | :745 | window.js | `(guestId, on)` → `{text,short,selector,rect}` / `{cancelled}` / `{error}` | browser | SA + GUEST |
| browser:picked | send | :765 | plugins/browser/guest-preload.cjs (from the `<webview>`) | `descr|null` → ends the wait of `browser:pick` | browser | GUEST (only the webview whose host is the window that waits for the pick; `sender.allowed` is not called, by construction: the guest is outside `renderer/`) |

#### plugins/history/app.js (owner: history)

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| history:waits | invoke | plugins/history/app.js:37 | renderer/projects-page.js (`history.waits`) | `fresh:boolean` → `bridge.callOutside('history','waitCounts',…)` / `{off:true}` | history | SA |

#### plugins/markdown/main.js (owner: markdown)

All invoke channels go through the wrapper `handle(ch, fn, offOk)` (:214): `SA` + "the plugin is enabled" (otherwise `OFF`; `offOk` means it works also when the plugin is off: `markdown:has`, `markdown:save`). An error of the body becomes `{ok:false, error}`.

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| markdown:resolve | invoke | plugins/markdown/main.js:220 | plugins/markdown/window.js (`host.bridge.markdown`) | `target` → `resolveTarget(...)` | markdown | SA + PO |
| markdown:has | invoke | :223 | window.js, `w.kermach.markdown.has` | `name` → `{ok:true, has}` | markdown | SA + PO |
| markdown:read | invoke | :230 | window.js | `file` → `{ok, text, eol, mixed, bom, mtimeMs, size}` / `{ok:false, error}` | markdown | SA + the list of paths allowed to the window |
| markdown:save | invoke | :244 | window.js | `(file, text, eol, bom)` → `{ok, mtimeMs, size}` / `{ok:false,error}` | markdown | SA + the list of paths allowed to the window |
| markdown:watch | send | :255 | window.js | `(file, onOff)` → none (polls mtime; sends `markdown:changed`) | markdown | SA + the list of allowed paths |
| markdown:list | invoke | :271 | window.js | () → `{ok, root, files}` | markdown | SA + PO |
| markdown:create | invoke | :277 | window.js | `name` → `{ok, path, existed}` | markdown | SA + PO |
| markdown:pick | invoke | :296 | window.js | () → `resolveTarget` / `{ok:false, canceled}` | markdown | SA + PO |
| markdown:image | invoke | :306 | window.js | `(file, src)` → `{ok, url:'data:…'}` / `{ok:false,error}` | markdown | SA + the list of allowed paths |
| markdown:tabs | invoke | :321 | window.js | () → `{ok, tabs:[{path,pos,view,icon,color}]}` | markdown | SA + PO |
| markdown:save-tabs | send | :339 | window.js | `list[]` (up to 100) → none (writes `tabs/<id>.markdown.json`) | markdown | SA + PO |

#### plugins/tasks/app.js (owner: tasks)

Direct 5 + 31 through the `handle` wrapper (:627, check `FW`; an error of the body becomes `{error}`; the project from the window `known(p)` must be from the Kermach list). The plugin window is `plugins/tasks/page.js` through `plugins/tasks/preload.cjs`.

| channel | kind | file:line | callers | args → answer | owner | sender check |
|---|---|---|---|---|---|---|
| tasks:look | sync | plugins/tasks/app.js:609 | tasks/preload.cjs | () → `settings.look()` / `null` | tasks | FW |
| tasks:dict | sync | :610 | the same | () → `i18n.dict()` / `null` | tasks | FW |
| tasks:win | send | :611 | the same | `'min'|'max'|'close'` | tasks | FW |
| tasks:summary | invoke | :618 | renderer/projects-page.js (`t.tasks.summary`) | () → `summary('')` / `{off:true}` | tasks | SA |
| tasks:open | invoke | :622 | renderer/projects-page.js (`t.tasks.open`) | () → `open('')` | tasks | SA |
| tasks:list | invoke | :633 | tasks/page.js | () → `listAll()` | tasks | FW |
| tasks:missedClear | invoke | :634 | page.js | () → `{ok:true}` | tasks | FW |
| tasks:fold | invoke | :635 | page.js | `(project, id, on)` → `{ok:true}` | tasks | FW |
| tasks:done | invoke | :636 | page.js | `(project, id)` → `store.done(...)` | tasks | FW |
| tasks:quick | invoke | :637 | page.js | `(text, current, {nodate})` → `quick(...)` | tasks | FW |
| tasks:quickMany | invoke | :638 | page.js | `(lines, current)` → `quickMany(...)` | tasks | FW |
| tasks:prefs | invoke | :639 | page.js | `patch` → `prefsSet(patch)` | tasks | FW |
| tasks:parse | invoke | :641 | page.js | `(text, {quick,nodate})` → `{rest, plain, deadline, …}` | tasks | FW |
| tasks:filter | invoke | :648 | page.js | `(name, query)` → `filterSet(...)` | tasks | FW |
| tasks:get | invoke | :650 | page.js | `(project, id)` → signature only | tasks | FW |
| tasks:edit | invoke | :655 | page.js | `(project, id, set)` → `{changed}` | tasks | FW |
| tasks:describe | invoke | :656 | page.js | `(project, id, text)` → `{changed}` | tasks | FW |
| tasks:comment | invoke | :657 | page.js | `(project, id, text)` → `{line}` | tasks | FW |
| tasks:reopen | invoke | :658 | page.js | `(project, id)` → `{changed}` | tasks | FW |
| tasks:card | invoke | :659 | page.js | `(project, id)` → `{card}` | tasks | FW |
| tasks:agents | invoke | :661 | page.js | () → `agentsReady()` | tasks | FW |
| tasks:solve | invoke | :662 | page.js | `(project, id, agent)` → `solve(...)` | tasks | FW |
| tasks:agentGo | invoke | :663 | page.js | `(project, id)` → `agentGo(...)` | tasks | FW |
| tasks:move | invoke | :664 | page.js | `(project, id, to)` → `{changed}` | tasks | FW |
| tasks:sub | invoke | :665 | page.js | `(project, parent, text)` → signature only | tasks | FW |
| tasks:attachPick | invoke | :676 | page.js | `(project, id)` → signature only (file choice dialog) | tasks | FW |
| tasks:detach | invoke | :688 | page.js | `(project, id, name)` → `{ok}` | tasks | FW |
| tasks:openFile | invoke | :689 | page.js | `(project, id, name)` → signature only | tasks | FW |
| tasks:openUrl | invoke | :707 | page.js | `url` → signature only | tasks | FW |
| tasks:log | invoke | :714 | page.js | `(project, month)` → signature only | tasks | FW |
| tasks:history | invoke | :719 | page.js | `(project, id)` → `store.historyOf(...)` | tasks | FW |
| tasks:remove | invoke | :720 | page.js | `(project, id)` → `{removed}` | tasks | FW |
| tasks:restore | invoke | :721 | page.js | `(project, ids[])` → `{restored}` | tasks | FW |
| tasks:undoDone | invoke | :722 | page.js | `(project, id, was)` → signature only | tasks | FW |
| tasks:export | invoke | :727 | page.js | `(project, id?)` → `{csv}` | tasks | FW |
| tasks:import | invoke | :728 | page.js | `(project, text, parent?)` → `{ids}` | tasks | FW |

### 1.3 Events "main process to page"

Channels the page subscribes to through `ipcRenderer.on` (preload). They are sent by the main process and by plugins.

| channel | sender (file:line) | to whom | payload | subscriber |
|---|---|---|---|---|
| settings:changed | main/settings.js:348 (`apply`) | all windows (`pages()`, getType()==='window') | `plain(settings)` | preload `settings.onChanged`; renderer/dialogs.js, i18n.js, project-page.js, projects-page.js, theme.js; plugins/browser/window.js; plugin windows (editor, automations, dashboard, tasks) |
| projects:changed | main/projects-window.js:71 | the "Projects" window | none | projects-page.js |
| project:changed | main/projects-window.js:265 | the project window (`pwin`) | none | project-page.js, plugins/frame/window.js |
| projects:railChanged | main/main.js:298 | project windows | none | project-page.js (`rail.onChanged`) |
| win:blur / win:focus | main/project-window.js:125, :127 | the project window | none | preload `win.onBlur/onFocus`; plugins/frame/window.js |
| term:data | main/terminals.js:1863, :1866 | the window attached to the sid | `{sid, data}` | project-page.js, terminal.js |
| term:exit | main/terminals.js:2091 | watching windows | `{sid, code, state}` | project-page.js |
| term:changed | main/terminals.js:1200, 2028, 2060, 2064, 2085, 2092, 2103, 2109, 2452 | project windows | none | project-page.js |
| term:lost | main/terminals.js:2100 | all project windows | none | project-page.js |
| term:show | main/terminals.js:1351, 1378, 1673, 1787; main/notify.js:243, 267; main/project-window.js:155 | the project window | `{sid}` | project-page.js |
| term:hide | main/terminals.js:1816 | the project window | `{sid}` | project-page.js |
| update:progress | main/update.js:471 | the window that started the download | percent | renderer/dialogs.js |
| tabIcons:changed | main/tab-look.js:128 | all windows | the list of icons | renderer/icons.js |
| dashboard:changed | main/dashboard-window.js:119 | the "Dashboard" window | `{nodes, daemon, at}` | plugins/dashboard/page.js |
| plugin:event | main/plugin-bridge.js:146 (`ctx.send` of the plugin) | the project window | `{id, event, payload}` | `plugin.on(id, event, cb)` in project-page.js; example: roadmap |
| auto:changed | plugins/automations/app.js:301 | all windows (type 'window') | none | renderer/projects-page.js, plugins/automations/page.js |
| auto:filter | plugins/automations/app.js:427 | the automations window | filter | plugins/automations/page.js (`A.onFilter`) |
| tasks:changed | plugins/tasks/app.js:351, 429, 475, 595, 608 | the "Tasks" window | none | plugins/tasks/page.js |
| tasks:pick | plugins/tasks/app.js:493 | the "Tasks" window | `(pick, pickTask, pickView)` | plugins/tasks/page.js (`onPick`) |
| history:changed | plugins/history/app.js:27 | `to` (the last caller of `history:waits`) | none | renderer/projects-page.js |
| markdown:changed | plugins/markdown/main.js:265 | the window that subscribed to the file (`watch`) | `file` | plugins/markdown/window.js |
| browser:views | plugins/browser/main.js:192 | all windows | `views` | preload `browser.onViews` (the calling file was not searched) |
| browser:marks | plugins/browser/main.js:565 | windows of the same project (except the author) | `{marks, folders}` | `browser.onMarks` (window.js) |
| browser:perms | plugins/browser/main.js:597 | windows of the same project | perms | `browser.onPerms` |
| browser:shared | plugins/browser/main.js:642 | windows of the same project | `{on, partition}` | `browser.onShared` |
| browser:download | plugins/browser/main.js:357, 474, 483 | the window that owns the download (`wc`) | `{state, name, received?, total?}` | guest-preload (`sendToHost`) → window.js |
| browser:open | plugins/browser/main.js:867 | the host window | `{guest, url, activate, human}` | `browser.onOpen` (window.js) |

Guest events of `<webview>` (main to guest): `browser:marks-show` (browser/window.js:794 through `s.view.send`), `browser:pick-arm`, `browser:pick-off` (main.js:751, 762), `browser:tab-key` (main.js:843, 850). The guest answers through `ipcRenderer.send('browser:picked')` and `sendToHost('browser:tab-key' / 'browser:download')` (`plugins/browser/guest-preload.cjs`).

Events of plugins through `plugin:event` (`ctx.send(event, payload)`): roadmap (`main`, `companions`, `waveClose`, `bgStop`, `runClose`, `board`; roadmap/main.js:1243, 1310, 2397, 2460, 3117, 5064, 5959, 6115, 6162, 6323, 6471), limits (`continue`; limits/continue.js:425), history (`changed`; history/main.js:325, 752; they go through `outsideHooks` to `history:changed`).

Other `send(...)` calls in `terminals.js` (`c.send('write'|'resize')`) and `telegram.js` (`reply`) are commands to the daemon and Telegram messages, not window IPC.

### 1.4 Remarks and doubts

- Of the 194 channels, one has no `sender.allowed` or `fromWindow`/`editorOf`: `browser:picked` (it checks the guest by its own code). All the others check the sender.
- On the window level all `term:*` use `PO` (the project from the window), except `term:write/paste/resize`; their protection is the window's subscription to that sid.
- A plugin window (`auto:*`, `tasks:*`, `dashboard:*`) is open only to its own window (`FW`); the shared channels `settings:*` / `win:*` do not answer it: each window has its own `look/dict/win`.
- Pages call channels only through `window.kermach` (also `window.terminalus`, `main/preload.cjs:274, 276`). In `renderer/` and `daemon/` there is no `ipcRenderer`/`ipcMain` at all.

## 2. The preload

`main/preload.cjs` has 276 lines. One object `bridge` is exposed twice: `window.kermach` and `window.terminalus` (the old name before t1307, "before 1.0", for user plugins).

Before the object, at load: if `location.protocol === 'kermach-app:'` and there is no `kermach.legacy` in localStorage, it does `sendSync('storage:legacy')` (the 6th sync read, not part of the object) and after the move `send('storage:legacy-done')`.

In total there are 144 function members in 21 namespaces (21 namespaces + 8 top-level members).

### 2.1 Members by namespace

| Namespace | Members → call (channel) |
|---|---|
| win | minimize send win:min; maximize send win:max; close send win:close; onBlur on win:blur; onFocus on win:focus |
| app | stopAll invoke app:stop-all; autostart invoke app:autostart |
| projects (27) | list projects:list; pickFolder projects:pick; presets projects:presets; create projects:create; add projects:add; orcaHas projects:orcaHas; orcaImport projects:orcaImport; open SEND projects:open; window projects:window; update projects:update; remove projects:remove; canCopy projects:canCopy; copy projects:copy; isCopy projects:isCopy; removeCopy projects:removeCopy; canHistory projects:canHistory; enableHistory projects:enableHistory; collapse projects:collapse; setMode projects:mode; setSection projects:section; groupPlace/groupAdd/groupRename/groupMove/groupRemove projects:group*; setGroup projects:setGroup; onChanged on projects:changed |
| project (3) | info invoke project:info; setIcon send win:icon; onChanged on project:changed |
| rail (3) | list invoke projects:rail; open send projects:railOpen; onChanged on projects:railChanged |
| layout (2) | get layout:get; set layout:set |
| term (24) | list term:list; sleepState term:sleepState; create term:create; attach term:attach; write SEND term:write; paste term:paste; image term:image; resize SEND term:resize; update term:update; close term:close; reorder term:reorder; unhide term:unhide; seen SEND term:seen; hide term:hide; warm term:warm; ctxWin term:ctxWin; ctxDefault term:ctxDefault; restart term:restart; onHide/onData/onExit/onChanged/onLost/onShow = on term:hide/data/exit/changed/lost/show |
| plugins (1) | list invoke plugins:list |
| plugin (2) | call invoke plugin:call (id, cmd, args[]); on = on plugin:event with a filter on id+event, returns an unsubscribe function |
| auto (3) | summary auto:summary; open auto:open; onChanged on auto:changed (with unsubscribe); only the automations plugin |
| tasks (2) | summary tasks:summary; open tasks:open; only the tasks plugin |
| dashboard (1) | open dashboard:open |
| history (2) | waits history:waits; onChanged on history:changed (with unsubscribe); only history |
| markdown (12) | resolve, has, read, save, list, create, pick, image, tabs = invoke markdown:*; watch SEND markdown:watch; saveTabs SEND markdown:save-tabs; onChanged on markdown:changed (with unsubscribe); only markdown |
| browser (20) | list, shot, pick, downloadAnswer (browser:download-answer), disable, view, views, setViews (browser:views-set), marks, setMarks (browser:marks-set), perms, setPerms (browser:perms-set), shared, setShared (browser:shared-set) = invoke; save SEND browser:save; onOpen/onViews/onMarks/onPerms/onShared = on browser:open/views/marks/perms/shared (with unsubscribe); only browser |
| settings (9) | get settings:get; set settings:set; pickDir settings:pickDir; dir settings:dir; look/schemes/dict/version = SENDSYNC settings:look/schemes/dict/version; onChanged on settings:changed (with unsubscribe) |
| update (6) | check, download, cancel, install, open = invoke update:*; onProgress on update:progress (with unsubscribe) |
| apiKey (4) | get apikey:get; save apikey:save; check apikey:check; grants credits:grants |
| agents (2) | list agents:list; named agents:named |
| codexHook (2) | status codexHook:status; recheck codexHook:recheck |
| tabIcons (4) | list SENDSYNC tabIcons:list; add tabIcons:add; remove tabIcons:remove; onChanged on tabIcons:changed (with unsubscribe) |
| top level (8) | log send term:log; filePath = webUtils.getPathForFile(file) (no IPC); openLink invoke link:open (target, from); linkHas link:has; linkProject link:project; linkTerminal link:terminal; clipRead invoke clip:read; clipWrite SEND clip:write |

Channels: invoke is the main mass. Send (no answer): win:min/max/close/icon, projects:open, projects:railOpen, term:write/resize/seen/log, markdown:watch, markdown:save-tabs, browser:save, clip:write, storage:legacy-done.

### 2.2 (a) Subscriptions: 23 wrappers over `ipcRenderer.on`

Confirmed: 23. Only 12 can unsubscribe. In the other 11 the function returns the result of `ipcRenderer.on` (the `ipcRenderer` itself, and the callback is wrapped in an arrow function with no reference), so the page cannot unsubscribe.

| # | Member | Channel | Returns an unsubscribe? |
|---|---|---|---|
| 1 | win.onBlur | win:blur | no (returns ipcRenderer) |
| 2 | win.onFocus | win:focus | no |
| 3 | projects.onChanged | projects:changed | no |
| 4 | project.onChanged | project:changed | no |
| 5 | rail.onChanged | projects:railChanged | no |
| 6 | term.onHide | term:hide | no |
| 7 | term.onData | term:data | no |
| 8 | term.onExit | term:exit | no |
| 9 | term.onChanged | term:changed | no |
| 10 | term.onLost | term:lost | no |
| 11 | term.onShow | term:show | no |
| 12 | plugin.on | plugin:event | yes |
| 13 | auto.onChanged | auto:changed | yes |
| 14 | history.onChanged | history:changed | yes |
| 15 | markdown.onChanged | markdown:changed | yes |
| 16-20 | browser.onOpen / onViews / onMarks / onPerms / onShared | browser:open / views / marks / perms / shared | yes (all 5) |
| 21 | settings.onChanged | settings:changed | yes |
| 22 | update.onProgress | update:progress | yes |
| 23 | tabIcons.onChanged | tabIcons:changed | yes |

Total: without unsubscribe 11 (win 2, projects, project, rail, term 6); with unsubscribe 12.

### 2.3 (b) Sync reads: 5 members + 1 in the preload body

| Member | Channel | Who reads | Before the first paint? |
|---|---|---|---|
| settings.look() | settings:look | renderer/theme.js:102 (`ask`); theme.js is the first script in index.html:8 and projects.html:8 | Yes: "sets colours before the paint" (comment in the preload and theme.js:3) |
| settings.dict() | settings:dict | renderer/i18n.js:82 (`ask`); index.html:9, projects.html:9 | Yes: the language dictionary before the paint |
| tabIcons.list() | tabIcons:list | renderer/icons.js:427 `setOwn(bridge.tabIcons.list())`; icons.js is at index.html:205, projects.html:187 (bottom of the page) | Needed when the tab icons are built; not needed at the very start, but read when icons.js loads |
| settings.schemes() | settings:schemes | renderer/dialogs.js:905 (the theme list in Settings) | No, when the dialog opens |
| settings.version() | settings:version | renderer/dialogs.js:1464 (the version line at the bottom of Settings) | No, when the dialog opens |
| storage:legacy | storage:legacy | the preload itself, once, on `kermach-app:` without the mark kermach.legacy | Yes: before the page code (otherwise localStorage is empty) |

Note: other windows have their own sync channels of the same pattern (auto:look/auto:dict, tasks:look/dict, dashboard:look/dict, browser:edit-dict). They have their own preload (`plugins/*/preload.cjs`), not `main/preload.cjs`.

### 2.4 (c) Namespaces for one plugin only

- auto: automations (`plugins/automations/side.js`: host.bridge.auto)
- tasks: tasks (summary/open for the title of the Projects window; no calls from `plugins/tasks/*.js` through host.bridge)
- history: history (waits/onChanged for the Projects window)
- markdown: markdown
- browser: browser
- dashboard: the Dashboard window (a button of the Projects window)
- apiKey: the credits tab / "Settings"
- project, rail, projects, layout, term, plugins, plugin, settings, update, agents, codexHook, tabIcons: shared by the core.

## 3. host.bridge and the capability list

### 3.1 Where it is handed out

`renderer/project-page.js`, `makeHost(id)` (line ~2586): `bridge: { ...t, term: { ...t.term, close: closeFromPlugin } }`, where `t` = `window.kermach`. So a built-in plugin gets the WHOLE `window.kermach` (a copy of the top level; the nested namespaces are the same objects). Only `term.close` is replaced (t705: it closes without a question and removes the tab from the strip; comments at 1120, 2427).

The browser is connected separately: `project-page.js:2687` `w.KermachBrowser({ bridge: t, ... })`. It gets `t` itself, without the `term.close` substitution.

Built-in plugins are connected as `<script>` (loadPlugin) and call `w.kermachPlugin(host => ...)`.

### 3.2 User plugins

They do not get host.bridge. `project-page.js:2430, 2474-2477`: a plugin from the user folder (`pl.own`) goes through `loadOwn` into a Web Worker (blob: → `renderer/plugin-worker.js`, t855, t1289, t1400); it "does not see window.kermach and does not write into terminals". `renderer/plugin-worker.js:2` "no window.kermach, no document, no require"; `:94` "no bridge and no page". Outwards they have only: log, project, terminals, call/on (their own main part), lines in the bottom/right/left panel (show). Every Worker message is checked. Confirmed.

### 3.3 `main/plugin-bridge.js` (350 lines)

- The contract of a plugin's main part: `module.exports = (ctx) => ({ handle(cmd, ...args), stop() })`. The factory is called at the first call from a project window; each open project has its own instance (key `${pluginId}\n${projectId}`); `ctx.project` is permanent.
- The window calls one channel `plugin:call` (preload `plugin.call(id, cmd, ...args)` → `ipcMain.handle('plugin:call', (e, id, cmd, args))`). Checks: `sender.allowed(e,'plugin:call')`, the window must be a project window (`projectOf`), then `callIn(p, id, cmd, args)`: the plugin exists, is enabled, has `main`; for a user plugin the tick settings.pluginMain is needed (t1384). An error of `handle` goes to the window as `{ error }`. Without `handle` the factory is rejected ("фабрика не вернула { handle }").
- Events back: `ctx.send(event, payload)` → `webContents.send('plugin:event', {id, event, payload})`; the page subscribes through `plugin.on` (filter on id+event).
- ctx: id, project{id,name,path}, dataDir, log, settings.get/set (the bag pluginSettings[id]), send, readTab, writeTab, terminals, onState (returns an unsubscribe; removed at stop), openTab({kind,args,cwd,env,title,prompt,focus,hidden,agent,resume,followBypass...}), showTab, hideTab, agents().
- stop(): when the project window closes or the plugin is switched off; then the code is forgotten (require.cache), the next window reads it from disk. Without stop() the instance lives until the program exits.
- The built-in browser and markdown are not moved to this channel: they have their own handlers in `project-window.js`. git and limits are on the channel (t266).
- A comment in the file: checking "only its own id" is impossible: the code of all plugins is in one page and sees one bridge, so such a limit would be for show.
- callOutside / callFor: a call without a window (`history/app.js:42` `callOutside('history','waitCounts',...)`, the terminal).

### 3.4 All call sites (plugins/*)

Plugins that have host.bridge: automations, browser, git, history, markdown, roadmap, stream. In limits, prompts, files, credits, tasks (window part), dashboard host.bridge is not used (grep over `plugins/*/window.js`, `app.js`).

Aliases: b = host.bridge.browser (`browser/window.js:202`); mdb = host.bridge.markdown (`markdown/window.js:255`); sb = host.bridge.settings (`markdown/window.js:277`).

| Plugin | file:line | Member of window.kermach | Why |
|---|---|---|---|
| automations | side.js:9 (api = host.bridge.auto) | auto | the line "Автоматизации · N" |
| automations | side.js:18 | auto.open({project}) | open the automations window on click |
| automations | side.js:31 | auto.summary(path) | the number and the dot |
| automations | side.js:35 | auto.onChanged(cb) (with unsubscribe) | update the line |
| browser | window.js:1383 | openLink(url,'browser') | open a link in the external browser |
| browser | window.js:1437 | settings.get() | settings at start |
| browser | window.js:1470 | settings.onChanged(cb) (with unsubscribe) | follow the settings |
| browser | 1437 | b.list, b.views, b.marks, b.perms, b.shared | first load |
| browser | 345 | b.save(tabs, blank) | save the tabs |
| browser | 448 | b.view | view of a tab (desktop/mobile/tablet) |
| browser | 278, 495 | b.setPerms | permissions of the agent |
| browser | 514 | b.setShared | shared login |
| browser | 650 | b.downloadAnswer | answer to "Save the file?" |
| browser | 688 | b.shot | snapshot of the page |
| browser | 707, 717, 734, 744 | b.pick | pick an element |
| browser | 897 | b.setMarks | bookmarks |
| browser | 1452, 1464, 1466, 1468, 1489 | b.onViews, onMarks, onPerms, onShared, onOpen | subscriptions (in `offs`, removed when switched off) |
| git | window.js:355 | projects.copy(id) | project copy for the multi mode |
| git | 359, 612 | projects.removeCopy(id,force) | delete a copy |
| git | 365 | projects.update(id,{name}) | rename a copy |
| git | 576 | projects.open(copyId) | open the window of a copy |
| git | 1236 | openLink(full,'git') | open a file |
| history | window.js:597 | projects.list() | the list of projects |
| history | 626 | clipWrite(text) | copy |
| history | 648, 751 | projects.open(projectId) | open another project |
| markdown | window.js:255-818 (mdb) | markdown.saveTabs 310, 814; image 373; save 516; read 555, 580, 799; watch 656, 677, 817; resolve 711; create 733; list 741; pick 775; tabs 796; onChanged 789 (with unsubscribe) | documents of the project |
| markdown | 277-298 (sb) | settings.get 297, set 295, onChanged 298 (with unsubscribe) | font size and mdShift |
| markdown | 698, 706 | openLink(href|abs,'markdown') | open a link |
| roadmap | window.js:1788 | clipWrite | copy |
| roadmap | 3863, 3873, 3886 | term.close(sid) | close a tab without a question (events runClose, bgStop, waveClose; t705, t1060, t1073, t687) |
| stream | window.js:80 | clipWrite(url) | copy the address |

Calls to `window.kermach` that BYPASS host.bridge (in the same area): `markdown/window.js:219` `w.kermach.linkHas`, `236` `w.kermach.settings.set({plugins:{markdown:true}})`, `249-250` `w.kermach.markdown.has`; `roadmap/window.js:908` `w.kermach.openLink(r.full)`.

Number of places: lines with the literal `host.bridge` in `plugins/*`: 24 in code, plus 2 in comments (automations 1, browser 4, git 6, history 4, markdown 4 — 255, 277, 698, 706 — roadmap 4, stream 1; checked with `git grep`; counting only the record itself). Separate calls of members (b./mdb./sb./api./projects./openLink/clipWrite/term.close): about 85 (browser ~33, markdown ~28, automations 4, git 6, history 4, roadmap 4, stream 1, other). The plan says "~30": this matches the number of `host.bridge` lines plus branches; in detail it depends on the way of counting.

### 3.5 Capabilities

12 groups are derived. The plan expects about 10.

1. openLink: open a link or a file (`openLink(target, from)`): browser 1383, git 1236, markdown 698/706, roadmap 908 (bypasses host.bridge), markdown linkHas 219 (direct).
2. clipboard.write: `clipWrite`: history 626, roadmap 1788, stream 80.
3. projects.list: history 597.
4. projects.open: git 576, history 648/751.
5. projects.copy: git 355.
6. projects.removeCopy: git 359, 612.
7. projects.update: git 365.
8. settings.read and settings.watch: `settings.get`, `settings.onChanged`: browser 1437/1470, markdown 297/298.
9. settings.write (narrow: the field mdShift and plugins.markdown): markdown 295, 236 (direct).
10. tab.closeSilently: `term.close` (the t705 substitution): roadmap 3863, 3873, 3886.
11. auto plugin (summary/open/onChanged): automations side.js:18, 31, 35. Its own namespace; can move to `plugin.call` of the main part of automations.
12. Own namespaces browser.* (20 members) and markdown.* (12 members): not shared capabilities, but the channel of the plugin to its own main part: browser window.js (b.*), markdown window.js (mdb.*).

### 3.6 Places that fit no capability

- browser b.* (all ~33 calls) and markdown mdb.* (~20): separate namespaces for two built-in plugins (they have their own handlers in `project-window.js`, not `plugin:call`). They do not group as a general capability; they are needed as a "closed part" or as a move to `plugin:call`.
- automations auto.*: the same (3 calls).
- The browser gets the whole `t` (`project-page.js:2687`), not the term substitution: the capability "term.close" is not closed for it.
- Direct access to `w.kermach` in markdown 219/236/249-250 and roadmap 908 bypasses host.bridge. After the bridge is narrowed, these places must move to a capability.

## 4. Daemon commands and events

The client is `daemon/client.js`. The method `request(cmd, fields, sync, ms)` waits for an answer (`ms` is the time limit; the error is `code:'timeout'`; no retry). The method `send(cmd, fields)` does not wait for an answer. Frames are JSON lines on a named pipe (`protocol.frame`). `ANSWER_MS` = 15000 ms (`daemon/client.js:25`). The link is held by `main/daemon-link.js` (it creates the `hello` pair `{role:'window', name}`, polls and reconnects; lines 22, 68, 94).

Scope of reading: `main/*.js`, `plugins/*/*.js` (main parts), `daemon/client.js`, `bin/lib/kermach.js` (as a client). The windows (`window.js`, `page.js`) were not viewed. The files `daemon/claude-statusline.js`, `daemon/credits-tab.js`, `daemon/codex-hook.js` are processes of the daemon and of tabs, not main; their records are only mentioned at the end of section 5.

Distinct commands: **15** (hello, list, create, kill, update, read, write, attach, detach, resize, seen, runs, sleep, codexHook, shutdown). `write` goes both as `request` and as `send`.

| Command | File:line | What is sent | What main does with the answer | Time limit |
|---|---|---|---|---|
| `hello` | daemon/client.js:162 (through `connect`/`ensureDaemon`; called by daemon-link.js:68,94; stop-all.js:171; tray.js:210) | `{v: PROTOCOL_VERSION, role, name, key: readKey()}`; the key is from the pipe file | Takes `daemonPid`, `hooksSettings`, `codexHookArgs`; the error `version`: polling continues | 15 s (`ANSWER_MS`); tray.js waits 3 s (`Promise.race`), stop-all.js 2 s |
| `list` | main.js:316; dashboard-window.js:66; projects-window.js:95,168,569; sound.js:102; stop-all.js:180; terminals.js:1078 (`projectSessions`), 1088, 2038, 2067, 2106, 2262; tray.js:117; plugins/automations/events.js:901,912; plugins/git/auto-points.js:70; bin/lib/kermach.js:2261 | `{}` | Takes `.sessions`: tab counters of projects (main.js, projects-window), search of a tab by sid/project (sound, automations, git), search of a conversation by id (terminals.js:1088), "hidden" tabs (2038), the list for the tray | main.js:316: 5 s; projects-window.js:95,168 and terminals.js:1078 (with `ms`): 15 s; stop-all.js: 2 s (`within`); tray.js: 2 s; the others: none |
| `create` | terminals.js:1163 (restart of a tab at window start), 1296 (`openTabRun`) | `{file, args, cwd, env, cols, rows, project, title, color, icon, meta, wake, [autoTitle, titleManual]}`; `wake` is how to wake the tab (wakeOf) | Takes `.session`; writes `tabs/<id>.json` (tabs.add), attaches the window (`attachTo`); an error goes to the window as `{error}` | none |
| `kill` | terminals.js:1173 (tab closed before start), 2440 (tab closing), 2504 (the same, waiting for `exit`); projects-window.js:582 (deleting a copy) | `{sid}` | Waits for the event `exit` for at most 5 s (`'терминал не остановился за 5 секунд'`) | none for the request itself; 5 s for `exit` |
| `update` | terminals.js:1778, 1804 (`meta.hidden`), 2333 (fields from `f.fields`), 2374 (`meta.warm`), 2404 (`meta.ctxWin`) | `{sid, meta:{...}}` or `{sid, ...fields}` (name, colour, icon and so on) | The answer matters only for an error → `{error}` to the window | none |
| `read` | terminals.js:1929 (`readTab` for plugins); bin/lib/kermach.js:2273 | `{sid, format: 'ansi'|'text'}` | Returns `.text` to the plugin | 15 s (in main) |
| `write` (request) | terminals.js:1953 (`writeTab` for plugins) | `{sid, data}` | The answer is success/error for the plugin | 15 s |
| `write` (send, no answer) | terminals.js:1837 (key presses of the window, `writeIn`); 2272 (`pasteIn`: bracketed paste `ESC[200~…ESC[201~`) | `{sid, data}` | none | none |
| `attach` | daemon/client.js:118 (from terminals.js:1866 `c.attach`) | `{sid, cols, rows}` + a `sync` handler | `sync` first gives the screen snapshot (`msg.snapshot`), then the live `data` stream follows; `term:data` goes to the window | none |
| `detach` | daemon/client.js:122 (`send`) | `{sid}` | none | none |
| `resize` | terminals.js:2551 (`send`) | `{sid, cols, rows}` | none | none |
| `seen` | terminals.js:2346 | `{sid}`: the tab was "seen" | Swallows errors | none |
| `runs` | terminals.js:2115 | `{sid, runs: kind}`: an agent started by hand in the shell (t1858) | The error "no terminal" is silent; "unknown command" goes to the log once, `runsRefused` | none |
| `sleep` | terminals.js:2137 | `{min}`: the sleep threshold of Claude tabs from Settings | `r.min`, `r.env` to the log; an old daemon: `sleepRefused` | none |
| `codexHook` | terminals.js:292 | `{file, pre, cwd, again}`: how codex is started | `r.args` (the `-c` flags for the hook), `r.check`; "unknown command" → the flags from `hello` (`d.codexHookArgs`), any other error → no hook | none (the comment says "до 5 с на вопрос": that is queue logic, not `ms`) |
| `shutdown` | stop-all.js:219 | `{}` | Closes the link (`link.stop()`), waits for the daemon to go; on an error/timeout it finishes by the process snapshot | 2 s (`within`, `ANSWER_MS` in stop-all.js:19) |

Note: `plugins/roadmap/main.js` and the other plugins do not send commands to the daemon themselves. They go through `ctx.terminals` from `terminals.js` (`readTab`, `writeTab`, `terminals`, `openTab`, `onState`).

### 4.1 Daemon events that main listens to

| Event | Where | What it does |
|---|---|---|
| `created` | terminals.js:2029, 2036; main.js:302; projects-window.js:175; dashboard-window.js:204 | `term:changed` to the window; remembers hidden tabs; main.js redraws counters (`poke`) |
| `updated` | terminals.js:2030, 2037, 2044; projects-window.js:175; dashboard-window.js:204 | The same; **terminals.js:2044** writes the new `claudeSessionId`/`codexSessionId` into `tabs/<id>.json` even without a window |
| `exit` | terminals.js:2078, 2501; sound.js:95; projects-window.js:176,579; main.js:302; plugins/automations/events.js:925; dashboard-window.js:204 | `term:exit` to the window, removes the MCP file, the `exits` mark when `state==='error'`; sound/automations forget the sid |
| `state` | terminals.js:2058; sound.js:96; plugins/git/auto-points.js:88; plugins/automations/events.js:917; main.js:302; projects-window.js:175; dashboard-window.js:204 | Sound/notification, git snapshot after "done", events "tab is ready/waits" for automations, plugin subscribers (`stateSubs`, each with its own `list`) |
| `hook` | dashboard-window.js:204 | Redraw of the panel |
| `seen` | dashboard-window.js:204 | Redraw of the panel |
| `data` | daemon/client.js:114 (inside `attach`) | The output stream of the tab |
| `close` | daemon-link.js:44; terminals.js:2095; projects-window.js:176; dashboard-window.js:205; tray.js:212; main.js:302 | The pipe is closed: `term:lost`, reconnect (polling), the tray leaves |

Distinct events: **8** (created, updated, exit, state, hook, seen, data, close).

What main does with the daemon itself: it starts it (`ensureDaemon` → `spawnDaemon`, `daemon/client.js:~284–287`): through `rundll32 shell32.dll,ShellExec_RunDLL` on Windows, or `spawn(process.execPath, args)` directly; flag `--channel`.

## 5. Files main writes

Legend: DATA = the data folder (`%APPDATA%\Kermach`; in channel next `%APPDATA%\Kermach-Next`; can be overridden by `KERMACH_DATA`). `PD/<id>` = `DATA/plugins-data/<id>` (this is `ctx.dataDir` of the plugin's main part, `plugin-bridge.js:118`). "Atomic" = a write to `.tmp` plus `renameSync`. The mark **[OUTSIDE DATA]** means a write outside the data folder.

There is no general helper for an atomic write: each file writes by itself (automations has `store.writeAtomic`, `store.js:613`).

### 5.1 Inside DATA

| Path | Who writes (file:line) | Format | When |
|---|---|---|---|
| `logs/main.log` (when >1 MB → `main.old.log`) | main.js:79–85 (`log`) | text, a line per record | all the time (append); rotation at start |
| `logs/tray.log` | tray.js:179 | text | all the time for the holder tray |
| `logs/automations.log` | plugins/automations/run.js:1365, 2267 | text | while automations work |
| `projects.json` (+ `.tmp`) | projects.js:158–160 | JSON v2, atomic | on any change of the project list |
| `projects.json.bad-image-<time>` | projects.js:175 (copyFileSync) | copy | when bad pictures are cleaned |
| `projects.json.broken-<time>` | projects.js:201 (renameSync) | move of the broken file | on read, if the JSON is broken |
| `projects.v1.json` | projects.js:214 (copyFileSync) | copy of the old version | migration v1→v2 |
| `projects-view.json` | projects-window.js:66 | JSON v1, atomic | on every change of the "Projects" window view |
| `settings.json` | settings.js:336 | JSON v1, atomic | on every change of settings |
| `settings.json.bad-…` | settings.js:282 (renameSync) | move | on a read error |
| `plugins-data/<id>/run-state.json` | settings.js:77–78 (`saveVol`); now only `roadmap` (keys `runs, past, solo, review, phaseReview, gradeCost, stalls, firstSight`) | JSON v1, atomic | when the "volatile" keys change |
| `windows.json` | window-state.js:74 | JSON v1, atomic | when each window closes |
| `tabs/<projectId>.json` | tabs.js:97–99 | JSON v1, atomic | when a tab opens/closes/changes, and from the event `updated` (terminals.js:2044) |
| `tabs/<projectId>.json.broken-<time>` | tabs.js:73 | move | on read |
| `tabs/<projectId>.layout.json` | layout.js:65–67 | JSON, atomic | by IPC `layout:set` |
| `tabs/<projectId>.browser.json`, `.marks.json`, `.agent.json`, `.shared.json` (plugin browser) | browser/main.js:291–295 (`.browser.json`); marks.js:175; perms.js:64; shared.js:65 | JSON v1 atomic; a broken one → `.broken-…` | when tabs/bookmarks/permissions/shared mode change |
| `tabs/<projectId>.markdown.json` | plugins/markdown/main.js:349–351 | JSON v1, atomic | by IPC `markdown:save-tabs` |
| `browser.json` | plugins/browser/main.js:187–188 | JSON v1 `{views}`, atomic | when the browser views change |
| `browser-cli.key` | plugins/browser/cli.js:80,83 (mode 0600) | text hex | at the first start |
| `tab-icons.json` | tab-look.js:79–80 | JSON, atomic | when own icons change |
| `icons/<projectId>-<colour>-<icon>[-hash].png` | project-window.js:74–76 (write), 75/187 (delete old ones) | PNG | when a project window opens, when a project is deleted |
| `telegram.json` | telegram.js:99–100 | JSON v1, the token is encrypted by DPAPI, atomic | when the bot is set up, on the `getUpdates` offset |
| `api-key.json` | api-key.js:67–68 | JSON v1, the key by DPAPI, atomic | when the API key changes |
| `api-check/settings.json` | api-key.js:184 | JSON `{apiKeyHelper}` (without the key) | before the key check (it starts claude) |
| `agent-limits/<id>.json` | agent-limits/index.js:146–149 (`${file}.<pid>.tmp`) | JSON, atomic | at every poll of the agent limits |
| `codex-rate-limits.json` | codex-limits.js:269–272 | JSON, atomic | at a poll of the Codex limits |
| `mcp/<sha1>.json` | terminals.js:599–601 (delete: 616) | JSON `{mcpServers}`, atomic | when a Claude tab with MCP servers opens |
| `legacy-storage.done` | legacy-storage.js:66 | text (ISO time) | once, after the localStorage move |
| `diag/cpu-<time>.cpuprofile`, `.txt` | diag-cpu.js:94–98 | JSON/text | on a diagnostics request |
| `diag/hang-<time>.cpuprofile`, `.txt` (old ones are cleaned: hang-watch.js:55) | hang-watch.js:73–84 (watcher thread) | JSON/text | when the main thread hangs |
| `updates/Kermach-Setup.exe(.part)` | update.js:264–293 (`createWriteStream`, `renameSync`, clean-up `rmSync` 161, 400) | binary | when an update is downloaded (does not happen in next) |
| `chromium/`, `chromium-tray/`, `chromium-auto/` | `app.setPath('userData', …)`: main.js:73, tray.js:182, automations/run.js:1368, 2270 | Chromium data (written by Electron) | always |
| `stall-screens/<…>.json` | plugins/roadmap/main.js:3785–3787, clean-up 3849–3863 | JSON, atomic | snapshots of stuck cards |
| `cred-run-later/<sha1>.json` | plugins/roadmap/main.js:5722–5725 | text/JSON, atomic | postponed start of a card because of credits |
| `plugins-data/roadmap/…` (patterns/grades: a `patterns.json`-like file) | plugins/roadmap/patterns.js:158–161; grader.js:374–464 (lock `lk`, `atmp`, `tmp`) | JSON `{items}`, atomic | when patterns and grades are collected |
| `plugins-data/roadmap/…` hint index `<file>.ix` | plugins/roadmap/prompt.js:901–903 | text, `fs.writeFile`+`rename` | when the index is built |
| `plugins-data/tasks/{folded,filters,prefs,reminded}.json` | plugins/tasks/app.js:72,94,145,317,562 (all atomic) | JSON | on change |
| `plugins-data/tasks/agent-tabs…` (`agentTabsWrite`) | plugins/tasks/app.js:315–318 | JSON | when agent tabs are bound to tasks |
| `plugins-data/history/marks.json`, `tab-names.json` | plugins/history/main.js:160, 209 | JSON, atomic | on "Waiting for me" marks, tab names |
| `plugins-data/history/…` SQLite index (`index-db`, `-wal`, `-shm`) | plugins/history/index-db.js:38 (mkdir), 61 (rmSync on reset) | SQLite | when the index is built |
| `plugins-data/limits/continue-cases.json` | plugins/limits/continue.js:276–277 (broken: 257 → `.bad`) | JSON v1, atomic | when "continue after the limit" changes |
| `plugins-data/git/multi-<projectId>.json` | plugins/git/multi.js:36–39 | JSON, atomic | in "several models" batches |
| `plugins-data/batch/` (locks, `spend.jsonl`, batches) | plugins/credits/batch.js:101–158, 617–619 | JSON/JSONL | in request batches |
| `credits/journal.jsonl` | plugins/credits/request.js:143; credits/batch.js:623–627; automations/run.js:121–122; spend.js:185–186 (+ daemon/credits-tab.js:133) | JSONL, append | at every paid request |
| `credits/grants.json` | plugins/credits/main.js:1153–1155 | JSON, atomic | when credits change |
| `credits/projects/<sha1>.json` | plugins/credits/settings.js | JSON, atomic | when the settings of Credits change |
| `credits/sent/<sha1>/cN.json` | plugins/credits/origin.js | JSON, atomic | when a card is sent to credits, when an agent job starts and ends (with a card or without one); when the card of a job that only `credits/journal.jsonl` knows is carried over; at `kermach credits done` |
| `automations-spend/…` (`limit`, `hold/<id>_<stamp>.json`, `sub.jsonl`, `<kind>-<key>-<limit>.flag`, lock) | plugins/automations/spend.js:83–87, 135–150, 276–303, 338–352 | JSON/JSONL/flags | when the spend of automations is counted |
| `automations-batch/…` (`<id>_<stamp>.json`, `.told`, `.late`) | plugins/automations/run.js:1065–1352 | JSON/markers | in automation batches |
| `automations.json` (registry), `automations/…` (shared descriptions) | plugins/automations/store.js:613–618 (`writeAtomic`), 531–537, 813, 883, 900–909 | JSON/MD | when automations are edited |
| `automation-runs/<id>/…` (ответ.md, вывод.json, err.txt, cmd.txt, running.json, `замок.json`…) | plugins/automations/run.js:1409–2236 (many `writeFileSync`/`appendFileSync`) | text/JSON | while an automation runs (if the project has no folder of its own) |
| `automation-review/<id>/`, `automation-approved/<id>/` | plugins/automations/store.js:1076–1254 (rm/rename) | script files | at review |
| `automation-browser.lock` | plugins/automations/browser.js:83–98 | JSON `{pid,what,at}` | at the lock of the automations browser |

### 5.2 In project folders (OUTSIDE DATA): a write into a foreign place

| Path | Who writes | Format | When |
|---|---|---|---|
| **[OUTSIDE DATA]** `<project>\.kermach\roadmap\*.md`, `counter.json`, `passport.md`, reserve `<…>-N` | plugins/roadmap/board.js:422, 1688–1712 (atomic, `wx`), 2202, 2296 (lock), 2548–2550 (copy of the folder); main.js:679–686, 6180, 6242–6267 | MD (with BOM), JSON | when cards are worked with |
| **[OUTSIDE DATA]** `<project>\.kermach\grades\*` (reviews by the checker) + `.gitignore` | roadmap/grader.js:697–920; main.js:2610, 2813, 3598, 4766 | MD/JSON | when cards are checked |
| **[OUTSIDE DATA]** `<project>\.kermach\waves\waves.json` | roadmap/main.js:2136–2140 | JSON, atomic | when waves change |
| **[OUTSIDE DATA]** `<project>\.kermach\codemap\map.jsonl`, `asked*`, `.gitignore`, lock | roadmap/codemap/index.js:605–626; asked.js:39–167; worker.js:167–262 | JSONL, `wx`+rename | when the code map is built |
| **[OUTSIDE DATA]** `<project>\.kermach\tasks\*.md`, `files\`, `trash\`, `counter.json`, `sections.md`, journal `<YYYY-MM>.md` | plugins/tasks/store.js:80–505 | MD/JSON | when tasks are worked with |
| **[OUTSIDE DATA]** `<project>\.kermach\prompts\agent-*.md` + `.gitignore` | terminals.js:1392–1400; plugins/git/multi.js:75–78 | MD (with BOM), `wx` | on a long task for an agent |
| **[OUTSIDE DATA]** `<project>\.kermach\automations\…`, `automation-runs\…` | plugins/automations/store.js:531–1589, app.js:367, 940–966, run.js (many) | MD/JSON/text | when automations work (the project path is taken from the registry) |
| **[OUTSIDE DATA]** `<project>\.kermach\credits\*.md`, `counter.json`, `settings.json` (read once: what was on there before), `<id>.log`, `<id>.lock` | plugins/credits/main.js:218–232, 1011–1016, 1256–1623; request.js:206 | MD/JSON/text | on "credit" tasks |
| **[OUTSIDE DATA]** `<project>\.kermach\batch\<id>\{requests.jsonl,results\,results.jsonl,итог.md}` + a line in the project's `.gitignore` | plugins/credits/batch.js:417, 472–596, 709–710 | JSONL/MD | in batches |
| **[OUTSIDE DATA]** `<project>\.kermach\handoff\*` + `.gitignore` | plugins/history/handoff.js:102–128 | MD (with BOM) | when a conversation is handed to another agent |
| **[OUTSIDE DATA]** `<project>\.gitignore` and `git init` (creates `.git`) | plugins/git/enable.js:96 (+ git:~93) | text | when "History" is enabled for a project |
| **[OUTSIDE DATA]** `<project>\<description>`: start files of a new project | main/new-project.js:131–140 (only if the file is absent) | text | on "New project" |
| **[OUTSIDE DATA]** `<project>-копии\<name>\` and the branch `kermach/<name>` (git worktree) | main/worktree.js:238, 262–263 (copy of files outside git), 316–324 (move to the "trash"), 649–695 (temporary index) | worktree + files | on "Make a project copy" / when a copy is deleted |
| **[OUTSIDE DATA]** a markdown file chosen by the user | plugins/markdown/main.js:185–187 (`writeSafe`), 284–287 (creating an empty one) | any | when a document is saved |

### 5.3 Home folder, temporary and other places

| Path | Who writes | What | When |
|---|---|---|---|
| **[OUTSIDE DATA]** `%TEMP%\kermach-paste-<time>-<uuid>.png` | main.js:461 (write), paste-files.js:34 (clean-up) | a picture from the clipboard | when a picture is pasted; old ones are cleaned |
| **[OUTSIDE DATA]** `%TEMP%\kermach-<id>-<pid>.xml` (UTF-16, BOM) | plugins/automations/schedule.js:151–153 | description of a Scheduler task, deleted after `schtasks /Create` | when an automation is put on the schedule |
| **[OUTSIDE DATA]** `Downloads\<name>` (+ `<name>:Zone.Identifier`) | plugins/browser/main.js:447–457 (`moveFile`) | a file downloaded from the built-in browser + the mark "from the internet" | on download |
| **[OUTSIDE DATA]** temporary files of Chromium/snapshots in `os.tmpdir()` | plugins/browser/cli.js:1307, 1329; browser/main.js:686 (`writeFile(file,png)`: the path was not checked) | PNG | when pages are snapshotted |
| **[OUTSIDE DATA]** `~\.claude\`, `~\.codex\` | **main and plugins do not write here**: they only read (agents.js:218, 291; new-project.js:34; terminals.js:320, 585, 890; claude-images.js:34; automations/app.js:253; run.js:59). The settings with hooks for claude/codex are prepared by the daemon (`d.hooksSettings`, `d.codexHookArgs`); main passes the path in `--settings` | none | none |
| **[OUTSIDE DATA]** the program install folder (`resources\app\…`) | main/update.js:409 starts the installer `Kermach-Setup.exe /S /CLOSEAPP` (it writes to Programs by itself) | start of the installer | on update |
| In addition (daemon/tabs, not main): `DATA\credits\journal.jsonl`, `DATA\credits\total*.json`, `DATA\credits\<session>.log`, `settings` of the credits-tab tab (`daemon/credits-tab.js:133–175, 405, 482`); `limitsFile` (`daemon/claude-statusline.js:62–64`); change of the data folder `daemon/protocol.js:86` (`renameSync` of the old folder `TERMINALUS` → the new one, only stable) | daemon/tabs | none | none |

Not checked line by line: the exact file names of `patterns.js`, `grader.js:374-464`, `prompt.js:901` (the folder is the plugin's `dataDir`; the file name was not expanded); the number of record lines in automations/run.js is given as a range.

## 6. Edges of the machine

What main touches outside the program. Column "next" is by `docs/channel-next.md` and the code.

| Edge | File:line | What exactly | Different in channel next? |
|---|---|---|---|
| Task Scheduler (`schtasks.exe`) | plugins/automations/schedule.js:87–100 (`schtasks`), 114 (`/Query /FO CSV /V /NH`), 153 (`/Create /XML /F`), 163 (`/Query /XML`), 172 (`/Delete /F`), 192; callers: automations/app.js:82,88,491; cli.js:356,509–513; run.js:399–401,1201 | The folder `\Kermach\<id>` (the old one is `OLD_FOLDER`), triggers Time/Calendar, `LogonType=InteractiveToken`, `RunLevel=LeastPrivilege`; starts `exe --automation <id>`; the full path `System32\schtasks.exe`; writing from sources is forbidden (`fromSource`, WRITES) | **Yes, switched off:** schedule.js:91 returns `{code:-1}` before the call, even for reading |
| Registry, notification area | main/toast-reg.js:15–48 (`reg add/query/delete HKCU\Software\Classes\AppUserModelId\<id>`: `DisplayName`, `IconUri`, `CustomActivator`); called by notify.js:65 at every start | `reg.exe` by the full path | **Yes:** ID = `electron.app.<productName>` (Kermach-Next), another CLSID (`notify.js:32–34`, `clsidOf`) |
| Registry, reading | main/notify.js:106–111 (`powershell Get-ItemProperty HKCU:…\AppUserModelId\<id>`: `IconUri`); main/update.js:119 (`HKCU:\…\Uninstall\*`: install places, publisher `Kermach`); plugins/automations/run.js:901 (`reg query HKLM\SYSTEM\…\Nls\CodePage /v OEMCP`: code page) | reading | No difference in code (update.js:216 is not reached in next) |
| Electron registry | Electron itself writes `HKCU\Software\Classes\CLSID\{…}\LocalServer32` for notifications | none | The CLSID is its own in next |
| Notifications | main/notify.js:158, 204 (`new Notification({title, body, silent:true})`); shown from plugin-bridge.js:197 (`notify.show`); the key owner is decided by `whoOwns` (notify.js:~95–100): a foreign owner means it does not show | Windows toast; a click goes through the CLSID activator | **Yes:** another ID and CLSID |
| Sound | main/sound.js:114, 122 (`shell.beep()`) | system sound | No |
| Autostart | **none**: no `setLoginItemSettings`, no Startup folder, no Run key (the search over main/plugins is empty). `KERMACH_AUTOSTART` in main.js:638 is not an OS autostart but "what to open in an empty project window" | none | none |
| Shortcuts `.lnk` | **none**: `shell.writeShortcutLink`/`createShortcutLink` not found. The shortcut with AUMID is made by the installer (`kermach-setup.nsi`, not main) | none | The AUMID of the shortcut is the job of the installer of next |
| Agent settings `~/.claude/settings.json`, `~/.codex/config.toml`, hooks | main does **not write** them. It reads: terminals.js:320 (`managed`, `~/.claude/settings.json`, `<project>/.claude/settings(.local).json`: for the `bypass` check), agents.js:218; `~/.claude.json` and the project's `.mcp.json`: terminals.js:585 (to build its own `mcp/<sha1>.json`). Claude hooks: `d.hooksSettings` (a file from the daemon, `--settings`); codex: `-c` flags from `codexHook`/`hello` | none | No |
| Clipboard | main.js:446 (`clipboard.writeText`), 452–454 (`readText`, `read` → `image/png`) | read/write by IPC | No |
| `shell.openExternal` | main.js:529 (`https?://`, through `new URL`), update.js:423 (releases page, check `pageAllowed`), plugins/tasks/app.js:710 | the default browser | No (update.js:423 is unreachable in next, there is no `last`) |
| `shell.openPath` / `showItemInFolder` / `trashItem` | main.js:558 (file/folder on click); automations/app.js:1070,1072,1080; history/main.js:693 (`showItemInFolder`), 704 (`openPath`), 682 (`trashItem`); roadmap/main.js:6650 (`trashItem`); tasks/app.js:704 | Explorer / the associated program / Recycle Bin | No |
| External programs: `git` | main/worktree.js:66; plugins/git/{enable,points,rollback,status,multi}.js; automations/copy.js:65; credits/main.js:432; roadmap/grader.js:108; roadmap/main.js:5683,5685 (`execFile('git', …)`: **a short name, not the full path**); the path is found by `find-program.gitExe` | `execFile`, `windowsHide` | No |
| `powershell.exe` | main/agents.js:472 (answering thread, `-NoProfile -NonInteractive -Command -`), 681; proc-table.js:52 (process table); api-key.js:87 and telegram.js:181–199 (DPAPI `ProtectedData`); notify.js:109; update.js:121; plugins/history/live.js:62; automations/run.js:522–538 (job-object), 654, 844; roadmap/check-run.js (`hold`: job-object of a check command) | `-EncodedCommand`/`-Command` | No |
| `chcp.com` | roadmap/check-text.js (`consolePage`: the encoding of the console, asked once and only when the output of a check is not UTF-8) | none | No |
| `taskkill.exe` | agent-limits/index.js:75; api-key.js:159; codex-limits.js:78; exec-worker.js:54,335; terminals.js:212; automations/app.js:976; run.js:451; credits/main.js (`killTree`, **short `taskkill`**); roadmap/check-run.js (`killTree`); roadmap/grader.js:534,821 | `/T /F /PID` | No |
| `claude`, `codex` and other agents | main/api-key.js:193 (`claude -p … --settings`), codex-limits.js:162 (`codex …` app-server), agent-limits/index.js:93, terminals.js:217 (`<agent> --help`); roadmap/grader.js:649 (the checker is `claude`/`codex`); automations/run.js:1986; roadmap/check-run.js (`start`: the check command of a card, of a job on credits or of the whole project, **through a shell**, `cmd.exe` or `/bin/sh`) | `spawn`, `windowsHide` | No |
| Own exe | main/tray.js:130–137 (`rundll32 shell32.dll,ShellExec_RunDLL <exe> --tray…` or directly), daemon/client.js:284–287 (the daemon), automations/app.js:504, 604, events.js:156 (`exe --automation …`), credits/main.js:863 (`daemon/credits-tab.js`), 1236 (`bin/lib/kermach.js`), roadmap/codemap/host.js:73–76 (`utilityProcess.fork`/`fork`) | starts itself | Automations by event are not hooked in next (main.js:193); the schedule is not either |
| `notepad.exe` / `open -t` | main.js:545, plugins/tasks/app.js:699 | view of a script | No |
| Installer | main/update.js:409 (`Kermach-Setup.exe /S /CLOSEAPP`, `detached`) | silent install + closing the program | **Yes:** in next the update check answers "no release", there is no network (update.js:216) |
| Tray | main/tray.js:77 (`new Tray`), 89–90 (tooltip, menu: «Открыть Kermach», status, «Выключить демона…»), 200–206 (the holder pipe `holderPipe`, message `bye`), 143 | icon, daemon poll every N s | No in code (the holder channel comes from the data folder) |
| Global hotkeys | **none** (`globalShortcut` not found) | none | none |
| Protocols | main/app-scheme.js:20 (`protocol.registerSchemesAsPrivileged`, scheme `SCHEME`), 65 (`protocol.handle`, serves the app files through `net.fetch(file:// …)`); `setAsDefaultProtocolClient`: none | the internal scheme of windows | No |
| Single instance | main/single-instance.js:30,57 (`net.connect`/`createServer` on the pipe `chan`, on non-Windows `unlinkSync` of the socket, 55) | named pipe/socket | The pipe is by the data folder |
| Local servers | plugins/stream/main.js:205–247 (`http.createServer`, `listen(p, HOST)`); plugins/browser/cli.js:1437–1453 (the browser pipe `PIPE-browser`, on non-Windows a socket `chmod 0600`) | local | No |
| Network: update check | main/update.js:16 (`api.github.com/repos/<REPO>/releases?per_page=100`), 186, 272 (`net.request`, `credentials:'omit'`, download of `browser_download_url`, check `urlOk`, sha-256 `update.js:363`), PAGE `github.com/<REPO>/releases` | GET | **Yes, switched off** (update.js:216): no network |
| Network: Telegram | main/telegram.js:20–21 (`http/https`), 218 (`https://api.telegram.org` or `http://127.0.0.1:port` for tests), 225–233 (`POST /bot<token>/<method>`: `getUpdates` 262, sending of card questions), `API_WAIT` is the time limit | the token is in the address, cleaned by `scrub` | No (in code) |
| Network: agent limits | main/agent-limits/{command-code,droid,gemini,zcode,copilot,cursor,kimi,opencode,antigravity}.js (`fetch`/`http(s).request`: `api.commandcode.ai`, `api.factory.ai`, `cloudcode-pa.googleapis.com`, `api.z.ai`, `open.bigmodel.cn`, `api.github.com/copilot_internal/user`, `cursor.com`, `api.kimi.com`, `opencode.ai`, the local antigravity port 127.0.0.1) | GET/POST with the agent key | No |
| Network: paid requests | plugins/credits/request.js:37,98 (`https://api.anthropic.com`, `fetch`) | the key from `api-key.json` | No |
| Network: sites of automation | plugins/automations/templates.js:32 (a script template `fetch(url)` at addresses from the settings) | in the script, not in main | The schedule is off in next |
| Built-in browser | plugins/browser/main.js (Chromium, `item.on('updated')` for download, 389) | the user's sites | No |

## 7. Ported checks: app or daemon

`test/golden/ported/*` has 25 folders (24 checks + `_lib`, `before-t1316`, `dev-data` as helpers). Criterion: the check starts Electron with `require(main.js)` or a window/preload, or only the daemon (a spawn of the daemon under ELECTRON_RUN_AS_NODE) / pure modules.

| Check | What starts | Type |
|---|---|---|
| t-warm-tab | win.js: Electron, `require(src/main/main.js)` (win.js:362), opens project windows | app |
| t1216-launch | launch.js: Electron + `require(main/main.js)` (:55), the window "Kermach — Проекты"; pdaemon.js, quit.js around it | app |
| t1315-moved | run-ui.js starts ui.js in Electron; ui.js `require(main/main.js)` (:222), opens a project window | app |
| t334-states | check.js: the daemon; live.js: a daemon client; shot.js: Electron + `main/projects-window.js` (the Projects window with a preload) | mixed: check/live are daemon, shot is app |
| t1316-legacy | check.js: the daemon (legacy-daemon) under ELECTRON_RUN_AS_NODE with `-r preload.js` (a fake node preload, NOT the Electron preload) | daemon |
| t1013-race | race.js, run.js: spawn of the daemon with a race-hook | daemon |
| t1210-hooks | probe.js: spawn of the daemon + fake-codex | daemon |
| t1181-resize | child/cmd-probe/cursor-probe/gate/replay: Electron-as-node, terminal/daemon | daemon |
| t141-own | probe-daemon.js, probe-own.js: the daemon + node-pty under Electron-as-node | daemon |
| t1464-redraw | probe.js: the daemon (old/new), less-child | daemon |
| t2099-utf8 | probe.js: the daemon on its own channel | daemon |
| t333-title | check.js: the daemon + fake-grok | daemon |
| t82-clear | check.js: the daemon + fake-sl | daemon |
| t85-daemon | check.js: the daemon; probe-window.js: node-pty (no window, despite the name) | daemon |
| t127-codex | tree.js: a check of a tree, no windows | daemon (without the Electron app) |
| t1463-input | fs-child.js: input in a terminal, the daemon | daemon |
| t1330-grader | fake-grader.js: a stub, no start | daemon (helper) |
| t909-daemon | delay-hook.js: a hook for the daemon | daemon |
| t2152-field-mark | unit.js: reads the text of legacy-daemon/daemon.js | neither (a static unit) |
| t2059-safe | settings-probe, oldsettings-probe, credclose-probe, counter-probe, cursor-probe: the real main/settings.js with a fake electron, no windows | neither (a main module without Electron) |
| t58-links | only fake-claude.py (a fixture) | no check script (only a fixture) |
| t1154-lostlines | only text snapshots | no script (data) |

No ported check loads `main/preload.cjs` directly. The preload gets into a check only through `main/main.js` / `main/projects-window.js` in 4 checks: t-warm-tab, t1216-launch, t1315-moved, t334-states/shot.js.

Next to them, in `test/smoke` (outside ported): app-smoke.cjs starts the real `main/main.js`; run.cjs, run-theme.cjs, run-update.cjs, theme-moved.cjs, update-channel.cjs, stop-daemon.cjs are start and control.

Totals: app (Electron + main.js/window): 4 (t-warm-tab, t1216-launch, t1315-moved, t334-states partly). Daemon: 13. Without Electron and without the daemon (unit/module): 2 (t2152-field-mark, t2059-safe). Without a script (fixtures/data): 2 (t58-links, t1154-lostlines). Helper folders: 3 (`_lib`, `before-t1316`, `dev-data`). The stubs t1330-grader and t909-daemon are counted as daemon.

The checks were not run: the classification is by reading files. The borders of `t334-states` and `t127-codex` were set by headers and `require`.

## 8. Seen on the way (not fixed; for the design note and later steps)

None of these was fixed or checked by a run. Where the reading part said "not traced", it is repeated here.

From the reading of the code of parts 4-6:

- `plugins/roadmap/main.js:5683, 5685`: `execFile('git', …)` by the short name, although `main/find-program.js:23` explains that for a window with the project cwd on Windows this can start a `git.exe` from the project folder (t1280). The other plugins use `fullGit(...)`.
- `plugins/credits/main.js`, `killTree`: `execFile('taskkill', …)` by the short name; everywhere else the path `System32\taskkill.exe` is used (t1191).
- `plugins/roadmap/check-run.js`, `start`: the check command goes through a shell. Four places start it: a job on credits (`checkNow` in `plugins/credits/main.js`), `kermach roadmap close` and the window for a card that became "done" in another way (both by `settle` in `plugins/roadmap/check-close.js`), and the check of the whole project at the end of a phase, `check_all` of the passport, from the window or `kermach roadmap accept` (`settle` in `plugins/roadmap/check-phase.js`). The command of a card runs only with the consent of the person (`plugins/roadmap/check-allow.js`), all of them ask for it. The command of a job without a card runs as it is written in the file of the job.
- `plugins/browser/main.js:686` and `plugins/browser/cli.js:1307, 1329`: `writeFile(file, png)`. The source of `file` was not traced (from the agent's input or from the user?). If the agent sets the path itself, this is a write to any place (not verified beyond reading).
- `main/terminals.js:292`: `request('codexHook')` has no time limit, although the comment at `main/terminals.js:282` says "до 5 с на вопрос". If the daemon hangs, the Codex tab does not open. This is a mismatch, not a proven error.

From the reading of the code of parts 1-3:

- `plugins/history/app.js:41`: `to = e.sender` is one variable for the process, so `history:changed` reaches only the window that called `history:waits` last.
- `main/terminals.js:2343, 2521, 2547, 2190`: the arguments are destructured in the handler signature before `sender.allowed`, so an undefined payload throws in main before the check.
- `main/projects-window.js:280, 311, 231, 358`: boolean channels answer the `{error}` object of `sender.refused()` on refusal, which a page reads as true.
- `main/terminals.js:2489`: `term:close` uses `sid` from the page without a type check.
- `main/main.js:437-439`: `term:log` writes `msg` from the page into main.log without a length limit.
- `plugins/markdown/window.js:219, 236, 249-250` and `plugins/roadmap/window.js:908` use `window.kermach` directly and bypass `host.bridge`.
- `renderer/project-page.js:2687` gives the browser plugin the whole `t` without the `term.close` substitution.
- `main/tab-look.js:121` notes that `tabIcons:list` hangs on `sendSync` after a page reload (a workaround is in place).
