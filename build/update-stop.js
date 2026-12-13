// t1269: stops the old version before an update. The installer puts this file in a temporary folder and runs it with the OLD
// Kermach.exe from the install folder, as node (ELECTRON_RUN_AS_NODE=1): the old daemon client talks to the old daemon on
// its own contract.
//   update-stop.js check <install folder>          — code 10: processes of the folder are running (window, daemon), 0 — none, 11 — the
//                                                      process list could not be read (t1376: that is not "not running", the installer treats it as 10).
//   update-stop.js busy <install folder>           — only a line in the log: the silent install refused (t1362).
//   update-stop.js stop <install folder> <answer>    — code 0: no process of the folder is left, 1 — some are left.
//   update-stop.js ready <install folder> <needed KB> — t1624, after the stop and before any write: code 0 — safe to install,
//                                                      12 — a file is held by another program, 13 — not enough space. The reason and the names go to the log.
//   update-stop.js failed <install folder> <reason> — t1624: the install failed: the reason, what is held now, how much space is free.
//   update-stop.js note <install folder> <text>     — a line in the log.
// Order of the stop: the program (windows) first, then the daemon. Not the other way: a live window would ask for the tabs
// and start the daemon again from the old exe (daemon-link ensure), and the files would be held again. The window is closed
// without a question — the installer has already asked it.
// The daemon gets shutdown, like "Stop all" (stop-all.js): it finishes writing sessions.json and ends the tab trees; when the new
// version starts the tabs come back, Claude with --resume. If it has not exited in 17 s, its tree is killed. Only processes whose
// exe lies in the install folder are killed: another install may run a Kermach.exe of the same name.
// D-023: never by a bare pid. Each kill is preceded by a fresh process list, and a process is killed only while it is still
// the one that was found: the same pid, the same start time and the same exe. Windows soon gives the pid of an exited process
// to a new one, and a kill by that pid (with /T, its whole tree) would end a stranger's program.
// The log is update.log in the data folder: it shows what was found, which warning was shown and how it ended.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

// By full path (t802, D-023): the PATH of the installer or of an old program may be trimmed or hold a file of the same name.
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const TASKKILL = path.join(SYSTEM32, 'taskkill.exe');

const [mode, instArg, answer] = process.argv.slice(2);
const INST = path.resolve(instArg || path.dirname(process.execPath));
const APP = path.join(INST, 'resources', 'app');
/** The old daemon contract from the install folder. Without it the channel is unknown and the daemon is stopped only by killing its tree. */
let proto = null;
try { proto = require(path.join(APP, 'daemon', 'protocol.js')); } catch { /* a very old or broken install */ }
const DATA = (proto && proto.DATA_DIR) || process.env.TERMINALUS_DATA || path.join(process.env.APPDATA || require('os').homedir(), 'TERMINALUS');
const log = (m) => {
  try { fs.mkdirSync(DATA, { recursive: true }); fs.appendFileSync(path.join(DATA, 'update.log'), `${new Date().toISOString()} [${process.pid}] ${m}\n`); } catch { /* the log is optional */ }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Processes whose exe is inside the install folder, except this one. The path is compared without regard to case.
 * The start time is Unix ms (NaN when Windows does not give it: such a process never matches and is never killed).
 * @returns {{ pid: number, ppid: number, started: number, exe: string, cmd: string }[] | null} null — the list could not be read (an error or a PowerShell limit)
 */
function mine() {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { $t = if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds() } else { '-' }; "$($_.ProcessId)\`t$($_.ParentProcessId)\`t$t\`t$($_.ExecutablePath)\`t$($_.CommandLine)" }`;
  let out = '';
  try {
    out = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${ps}`], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  } catch (e) { log(`список процессов не получен: ${e.message}`); return null; }
  const prefix = INST.toLowerCase().replace(/\\+$/, '') + '\\';
  return out.split(/\r?\n/).map((l) => l.split('\t')).filter((a) => a.length >= 4 && a[3].toLowerCase().startsWith(prefix))
    .map((a) => ({ pid: Number(a[0]), ppid: Number(a[1]), started: Number(a[2]), exe: a[3], cmd: a.slice(4).join('\t') })).filter((p) => p.pid !== process.pid);
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** The same process: pid, start time and exe. */
const same = (a, b) => a.pid === b.pid && a.started === b.started && !Number.isNaN(a.started) && a.exe.toLowerCase() === b.exe.toLowerCase();
/**
 * Kills each process of the list that is still the one that was found (D-023): a fresh list is taken right before, and only a
 * process with the same pid, start time and exe is killed. With tree, by /T: its tree as Windows sees it now.
 * @param {{ pid: number, started: number, exe: string }[]} list @param {boolean} tree
 * @returns {string[]} for each process of the list: «да», «нет» (taskkill failed), «уже нет», or why it was not killed
 */
function kill(list, tree) {
  if (!list.length) return [];
  const now = mine();
  return list.map((p) => {
    if (!now) return 'не гашу: список процессов не прочитался';
    if (!now.some((q) => same(p, q))) return alive(p.pid) ? 'не гашу: под этим номером уже другой процесс' : 'уже нет';
    return spawnSync(TASKKILL, [...(tree ? ['/T'] : []), '/F', '/PID', String(p.pid)], { stdio: 'ignore', windowsHide: true }).status === 0 ? 'да' : 'нет';
  });
}

/** Connects to the daemon without starting it. No daemon, or the contract does not match: null. */
async function daemon() {
  if (!proto) return null;
  try {
    const { connect } = require(path.join(APP, 'daemon', 'client.js'));
    return await Promise.race([connect({ role: 'window', name: `update ${process.pid}` }), sleep(3000).then(() => null)]);
  } catch (e) { log(`к демону не подключиться: ${e.message}`); return null; }
}

/**
 * Files of the install folder that cannot be opened for writing: another program holds them (often an antivirus).
 * Kermach.exe cannot be checked: this script runs from it, so it is held by itself; the installer catches its failure.
 * @returns {string[]} paths relative to the install folder
 */
function busyFiles() {
  /** @type {string[]} */
  const busy = [];
  /** @param {string} dir */
  const walk = (dir) => {
    /** @type {import('fs').Dirent[]} */
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { busy.push(`${path.relative(INST, dir)}: ${e.code}`); return; }
    for (const e of list) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { walk(f); continue; }
      if (f.toLowerCase() === process.execPath.toLowerCase()) continue;
      try { fs.closeSync(fs.openSync(f, 'r+')); } catch (err) { busy.push(`${path.relative(INST, f)}: ${err.code}`); }
    }
  };
  walk(INST);
  return busy;
}
/** Free space on the disk of the install folder, KB. Unknown: null. */
function freeKb() {
  try { const s = fs.statfsSync(INST); return Math.floor((Number(s.bavail) * Number(s.bsize)) / 1024); } catch { return null; }
}
const sample = (l) => `${l.slice(0, 10).join(', ')}${l.length > 10 ? ` и ещё ${l.length - 10}` : ''}`;

if (mode === 'note') { log(answer || ''); process.exit(0); }
if (mode === 'failed') {
  const busy = busyFiles();
  const free = freeKb();
  log(`НЕ УСТАНОВЛЕНО: ${answer || 'причина не передана'}; занято сейчас: ${busy.length ? sample(busy) : 'ничего (Kermach.exe отсюда не проверить)'}; свободно ${free === null ? 'неизвестно сколько' : `${Math.round(free / 1024)} МБ`}`);
  process.exit(0);
}
if (mode === 'ready') {
  (async () => {
    const need = Number(answer) || 0;
    const free = freeKb();
    if (free !== null && free < need) {
      log(`НЕ УСТАНОВЛЕНО: мало места: нужно ${Math.round(need / 1024)} МБ, свободно ${Math.round(free / 1024)} МБ. Файлы не тронуты`);
      process.exit(13);
    }
    // Processes just killed, and the antivirus, do not let go of the files at once.
    let busy = busyFiles();
    for (const t0 = Date.now(); busy.length && Date.now() - t0 < 8000; busy = busyFiles()) await sleep(500);
    if (busy.length) {
      log(`НЕ УСТАНОВЛЕНО: файлы заняты другой программой: ${sample(busy)}. Файлы не тронуты`);
      process.exit(12);
    }
    log(`проверка перед записью: файлы свободны, места ${free === null ? 'неизвестно сколько' : `${Math.round(free / 1024)} МБ`}, нужно ${Math.round(need / 1024)} МБ`);
    process.exit(0);
  })().catch((e) => { log(`проверка перед записью не прошла: ${e.stack || e}`); process.exit(3); });
  return;
}

(async () => {
  const listed = mine();
  const procs = listed || [];
  // [kermach-next] The daemon of an installed app is daemon\daemon.js (up to 1.0.9) or dist\daemon-next.cjs (docs/adr/0005).
  // Not seen as a daemon, it was killed in step 1, at once and without its tree, when the channel did not answer.
  // The console of a tab (OpenConsole.exe of node-pty) lies in the program folder too. It belongs to the daemon: killed
  // first, it ends its tab, and the daemon drops the tab from sessions.json before the shutdown (docs/answers-03-r37.md §2).
  const kind = (p) => (/[\\/]OpenConsole\.exe$/i.test(p.exe) ? 'консоль вкладки' : / --type=/.test(p.cmd) ? 'часть окна' : /[\\/]daemon[\\/]|[\\/]dist[\\/]daemon-next\.cjs/i.test(p.cmd) ? 'демон' : 'программа');
  log(`${mode}: папка ${INST}, ${listed ? '' : 'список не прочитался, '}процессов из неё ${procs.length}${procs.length ? ': ' + procs.map((p) => `${p.pid} ${kind(p)}`).join(', ') : ''}`);
  if (mode === 'check') process.exit(listed ? (procs.length ? 10 : 0) : 11);
  // The installer handles code 11 in busy the same as 10 (t1386, review 2710b M4): an unread list means "unknown", not "running".
  if (mode === 'busy') { log(`тихая установка не пошла: ${listed ? 'Kermach запущен' : 'список процессов не прочитан, Kermach может быть запущен'}, агентов не прерываю (код 4); закройте Kermach или запустите установку с /CLOSEAPP`); process.exit(0); }
  if (mode !== 'stop') { log(`неизвестный режим ${mode}`); process.exit(2); }
  log(`предупреждение «агенты прервутся» — ${answer || 'ответ не передан'}`);
  const t0 = Date.now();

  // 1. The program: all processes of the folder except the daemon and the consoles of its tabs (the daemon closes those itself, what is left is step 3). Without /T: a daemon started directly (not through rundll32) is a child of the program.
  const d = await daemon();
  const dpid = d ? d.daemonPid : 0;
  const ours = !!dpid && procs.some((p) => p.pid === dpid);
  if (d && !ours) log(`демон ${dpid} на канале — не из этой папки установки, его не трогаю`);
  const program = procs.filter((p) => p.pid !== dpid && kind(p) !== 'демон' && kind(p) !== 'консоль вкладки');
  kill(program, false).forEach((r, i) => log(`гашу ${kind(program[i])} ${program[i].pid}: ${r}`));

  // 2. The daemon: shutdown, like "Stop all".
  if (d && ours) {
    try {
      const r = await Promise.race([d.request('list'), sleep(2000).then(() => null)]);
      if (r && r.sessions) log(`демон ${dpid}: вкладок ${r.sessions.length}, работают ${r.sessions.filter((s) => s.state === 'working').length}, ждут ответа ${r.sessions.filter((s) => s.state === 'waiting').length}`);
      await Promise.race([d.request('shutdown'), sleep(2000)]);
      log(`демон ${dpid}: shutdown отправлен`);
    } catch (e) { log(`демон ${dpid}: shutdown не прошёл: ${e.message}`); }
    try { d.close(); } catch { /* the channel is already closed */ }
    const t1 = Date.now();
    while (alive(dpid) && Date.now() - t1 < 17000) await sleep(200);
    // The record of the first list: after 17 s the pid may already be another process's.
    if (alive(dpid)) log(`демон ${dpid} не вышел за 17 с — гашу деревом: ${kill(procs.filter((p) => p.pid === dpid), true)[0]}`);
    else log(`демон ${dpid} вышел за ${Date.now() - t1} мс`);
  } else if (d) d.close();

  // 3. What is left (a daemon without a channel, parts of the window): wait up to 5 s, then kill the tree — by a fresh list, only from the install folder.
  let rest = mine();
  for (const t2 = Date.now(); rest && rest.length && Date.now() - t2 < 5000; rest = mine()) await sleep(500);
  if (!rest) { log('остановка: НЕ ВСЁ — список процессов не прочитался, не знаю, что осталось'); process.exit(1); }
  const left = rest;
  kill(left, true).forEach((r, i) => log(`остался ${kind(left[i])} ${left[i].pid} — гашу деревом: ${r}`));
  if (rest.length) { await sleep(1000); rest = mine(); }
  if (!rest) { log('остановка: НЕ ВСЁ — список процессов не прочитался после гашения'); process.exit(1); }
  log(`остановка: ${rest.length ? `НЕ ВСЁ — живы ${rest.map((p) => p.pid).join(', ')}` : 'из папки установки ничего не работает'}, ${Date.now() - t0} мс`);
  process.exit(rest.length ? 1 : 0);
})().catch((e) => { log(`сбой: ${e.stack || e}`); process.exit(3); });
