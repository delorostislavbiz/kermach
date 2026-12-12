// t168: compare the shared settings (~/.claude/settings.json, ~/.codex/config.toml…) before and after a check.
// Before, any hash change gave NO, but Codex rewrites config.toml by itself - a false NO in the middle of the gate.
// Now NO only if our app wrote the file: the check process (which is also the app's main process) or its
// Node children (the daemon, fake programs). The file changed but there is no write of ours - a "warning:" line, not NO.
//
// How a write is caught: the fs functions that write, rename or delete a file are wrapped. In the check process -
// by require of this file; in children - through NODE_OPTIONS --require (Electron in node mode, like the daemon, runs it too).
// Every write to a protected path is a JSON line in the log. The write itself is not blocked.
// It does not see: a write that is not from Node (the real codex.exe, cmd, python). So the checks with the real Claude and Codex
// (-real) do not use the helper - they compare hashes strictly.
//
// In a check, before require of main.js:
//   const guard = require(path.join(__dirname, '..', '_lib', 'home-guard.js')).start(realFiles);
// at the end:
//   guard.report(ok, lines, '<the old label, ending with the Russian "hashes same before and after">');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV_FILES = 'TERMINALUS_GUARD_FILES';
const ENV_LOG = 'TERMINALUS_GUARD_LOG';

const norm = (p) => path.resolve(String(p)).toLowerCase();
const toPath = (p) => (Buffer.isBuffer(p) ? p.toString() : p instanceof URL ? require('url').fileURLToPath(p) : p);

/** Opening for writing: a string flag that is not read-only, or a numeric one with the write bits. */
const writes = (flags) => (flags == null ? false : typeof flags === 'number' ? (flags & 3) !== 0 : !/^(r|rs|sr)$/.test(String(flags)));

/** Install the wrapper in this process. files are the paths, log is the log file. */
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
    // inner: appendFileSync itself calls writeFileSync - one write, one log line.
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
 * Start the comparison: hashes before, the wrapper here and in children. log is the write log (by default in the temp folder).
 * @param {string[]} files
 * @param {{ log?: string, children?: boolean }} [o] children: false - do not pass the wrapper to children.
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
  /** Result: { ours: writes by our app, changed: which files changed, hashes } */
  const result = () => {
    const after = files.map(sha);
    let ours = [];
    try { ours = fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
    return { ours, changed: files.filter((_, i) => after[i] !== before[i]), hashes: after };
  };
  /** NO only for a write of ours; a change by someone else is a "warning:" line. label is the check's old label;
   *  the Russian "same before and after" suffix is cut from it: after a foreign change the hashes differ, but the line says yes. */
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

// A child of the check: the wrapper comes from the environment.
if (process.env[ENV_FILES] && process.env[ENV_LOG] && require.main !== module) {
  try {
    install(JSON.parse(process.env[ENV_FILES]), process.env[ENV_LOG]);
    // <log>.who records in which children the wrapper was installed (the daemon goes through ShellExec: does the environment reach it).
    fs.appendFileSync(process.env[ENV_LOG] + '.who', `${process.pid} ${process.argv.slice(1, 3).join(' ')}\n`);
  } catch {}
}

module.exports = { start, install, ENV_FILES, ENV_LOG };
