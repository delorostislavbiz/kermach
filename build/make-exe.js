// t396: a Kermach.exe file next to TERMINALUS.exe, and shortcuts to it. There is no Windows builder: app\TERMINALUS.exe is a renamed electron.exe.
// Run: node make-exe.js dry|apply|verify|rollback (it was written as spikes\t396-rename\exe\make-exe.js; the paths below still assume that place)
//   dry      — lists the actions, changes nothing;
//   apply    — copies TERMINALUS.exe to Kermach.exe and sets the file properties (rcedit): FileDescription, ProductName = Kermach, OriginalFilename = Kermach.exe;
//              desktop: TERMINALUS.lnk is copied to the backup, a new Kermach.lnk points at Kermach.exe, then the old shortcut is removed;
//              taskbar pin: TERMINALUS.lnk is copied to the backup and re-pointed at Kermach.exe in place, keeping its file name —
//              the taskbar stores a pin by the shortcut's file name (Taskband\Favorites), so a new file in this folder would not become a pin, and a removed old one would leave an empty icon;
//   verify   — the properties of Kermach.exe and where the shortcuts point;
//   rollback — restores the shortcuts from the backup, deletes Kermach.lnk and Kermach.exe. It refuses while a process of Kermach.exe runs,
//              or while foreign shortcuts to Kermach.exe exist on the desktop and in the pin folder (for example Kermach was pinned again by hand),
//              or while Task Scheduler tasks from the \TERMINALUS\ folder exist (the "Automations" window rewrites them to the exe of its own window).
// TERMINALUS.exe is neither deleted nor changed: the daemon runs under it, the terminals are tied to it (TERMINALUS_NODE), and so are the Task Scheduler tasks.
// Paths: T396_APP (the folder with TERMINALUS.exe), T396_DESKTOP, T396_TASKBAR (the shortcut folders), T396_BACKUP. By default the real ones.
// For a copy of app the shortcut folders and the backup (T396_BACKUP) must be given explicitly — the probes do not touch the owner's shortcuts and backup. apply and rollback of the real app need T396_CONFIRM set to the Russian word for "yes".
// rcedit is the official electron/rcedit v2.0.0 release (tools\gh\rcedit-x64.exe, sha256 3e7801db…): PowerShell only reads the exe properties.
// Reliability (t396-fix): the desktop is on C:, the backup on D: — renameSync between disks gives EXDEV, so between folders only a copy with a byte comparison is used.
// state.json is written before every action, through a temporary file and a replace; next to it a spare state.prev.json with the same content.
// A shortcut is restored from the backup only if the sha256 of its copy is recorded in state.json — so the copy was verified before the original was touched.
// rollback looks at the real files and copies from the backup rather than taking it away: an interrupted rollback, run again, finishes the job.
// T396_FAIL_AT=<step> — only for probes on a copy: the process breaks off right after that step, before state.json is written.
// T396_SCHTASKS — only for probes on a copy: its own replacement of schtasks (a .js is run through node); the probes do not read the real Task Scheduler.
// t432, icon: node make-exe.js icon dry|apply|verify|rollback — embeds spikes\t432-icon\icon\kermach.ico (sha256 is checked) into a finished Kermach.exe.
//   icon apply    — a copy of Kermach.exe to the backup (<repo>\backup-t432-icon), rcedit --set-icon on a copy next to it, then Kermach.exe is replaced. Refuses while Kermach.exe runs;
//   icon rollback — Kermach.exe from the backup, byte for byte. Refuses if Kermach.exe has been recreated since (a different sha256) — it does not replace a new file with an old one;
//   icon verify   — every icon frame in the resources of Kermach.exe is byte for byte the same as in kermach.ico.
// A normal apply embeds the icon in the same action if kermach.ico is there, and a normal rollback, after deleting Kermach.exe, retires the icon state.json.
// The icon backup of a copy of app: T432_BACKUP, else the icon folder inside T396_BACKUP; with neither it refuses, the probes do not write into the real backup.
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
/** Failure probe: break the process off right after a step, as in a power cut — no finally and no state write. */
const point = (name) => { if (FAIL_AT === name) { say(`ПРОБА: обрыв после шага ${name}`); process.exit(3); } };

/** The exe properties: FileDescription, ProductName, OriginalFilename. */
const props = (f) => JSON.parse(ps(`$v = (Get-Item -LiteralPath ${q(f)}).VersionInfo; @{ d = $v.FileDescription; p = $v.ProductName; o = $v.OriginalFilename } | ConvertTo-Json -Compress`));
/** Where a shortcut points: target, working folder, icon, description, joined by "|". */
const target = (lnk) => ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)}); $l.TargetPath + '|' + $l.WorkingDirectory + '|' + $l.IconLocation + '|' + $l.Description`);
const leadsTo = (lnk, exe) => fs.existsSync(lnk) && samePath(target(lnk).split('|')[0] || '.', exe);
/** Creates a shortcut to Kermach.exe, or re-points an existing one. */
const writeLnk = (lnk) => ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)}); $l.TargetPath = ${q(NEW)}; $l.WorkingDirectory = ${q(APP)}; `
  + `$l.IconLocation = ${q(`${NEW},0`)}; $l.Description = ${q(`${NAME} — терминалы с Claude Code`)}; $l.Save()`);
/** Processes started from the file f (the list is only read): the pid and whether it is the daemon — the test is daemon\daemon.js in the command line, the legacy daemon (up to 1.0.9); the daemon of today, dist\daemon-next.cjs, does not match it. */
const running = (f) => ps(`Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq ${q(f)} } | ForEach-Object { [string]$_.ProcessId + '|' + $_.CommandLine }`)
  .split(/\r?\n/).filter(Boolean).map((l) => ({ pid: l.split('|')[0], daemon: /[\\/]daemon[\\/]daemon\.js/i.test(l) }));
/** Names of the Task Scheduler tasks in the \TERMINALUS\ folder that run the exe. null — the Scheduler did not answer. Read only (/Query). */
function tasksTo(exe) {
  const [file, argv] = SCHTASKS.endsWith('.js') ? [process.execPath, [SCHTASKS]] : [SCHTASKS || 'schtasks.exe', []];
  let out;
  try { out = execFileSync(file, [...argv, '/Query', '/TN', '\\TERMINALUS\\', '/FO', 'CSV', '/V', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) {
    return e.status === 1 ? [] : null; // code 1 — there is no \TERMINALUS\ folder
  }
  // The fields as in src\plugins\automations\schedule.js: [1] is the task name, [8] the "Task To Run" column.
  return out.split(/\r?\n/).map((l) => l.trim().replace(/^"|"$/g, '').split('","'))
    .filter((f) => f.length > 8 && /^\\TERMINALUS\\/i.test(f[1]) && f[8].toLowerCase().includes(exe.toLowerCase())).map((f) => f[1]);
}
/** All shortcuts on the desktop and in the pin folder (with subfolders) that point at the exe. One PowerShell call for all the files. */
const linksTo = (exe) => ps(`$s = New-Object -ComObject WScript.Shell; `
  + `@(Get-ChildItem -LiteralPath ${q(DESKTOP)} -Filter *.lnk -File -ErrorAction SilentlyContinue) + @(Get-ChildItem -LiteralPath ${q(TASKBAR)} -Filter *.lnk -File -Recurse -ErrorAction SilentlyContinue) `
  + `| Where-Object { $s.CreateShortcut($_.FullName).TargetPath -eq ${q(exe)} } | ForEach-Object { $_.FullName }`).split(/\r?\n/).filter(Boolean);

/** A copy with a byte comparison; the source is not touched, and it works between disks. Into the backup it goes through a temporary file and a replace in the same folder.
 *  Shortcuts put back in place (inPlace) are written over, as before: replacing a file in the pin folder is a delete and a create, and how the taskbar would take that has not been checked.
 *  A write over that is cut off does no harm: the copy in the backup is intact and a repeated rollback finishes it. */
function copyChecked(src, dst, inPlace = false) {
  const tmp = inPlace ? dst : `${dst}.t396tmp`;
  fs.copyFileSync(src, tmp);
  if (!same(src, tmp)) { if (!inPlace) fs.rmSync(tmp, { force: true }); throw new Error(`копия не совпала с исходником: ${src} → ${tmp}`); }
  if (!inPlace) fs.renameSync(tmp, dst);
  if (!same(src, dst)) throw new Error(`после замены файл не совпадает с исходником: ${dst}`);
}

/** Writes the state: a temporary file and a replace, then the same content into the spare state.prev.json. An action starts only after both writes. */
function save(st, files = [STATE, PREV]) {
  const text = JSON.stringify(st, null, 2);
  for (const f of files) { fs.writeFileSync(`${f}.tmp`, text); fs.renameSync(`${f}.tmp`, f); }
}

/** Reads the state: state.json, or state.prev.json if that is damaged. Both damaged: a refusal with no changes and what to do by hand. */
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

/** The icon frames in the exe resources: the first RT_GROUP_ICON group (14) and its RT_ICON entries (3). It reads the file and parses the PE; the exe is neither started nor held. */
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
  // The first language of the resource: type, then id, then data.
  const data = (e) => { let to = e.to; while (to & 0x80000000) to = entries(base + (to & 0x7fffffff))[0].to; return b.subarray(off(b.readUInt32LE(base + to)), off(b.readUInt32LE(base + to)) + b.readUInt32LE(base + to + 4)); };
  const type = (t) => { const e = entries(base).find((x) => x.id === t); return e ? entries(base + (e.to & 0x7fffffff)) : []; };
  const icons = new Map(type(3).map((e) => [e.id, data(e)]));
  const grp = type(14)[0];
  if (!grp) return [];
  const g = data(grp);
  return Array.from({ length: g.readUInt16LE(4) }, (_, i) => ({ size: g[6 + i * 14] || 256, bytes: icons.get(g.readUInt16LE(6 + i * 14 + 12)) || Buffer.alloc(0) }));
}
/** The frames of an .ico file: size and image bytes. */
function icoFrames(f) {
  const b = fs.readFileSync(f);
  return Array.from({ length: b.readUInt16LE(4) }, (_, i) => { const e = 6 + i * 16; return { size: b[e] || 256, bytes: b.subarray(b.readUInt32LE(e + 12), b.readUInt32LE(e + 12) + b.readUInt32LE(e + 8)) }; });
}
/** Whether the exe icon matches kermach.ico: the same number of frames, each byte for byte the same. */
function iconMatch(f) {
  const have = exeIcons(f);
  const want = icoFrames(ICO);
  const ok = have.length === want.length && want.every((w) => have.some((h) => h.size === w.size && h.bytes.equals(w.bytes)));
  return { ok, text: `кадров в ресурсе ${have.length} (${have.map((h) => h.size).join(', ')})${ok ? ', все побайтно как в kermach.ico' : ''}` };
}
/** The state of icon apply: state.json, or state.prev.json if that is damaged; neither: null. */
function iconLoad() {
  if (!ICON_BACKUP) return null;
  for (const f of [ICON_STATE, ICON_PREV]) {
    try { const st = JSON.parse(fs.readFileSync(f, 'utf8')); if (st && st.app && st.beforeSha) return st; } catch { /* try the next file */ }
  }
  return null;
}
/** Retires the icon state: state.json is renamed to an archive name, the spare one is removed. */
function iconRetire(why) {
  if (fs.existsSync(ICON_STATE)) fs.renameSync(ICON_STATE, path.join(ICON_BACKUP, `state-${why}-${Date.now()}.json`));
  fs.rmSync(ICON_PREV, { force: true });
}
/** Refuses while a process of Kermach.exe runs: Windows does not let a running exe be replaced. */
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

/** Embeds kermach.ico in Kermach.exe: backup, rcedit on a copy next to it, replace. From a normal apply it runs right after Kermach.exe is created (fromApply). */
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

/** Puts Kermach.exe back from the icon backup, byte for byte. */
function iconRollback() {
  if (IS_REAL && process.env.T396_CONFIRM !== 'да') fail('настоящий app — нужен T396_CONFIRM=да (слово Ростислава)');
  if (!ICON_BACKUP) fail('копия app — папка бэкапа иконки задаётся явно (T432_BACKUP или T396_BACKUP)');
  const st = iconLoad();
  if (!st) fail(`нет ${ICON_STATE} — icon apply не делался, уже откачен или Kermach.exe удалён обычным rollback`);
  if (!samePath(st.app, APP)) fail(`бэкап иконки от другого app: ${st.app}`);
  if (!fs.existsSync(NEW)) fail(`нет ${NEW} — откатывать нечего. Ничего не менял`);
  const now = sha(NEW);
  // No afterSha means icon apply was cut off; Kermach.exe is then the old one, or already has the icon from that same apply.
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

/** The icon line in verify. With kermach.ico and the icon state.json it is a required check; without state.json it is only information. */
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
  // app, oldSha and the paths go in the first write and never change: any version of the file will do for rollback.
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
  // The icon goes before the shortcuts: Explorer remembers a shortcut's icon the first time it shows it.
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
  // A backup copy is good only if its sha256 is recorded in the state and matches: otherwise apply never touched the original, or the copy is damaged.
  const bakOk = (f, want) => !!want && fs.existsSync(f) && sha(f) === want;
  if (st.desktopBakSha && !bakOk(bakDesktop, st.desktopBakSha)) fail(`копия ярлыка рабочего стола в бэкапе испорчена или пропала: ${bakDesktop} — ничего не менял`);
  if (st.pinBakSha && !bakOk(bakPinned, st.pinBakSha)) fail(`копия ярлыка закрепа в бэкапе испорчена или пропала: ${bakPinned} — ничего не менял`);
  const procs = fs.existsSync(NEW) ? running(NEW) : [];
  const daemon = procs.filter((p) => p.daemon).map((p) => p.pid);
  if (daemon.length) fail(`из Kermach.exe работает демон (процесс ${daemon.join(', ')}), в нём живут терминалы и агенты. Ничего не менял.\n`
    + '  Откат удалит Kermach.exe, поэтому сначала: дождитесь, пока агенты закончат, нажмите «Полная остановка» в окне «Проекты» (демон и все вкладки остановятся), потом rollback ещё раз.\n'
    + '  Или не откатывайте: Kermach.exe рабочий.');
  if (procs.length) fail(`запущены процессы из Kermach.exe: ${procs.map((p) => p.pid).join(', ')} — закройте окна программы (демон из TERMINALUS.exe не мешает). Ничего не менял`);
  // Its own shortcuts are Kermach.lnk on the desktop (deleted) and the pin, if its copy exists. Any other shortcut to Kermach.exe would be left without a target.
  const own = [desktopNew, ...(st.pinBakSha ? [pinned] : [])];
  const foreign = fs.existsSync(NEW) ? linksTo(NEW).filter((f) => !own.some((o) => samePath(o, f))) : [];
  if (foreign.length) fail(`на Kermach.exe ведут ярлыки, которые apply не делал (закреплено заново вручную?): ${foreign.join(', ')} — `
    + 'открепите их или удалите, потом rollback ещё раз. Ничего не менял');
  const tasks = fs.existsSync(NEW) ? tasksTo(NEW) : [];
  if (tasks === null) fail('Планировщик не ответил на schtasks /Query — не могу проверить, ведут ли задачи на Kermach.exe. Ничего не менял, запустите rollback ещё раз');
  if (tasks.length) fail(`на Kermach.exe ведут задачи Планировщика: ${tasks.join(', ')} — их переписало окно «Автоматизации». `
    + `Запустите ${OLD} и откройте «Автоматизации»: окно само перепишет задачи на свой exe. Закройте окна и запустите rollback ещё раз. Ничего не менял`);
  // First put the old working shortcuts back, then remove the new shortcut and Kermach.exe.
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
    // Kermach.exe is deleted, so the icon backup belongs to a file that is gone; the next apply makes a new one.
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
