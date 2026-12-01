// t2059: настоящий src/main/settings.js (electron подменён), без окон.
// d981 — set с циклом, массивом, числом, строкой отвечает refused и прежний мешок не стирает; null по-прежнему удаляет мешок.
// d943 — run-state.json «Роадмапа» больше VOL_MAX уже на диске до запуска: запись, которая уменьшает состояние, проходит;
//        запись, которая его увеличивает, — отказ с причиной; после очистки ниже предела обычная запись снова идёт.
// Переменные: T2059_SRC — папка src (по умолчанию ../../src), T2059_OUT — файл итога (по умолчанию settings-result.txt рядом).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const src = path.resolve(process.cwd(), process.env.T2059_SRC || path.join(__dirname, '../../../..'));
const outFile = path.resolve(__dirname, process.env.T2059_OUT || 'settings-result.txt');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2059-set-'));
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };
let bad = 0;
const ok = (cond, what) => { if (!cond) bad++; say(`${cond ? 'да ' : 'НЕТ'}  ${what}`); };
const finish = () => {
  say(`ИТОГ: ${bad ? 'НЕТ' : 'да'}`);
  fs.writeFileSync(outFile, lines.join('\n') + '\n');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* папка временная */ }
  process.exit(bad ? 1 : 0);
};
process.on('uncaughtException', (e) => { say(`сбой пробы: ${e && e.stack || e}`); bad++; finish(); });

// Подготовка d943: состояние «Роадмапа» больше 2 МБ лежит на диске до запуска.
const VOL_MAX = 2 * 1024 * 1024;
const runs = {};
for (let i = 0; JSON.stringify(runs).length <= VOL_MAX + 20000; i++) runs[`t${i}`] = { sid: `s${i}`, started: 1700000000000 + i, pad: 'x'.repeat(400) };
const volDir = path.join(dir, 'plugins-data', 'roadmap');
fs.mkdirSync(volDir, { recursive: true });
fs.writeFileSync(path.join(volDir, 'run-state.json'), JSON.stringify({ v: 1, runs: { proj: runs } }));
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ lang: '', inboxDir: '', projectsBase: '', pluginSettings: { roadmap: { pick: 'x' } } }));

const stub = { ipcMain: { handle() {}, on() {} }, webContents: { getAllWebContents: () => [] }, app: { getPath: () => dir, getLocale: () => 'ru', whenReady: () => new Promise(() => {}) },
  nativeTheme: { on() {} }, systemPreferences: { getAccentColor: () => '' }, BrowserWindow: { getAllWindows: () => [] } };
const orig = Module._load;
Module._load = function (q, ...r) { return q === 'electron' ? stub : orig.call(this, q, ...r); };
const S = require(path.join(src, 'main', 'settings.js'));
S.load(dir);
say(`код: ${path.join(src, 'main', 'settings.js')}`);

// d981
const g = () => JSON.stringify(S.pluginSettingsOf('demo'));
S.set({ pluginSettings: { demo: { step: 1 } } });
const keep = '{"step":1}';
ok(g() === keep, `исходный мешок demo записан: ${g()}`);
const cyc = {}; cyc.self = cyc;
for (const [name, v] of [['цикл', cyc], ['массив [1]', [1]], ['число 5', 5], ['строка "a"', 'a'], ['BigInt', { n: BigInt(1) }]]) {
  S.set({ pluginSettings: { demo: v } });
  const why = S.refusalOf('demo');
  ok(!!why && g() === keep, `set(${name}): refused «${why}», мешок ${g()}`);
}
S.set({ pluginSettings: { demo: { step: 2 } } });
ok(g() === '{"step":2}' && !S.refusalOf('demo'), `обычная запись после отказов идёт: ${g()}, refused «${S.refusalOf('demo')}»`);
S.set({ pluginSettings: { demo: null } });
ok(S.pluginSettingsOf('demo') === undefined && !S.refusalOf('demo'), `set(null) удаляет мешок без отказа: ${g()}, refused «${S.refusalOf('demo')}»`);

// d943
const rm = () => JSON.parse(JSON.stringify(S.pluginSettingsOf('roadmap') || {}));
const volLen = () => { try { return fs.statSync(path.join(volDir, 'run-state.json')).size; } catch { return -1; } };
const start = rm();
const n0 = Object.keys(start.runs.proj).length;
ok(n0 > 0 && JSON.stringify(start.runs).length > VOL_MAX, `при запуске состояние больше предела: ${JSON.stringify(start.runs).length} знаков, ${n0} записей`);
// Рост: новая запись запуска — состояние становится ещё больше.
const grow = { ...start, runs: { proj: { ...start.runs.proj, tNew: { sid: 'new', started: 1 } } } };
S.set({ pluginSettings: { roadmap: grow } });
ok(!!S.refusalOf('roadmap') && !rm().runs.proj.tNew, `запись, которая увеличивает состояние сверх предела, — отказ: «${S.refusalOf('roadmap')}»`);
// Уменьшение по одной записи, как prune: каждая проходит.
let cur = rm();
const ids = Object.keys(cur.runs.proj);
const size0 = volLen();
cur = { ...cur, runs: { proj: { ...cur.runs.proj } } };
delete cur.runs.proj[ids[0]];
S.set({ pluginSettings: { roadmap: cur } });
ok(!S.refusalOf('roadmap') && Object.keys(rm().runs.proj).length === n0 - 1 && volLen() < size0,
  `удаление одной записи при состоянии больше предела проходит: записей ${Object.keys(rm().runs.proj).length}, файл ${size0} → ${volLen()} байт, refused «${S.refusalOf('roadmap')}»`);
// Удаляем по одной, пока состояние не станет меньше предела.
let steps = 0, refusedSteps = 0;
for (const id of ids.slice(1)) {
  const c = rm();
  if (JSON.stringify(c.runs || {}).length < VOL_MAX - 50000) break;
  delete c.runs.proj[id];
  S.set({ pluginSettings: { roadmap: c } });
  steps++;
  if (S.refusalOf('roadmap')) { refusedSteps++; break; }
}
ok(refusedSteps === 0 && JSON.stringify(rm().runs).length < VOL_MAX, `очистка по одной записи: шагов ${steps}, отказов ${refusedSteps}, состояние ${JSON.stringify(rm().runs).length} знаков`);
const after = rm();
after.runs = { proj: { ...after.runs.proj, tNew: { sid: 'new', started: 1 } } };
S.set({ pluginSettings: { roadmap: after } });
ok(!S.refusalOf('roadmap') && !!rm().runs.proj.tNew, `ниже предела новая запись запуска снова записывается: refused «${S.refusalOf('roadmap')}»`);
// Перезапуск: с диска читается уже очищенное состояние.
S.load(dir);
ok(!!rm().runs.proj.tNew && JSON.stringify(rm().runs).length < VOL_MAX, `после перезапуска состояние с диска ниже предела и с новой записью`);
// Выбор человека сверх BAG_MAX по-прежнему отклоняется, даже если состояние при этом уменьшается.
const big = rm();
const ids2 = Object.keys(big.runs.proj);
delete big.runs.proj[ids2[0]];
big.note = 'y'.repeat(70000);
S.set({ pluginSettings: { roadmap: big } });
ok(!!S.refusalOf('roadmap') && rm().note === undefined, `настройки больше BAG_MAX — отказ, как раньше: «${S.refusalOf('roadmap')}»`);
finish();
