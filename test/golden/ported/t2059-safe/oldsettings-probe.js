// t2079: the real settings module of main (electron is replaced), without windows.
// A settings.json of the old shape (before t1265: no inboxDir and projectsBase) and a non-empty run-state.json of the Roadmap are on disk.
// After load() run-state.json is intact (the same run records), the state in memory is not empty, the settings are read,
// and the folders from projects.json are added to settings.json.
// Variables: T2059_SRC is the src folder (by default ../../src), T2059_OUT is the result file (by default oldsettings-result.txt nearby).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const src = path.resolve(process.cwd(), process.env.T2059_SRC || path.join(__dirname, '../../../..'));
const outFile = path.resolve(__dirname, process.env.T2059_OUT || 'oldsettings-result.txt');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2079-old-'));
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };
let bad = 0;
const ok = (cond, what) => { if (!cond) bad++; say(`${cond ? 'да ' : 'НЕТ'}  ${what}`); };
const finish = () => {
  say(`ИТОГ: ${bad ? 'НЕТ' : 'да'}`);
  fs.writeFileSync(outFile, lines.join('\n') + '\n');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* the folder is temporary */ }
  process.exit(bad ? 1 : 0);
};
process.on('uncaughtException', (e) => { say(`сбой пробы: ${e && e.stack || e}`); bad++; finish(); });

const volDir = path.join(dir, 'plugins-data', 'roadmap');
const volPath = path.join(volDir, 'run-state.json');
fs.mkdirSync(volDir, { recursive: true });
const state = { v: 1, runs: { proj: { t1: { sid: 's1', started: 1700000000001 }, t2: { sid: 's2', started: 1700000000002 } } } };
fs.writeFileSync(volPath, JSON.stringify(state));
const volBefore = fs.readFileSync(volPath, 'utf8');
const inbox = path.join(dir, 'p', '_дела');
fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify({ projects: [{ path: inbox }, { path: path.join(dir, 'p', 'a') }] }));
// The old shape: no inboxDir and projectsBase.
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ v: 1, lang: '', termFont: 17, sound: false, pluginSettings: { roadmap: { pick: 'x' } } }));

const logs = [];
const stub = { ipcMain: { handle() {}, on() {} }, webContents: { getAllWebContents: () => [] }, app: { getPath: () => dir, getLocale: () => 'ru', whenReady: () => new Promise(() => {}) },
  nativeTheme: { on() {} }, systemPreferences: { getAccentColor: () => '' }, BrowserWindow: { getAllWindows: () => [] } };
const orig = Module._load;
Module._load = function (q, ...r) { return q === 'electron' ? stub : orig.call(this, q, ...r); };
// The tree's own main (test/app-entry.cjs): the build dist/main/ from Migration 04 S4, where settings is TypeScript
// since S8; main/ for a tree without a build.
const settingsFile = path.join(require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(src).mainDir, 'settings.js');
const S = require(settingsFile);
say(`код: ${settingsFile}`);
const got = S.load(dir);

let volAfter = '';
try { volAfter = fs.readFileSync(volPath, 'utf8'); } catch (e) { volAfter = `нет файла: ${e}`; }
let runsAfter = {};
try { runsAfter = (JSON.parse(volAfter).runs || {}).proj || {}; } catch { /* corrupt */ }
ok(Object.keys(runsAfter).join(',') === 't1,t2', `run-state.json после load цел: записей ${Object.keys(runsAfter).length} (${Object.keys(runsAfter).join(',') || 'пусто'}), было ${volBefore.length} знаков, стало ${volAfter.length}`);
const mem = (S.pluginSettingsOf('roadmap') || {}).runs;
ok(!!mem && Object.keys(mem.proj || {}).length === 2, `состояние «Роадмапа» в памяти после load: ${JSON.stringify(mem || null)}`);
ok(got.termFont === 17 && got.sound === false && (S.pluginSettingsOf('roadmap') || {}).pick === 'x', `настройки прочитаны: termFont ${got.termFont}, sound ${got.sound}, pick ${(S.pluginSettingsOf('roadmap') || {}).pick}`);
let main = {};
try { main = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')); } catch { /* corrupt */ }
ok(main.inboxDir === inbox && main.projectsBase === path.join(dir, 'p') && !main.pluginSettings?.roadmap?.runs,
  `settings.json дописан папками из projects.json, изменчивых ключей в нём нет: inboxDir ${main.inboxDir}, projectsBase ${main.projectsBase}`);
finish();
