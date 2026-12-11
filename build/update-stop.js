// t1269: остановка старой версии перед обновлением. Установщик кладёт этот файл во временную папку и запускает его СТАРЫМ
// Kermach.exe из папки установки как node (ELECTRON_RUN_AS_NODE=1): старый клиент демона говорит со старым демоном на его договоре.
//   update-stop.js check <папка установки>          — код 10: из папки работают процессы (окно, демон), 0 — нет, 11 — список процессов
//                                                      не прочитался (t1376: это не «не запущен», установщик считает как 10).
//   update-stop.js busy <папка установки>           — только строка в журнал: тихая установка отказалась (t1362).
//   update-stop.js stop <папка установки> <ответ>    — код 0: процессов из папки не осталось, 1 — остались.
//   update-stop.js ready <папка установки> <нужно КБ> — t1624, после остановки и до любой записи: код 0 — можно ставить,
//                                                      12 — файл занят другой программой, 13 — мало места. Причина и имена — в журнал.
//   update-stop.js failed <папка установки> <причина> — t1624: установка не прошла: причина, что занято сейчас, сколько места.
//   update-stop.js note <папка установки> <текст>     — строка в журнал.
// Порядок остановки: сначала программа (окна), потом демон. Наоборот нельзя: живое окно на просьбу о вкладках подняло бы демон
// заново из старого exe (daemon-link ensure), и файлы опять заняты. Окно гасится без вопроса — вопрос уже задал установщик.
// Демону — shutdown, как «Остановить всё» (stop-all.js): он дописывает sessions.json и гасит деревья вкладок, при запуске новой
// версии вкладки вернутся, Claude — с --resume. Не вышел за 17 с — гасим его деревом. Гасим только процессы, чей exe лежит в папке
// установки: под тем же именем Kermach.exe может работать другая установка.
// Журнал — update.log в папке данных: по нему видно, что было найдено, какое предупреждение показано и чем кончилось.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const [mode, instArg, answer] = process.argv.slice(2);
const INST = path.resolve(instArg || path.dirname(process.execPath));
const APP = path.join(INST, 'resources', 'app');
/** Старый договор демона из папки установки. Нет его — канала не знаем, демон останавливаем только деревом. */
let proto = null;
try { proto = require(path.join(APP, 'daemon', 'protocol.js')); } catch { /* очень старая или битая установка */ }
const DATA = (proto && proto.DATA_DIR) || process.env.TERMINALUS_DATA || path.join(process.env.APPDATA || require('os').homedir(), 'TERMINALUS');
const log = (m) => {
  try { fs.mkdirSync(DATA, { recursive: true }); fs.appendFileSync(path.join(DATA, 'update.log'), `${new Date().toISOString()} [${process.pid}] ${m}\n`); } catch { /* журнал не обязателен */ }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Процессы, чей exe внутри папки установки, кроме себя. Путь сравнивается без учёта регистра.
 * @returns {{ pid: number, ppid: number, exe: string, cmd: string }[] | null} null — список не прочитался (ошибка или предел PowerShell)
 */
function mine() {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { "$($_.ProcessId)\`t$($_.ParentProcessId)\`t$($_.ExecutablePath)\`t$($_.CommandLine)" }`;
  let out = '';
  try {
    out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${ps}`], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  } catch (e) { log(`список процессов не получен: ${e.message}`); return null; }
  const prefix = INST.toLowerCase().replace(/\\+$/, '') + '\\';
  return out.split(/\r?\n/).map((l) => l.split('\t')).filter((a) => a.length >= 3 && a[2].toLowerCase().startsWith(prefix))
    .map((a) => ({ pid: Number(a[0]), ppid: Number(a[1]), exe: a[2], cmd: a.slice(3).join('\t') })).filter((p) => p.pid !== process.pid);
}
const kill = (pid, tree) => spawnSync('taskkill', [...(tree ? ['/T'] : []), '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }).status === 0;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Подключение к демону без запуска. Демона нет или договор не сошёлся — null. */
async function daemon() {
  if (!proto) return null;
  try {
    const { connect } = require(path.join(APP, 'daemon', 'client.js'));
    return await Promise.race([connect({ role: 'window', name: `update ${process.pid}` }), sleep(3000).then(() => null)]);
  } catch (e) { log(`к демону не подключиться: ${e.message}`); return null; }
}

/**
 * Файлы папки установки, которые нельзя открыть на запись: их держит другая программа (часто антивирус).
 * Kermach.exe не проверить: этот скрипт запущен из него, он занят собой; его сбой ловит сам установщик.
 * @returns {string[]} пути от папки установки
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
/** Свободно на диске папки установки, КБ. Не узнали — null. */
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
    // Только что погашенные процессы и антивирус отпускают файлы не сразу.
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
  // Код 11 установщик ведёт в busy так же, как 10 (t1386, ревью 2710b М4): список не прочитался — «не знаю», а не «запущен».
  if (mode === 'busy') { log(`тихая установка не пошла: ${listed ? 'Kermach запущен' : 'список процессов не прочитан, Kermach может быть запущен'}, агентов не прерываю (код 4); закройте Kermach или запустите установку с /CLOSEAPP`); process.exit(0); }
  if (mode !== 'stop') { log(`неизвестный режим ${mode}`); process.exit(2); }
  log(`предупреждение «агенты прервутся» — ${answer || 'ответ не передан'}`);
  const t0 = Date.now();

  // 1. Программа: все процессы из папки, кроме демона и консолей его вкладок (их закрывает сам демон, остаток — шаг 3). Без /T: демон, запущенный напрямую (не через rundll32), — потомок программы.
  const d = await daemon();
  const dpid = d ? d.daemonPid : 0;
  const ours = !!dpid && procs.some((p) => p.pid === dpid);
  if (d && !ours) log(`демон ${dpid} на канале — не из этой папки установки, его не трогаю`);
  for (const p of procs) if (p.pid !== dpid && kind(p) !== 'демон' && kind(p) !== 'консоль вкладки') log(`гашу ${kind(p)} ${p.pid}: ${kill(p.pid, false) ? 'да' : 'уже нет'}`);

  // 2. Демон: shutdown, как «Остановить всё».
  if (d && ours) {
    try {
      const r = await Promise.race([d.request('list'), sleep(2000).then(() => null)]);
      if (r && r.sessions) log(`демон ${dpid}: вкладок ${r.sessions.length}, работают ${r.sessions.filter((s) => s.state === 'working').length}, ждут ответа ${r.sessions.filter((s) => s.state === 'waiting').length}`);
      await Promise.race([d.request('shutdown'), sleep(2000)]);
      log(`демон ${dpid}: shutdown отправлен`);
    } catch (e) { log(`демон ${dpid}: shutdown не прошёл: ${e.message}`); }
    try { d.close(); } catch { /* канал уже закрыт */ }
    const t1 = Date.now();
    while (alive(dpid) && Date.now() - t1 < 17000) await sleep(200);
    if (alive(dpid)) log(`демон ${dpid} не вышел за 17 с — гашу деревом: ${kill(dpid, true) ? 'да' : 'нет'}`);
    else log(`демон ${dpid} вышел за ${Date.now() - t1} мс`);
  } else if (d) d.close();

  // 3. Остаток (демон без канала, части окна): ждём до 5 с, потом гасим деревом — по свежему списку, только из папки установки.
  let rest = mine();
  for (const t2 = Date.now(); rest && rest.length && Date.now() - t2 < 5000; rest = mine()) await sleep(500);
  if (!rest) { log('остановка: НЕ ВСЁ — список процессов не прочитался, не знаю, что осталось'); process.exit(1); }
  for (const p of rest) log(`остался ${kind(p)} ${p.pid} — гашу деревом: ${kill(p.pid, true) ? 'да' : 'нет'}`);
  if (rest.length) { await sleep(1000); rest = mine(); }
  if (!rest) { log('остановка: НЕ ВСЁ — список процессов не прочитался после гашения'); process.exit(1); }
  log(`остановка: ${rest.length ? `НЕ ВСЁ — живы ${rest.map((p) => p.pid).join(', ')}` : 'из папки установки ничего не работает'}, ${Date.now() - t0} мс`);
  process.exit(rest.length ? 1 : 0);
})().catch((e) => { log(`сбой: ${e.stack || e}`); process.exit(3); });
