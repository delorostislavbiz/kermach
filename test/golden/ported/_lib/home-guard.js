// t168: сверка общих настроек (~/.claude/settings.json, ~/.codex/config.toml…) «до и после» проверки.
// Раньше любая смена хеша давала НЕТ, а config.toml сам переписывает Codex Ростислава — ложное НЕТ посреди гейта.
// Теперь НЕТ — только если файл писала наша программа: процесс проверки (он же главный процесс программы) или его
// дети на Node (демон, поддельные программы). Файл поменялся, а нашей записи нет — строка «предупреждение:», не НЕТ.
//
// Как ловится запись: перехват функций fs, которые пишут, переименовывают или удаляют файл. В процессе проверки —
// require этого файла; детям — через NODE_OPTIONS --require (Electron в режиме node, как демон, его тоже выполняет).
// Каждая запись по защищённому пути — строка JSON в журнал. Сама запись не блокируется.
// Не видит: запись не из Node (настоящий codex.exe, cmd, python). Поэтому проверки с настоящими Claude и Codex
// (-real) помощник не используют — в них строгая сверка хешей.
//
// В проверке, до require main.js:
//   const guard = require(path.join(__dirname, '..', '_lib', 'home-guard.js')).start(realFiles);
// в конце:
//   guard.report(ok, lines, 'хэши … до и после одни');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV_FILES = 'TERMINALUS_GUARD_FILES';
const ENV_LOG = 'TERMINALUS_GUARD_LOG';

const norm = (p) => path.resolve(String(p)).toLowerCase();
const toPath = (p) => (Buffer.isBuffer(p) ? p.toString() : p instanceof URL ? require('url').fileURLToPath(p) : p);

/** Открытие на запись: строковый флаг не «только чтение» или числовой с битами записи. */
const writes = (flags) => (flags == null ? false : typeof flags === 'number' ? (flags & 3) !== 0 : !/^(r|rs|sr)$/.test(String(flags)));

/** Поставить перехват в этом процессе. files — пути, log — журнал. */
function install(files, log) {
  if (fs.__homeGuard) return;
  fs.__homeGuard = true;
  const set = new Set(files.map(norm));
  let inner = false;
  const hit = (call, p) => {
    if (typeof p !== 'string' && !Buffer.isBuffer(p) && !(p instanceof URL)) return;
    let n;
    try { n = norm(toPath(p)); } catch { return; }
    if (!set.has(n)) return;
    const stack = (new Error().stack || '').split('\n').slice(3, 6).map((s) => s.trim()).join(' < ');
    try { fs.appendFileSync(log, JSON.stringify({ pid: process.pid, argv: process.argv.slice(1, 3).join(' '), call, path: String(toPath(p)), stack }) + '\n'); } catch {}
  };
  const wrap = (obj, name, check) => {
    const orig = obj[name];
    if (typeof orig !== 'function') return;
    // inner: appendFileSync сам зовёт writeFileSync — одна запись, одна строка журнала.
    obj[name] = function (...a) {
      if (inner) return orig.apply(this, a);
      try { check(name, a); } catch {}
      inner = true;
      try { return orig.apply(this, a); } finally { inner = false; }
    };
  };
  const first = (name, a) => hit(name, a[0]);
  const second = (name, a) => hit(name, a[1]);
  const both = (name, a) => { hit(name, a[0]); hit(name, a[1]); };
  const open = (name, a) => { if (writes(a[1])) hit(name, a[0]); };
  const stream = (name, a) => { const o = a[1]; const f = typeof o === 'string' ? o : o && o.flags; if (f === undefined || writes(f)) hit(name, a[0]); };
  for (const [obj, sfx] of [[fs, ''], [fs, 'Sync']]) {
    for (const n of ['writeFile', 'appendFile', 'unlink', 'rm', 'truncate']) wrap(obj, n + sfx, first);
    for (const n of ['copyFile', 'cp']) wrap(obj, n + sfx, second);
    wrap(obj, 'rename' + sfx, both);
    wrap(obj, 'open' + sfx, open);
  }
  wrap(fs, 'createWriteStream', stream);
  for (const n of ['writeFile', 'appendFile', 'unlink', 'rm', 'truncate']) wrap(fs.promises, n, first);
  for (const n of ['copyFile', 'cp']) wrap(fs.promises, n, second);
  wrap(fs.promises, 'rename', both);
  wrap(fs.promises, 'open', open);
}

const sha = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); } catch { return 'нет файла'; } };

/**
 * Начать сверку: хеши до, перехват здесь и в детях. log — журнал записей (по умолчанию во временной папке).
 * @param {string[]} files
 * @param {{ log?: string, children?: boolean }} [o] children: false — не передавать перехват детям.
 */
function start(files, o = {}) {
  const log = o.log || path.join(require('os').tmpdir(), `terminalus-home-guard-${process.pid}-${Date.now()}.log`);
  try { fs.rmSync(log, { force: true }); } catch {}
  const before = files.map(sha);
  install(files, log);
  if (o.children !== false) {
    process.env[ENV_FILES] = JSON.stringify(files);
    process.env[ENV_LOG] = log;
    const req = `--require ${JSON.stringify(__filename)}`;
    if (!String(process.env.NODE_OPTIONS || '').includes(__filename)) process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} ${req}`.trim();
  }
  /** Итог: { ours: записи нашей программы, changed: какие файлы поменялись, hashes } */
  const result = () => {
    const after = files.map(sha);
    let ours = [];
    try { ours = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
    return { ours, changed: files.filter((_, i) => after[i] !== before[i]), hashes: after };
  };
  /** НЕТ — только на нашу запись; чужая смена файла — строка «предупреждение:». label — прежняя метка проверки,
   *  из неё убирается «до и после одни»: при чужой смене хеши разные, а строка «да». */
  const report = (ok, lines, label) => {
    const r = result();
    const short = r.hashes.map((x) => x.slice(0, 12)).join(', ');
    const what = String(label).replace(/\s*до и после одни\s*$/, '');
    const same = r.changed.length ? `поменялись: ${r.changed.length}` : 'до и после одни';
    ok(r.ours.length === 0, `${what}: наша программа их не писала (записей ${r.ours.length}); ${same}; после: ${short}${r.ours.length ? ' — ' + r.ours.map((e) => `${e.call} ${e.path} (pid ${e.pid}, ${e.argv}; ${e.stack})`).join(' | ') : ''}`);
    if (!r.ours.length && r.changed.length) lines.push(`предупреждение: во время прогона поменялся ${r.changed.join(', ')} — не нашей программой (записей в журнале нет), похоже, Codex или Claude Ростислава`);
    return r;
  };
  return { log, before, result, report };
}

// Ребёнок проверки: перехват из окружения.
if (process.env[ENV_FILES] && process.env[ENV_LOG] && require.main !== module) {
  try {
    install(JSON.parse(process.env[ENV_FILES]), process.env[ENV_LOG]);
    // <журнал>.who — в каких детях перехват встал (демон идёт через ShellExec: доходит ли до него окружение).
    fs.appendFileSync(process.env[ENV_LOG] + '.who', `${process.pid} ${process.argv.slice(1, 3).join(' ')}\n`);
  } catch {}
}

module.exports = { start, install, ENV_FILES, ENV_LOG };
