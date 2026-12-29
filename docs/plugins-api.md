# Kermach plugin interface v1

This is the interface for people who write their own Kermach plugins. The types are in
[`contract/plugin.ts`](../contract/plugin.ts); this page explains them. A working example is
[`test/fixtures/plugins-pre04/pre04/`](../test/fixtures/plugins-pre04/pre04/), a plugin written for Kermach 1.1.1 that
still loads today.

## What v1 is, and when it changes

v1 is the plugin interface of Kermach 1.1.1, unchanged. It is frozen. Adding an optional field is not a change of v1.
A change that would break a v1 plugin becomes v2:

- a new `apiVersion`, with its own types;
- v1 plugins keep loading for as long as the app can serve them.

A plugin says which interface it is written for in `plugin.json`, with `apiVersion` (see [the rule](#the-apiversion-rule)).

## Where a plugin lives

A plugin is a folder in `%APPDATA%\Kermach\plugins` (`%APPDATA%\Kermach-Next\plugins` for the next channel).

- **The folder name is the plugin's id.** Only Latin letters, digits, `_`, `.` and `-`, up to 64 characters. Any other
  name is skipped with a journal line.
- A folder with the name of a plugin that ships with Kermach is skipped: it does not replace the bundled plugin.
- The folders are read every time a project window opens. A new plugin needs a new project window, not a restart.
- A user plugin is **off until the person turns it on** in Settings → Plugins. Until then none of its code runs.

## `plugin.json`

```json
{
  "name": "My plugin",
  "window": "window.js",
  "main": "main.js",
  "apiVersion": 1
}
```

| Field | Required | What it does |
|---|---|---|
| `name` | yes | The name in Settings. Not empty. |
| `window` | no | The window code, a file inside the folder. Default `window.js`. The file must exist. |
| `main` | no | The main part, a file inside the folder (see [the main part](#the-main-part)). |
| `apiVersion` | no | The interface the plugin is written for. Only `1` exists. Missing means `1`. |
| `lang` | no | Dictionaries for the program's interface: `{ "uk": { "file": "uk.json", "name": "Українська" } }`. |
| `enabled` | no | Read for bundled plugins only. A user plugin is always off until turned on. |

A `plugin.json` that cannot be read, has no `name`, points outside the folder or to a missing file, or has an
`apiVersion` other than `1`, makes the plugin skipped. The reason is in `main.log`:
`плагин <id> пропущен: <reason> (<path to plugin.json>)`.

The journal is `%APPDATA%\Kermach\logs\main.log`. Its lines are in Russian, the program's source language.

## The window part

The window code of a user plugin runs in a **Web Worker** of the project window. It is not the page:

- there is no `window.kermach`, no DOM and no `require`;
- `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, nested Workers and `importScripts` are removed before the code
  runs;
- the window's security policy refuses `import()` over the network, `eval`, and `import()` of files on disk.

So the plugin cannot write into terminals and cannot reach the network. It talks to the window only through its host.

The code calls `kermachPlugin(setup)` once. `setup` gets the host and may return a stop function. Kermach calls `setup`
each time the plugin is turned on and the stop function each time it is turned off. Turning a plugin off also removes its
subscriptions and its lines in the window.

```js
kermachPlugin((host) => {
  host.log('started');
  const off = host.on('pong', (payload) => host.show('bottom', 'event', `event ${payload.n}`));
  host.call('ping', 41).then((answer) => host.show('bottom', 'answer', `answer ${answer.n}`));
  return () => off();
});
```

`terminalusPlugin(setup)` is the old name of the same function: deprecated, works in v1. It stays as long as v1 does and
may go only with `apiVersion` 2. New plugins call `kermachPlugin`.

### The host (`UserHost`)

| Member | What it does |
|---|---|
| `project` | `{ id, name, path, color, icon }` of the window's project. |
| `log(text)` | A line in `main.log`: `[окно] плагин <id>: <text>`. |
| `terminals()` | A copy of the window's terminals: `{ sid, kind, title, color, icon, alive, state, claudeSessionId?, codexSessionId? }`. `state` is a code such as `working`, `waiting`, `done`, or `''`. |
| `onTerminals(cb)` | `cb()` runs when the terminal list changes. There is no unsubscribe; it ends when the plugin is turned off. |
| `call(cmd, ...args)` | Calls the plugin's own main part and resolves with the answer of its `handle`, or with `{ error }`. |
| `on(event, cb)` | `cb(payload)` runs on each event the main part sends with `ctx.send(event, payload)`. Returns the unsubscribe. |
| `show(place, key, text, onClick?)` | A line of text in a window place: `bottom` (the bottom bar), `side` (an item of the menu "…" of the right panel, there while the panel is open) or `right` (the right panel). The same `key` replaces the line; empty `text` removes it. With `onClick` the line is a button. Text only, no HTML, up to 500 characters; at most 20 lines per plugin. |

### The Worker messages

The host is built on messages between the window and the Worker. A plugin does not need them; they are listed in
`contract/plugin.ts` as `WindowToWorker` (window → Worker: `load`, `start`, `stop`, `terms`, `reply`, `event`, `click`)
and `WorkerToWindow` (Worker → window: `ready`, `started`, `failed`, `log`, `call`, `on`, `show`). The window checks
every message, and ignores a message the plugin sends to itself. Their first names, `WorkerToPlugin` and
`PluginToWorker`, are deprecated aliases of the same types.

## The main part

`main` in `plugin.json` is a part of the plugin in the main process. It is a `require` of your file: it has all of
Node.js and all of the program's rights, and no check of the window limits it. That is why **a user plugin's main part
loads only with its own checkbox**, «главная часть», under the plugin's switch in Settings. Without it, `host.call`
answers `{ error, mainOff: true }` and the journal says why, once per window.

The module exports a factory:

```js
module.exports = (ctx) => {
  let timer = null;
  return {
    handle(cmd, n) {
      if (cmd !== 'ping') throw new Error(`no command ${cmd}`);
      timer = setTimeout(() => ctx.send('pong', { n: n + 2 }), 200);
      return { n: n + 1 };
    },
    stop() {
      clearTimeout(timer);
    },
  };
};
```

`module.exports.default` works too.

- The factory runs at the first `host.call` from a project window, once per open project. Each project has its own
  instance, and its `ctx.project` does not change.
- `handle(cmd, ...args)` answers with a value or a promise. A thrown error or a rejected promise reaches the window as
  `{ error: <message> }` and is written to the journal with its stack.
- `stop(why)` must stop the instance's timers and watchers. It is called when the project window closes, the plugin is
  turned off, or the main-part checkbox is cleared. The next call reads your files from disk again, so an edit of
  `main.js` is picked up after reopening the window.
- **Without `stop`** the instance lives until the program exits and is never replaced by new code (otherwise its timers
  would run twice). The journal says so.

The journal shows the life of a main part: `плагин <id>: главная часть подключена для <project folder> (<main.js>)`,
`плагин <id>: главная часть остановлена — <why>`, `плагин <id>: главная часть не подключилась: <error>`.

### `ctx` (`MainCtx`)

| Member | What it does |
|---|---|
| `id` | The plugin id. |
| `project` | `{ id, name, path }`. |
| `dataDir` | `%APPDATA%\Kermach\plugins-data\<id>`, created before the factory runs. Keep the plugin's files here. |
| `log(text)` | A line in `main.log`: `плагин <id>: <text>`. |
| `settings.get()` | The plugin's own settings bag, `{}` when empty. |
| `settings.set(bag)` | Replaces the whole bag; it does not merge. To add a field: `set({ ...settings.get(), field })`. `null` deletes the bag. Answers the bag as written. A bag over 65536 characters of JSON is refused: the answer is the previous bag with a non-enumerable `refused` field, the reason. |
| `send(event, payload)` | An event to the project window, for `host.on(event, cb)`. Answers `false` when there is no window or the instance has stopped. |
| `terminals()` | `Promise<{ tabs, waiting, moved } \| { error }>`: the project's live tabs (`sid`, `kind`, `title`, `ownTitle`, `state`, `alive`, `pid`, `claudeSessionId`, `codexSessionId`, …) the sids of tabs still starting, and in `moved` the earlier sid of each tab that came back under a new one since the program started. |
| `onState(cb)` | `cb({ sid, state, by, at })` on each state change of a project tab. Returns the unsubscribe; the instance's subscriptions end with it. |
| `readTab(sid, format?)` | `Promise<{ text } \| { error }>`: the output of a project tab, `'text'` (default) or `'ansi'`. |
| `writeTab(sid, data)` | `Promise<{ ok: true } \| { error }>`: bytes into a project tab, Enter is `'\r'`, up to 65536 characters. The journal gets the length, not the text. |
| `openTab(options)` | `Promise<{ session } \| { error }>`: a new tab in the project window. `kind` is `claude`, `codex`, `shell` or `agent:<id>`; also `args`, `cwd` (inside the project), `env`, `title`, `prompt` (the first message), `focus: false` (do not switch to it), `agent`, `resume` (a conversation to continue), `mcp`, `hidden: true` (a tab that works and is not drawn), `logPath`. Every field is checked by the program; there is no way to run an arbitrary command. |
| `showTab(sid, { focus }?)` | Shows a hidden tab with its history. |
| `hideTab(sid)` | Hides a tab; its terminal keeps working. |
| `agents()` | `Promise<[{ id, title, prompt }]>`: the agents that can be opened in a tab. Always `await` it. |
| `notify({ sid, state, text })` | A Windows notification about a project tab, `state` `waiting` or `done`, `text` in place of the tab name. A click opens the tab. |

## Events

An event goes one way, from the main part to the project window: `ctx.send(event, payload)` in the main part,
`host.on(event, cb)` in the window part. The payload is copied, so send plain data (objects, arrays, strings, numbers).
An event sent while the window part is off is lost; send the state again when the next `call` comes.

## What is not in v1

- **Capabilities for user plugins.** The program's own plugins get extra functions (links, clipboard, projects,
  settings, tabs) on their host. User plugins do not; whether they will, and with which permissions, is decided later.
  `BuiltInHost`, `Caps` and `CoreHook` in `contract/plugin.ts` describe that host. They are not part of v1 and change
  with the program.
- **Permissions.** A user plugin's window part is limited by the Worker; its main part, once its checkbox is set, is
  not limited at all.
- **The program's own channels.** A plugin that reaches past its host (for example a main part that `require`s files of
  the program) is outside v1, and nothing keeps it working.

## The `apiVersion` rule

- `apiVersion` missing, or the number `1`: the plugin loads as v1.
- Anything else (`2`, the string `"1"`, `null`, …): the plugin is skipped. It is not in Settings, and none of its code
  runs. The journal says: `плагин <id> пропущен: apiVersion <value> не поддерживается (нужна 1) (<path to plugin.json>)`.

Write `"apiVersion": 1` in a new plugin. A plugin written before the field existed keeps working without it.
