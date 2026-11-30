// @ts-check
// Плагин «Git» (t182), чтение состояния репозитория. Только смотрит: git status, ничего не пишет, блокировок не держит.
// Одна команда: git --no-optional-locks status --porcelain=v1 -z -b -uall (ветка и файлы вместе; -uall — файлы новой папки по одному, t1242). Не git-папка, нет git — { repo: false }.
// t2148: -uall упёрлась в предел времени или вывода — повтор с -unormal (новая папка одной строкой, folded); и он не уложился — unread с веткой. Это не «нет git».
const { execTree } = require('../../main/exec-worker');

const TIMEOUT_MS = 5000;
/** Сколько файлов отдаётся окну; остальные — числом. */
const MAX_FILES = 200;
const MAX_OUT = 8 * 1024 * 1024;
/** t2148: сколько помним, что -uall в этой папке не укладывается в предел: не тратить 5 с на каждом опросе. */
const BIG_MS = 10 * 60 * 1000;
/** Папка → когда -uall не уложилась. @type {Map<string, number>} */
const BIG = new Map();

/** Почему git остановлен по нашему пределу: время или вывод; '' — другая ошибка. @param {any} err @returns {'' | 'slow' | 'big'} */
const cut = (err) => (!err ? '' : err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'big' : err.killed ? 'slow' : '');

/**
 * Разбор вывода `status --porcelain=v1 -z -b`. Чистая функция — её же гоняет проверка.
 * @param {string} out
 * @param {string} [prefix] папка проекта от корня репозитория («sub/dir/», t1673): только её файлы, пути — от неё
 * @returns {{ branch: string, detached: boolean, upstream: string, ahead: number, behind: number, files: { x: string, y: string, path: string }[], total: number }}
 */
function parse(out, prefix = '') {
  const recs = out.split('\0');
  if (recs.length && recs[recs.length - 1] === '') recs.pop();
  let branch = '';
  let detached = false;
  let upstream = '';
  let ahead = 0;
  let behind = 0;
  /** @type {{ x: string, y: string, path: string }[]} */
  const all = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (i === 0 && r.startsWith('## ')) {
      const h = r.slice(3);
      let m;
      if ((m = /^No commits yet on (.+)$/.exec(h))) branch = m[1];
      else if (/^HEAD \(no branch\)/.test(h)) { detached = true; branch = 'HEAD'; }
      else {
        m = /^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(h);
        branch = m ? m[1] : h;
        upstream = (m && m[2]) || '';
        const a = m && m[3] && /ahead (\d+)/.exec(m[3]);
        const b = m && m[3] && /behind (\d+)/.exec(m[3]);
        ahead = a ? Number(a[1]) : 0;
        behind = b ? Number(b[1]) : 0;
      }
      continue;
    }
    if (r.length < 4) continue;
    const x = r[0];
    const y = r[1];
    const p = r.slice(3);
    // t2148: -unormal называет новую папку целиком; проект может лежать внутри неё или быть ею — тогда новое всё, строка «./».
    if (prefix && x === '?' && p.endsWith('/') && prefix.startsWith(p)) all.push({ x, y, path: './' });
    else if (!prefix) all.push({ x, y, path: p });
    else if (p.startsWith(prefix) && p.length > prefix.length) all.push({ x, y, path: p.slice(prefix.length) });
    if (x === 'R' || x === 'C') i++; // следующая запись — прежнее имя
  }
  return { branch, detached, upstream, ahead, behind, files: all.slice(0, MAX_FILES), total: all.length };
}

/** Запуск в этом же потоке — когда поток запуска не передан (голый node, проверки). @type {Run} */
const here = (file, args, opts) => new Promise((resolve) => {
  // execTree, а не execFile (t1195, d36, d191): таймаут гасит дерево процессов git, а не только его самого.
  execTree(file, args, opts, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
});

/** t2055 (d823): ответ rev-parse по папке → { at, pre }; PRE_MS — сколько помним. @type {Map<string, { at: number, pre: { err: any, stdout: string } }>} */
const PRE = new Map();
const PRE_MS = 60 * 1000;

/**
 * @typedef {(file: string, args: string[], opts: object) => Promise<{ err: any, stdout: string, stderr?: string }>} Run
 * @param {string} dir папка проекта
 * @param {Run} [run] как запустить git; main.js даёт поток запуска (main\exec-worker.js, t449), чтобы окна не замирали
 * @param {{ force?: boolean }} [o] force — «Обновить»: пробовать полный список, даже если недавно не уложился
 * @returns {Promise<{ repo: false } | ({ repo: true, folded?: boolean, unread?: 'slow' | 'big' | 'git', why?: string, inside?: string, outer?: string } & ReturnType<typeof parse>)>}
 *   folded — новые папки одной строкой; unread — состояние не прочитано (slow, big — предел, git — ошибка, её текст в why), файлов нет, ветка есть
 */
async function readStatus(dir, run = here, o = {}) {
  const k = require('path').resolve(dir).toLowerCase();
  const st = (/** @type {string} */ u) => run('git', ['--no-optional-locks', '-C', dir, 'status', '--porcelain=v1', '-z', '-b', u],
    { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_OUT, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
  let folded = !o.force && Date.now() - (BIG.get(k) || 0) < BIG_MS;
  let got = await st(folded ? '-unormal' : '-uall');
  if (!folded) {
    if (cut(got.err)) { folded = true; if (BIG.size > 64) BIG.clear(); BIG.set(k, Date.now()); got = await st('-unormal'); } else BIG.delete(k);
  }
  const { err, stdout } = got;
  if (err) return readFail(dir, run, err, String(got.stderr || ''));
  const more = folded ? { folded } : {};
  // t1673 (d131): папка проекта внутри чужого репозитория. porcelain даёт пути от корня репозитория и файлы всего репозитория:
  // панель показывала чужие файлы, а щелчок по своему открывал «изменений нет» (путь от корня под -C папки проекта не находится).
  // Оставляем файлы своей папки, пути — от неё. Ветка — того репозитория, в котором папка лежит: это правда.
  // t2055 (d823): ответ rev-parse для папки не меняется, пока не сменился репозиторий: помним PRE_MS, второй git на каждом опросе (раз в 4 с) не нужен.
  const had = PRE.get(k);
  /** @type {{ err: any, stdout: string }} */
  let pre;
  if (had && Date.now() - had.at < PRE_MS) pre = had.pre;
  else {
    pre = await run('git', ['--no-optional-locks', '-C', dir, 'rev-parse', '--show-prefix', '--show-toplevel'],
      { timeout: TIMEOUT_MS, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
    if (!pre.err) { if (PRE.size > 64) PRE.clear(); PRE.set(k, { at: Date.now(), pre }); }
  }
  // Вывод: первая строка — папка от корня («sub/» или пустая), вторая — корень репозитория.
  const rows = pre.err ? [] : pre.stdout.split(/\r?\n/);
  const prefix = (rows[0] || '').trim();
  if (!prefix) return { repo: true, ...parse(stdout), ...more };
  // outer — имя папки внешнего репозитория: окно пишет «папка внутри репозитория <имя>» рядом с веткой.
  const top = (rows[1] || '').trim().replace(/[\\/]+$/, '');
  return { repo: true, ...parse(stdout, prefix), ...more, inside: prefix.replace(/\/$/, ''), outer: top.slice(Math.max(top.lastIndexOf('/'), top.lastIndexOf('\\')) + 1) };
}

/**
 * t2148: status не прочитан. Предел времени или вывода — репозиторий есть, называем ветку; другая ошибка — «нет git» только когда это сказал сам git.
 * @param {string} dir @param {Run} run @param {any} err @param {string} stderr
 * @returns {Promise<{ repo: false } | any>}
 */
async function readFail(dir, run, err, stderr) {
  // git не найден, поток остановлен — как раньше.
  if (err.code === 'ENOENT' || err.code === 'STOPPED') return { repo: false };
  let unread = /** @type {'slow' | 'big' | 'git'} */ (cut(err) || 'git');
  const q = (/** @type {string[]} */ a) => git(dir, a, run, 64 * 1024, { LC_ALL: 'C' });
  const top = await q(['rev-parse', '--show-toplevel']);
  if (top.err && !cut(top.err)) {
    // Владелец папки чужой и подобное: git есть, но читать отказался — его слова на страницу. «Нет репозитория», нет папки — нет git.
    const said = String(top.stderr || '').trim();
    if (!said || /not a git repository|cannot change to|must be run in a work tree/i.test(said)) return { repo: false };
    unread = 'git';
    stderr = said;
  }
  let branch = '';
  let detached = false;
  const b = await q(['symbolic-ref', '-q', '--short', 'HEAD']);
  if (!b.err) branch = b.stdout.trim();
  else if (b.err.code === 1) { branch = 'HEAD'; detached = true; }
  const why = unread === 'git' ? { why: (stderr.trim() || String(err.message || err)).split(/\r?\n/)[0] } : {};
  return { repo: true, branch, detached, upstream: '', ahead: 0, behind: 0, files: [], total: 0, unread, ...why };
}

// Изменения файла (t1166, ГИТ-устройство.md, раздел (а)): рабочая папка против последнего коммита, подряд по кускам.
// Двоичный — по `--numstat` (`-\t-`), CRLF/LF не изменение (`--ignore-cr-at-eol`), переименование — `-M` по обоим путям.
/** Больше этого — «Файл большой», показываются первые SHOW_LINES строк изменений. */
const BIG_BYTES = 1024 * 1024;
const BIG_LINES = 20000;
const SHOW_LINES = 2000;
/** Пустое дерево git: база сравнения в репозитории без коммитов. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const DIFF_BUF = 64 * 1024 * 1024;

/**
 * Разбор `diff --numstat -z -M`. Переименование — запись `a\td\t`, за ней старое и новое имя. Чистая функция.
 * @param {string} out
 * @returns {{ path: string, oldPath: string, add: number, del: number, binary: boolean }[]}
 */
function parseNumstat(out) {
  const recs = out.split('\0');
  /** @type {{ path: string, oldPath: string, add: number, del: number, binary: boolean }[]} */
  const res = [];
  for (let i = 0; i < recs.length; i++) {
    const m = /^\n?(-|\d+)\t(-|\d+)\t(.*)$/s.exec(recs[i]);
    if (!m) continue;
    const binary = m[1] === '-';
    let path = m[3];
    let oldPath = '';
    if (path === '') { oldPath = recs[i + 1] || ''; path = recs[i + 2] || ''; i += 2; }
    res.push({ path, oldPath, add: binary ? 0 : Number(m[1]), del: binary ? 0 : Number(m[2]), binary });
  }
  return res;
}

/**
 * @typedef {{ t: '+' | '-' | ' ', old: number, new: number, text: string, noEol?: boolean }} DiffLine
 * @typedef {{ oldStart: number, oldLines: number, newStart: number, newLines: number, head: string, lines: DiffLine[] }} Hunk
 */
/**
 * Разбор текста `git diff` одного файла. Чистая функция. Строк в кусках — не больше maxLines, остальные только считаются (truncated).
 * У строки снимается конечный \r: при `--ignore-cr-at-eol` в несменённых строках он остаётся.
 * @param {string} out
 * @param {{ maxLines?: number }} [opts]
 */
function parseDiff(out, { maxLines = Infinity } = {}) {
  const res = { isNew: false, deleted: false, renamed: false, binary: false, add: 0, del: 0, lines: 0, truncated: false,
    renameFrom: '', renameTo: '', /** @type {Hunk[]} */ hunks: [] };
  /** @type {Hunk | null} */
  let h = null;
  let o = 0;
  let n = 0;
  /** @type {DiffLine | null} */
  let last = null;
  const rows = out.split('\n');
  if (rows.length && rows[rows.length - 1] === '') rows.pop();
  for (const row of rows) {
    const hm = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(row);
    if (hm) {
      o = Number(hm[1]);
      n = Number(hm[3]);
      h = { oldStart: o, oldLines: hm[2] === undefined ? 1 : Number(hm[2]), newStart: n, newLines: hm[4] === undefined ? 1 : Number(hm[4]),
        head: hm[5].replace(/\r$/, ''), lines: [] };
      if (res.lines < maxLines) res.hunks.push(h); else res.truncated = true;
      last = null;
      continue;
    }
    if (!h) {
      if (row.startsWith('new file mode')) res.isNew = true;
      else if (row.startsWith('deleted file mode')) res.deleted = true;
      else if (row.startsWith('rename from ')) { res.renamed = true; res.renameFrom = row.slice(12); }
      else if (row.startsWith('rename to ')) res.renameTo = row.slice(10);
      else if (row.startsWith('Binary files ') || row === 'GIT binary patch') res.binary = true;
      continue;
    }
    const c = row[0];
    if (c === '\\') { if (last) last.noEol = true; continue; }
    if (c !== '+' && c !== '-' && c !== ' ') continue;
    /** @type {DiffLine} */
    const l = { t: c, old: c === '+' ? 0 : o, new: c === '-' ? 0 : n, text: row.slice(1).replace(/\r$/, '') };
    if (c !== '+') o++;
    if (c !== '-') n++;
    if (c === '+') res.add++;
    if (c === '-') res.del++;
    if (res.lines < maxLines) { h.lines.push(l); last = l; } else { res.truncated = true; last = null; }
    res.lines++;
  }
  return res;
}

const gitEnv = () => ({ ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
/** @param {string} dir @param {string[]} args @param {Run} run @param {number} [buf] @param {Record<string, string>} [env] */
const git = (dir, args, run, buf = 8 * 1024 * 1024, env = {}) => run('git', ['--no-optional-locks', '-c', 'core.quotepath=false', '-C', dir, ...args],
  { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: buf, env: { ...gitEnv(), ...env } });
/** `diff --no-index` выходит с кодом 1, когда отличия есть, — это не ошибка. @param {any} err */
const failed = (err) => !!err && err.code !== 1;

/** База сравнения: HEAD или пустое дерево, когда коммитов нет. @param {string} dir @param {Run} run */
async function baseOf(dir, run) {
  const { err } = await git(dir, ['rev-parse', '--verify', '-q', 'HEAD^{commit}'], run);
  // t2148: git не успел — базы нет: с пустым деревом все файлы вышли бы новыми.
  return cut(err) ? '' : err ? EMPTY_TREE : 'HEAD';
}

/**
 * «+N −M» всех изменений рабочей папки против последнего коммита (без неотслеживаемых: их даёт status).
 * @param {string} dir @param {Run} [run]
 */
async function readNumstat(dir, run = here) {
  const base = await baseOf(dir, run);
  if (!base) return { repo: true, error: 'slow' };
  // --relative (t1673, d131): папка проекта внутри чужого репозитория — только её файлы, пути от неё, как у readStatus.
  return withIndexCopy(dir, run, async (env) => {
    const { err, stdout } = await git(dir, ['diff', '--numstat', '-z', '-M', '--ignore-cr-at-eol', '--relative', base], run, undefined, env);
    if (cut(err)) return { repo: true, error: cut(err) };
    if (err) return { repo: false };
    return { repo: true, files: parseNumstat(stdout) };
  });
}

/**
 * t1180: diff против HEAD обновляет время файлов в индексе и переписывает .git/index даже с --no-optional-locks.
 * Считаем по копии индекса во временной папке, настоящий не трогаем. Так и опрос (readNumstat), и щелчок по файлу (diffFile, t1673 d373).
 * @template T @param {string} dir @param {Run} run @param {(env: Record<string, string>) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function withIndexCopy(dir, run, fn) {
  const path = require('path');
  const fs = require('fs');
  const os = require('os');
  const where = await git(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index'], run);
  const real = where.err ? '' : where.stdout.trim();
  let tmp = '';
  /** @type {Record<string, string>} */
  const env = {};
  if (real && fs.existsSync(real)) {
    try {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-ns-'));
      fs.copyFileSync(real, path.join(tmp, 'index'));
      env.GIT_INDEX_FILE = path.join(tmp, 'index');
    } catch { /* копия не вышла — считаем по настоящему, как раньше */ }
  }
  try {
    return await fn(env);
  } finally {
    if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* временная папка — не важно */ }
  }
}

/**
 * Изменения одного файла для вкладки «Изменения». Новый неотслеживаемый — против пустого (`--no-index`).
 * @param {string} dir папка проекта
 * @param {string} file путь от корня репозитория, через «/»
 * @param {{ oldPath?: string, all?: boolean, whole?: boolean }} [opts] oldPath — прежнее имя (R в status);
 *   all — «Показать всё» у большого; whole — «Весь файл» (все несменённые строки вокруг)
 * @param {Run} [run]
 */
async function diffFile(dir, file, opts = {}, run = here) {
  // t1673 (d430): «папка/» из status — вложенный репозиторий; сравнения по файлу у неё нет. Окно такую строку не открывает (window.js fileRow).
  if (/\/$/.test(file)) return { repo: true, path: file, error: 'folder' };
  const paths = opts.oldPath ? [opts.oldPath, file] : [file];
  const base = await baseOf(dir, run);
  if (!base) return { repo: true, path: file, error: 'slow' };
  const tracked = await git(dir, ['ls-files', '-z', '--', ...paths], run);
  if (cut(tracked.err)) return { repo: true, path: file, error: cut(tracked.err) };
  if (tracked.err) return { repo: false };
  const untracked = !tracked.stdout && !opts.oldPath;
  const diffArgs = ['-M', '--ignore-cr-at-eol', '--no-color', '--no-ext-diff', `-U${opts.whole ? 1000000 : 3}`];
  // --relative (t1673, d131): пути от папки проекта, когда она внутри чужого репозитория. С --no-index не нужен.
  const tail = untracked ? ['--no-index', '--', '/dev/null', file] : ['--relative', base, '--', ...paths];
  // d373: diff против HEAD переписывает .git/index — по копии индекса, как опрос.
  return withIndexCopy(dir, run, (env) => diffBody(dir, file, opts, run, { base, untracked, diffArgs, tail, env }));
}

/**
 * Вторая половина diffFile: сам diff по копии индекса.
 * @param {string} dir @param {string} file @param {{ oldPath?: string, all?: boolean, whole?: boolean }} opts @param {Run} run
 * @param {{ base: string, untracked: boolean, diffArgs: string[], tail: string[], env: Record<string, string> }} o
 */
async function diffBody(dir, file, opts, run, { base, untracked, diffArgs, tail, env }) {
  const path = require('path');
  const fs = require('fs');
  const num = await git(dir, ['diff', '--numstat', '-z', ...diffArgs, ...tail], run, DIFF_BUF, env);
  if (failed(num.err)) return { repo: true, path: file, error: cut(num.err) || num.err.message };
  const ns = parseNumstat(num.stdout)[0];
  let newSize = -1;
  try { newSize = (await fs.promises.stat(path.join(dir, file))).size; } catch {}
  // «./» — путь от папки проекта, а не от корня репозитория (t1673, d131)
  const old = untracked ? { err: true, stdout: '' } : await git(dir, ['cat-file', '-s', `${base}:./${opts.oldPath || file}`], run);
  const oldSize = old.err ? -1 : Number(old.stdout.trim());
  const common = { repo: true, path: file, oldPath: opts.oldPath || '', untracked, oldSize, newSize };
  if (!ns) return { ...common, binary: false, isNew: false, deleted: false, renamed: false, add: 0, del: 0, lines: 0, big: false, truncated: false, hunks: [] };
  if (ns.binary) {
    return { ...common, binary: true, isNew: untracked || oldSize < 0, deleted: newSize < 0, renamed: !!opts.oldPath,
      add: 0, del: 0, lines: 0, big: false, truncated: false, hunks: [] };
  }
  const big = Math.max(oldSize, newSize) > BIG_BYTES || ns.add + ns.del > BIG_LINES;
  const txt = await git(dir, ['diff', ...diffArgs, ...tail], run, DIFF_BUF, env);
  if (failed(txt.err)) return { ...common, error: cut(txt.err) || txt.err.message };
  const d = parseDiff(txt.stdout, { maxLines: big && !opts.all ? SHOW_LINES : Infinity });
  return { ...common, ...d, isNew: d.isNew || untracked, big };
}

// Последние коммиты (t1168, ГИТ-устройство.md, раздел (д)): только просмотр — хэш, текст, время; щелчок — файлы коммита.
/**
 * Разбор `log -z --format=%h%x1f%H%x1f%ct%x1f%s`. Чистая функция.
 * @param {string} out
 * @returns {{ short: string, hash: string, time: number, subject: string }[]}
 */
function parseLog(out) {
  return out.split('\0').map((r) => r.replace(/^\n/, '').split('\x1f')).filter((p) => p.length >= 4 && p[1])
    .map((p) => ({ short: p[0], hash: p[1], time: Number(p[2]) * 1000, subject: p.slice(3).join('\x1f') }));
}

/** Не уложился в предел — { error }, а не «коммитов нет» (t2148). @param {string} dir @param {number} [n] @param {Run} [run] */
async function readLog(dir, n = 10, run = here) {
  const { err, stdout } = await git(dir, ['log', `-${n}`, '-z', '--format=%h%x1f%H%x1f%ct%x1f%s'], run);
  if (cut(err)) return { error: cut(err) };
  return err ? [] : parseLog(stdout);
}

/**
 * Файлы одного коммита: буква и путь. Хэш — только шестнадцатеричный, иначе пусто (из окна приходит строка).
 * @param {string} dir @param {string} hash @param {Run} [run]
 * @returns {Promise<{ x: string, path: string, oldPath: string }[] | { error: string }>}
 */
async function commitFiles(dir, hash, run = here) {
  if (!/^[0-9a-f]{4,64}$/i.test(String(hash))) return [];
  const { err, stdout } = await git(dir, ['show', '--no-color', '--format=', '--name-status', '-z', '-M', hash], run);
  if (cut(err)) return { error: cut(err) };
  if (err) return [];
  const recs = stdout.replace(/^\n+/, '').split('\0');
  /** @type {{ x: string, path: string, oldPath: string }[]} */
  const res = [];
  for (let i = 0; i < recs.length; i++) {
    const x = recs[i].replace(/^\n+/, '')[0];
    if (!x) continue;
    if (x === 'R' || x === 'C') { res.push({ x, oldPath: recs[i + 1] || '', path: recs[i + 2] || '' }); i += 2; }
    else { res.push({ x, oldPath: '', path: recs[i + 1] || '' }); i++; }
  }
  return res;
}

module.exports = { cut, parse, readStatus, MAX_FILES, parseNumstat, parseDiff, readNumstat, diffFile, BIG_BYTES, BIG_LINES, SHOW_LINES, parseLog, readLog, commitFiles };
