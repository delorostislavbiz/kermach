// @ts-check
// The window chrome of the plugins' own windows (docs/main-design.md §8.3): pluginWin:look and pluginWin:dict (sync: the window's first paint needs
// them at once, and plugin:call is an invoke) and pluginWin:win (send: minimise, maximise, close). They replace the ten channels each window had of
// its own: auto:look/dict/win, tasks:look/dict/win, dashboard:look/dict/win and browser:edit-dict (the snapshot editor has only the dictionary).
// The access rule is "a plugin window main opened, or the editor" (contract/ipc/windows.ts, access pluginWindow): each window registers itself here
// with a test that names its own webContents (no journal line) and its own sender check, which stays the check, with its old channel name, so a
// refusal answers and writes what it did in 1.1.1. A sender that is none of the windows is refused by the check of every window that had that
// channel, each with its own line, as the separate channels refused it.
const settings = require('./settings');
const i18n = require('./i18n');

/**
 * @typedef {'look' | 'dict' | 'win'} Part
 * @typedef {{
 *   kind: 'pluginWindow' | 'editor',
 *   owns: (wc: Electron.WebContents) => boolean,
 *   check: (e: Electron.IpcMainEvent, channel: string) => unknown,
 *   names: Partial<Record<Part, string>>,
 *   act?: (what: unknown) => void,
 * }} PluginWindow
 * owns: whether wc is this window's (a live window), without a journal line; check: the window's own sender check (fromWindow, editorOf), truthy
 * to let the call through, else it writes its refusal line; names: the old channel of each part the window has; act: what pluginWin:win does.
 */

/** The windows by plugin id, in the order they registered (the order of the refusal lines). @type {Map<string, PluginWindow>} */
const windows = new Map();
let served = false;

/**
 * The check of a call on a part: the window the sender is, through its own check; a sender that is none of them through every window's check.
 * @param {Electron.IpcMainEvent} e @param {Part} part @returns {PluginWindow | null}
 */
function pass(e, part) {
  const list = [...windows.values()].filter((w) => w.names[part]);
  const mine = list.find((w) => w.owns(e.sender));
  if (mine) return mine.check(e, /** @type {string} */ (mine.names[part])) ? mine : null;
  for (const w of list) w.check(e, /** @type {string} */ (w.names[part]));
  return null;
}

/** The three channels, once per process, with the first window that registers: as its own channels were, they exist from its register. */
function serve() {
  if (served) return;
  served = true;
  // Through main's IPC adapter (Migration 04 S6); the checks are each window's own (OWN_CHECK of main/ipc/adapter.ts).
  const serveWindows = require('./ipc/adapter').part('windows');
  // The answer is always set: without it sendSync would hang the window. null for a refused sender, as before.
  serveWindows('pluginWin:look', (e) => (pass(e, 'look') ? settings.look() : null));
  serveWindows('pluginWin:dict', (e) => (pass(e, 'dict') ? i18n.dict() : null));
  serveWindows('pluginWin:win', (e, what) => {
    const w = pass(e, 'win');
    if (w && w.act) w.act(what);
  });
}

/** A plugin's own window, from the plugin's register (where its channels were registered). @param {string} id @param {PluginWindow} w */
function add(id, w) {
  windows.set(id, w);
  serve();
}

/** What kind of plugin window wc is (main/plugin-bridge.js callerOf), or null. @param {Electron.WebContents} wc */
function kindOf(wc) {
  for (const w of windows.values()) if (w.owns(wc)) return w.kind;
  return null;
}

module.exports = { add, kindOf };
