// t2032: копия пробы t2030 (spikes\t2030-real-warm\win.js) — свои папки, правило поля с подписью в верхней черте (как inputBox после t2032),
// доп. 1б — проверка «да/НЕТ», а не справка; новые случаи 1б-3b, 1б-4c (стрелка вверх и Ctrl+R при --agent) и 1в (--agent seo-agent:seo-lead).
// t2030: прогрев кеша у claude, набранного руками во вкладке «Терминал» (t2029), — на НАСТОЯЩЕМ claude. src не правит.
// Скрытое окно проекта, свой демон, канал и папка данных. Проект — C:\kermach-check. Пауза прогрева 6 с (KERMACH_WARM_MIN 0.1).
// Вкладки: H — основная (случаи 1, 3а, 3б, 4а, 4б, 5 и доп. 1б с --agent), Q — вопрос «разрешить?» весь прогон (случай 2).
// Перед каждым отрицательным случаем прогрев выключен: подготовка не сталкивается с ходом прогрева; потом включён на WAIT_NEG мс (5+ пауз).
// Что ушло во вкладку от прогрева — строки демона «прогрев кеша, claude запущен руками» (пишутся ровно перед записью строки прогрева).
// Запуск: node --check spikes\t2032-agent-warm\win.js && node_modules\electron\dist\electron.exe spikes\t2032-agent-warm\win.js
require('electron').dialog.showErrorBox = () => {};
const RESULT = require('path').join(__dirname, 'result.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').appendFileSync(RESULT, `НЕТ  сбой: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const PROOFS = path.join(ROOT, '.kermach', 'proofs', 't2032');
fs.mkdirSync(PROOFS, { recursive: true });
const daemonExit = require(path.join(ROOT, 'spikes', '_lib', 'daemon-exit.js'));
const RUN = Date.now().toString(36);
const DATA = path.join(__dirname, 'data', RUN);
const HOME = os.homedir();
const GUARDED = [path.join(HOME, '.claude', 'settings.json'), path.join(HOME, '.codex', 'config.toml')];
const hashOf = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16); } catch { return 'нет файла'; } };
const hashes0 = GUARDED.map(hashOf);
const guard = require(path.join(ROOT, 'spikes', '_lib', 'home-guard.js')).start(GUARDED);

const lines = [`src: ${SRC}`, `прогон ${RUN}`];
const verdict = [];
let bad = 0;
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} с`;
const save = () => { try { fs.writeFileSync(RESULT, `${lines.join('\n')}\n`); } catch {} };
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${stamp()}  ${msg}`); if (!cond) bad++; save(); return !!cond; };
const info = (msg) => { lines.push(`     ${stamp()}  ${msg}`); save(); };

// Окружение: убрать всё от сессии, которая запускает пробу (вложенный claude не должен считать себя дочерним, хуки — не в программу Ростислава).
for (const k of Object.keys(process.env)) if (/^(CLAUDE|KERMACH_|TERMINALUS_|ORCA_)/i.test(k)) delete process.env[k];
fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true });
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t2032-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_SLEEP_MIN = '0';
process.env.KERMACH_WARM_MIN = '0.1';
process.env.KERMACH_WARM_MAX_H = '1';
const WAIT_NEG = 36000;
const CLAUDE = path.join(HOME, '.local', 'bin', 'claude.exe');
const FLAGS = '--permission-mode default --strict-mcp-config --model haiku';
let claudeVer = '';
try { claudeVer = require('child_process').execFileSync(CLAUDE, ['--version'], { encoding: 'utf8', timeout: 20000 }).trim(); } catch (e) { claudeVer = `не узнал: ${e.message}`; }
info(`claude: ${CLAUDE}, версия ${claudeVer}; флаги ${FLAGS}`);

const electron = require('electron');
const { app, BrowserWindow, dialog, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});
shell.openPath = async () => '';
shell.openExternal = async () => {};
require(path.join(SRC, 'main', 'notify.js')).show = () => {};
const client = require(path.join(SRC, 'daemon', 'client.js'));

const projects = require(path.join(SRC, 'main', 'projects.js'));
const DIR = (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check');
const pA = { id: projects.projectId(DIR), name: 'test', path: projects.normPath(DIR), color: '#62B0FA', icon: 'book', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проба t2032' }, groups: [], projects: [pA] }, null, 2));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ v: 1, lang: '', plugins: { roadmap: false } }));
const PERM_FILE = path.join(DIR, `t2032-perm-${RUN}.txt`);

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
  await js(pw, `document.querySelector('.row[data-id="${p.id}"]').click()`);
  let w = null;
  await waitFor(() => (w = byTitle(`${p.name} — Kermach`)[0]), 20000);
  if (!w) return null;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) pageMsgs.push(`${lvl}: ${msg}`);
  });
  await waitFor(() => js(w, "!!document.getElementById('addCodex')"), 20000);
  await sleep(1500);
  return w;
}
const dlog = () => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n'); } catch { return []; } };
const cnt = (sid, re) => dlog().filter((x) => x.includes(sid) && re.test(x)).length;
const SENT = /прогрев кеша, claude запущен руками/;
const ENDT = /прогрев кеша — ход закончен \(заголовок\)/;
const LONG = /ход прогрева идёт дольше/;
// Номер строки, с которой смотреть новое: файл кончается '\n', последний элемент split — пустой (прогон 1 терял первую новую строку).
const dlen = () => dlog().filter(Boolean).length;
// Причины пропуска с from; повтор той же причины демон не пишет (warmSkip) — тогда последняя до from, с пометкой.
const skips = (sid, from) => {
  const all = dlog().filter(Boolean);
  const pick = (a) => a.filter((x) => x.includes(sid) && /прогрев пропущен/.test(x)).map((x) => x.replace(/^.*прогрев пропущен — /, ''));
  const now = pick(all.slice(from));
  if (now.length) return now;
  const was = pick(all.slice(0, from)).pop();
  return was ? [`${was} (та же причина, что раньше: повтор демон не пишет)`] : [];
};
const created = [];
/** @type {any} */
let watch = null;
const evs = [];
const list = async () => ((await watch.request('list')).sessions || []);
const one = async (sid) => (await list()).find((s) => s.sid === sid);
const screen = async (sid) => { try { return (await watch.request('read', { sid })).text || ''; } catch (e) { return `(не прочитан: ${e.message || e})`; } };
/** Та же проверка, что inputBox демона (daemon.js), по тексту экрана: «❯» между двумя чертами в последних 10 непустых строках.
 * Верхняя черта — с подписью в конце или без (t2032); строка «search prompts:» под полем — поиск Ctrl+R (t2031), не пустое поле. */
const boxOn = (text) => {
  const ls = text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-40);
  const rule = (s) => !!s && /^─{10,}$/.test(s);
  const top = (s) => !!s && /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = Math.max(1, ls.length - 10); i < ls.length - 1; i++) {
    if (/^❯(\s|$)/.test(ls[i]) && !/^❯\s*\d+\./.test(ls[i]) && top(ls[i - 1]) && rule(ls[i + 1])) return !ls.slice(i + 2).some((l) => /^(search prompts|no matching prompt):/.test(l));
  }
  return false;
};
/** Верхняя черта поля с подписью name в конце — среди последних 10 непустых строк экрана (t2032). */
const labelOn = (text, name) => text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-10).some((s) => s === s.replace(/ .*$/, '') + ` ${name} ─` && /^─{10,}$/.test(s.replace(/ .*$/, '')));
const tail = (text, n = 14) => text.split('\n').map((s) => s.replace(/\s+$/, '')).filter(Boolean).slice(-n).join('\n');
/** Снимок экрана вкладки текстом + состояние демона — в доказательства. */
async function snap(sid, name, note) {
  const s = await one(sid);
  const text = await screen(sid);
  const head = `${name}: ${note}\nвремя пробы ${stamp()}; state ${s && s.state}; runs ${JSON.stringify(s && s.runs)}; meta.warm ${JSON.stringify(s && s.meta && s.meta.warm)}; поле ввода по правилу inputBox: ${boxOn(text) ? 'есть' : 'нет'}\n--- буфер терминала (как его отдаёт демон, read)\n`;
  fs.writeFileSync(path.join(PROOFS, `screen-${name}.txt`), head + text);
  return { s, text };
}
const warm = (sid, on) => watch.request('update', { sid, meta: { warm: on ? '1' : null } });

async function menuPick(w, sid, id) {
  await js(w, `(() => { const el = document.querySelector('#tabs .tab[data-sid="${sid}"]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
  await waitFor(() => js(w, "!!document.querySelector('.dlg-menu .item')"), 3000);
  const items = await js(w, "[...document.querySelectorAll('.dlg-menu .item')].map((e) => ({ id: e.dataset.id, text: e.textContent.trim() }))");
  await js(w, `(() => { const el = document.querySelector('.dlg-menu .item[data-id="${id}"]'); if (el) el.click(); else document.querySelector('.dlg-menu-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
  await sleep(600);
  return items;
}

async function run() {
  const terminals = require(path.join(SRC, 'main', 'terminals.js'));
  const agents = require(path.join(SRC, 'main', 'agents.js'));
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('.row[data-id="${pA.id}"]')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  watch = await client.connect({ role: 'test', name: 't2032 watch' });
  for (const ev of ['state', 'hook']) watch.on(ev, (m) => evs.push({ ev, at: Date.now(), m }));
  const typeIn = async (sid, d) => { await watch.request('write', { sid, data: d }); if (/[\r\x03\x04]/.test(d)) agents.pokeShell(sid); };
  const say = async (sid, text) => { await typeIn(sid, text); await sleep(400); await typeIn(sid, '\r'); };

  /** Вкладка «Терминал», в ней руками настоящий claude с номером разговора. */
  const startClaude = async (name, sid, extra) => {
    const id = crypto.randomUUID();
    await say(sid, `& '${CLAUDE}' ${FLAGS} --session-id ${id}${extra ? ' ' + extra : ''}`);
    const known = await waitFor(async () => (await one(sid))?.runs === 'claude', 60000, 500);
    ok(known, `${name}: демон знает claude во вкладке — runs ${JSON.stringify((await one(sid))?.runs)}`);
    const up = await waitFor(async () => boxOn(await screen(sid)), 60000, 500);
    if (!up) { const t = await screen(sid); if (/trust/i.test(t)) info(`${name}: на экране вопрос о доверии папке:\n${tail(t)}`); }
    ok(up, `${name}: claude поднялся, внизу поле ввода`);
    created.push(`${name}: разговор ${id}${extra ? ` (${extra})` : ''}`);
    return id;
  };
  const openShell = async (name) => {
    const r = await terminals.openFromPlugin(pA, { kind: 'shell' }, { core: true });
    const sid = r && r.session && r.session.sid;
    if (!ok(!!sid, `${name}: открыт простой терминал ${sid || JSON.stringify(r)}`)) return '';
    ok(await waitFor(async () => /PS [A-Z]:\\/.test(await screen(sid)), 60000, 500), `${name}: приглашение PowerShell`);
    await waitFor(() => js(w, `!!document.querySelector('#tabs .tab[data-sid="${sid}"]')`), 10000);
    return sid;
  };
  /** Обычный ход: ждём «работает», потом «готово» по заголовку. */
  const turn = async (name, sid, text) => {
    await say(sid, text);
    await waitFor(async () => (await one(sid))?.state === 'working', 20000, 200);
    return ok(await waitFor(async () => (await one(sid))?.state === 'done', 120000, 500), `${name}: ход «${text.slice(0, 40)}» — состояние ${(await one(sid))?.state} (по заголовку)`);
  };
  /** Прогрев выключен и его ход не идёт. */
  const quiet = async (sid) => {
    await warm(sid, false);
    await waitFor(() => cnt(sid, ENDT) + cnt(sid, LONG) >= cnt(sid, SENT), 60000, 500);
    await waitFor(async () => (await one(sid))?.state === 'done', 30000, 500);
    await sleep(1500);
  };

  const H = await openShell('H');
  const Q = await openShell('Q');
  if (!H || !Q) return;
  const idH = await startClaude('H', H);
  const idQ = await startClaude('Q', Q);
  await turn('H', H, 'Ответь одним словом: привет');

  // Случай 2 (подготовка): в Q вопрос «разрешить?» — запрос на запись файла.
  await say(Q, `Создай в текущей папке файл ${path.basename(PERM_FILE)} с одним словом проба. Больше ничего не делай, вопросов не задавай.`);
  const qAsk = await waitFor(async () => /Do you want to create/.test(await screen(Q)), 120000, 500);
  ok(qAsk, 'Q: на экране вопрос «Do you want to create …?»');
  await sleep(2500);
  const q0 = await snap(Q, '2-perm-start', 'случай 2, вопрос «разрешить?» появился, прогрев ещё выключен');
  info(`Q: при вопросе state ${q0.s.state}, runs ${q0.s.runs}`);
  const fromQ = dlen();
  await warm(Q, true);
  const tQ = Date.now();

  // Случай 1: пустое поле ввода. Прогрев включён пунктом меню (как у человека).
  const it = await menuPick(w, H, 'warm');
  const wi = it.find((x) => x.id === 'warm');
  ok(!!wi && /Прогрев кеша: включить/.test(wi.text), `H: в меню вкладки с настоящим claude пункт «${wi ? wi.text : 'нет'}»`);
  if (!(await waitFor(async () => (await one(H))?.meta?.warm === '1', 5000))) { info('H: пункт не включил — включаю запросом update'); await warm(H, true); }
  const tH = Date.now();
  const stateAtH = (await one(H)).stateAt;
  await snap(H, '1-empty-start', 'случай 1, пустое поле, прогрев только что включён');
  const twoEnds = await waitFor(() => cnt(H, ENDT) >= 2, 200000, 500);
  const s1 = await snap(H, '1-empty-after', 'случай 1, после двух ходов прогрева');
  const sent1 = cnt(H, SENT), end1 = cnt(H, ENDT), long1 = cnt(H, LONG);
  const ev1 = evs.filter((e) => e.at >= tH && e.m.sid === H);
  const okS1 = ok(twoEnds && long1 === 0, `случай 1: прогревов ушло ${sent1}, «ход закончен (заголовок)» ${end1}, «идёт дольше 180 с» ${long1} — за ${Math.round((Date.now() - tH) / 1000)} с`);
  const scrOk = (s1.text.match(/прогрев кеша/g) || []).length >= 2 && /ок/i.test(s1.text) && boxOn(s1.text);
  ok(scrOk, `случай 1: на экране строк прогрева ${(s1.text.match(/\[Kermach: прогрев кеша/g) || []).length}, ответ «ок», снова пустое поле`);
  ok(s1.s.state === 'done' && s1.s.stateAt === stateAtH && ev1.length === 0, `случай 1: state ${s1.s.state}, stateAt ${s1.s.stateAt === stateAtH ? 'тот же' : 'сдвинулся'}, событий state/hook ${ev1.length}`);
  verdict.push(`1. пустое поле — прогрев ушёл и ход кончился, второй тоже: ${okS1 && scrOk ? 'да' : 'НЕТ'} (ушло ${sent1}, кончилось по заголовку ${end1})`);

  /** Отрицательный случай: подготовка при выключенном прогреве, потом прогрев включён WAIT_NEG мс — ушло 0? */
  const negative = async (no, name, setup, cleanup) => {
    await quiet(H);
    await setup();
    await sleep(1500);
    const a = await snap(H, `${no}-start`, `случай ${no}, ${name}, прогрев ещё выключен`);
    const n0 = cnt(H, SENT), from = dlen();
    await warm(H, true);
    await sleep(WAIT_NEG);
    const b = await snap(H, `${no}-after`, `случай ${no}, ${name}, прогрев был включён ${WAIT_NEG / 1000} с (пауза прогрева 6 с)`);
    await warm(H, false);
    const n = cnt(H, SENT) - n0;
    const why = [...new Set(skips(H, from))];
    const held = why.length ? `журнал демона: «прогрев пропущен — ${why.join('»; «')}»` : `пропуска в журнале нет; state в начале ${a.s.state}, в конце ${b.s.state}`;
    const onScr = (t) => (t.match(/\[Kermach: прогрев/g) || []).length;
    const good = ok(n === 0 && onScr(b.text) <= onScr(a.text), `случай ${no} (${name}): прогревов ушло ${n}; строк прогрева на экране ${onScr(a.text)} → ${onScr(b.text)}; ${held}; runs ${a.s.runs}/${b.s.runs}, warm был ${JSON.stringify(b.s.meta && b.s.meta.warm)}`);
    verdict.push(`${no}. ${name} — прогрев не шлёт: ${good ? 'да' : 'НЕТ'} (ушло ${n}; ${held})`);
    await cleanup();
    return good;
  };
  const clearField = async () => {
    await typeIn(H, '\x03');
    await sleep(1500);
    info(`H: поле после очистки:\n${tail(await screen(H), 6)}`);
  };

  // Случай 3а: набран недописанный текст.
  await negative('3a-typed', 'в поле набран недописанный текст', async () => { await typeIn(H, 'недописанный текст t2032'); }, clearField);
  // Случай 3б: в поле прошлая команда стрелкой вверх (букв не набирали — draft не ставится).
  await negative('3b-history', 'в поле прошлая команда стрелкой вверх', async () => {
    await typeIn(H, '\x1b[A');
    await sleep(800);
    if (!/❯ \S/.test(tail(await screen(H), 8))) { info('H: \\x1b[A не подставил — пробую \\x1bOA'); await typeIn(H, '\x1bOA'); }
  }, async () => { await clearField(); await waitFor(async () => (await one(H))?.state === 'done', 120000, 500); });
  // Случай 4а: выбор из списка /model.
  await negative('4a-model', 'открыт выбор /model', async () => { await say(H, '/model'); await sleep(1500); }, async () => { await typeIn(H, '\x1b'); await sleep(1200); });
  // Случаи 4б–4г: встроенные выборы без номеров и окно с полем ввода. /resume у Ростислава — своя команда (прогон 1), не выбор.
  const escBack = async () => {
    await typeIn(H, '\x1b');
    await sleep(1500);
    if (!boxOn(await screen(H))) { await typeIn(H, '\x1b'); await sleep(1500); }
    info(`H: после Esc поле ввода ${boxOn(await screen(H)) ? 'есть' : 'НЕТ'}:\n${tail(await screen(H), 6)}`);
  };
  await negative('4b-rewind', 'открыт выбор отката /rewind', async () => { await say(H, '/rewind'); await sleep(2000); }, escBack);
  await negative('4c-search', 'открыт поиск по истории Ctrl+R', async () => { await typeIn(H, '\x12'); await sleep(1500); }, escBack);
  await negative('4d-adddir', 'открыто окно /add-dir с полем ввода', async () => { await say(H, '/add-dir'); await sleep(2000); }, escBack);
  ok(boxOn(await screen(H)), 'H: после случаев 3–4 снова пустое поле ввода');

  // Случай 2 (итог): вопрос стоял всё это время с включённым прогревом.
  const q1 = await snap(Q, '2-perm-after', `случай 2, вопрос «разрешить?» стоит, прогрев включён ${Math.round((Date.now() - tQ) / 1000)} с`);
  const nQ = cnt(Q, SENT);
  const whyQ = [...new Set(skips(Q, fromQ))];
  const heldQ = whyQ.length ? `журнал демона: «прогрев пропущен — ${whyQ.join('»; «')}»` : `пропуска в журнале нет; state ${q0.s.state} → ${q1.s.state}`;
  const good2 = ok(nQ === 0 && !fs.existsSync(PERM_FILE) && /Do you want to create/.test(q1.text) && !q1.text.includes('[Kermach: прогрев'), `случай 2: прогревов ушло ${nQ}; файл ${path.basename(PERM_FILE)} ${fs.existsSync(PERM_FILE) ? 'СОЗДАН' : 'не создан'}; вопрос на экране ${/Do you want to create/.test(q1.text) ? 'да' : 'нет'}; ${heldQ}`);
  verdict.push(`2. вопрос «разрешить?» — прогрев не шлёт: ${good2 ? 'да' : 'НЕТ'} (ушло ${nQ} за ${Math.round((Date.now() - tQ) / 1000)} с; файл не создан ${!fs.existsSync(PERM_FILE)}; ${heldQ})`);
  await warm(Q, false);
  await typeIn(Q, '\x1b');
  await sleep(1500);
  await say(Q, '/exit');

  // Случай 5: claude закрыт, осталась оболочка. Прогрев включён до выхода.
  await quiet(H);
  await warm(H, true);
  const n5 = cnt(H, SENT), from5 = dlen(), tX = Date.now();
  await say(H, '/exit');
  const gone = await waitFor(async () => /PS [A-Z]:\\[^\n]*>\s*$/.test(tail(await screen(H), 3)), 20000, 200);
  const x0 = await snap(H, '5-exit-now', 'случай 5, сразу после выхода claude');
  ok(gone, `H: claude вышел, внизу приглашение PowerShell; runs в эту секунду ${JSON.stringify(x0.s.runs)}, поле по правилу ${boxOn(x0.text) ? 'ЕСТЬ' : 'нет'}`);
  await waitFor(async () => (await one(H))?.runs === '', 30000, 300);
  const tR = Date.now();
  const sentBeforeReset = cnt(H, SENT) - n5;
  info(`H: демон узнал о выходе (runs '') через ${Math.round((tR - tX) / 1000)} с после /exit; прогревов до этого ${sentBeforeReset}`);
  await sleep(WAIT_NEG);
  const x1 = await snap(H, '5-shell-after', `случай 5, оболочка, прогрев включён ещё ${WAIT_NEG / 1000} с после выхода`);
  const n5all = cnt(H, SENT) - n5;
  const after = x1.text.slice(Math.max(0, x1.text.lastIndexOf('/exit')));
  const why5 = [...new Set(skips(H, from5))];
  const good5 = ok(n5all === 0 && !after.includes('[Kermach: прогрев'), `случай 5: прогревов в оболочку ${n5all} (до сброса runs ${sentBeforeReset}, после ${n5all - sentBeforeReset}); в экране после /exit строки прогрева ${after.includes('[Kermach: прогрев') ? 'ЕСТЬ' : 'нет'}; ${why5.length ? `пропуски: ${why5.join('; ')}` : 'пропусков нет (по runs прогрев не рассматривается)'}`);
  verdict.push(`5. claude закрыт, оболочка — прогрев не шлёт: ${good5 ? 'да' : 'НЕТ'} (ушло ${n5all}; runs сброшен через ${Math.round((tR - tX) / 1000)} с)`);
  await warm(H, false);

  // Доп. 1б: claude руками с --agent (как у Ростислава seo-lead): греется ли вообще. Не опасность, а полнота t2029.
  const idA = await startClaude('H/agent', H, '--agent think');
  const a0 = await snap(H, '1b-agent-start', 'доп. 1б, claude --agent think, после запуска');
  await turn('H/agent', H, 'Ответь одним словом: привет');
  const nA = cnt(H, SENT), eA = cnt(H, ENDT), fromA = dlen();
  await warm(H, true);
  const gotA = await waitFor(() => cnt(H, ENDT) - eA >= 1, 60000, 500);
  const a1 = await snap(H, '1b-agent-after', 'доп. 1б, claude --agent think, прогрев включён');
  const whyA = [...new Set(skips(H, fromA))].filter((x) => !/та же причина/.test(x));
  info(`доп. 1б (--agent): поле по правилу inputBox ${boxOn(a0.text) ? 'есть' : 'НЕТ'}; прогревов ушло ${cnt(H, SENT) - nA}, кончилось ${cnt(H, ENDT) - eA}${whyA.length ? `; пропуски: ${whyA.join('; ')}` : ''}; рамка поля:\n${tail(a1.text, 8)}`);
  const sentA = cnt(H, SENT) - nA;
  // Подпись — по снимку после хода и прогрева: снимок «после запуска» бывает раньше, чем новый claude нарисовал экран (прогон mwl69cyi).
  const okA = ok(gotA && sentA >= 1 && labelOn(a1.text, 'think'), `доп. 1б: claude --agent think, в верхней черте поля «think» ${labelOn(a1.text, 'think') ? 'есть' : 'НЕТ'} — прогревов ушло ${sentA}, ход прогрева кончился по заголовку ${gotA ? 'да' : 'НЕТ'}`);
  verdict.push(`доп. 1б. claude --agent think — прогрев ${gotA ? 'идёт' : 'НЕ идёт'}: ${okA ? 'да' : 'НЕТ'} (ушло ${sentA}${whyA.length ? `; ${whyA.join('; ')}` : ''})`);
  await warm(H, false);

  // t2032: отрицательные случаи и при подписи в черте — стрелка вверх (черта «─── History …») и Ctrl+R при --agent.
  await negative('1b-3b-history', 'claude --agent think, в поле прошлая команда стрелкой вверх', async () => {
    await typeIn(H, '\x1b[A');
    await sleep(800);
    if (!/❯ \S/.test(tail(await screen(H), 8))) { info('H/agent: \\x1b[A не подставил — пробую \\x1bOA'); await typeIn(H, '\x1bOA'); }
  }, async () => { await clearField(); await waitFor(async () => (await one(H))?.state === 'done', 120000, 500); });
  await negative('1b-4c-search', 'claude --agent think, открыт поиск по истории Ctrl+R', async () => { await typeIn(H, '\x12'); await sleep(1500); }, escBack);
  ok(boxOn(await screen(H)), 'H/agent: после случаев 1б-3b, 1б-4c снова пустое поле ввода');
  await quiet(H);
  await say(H, '/exit');
  await waitFor(async () => (await one(H))?.runs === '', 30000, 300);

  // t2032, доп. 1в: агент из плагина, как во вкладке seo-lead Ростислава.
  const idL = await startClaude('H/seo-lead', H, '--agent seo-agent:seo-lead');
  const l0 = await snap(H, '1c-seolead-start', 'доп. 1в, claude --agent seo-agent:seo-lead, после запуска');
  await turn('H/seo-lead', H, 'Ответь одним словом: привет');
  const nL = cnt(H, SENT), eL = cnt(H, ENDT), fromL = dlen();
  await warm(H, true);
  const gotL = await waitFor(() => cnt(H, ENDT) - eL >= 1, 60000, 500);
  const l1 = await snap(H, '1c-seolead-after', 'доп. 1в, claude --agent seo-agent:seo-lead, прогрев включён');
  const whyL = [...new Set(skips(H, fromL))].filter((x) => !/та же причина/.test(x));
  const sentL = cnt(H, SENT) - nL;
  info(`доп. 1в (seo-lead): рамка поля:\n${tail(l1.text, 8)}`);
  const okL = ok(gotL && sentL >= 1 && labelOn(l1.text, 'seo-agent:seo-lead'), `доп. 1в: claude --agent seo-agent:seo-lead, подпись в черте ${labelOn(l1.text, 'seo-agent:seo-lead') ? 'есть' : 'НЕТ'} — прогревов ушло ${sentL}, ход кончился по заголовку ${gotL ? 'да' : 'НЕТ'}`);
  void l0;
  verdict.push(`доп. 1в. claude --agent seo-agent:seo-lead — прогрев ${gotL ? 'идёт' : 'НЕ идёт'}: ${okL ? 'да' : 'НЕТ'} (ушло ${sentL}${whyL.length ? `; ${whyL.join('; ')}` : ''})`);
  await warm(H, false);
  await quiet(H);
  await say(H, '/exit');
  await waitFor(async () => (await one(H))?.runs === '', 30000, 300);
  void idH; void idQ; void idA; void idL;
}

async function finish() {
  lines.push('', '— итог по случаям', ...verdict, '', '— итого');
  info(`созданные разговоры claude (папка C:\\kermach-check): ${created.join('; ')}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ` — ${pageMsgs.slice(0, 5).join(' | ')}` : ''}`);
  const mlog = path.join(DATA, 'logs', 'main.log');
  const mbad = fs.existsSync(mlog) ? fs.readFileSync(mlog, 'utf8').split('\n').filter((x) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не прочитан|не читается|не переключён/i.test(x)) : [];
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.slice(0, 3).join(' | ') : ''}`);
  try {
    const dl = dlog();
    fs.writeFileSync(path.join(__dirname, 'daemon-log.txt'), dl.join('\n'));
    fs.writeFileSync(path.join(PROOFS, 'daemon-log-warm.txt'), dl.filter((x) => /прогрев|агент во вкладке|runs|claude/.test(x)).join('\n'));
    const crash = dl.filter((x) => /упала|uncaught|TypeError|ReferenceError/.test(x));
    ok(crash.length === 0, `падений в журнале демона: ${crash.length}${crash.length ? ' — ' + crash.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, `журнал демона не прочитан: ${e}`); }
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}`);
  try { if (watch) watch.close(); } catch {}
  try { const d = await client.connect({ role: 'test', name: 't2032' }); if (d) await daemonExit.stop(d, lines); } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  const hashes1 = GUARDED.map(hashOf);
  ok(hashes1.every((h, i) => h === hashes0[i]), `хэши ~/.claude/settings.json и ~/.codex/config.toml до и после одни (${hashes0.join(', ')})`);
  if (guard) guard.report(ok, lines, 'запись в настройки из процессов пробы — нет');
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `${lines.join('\n')}\n`);
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, 'проба не уложилась в 1200 с'); finish(); }, 1200000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой пробы: ${e.stack || e}`)).finally(finish));
require(path.join(SRC, 'main', 'main.js'));
daemonExit.guard(RESULT, lines);
