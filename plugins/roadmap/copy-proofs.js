// A card closed from a copy of the project (bin/src/kermach.ts, roadmap close): its proofs go to the project, and its words name
// the files as they are in the project. The copy goes away one day, and its ignored files do not come with a merge.
// The files of the copy stay where they are: the agent may still need them.
const { isUtf8 } = require('node:buffer');
const fs = require('node:fs');
const path = require('node:path');
const board = require('./board.js');

/** More than this among the proofs of one card is a mistake (a profile of a browser, a build), not proofs. */
const MAX_FILES = 2000;
const MAX_BYTES = 1024 * 1024 * 1024;

/** @param {string} rel a path from path.relative */
const outside = (rel) => !rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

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

/**
 * Through a file beside it, so that a break does not leave a half; the time is that of the work. text stands in the place of what is in
 * the file. @param {string} from @param {string} to @param {string | null} [text]
 */
function put(from, to, text = null) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const tmp = `${to}.${process.pid}.tmp`;
  try {
    if (text === null) fs.copyFileSync(from, tmp);
    else fs.writeFileSync(tmp, text);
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
 * An error of the disk is thrown: the caller does not close the card then.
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
  for (const [f, at] of list) {
    const to = path.join(home, at);
    if (isNewer(f, to)) put(f, to, at.toLowerCase() === cardList ? localList(f, copy) : null);
  }
  return { brought };
}

/**
 * What the card names as its proof, in the copy: the files of --proof without the edited code and the journals, and those of the list
 * (checklist.md) that the project does not have. @param {string} proof @param {string} copy @param {string} home @param {any} card @param {string} cwd
 */
function namedFiles(proof, copy, home, card, cwd) {
  const bases = [...new Set([copy, cwd])];
  const files = board.proofFiles(proof, bases, card).filter((f) => !board.proofNotEvidence(f.file, bases, card));
  let list = '';
  try { list = fs.readFileSync(path.join(copy, '.kermach', 'proofs', card.id, board.CHECKLIST), 'utf8'); } catch { /* a review has none */ }
  for (const line of list.split(/\r?\n/)) for (const f of board.proofFiles(line.split(' — ').slice(1).join(' — '), bases, card)) {
    if (!board.proofNotEvidence(f.file, bases, card) && !fs.existsSync(path.join(home, path.relative(copy, f.file)))) files.push(f);
  }
  return files.map((f) => f.file);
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
    const said = board.proofFiles(words.proof, [...new Set([copy, cwd])], card).map((f) => f.file);
    const seen = new Set(board.proofFiles(out.proof, [home], card).map((f) => path.resolve(f.file).toLowerCase()));
    const lost = said.map((f) => r.brought.get(f)).filter((at) => at && !seen.has(path.resolve(home, at).toLowerCase()));
    if (lost.length) out.proof = [out.proof, ...new Set(lost)].join('; ');
  }
  return { words: out };
}

/**
 * The full paths into the copy as paths from the project: D:\copies\t1\src\a.js:2 and /d/copies/t1/src/a.js:2 are src/a.js:2.
 * @param {string} text @param {string} copy
 */
function localWords(text, copy) {
  const esc = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = path.resolve(copy).split(/[\\/]+/);
  const first = parts.shift() || '';
  // A drive letter is also written /d by Git Bash.
  const drive = /^([a-z]):$/i.exec(first);
  const head = drive ? `(?:${drive[1]}:|/${drive[1]})` : esc(first);
  const re = new RegExp(
    `(?:file:///?)?${head}[\\\\/]+${parts.map(esc).join('[\\\\/]+')}[\\\\/]+([^\\s"'\`«»<>|]*)`,
    process.platform === 'win32' ? 'giu' : 'gu',
  );
  return String(text).replace(re, (_all, rest) => rest.replace(/[\\/]+/g, '/'));
}

module.exports = { bring, closeWords, localWords, MAX_FILES, MAX_BYTES };
