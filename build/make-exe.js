// t396: файл Kermach.exe рядом с TERMINALUS.exe и ярлыки на него. Сборщика под Windows нет: app\TERMINALUS.exe — переименованный electron.exe.
// Запуск: node spikes\t396-rename\exe\make-exe.js dry|apply|verify|rollback
//   dry      — список действий, ничего не меняет;
//   apply    — копия TERMINALUS.exe → Kermach.exe, свойства файла (rcedit): FileDescription, ProductName = Kermach, OriginalFilename = Kermach.exe;
//              рабочий стол: TERMINALUS.lnk — копия в бэкап, новый Kermach.lnk на Kermach.exe, затем старый ярлык убирается;
//              закреп панели задач: TERMINALUS.lnk копируется в бэкап и перенаправляется на Kermach.exe на месте, имя файла прежнее —
//              панель задач хранит закреп по имени файла ярлыка (Taskband\Favorites), новый файл в этой папке закрепом не станет, а убранный старый оставит пустой значок;
//   verify   — свойства Kermach.exe и куда ведут ярлыки;
//   rollback — ярлыки из бэкапа, Kermach.lnk и Kermach.exe удаляются. Отказывает, пока запущен процесс из Kermach.exe
//              или пока на Kermach.exe ведут чужие ярлыки на рабочем столе и в папке закрепа (например, Kermach закреплён заново вручную),
//              или задачи Планировщика из папки \TERMINALUS\ (окно «Автоматизации» переписывает их на exe своего окна).
// TERMINALUS.exe не удаляется и не меняется: под ним работает демон, к нему привязаны терминалы (TERMINALUS_NODE), задачи Планировщика.
// Пути: T396_APP (папка с TERMINALUS.exe), T396_DESKTOP, T396_TASKBAR (папки ярлыков), T396_BACKUP. По умолчанию — настоящие.
// Для копии app папки ярлыков и бэкап (T396_BACKUP) обязательны явно — пробы не трогают ярлыки и бэкап Ростислава. apply и rollback настоящего app — только с T396_CONFIRM=да.
// rcedit — официальный выпуск electron/rcedit v2.0.0 (tools\gh\rcedit-x64.exe, sha256 3e7801db…): PowerShell свойства exe только читает.
// Надёжность (t396-fix): рабочий стол на C:, бэкап на D: — renameSync между дисками даёт EXDEV, поэтому между папками только копия со сверкой байтов.
// state.json пишется до каждого действия, через временный файл и замену; рядом запасной state.prev.json с тем же содержимым.
// Ярлык возвращается из бэкапа, только если sha256 его копии записан в state.json — значит, копия проверена до того, как трогали исходник.
// rollback смотрит на настоящие файлы, из бэкапа копирует, а не забирает: прерванный rollback, запущенный снова, доводит дело до конца.
// T396_FAIL_AT=<шаг> — только для проб на копии: процесс обрывается сразу после этого шага, до записи в state.json.
// T396_SCHTASKS — только для проб на копии: своя замена schtasks (.js запускается через node), настоящий Планировщик пробы не читают.
// t432, иконка: node make-exe.js icon dry|apply|verify|rollback — вшить spikes\t432-icon\icon\kermach.ico (sha256 сверяется) в готовый Kermach.exe.
//   icon apply    — копия Kermach.exe в бэкап (<repo>\backup-icon), rcedit --set-icon на копии рядом, замена Kermach.exe. Отказывает, пока Kermach.exe запущен;
//   icon rollback — Kermach.exe из бэкапа байт в байт. Отказывает, если Kermach.exe с тех пор пересоздан (не тот sha256) — не подменяет новый файл старым;
//   icon verify   — все кадры иконки в ресурсах Kermach.exe побайтно как в kermach.ico.
// Обычный apply вшивает иконку тем же действием, если kermach.ico на месте, а обычный rollback, удалив Kermach.exe, гасит state.json иконки.
// Бэкап иконки у копии app: T432_BACKUP, иначе папка icon внутри T396_BACKUP; без обоих — отказ, пробы не пишут в настоящий бэкап.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const REAL_APP = path.join(ROOT, 'app');
const APP = path.resolve(process.env.T396_APP || REAL_APP);
const IS_REAL = APP.toLowerCase() === REAL_APP.toLowerCase();
const HOME = process.env.USERPROFILE || '';
const REAL_DESKTOP = path.join(HOME, 'Desktop');
const REAL_TASKBAR = path.join(process.env.APPDATA || '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
const DESKTOP = path.resolve(process.env.T396_DESKTOP || REAL_DESKTOP);
const TASKBAR = path.resolve(process.env.T396_TASKBAR || REAL_TASKBAR);
const BACKUP = path.resolve(process.env.T396_BACKUP || path.join(ROOT, 'backup-t396-exe'));
const RCEDIT = path.join(__dirname, 'tools', 'gh', 'rcedit-x64.exe');
const RCEDIT_SHA = '3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a';
const OLD = path.join(APP, 'TERMINALUS.exe');
const NEW = path.join(APP, 'Kermach.exe');
const PART = `${NEW}.part`;
const STATE = path.join(BACKUP, 'state.json');
const PREV = path.join(BACKUP, 'state.prev.json');
const NAME = 'Kermach';
const FAIL_AT = process.env.T396_FAIL_AT || '';
const SCHTASKS = process.env.T396_SCHTASKS || '';
const ICO = path.join(ROOT, 'spikes', 't432-icon', 'icon', 'kermach.ico');
const ICO_SHA = '8d8060f199a4b7b032a7be8660fe1695bcfcd47844855b312e9bf14d5b0fdd64';
const ICON_BACKUP = process.env.T432_BACKUP ? path.resolve(process.env.T432_BACKUP)
  : IS_REAL ? path.join(ROOT, 'backup-t432-icon') : process.env.T396_BACKUP ? path.join(BACKUP, 'icon') : '';
const ICON_STATE = path.join(ICON_BACKUP, 'state.json');
const ICON_PREV = path.join(ICON_BACKUP, 'state.prev.json');
const ICON_BAK = path.join(ICON_BACKUP, 'Kermach.exe');
const IPART = `${NEW}.icon-part`;

const mode = process.argv[2];
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const say = (s) => console.log(s);
const fail = (s) => { console.log(`ОТКАЗ: ${s}`); process.exit(2); };
const ps = (script) => execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`],
  { encoding: 'utf8', windowsHide: true }).trim();
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
const samePath = (a, b) => path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();
/** Проба сбоя: оборвать процесс сразу после шага, как при выключении питания — без finally и без записи состояния. */
const point = (name) => { if (FAIL_AT === name) { say(`ПРОБА: обрыв после шага ${name}`); process.exit(3); } };

/** Свойства exe: FileDescription, ProductName, OriginalFilename. */
const props = (f) => JSON.parse(ps(`$v = (Get-Item -LiteralPath ${q(f)}).VersionInfo; @{ d = $v.FileDescription; p = $v.ProductName; o = $v.OriginalFilename } | ConvertTo-Json -Compress`));
/** Куда ведёт ярлык. */
const target = (lnk) => ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)}); $l.TargetPath + '|' + $l.WorkingDirectory + '|' + $l.IconLocation + '|' + $l.Description`);
const leadsTo = (lnk, exe) => fs.existsSync(lnk) && samePath(target(lnk).split('|')[0] || '.', exe);
/** Создать или перенаправить ярлык на Kermach.exe. */
const writeLnk = (lnk) => ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)}); $l.TargetPath = ${q(NEW)}; $l.WorkingDirectory = ${q(APP)}; `
  + `$l.IconLocation = ${q(`${NEW},0`)}; $l.Description = ${q(`${NAME} — терминалы с Claude Code`)}; $l.Save()`);
/** Процессы, запущенные из файла f (только чтение списка): номер и демон ли это — у демона в командной строке daemon\daemon.js (src\daemon\client.js). */
const running = (f) => ps(`Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq ${q(f)} } | ForEach-Object { [string]$_.ProcessId + '|' + $_.CommandLine }`)
  .split(/\r?\n/).filter(Boolean).map((l) => ({ pid: l.split('|')[0], daemon: /[\\/]daemon[\\/]daemon\.js/i.test(l) }));
/** Задачи Планировщика из папки \TERMINALUS\, которые запускают exe: имена. null — Планировщик не ответил. Только чтение (/Query). */
function tasksTo(exe) {
  const [file, argv] = SCHTASKS.endsWith('.js') ? [process.execPath, [SCHTASKS]] : [SCHTASKS || 'schtasks.exe', []];
  let out;
  try { out = execFileSync(file, [...argv, '/Query', '/TN', '\\TERMINALUS\\', '/FO', 'CSV', '/V', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    return e.status === 1 ? [] : null; // код 1 — папки \TERMINALUS\ нет
  }
  // Поля как в src\plugins\automations\schedule.js: [1] — имя задачи, [8] — «Выполняемая задача».
  return out.split(/\r?\n/).map((l) => l.trim().replace(/^"|"$/g, '').split('","'))
    .filter((f) => f.length > 8 && /^\\TERMINALUS\\/i.test(f[1]) && f[8].toLowerCase().includes(exe.toLowerCase())).map((f) => f[1]);
}
/** Все ярлыки на рабочем столе и в папке закрепа (с подпапками), которые ведут на exe. Один вызов PowerShell на все файлы. */
const linksTo = (exe) => ps(`$s = New-Object -ComObject WScript.Shell; `
  + `@(Get-ChildItem -LiteralPath ${q(DESKTOP)} -Filter *.lnk -File -ErrorAction SilentlyContinue) + @(Get-ChildItem -LiteralPath ${q(TASKBAR)} -Filter *.lnk -File -Recurse -ErrorAction SilentlyContinue) `
  + `| Where-Object { $s.CreateShortcut($_.FullName).TargetPath -eq ${q(exe)} } | ForEach-Object { $_.FullName }`).split(/\r?\n/).filter(Boolean);

/** Копия со сверкой байтов, исходник не трогает, между дисками работает. В бэкап — через временный файл и замену в той же папке.
 *  Ярлыки на место (inPlace) пишутся поверх, как раньше: замена файла в папке закрепа — это удаление и создание, как к нему отнесётся панель задач, не проверено.
 *  Оборванная запись поверх не страшна: копия в бэкапе цела, повторный rollback допишет. */
function copyChecked(src, dst, inPlace = false) {
  const tmp = inPlace ? dst : `${dst}.t396tmp`;
  fs.copyFileSync(src, tmp);
  if (!same(src, tmp)) { if (!inPlace) fs.rmSync(tmp, { force: true }); throw new Error(`копия не совпала с исходником: ${src} → ${tmp}`); }
  if (!inPlace) fs.renameSync(tmp, dst);
  if (!same(src, dst)) throw new Error(`после замены файл не совпадает с исходником: ${dst}`);
}

/** Запись состояния: временный файл и замена, затем то же содержимое в запасной state.prev.json. Действие начинается только после обеих записей. */
function save(st, files = [STATE, PREV]) {
  const text = JSON.stringify(st, null, 2);
  for (const f of files) { fs.writeFileSync(`${f}.tmp`, text); fs.renameSync(`${f}.tmp`, f); }
}

/** Прочитать состояние: state.json, при порче — state.prev.json. Оба испорчены — отказ без изменений и что делать руками. */
function load() {
  if (!fs.existsSync(STATE) && !fs.existsSync(PREV)) fail(`нет ${STATE} — apply не делался или бэкап не тот`);
  for (const f of [STATE, PREV]) {
    let st;
    try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { say(`${path.basename(f)}: прочитать не удалось (${fs.existsSync(f) ? `${fs.statSync(f).size} байт, ${e.message}` : 'файла нет'})`); continue; }
    if (!st || !st.app || !st.oldSha || !st.desktop || !st.taskbar) { say(`${path.basename(f)}: нет нужных полей (app, oldSha, desktop, taskbar)`); continue; }
    if (f === PREV) say('беру запасной state.prev.json');
    return st;
  }
  const bak = ['desktop', 'taskbar'].map((d) => path.join(BACKUP, d, 'TERMINALUS.lnk')).filter((f) => fs.existsSync(f));
  fail(`state.json и state.prev.json испорчены — ничего не менял. Копии ярлыков в бэкапе: ${bak.join(', ') || 'нет'}.\n`
    + `  Руками: закройте окна Kermach; ${bak.length ? `скопируйте ${bak.map((f) => `${f} → ${path.basename(path.dirname(f)) === 'desktop' ? DESKTOP : TASKBAR}`).join('; ')}; ` : ''}`
    + `удалите ${path.join(DESKTOP, `${NAME}.lnk`)} и ${NEW}. TERMINALUS.exe не трогайте.`);
}

/** Кадры иконки в ресурсах exe: первая группа RT_GROUP_ICON (14) и её RT_ICON (3). Чтение файла и разбор PE, exe не запускается и не держится. */
function exeIcons(f) {
  const b = fs.readFileSync(f);
  const pe = b.readUInt32LE(0x3c);
  const nsec = b.readUInt16LE(pe + 6);
  const opt = pe + 24;
  const dirs = opt + (b.readUInt16LE(opt) === 0x20b ? 112 : 96);
  const resRva = b.readUInt32LE(dirs + 2 * 8);
  const secs = opt + b.readUInt16LE(pe + 20);
  const off = (rva) => {
    for (let i = 0; i < nsec; i++) {
      const s = secs + i * 40;
      const va = b.readUInt32LE(s + 12);
      if (rva >= va && rva < va + Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16))) return rva - va + b.readUInt32LE(s + 20);
    }
    throw new Error(`адрес ${rva} вне секций ${f}`);
  };
  const base = off(resRva);
  const entries = (o) => {
    const n = b.readUInt16LE(o + 12) + b.readUInt16LE(o + 14);
    return Array.from({ length: n }, (_, i) => ({ id: b.readUInt32LE(o + 16 + i * 8), to: b.readUInt32LE(o + 20 + i * 8) }));
  };
  // Первый язык ресурса: тип → id → данные.
  const data = (e) => { let to = e.to; while (to & 0x80000000) to = entries(base + (to & 0x7fffffff))[0].to; return b.subarray(off(b.readUInt32LE(base + to)), off(b.readUInt32LE(base + to)) + b.readUInt32LE(base + to + 4)); };
  const type = (t) => { const e = entries(base).find((x) => x.id === t); return e ? entries(base + (e.to & 0x7fffffff)) : []; };
  const icons = new Map(type(3).map((e) => [e.id, data(e)]));
  const grp = type(14)[0];
  if (!grp) return [];
  const g = data(grp);
  return Array.from({ length: g.readUInt16LE(4) }, (_, i) => ({ size: g[6 + i * 14] || 256, bytes: icons.get(g.readUInt16LE(6 + i * 14 + 12)) || Buffer.alloc(0) }));
}
/** Кадры файла .ico: размер и байты картинки. */
function icoFrames(f) {
  const b = fs.readFileSync(f);
  return Array.from({ length: b.readUInt16LE(4) }, (_, i) => { const e = 6 + i * 16; return { size: b[e] || 256, bytes: b.subarray(b.readUInt32LE(e + 12), b.readUInt32LE(e + 12) + b.readUInt32LE(e + 8)) }; });
}
/** Совпадает ли иконка exe с kermach.ico: столько же кадров и каждый побайтно тот же. */
function iconMatch(f) {
  const have = exeIcons(f);
  const want = icoFrames(ICO);
  const ok = have.length === want.length && want.every((w) => have.some((h) => h.size === w.size && h.bytes.equals(w.bytes)));
  return { ok, text: `кадров в ресурсе ${have.length} (${have.map((h) => h.size).join(', ')})${ok ? ', все побайтно как в kermach.ico' : ''}` };
}
/** Состояние icon apply: state.json, при порче — state.prev.json; нет обоих — null. */
function iconLoad() {
  if (!ICON_BACKUP) return null;
  for (const f of [ICON_STATE, ICON_PREV]) {
    try { const st = JSON.parse(fs.readFileSync(f, 'utf8')); if (st && st.app && st.beforeSha) return st; } catch { /* следующий */ }
  }
  return null;
}
/** Погасить состояние иконки: state.json переименовать в архивное имя, запасной убрать. */
function iconRetire(why) {
  if (fs.existsSync(ICON_STATE)) fs.renameSync(ICON_STATE, path.join(ICON_BACKUP, `state-${why}-${Date.now()}.json`));
  fs.rmSync(ICON_PREV, { force: true });
}
/** Отказ, пока запущен процесс из Kermach.exe: запущенный exe Windows заменить не даст. */
function refuseRunning(action) {
  const procs = running(NEW);
  const daemon = procs.filter((p) => p.daemon).map((p) => p.pid);
  if (daemon.length) fail(`из Kermach.exe работает демон (процесс ${daemon.join(', ')}), в нём живут терминалы и агенты, файл занят. Ничего не менял.\n`
    + `  Дождитесь, пока агенты закончат, нажмите «Полная остановка» в окне «Проекты», потом ${action} ещё раз.`);
  if (procs.length) fail(`окна Kermach открыты (процессы ${procs.map((p) => p.pid).join(', ')}). Закройте все окна Kermach (демон из TERMINALUS.exe не трогайте) и повторите ${action}. Ничего не менял`);
}
function needIcon() {
  if (!ICON_BACKUP) fail('копия app — папка бэкапа иконки задаётся явно (T432_BACKUP или T396_BACKUP), настоящий бэкап пробы не трогают');
  if (!fs.existsSync(ICO) || sha(ICO) !== ICO_SHA) fail(`иконка не та или нет: ${ICO} (ждём sha256 ${ICO_SHA.slice(0, 16)}…) — пересоберите spikes\\t432-icon\\make-ico.py или поправьте ICO_SHA`);
  if (!fs.existsSync(RCEDIT) || sha(RCEDIT) !== RCEDIT_SHA) fail(`rcedit не тот или нет: ${RCEDIT}`);
}

/** Вшить kermach.ico в Kermach.exe: бэкап, rcedit на копии рядом, замена. Из обычного apply — сразу после создания Kermach.exe (fromApply). */
function iconApply(fromApply = false) {
  if (!fromApply && IS_REAL && process.env.T396_CONFIRM !== 'да') fail('настоящий app — нужен T396_CONFIRM=да (слово Ростислава)');
  needIcon();
  if (!fs.existsSync(NEW)) fail(`нет ${NEW} — сначала apply (без icon)`);
  if (iconLoad()) {
    if (iconMatch(NEW).ok) { say('иконка уже вшита (state.json иконки есть, кадры совпадают) — ничего не делаю'); return; }
    fail(`в ${ICON_BACKUP} есть state.json прошлого icon apply, а иконка в Kermach.exe не та — сначала icon rollback. Ничего не менял`);
  }
  if (!fromApply) refuseRunning('icon apply');
  const st = { at: new Date().toISOString(), app: APP, beforeSha: sha(NEW), icoSha: ICO_SHA, step: '', done: [] };
  const begin = (step) => { st.step = step; save(st, [ICON_STATE, ICON_PREV]); };
  const end = (step) => { st.done.push(step); st.step = ''; save(st, [ICON_STATE, ICON_PREV]); };
  fs.mkdirSync(ICON_BACKUP, { recursive: true });
  begin('icon-backup');
  copyChecked(NEW, ICON_BAK); point('icon-backed-up');
  st.bakSha = sha(ICON_BAK);
  if (st.bakSha !== st.beforeSha) throw new Error(`копия Kermach.exe в бэкапе не совпала: ${ICON_BAK}`);
  end('icon-backup');
  say(`иконка: копия Kermach.exe в бэкапе ${ICON_BAK}, побайтно сверена`);
  begin('icon');
  fs.copyFileSync(NEW, IPART); point('icon-part-copied');
  try {
    if (FAIL_AT === 'icon-rcedit-error') throw new Error('ПРОБА: rcedit --set-icon упал');
    execFileSync(RCEDIT, [IPART, '--set-icon', ICO], { windowsHide: true });
  } catch (e) { fs.rmSync(IPART, { force: true }); throw e; }
  point('icon-rcedit-done');
  fs.renameSync(IPART, NEW); point('icon-renamed');
  st.afterSha = sha(NEW); end('icon');
  const m = iconMatch(NEW);
  if (!m.ok) throw new Error(`после rcedit иконка в Kermach.exe не совпала с kermach.ico: ${m.text}`);
  say(`иконка вшита: ${m.text}`);
}

/** Вернуть Kermach.exe из бэкапа иконки байт в байт. */
function iconRollback() {
  if (IS_REAL && process.env.T396_CONFIRM !== 'да') fail('настоящий app — нужен T396_CONFIRM=да (слово Ростислава)');
  if (!ICON_BACKUP) fail('копия app — папка бэкапа иконки задаётся явно (T432_BACKUP или T396_BACKUP)');
  const st = iconLoad();
  if (!st) fail(`нет ${ICON_STATE} — icon apply не делался, уже откачен или Kermach.exe удалён обычным rollback`);
  if (!samePath(st.app, APP)) fail(`бэкап иконки от другого app: ${st.app}`);
  if (!fs.existsSync(NEW)) fail(`нет ${NEW} — откатывать нечего. Ничего не менял`);
  const now = sha(NEW);
  // afterSha нет — icon apply оборван; Kermach.exe тогда прежний или уже с иконкой от этого же apply.
  if (now !== st.beforeSha && st.afterSha && now !== st.afterSha) fail('Kermach.exe изменён после icon apply (пересоздан обычным apply?) — старой копией не подменяю. '
    + 'Вернуть стандартную иконку: уберите kermach.ico, затем rollback и apply. Ничего не менял');
  if (now !== st.beforeSha) {
    if (!st.bakSha || !fs.existsSync(ICON_BAK) || sha(ICON_BAK) !== st.bakSha) fail(`копия Kermach.exe в бэкапе испорчена или пропала: ${ICON_BAK} — ничего не менял`);
    refuseRunning('icon rollback');
    copyChecked(ICON_BAK, NEW); point('icon-restored');
    say('Kermach.exe из бэкапа иконки');
  }
  for (const f of [IPART, `${NEW}.t396tmp`]) if (fs.existsSync(f)) { fs.rmSync(f); say(`${path.basename(f)} удалён`); }
  let bad = 0;
  const ok = (c, s) => { say(`${c ? 'да ' : 'НЕТ'}  ${s}`); if (!c) bad++; };
  ok(sha(NEW) === st.beforeSha, 'Kermach.exe побайтно как до icon apply (sha256)');
  ok(!fs.existsSync(IPART), 'Kermach.exe.icon-part нет');
  if (!bad) iconRetire('rolled-back');
  say(`ИТОГ: ${bad ? `НЕТ — не прошло ${bad}` : 'иконка вернулась'}`);
  if (bad) process.exitCode = 1;
}

/** Строка про иконку в verify. С kermach.ico и state.json иконки — обязательная проверка; без state.json — только сведение. */
function iconCheck(ok) {
  if (!fs.existsSync(ICO)) { say(`—    иконка: нет ${ICO} — не проверяю`); return; }
  if (!fs.existsSync(NEW)) return;
  const m = iconMatch(NEW);
  if (iconLoad()) ok(m.ok, `иконка Kermach.exe — kermach.ico: ${m.text}`);
  else say(`—    иконка: ${m.ok ? 'kermach.ico' : 'прежняя — icon apply не делался или откачен'}; ${m.text}`);
}

function iconMain(sub) {
  say(`бэкап иконки: ${ICON_BACKUP || 'не задан'}`);
  if (sub === 'dry') {
    say('icon dry — ничего не меняю. Будет сделано:');
    say(`  - kermach.ico: ${fs.existsSync(ICO) ? (sha(ICO) === ICO_SHA ? `${ICO}, sha256 сверен, кадров ${icoFrames(ICO).length}` : `${ICO} — sha256 НЕ тот, apply откажет`) : 'НЕТ — apply откажет'}`);
    if (!fs.existsSync(NEW)) say('  - Kermach.exe нет — apply откажет (сначала apply без icon)');
    else {
      say(`  - Kermach.exe сейчас: ${iconMatch(NEW).text}`);
      const procs = running(NEW);
      const daemon = procs.filter((p) => p.daemon).map((p) => p.pid);
      say(procs.length ? `  - из Kermach.exe запущены процессы ${procs.map((p) => p.pid).join(', ')}${daemon.length ? ` (из них демон: ${daemon.join(', ')})` : ''} — apply откажет, пока они работают`
        : '  - Kermach.exe не запущен');
    }
    say(iconLoad() ? '  - state.json иконки уже есть — apply скажет «уже вшита» или откажет' : `  - копия Kermach.exe → ${ICON_BAK}, rcedit --set-icon на копии рядом, замена Kermach.exe`);
  } else if (sub === 'apply') { iconApply(); verify(); }
  else if (sub === 'verify') verify();
  else if (sub === 'rollback') iconRollback();
  else { say('режим: icon dry | icon apply | icon verify | icon rollback'); process.exitCode = 1; }
}

const desktopOld = path.join(DESKTOP, 'TERMINALUS.lnk');
const desktopNew = path.join(DESKTOP, `${NAME}.lnk`);
const pinned = path.join(TASKBAR, 'TERMINALUS.lnk');
const bakDesktop = path.join(BACKUP, 'desktop', 'TERMINALUS.lnk');
const bakPinned = path.join(BACKUP, 'taskbar', 'TERMINALUS.lnk');

function header() {
  say(`app: ${APP}${IS_REAL ? ' (настоящий)' : ' (копия)'}`);
  say(`рабочий стол: ${DESKTOP}${DESKTOP.toLowerCase() === REAL_DESKTOP.toLowerCase() ? ' (настоящий)' : ''}`);
  say(`закреп панели задач: ${TASKBAR}${TASKBAR.toLowerCase() === REAL_TASKBAR.toLowerCase() ? ' (настоящий)' : ''}`);
  say(`бэкап: ${BACKUP}`);
}

function plan() {
  const a = [];
  a.push(fs.existsSync(OLD) ? `TERMINALUS.exe есть, sha256 ${sha(OLD).slice(0, 16)}… — не меняется и не удаляется` : 'НЕТ TERMINALUS.exe — делать нечего');
  a.push(fs.existsSync(NEW) ? 'Kermach.exe уже есть — apply откажет (сначала rollback)' : `копия TERMINALUS.exe → Kermach.exe; rcedit: FileDescription = ${NAME}, ProductName = ${NAME}, OriginalFilename = ${NAME}.exe, InternalName = ${NAME}`);
  a.push(fs.existsSync(desktopOld) ? `рабочий стол: TERMINALUS.lnk → бэкап\\desktop\\ (сейчас ведёт: ${target(desktopOld)})` : 'рабочий стол: TERMINALUS.lnk нет — убирать нечего');
  a.push(fs.existsSync(desktopNew) ? `рабочий стол: ${NAME}.lnk уже есть — apply откажет` : `рабочий стол: новый ${NAME}.lnk → ${NEW}`);
  a.push(fs.existsSync(pinned) ? `закреп: TERMINALUS.lnk → копия в бэкап\\taskbar\\, сам ярлык перенаправляется на ${NEW} (имя файла прежнее; сейчас ведёт: ${target(pinned)})`
    : 'закреп: TERMINALUS.lnk нет — ничего не делаю');
  a.push(fs.existsSync(STATE) || fs.existsSync(PREV) ? `бэкап уже содержит state.json — apply откажет` : 'бэкап: папка создаётся, state.json со списком сделанного');
  a.push(fs.existsSync(ICO) ? `иконка: kermach.ico вшивается в Kermach.exe сразу после создания (как icon apply, бэкап ${ICON_BACKUP || 'НЕ задан — apply откажет'})`
    : `иконка: нет ${ICO} — Kermach.exe останется со стандартной иконкой Electron`);
  return a;
}

function apply() {
  if (IS_REAL && process.env.T396_CONFIRM !== 'да') fail('настоящий app — нужен T396_CONFIRM=да (слово Ростислава)');
  if (!IS_REAL && (!process.env.T396_DESKTOP || !process.env.T396_TASKBAR)) fail('копия app — папки ярлыков задаются явно (T396_DESKTOP, T396_TASKBAR), настоящие ярлыки пробы не трогают');
  if (!IS_REAL && !process.env.T396_BACKUP) fail(`копия app — папка бэкапа задаётся явно (T396_BACKUP), настоящий ${BACKUP} пробы не трогают`);
  if (!fs.existsSync(OLD)) fail(`нет ${OLD}`);
  if (fs.existsSync(NEW)) fail(`уже есть ${NEW} — сначала rollback`);
  if (fs.existsSync(desktopNew)) fail(`уже есть ${desktopNew}`);
  if (fs.existsSync(STATE) || fs.existsSync(PREV)) fail(`в бэкапе уже есть ${STATE} — сначала rollback`);
  if (!fs.existsSync(RCEDIT) || sha(RCEDIT) !== RCEDIT_SHA) fail(`rcedit не тот или нет: ${RCEDIT}`);
  const withIcon = fs.existsSync(ICO);
  if (withIcon) {
    needIcon();
    if (iconLoad()) fail(`в ${ICON_BACKUP} остался state.json иконки от прежнего Kermach.exe — уберите его (Kermach.exe уже нет), потом apply ещё раз`);
  }
  // app, oldSha и пути пишутся первой записью и дальше не меняются: rollback годится любая версия файла.
  const st = { at: new Date().toISOString(), app: APP, desktop: DESKTOP, taskbar: TASKBAR, oldSha: sha(OLD), step: '', done: [] };
  const begin = (step) => { st.step = step; save(st); };
  const end = (step) => { st.done.push(step); st.step = ''; save(st); };
  fs.mkdirSync(BACKUP, { recursive: true });
  begin('exe');
  fs.copyFileSync(OLD, PART); point('part-copied');
  try {
    if (FAIL_AT === 'rcedit-error') throw new Error('ПРОБА: rcedit упал');
    execFileSync(RCEDIT, [PART, '--set-version-string', 'FileDescription', NAME, '--set-version-string', 'ProductName', NAME,
      '--set-version-string', 'OriginalFilename', `${NAME}.exe`, '--set-version-string', 'InternalName', NAME], { windowsHide: true });
  } catch (e) { fs.rmSync(PART, { force: true }); throw e; }
  point('rcedit-done');
  fs.renameSync(PART, NEW); point('exe-renamed');
  end('exe');
  say(`Kermach.exe создан: ${JSON.stringify(props(NEW))}`);
  // Иконка — до ярлыков: Проводник запоминает значок ярлыка, когда впервые его показывает.
  if (withIcon) iconApply(true);
  else say(`ИКОНКА НЕ ВШИТА: нет ${ICO} — у Kermach.exe стандартная иконка Electron`);
  if (fs.existsSync(desktopOld)) {
    begin('desktop-backup');
    fs.mkdirSync(path.dirname(bakDesktop), { recursive: true });
    copyChecked(desktopOld, bakDesktop); point('desktop-backed-up');
    st.desktopBakSha = sha(bakDesktop); end('desktop-backup');
    say('рабочий стол: копия TERMINALUS.lnk в бэкапе, побайтно сверена');
  }
  begin('desktop-new');
  writeLnk(desktopNew); point('desktop-new-written');
  end('desktop-new');
  say(`рабочий стол: ${NAME}.lnk → ${target(desktopNew)}`);
  if (st.desktopBakSha) {
    begin('desktop-remove-old');
    fs.rmSync(desktopOld); point('desktop-removed');
    end('desktop-remove-old');
    say('рабочий стол: TERMINALUS.lnk убран (копия в бэкапе)');
  }
  if (fs.existsSync(pinned)) {
    begin('pin-backup');
    fs.mkdirSync(path.dirname(bakPinned), { recursive: true });
    copyChecked(pinned, bakPinned); point('pin-backed-up');
    st.pinBakSha = sha(bakPinned); end('pin-backup');
    begin('pin-retarget');
    writeLnk(pinned); point('pin-retargeted');
    end('pin-retarget');
    say(`закреп: TERMINALUS.lnk → ${target(pinned)}`);
  }
  if (sha(OLD) !== st.oldSha) fail('TERMINALUS.exe изменился — так быть не должно');
  say('TERMINALUS.exe не изменился (sha256 тот же)');
  verify();
}

function verify() {
  let bad = 0;
  const ok = (c, s) => { say(`${c ? 'да ' : 'НЕТ'}  ${s}`); if (!c) bad++; };
  ok(fs.existsSync(OLD), 'TERMINALUS.exe на месте');
  if (fs.existsSync(NEW)) {
    const p = props(NEW);
    ok(p.d === NAME && p.p === NAME && p.o === `${NAME}.exe`, `Kermach.exe: FileDescription «${p.d}», ProductName «${p.p}», OriginalFilename «${p.o}»`);
  } else ok(false, 'Kermach.exe есть');
  iconCheck(ok);
  ok(leadsTo(desktopNew, NEW), `рабочий стол: ${NAME}.lnk ведёт на Kermach.exe`);
  ok(!fs.existsSync(desktopOld), 'рабочий стол: TERMINALUS.lnk убран');
  if (fs.existsSync(pinned)) ok(leadsTo(pinned, NEW), 'закреп: TERMINALUS.lnk ведёт на Kermach.exe');
  say(`ИТОГ: ${bad ? `НЕТ — не прошло ${bad}` : 'всё прошло'}`);
  if (bad) process.exitCode = 1;
}

function rollback() {
  if (IS_REAL && process.env.T396_CONFIRM !== 'да') fail('настоящий app — нужен T396_CONFIRM=да (слово Ростислава)');
  if (!IS_REAL && !process.env.T396_BACKUP) fail(`копия app — папка бэкапа задаётся явно (T396_BACKUP), настоящий ${BACKUP} пробы не трогают`);
  const st = load();
  if (!samePath(st.app, APP)) fail(`бэкап от другого app: ${st.app}`);
  if (!samePath(st.desktop, DESKTOP)) fail(`рабочий стол при apply был ${st.desktop}, сейчас ${DESKTOP} — запустите с теми же путями (T396_DESKTOP)`);
  if (!samePath(st.taskbar, TASKBAR)) fail(`закреп при apply был ${st.taskbar}, сейчас ${TASKBAR} — запустите с теми же путями (T396_TASKBAR)`);
  // Копия в бэкапе годится, только если её sha256 записан в состоянии и совпадает: иначе исходник apply не трогал или копия испорчена.
  const bakOk = (f, want) => !!want && fs.existsSync(f) && sha(f) === want;
  if (st.desktopBakSha && !bakOk(bakDesktop, st.desktopBakSha)) fail(`копия ярлыка рабочего стола в бэкапе испорчена или пропала: ${bakDesktop} — ничего не менял`);
  if (st.pinBakSha && !bakOk(bakPinned, st.pinBakSha)) fail(`копия ярлыка закрепа в бэкапе испорчена или пропала: ${bakPinned} — ничего не менял`);
  const procs = fs.existsSync(NEW) ? running(NEW) : [];
  const daemon = procs.filter((p) => p.daemon).map((p) => p.pid);
  if (daemon.length) fail(`из Kermach.exe работает демон (процесс ${daemon.join(', ')}), в нём живут терминалы и агенты. Ничего не менял.\n`
    + '  Откат удалит Kermach.exe, поэтому сначала: дождитесь, пока агенты закончат, нажмите «Полная остановка» в окне «Проекты» (демон и все вкладки остановятся), потом rollback ещё раз.\n'
    + '  Или не откатывайте: Kermach.exe рабочий.');
  if (procs.length) fail(`запущены процессы из Kermach.exe: ${procs.map((p) => p.pid).join(', ')} — закройте окна программы (демон из TERMINALUS.exe не мешает). Ничего не менял`);
  // Свои ярлыки — Kermach.lnk на рабочем столе (его удаляем) и закреп, если есть его копия. Остальные ярлыки на Kermach.exe останутся без цели.
  const own = [desktopNew, ...(st.pinBakSha ? [pinned] : [])];
  const foreign = fs.existsSync(NEW) ? linksTo(NEW).filter((f) => !own.some((o) => samePath(o, f))) : [];
  if (foreign.length) fail(`на Kermach.exe ведут ярлыки, которые apply не делал (закреплено заново вручную?): ${foreign.join(', ')} — `
    + 'открепите их или удалите, потом rollback ещё раз. Ничего не менял');
  const tasks = fs.existsSync(NEW) ? tasksTo(NEW) : [];
  if (tasks === null) fail('Планировщик не ответил на schtasks /Query — не могу проверить, ведут ли задачи на Kermach.exe. Ничего не менял, запустите rollback ещё раз');
  if (tasks.length) fail(`на Kermach.exe ведут задачи Планировщика: ${tasks.join(', ')} — их переписало окно «Автоматизации». `
    + `Запустите ${OLD} и откройте «Автоматизации»: окно само перепишет задачи на свой exe. Закройте окна и запустите rollback ещё раз. Ничего не менял`);
  // Сначала вернуть рабочие старые ярлыки, потом убирать новый ярлык и Kermach.exe.
  if (st.pinBakSha && !same(bakPinned, pinned)) { copyChecked(bakPinned, pinned, true); say(`закреп: TERMINALUS.lnk из бэкапа → ${target(pinned)}`); }
  point('pin-restored');
  if (st.desktopBakSha && !same(bakDesktop, desktopOld)) { copyChecked(bakDesktop, desktopOld, true); say(`рабочий стол: TERMINALUS.lnk из бэкапа → ${target(desktopOld)}`); }
  point('desktop-restored');
  if (fs.existsSync(desktopNew)) {
    if (leadsTo(desktopNew, NEW)) { fs.rmSync(desktopNew); say(`рабочий стол: ${NAME}.lnk удалён`); } else say(`рабочий стол: ${NAME}.lnk ведёт не на Kermach.exe — не трогаю`);
  }
  point('new-removed');
  for (const f of [PART, IPART, `${NEW}.t396tmp`]) if (fs.existsSync(f)) { fs.rmSync(f); say(`${path.basename(f)} удалён`); }
  if (fs.existsSync(NEW)) { fs.rmSync(NEW); say('Kermach.exe удалён'); }
  point('exe-removed');
  let bad = 0;
  const ok = (c, s) => { say(`${c ? 'да ' : 'НЕТ'}  ${s}`); if (!c) bad++; };
  ok(!fs.existsSync(NEW) && !fs.existsSync(PART) && !fs.existsSync(IPART), 'Kermach.exe нет');
  ok(fs.existsSync(OLD) && sha(OLD) === st.oldSha, 'TERMINALUS.exe тот же (sha256)');
  ok(!leadsTo(desktopNew, NEW), `${NAME}.lnk на Kermach.exe на рабочем столе нет`);
  if (st.desktopBakSha) ok(same(bakDesktop, desktopOld) && leadsTo(desktopOld, OLD), 'рабочий стол: TERMINALUS.lnk как до apply, ведёт на TERMINALUS.exe');
  if (st.pinBakSha) ok(same(bakPinned, pinned), 'закреп: TERMINALUS.lnk побайтно как до apply');
  if (!bad) {
    if (fs.existsSync(STATE)) fs.renameSync(STATE, path.join(BACKUP, `state-rolled-back-${Date.now()}.json`));
    fs.rmSync(PREV, { force: true });
    // Kermach.exe удалён — бэкап иконки относится к файлу, которого нет; следующий apply сделает новый.
    if (iconLoad()) { iconRetire('exe-removed'); say('state.json иконки погашен: Kermach.exe удалён'); }
  }
  say(`ИТОГ: ${bad ? `НЕТ — не прошло ${bad}` : 'всё вернулось'}`);
  if (bad) process.exitCode = 1;
}

header();
if ((FAIL_AT || SCHTASKS) && IS_REAL) fail('T396_FAIL_AT и T396_SCHTASKS — только для проб на копии app, уберите переменные');
try {
  if (mode === 'dry') { say('dry — ничего не меняю. Будет сделано:'); for (const s of plan()) say(`  - ${s}`); }
  else if (mode === 'apply') apply();
  else if (mode === 'verify') verify();
  else if (mode === 'rollback') rollback();
  else if (mode === 'icon') iconMain(process.argv[3]);
  else { say('режим: dry | apply | verify | rollback | icon dry|apply|verify|rollback'); process.exitCode = 1; }
} catch (e) {
  say(`ОШИБКА: ${e.message}`);
  if (mode === 'icon' && ['apply', 'rollback'].includes(process.argv[3])) say('Иконка заменена не до конца. Запустите icon rollback (с теми же переменными) — он вернёт Kermach.exe из бэкапа или скажет, что мешает.');
  else if (mode === 'apply' || mode === 'rollback') say('Изменения сделаны не до конца. Запустите rollback (с теми же переменными) — он вернёт как было или скажет, что мешает.');
  process.exitCode = 1;
}
