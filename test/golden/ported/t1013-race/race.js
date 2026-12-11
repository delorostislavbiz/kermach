// t1013: гонки whenPid в демоне (нашёл Codex). Свой демон на своём канале и в своей папке данных, задержка корня — race-hook.js.
//   T1013_MODE=sd     — пункты 1 и 2: create, через T1013_GAP_MS по ВТОРОМУ подключению shutdown, пока номера корня нет.
//                       Красное: демон после «остановка» открыл терминал (created, успешный ответ) или после выхода демона живо дерево.
//   T1013_MODE=nofail — пункт 3: таймаут подключения node-pty без onExit (T1013_NOFAIL), create отказывает по PID_WAIT_MS.
//                       Красное: отказанный терминал остался в sessions.json.
//   T1013_MODE=exit   — пункт 1 без shutdown: терминал выходит сразу (cmd /c exit). Красное: exit пришёл раньше ответа create.
//   T1013_MODE=update — t1027: update через T1013_GAP_MS после shutdown. Красное: sessions.json переписан после flushSessions.
//   T1013_MODE=reject — t1027: whenPid отказывает (T1013_REJECT). Красное: create без ответа, запись осталась, демон не выходит.
//   T1013_MODE=late   — t1027: create через T1013_GAP_MS после shutdown (канал create ещё читается). Красное: дерево пережило демон.
// Демон — T1013_DAEMON (по умолчанию src\daemon\daemon.js). Итог — race-<T1013_TAG>.txt рядом.
// В t994 (early-t994.js) shutdown уходил после синхронного снимка PowerShell (~1 с), то есть уже после номера: гонку та проба не создавала.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DAEMON = process.env.T1013_DAEMON || path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
const MODE = process.env.T1013_MODE || 'sd';
const RESULT = path.join(__dirname, `race-${process.env.T1013_TAG || MODE}.txt`);
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const TREE = path.join(__dirname, '..', 't127-codex', 'tree.js');
const GAP_MS = Number(process.env.T1013_GAP_MS || 1800);
const DELAY_MS = Number(process.env.T909_DELAY_MS || 0);

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };

const DATA = path.join(__dirname, 'data', 'r' + Date.now().toString(36) + process.pid);
fs.mkdirSync(DATA, { recursive: true });
const LOG = path.join(DATA, 'logs', 'daemon.log');
const TDIR = path.join(DATA, 'tree');
fs.mkdirSync(TDIR, { recursive: true });

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1013-${process.pid}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'daemon', 'client.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readLog = () => { try { return fs.readFileSync(LOG, 'utf8'); } catch { return ''; } };
const pidOf = (role) => { try { return Number(fs.readFileSync(path.join(TDIR, `${role}.pid`), 'utf8')); } catch { return 0; } };
const ROLES = ['root', 'attached', 'detached'];

/** Номер → время запуска для живых процессов по фильтру WMI. @param {string} filter @returns {Map<number, string>} */
function snapBy(filter) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { "$($_.ProcessId) $($_.CreationDate.ToString('o')) $($_.Name)" }`],
  { encoding: 'utf8', windowsHide: true });
  return new Map(out.split(/\r?\n/).filter(Boolean).map((l) => { const [p, t] = l.trim().split(' '); return [Number(p), t]; }));
}
const snap = (pids) => (pids.length ? snapBy(pids.map((p) => `ProcessId=${p}`).join(' OR ')) : new Map());
/** @type {Map<number, string>} свои процессы (номер + время запуска) — для уборки */
const ours = new Map();
let daemon = null;
let daemonExited = false;

async function connectRetry(name) {
  for (let i = 0; i < 100; i++) {
    const c = await connect({ role: 'check', name }).catch(() => null);
    if (c) return c;
    await sleep(100);
  }
  return null;
}

/** Сколько терминалов в sessions.json. */
function savedCount() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8')).sessions.length; } catch { return -1; }
}

async function main() {
  lines.push(`режим ${MODE}, демон ${path.relative(ROOT, DAEMON)}, задержка корня ${DELAY_MS} мс${MODE === 'sd' ? `, shutdown через ${GAP_MS} мс после create` : ''}`);
  daemon = spawn(ELECTRON, [DAEMON], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: `--require ${path.join(__dirname, 'race-hook.js')}`,
      NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
    stdio: 'ignore', windowsHide: true,
  });
  daemon.on('exit', () => { daemonExited = true; });
  const c = await connectRetry('t1013 create');
  if (!ok(!!c, 'проверка подключилась к своему демону')) return;
  const events = [];
  c.on('created', (m) => events.push(`created ${m.session.sid.slice(0, 8)} через ${Date.now() - t0} мс`));
  c.on('exit', (m) => events.push(`exit ${m.sid.slice(0, 8)} код ${m.code} через ${Date.now() - t0} мс`));

  const exitMode = MODE === 'exit';
  const file = exitMode ? 'cmd.exe' : NODE;
  const args = exitMode ? ['/c', 'exit'] : [TREE, TDIR];
  let t0 = Date.now();
  let created = 'нет ответа';
  let createOk = false;
  let createdSid = '';
  const doCreate = () => c.request('create', { file, args, cwd: DATA, cols: 100, rows: 30, title: 'race', meta: {} })
    .then((r) => { createOk = true; createdSid = r.session.sid; created = `ответ create через ${Date.now() - t0} мс, pid ${r.session.pid}`; events.push('ответ create'); },
      (e) => { created = `create отказ через ${Date.now() - t0} мс: ${e && e.message || e}`; events.push('отказ create'); });

  if (MODE === 'reject') {
    // t1027: whenPid отказывает (T1013_REJECT). Красное: create без ответа, запись в sessions.json, демон не выходит по shutdown.
    doCreate();
    for (let t = 0; t < 8000 && created === 'нет ответа'; t += 50) await sleep(50);
    lines.push(`  ${created}`);
    ok(created !== 'нет ответа' && !createOk, '[t1027] create получил отказ, а не повис без ответа');
    await sleep(1500);
    ok(savedCount() === 0, `[t1027] в sessions.json нет терминала (записей ${savedCount()})`);
    t0 = Date.now();
    c.request('shutdown').catch(() => {});
    for (let t = 0; t < 15000 && !daemonExited; t += 50) await sleep(50);
    ok(daemonExited, `[t1027] демон вышел по shutdown${daemonExited ? ` через ${Date.now() - t0} мс` : ' — нет за 15 с'}`);
    await sleep(1000);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    lines.push(`  родились: ${ROLES.map((r) => `${r} ${born[r] || '—'}`).join(', ')}`);
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    for (const [p, t] of snapBy(`ParentProcessId=${daemon.pid}`)) ours.set(p, t);
  } else if (MODE === 'update') {
    // t1027: update по первому каналу через T1013_GAP_MS после shutdown по второму. Красное: sessions.json переписан после flushSessions.
    const c2 = await connectRetry('t1013 shutdown');
    if (!ok(!!c2, 'второе подключение для shutdown')) return;
    doCreate();
    for (let t = 0; t < 10000 && created === 'нет ответа'; t += 50) await sleep(50);
    if (!ok(createOk, `терминал открыт: ${created}`)) return;
    // Дальше SAVE_MS от записи create: update иначе отложил бы запись таймером, а не писал сразу.
    await sleep(1500);
    t0 = Date.now();
    c2.request('shutdown').catch(() => {});
    await sleep(GAP_MS);
    let upd = 'нет ответа';
    c.request('update', { sid: createdSid, title: 't1027-after' }).then(() => { upd = 'ответ ok'; }, (e) => { upd = `отказ: ${e && e.message || e}`; });
    lines.push(`  update отправлен через ${Date.now() - t0} мс после shutdown`);
    for (let t = 0; t < 20000 && !daemonExited; t += 50) await sleep(50);
    ok(daemonExited, `демон вышел через ${Date.now() - t0} мс`);
    lines.push(`  update: ${upd}`);
    let saved = '';
    try { saved = fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8'); } catch {}
    ok(saved && !saved.includes('t1027-after'), `[t1027] sessions.json после flush не переписан update${saved ? '' : ' (файла нет)'}`);
    ok(savedCount() === 1, `[t1027] описание вкладки в sessions.json осталось (записей ${savedCount()})`);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    for (const [p, t] of snapBy(`ParentProcessId=${daemon.pid}`)) ours.set(p, t);
    ok(alive.size === 0, `после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].join(', ')}` : ''}`);
  } else if (MODE === 'late') {
    // t1027: create по первому каналу через T1013_GAP_MS (1–5 мс) после shutdown по второму. Канал create ещё открыт на чтение.
    const c2 = await connectRetry('t1013 shutdown');
    if (!ok(!!c2, 'второе подключение для shutdown')) return;
    t0 = Date.now();
    c2.request('shutdown').catch(() => {});
    await sleep(GAP_MS);
    doCreate();
    lines.push(`  create отправлен через ${Date.now() - t0} мс после shutdown`);
    for (let t = 0; t < 20000 && !daemonExited; t += 50) await sleep(50);
    ok(daemonExited, `демон вышел через ${Date.now() - t0} мс`);
    lines.push(`  ${created}`);
    await sleep(Math.max(0, DELAY_MS - (Date.now() - t0)) + 3000);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    lines.push(`  родились: ${ROLES.map((r) => `${r} ${born[r] || '—'}`).join(', ')}`);
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    for (const [p, t] of snapBy(`ParentProcessId=${daemon.pid}`)) ours.set(p, t);
    ok(alive.size === 0, `[t1027] после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].map((p) => ROLES.find((r) => born[r] === p) + ' ' + p).join(', ')}` : ''}`);
    ok(!createOk, '[t1027] create после shutdown не получил успешный ответ');
  } else doCreate();

  if (MODE === 'late' || MODE === 'update' || MODE === 'reject') {
    // проверки — выше
  } else if (MODE === 'sd') {
    // Второе подключение заранее: shutdown должен уйти ровно в GAP_MS, без снимков PowerShell перед ним.
    const c2 = await connectRetry('t1013 shutdown');
    if (!ok(!!c2, 'второе подключение для shutdown')) return;
    await sleep(Math.max(0, GAP_MS - (Date.now() - t0)));
    const at = Date.now() - t0;
    c2.request('shutdown').catch(() => {});
    lines.push(`  shutdown отправлен через ${at} мс, корень к этому времени ${pidOf('root') ? 'уже родился' : 'ещё не родился'}`);
    for (let t = 0; t < 20000 && !daemonExited; t += 50) await sleep(50);
    ok(daemonExited, `демон вышел через ${Date.now() - t0} мс`);
    lines.push(`  ${created}`);
    lines.push(`  события у создателя: ${events.join(' | ') || 'нет'}`);
    // Столько, чтобы корень с задержкой точно успел родиться, если демон его не погасил.
    await sleep(Math.max(0, DELAY_MS - (Date.now() - t0)) + 3000);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    lines.push(`  родились: ${ROLES.map((r) => `${r} ${born[r] || '—'}`).join(', ')}`);
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    const kids = snapBy(`ParentProcessId=${daemon.pid}`);
    for (const [p, t] of kids) ours.set(p, t);
    ok(alive.size === 0, `[2] после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].map((p) => ROLES.find((r) => born[r] === p) + ' ' + p).join(', ')}` : ''}`);
    ok(kids.size === 0, `после выхода демона его детей нет${kids.size ? `; живы: ${[...kids.keys()].join(', ')}` : ''}`);
    const log = readLog().split('\n');
    const stopAt = log.findIndex((l) => /остановка по просьбе/.test(l));
    const openAt = log.findIndex((l) => /открыл терминал/.test(l));
    const openedAfter = stopAt >= 0 && openAt > stopAt;
    ok(!openedAfter, `[1] после «остановка» демон не открыл терминал${openedAfter ? ' — открыл' : ''}`);
    ok(!(openedAfter && (createOk || events.some((e) => e.startsWith('created')))), `[1] создатель не получил created или успешный ответ после shutdown`);
  } else if (MODE === 'nofail') {
    for (let t = 0; t < 15000 && created === 'нет ответа'; t += 50) await sleep(50);
    lines.push(`  ${created}`);
    // saveSessions пишет не чаще раза в SAVE_MS (1 с): ждём с запасом.
    await sleep(1500);
    const n = savedCount();
    ok(!createOk, 'create отказал (номера нет, onExit нет)');
    ok(n === 0, `[3] в sessions.json после отказа нет терминала (записей ${n})`);
    c.request('shutdown').catch(() => {});
    for (let t = 0; t < 20000 && !daemonExited; t += 50) await sleep(50);
    ok(daemonExited, `демон вышел через ${Date.now() - t0} мс`);
    await sleep(Math.max(0, DELAY_MS - (Date.now() - t0)) + 1000);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    lines.push(`  родились: ${ROLES.map((r) => `${r} ${born[r] || '—'}`).join(', ')} (без onExit корень родится по задержке — это поведение подменённого node-pty, не беты)`);
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    for (const [p, t] of snapBy(`ParentProcessId=${daemon.pid}`)) ours.set(p, t);
    lines.push(`  события у создателя: ${events.join(' | ') || 'нет'}`);
  } else {
    for (let t = 0; t < 10000 && !events.some((e) => e.startsWith('exit')); t += 50) await sleep(50);
    lines.push(`  ${created}`);
    lines.push(`  события у создателя: ${events.join(' | ') || 'нет'}`);
    const iExit = events.findIndex((e) => e.startsWith('exit'));
    const iReply = events.findIndex((e) => e === 'ответ create' || e === 'отказ create');
    ok(iReply >= 0 && (iExit < 0 || iReply < iExit), '[1] ответ create пришёл раньше exit');
    c.request('shutdown').catch(() => {});
    for (let t = 0; t < 20000 && !daemonExited; t += 50) await sleep(50);
    for (const [p, t] of snapBy(`ParentProcessId=${daemon.pid}`)) ours.set(p, t);
  }
  const log = readLog();
  const errs = log.split('\n').filter((l) => !/по пробе/.test(l)).filter((l) => /ошибк|error|исключени|необработ|exception/i.test(l));
  ok(errs.length === 0, `в daemon.log нет ошибок${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  lines.push('  --- daemon.log', ...log.split('\n').filter(Boolean).map((l) => `  ${l.replace(/^\S+ \[\d+\] /, '')}`));
}

main().catch((e) => ok(false, `проверка упала: ${e && e.stack || e}`)).finally(() => {
  // Уборка: только свои процессы (номер + время запуска), по одному, деревом.
  let left = [];
  try { const now = snap([...ours.keys()]); left = [...ours].filter(([p, t]) => now.get(p) === t).map(([p]) => p); } catch {}
  for (const p of left) { try { execFileSync('taskkill', ['/T', '/PID', String(p), '/F'], { stdio: 'ignore', windowsHide: true }); } catch {} }
  if (daemon && daemon.exitCode === null && !daemonExited) { try { execFileSync('taskkill', ['/T', '/PID', String(daemon.pid), '/F'], { stdio: 'ignore', windowsHide: true }); } catch {} }
  if (left.length) lines.push(`  уборка: добила свои ${left.join(', ')}`);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проба t1013, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch {}
  setTimeout(() => process.exit(0), 200);
});
