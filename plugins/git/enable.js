// @ts-check
// The "Git" plugin, "Enable change history" (t1171, the Russian-named git design .md, section (b), stage 7). The order from the spec:
// 1) check the folder size (size-scan.js, its own thread): more than 50,000 files or 2 GB is a refusal;
// 2) without its own git, git init and a .gitignore template (only the missing lines are appended, the person's lines are not touched);
// 3) the first snapshot is the "History enabled" point (points.js). With it, auto-points.js starts setting points on the daemon's done.
// A project with its own git (answer 1a, 20.10): only the point. No init and no .gitignore, otherwise a change would appear in its git status;
// the branch, commits and the real index do not change (the snapshot goes through a temporary index).
const { execFile } = require('child_process');
// git by its full path (t1280): Windows looks for a short name in the current folder first.
const { fullGit } = require('../../dist/main/find-program');
const fs = require('fs');
const alive = require('../../dist/main/dir-alive');
const path = require('path');
const points = require('./points');
const sizeScan = require('./size-scan');
/** The name of a point in the language of the program; without the main process it is English. */
const tr = (/** @type {string} */ k, /** @type {string} */ text) => { try { return require('../../dist/main/i18n').t(k, text); } catch { return text; } };

/** The .gitignore template from the spec. */
const IGNORE = [
  'node_modules/',
  '*.mp4', '*.mov', '*.mkv', '*.avi', '*.webm',
  '*.zip', '*.7z', '*.rar', '*.tar', '*.gz', '*.iso',
  '*.sql', '*.sql.gz', '*.dump', '*.bak', '*.sqlite', '*.db',
  '*.psd', '*.ai',
  '.env', '.env.*',
  'dist/', 'build/', '.cache/',
];

/** @type {import('./points').Run} */
const here = (file, args, opts) => new Promise((resolve) => {
  execFile(...fullGit(file, args), { ...opts, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

/**
 * The .gitignore text after appending the template. A pure function. Lines that already exist (ignoring edge spaces) are not repeated.
 * @param {string} old the current text or '' @returns {string} the same text if there is nothing to append
 */
function ignoreText(old) {
  const have = new Set(old.split(/\r?\n/).map((l) => l.trim()));
  const add = IGNORE.filter((l) => !have.has(l));
  if (!add.length) return old;
  const head = old && !/\n$/.test(old) ? `${old}\n` : old;
  return `${head}${old ? '\n' : ''}# Kermach: в историю изменений не попадают\n${add.join('\n')}\n`;
}

/**
 * Whether history is on and whether there is its own git: for the menu item and the panel section.
 * @param {string} dir @param {import('./points').Run} [run]
 * @returns {Promise<{ git: boolean, enabled: boolean }>}
 */
async function state(dir, run = here) {
  // A dead network path goes through a promise with a timeout first, since existsSync would hold the windows for 21 s (t1300).
  if ((await alive.state(dir)) !== 'dir') return { git: false, enabled: false };
  const git = fs.existsSync(path.join(dir, '.git'));
  return { git, enabled: git && (await require('./auto-points').enabled(dir, run)) };
}

/** Folders where history is being enabled right now: a second click does not start a second git init. */
const busy = new Set();

/**
 * Enable history in a folder.
 * @param {string} dir @param {{ run?: import('./points').Run, scan?: typeof sizeScan.scanThread, log?: (m: string) => void }} [o]
 *   scan is for probes (no thread); by default the walk runs in its own thread
 * @returns {Promise<{ ok: true, own: boolean, n: number, files: number } | { error: string, code: 'busy' | 'big' | 'has' | 'nodir' | 'link' | 'fail', scan?: any }>}
 *   own means the project has its own git and init was not run
 */
async function enable(dir, o = {}) {
  const run = o.run || here;
  const log = o.log || (() => {});
  if (!dir || (await alive.state(dir)) !== 'dir') return { error: 'нет такой папки', code: 'nodir' };
  const key = path.resolve(dir).toLowerCase();
  if (busy.has(key)) return { error: 'история уже включается', code: 'busy' };
  busy.add(key);
  try {
    const st = await state(dir, run);
    if (st.enabled) return { error: 'история уже включена', code: 'has' };
    const s = await (o.scan || sizeScan.scanThread)(dir);
    if (!s.ok) {
      log(`история ${dir}: отказ — ${s.over === 'files' ? `файлов больше ${sizeScan.MAX_FILES}` : `больше 2 ГБ`}`);
      return { error: s.over === 'files' ? 'files' : 'bytes', code: 'big', scan: s };
    }
    if (!st.git) {
      // If .gitignore is a link (t1188), a write would go through it into a foreign file. Refuse before git init so no half-state is left.
      // A hard link (nlink > 1) is the same: writeFileSync overwrites the shared content in place.
      const f = path.join(dir, '.gitignore');
      let link = false;
      try { const l = fs.lstatSync(f); link = l.isSymbolicLink() || l.nlink > 1; } catch { /* no file */ }
      if (link) {
        log(`история ${dir}: отказ — .gitignore это ссылка, не трогаем`);
        return { error: '.gitignore в папке — ссылка на другой файл. Замените её обычным файлом и включите историю снова.', code: 'link' };
      }
      const r = await run('git', ['-C', dir, 'init', '-q'], { timeout: 60000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
      if (r.err) return { error: `git init: ${String(r.stderr || '').trim() || r.err.message || r.err}`, code: 'fail' };
      const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
      const next = ignoreText(old);
      if (next !== old) fs.writeFileSync(f, next);
    }
    const p = await points.snapshot(dir, { label: tr('git.pointOn', 'History enabled'), agent: 'Kermach', run });
    // An empty folder: the tree is empty, but the point is still needed, since auto-points uses it to see that history is on.
    const n = p.made ? /** @type {number} */ (p.n) : ((await points.list(dir, run))[0] || { n: 0 }).n;
    if (!n) return { error: 'первая точка не записана', code: 'fail' };
    log(`история ${dir}: включена${st.git ? ' (свой гит — только точки)' : ', git init'}, файлов ${s.files}, точка ${n}`);
    return { ok: true, own: st.git, n, files: s.files };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), code: 'fail' };
  } finally { busy.delete(key); }
}

module.exports = { enable, state, ignoreText, IGNORE };
