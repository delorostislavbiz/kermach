// t1013: whenPid races in the daemon (found by Codex). Its own daemon on its own channel and in its own data folder, the root delay is race-hook.js.
//   T1013_MODE=sd     - points 1 and 2: create, then T1013_GAP_MS later a shutdown on a SECOND connection, while the root pid is not known yet.
//                       Red: after the daemon said it was stopping, it opened a terminal (created, a success reply), or the tree is alive after the daemon exited.
//   T1013_MODE=nofail - point 3: the node-pty connection timeout without onExit (T1013_NOFAIL), create is rejected after PID_WAIT_MS.
//                       Red: the rejected terminal stayed in sessions.json.
//   T1013_MODE=exit   - point 1 without shutdown: the terminal exits at once (cmd /c exit). Red: exit came before the create reply.
//   T1013_MODE=update - t1027: update T1013_GAP_MS after shutdown. Red: sessions.json was rewritten after flushSessions.
//   T1013_MODE=reject - t1027: whenPid rejects (T1013_REJECT). Red: create without a reply, the record stayed, the daemon does not exit.
//   T1013_MODE=late   - t1027: create T1013_GAP_MS after shutdown (the create channel is still being read). Red: the tree outlived the daemon.
// The daemon is T1013_DAEMON (by default the legacy daemon, test/fixtures/legacy-daemon). The result is race-<T1013_TAG>.txt nearby.
// In t994 (early-t994.js) shutdown went after a synchronous PowerShell snapshot (~1 s), that is, after the pid was known: that probe did not create the race.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { splitKids, about } = require('./kids.js');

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

/** The live processes matching a WMI filter. @param {string} filter @returns {import('./kids.js').Row[]} */
function rowsBy(filter) {
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "${filter}" | ForEach-Object { $t = if ($_.CreationDate) { $_.CreationDate.ToString('o') } else { '' }; "$($_.ProcessId)|$t|$($_.Name)|$($_.CommandLine -replace '[\\r\\n]+', ' ')" }`],
  { encoding: 'utf8', windowsHide: true });
  return out.split(/\r?\n/).filter(Boolean).map((l) => { const [p, start, name, ...cmd] = l.split('|'); return { pid: Number(p), start, name, cmd: cmd.join('|').trim() }; });
}
/** Pid to start time. @param {string} filter @returns {Map<number, string>} */
const snapBy = (filter) => new Map(rowsBy(filter).map((r) => [r.pid, r.start]));
const snap = (pids) => (pids.length ? snapBy(pids.map((p) => `ProcessId=${p}`).join(' OR ')) : new Map());
/** @type {Map<number, string>} our own processes (pid + start time), for cleanup */
const ours = new Map();
let daemon = null;
let daemonExited = false;
/** The daemon's own start time, taken while it is alive; '' if it was not caught (then every process of the sweep counts). */
let daemonStart = '';

/** The daemon's children that are alive: they go into `ours`, so only they are cleaned up (kids.js, issue #157). */
function sweepKids() {
  const { kids, older } = splitKids(rowsBy(`ParentProcessId=${daemon.pid}`), daemonStart);
  for (const r of kids) ours.set(r.pid, r.start);
  for (const r of older) lines.push(`  не в счёт, старше демона (он начат ${daemonStart}): ${about(r)}`);
  return kids;
}

async function connectRetry(name) {
  for (let i = 0; i < 100; i++) {
    const c = await connect({ role: 'check', name }).catch(() => null);
    if (c) return c;
    await sleep(100);
  }
  return null;
}

/** How many terminals are in sessions.json. */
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
  // Before the connection and before t0: the snapshot takes about a second and must not move the race.
  daemonStart = (rowsBy(`ProcessId=${daemon.pid}`)[0] || { start: '' }).start;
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
    // t1027: whenPid rejects (T1013_REJECT). Red: create without a reply, a record in sessions.json, the daemon does not exit on shutdown.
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
    sweepKids();
  } else if (MODE === 'update') {
    // t1027: update on the first channel T1013_GAP_MS after shutdown on the second. Red: sessions.json was rewritten after flushSessions.
    const c2 = await connectRetry('t1013 shutdown');
    if (!ok(!!c2, 'второе подключение для shutdown')) return;
    doCreate();
    for (let t = 0; t < 10000 && created === 'нет ответа'; t += 50) await sleep(50);
    if (!ok(createOk, `терминал открыт: ${created}`)) return;
    // Wait beyond SAVE_MS from the create write: otherwise update would defer the write with a timer instead of writing at once.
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
    sweepKids();
    ok(alive.size === 0, `после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].join(', ')}` : ''}`);
  } else if (MODE === 'late') {
    // t1027: create on the first channel T1013_GAP_MS (1-5 ms) after shutdown on the second. The create channel is still open for reading.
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
    sweepKids();
    ok(alive.size === 0, `[t1027] после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].map((p) => ROLES.find((r) => born[r] === p) + ' ' + p).join(', ')}` : ''}`);
    ok(!createOk, '[t1027] create после shutdown не получил успешный ответ');
  } else doCreate();

  if (MODE === 'late' || MODE === 'update' || MODE === 'reject') {
    // the checks are above
  } else if (MODE === 'sd') {
    // The second connection is opened beforehand: shutdown must go out exactly at GAP_MS, with no PowerShell snapshots before it.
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
    // Long enough for the delayed root to be born for sure, if the daemon did not kill it.
    await sleep(Math.max(0, DELAY_MS - (Date.now() - t0)) + 3000);
    const born = Object.fromEntries(ROLES.map((r) => [r, pidOf(r)]));
    lines.push(`  родились: ${ROLES.map((r) => `${r} ${born[r] || '—'}`).join(', ')}`);
    const alive = snap(Object.values(born).filter(Boolean));
    for (const [p, t] of alive) ours.set(p, t);
    const kids = sweepKids();
    ok(alive.size === 0, `[2] после выхода демона живых из дерева вкладки нет${alive.size ? `; живы: ${[...alive.keys()].map((p) => ROLES.find((r) => born[r] === p) + ' ' + p).join(', ')}` : ''}`);
    ok(kids.length === 0, `после выхода демона его детей нет${kids.length ? `; живы: ${kids.map((r) => r.pid).join(', ')}` : ''}`);
    for (const r of kids) lines.push(`НЕТ    ${about(r)}; демон ${daemon.pid} начат ${daemonStart || '?'}; ${r.cmd || 'командная строка неизвестна'}`);
    const log = readLog().split('\n');
    const stopAt = log.findIndex((l) => /остановка по просьбе/.test(l));
    const openAt = log.findIndex((l) => /открыл терминал/.test(l));
    const openedAfter = stopAt >= 0 && openAt > stopAt;
    ok(!openedAfter, `[1] после «остановка» демон не открыл терминал${openedAfter ? ' — открыл' : ''}`);
    ok(!(openedAfter && (createOk || events.some((e) => e.startsWith('created')))), `[1] создатель не получил created или успешный ответ после shutdown`);
  } else if (MODE === 'nofail') {
    for (let t = 0; t < 15000 && created === 'нет ответа'; t += 50) await sleep(50);
    lines.push(`  ${created}`);
    // saveSessions writes no more often than once per SAVE_MS (1 s): wait with a margin.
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
    sweepKids();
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
    sweepKids();
  }
  const log = readLog();
  const errs = log.split('\n').filter((l) => !/по пробе/.test(l)).filter((l) => /ошибк|error|исключени|необработ|exception/i.test(l));
  ok(errs.length === 0, `в daemon.log нет ошибок${errs.length ? `: ${errs.slice(0, 3).join(' | ')}` : ''}`);
  lines.push('  --- daemon.log', ...log.split('\n').filter(Boolean).map((l) => `  ${l.replace(/^\S+ \[\d+\] /, '')}`));
}

main().catch((e) => ok(false, `проверка упала: ${e && e.stack || e}`)).finally(() => {
  // Cleanup: only our own processes (pid + start time), one by one, as a tree.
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
