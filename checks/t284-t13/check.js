// Проверка t13: поле состояния агента в демоне — на поддельных Claude и Codex (fake-state-*.js), настоящие не запускаются.
// Новый главный процесс (src\main) с новым демоном на своём канале и в своей папке данных.
// 1. Claude: обычный ответ — работает → готов, поздний кадр спиннера после Stop «работает» не возвращает; вопрос «разрешить?» —
//    требует ответа; Esc — готов; разрешил — работает → готов; StopFailure — ошибка; ответ прервали (✳ без Stop) — готов;
//    спиннер без хуков — работает. Две вкладки Claude не путаются. Событие state — только при смене; updated из-за него не уходит.
// 2. Поле приходит в окно проекта: window.terminalus.term.list() отдаёт state, на каждое событие state окну уходит term:changed.
// 3. Codex: флаги -c tui.* в аргументах; OSC 9 — готов; «Approval requested» + заголовок — требует ответа; Enter — работает; Esc — готов;
//    OSC 9;4 (прогресс) не меняет ничего.
// 4. Выход: агент с кодом не 0 — ошибка, с кодом 0 — завершён; обычный терминал с кодом не 0 — завершён, своего состояния у него нет;
//    закрыли командой kill — завершён. Вкладка из файла получает то же состояние.
// 5. Окно закрыли — состояние меняется без окна; открыли снова — состояние на месте. sessions.json состояния не хранит.
// 6. Старый клиент демона (app\resources\app\daemon\client.js, этап 3, только чтение) с новым демоном: hello, list, события, update.
// Окна не выходят на экран, в систему ничего не нажимается. Пишет result.txt рядом.
// Запуск: node --check spikes\t13-state\check.js && node_modules\electron\dist\electron.exe spikes\t13-state\check.js
require('electron').dialog.showErrorBox = () => {};
process.on('uncaughtException', (e) => {
  try { require('fs').writeFileSync(require('path').join(__dirname, 'result.txt'), `НЕТ  сбой до итога: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const RUN = Date.now().toString(36);
// Новая папка данных на каждый прогон: старую может ещё держать демон прошлого прогона (EPERM). Старые — убрать, если отпустили.
const DATAS = path.join(__dirname, 'data');
const DATA = path.join(DATAS, RUN);
const DIRS = path.join(__dirname, 'dirs');
const BIN = path.join(__dirname, 'bin');
const RESULT = path.join(__dirname, 'result.txt');

const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const sha = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } catch { return 'нет файла'; } };
const realHome = os.homedir();
const realFiles = [path.join(realHome, '.claude', 'settings.json'), path.join(realHome, '.claude', 'statusline.js'), path.join(realHome, '.codex', 'config.toml')];
const hashesBefore = realFiles.map(sha);
// t168: НЕТ — только на запись нашей программы (перехват fs здесь и в детях на Node); чужая смена — «предупреждение:».
const guard = require(path.join(__dirname, '..', '_lib', 'home-guard.js')).start(realFiles);

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };

const CH = 'terminalus-t13';
fs.mkdirSync(BIN, { recursive: true });
fs.writeFileSync(path.join(BIN, 'claude.cmd'), `@echo off\r\nrem Stand-in for Claude Code in t13: see ..\\fake-state-claude.js\r\n"${NODE}" "${path.join(__dirname, 'fake-state-claude.js')}" %*\r\n`);
fs.writeFileSync(path.join(BIN, 'codex.cmd'), `@echo off\r\nrem Stand-in for Codex in t13: see ..\\fake-state-codex.js\r\n"${NODE}" "${path.join(__dirname, 'fake-state-codex.js')}" %*\r\n`);

process.env.TERMINALUS_PIPE = `\\\\.\\pipe\\${CH}`;
process.env.TERMINALUS_DATA = DATA;
process.env.TERMINALUS_CODEX_LIMITS = '0'; // t169: и при голом запуске, как в гейте: опрос лимитов запустил бы codex (заглушку PING или настоящий), он переживает выход проверки
process.env.PATH = [BIN, 'C:\\Windows\\System32', 'C:\\Windows'].join(';');
process.env.USERPROFILE = DATA;
for (const k of Object.keys(process.env)) if (/^ORCA_/i.test(k)) delete process.env[k];

try { for (const d of fs.readdirSync(DATAS)) { try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
fs.mkdirSync(DATA, { recursive: true });
const alpha = path.join(DIRS, 'alpha');
fs.mkdirSync(alpha, { recursive: true });

const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const calls = { show: 0, focus: 0, restore: 0, maximize: 0 };
for (const k of Object.keys(calls)) BrowserWindow.prototype[k] = function () { calls[k]++; };
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});

const projects = require(path.join(ROOT, 'src', 'main', 'projects.js'));
const pA = { id: projects.projectId(alpha), name: 'alpha', path: projects.normPath(alpha), color: '#e11d48', icon: 'bolt', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проверка t13' }, groups: [], projects: [pA] }, null, 2));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 100) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(100); }
  return false;
};
const readLog = (n) => { try { return fs.readFileSync(path.join(DATA, 'logs', n), 'utf8'); } catch { return ''; } };
const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const byTitle = (t) => all().filter((w) => w.getTitle() === t);
const TITLE = `${pA.name} — TERMINALUS`;
const client = require(path.join(ROOT, 'src', 'daemon', 'client.js'));
let cl = null;
const states = [];
const updates = [];
const exitsSeen = [];
let changedSent = 0;

async function run() {
  ipcMain.removeHandler('clip:read');
  ipcMain.handle('clip:read', () => ({ text: '' }));
  ipcMain.removeAllListeners('clip:write');
  ipcMain.on('clip:write', () => {});

  let pw = null;
  ok(await waitFor(() => (pw = byTitle('TERMINALUS — Проекты')[0]), 15000), 'окно «Проекты» открылось');
  if (!pw) return;
  const pjs = (code) => pw.webContents.executeJavaScript(code);
  ok(await waitFor(() => pjs(`!!document.querySelector('.row[data-id="${pA.id}"]')`)), 'alpha в списке проектов');
  const openA = async () => {
    await pjs(`document.querySelector('.row[data-id="${pA.id}"]').click()`);
    let w = null;
    await waitFor(() => (w = byTitle(TITLE)[0]));
    if (w) {
      w.webContents.setBackgroundThrottling(false);
      // Считаем term:changed, которые главный процесс шлёт окну проекта.
      const send = w.webContents.send.bind(w.webContents);
      w.webContents.send = (ch, ...a) => { if (ch === 'term:changed') changedSent++; return send(ch, ...a); };
    }
    return w;
  };
  let w = await openA();
  if (!ok(!!w, `окно «${TITLE}» открылось`)) return;
  await waitFor(async () => (cl = await client.connect({ role: 'test', name: 't13 check' })), 15000);
  if (!ok(!!cl, 'проверка подключилась к демону')) return;
  cl.on('state', (m) => states.push(m));
  cl.on('updated', (m) => updates.push(m));
  cl.on('exit', (m) => exitsSeen.push(m));

  let js = (code) => w.webContents.executeJavaScript(code);
  ok(await waitFor(() => js(`document.querySelectorAll('.tab').length === 1`), 15000), 'окно открыло первую вкладку Claude');
  await sleep(500);
  await js(`document.getElementById('addClaude').click()`);
  ok(await waitFor(() => js(`document.querySelectorAll('.tab').length === 2`), 15000), '«+ Claude»');
  await sleep(300);
  await js(`document.getElementById('addCodex').click()`);
  ok(await waitFor(() => js(`document.querySelectorAll('.tab').length === 3`), 15000), '«+ Codex»');
  const list = async () => (await cl.request('list')).sessions;
  const mine = async () => (await list()).filter((s) => s.project && projects.projectId(s.project) === pA.id);
  const ss = await mine();
  const c1 = ss.find((s) => s.title === 'Claude'), c2 = ss.find((s) => s.title === 'Claude 2'), cx = ss.find((s) => s.title === 'Codex');
  if (!ok(c1 && c2 && cx, `вкладки у демона: ${ss.map((s) => s.title).join(', ')}`)) return;
  const name = (sid) => (sid === c1.sid ? 'c1' : sid === c2.sid ? 'c2' : sid === cx.sid ? 'cx' : sid.slice(0, 8));
  const flat = async (sid) => (await cl.request('read', { sid, format: 'text' })).text.replace(/\s+/g, '');
  const stateOf = async (sid) => { const s = (await list()).find((x) => x.sid === sid); return s ? s.state : 'нет терминала'; };
  const winState = async (sid) => { const r = await js('window.terminalus.term.list()'); const s = (r.sessions || []).find((x) => x.sid === sid); return s ? s.state : 'нет вкладки'; };
  const write = (sid, data) => cl.request('write', { sid, data });
  // Ответ поддельной программы ищется по числу вхождений: одни и те же строки повторяются. expect — ответ, если он не равен вопросу.
  const count = async (sid, key) => (await flat(sid)).split(key).length - 1;
  const say = async (sid, text, expect) => {
    const key = `ответ:${(expect === undefined ? text : expect).replace(/\s+/g, '')}`;
    const c0 = await count(sid, key);
    await write(sid, text + '\r');
    return waitFor(async () => (await count(sid, key)) > c0, 10000);
  };
  // Пауза перед вопросом: окно SETTLE_MS демона после прошлого ответа прошло.
  const fresh = () => sleep(SETTLE_WAIT);
  const seq = (n, sid) => states.slice(n).filter((m) => !sid || m.sid === sid).map((m) => `${m.state}/${m.by}`).join(',');
  const claudeUpdates = () => updates.filter((m) => m.session.sid === c1.sid || m.session.sid === c2.sid).length;

  lines.push('— 1. Claude');
  ok(await waitFor(async () => (await flat(c1.sid)).includes('settingsok') && (await flat(c2.sid)).includes('settingsok'), 10000), 'обе вкладки Claude запущены с --settings');
  await sleep(500);
  ok(await stateOf(c1.sid) === '' && await stateOf(c2.sid) === '' && await winState(c1.sid) === '', 'до первого вопроса состояния нет (пусто) — и у демона, и в окне');
  const u0 = claudeUpdates();
  let n = states.length;
  ok(await say(c1.sid, 'привет'), 'Claude: обычный вопрос');
  await sleep(SETTLE_WAIT);
  ok(seq(n, c1.sid) === 'working/title,done/hook', `работает → готов, поздний кадр спиннера после Stop не считается: ${seq(n, c1.sid)}`);
  ok(await stateOf(c1.sid) === 'done' && await winState(c1.sid) === 'done', `демон: ${await stateOf(c1.sid)}, окно проекта: ${await winState(c1.sid)}`);
  const s0 = (await list()).find((x) => x.sid === c1.sid);
  ok(typeof s0.stateAt === 'string' && !isNaN(Date.parse(s0.stateAt)), `в списке есть stateAt: ${s0.stateAt}`);

  n = states.length;
  ok(await say(c1.sid, '!perm'), 'Claude: просит разрешения');
  await sleep(SETTLE_WAIT);
  ok(seq(n, c1.sid) === 'working/title,waiting/hook', `работает → требует ответа, ✳ при вопросе его не снимает: ${seq(n, c1.sid)}`);
  ok(await winState(c1.sid) === 'waiting', `окно проекта: ${await winState(c1.sid)}`);
  n = states.length;
  await write(c1.sid, '\x1b[I');
  await write(c1.sid, '\x1b[A');
  await sleep(300);
  ok(seq(n, c1.sid) === '' && await stateOf(c1.sid) === 'waiting', `фокус окна (ESC [ I) и стрелка — не ответ, всё ещё ${await stateOf(c1.sid)}`);
  await write(c1.sid, '\x1b');
  await sleep(300);
  ok(seq(n, c1.sid) === 'done/input', `Esc — готов (событий после отказа нет, t11): ${seq(n, c1.sid)}`);
  ok(await say(c1.sid, 'no', 'отказ'), 'поддельный Claude: отказ записан');

  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!perm'), 'Claude: снова просит разрешения');
  await fresh();
  ok(await say(c1.sid, '', 'разрешил'), 'Enter — разрешил');
  await sleep(300);
  ok(seq(n, c1.sid) === 'working/title,waiting/hook,done/input,working/title,done/hook', `требует ответа → Enter → спиннер: работает → Stop: готов: ${seq(n, c1.sid)}`);
  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!perm'), 'Claude: просит разрешения, Enter сразу — раньше паузы 1500 мс');
  ok(await say(c1.sid, '', 'разрешил'), 'быстрый Enter — разрешил');
  await sleep(300);
  ok(seq(n, c1.sid) === 'working/title,waiting/hook,done/input,working/title,done/hook', `быстрый ответ: спиннер после него — работает: ${seq(n, c1.sid)}`);

  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!fail'), 'Claude: StopFailure');
  await sleep(SETTLE_WAIT);
  ok(seq(n, c1.sid) === 'working/title,error/hook', `работает → ошибка, ✳ после ошибки её не снимает: ${seq(n, c1.sid)}`);
  ok(await winState(c1.sid) === 'error', `окно проекта: ${await winState(c1.sid)}`);
  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!interrupt'), 'Claude: ответ прервали (✳ без Stop)');
  await sleep(300);
  ok(seq(n, c1.sid) === 'working/title,done/title', `работает → готов по ✳: ${seq(n, c1.sid)}`);
  n = states.length;
  ok(await say(c1.sid, '!spin'), 'Claude: спиннер без хуков');
  await sleep(300);
  ok(seq(n, c1.sid) === 'working/title,done/title', `спиннер — работает, ✳ — готов: ${seq(n, c1.sid)}`);

  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!perm') && await say(c2.sid, 'вторая'), 'Claude просит разрешения, Claude 2 отвечает');
  await sleep(SETTLE_WAIT);
  ok(seq(n, c1.sid) === 'working/title,waiting/hook' && seq(n, c2.sid) === 'working/title,done/hook', `две вкладки не путаются: c1 ${seq(n, c1.sid)}; c2 ${seq(n, c2.sid)}`);
  ok(await stateOf(c1.sid) === 'waiting' && await stateOf(c2.sid) === 'done', `c1 ${await stateOf(c1.sid)}, c2 ${await stateOf(c2.sid)}`);
  ok(claudeUpdates() === u0, `событий updated у вкладок Claude не прибавилось: было ${u0}, стало ${claudeUpdates()}`);

  lines.push('', '— 2. окно проекта получает поле');
  const c0 = changedSent;
  n = states.length;
  await write(c1.sid, '\x1b');
  await sleep(300);
  ok(await say(c1.sid, 'no', 'отказ'), 'Claude: отказ');
  const k = states.slice(n).length;
  ok(k === 1 && changedSent - c0 >= k, `событий state ${k}, term:changed окну ${changedSent - c0}`);
  const wl = await js('window.terminalus.term.list()');
  ok((wl.sessions || []).every((s) => typeof s.state === 'string'), `у каждой вкладки в окне поле state: ${(wl.sessions || []).map((s) => `${s.title}=${s.state || 'пусто'}`).join(', ')}`);

  lines.push('', '— 3. Codex');
  ok(await waitFor(async () => (await flat(cx.sid)).includes('tui.notification_method=osc9'), 10000), 'Codex запущен');
  const args = (await flat(cx.sid)).match(/args(\[.*?\])/);
  ok(args && /"--no-daemon","-c","tui\.notifications=true","-c","tui\.notification_method=osc9","-c","tui\.notification_condition=always"/.test(args[1]), `аргументы Codex: ${args && args[1]}`);
  await sleep(300);
  n = states.length;
  ok(await say(cx.sid, 'вопрос'), 'Codex: обычный вопрос');
  await sleep(300);
  ok(seq(n, cx.sid) === 'working/title,done/osc9', `спиннер — работает, OSC 9 «ок» — готов: ${seq(n, cx.sid)}`);
  n = states.length;
  await sleep(SETTLE_WAIT);
  ok(await say(cx.sid, '!ask'), 'Codex: просит разрешения');
  await sleep(300);
  ok(seq(n, cx.sid) === 'working/title,waiting/osc9', `OSC 9 «Approval requested» — требует ответа: ${seq(n, cx.sid)}`);
  ok(await winState(cx.sid) === 'waiting', `окно проекта: ${await winState(cx.sid)}`);
  n = states.length;
  ok(await say(cx.sid, '', 'разрешил'), 'Codex: Enter — разрешил');
  await sleep(300);
  ok(seq(n, cx.sid) === 'working/input,done/osc9', `Enter — работает, OSC 9 — готов: ${seq(n, cx.sid)}`);
  n = states.length;
  await sleep(SETTLE_WAIT);
  ok(await say(cx.sid, '!ask'), 'Codex: снова просит разрешения');
  await write(cx.sid, '\x1b');
  await sleep(300);
  ok(await say(cx.sid, 'no', 'отказ'), 'поддельный Codex: отказ записан');
  ok(seq(n, cx.sid) === 'working/title,waiting/osc9,done/input', `Esc — готов, заголовок без префикса ничего не меняет: ${seq(n, cx.sid)}`);
  n = states.length;
  ok(await say(cx.sid, '!progress'), 'Codex: OSC 9;4 (прогресс)');
  await sleep(300);
  ok(seq(n, cx.sid) === '', `прогресс OSC 9;4 состояние не меняет: «${seq(n, cx.sid)}»`);

  lines.push('', '— 4. выход');
  // Обычный терминал и ещё одна вкладка Claude — прямо у демона, в проекте alpha.
  const settingsPath = path.join(DATA, 'hooks-settings.json');
  const mk = async (title, kind, file, args) => (await cl.request('create', {
    file, args, cwd: alpha, cols: 120, rows: 30, title, project: pA.path,
    meta: kind === 'claude' ? { kind, claudeSessionId: crypto.randomUUID() } : { kind },
  })).session;
  const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  n = states.length;
  const sh = await mk('t13 терминал', 'shell', cmd, ['/d', '/c', 'ping -n 3 127.0.0.1 >nul & exit /b 5']);
  const c3 = await mk('t13 Claude 3', 'claude', path.join(BIN, 'claude.cmd'), ['--settings', settingsPath]);
  ok(await waitFor(() => exitsSeen.some((m) => m.sid === sh.sid), 10000), '«Терминал» вышел сам');
  const shExit = exitsSeen.find((m) => m.sid === sh.sid);
  ok(shExit && shExit.code === 5 && shExit.state === 'exited', `«Терминал» с кодом ${shExit && shExit.code}: ${shExit && shExit.state} (у обычного терминала ошибки по коду нет)`);
  ok(seq(n, sh.sid) === '', `у «Терминала» событий state нет: «${seq(n, sh.sid)}»`);
  ok(await waitFor(async () => (await flat(c3.sid)).includes('settingsok'), 10000), 'Claude 3 запущен');
  const wTab = async (sid) => { const r = await js('window.terminalus.term.list()'); return (r.sessions || []).find((x) => x.sid === sid); };
  ok(await say(c2.sid, '!exit 0'), 'Claude 2: выход с кодом 0');
  ok(await waitFor(() => exitsSeen.some((m) => m.sid === c2.sid)), 'Claude 2 вышел');
  const e2 = exitsSeen.find((m) => m.sid === c2.sid);
  ok(e2.code === 0 && e2.state === 'exited', `Claude 2: код ${e2.code}, ${e2.state}`);
  ok(await waitFor(async () => { const t = await wTab(c2.sid); return t && !t.alive && t.state === 'exited'; }), 'в окне вкладка Claude 2 завершена: state exited');
  ok(await say(cx.sid, '!exit 3'), 'Codex: выход с кодом 3');
  ok(await waitFor(() => exitsSeen.some((m) => m.sid === cx.sid)), 'Codex вышел');
  const ex = exitsSeen.find((m) => m.sid === cx.sid);
  ok(ex.code === 3 && ex.state === 'error', `Codex: код ${ex.code}, ${ex.state}`);
  ok(await waitFor(async () => { const t = await wTab(cx.sid); return t && !t.alive && t.state === 'error'; }), 'в окне вкладка Codex: state error');
  await cl.request('kill', { sid: c3.sid });
  ok(await waitFor(() => exitsSeen.some((m) => m.sid === c3.sid)), 'Claude 3 закрыт командой kill');
  const e3 = exitsSeen.find((m) => m.sid === c3.sid);
  ok(e3.state === 'exited', `Claude 3 после kill: код ${e3.code}, ${e3.state}`);

  lines.push('', '— 5. окно закрыто и открыто снова; sessions.json');
  const closed = new Promise((res) => w.once('closed', res));
  w.close();
  await closed;
  await sleep(500);
  await fresh();
  n = states.length;
  ok(await say(c1.sid, '!fail'), 'Claude без окна: StopFailure');
  await sleep(300);
  ok(await stateOf(c1.sid) === 'error', `демон без окна: ${await stateOf(c1.sid)}`);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')); } catch {}
  ok((saved.sessions || []).length > 0 && (saved.sessions || []).every((d) => !('state' in d) && !('state' in (d.meta || {}))), `sessions.json: описаний ${(saved.sessions || []).length}, состояния в них нет`);
  w = await openA();
  if (!ok(!!w, 'окно открылось снова')) return;
  js = (code) => w.webContents.executeJavaScript(code);
  ok(await waitFor(() => js(`document.querySelectorAll('.tab').length >= 1`), 15000), 'вкладки в окне');
  ok(await waitFor(async () => (await winState(c1.sid)) === 'error'), `после повторного открытия окна у Claude: ${await winState(c1.sid)}`);

  lines.push('', '— 6. старый клиент (этап 3) с новым демоном');
  const OLD_CLIENT = path.join(ROOT, 'app', 'resources', 'app', 'daemon', 'client.js');
  const old = require(OLD_CLIENT);
  // t275 (ключ канала): демон с ключом пишет daemon.key в папку данных при запуске, клиент без ключа получает отказ «key» — это верно.
  // Папка данных у прогона своя: файл есть — значит, его написал демон этой проверки. Клиент шлёт ключ, если читает KEY_FILE.
  const needKey = fs.existsSync(path.join(DATA, 'daemon.key'));
  const sendsKey = /KEY_FILE/.test(fs.readFileSync(OLD_CLIENT, 'utf8'));
  lines.push(`     демон ${needKey ? 'требует ключ канала' : 'ключа канала не требует'}, клиент app\\ ключ ${sendsKey ? 'шлёт' : 'не шлёт'}`);
  const refuse = needKey && !sendsKey;
  let oc = null;
  if (refuse) {
    const err = await old.connect({ role: 'test', name: 't13 old client' }).then((c) => { if (c) c.close(); return null; }, (e) => e);
    ok(err && /key/.test(String(err.message)), `старый клиент без ключа канала: отказ «key» (${err ? err.message : 'подключился — проверка ключа не работает'})`);
  } else {
    oc = await old.connect({ role: 'test', name: 't13 old client' });
  }
  if (!refuse && ok(!!oc, 'старый клиент: hello прошёл')) {
    const oldEv = [];
    for (const ev of ['state', 'updated', 'hook', 'created', 'exit']) oc.on(ev, (m) => oldEv.push(ev));
    const ol = (await oc.request('list')).sessions;
    ok(ol.some((s) => s.sid === c1.sid), `старый клиент: list — ${ol.length} терминалов`);
    await fresh();
    ok(await say(c1.sid, 'старый'), 'Claude: вопрос при старом клиенте');
    await sleep(300);
    ok(oldEv.includes('state') && oldEv.includes('hook'), `старый клиент получил события: ${[...new Set(oldEv)].join(', ')} — и работает дальше`);
    const r = await oc.request('update', { sid: c1.sid, color: '#123456' });
    ok(r.ok && r.session.state === 'done', `старый клиент: update цвета прошёл, состояние не затёрто (${r.session.state})`);
    oc.close();
  }

  lines.push('', '— итого');
  const dlog = readLog('daemon.log');
  ok(/состояние нет → working \(title\)/.test(dlog) && /→ waiting \(hook\)/.test(dlog), 'daemon.log: смены состояния записаны');
  const mbad = readLog('main.log').split(/\r?\n/).filter((l) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не прочитан|не читается/i.test(l));
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.join(' | ') : ''}`);
  const dbad = dlog.split(/\r?\n/).filter((l) => /ошибк|необработанн|не записал/i.test(l));
  ok(dbad.length === 0, `строк с ошибками в daemon.log: ${dbad.length}${dbad.length ? ' — ' + dbad.join(' | ') : ''}`);
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}${errors.length ? ' — ' + errors.join(' | ') : ''}`);
}

// Чуть дольше окна SETTLE_MS демона (1500 мс): следующий вопрос не попадает в окно «спиннер не считается».
const SETTLE_WAIT = 1700;

async function finish() {
  try {
    const d = cl || await client.connect({ role: 'test', name: 't13 check' });
    if (d) { await d.request('shutdown'); lines.push('', 'демон проверки остановлен'); } else lines.push('', 'демона нет');
  } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  const after = realFiles.map(sha);
  if (guard) guard.report(ok, lines, 'хэши ~/.claude/settings.json, ~/.claude/statusline.js, ~/.codex/config.toml до и после одни');
  else ok(after.every((x, i) => x === hashesBefore[i]), `хэши ~/.claude/settings.json, ~/.claude/statusline.js, ~/.codex/config.toml до и после одни: ${after.map((x) => x.slice(0, 12)).join(', ')}`);
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  app.exit(bad ? 1 : 0);
}

app.whenReady().then(() => run().catch((e) => ok(false, `сбой проверки: ${e.stack || e}`)).finally(finish));
require(path.join(ROOT, 'src', 'main', 'main.js'));
