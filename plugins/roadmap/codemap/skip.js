// @ts-check
// Folders left out of the code map. The list is .kermach\codemap.json of the project: { "skip": ["probes"], "keep": ["build"] }.
// skip: these folders are not in the map; keep: a person looked at them and left them in the search, so they are not proposed again.
// Paths are from the project folder. A name means that one folder, not every folder with such a name: probes does not touch src/probes.
// The program only proposes folders (candidates): the same name is a pile of probes in one project and the product itself in another,
// and a match lost in silence is worse than an extra one. What is left out is counted here, and kermach code names it in every answer.
'use strict';
const fs = require('fs');
const path = require('path');
// project-files, asked.js and index.js are loaded where they are needed: cli.js takes this file for its help and has to stay quick.

/** The list as answers and errors name it. */
const NAME = '.kermach/codemap.json';
/** A list is short: a bigger file is not a list. */
const MAX_BYTES = 256 * 1024;
/** A folder with fewer code files does not clutter the search: it is not proposed. */
const MIN_FILES = 10;
/** With so many equal files each one is compared with the first ones only: comparing all with all would grow as the square of the copies. */
const SAME_MAX = 8;
/** How many files and folders one answer looks at to count the code in the folders that had none: more is not counted to the end. */
const COUNT_MAX = 3000;

/** @typedef {{ skip: string[], keep: string[], error: string, broken: boolean, raw: Record<string, any> }} List broken: the file has no usable list at all */
/** @typedef {{ list: [string, number][], vendor: [string, number][], built: number }} LeftOut folder and its number of code files; built are single files of ready builds */

/** @param {string} root */
const fileOf = (root) => path.join(root, '.kermach', 'codemap.json');
/** Windows and macOS disks do not tell letter cases apart, and git may keep another case than the disk. @param {string} s */
const fold = (s) => (process.platform === 'linux' ? s : s.toLowerCase());
/** Is path rel the folder dir or inside it. @param {string} rel @param {string} dir */
const under = (rel, dir) => fold(`${rel}/`).startsWith(fold(`${dir}/`));

/** A folder of the list with forward slashes, without ./ and the last slash; '' means it is not a folder inside the project. @param {unknown} x */
function folder(x) {
  if (typeof x !== 'string') return '';
  const s = x.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
  // eslint-disable-next-line no-control-regex
  return /[:\u0000-\u001f]/.test(s) || s.split('/').some((p) => !p || p === '.' || p === '..') ? '' : s;
}

/** Without repeats and without folders inside other folders of the list, by name. @param {string[]} dirs */
function outer(dirs) {
  const all = [...new Map(dirs.map((d) => [fold(d), d])).values()];
  return all.filter((d) => !all.some((o) => o !== d && under(d, o))).sort();
}

/** @returns {List} */
const empty = () => ({ skip: [], keep: [], error: '', broken: false, raw: {} });
/** @param {string} why @returns {List} */
const broken = (why) => ({ ...empty(), error: `${NAME} не прочитан: ${why}`, broken: true });

/** @param {string} text @returns {List} */
function parse(text) {
  let raw;
  try { raw = JSON.parse(text.replace(/^\ufeff/, '')); } catch (e) { return broken(String(e && /** @type {any} */ (e).message || e)); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return broken('нужен объект { "skip": ["папка"] }');
  for (const k of ['skip', 'keep']) if (raw[k] !== undefined && !Array.isArray(raw[k])) return broken(`${k} — это список папок в квадратных скобках`);
  /** @type {unknown[]} */
  const bad = [];
  const take = (/** @type {unknown[]} */ list) => list.map((x) => { const d = folder(x); if (!d) bad.push(x); return d; }).filter(Boolean);
  const out = { ...empty(), skip: outer(take(raw.skip || [])), keep: outer(take(raw.keep || [])), raw };
  if (bad.length) out.error = `${NAME}: это не папка внутри проекта: ${bad.slice(0, 3).map((x) => JSON.stringify(x)).join(', ')}${bad.length > 3 ? ` и ещё ${bad.length - 3}` : ''}`;
  return out;
}

/** The file could not be read: no file means an empty list. @param {any} e @returns {List} */
const failed = (e) => (['ENOENT', 'ENOTDIR'].includes(e && e.code) ? empty() : broken(String(e && e.message || e)));
/** The list comes with the project, and a link in its place would have some other file of the computer read. @param {fs.Stats} st what lstat says */
const strange = (st) => (st.isSymbolicLink() ? 'это ссылка' : !st.isFile() ? 'это не файл' : st.size > MAX_BYTES ? `больше ${MAX_BYTES / 1024} КБ` : '');

/** Does .kermach lead out of the project: the words for it, or ''. @param {string} root @param {string} from the real path of the project @param {string} to and of its .kermach */
function outside(root, from, to) {
  const rel = path.relative(from, to);
  return rel.startsWith('..') || path.isAbsolute(rel) ? `папка ${path.dirname(fileOf(root))} ведёт за пределы проекта` : '';
}

/** The list of a project. @param {string} root @returns {List} */
function read(root) {
  try {
    const file = fileOf(root);
    const why = outside(root, fs.realpathSync(root), fs.realpathSync(path.dirname(file))) || strange(fs.lstatSync(file));
    return why ? broken(why) : parse(fs.readFileSync(file, 'utf8'));
  } catch (e) { return failed(e); }
}

/** The same for the map process: if the disk does not answer in time, it is a hungError, as for the project files. @param {string} root @returns {Promise<List>} */
async function load(root) {
  const { within, hungError, HUNG } = require('../../../dist/main/project-files');
  const file = fileOf(root);
  const p = (async () => {
    const why = outside(root, await fs.promises.realpath(root), await fs.promises.realpath(path.dirname(file))) || strange(await fs.promises.lstat(file));
    return why ? broken(why) : parse(await fs.promises.readFile(file, 'utf8'));
  })().catch(failed);
  const got = await within(p);
  if (got === HUNG) throw hungError(`файл ${file}`, p);
  return /** @type {List} */ (got);
}

/** The file to write: .kermach may be a link outward, and nothing is written outside the project, as with the map (worker.js outsideOf). @param {string} root */
function ownFile(root) {
  const file = fileOf(root);
  const why = outside(root, fs.realpathSync(root), fs.realpathSync(path.dirname(file)));
  if (why) throw new Error(why);
  return file;
}

/** Write the list: other keys of the file stay. The file is replaced whole, so the map process never reads half of it. @param {string} root @param {List} list */
function write(root, list) {
  const file = ownFile(root);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, `${JSON.stringify({ ...list.raw, skip: list.skip, keep: list.keep }, null, 2)}\n`, { flag: 'wx' });
  require('./index').moveOver(tmp, file);
}

/**
 * Change the list as it is on disk now, under a lock: two commands at once would each write its own folder over the other's.
 * @param {string} root @param {(list: List) => List} edit it may throw: the list stays as it was
 */
function change(root, edit) {
  require('./asked').locked(ownFile(root), () => {
    const list = read(root);
    if (list.error) throw new Error(list.error);
    write(root, edit(list));
  }, 'список занят');
}

/** Is the folder surely not on the disk. One that cannot be looked at (no rights) is not gone: it has to be named. @param {string} root @param {string} dir */
function gone(root, dir) {
  try { return !fs.statSync(path.join(root, dir), { throwIfNoEntry: false })?.isDirectory(); } catch { return false; }
}

/** The first link on the way to a folder inside the project; '' means there is none. @param {string} root @param {string} dir */
function linkIn(root, dir) {
  const parts = dir.split('/');
  for (let i = 1; dir && i <= parts.length; i++) {
    const rel = parts.slice(0, i).join('/');
    if (fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false })?.isSymbolicLink()) return rel;
  }
  return '';
}

/**
 * Counts the code files that lie in a folder now. A folder without code when the map was built is not followed by the map process,
 * and probes written there later would be left out in silence. The limit is common for all folders of one answer.
 * @param {string} root @param {(name: string) => boolean} isCode
 * @returns {(dir: string) => { dir: string, files: number, more?: boolean, gone?: boolean }} more: not counted to the end; gone: no such folder
 */
function counting(root, isCode) {
  const { SKIP } = require('../../../dist/main/project-files');
  let room = COUNT_MAX;
  return (dir) => {
    let files = 0;
    if (gone(root, dir)) return { dir, files, gone: true };
    const queue = [path.join(root, dir)];
    while (queue.length) {
      if (room-- <= 0) return { dir, files, more: true };
      const at = /** @type {string} */ (queue.pop());
      /** @type {fs.Dirent[]} */
      let list = [];
      try { list = fs.readdirSync(at, { withFileTypes: true }); } catch { /* no rights: the others are counted */ }
      for (const e of list) {
        if (room-- <= 0) return { dir, files, more: true };
        // Links are not followed, as in the list of the project files.
        if (e.isDirectory()) { if (!SKIP.has(e.name)) queue.push(path.join(at, e.name)); } else if (e.isFile() && isCode(e.name)) files++;
      }
    }
    return { dir, files };
  };
}

/** Which folder of the list path rel lies in; '' means none. Every file of the project is asked about, so it goes up the path and not over the list. @param {string[]} dirs */
function finder(dirs) {
  const by = new Map(dirs.map((d) => [fold(d), d]));
  return (/** @type {string} */ rel) => {
    if (!by.size) return '';
    const s = `${fold(rel)}/`;
    for (let i = s.indexOf('/'); i >= 0; i = s.indexOf('/', i + 1)) { const d = by.get(s.slice(0, i)); if (d) return d; }
    return '';
  };
}

/** What the map header says about the folders left out; the header may come from another version or from a foreign repository. @param {any} head @returns {LeftOut} */
function leftOf(head) {
  const x = head && head.leftOut || {};
  const pairs = (/** @type {any} */ l) => /** @type {[string, number][]} */ ((Array.isArray(l) ? l : []).filter((p) => Array.isArray(p) && folder(p[0]) === p[0] && Number.isSafeInteger(p[1]) && p[1] >= 0));
  return { list: pairs(x.list), vendor: pairs(x.vendor), built: Number.isSafeInteger(x.built) && x.built > 0 ? x.built : 0 };
}

/**
 * A map by the list as it is now, even when the map was built by another one (the window is closed or has not looked yet):
 * the files of a folder added to the list are dropped, and a folder taken off it is named in back: its files are not in the map yet.
 * A count of 0 is what the builder saw: the folder may have got files since then (counting).
 * @param {{ head: any, files: any[] }} map @param {string[]} skip @param {import('./index').Unparsed[]} [other] files without a parser: they go over to the folder too
 * @returns {{ files: any[], left: LeftOut, back: [string, number][] }}
 */
function apply(map, skip, other = []) {
  const was = leftOf(map.head);
  const of = finder(skip);
  /** @type {Map<string, number>} */
  const count = new Map(skip.map((d) => [d, 0]));
  const add = (/** @type {string} */ d, /** @type {number} */ n) => count.set(d, /** @type {number} */ (count.get(d)) + n);
  const files = map.files.filter((r) => { const d = of(r.file); if (d) add(d, 1); return !d; });
  for (const [dir, , n] of other) { const d = of(dir); if (d) add(d, n); }
  for (const [dir, n] of was.list) { const d = of(dir); if (d) add(d, n); }
  const vendor = was.vendor.filter(([dir, n]) => { const d = of(dir); if (d) add(d, n); return !d; });
  return { files, left: { list: [...count], vendor, built: was.built }, back: was.list.filter(([dir]) => !of(dir)) };
}

/** Folder names that usually mean probes, copies and builds. Only a proposal: a person decides. */
const KINDS = [
  { why: 'похоже на пробы', re: /^(?:spikes?|probes?|proofs?|\.kermach|scratch|sandbox|playground|experiments?|[._]?te?mp)$/i },
  { why: 'похоже на копию', re: /^(?:backups?|bak|old|copy|copies|archives?|kopie|копия|копії|копія|копии)$|^copy of |[-_. ](?:copy|backup|bak|old|kopie|копия|копія)$/i },
  { why: 'похоже на сборку', re: /^(?:dist|build|out|output|releases?|target|coverage|generated|__generated__|\.next|\.nuxt|\.output|\.svelte-kit)$/i },
];

/**
 * Folders to propose for the list: by name, and copies by content, whatever their name is: half or more of the files are the same as in another folder,
 * under the same paths. Which of the two is the copy is not known, so one line names both. A folder already in keep and folders inside another proposed one are left out.
 * @param {any[]} files map files without the folders of the list @param {string[]} keep
 * @returns {{ dir: string, files: number, why: string, twin?: string }[]} the biggest first; twin is the folder with the same files
 */
function candidates(files, keep) {
  /** @type {Map<string, number>} */
  const total = new Map();
  /** @type {Map<string, string>} */
  const named = new Map();
  /** @type {Map<string, string[]>} */
  const same = new Map();
  for (const r of files) {
    const parts = String(r.file).split('/');
    let dir = '';
    let found = false;
    for (let i = 0; i < parts.length - 1; i++) {
      dir = dir ? `${dir}/${parts[i]}` : parts[i];
      total.set(dir, (total.get(dir) || 0) + 1);
      if (found || named.has(dir)) { found = true; continue; }
      const kind = KINDS.find((k) => k.re.test(parts[i]));
      if (kind) { named.set(dir, kind.why); found = true; }
    }
    // Empty files are the same everywhere (__init__.py).
    if (r.size > 0) { const l = same.get(r.sha1); if (l) l.push(r.file); else same.set(r.sha1, [r.file]); }
  }
  /** @type {Map<string, { a: string, b: string, n: number }>} */
  const twins = new Map();
  for (const l of same.values()) {
    if (l.length < 2) continue;
    const parts = l.map((f) => f.split('/'));
    for (let i = 0; i < l.length && i < SAME_MAX; i++) {
      for (let j = i + 1; j < l.length; j++) {
        const x = parts[i]; const y = parts[j];
        let k = 0;
        while (k < x.length && k < y.length && x[x.length - 1 - k] === y[y.length - 1 - k]) k++;
        // k is 0 for another file name: equal files, not a copy of a folder. The common end of the paths may take in the original too
        // (app/js/f.js and app/app/js/f.js): it is cut until one of the folders does not hold the other file.
        let a = ''; let b = '';
        for (; k; k--) {
          a = x.slice(0, x.length - k).join('/'); b = y.slice(0, y.length - k).join('/');
          if ((a && !under(l[j], a)) || (b && !under(l[i], b))) break;
        }
        if (!k) continue;
        const key = a < b ? `${a}\n${b}` : `${b}\n${a}`;
        const t = twins.get(key);
        if (t) t.n++; else twins.set(key, { a, b, n: 1 });
      }
    }
  }
  const kept = finder(keep);
  /** @type {{ dir: string, files: number, why: string, twin?: string }[]} */
  const out = [...named].map(([dir, why]) => ({ dir, files: total.get(dir) || 0, why }));
  for (const { a, b, n } of twins.values()) {
    // A folder that holds its own twin is the original with the copy inside: only the inner one is a copy.
    const fits = [[a, b], [b, a]].filter(([d, o]) => d && !under(o, d) && n * 2 >= (total.get(d) || 0));
    if (!fits.length || (a && kept(a)) || (b && kept(b))) continue;
    // The smaller folder: more of it is a copy.
    fits.sort((x, y) => (total.get(x[0]) || 0) - (total.get(y[0]) || 0) || (x[0] < y[0] ? 1 : -1));
    const [dir, other] = fits[0];
    // A template in a thousand small folders makes thousands of pairs: they are dropped before the slower check.
    if ((total.get(dir) || 0) < MIN_FILES) continue;
    if ([a, b].some((d) => d && out.some((c) => under(d, c.dir)))) continue;
    const twin = other || 'папке проекта';
    out.push({ dir, files: total.get(dir) || 0, why: `из них ${n} такие же, как в ${twin}: возможно, одна из папок — копия`, twin });
  }
  const big = out.filter((c) => c.files >= MIN_FILES && !kept(c.dir));
  return big.filter((c) => !big.some((o) => o !== c && o.dir !== c.dir && under(c.dir, o.dir))).sort((x, y) => y.files - x.files || (x.dir < y.dir ? -1 : 1));
}

module.exports = { NAME, read, load, write, change, counting, gone, linkIn, folder, outer, under, fold, finder, leftOf, apply, candidates };
