// Run by test/main-domain/window-prefs-lazy.test.mts in a node process of its own (a clean require cache):
//   node window-prefs-lazy-driver.cjs <repo root> <data folder>
// Registers the settings of main's build (dist/main/settings.js) on a stand-in ipcMain, as main's start does, and prints
// one JSON line: whether dist/main/window-prefs.js was loaded after the registration, and after the first prefs:get.
'use strict';
const path = require('path');

const [root, data] = process.argv.slice(2);
const out = path.join(root, 'dist', 'main');
const loaded = () => Object.keys(require.cache).some((k) => k === path.join(out, 'window-prefs.js'));
// No Electron: the settings' host is a stand-in with no pages and no windows (test/main-domain/pages-setting.test.mts).
{
  const id = require.resolve(path.join(out, 'adapters', 'electron', 'settings.js'));
  const noop = () => {};
  const host = {
    allPages: () => [],
    windows: () => [],
    systemDark: () => false,
    themeSource: () => 'system',
    whenReady: () => new Promise(noop),
    onPageCreated: noop,
    onSystemLook: noop,
    onAccent: noop,
  };
  require.cache[id] = { id, filename: id, loaded: true, exports: { host } };
}
const handles = new Map();
const adapter = require(path.join(out, 'ipc', 'adapter.js'));
adapter._use({
  ipcMain: { handle: (ch, fn) => handles.set(ch, fn), on: (ch, fn) => handles.set(ch, fn) },
  allowed: () => true,
  allowedNext: () => true,
  log: () => {},
  loadAfterMs: 0,
});
const settings = require(path.join(out, 'settings.js'));
settings.load(data);
settings.register({ dataDir: data, log: () => {} });
const afterRegister = loaded();
void Promise.resolve(handles.get('prefs:get')({ sender: { id: 1 } })).then((prefs) => {
  console.log(JSON.stringify({ afterRegister, afterFirstCall: loaded(), prefs }));
  process.exit(0);
});
