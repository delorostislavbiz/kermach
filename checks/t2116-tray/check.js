// Проба t2116: значок Kermach у часов и свои значки отдельных окон. Значок у часов Ростислава не создаётся: класс Tray подменён,
// проверяются вызовы. Демон — свой, на своём канале и в своей папке данных. Окна — скрытые: show подменён на пустой.
// Части:
//  А. Меню значка главного процесса (подставной демон): три пункта; «Выключить демона» с отказом в вопросе — shutdown не уходит,
//     с согласием — штатная остановка stop-all.js шлёт shutdown и зовёт выход; демона нет — строка «не запущен», выключение серое;
//     на выходе держатель запускается, только если у демона есть вкладки и выход не полная остановка.
//  Б. Держатель (настоящий процесс Kermach с --tray и подменным Tray) и настоящий демон с простоем 1,5 с: держатель рисует меню,
//     выходит по «bye» от программы; связь держателя демона не держит — демон без вкладок выходит, держатель за ним;
//     без демона держатель выходит сам; KERMACH_TRAY=0 — выходит сразу.
//  В. «Проекты» — значок и appId программы (t2129). Отдельные окна «Дашборд», «Дела», «Автоматизации», «Вход на сайты»: у каждого свой значок (файл есть, отличается
//     от значка программы и от соседей) и свой appId — своя кнопка на панели задач.
// Запуск: electron.exe spikes\t2116-tray\check.js → result.txt
process.on('uncaughtException', (e) => crash(e));
process.on('unhandledRejection', (e) => crash(e));
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const { spawn, spawnSync } = require('child_process');
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const OUT = __dirname;
const ROOT = path.join(OUT, '..', '..');
const SRC = path.join(ROOT, 'src');
const RESULT = path.join(OUT, 'result.txt');
const lines = [];
let bad = 0;
let done = false;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return cond; };
const info = (msg) => lines.push(`     ${msg}`);
/** Свои процессы: гасятся деревом по номеру в конце. */
const mine = new Set();
function cleanup() {
  for (const pid of mine) { try { process.kill(pid, 0); spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }); info(`погашен свой процесс ${pid}`); } catch {} }
}
function finish() {
  if (done) return;
  done = true;
  cleanup();
  lines.push('', bad ? `ИТОГ: НЕТ, не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  electron.app.exit(bad ? 1 : 0);
}
function crash(e) { lines.push(`НЕТ  сбой: ${e && e.stack || e}`); bad++; finish(); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function until(fn, ms, step = 100) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step); } return fn(); }

// Своя папка данных и свой канал — до загрузки модулей программы: protocol.js читает их при загрузке.
for (const f of fs.readdirSync(OUT)) if (f.startsWith('data-')) { try { fs.rmSync(path.join(OUT, f), { recursive: true, force: true }); } catch {} }
const DATA = path.join(OUT, `data-${Date.now()}`);
fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ plugins: {}, lang: 'ru' }));
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ projects: [], groups: [] }));
const PIPE = `\\\\.\\pipe\\kermach-t2116-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = PIPE;
process.env.KERMACH_IDLE_MS = '1500';
delete process.env.TERMINALUS_DATA;
delete process.env.TERMINALUS_PIPE;
electron.app.setPath('userData', path.join(DATA, 'chromium'));

// Окна не выходят на экран: BrowserWindow для модулей программы — наследник с пустым show и записью значка и appId.
const made = [];
const Real = electron.BrowserWindow;
class Rec extends Real {
  constructor(o = {}) { super({ ...o, show: false }); made.push({ win: this, title: String(o.title || ''), icon: o.icon || '', appId: '' }); }
  show() {}
  showInactive() {}
  focus() {}
  setAppDetails(d) { const m = made.find((x) => x.win === this); if (m) m.appId = d.appId; return super.setAppDetails(d); }
}
const fakeElectron = new Proxy(electron, { get: (t, k) => (k === 'BrowserWindow' ? Rec : t[k]) });
const load0 = Module._load;
Module._load = function (req, ...rest) { return req === 'electron' ? fakeElectron : load0.call(this, req, ...rest); };

const tray = require(path.join(SRC, 'main', 'tray.js'));
const stop = require(path.join(SRC, 'main', 'stop-all.js'));

/** Подменный Tray главного процесса: меню — пункты Menu. */
const trays = [];
class FakeTray {
  constructor() { this.menu = null; this.tip = ''; this.gone = false; this.clicks = {}; trays.push(this); }
  setToolTip(t) { this.tip = t; }
  setContextMenu(m) { this.menu = m; }
  on(ev, fn) { this.clicks[ev] = fn; }
  destroy() { this.gone = true; }
}
const spawned = [];
tray.setProbe({ Tray: FakeTray, spawn: (file, args) => spawned.push(args) });
const real = (m) => m.items.filter((i) => i.type !== 'separator');

/** Подставной клиент демона: list отдаёт вкладки, shutdown записывается. */
function fakeDaemon(sessions) {
  const d = { daemonPid: 0, asked: [], closed: false, on() {}, close() { this.closed = true; },
    request(cmd) { this.asked.push(cmd); return Promise.resolve(cmd === 'list' ? { sessions } : { ok: true }); } };
  return d;
}
const SESS = [
  { sid: 'a', state: 'working', meta: { kind: 'claude' } },
  { sid: 'b', state: 'waiting', meta: { kind: 'codex' } },
  { sid: 'c', state: 'idle', meta: { kind: 'shell' } },
];

async function partA() {
  lines.push('А. Меню значка главного процесса (подставной демон)');
  ok(tray.enabled({ KERMACH_DATA: 'x' }) === false && tray.enabled({}) === true && tray.enabled({ KERMACH_TRAY: '0' }) === false && tray.enabled({ KERMACH_DATA: 'x', KERMACH_TRAY: '1' }) === true,
    'выключатель: у человека значок есть; своя папка данных (проверки) — нет; KERMACH_TRAY=0 — нет; KERMACH_TRAY=1 — есть');
  let d = fakeDaemon(SESS);
  let current = d;
  let quits = 0;
  electron.app.quit = () => { quits++; };
  const asks = [];
  let answer = 1;
  electron.dialog.showMessageBox = async (_w, o) => { asks.push(o); return { response: answer }; };
  const opened = [];
  let stopCalls = 0;
  const link = { current: () => current, stop() {} };
  const t = tray.startMain({ dataDir: DATA, log: () => {}, link, open: () => opened.push(1), noHandOff: () => stop.stopping(),
    stopAll: () => { stopCalls++; return stop.stopAll({ log: (m) => info(`журнал: ${m}`), link, tray: { windows: true } }); } });
  const ft = trays[trays.length - 1];
  await until(() => ft.menu && real(ft.menu.items ? ft.menu : { items: [] }).length && /агент/.test(real(ft.menu)[1].label), 3000);
  const items = real(ft.menu);
  ok(items.length === 3, `в меню три пункта: ${items.map((i) => `«${i.label}»${i.enabled ? '' : ' (серый)'}`).join(', ')}`);
  ok(items[0].label === 'Открыть Kermach', 'первый пункт — «Открыть Kermach»');
  ok(items[1].label === 'Демон работает · 2 агента' && !items[1].enabled, 'второй — строка состояния «Демон работает · 2 агента» (claude и codex; «Терминал» не агент), не нажимается');
  ok(/^Выключить демона/.test(items[2].label) && items[2].enabled, 'третий — «Выключить демона…», доступен');
  ok(ft.tip === 'Kermach — Демон работает · 2 агента', `подсказка значка: «${ft.tip}»`);
  items[0].click();
  ok(opened.length === 1, '«Открыть Kermach» открывает окно «Проекты»');

  // Отказ в вопросе.
  answer = 1;
  items[2].click();
  await until(() => asks.length === 1 && d.asked.length >= 1 && !stop.stopping() && stopCalls === 1, 3000);
  await sleep(300);
  const q = asks[0] || { detail: '', message: '', buttons: [] };
  info(`вопрос: ${q.message} | ${String(q.detail).replace(/\n/g, ' / ')} | кнопки: ${(q.buttons || []).join(', ')}`);
  ok(q.message === 'Выключить демона?', 'вопрос задан — «Выключить демона?»');
  ok(/Агентов во вкладках: 2, из них работают: 1, ждут ответа: 1\. Вкладок всего: 3\./.test(q.detail), 'в вопросе число агентов: 2, работают 1, ждут 1, вкладок 3');
  ok(/закроет их процессы: работа агентов прервётся/.test(q.detail) && /вкладки вернутся: Claude и Codex продолжат свои разговоры/.test(q.detail) && /Окна Kermach закроются/.test(q.detail),
    'в вопросе сказано, что будет: процессы вкладок закроются, работа прервётся, окна закроются, при запуске вкладки вернутся');
  ok(q.cancelId === 1 && q.defaultId === 1, 'по умолчанию — «Отмена»');
  ok(!d.asked.includes('shutdown') && quits === 0, `отказ — демону ничего не послано, кроме list (послано: ${d.asked.join(', ')}), выхода нет`);

  // Агенты стоят — вопрос всё равно задаётся (у кнопки окна «Остановить всё» его нет).
  d = fakeDaemon([{ sid: 'c', state: 'idle', meta: { kind: 'claude' } }]);
  current = d;
  items[2].click();
  await until(() => asks.length === 2, 3000);
  await sleep(300);
  ok(asks.length === 2 && !d.asked.includes('shutdown'), 'агенты стоят — вопрос всё равно задан, после отказа shutdown не послан');

  // Согласие.
  d = fakeDaemon(SESS);
  current = d;
  answer = 0;
  items[2].click();
  await until(() => d.asked.includes('shutdown') && quits === 1, 8000);
  ok(asks.length === 3 && d.asked.includes('shutdown'), `согласие — штатная остановка послала демону shutdown (послано: ${d.asked.join(', ')})`);
  ok(quits === 1, 'после остановки программа выходит (app.quit)');

  // На выходе после полной остановки держатель не нужен.
  t.handOff();
  ok(ft.gone && spawned.length === 0, 'выход после выключения демона — значок убран, держатель не запущен');

  // Демона нет.
  current = null;
  const t2 = tray.startMain({ dataDir: DATA, log: () => {}, link: { current: () => current }, open() {}, noHandOff: () => false, stopAll: async () => false });
  const ft2 = trays[trays.length - 1];
  await sleep(300);
  const it2 = real(ft2.menu);
  ok(it2[1].label === 'Демон не запущен' && !it2[2].enabled, `демона нет — «${it2[1].label}», «Выключить демона» серый`);
  t2.handOff();
  ok(spawned.length === 0, 'демона нет — на выходе держатель не запущен');
  // Демон с вкладками, обычный выход — держатель запускается.
  current = fakeDaemon(SESS);
  const t3 = tray.startMain({ dataDir: DATA, log: () => {}, link: { current: () => current }, open() {}, noHandOff: () => false, stopAll: async () => false });
  await sleep(300);
  t3.handOff();
  ok(spawned.length === 1 && spawned[0].includes('--tray'), `обычный выход, у демона 3 вкладки — запущен держатель: ${JSON.stringify(spawned[0] || [])}`);
  // Перезапуск (noHandOff) — не запускается.
  const t4 = tray.startMain({ dataDir: DATA, log: () => {}, link: { current: () => current }, open() {}, noHandOff: () => true, stopAll: async () => false });
  await sleep(300);
  t4.handOff();
  ok(spawned.length === 1, 'выход под перезапуск (noHandOff) — держатель не запущен');
}

// Б. Держатель — настоящий процесс.
const PROBE_OUT = path.join(DATA, 'tray-probe.jsonl');
const recs = () => { try { return fs.readFileSync(PROBE_OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
function startHolder(extra = {}) {
  const env = { ...process.env, KERMACH_TRAY: '1', KERMACH_TRAY_PROBE: path.join(OUT, 'fake-tray.js'), KERMACH_TRAY_PROBE_OUT: PROBE_OUT, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(process.execPath, [SRC, '--tray'], { env, stdio: 'ignore', windowsHide: true });
  mine.add(p.pid);
  return p;
}
const exited = (p) => new Promise((r) => { if (p.exitCode !== null) r(p.exitCode); else p.once('exit', (c) => r(c)); });
const trayLog = () => { try { return fs.readFileSync(path.join(DATA, 'logs', 'tray.log'), 'utf8'); } catch { return ''; } };

async function partB() {
  lines.push('', 'Б. Держатель значка — процесс Kermach с --tray, настоящий демон (свой канал, простой 1,5 с)');
  // Без демона.
  let h = startHolder();
  let code = await Promise.race([exited(h), sleep(15000).then(() => 'срок')]);
  ok(code !== 'срок' && /демона нет/.test(trayLog()), `демона нет — держатель вышел сам (код ${code})`);
  // Выключатель.
  h = startHolder({ KERMACH_TRAY: '0' });
  code = await Promise.race([exited(h), sleep(15000).then(() => 'срок')]);
  ok(code !== 'срок' && /значок выключен/.test(trayLog()) && !recs().length, 'KERMACH_TRAY=0 — держатель выходит сразу, значка не создаёт');

  const { ensureDaemon } = require(path.join(SRC, 'daemon', 'client.js'));
  const win = await ensureDaemon({ role: 'window', name: 'проба t2116' });
  const dpid = win.daemonPid;
  mine.add(dpid);
  info(`демон пробы ${dpid} на ${PIPE}`);
  h = startHolder();
  const menu = await until(() => recs().find((r) => r.ev === 'menu' && r.pid === h.pid && /агент/.test(JSON.stringify(r.items))), 20000, 200);
  const its = menu ? menu.items.filter((i) => i.type !== 'separator') : [];
  ok(its.length === 3 && its[0].label === 'Открыть Kermach' && its[1].label === 'Демон работает · 0 агентов' && /^Выключить демона/.test(its[2].label),
    `держатель нарисовал меню из трёх пунктов: ${its.map((i) => `«${i.label}»`).join(', ')}`);
  // Память держателя: процесс и его дети (служебные процессы Chromium), рабочий набор и частная память.
  await sleep(1500);
  const ps = spawnSync('powershell.exe', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process; $ids = @(${h.pid}); $ids += ($all | ? { $_.ParentProcessId -eq ${h.pid} }).ProcessId; `
    + `$p = Get-Process -Id $ids -ErrorAction SilentlyContinue; '{0} {1:N0} {2:N0}' -f $p.Count, (($p | Measure-Object WorkingSet64 -Sum).Sum/1MB), (($p | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB)`],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const [cnt, ws, priv] = String(ps.stdout || '').trim().split(/\s+/);
  info(`память держателя: процессов ${cnt}, рабочий набор ${ws} МБ, частная память ${priv} МБ`);
  // «bye» от программы.
  await new Promise((r) => { const s = net.connect(tray.holderPipe(DATA)); s.on('connect', () => s.end('bye\n')); s.on('close', r); s.on('error', r); });
  code = await Promise.race([exited(h), sleep(10000).then(() => 'срок')]);
  ok(code !== 'срок' && recs().some((r) => r.ev === 'destroy' && r.pid === h.pid), `программа открылась («bye» в канал держателя) — держатель убрал значок и вышел (код ${code})`);
  ok(alive(dpid), 'демон жив после выхода держателя');
  // Второй держатель не запускается рядом с первым.
  h = startHolder();
  await until(() => recs().some((r) => r.ev === 'menu' && r.pid === h.pid), 20000, 200);
  const h2 = startHolder();
  code = await Promise.race([exited(h2), sleep(15000).then(() => 'срок')]);
  ok(code !== 'срок' && !recs().some((r) => r.pid === h2.pid), 'второй держатель при живом первом выходит, значка не создаёт');
  // Окно ушло — у демона нет ни вкладок, ни окон, только держатель: демон выходит по простою, держатель за ним.
  win.close();
  const t0 = Date.now();
  const dGone = await until(() => !alive(dpid), 10000, 100);
  const dMs = Date.now() - t0;
  ok(dGone, `демон без вкладок и окон вышел по простою, хотя держатель подключён (${dMs} мс, простой 1,5 с)`);
  code = await Promise.race([exited(h), sleep(10000).then(() => 'срок')]);
  ok(code !== 'срок' && /демон вышел/.test(trayLog()), `держатель вышел вслед за демоном (код ${code})`);
  info('журнал держателя:');
  for (const l of trayLog().trim().split('\n')) info(`  ${l}`);
}

// В. Значки окон.
async function partC() {
  lines.push('', 'В. Свои значки отдельных окон');
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const appIco = path.join(ROOT, 'spikes', 't432-icon', 'icon', 'kermach.ico');
  const ctxLog = () => {};
  const want = [];
  // «Проекты».
  const pw = require(path.join(SRC, 'main', 'projects-window.js'));
  const ctx = { dataDir: DATA, log: ctxLog, daemon: Promise.reject(new Error('нет')).catch(() => null), link: { current: () => null, ensure: async () => null, onClient() {} }, data: { projects: [], groups: [] }, openProject() {} };
  try { pw.open(ctx); want.push(['projects', 'Проекты']); } catch (e) { ok(false, `окно «Проекты» не открылось: ${e.message}`); }
  const dw = require(path.join(SRC, 'main', 'dashboard-window.js'));
  try { dw.register(ctx); dw.open({ show: false }); want.push(['dashboard', 'Дашборд']); } catch (e) { ok(false, `окно «Дашборд» не открылось: ${e.message}`); }
  const tasks = require(path.join(SRC, 'plugins', 'tasks', 'app.js'));
  try { tasks.register({ dataDir: DATA, log: ctxLog }); tasks.open(''); want.push(['tasks', 'Дела']); } catch (e) { ok(false, `окно «Дела» не открылось: ${e.message}`); }
  const auto = require(path.join(SRC, 'plugins', 'automations', 'app.js'));
  try { auto.register({ dataDir: DATA, log: ctxLog }); auto.open(''); want.push(['automations', 'Автоматизации']); } catch (e) { ok(false, `окно «Автоматизации» не открылось: ${e.message}`); }
  const br = require(path.join(SRC, 'plugins', 'automations', 'browser.js'));
  const login = br.login({ dataDir: DATA, project: '', url: 'about:blank', log: ctxLog, show: false, owner: 0 }).catch((e) => { ok(false, `окно входа: ${e.message}`); });
  want.push(['login', 'Вход на сайты']);
  await sleep(2500);
  const seen = new Set();
  for (const [name, word] of want) {
    const m = made.find((x) => x.title.includes(word));
    // «Проекты» (t2129): под значком программы — без своего icon и без своего appId, как до t2116; щелчок по закреплённому Kermach открывает его.
    if (name === 'projects') {
      if (!ok(!!m, `окно «${word}» создано (${m ? m.title : 'нет'})`)) continue;
      ok(!m.icon, `«${word}»: значок программы — своего icon у окна нет (${m.icon || 'пусто'})`);
      ok(!m.appId, `«${word}»: appId программы — своего setAppDetails нет (${m.appId || 'не звали'})`);
      ok(!fs.existsSync(path.join(SRC, 'icons', 'win-projects.ico')), `«${word}»: файла win-projects.ico в src/icons нет`);
      continue;
    }
    const f = path.join(SRC, 'icons', `win-${name}.ico`);
    if (!ok(!!m, `окно «${word}» создано (${m ? m.title : 'нет'})`)) continue;
    ok(m.icon === f && fs.existsSync(f), `«${word}»: значок окна — ${path.relative(ROOT, m.icon || '(нет)')}`);
    const h = fs.existsSync(f) ? sha(f) : '';
    ok(h && h !== sha(appIco) && !seen.has(h), `«${word}»: значок отличается от значка программы и от значков других окон`);
    seen.add(h);
    ok(m.appId === `Kermach.w.${name}`, `«${word}»: своя кнопка на панели задач — appId ${m.appId || '(нет)'}`);
    // Кадры ico: 16 и 32 px есть.
    const buf = fs.readFileSync(f);
    const n = buf.readUInt16LE(4);
    const sizes = Array.from({ length: n }, (_, i) => buf[6 + i * 16] || 256);
    ok(sizes.includes(16) && sizes.includes(32), `«${word}»: в ico кадры ${sizes.join(', ')} px`);
  }
  info(`окон создано: ${made.length}; на экран не выходило ни одно (show подменён)`);
  for (const m of made) { try { if (!m.win.isDestroyed()) m.win.destroy(); } catch {} }
  await Promise.race([login, sleep(5000)]);
}

electron.app.on('window-all-closed', () => {});
electron.app.whenReady().then(async () => {
  try { await partA(); } catch (e) { ok(false, `часть А упала: ${e && e.stack || e}`); }
  try { await partC(); } catch (e) { ok(false, `часть В упала: ${e && e.stack || e}`); }
  try { await partB(); } catch (e) { ok(false, `часть Б упала: ${e && e.stack || e}`); }
  finish();
});
