// A card closed from a copy of the project (bin/src/kermach.ts, roadmap close): its proofs go to the project, and its words name
// the files as they are in the project. The copy goes away one day, and its ignored files do not come with a merge.
// The files of the copy stay where they are: the agent may still need them.
const { isUtf8 } = require('node:buffer');
const fs = require('node:fs');
const path = require('node:path');
const board = require('./board.js');
const { beside, folder, leaves, outside } = require('./own-files.js');

/** More than this among the proofs of one card is a mistake (a profile of a browser, a build), not proofs. */
const MAX_FILES = 2000;
const MAX_BYTES = 1024 * 1024 * 1024;

/** The files of a folder with all folders in it; a link is not followed. @param {string} dir @param {string[]} out */
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile()) out.push(p);
    if (out.length > MAX_FILES) return;
  }
}

/** The proofs folder of the card in the copy, or '' when it is not there or a part of its path is a link. @param {string} copy @param {string[]} parts */
function ownFolder(copy, parts) {
  let at = copy;
  for (const p of parts) {
    at = path.join(at, p);
    const st = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!st || !st.isDirectory()) return '';
  }
  return at;
}

/** @param {string} from @param {string} to @returns {boolean} whether the file of the copy is to be written */
function isNewer(from, to) {
  const theirs = fs.statSync(to, { throwIfNoEntry: false });
  if (!theirs) return true;
  const own = fs.statSync(from);
  if (own.mtimeMs <= theirs.mtimeMs) return false;
  return own.size !== theirs.size || !fs.readFileSync(from).equals(fs.readFileSync(to));
}

/**
 * The list of the card with the full paths into the copy as paths from the project, as in the words of the card; null: it goes as it is,
 * there is no such path or it is not UTF-8. The one of the copy stays, and main/copy-lists.ts knows the two for one list in the merge. @param {string} file @param {string} copy
 */
function localList(file, copy) {
  const bytes = fs.readFileSync(file);
  if (!isUtf8(bytes)) return null;
  const text = bytes.toString('utf8');
  const out = localWords(text, copy);
  return out === text ? null : out;
}

/** The refusal in the language of the board: a template of board.CLOSE_SAY. @param {string} home @param {string} at */
function notInProject(home, at) {
  const key = 'close.copyAway';
  const lang = board.boardLang(home);
  let text = board.CLOSE_SAY[key];
  try {
    if (lang) text = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'translate', `${lang}.json`), 'utf8'))[key] || text;
  } catch { /* no dictionary: Russian, as closeSay of bin/src/kermach.ts */ }
  return new Error(text.replace('{at}', () => at.split(path.sep).join('/')));
}

/** Throws when a file of the project would be written elsewhere. @param {string} home @param {string} at a path from home */
function stays(home, at) {
  const away = leaves(home, at);
  if (away) throw notInProject(home, away);
}

/**
 * Through a new file beside it, so that a break does not leave a half; the time is that of the work. text stands in the place of what is in
 * the file. @param {string} from @param {string} home @param {string} at its path from home @param {string | null} [text]
 */
function put(from, home, at, text = null) {
  const to = path.join(home, at);
  stays(home, at);
  folder(home, path.dirname(at));
  stays(home, at);
  const tmp = beside(to, text === null ? { from } : text);
  try {
    const st = fs.statSync(from);
    fs.utimesSync(tmp, st.atime, st.mtime);
    fs.renameSync(tmp, to);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Brings the proofs of a card from a copy into the project: the folder .kermach/proofs/<id> to the same place, and the named files that lie
 * elsewhere in the copy into it, under their path from the copy: close looks for a path there too, so the words of the card stay true.
 * A file git wrote when the copy was made (stale) is not brought: the project has it. Of two files the newer one stays.
 * In the list of the card (checklist.md) the full paths into the copy become paths from the project.
 * An error of the disk is thrown, and so is a place that is not in the project (stays): the caller does not close the card then.
 * @param {{ copy: string, home: string, id: string, named: string[], stale: (file: string) => boolean, maxBytes?: number }} o named: full paths
 * @returns {{ many: number } | { brought: Map<string, string> }} many: too many files, or too large, nothing is written; brought: a named file and its path from the project
 */
function bring({ copy, home, id, named, stale, maxBytes = MAX_BYTES }) {
  const parts = ['.kermach', 'proofs', id];
  const own = path.join(copy, ...parts);
  const real = fs.realpathSync.native(copy);
  /** @type {string[]} */
  const files = [];
  const folder = ownFolder(copy, parts);
  if (folder) walk(folder, files);
  /** From a file of the copy to its path from the project. @type {Map<string, string>} */
  const plan = new Map(files.map((f) => [f, path.relative(copy, f)]));
  /** @type {Map<string, string>} */
  const brought = new Map();
  for (const f of named) {
    const rel = path.relative(copy, f);
    if (outside(rel) || stale(f)) continue;
    // A named path may go through a link: a file from outside of the copy is not taken, and the card is not closed without its proof.
    if (outside(path.relative(real, fs.realpathSync.native(f)))) throw new Error(`ELOOP: symbolic link, '${f}'`);
    const at = outside(path.relative(own, f)) ? path.join(...parts, rel) : rel;
    plan.set(f, at);
    brought.set(f, at.split(path.sep).join('/'));
  }
  const list = [...plan].filter(([f]) => !stale(f));
  const bytes = list.reduce((n, [f]) => n + fs.statSync(f).size, 0);
  if (list.length > MAX_FILES || bytes > maxBytes) return { many: list.length };
  // Under any case of the letters, as board.js knows the list of a card.
  const cardList = path.join(...parts, board.CHECKLIST).toLowerCase();
  // All of them before the first is written, and each once more right before it.
  for (const [, at] of list) stays(home, at);
  for (const [f, at] of list) {
    stays(home, at);
    if (isNewer(f, path.join(home, at))) put(f, home, at, at.toLowerCase() === cardList ? localList(f, copy) : null);
  }
  return { brought };
}

/** The real path of a folder; of one that is gone, by the nearest folder above it that is there. @param {string} dir @returns {string} */
function realOf(dir) {
  try {
    return fs.realpathSync.native(dir);
  } catch {
    const up = path.dirname(dir);
    return up === dir ? dir : path.join(realOf(up), path.basename(dir));
  }
}

/** One case of the letters where the disk has one. @param {string} p */
const keyOf = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);

/**
 * The files a text names; one in the copy under another spelling of its path (through a link, a short name) is given in that of copy.
 * @param {string} text @param {string} copy @param {string[]} bases @param {any} card @returns {string[]}
 */
function filesOf(text, copy, bases, card) {
  const real = realOf(copy);
  return board.proofFiles(text, bases, card).map(({ file }) => {
    if (!outside(path.relative(copy, file))) return file;
    const rel = path.relative(real, path.join(realOf(path.dirname(file)), path.basename(file)));
    return outside(rel) ? file : path.join(copy, rel);
  });
}

/**
 * What the card names as its proof, in the copy: the files of --proof without the edited code and the journals, and those of the list
 * (checklist.md) that the project does not have. @param {string} proof @param {string} copy @param {string} home @param {any} card @param {string} cwd
 */
function namedFiles(proof, copy, home, card, cwd) {
  const bases = [...new Set([copy, cwd])];
  const files = filesOf(proof, copy, bases, card).filter((f) => !board.proofNotEvidence(f, bases, card));
  let list = '';
  try { list = fs.readFileSync(path.join(copy, '.kermach', 'proofs', card.id, board.CHECKLIST), 'utf8'); } catch { /* a review has none */ }
  for (const line of list.split(/\r?\n/)) for (const f of filesOf(line.split(' — ').slice(1).join(' — '), copy, bases, card)) {
    if (!board.proofNotEvidence(f, bases, card) && !fs.existsSync(path.join(home, path.relative(copy, f)))) files.push(f);
  }
  return files;
}

/**
 * Closing from a copy: the proofs are brought, and the words of the card are given back as they are for the project. A file named from a
 * folder inside of the copy is not found by these words in the project, so its path there is added.
 * @param {{ copy: string, home: string, card: any, cwd: string, stale: (file: string) => boolean, words: { done: string, proof?: string, used?: string } }} o
 * @returns {{ many: number } | { words: { done: string, proof?: string, used?: string } }}
 */
function closeWords({ copy, home, card, cwd, stale, words }) {
  const r = bring({ copy, home, id: card.id, named: words.proof ? namedFiles(words.proof, copy, home, card, cwd) : [], stale });
  if ('many' in r) return r;
  const out = { ...words, done: localWords(words.done, copy) };
  if (words.used) out.used = localWords(words.used, copy);
  if (words.proof) {
    out.proof = localWords(words.proof, copy);
    const said = filesOf(words.proof, copy, [...new Set([copy, cwd])], card);
    const seen = new Set(board.proofFiles(out.proof, [home], card).map((f) => path.resolve(f.file).toLowerCase()));
    const lost = said.map((f) => r.brought.get(f)).filter((at) => at && !seen.has(path.resolve(home, at).toLowerCase()));
    if (lost.length) out.proof = [out.proof, ...new Set(lost)].join('; ');
  }
  return { words: out };
}

/** @param {string} s */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where a full path may begin. A network path does not count: a call to a server that is not there would hang. */
const START = process.platform === 'win32' ? /(?<![\p{L}\p{N}])[a-z]:(?=[\\/])|(?<![\\/])\/[a-z](?=[\\/])/giu : /(?<![\p{L}\p{N}_.~/-])\//gu;

/**
 * A folder a text names, as the text spells it. key: keyOf of its real path, as realOf gives it. gone: neither it nor what is in it is on the disk.
 * @typedef {{ dir: string, real: string, key: string, gone: boolean, inside: Map<string, Folder> }} Folder
 */

/** The disk may refuse to open a folder and still open one inside of it; every other error says that there is nothing there. */
const CLOSED = process.platform === 'win32' ? new Set(['EPERM', 'EACCES', 'EBUSY']) : new Set();

/** @param {string} dir @param {string} name its last name @param {Folder | null} up @returns {Folder} */
function folderAt(dir, name, up) {
  let real = up ? path.join(up.real, name) : dir;
  let gone = !!up && up.gone;
  if (!gone) {
    try {
      real = fs.realpathSync.native(dir);
    } catch (e) {
      gone = !CLOSED.has(/** @type {NodeJS.ErrnoException} */ (e).code || '');
    }
  }
  return { dir, real, key: keyOf(real), gone, inside: new Map() };
}

/** @param {Map<string, Folder>} known @param {string} name @param {() => Folder} make @returns {Folder} */
function once(known, name, make) {
  const key = keyOf(name);
  const folder = known.get(key) || make();
  known.set(key, folder);
  return folder;
}

/** One name of a path with the slash before it; there is a slash after it too. */
const NAME = process.platform === 'win32' ? /[\\/]+([^\\/]+)(?=[\\/])/y : /\/+([^/]+)(?=\/)/y;

/**
 * The paths by which the text names the folder of the copy. A project may be opened through a link: its copy is then written in the text through
 * the link, while git and the merge know the real path, or the other way round. The last name is one in all of them. The longest comes first.
 * A path may have spaces and commas in it, so nothing in the text tells where it ends: from every place where one may begin the names are followed
 * while there are such folders. Every folder is asked of the disk once, so a long list of paths costs as much as its lines and folders.
 * @param {string} text @param {string} copy @returns {string[]}
 */
function spellings(text, copy) {
  const own = path.resolve(copy);
  const real = keyOf(realOf(own));
  const last = keyOf(path.basename(own));
  /** @type {Map<string, string>} */
  const found = new Map([[keyOf(own), own]]);
  /** @type {Map<string, Folder>} */
  const roots = new Map();
  const name = new RegExp(`[\\\\/]${esc(path.basename(own))}(?=[\\\\/])`, process.platform === 'win32' ? 'giu' : 'gu');
  for (const line of text.split(/\r?\n/)) {
    let end = -1;
    for (const m of line.matchAll(name)) end = m.index;
    if (end < 0) continue;
    for (const m of line.matchAll(START)) {
      if (m.index >= end) break;
      const root = process.platform === 'win32' ? `${m[0].replace(/[/:]/, '')}:\\` : '/';
      let at = once(roots, root, () => folderAt(root, '', null));
      NAME.lastIndex = process.platform === 'win32' ? m.index + m[0].length : m.index;
      for (let n = NAME.exec(line); n; n = NAME.exec(line)) {
        const said = n[1];
        // From the start of one path to the end of another: such a name cannot be, the disk is not asked. A path with dots in the place of a
        // name is not followed: withoutFolder would not find it in the text.
        if (/^\.\.?$/.test(said) || (process.platform === 'win32' && /[:*?"<>|]/.test(said))) break;
        const up = at;
        at = once(up.inside, said, () => folderAt(path.join(up.dir, said), said, up));
        if (at.key === real && keyOf(said) === last) found.set(keyOf(at.dir), at.dir);
        // Past the folders that are there only the rest of the real path of a copy that is gone may follow.
        if (NAME.lastIndex > end || (at.gone && !real.startsWith(at.key + path.sep))) break;
      }
    }
  }
  return [...found.values()].sort((a, b) => b.length - a.length);
}

/**
 * The full paths into the copy as paths from the project: D:\copies\t1\src\a.js:2 and /d/copies/t1/src/a.js:2 are src/a.js:2, and so is
 * the path through a link that leads there. close and the merge (main/copy-lists.ts) must get the same words, whichever path of the copy they know.
 * @param {string} text @param {string} copy
 */
function localWords(text, copy) {
  return spellings(String(text), copy).reduce(withoutFolder, String(text));
}

/** @param {string} text @param {string} dir a full path */
function withoutFolder(text, dir) {
  const parts = dir.split(/[\\/]+/);
  const first = parts.shift() || '';
  // A drive letter is also written /d by Git Bash.
  const drive = /^([a-z]):$/i.exec(first);
  const head = drive ? `(?:${drive[1]}:|/${drive[1]})` : esc(first);
  const re = new RegExp(
    `(?:file:///?)?${head}[\\\\/]+${parts.map(esc).join('[\\\\/]+')}[\\\\/]+([^\\s"'\`«»<>|]*)`,
    process.platform === 'win32' ? 'giu' : 'gu',
  );
  return text.replace(re, (_all, rest) => rest.replace(/[\\/]+/g, '/'));
}

module.exports = { bring, closeWords, localWords, MAX_FILES, MAX_BYTES };
