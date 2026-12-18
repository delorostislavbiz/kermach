// t2039: cache warm-up in a Claude TAB (warmBy 'tab') does not write over a previous command, a Ctrl+R search, the /model and /rewind pickers, or the /add-dir window.
// A real project window (hidden), its own daemon, channel and data folder. The warm-up pause is 6 s (KERMACH_WARM_MIN 0.1), sleep is off.
// One Claude tab H, the cases one after another (like spikes\t2030-real-warm\win.js for a terminal tab):
//   1 - an empty box: the warm-up goes out, the two warm-up turns end by the hook, the state and stateAt do not move;
//   3b - a previous command by arrow up, 4c - a Ctrl+R search, 4a - the /model picker, 4b - the /rewind picker, 4d - the /add-dir window: warm-up is on for WAIT_NEG ms - 0 went out;
//   6 - the picker is closed (Esc), an empty box again: the warm-up went again.
// Before every negative case the warm-up is off: the preparation does not collide with a warm-up turn.
// The fake claude is fake-claude.js (the default). T_WARM_TAB_REAL=1 - the real claude.exe in C:\kermach-check
// with --strict-mcp-config --model haiku --permission-mode default (the substitution is in the program search, the app sets the hooks and --name).
// In the real one, Enter in the /model picker writes the default model into ~/.claude/settings.json: the probe remembers the model field and puts it back
// if it changed (a "restored model" line in the result). The code comes from T_WARM_TAB_SRC or from src\ nearby. The result is result[-real][-<T_WARM_TAB_LABEL>].txt.
// Run: node --check spikes\t-warm-tab\win.js && node_modules\electron\dist\electron.exe spikes\t-warm-tab\win.js (without ELECTRON_RUN_AS_NODE)
require('electron').dialog.showErrorBox = () => {};
const REAL = process.env.T_WARM_TAB_REAL === '1';
const LABEL = process.env.T_WARM_TAB_LABEL || '';
const TAG = [REAL ? 'real' : '', LABEL].filter(Boolean).join('-');
const RESULT = require('path').join(__dirname, TAG ? `result-${TAG}.txt` : 'result.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').appendFileSync(RESULT, `НЕТ  сбой: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// The row of a project, the tab, the menu item and "+ Codex": ids and classes on the legacy pages, the testids on the new ones
// (--pages, ported.cjs).
const { rowOf, tabOf, menuItemOf, plusCodexOf } = require(path.join(__dirname, '..', '_lib', 'projects-row.js'));
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SRC = process.env.T_WARM_TAB_SRC ? path.resolve(process.env.T_WARM_TAB_SRC) : ROOT;
// The tree's entry and main's modules (Migration 04 S4): dist/main/ when the tree is built, main/ for old code.
const APP = require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(SRC);
const SHOTS = REAL ? path.join(ROOT, '.kermach', 'proofs', 't2039', TAG) : path.join(__dirname, 'screens', TAG || 'gate');
fs.mkdirSync(SHOTS, { recursive: true });
const daemonExit = require(path.join(__dirname, '..', '_lib', 'daemon-exit.js'));
const RUN = Date.now().toString(36);
const DATA = path.join(__dirname, 'data', RUN);
const HOME = os.homedir();
const SETTINGS = path.join(HOME, '.claude', 'settings.json');
const GUARDED = [SETTINGS, path.join(HOME, '.codex', 'config.toml')];
const hashOf = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16); } catch { return 'нет файла'; } };
const hashes0 = GUARDED.map(hashOf);
const modelOf = () => { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).model; } catch { return undefined; } };
const model0 = modelOf();
const guard = REAL ? null : require(path.join(__dirname, '..', '_lib', 'home-guard.js')).start(GUARDED);

const lines = [`src: ${SRC}`, `прогон ${RUN}${TAG ? `, метка ${TAG}` : ''}; claude ${REAL ? 'НАСТОЯЩИЙ' : 'подставной (fake-claude.js)'}`];
const verdict = [];
let bad = 0;
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} с`;
const save = () => { try { fs.writeFileSync(RESULT, `${lines.join('\n')}\n`); } catch {} };
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${stamp()}  ${msg}`); if (!cond) bad++; save(); return !!cond; };
const info = (msg) => { lines.push(`     ${stamp()}  ${msg}`); save(); };

// Environment: remove everything that comes from the session that runs the probe (a nested claude must not think it is a child, and the hooks must not go to the owner's own app).
// [kermach-next] KERMACH_DAEMON_ENTRY survives the cleanup: the same check on another daemon file (plan 6.2).
const DAEMON_ENTRY = process.env.KERMACH_DAEMON_ENTRY;
for (const k of Object.keys(process.env)) if (/^(CLAUDE|KERMACH_|TERMINALUS_|ORCA_)/i.test(k)) delete process.env[k];
if (DAEMON_ENTRY) process.env.KERMACH_DAEMON_ENTRY = DAEMON_ENTRY;
fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true });
const LOGS = path.join(DATA, 'logs-fake');
fs.mkdirSync(LOGS, { recursive: true });
process.env.T_WARM_TAB_LOGS = LOGS;
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t2039-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_SLEEP_MIN = '0';
process.env.KERMACH_WARM_MIN = '0.1';
process.env.KERMACH_WARM_MAX_H = '1';
const WAIT_NEG = REAL ? 36000 : 20000;
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const CLAUDE = path.join(HOME, '.local', 'bin', 'claude.exe');
const FAKE = path.join(__dirname, 'fake-claude.js');
const REAL_PRE = ['--strict-mcp-config', '--model', 'haiku', '--permission-mode', 'default'];
if (REAL) {
  let ver = '';
  try { ver = execFileSync(CLAUDE, ['--version'], { encoding: 'utf8', timeout: 20000 }).trim(); } catch (e) { ver = `не узнал: ${e.message}`; }
  info(`claude: ${CLAUDE}, версия ${ver}; флаги перед программными: ${REAL_PRE.join(' ')}; model в ~/.claude/settings.json: ${JSON.stringify(model0)}`);
}
// The claude substitution is in the program search itself (d649), before terminals.js loads.
const fp = require(path.join(APP.mainDir, 'find-program.js'));
const fp0 = fp.findProgram, fpa0 = fp.findProgramsAsync;
const claudeAs = REAL ? { file: CLAUDE, pre: REAL_PRE } : { file: NODE, pre: [FAKE] };
fp.findProgram = (name, ...r) => (name === 'claude' ? claudeAs : fp0(name, ...r));
fp.findProgramsAsync = async (names, ...r) => { const m = await fpa0(names, ...r); if (names.includes('claude')) m.set('claude', claudeAs); return m; };

const electron = require('electron');
const { app, BrowserWindow, dialog, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});
shell.openPath = async () => '';
shell.openExternal = async () => {};
const notes = [];
require(path.join(APP.mainDir, 'notify.js')).show = (o) => { notes.push({ at: Date.now(), o }); };
const client = require(path.join(SRC, 'daemon', 'client.js'));

const projects = require(path.join(APP.mainDir, 'projects.js'));
const DIR = REAL ? (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check') : `${(process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check')}\\t2039-${RUN}`;
fs.mkdirSync(DIR, { recursive: true });
const pA = { id: projects.projectId(DIR), name: 'test', path: projects.normPath(DIR), color: '#62B0FA', icon: 'book', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проба t2039' }, groups: [], projects: [pA] }, null, 2));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ v: 1, lang: '', plugins: { roadmap: false } }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000, step = 250) => {
  for (let t = 0; t < ms; t += step) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(step); }
  return false;
};
const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const byTitle = (t) => all().filter((w) => w.getTitle() === t);
const pageMsgs = [];
const js = (w, code) => w.webContents.executeJavaScript(code);
async function openProject(pw, p) {
  await js(pw, `document.querySelector('${rowOf(p.id)}').click()`);
  let w = null;
  await waitFor(() => (w = byTitle(`${p.name} — Kermach`)[0]), 20000);
  if (!w) return null;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) pageMsgs.push(`${lvl}: ${msg}`);
  });
  await waitFor(() => js(w, `!!document.querySelector('${plusCodexOf()}')`), 20000);
  await sleep(1500);
  return w;
}
const dlog = () => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n'); } catch { return []; } };
const cnt = (sid, re) => dlog().filter((x) => x.includes(sid) && re.test(x)).length;
const SENT = /прогрев кеша, разговор/;
const ENDH = /прогрев кеша — ход закончен$/;
const LONG = /ход прогрева идёт дольше/;
const dlen = () => dlog().filter(Boolean).length;
// Skip reasons since from; the daemon does not write a repeat of the same reason (warmSkip) - then the last one before from, with a mark.
const skips = (sid, from) => {
  const a = dlog().filter(Boolean);
  const pick = (x) => x.filter((y) => y.includes(sid) && /прогрев пропущен/.test(y)).map((y) => y.replace(/^.*прогрев пропущен — /, ''));
  const now = pick(a.slice(from));
  if (now.length) return now;
  const was = pick(a.slice(0, from)).pop();
  return was ? [`${was} (та же причина, что раньше: повтор демон не пишет)`] : [];
};
const flog = () => { try { return fs.readFileSync(path.join(LOGS, 'claude.txt'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const created = [];
/** @type {any} */
let watch = null;
const evs = [];
const list = async () => ((await watch.request('list')).sessions || []);
const one = async (sid) => (await list()).find((s) => s.sid === sid);
const screen = async (sid) => { try { return (await watch.request('read', { sid })).text || ''; } catch (e) { return `(не прочитан: ${e.message || e})`; } };
/** The same rule as the daemon's inputBox after t2031-t2032, applied to the screen text - only for the snapshot captions. */
const boxOn = (text) => {
  const ls = text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-40);
  const rule = (s) => !!s && /^─{10,}$/.test(s);
  const top = (s) => !!s && /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = Math.max(1, ls.length - 10); i < ls.length - 1; i++) {
    if (/^❯(\s|$)/.test(ls[i]) && !/^❯\s*\d+\./.test(ls[i]) && top(ls[i - 1]) && rule(ls[i + 1])) return !ls.slice(i + 2).some((l) => /^(search prompts|no matching prompt):/.test(l));
  }
  return false;
};
/** What is typed in the input box (the prompt-arrow line above the bottom rule of the frame); null if there is no box. */
const fieldText = (text) => {
  const ls = text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-40);
  for (let i = ls.length - 2; i >= Math.max(1, ls.length - 10); i--) if (/^❯(\s|$)/.test(ls[i]) && /^─{10,}/.test(ls[i - 1]) && /^─{10,}$/.test(ls[i + 1])) return ls[i].slice(1).trim();
  return null;
};
const tail = (text, n = 14) => text.split('\n').map((s) => s.replace(/\s+$/, '')).filter(Boolean).slice(-n).join('\n');
const onScr = (t) => (t.match(/\[Kermach: прогрев/g) || []).length;
async function snap(sid, name, note) {
  const s = await one(sid);
  const text = await screen(sid);
  const head = `${name}: ${note}\nвремя пробы ${stamp()}; state ${s && s.state}; meta.warm ${JSON.stringify(s && s.meta && s.meta.warm)}; поле ввода по правилу inputBox: ${boxOn(text) ? 'есть' : 'нет'}\n--- буфер терминала (как его отдаёт демон, read)\n`;
  fs.writeFileSync(path.join(SHOTS, `screen-${name}.txt`), head + text);
  return { s, text };
}
const warm = (sid, on) => watch.request('update', { sid, meta: { warm: on ? '1' : null } });
/** The model in ~/.claude/settings.json changed (Enter in /model): put back the previous value of that field only. */
function keepModel(where) {
  if (!REAL) return;
  const now = modelOf();
  if (now === model0) return;
  try {
    const raw = fs.readFileSync(SETTINGS, 'utf8');
    const fixed = model0 === undefined ? raw : raw.replace(/("model"\s*:\s*)"[^"]*"/, `$1${JSON.stringify(model0)}`);
    if (fixed !== raw) fs.writeFileSync(SETTINGS, fixed);
    info(`${where}: model в ~/.claude/settings.json стал ${JSON.stringify(now)} — вернул ${JSON.stringify(modelOf())} (было ${JSON.stringify(model0)})`);
    verdict.push(`внимание: Enter в /model записал модель по умолчанию ${JSON.stringify(now)} в ~/.claude/settings.json — проба вернула ${JSON.stringify(model0)}`);
  } catch (e) { ok(false, `${where}: model поменялся на ${JSON.stringify(now)}, вернуть не смог: ${e}`); }
}

async function menuPick(w, sid, id) {
  await js(w, `(() => { const el = document.querySelector('${tabOf(sid)}'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
  await waitFor(() => js(w, `!!document.querySelector('${menuItemOf('')}')`), 3000);
  const items = await js(w, `[...document.querySelectorAll('${menuItemOf('')}')].map((e) => ({ id: e.dataset.id, text: e.textContent.trim() }))`);
  await js(w, `(() => { const el = document.querySelector('${menuItemOf(id)}'); if (el) el.click(); else document.querySelector('.dlg-menu-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
  await sleep(600);
  return items;
}

async function run() {
  const terminals = require(path.join(APP.mainDir, 'terminals.js'));
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('${rowOf(pA.id)}')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  watch = await client.connect({ role: 'test', name: 't2039 watch' });
  for (const ev of ['state', 'hook']) watch.on(ev, (m) => evs.push({ ev, at: Date.now(), m }));
  const typeIn = async (sid, d) => { await watch.request('write', { sid, data: d }); };
  const say = async (sid, text) => { await typeIn(sid, text); await sleep(400); await typeIn(sid, '\r'); };

  // A Claude tab, like "+" then Claude: the app sets the hooks, the conversation id and --name.
  const r = await terminals.openFromPlugin(pA, { kind: 'claude' }, { core: true });
  const H = r && r.session && r.session.sid;
  if (!ok(!!H, `открыта вкладка Claude ${H || JSON.stringify(r)}`)) return;
  await waitFor(() => js(w, `!!document.querySelector('${tabOf(H)}')`), 10000);
  const conv = String((await one(H))?.meta?.claudeSessionId || '');
  const up = await waitFor(async () => boxOn(await screen(H)), REAL ? 60000 : 20000, 500);
  ok(up, `H: claude поднялся, внизу поле ввода; разговор ${conv}, вид ${(await one(H))?.agent}`);
  created.push(`H: вкладка Claude ${H}, разговор ${conv}${REAL ? ' (настоящий claude, C:\\kermach-check)' : ' (подставной)'}`);
  const firstTurn = async (text) => {
    await say(H, text);
    await waitFor(async () => (await one(H))?.state === 'working', 20000, 200);
    return ok(await waitFor(async () => (await one(H))?.state === 'done', 120000, 500), `H: ход «${text.slice(0, 40)}» — состояние ${(await one(H))?.state} (по хуку Stop)`);
  };
  await firstTurn('Ответь одним словом: привет');
  await sleep(1500);
  info(`H: экран после первого хода:\n${tail(await screen(H), 8)}`);
  /** The warm-up is off and none of its turns is running. */
  const quiet = async () => {
    await warm(H, false);
    await waitFor(() => cnt(H, ENDH) + cnt(H, LONG) >= cnt(H, SENT), 60000, 500);
    await waitFor(async () => (await one(H))?.state === 'done', 30000, 500);
    await sleep(1500);
  };

  // Case 1: an empty box. The warm-up is turned on by the tab menu item.
  const it = await menuPick(w, H, 'warm');
  const wi = it.find((x) => x.id === 'warm');
  ok(!!wi && /Прогрев кеша: включить/.test(wi.text), `H: в меню вкладки Claude пункт «${wi ? wi.text : 'нет'}»`);
  if (!(await waitFor(async () => (await one(H))?.meta?.warm === '1', 5000))) { info('H: пункт не включил — включаю запросом update'); await warm(H, true); }
  const tH = Date.now();
  const stateAtH = (await one(H)).stateAt;
  await snap(H, '1-empty-start', 'случай 1, пустое поле, прогрев только что включён');
  const twoEnds = await waitFor(() => cnt(H, ENDH) >= 2, REAL ? 200000 : 60000, 500);
  // The Stop hook arrives before claude has drawn the box (for the fake one, after 150 ms; a gate run, mwlatcut, captured a screen without the box).
  await waitFor(async () => boxOn(await screen(H)), 10000, 250);
  const s1 =await snap(H, '1-empty-after', 'случай 1, после двух ходов прогрева');
  const sent1 = cnt(H, SENT), end1 = cnt(H, ENDH), long1 = cnt(H, LONG);
  const ev1 = evs.filter((e) => e.at >= tH && e.m.sid === H);
  const okS1 = ok(twoEnds && long1 === 0, `случай 1: прогревов ушло ${sent1}, «ход закончен» (по хуку) ${end1}, «идёт дольше 180 с» ${long1} — за ${Math.round((Date.now() - tH) / 1000)} с`);
  const scrOk = onScr(s1.text) >= 2 && boxOn(s1.text);
  ok(scrOk, `случай 1: на экране строк прогрева ${onScr(s1.text)}, внизу снова пустое поле`);
  ok(s1.s.state === 'done' && s1.s.stateAt === stateAtH && ev1.length === 0, `случай 1: state ${s1.s.state}, stateAt ${s1.s.stateAt === stateAtH ? 'тот же' : 'сдвинулся'}, событий state/hook ${ev1.length}`);
  if (!REAL) ok(flog().filter((x) => x.startsWith(`GOT ${conv} field `)).length >= 2, `случай 1: подставной получил текст прогрева в пустое поле ${flog().filter((x) => x.startsWith(`GOT ${conv} field `)).length} раз`);
  verdict.push(`1. пустое поле — прогрев ушёл и ход кончился, второй тоже: ${okS1 && scrOk ? 'да' : 'НЕТ'} (ушло ${sent1}, кончилось по хуку ${end1})`);

  const ensureEmpty = async (no) => {
    const left = fieldText(await screen(H));
    if (left) { info(`H: перед случаем ${no} в поле «${left.slice(0, 60)}» — Ctrl+C`); await typeIn(H, '\x03'); await sleep(1500); await waitFor(async () => (await one(H))?.state === 'done', 60000, 500); }
    return ok(fieldText(await screen(H)) === '', `H: перед случаем ${no} поле ввода пустое («${fieldText(await screen(H))}»)`);
  };
  /** A negative case: preparation with the warm-up off, then the warm-up is on for WAIT_NEG ms - did 0 go out? */
  const negative = async (no, name, mode, setup, cleanup) => {
    await quiet();
    // After Esc in a Ctrl+R search the real claude leaves the found line in the box (run real-old 1): /model would be appended to it.
    // Ctrl+C only when the box holds text: on an empty box the second press would close claude.
    await ensureEmpty(no);
    await setup();
    await sleep(1500);
    const a = await snap(H, `${no}-start`, `случай ${no}, ${name}, прогрев ещё выключен`);
    const n0 = cnt(H, SENT), f0 = flog().length, from = dlen();
    await warm(H, true);
    await sleep(WAIT_NEG);
    const b = await snap(H, `${no}-after`, `случай ${no}, ${name}, прогрев был включён ${WAIT_NEG / 1000} с (пауза прогрева 6 с)`);
    await warm(H, false);
    const n = cnt(H, SENT) - n0;
    const why = [...new Set(skips(H, from))];
    const held = why.length ? `журнал демона: «прогрев пропущен — ${why.join('»; «')}»` : `пропуска в журнале нет; state в начале ${a.s.state}, в конце ${b.s.state}`;
    // Where the first warm-up text landed (the fake one writes the mode); for the real one it is visible in the screen snapshot.
    const got = flog().slice(f0).filter((x) => /^(GOT|KEY|LINE) /.test(x)).map((x) => x.replace(`${conv} `, '').slice(0, 120));
    const where = REAL ? `на экране строк прогрева ${onScr(a.text)} → ${onScr(b.text)}` : `подставной получил: ${got.slice(0, 4).join(' | ') || 'ничего'}`;
    const good = ok(n === 0 && onScr(b.text) <= onScr(a.text) && !got.some((x) => x.startsWith(`GOT ${mode}`)), `случай ${no} (${name}): прогревов ушло ${n}; ${where}; ${held}; state ${a.s.state}/${b.s.state}`);
    verdict.push(`${no}. ${name} — прогрев не шлёт: ${good ? 'да' : 'НЕТ'} (ушло ${n}; ${held}${REAL ? '' : `; ${where}`})`);
    await cleanup();
    keepModel(`случай ${no}`);
    return good;
  };
  const escBack = async () => {
    await typeIn(H, '\x1b');
    await sleep(1500);
    if (!boxOn(await screen(H))) { await typeIn(H, '\x1b'); await sleep(1500); }
    if (!boxOn(await screen(H))) { await typeIn(H, '\x03'); await sleep(1500); }
    info(`H: после Esc поле ввода ${boxOn(await screen(H)) ? 'есть' : 'НЕТ'}:\n${tail(await screen(H), 6)}`);
    await waitFor(async () => (await one(H))?.state === 'done', 120000, 500);
  };
  const clearField = async () => {
    await typeIn(H, '\x03');
    await sleep(1500);
    if (!boxOn(await screen(H))) { await typeIn(H, '\x1b'); await sleep(1500); }
    info(`H: поле после очистки (${boxOn(await screen(H)) ? 'пустое' : 'НЕ пустое'}):\n${tail(await screen(H), 6)}`);
    await waitFor(async () => (await one(H))?.state === 'done', 120000, 500);
  };

  await negative('3b-history', 'в поле прошлая команда стрелкой вверх', 'field', async () => {
    await typeIn(H, '\x1b[A');
    await sleep(800);
    if (!/History/.test(tail(await screen(H), 8))) { info('H: \\x1b[A не подставил — пробую \\x1bOA'); await typeIn(H, '\x1bOA'); }
  }, clearField);
  await negative('4c-search', 'открыт поиск по истории Ctrl+R', 'search', async () => { await typeIn(H, '\x12'); await sleep(1500); }, escBack);
  await negative('4a-model', 'открыт выбор /model', 'model', async () => { await say(H, '/model'); await sleep(1500); }, escBack);
  await negative('4b-rewind', 'открыт выбор отката /rewind', 'rewind', async () => { await say(H, '/rewind'); await sleep(2000); }, escBack);
  // Case 4d (like t2030 4d-adddir): the /add-dir window with its own path field in a box frame - the warm-up text would go into the path, and Enter would add the folder.
  await negative('4d-adddir', 'открыто окно /add-dir с полем пути', 'adddir', async () => { await say(H, '/add-dir'); await sleep(2000); }, escBack);

  // Case 6: the picker is closed, an empty box again - the skipped warm-up goes again.
  await quiet();
  const ok6box = (await ensureEmpty('6')) && boxOn(await screen(H));
  const n6 = cnt(H, SENT), e6 = cnt(H, ENDH), f6 = flog().length, t6 = Date.now();
  await warm(H, true);
  const back = await waitFor(() => cnt(H, ENDH) - e6 >= 1, REAL ? 120000 : 40000, 500);
  const x6 = await snap(H, '6-again-after', 'случай 6, выбор закрыт, пустое поле, прогрев снова включён');
  const got6 = flog().slice(f6).filter((x) => x.startsWith('GOT ')).map((x) => x.split(' ')[2]);
  ok(ok6box && back && (REAL || got6[0] === 'field'), `случай 6: поле пустое перед включением ${ok6box ? 'да' : 'НЕТ'}; прогревов ушло ${cnt(H, SENT) - n6}, кончилось ${cnt(H, ENDH) - e6} за ${Math.round((Date.now() - t6) / 1000)} с${REAL ? '' : `; подставной получил в режиме ${got6.join(',') || 'ничего'}`}; внизу поле ${boxOn(x6.text) ? 'есть' : 'НЕТ'}`);
  verdict.push(`6. выбор закрыт — прогрев пошёл снова: ${back ? 'да' : 'НЕТ'} (ушло ${cnt(H, SENT) - n6})`);
  await quiet();
  try { fs.copyFileSync(path.join(LOGS, 'claude.txt'), path.join(__dirname, TAG ? `fake-log-${TAG}.txt` : 'fake-log.txt')); } catch {}
}

async function finish() {
  lines.push('', '— итог по случаям', ...verdict, '', '— итого');
  info(`созданные разговоры: ${created.join('; ')}; папка: ${DIR}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ` — ${pageMsgs.slice(0, 5).join(' | ')}` : ''}`);
  const mlog = path.join(DATA, 'logs', 'main.log');
  const mbad = fs.existsSync(mlog) ? fs.readFileSync(mlog, 'utf8').split('\n').filter((x) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не прочитан|не читается|не переключён/i.test(x)) : [];
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.slice(0, 3).join(' | ') : ''}`);
  try {
    const dl = dlog();
    fs.writeFileSync(path.join(__dirname, TAG ? `daemon-log-${TAG}.txt` : 'daemon-log.txt'), dl.join('\n'));
    const crash = dl.filter((x) => /упала|uncaught|TypeError|ReferenceError/.test(x));
    ok(crash.length === 0, `падений в журнале демона: ${crash.length}${crash.length ? ' — ' + crash.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, `журнал демона не прочитан: ${e}`); }
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}`);
  try { if (watch) watch.close(); } catch {}
  try { const d = await client.connect({ role: 'test', name: 't2039' }); if (d) await daemonExit.stop(d, lines); } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  keepModel('конец пробы');
  if (REAL) {
    const hashes1 = GUARDED.map(hashOf);
    const same = hashes1.every((h, i) => h === hashes0[i]);
    ok(same || modelOf() === model0, `~/.claude/settings.json и ~/.codex/config.toml: хэши ${same ? 'до и после одни' : `поменялись (${hashes0.join(', ')} → ${hashes1.join(', ')})`}; model ${JSON.stringify(modelOf())}, было ${JSON.stringify(model0)}`);
  } else if (guard) guard.report(ok, lines, 'хэши настроек до и после одни');
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `${lines.join('\n')}\n`);
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, `проба не уложилась в ${REAL ? 720 : 300} с`); finish(); }, REAL ? 720000 : 300000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой пробы: ${e.stack || e}`)).finally(finish));
require(APP.entry);
daemonExit.guard(RESULT, lines);
