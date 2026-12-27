// @ts-check
'use strict';
/**
 * Which check commands (check_run of a card) the person has approved on this computer. A board comes with the folder of a
 * project, from anywhere, so a command of it is only text until then. What is kept lies in the data folder of the program,
 * a file per project, and does not come with the board:
 *   check-allow/<name of the project path>.json: { project, allow: [{ pattern, at }], lines: { t1: "the command" }, kept: { t1: "2026-12-01 09:00" } }
 * allow is what the person has approved in the window; lines is the command of a card as it was when its agent started, and
 * kept is when that was: a board made anew has other cards under the same numbers, all of them made later.
 * Nothing is run here: verdict() says whether a command may be run.
 */
const fs = require('fs');
const path = require('path');
const board = require('./board.js');
const projectKey = require('./project-key.js');

const DIR = 'check-allow';
const FILE_MAX = 8 * 1024 * 1024;
/** Longer than a person would read; Windows takes 8191 signs in a command line. */
const LINE_MAX = 2000;
const ALLOW_MAX = 500;

/** The places of a pattern: the kept name, then the names a person may write it by. */
const PLACES = {
  файлы: ['файлы', 'файли', 'files', 'dateien'],
  имена: ['имена', 'імена', 'names', 'namen'],
  карточка: ['карточка', 'картка', 'card', 'karte'],
};
const FILES = '{файлы}';
const NAMES = '{имена}';
const CARD = '{карточка}';
const BRACES = /\{\p{L}[^{}]*\}/u;

/** Signs that join commands, put a value in or cannot be seen; of the spaces only the plain one. */
const SIGN = /[&|;<>%^`$]|\p{C}|[^\S ]/u;
const NAME = /^[\p{L}\p{N}_.:-]+(?:,[\p{L}\p{N}_.:-]+)*$/u;
const POSIX = process.platform !== 'win32';
/** A file without quotes: only what both shells take as it is. In quotes also spaces and the signs that are safe there. */
const BARE = /^[\p{L}\p{M}\p{N}_./\\@+[\]-]+$/u;
const QUOTED = /^[\p{L}\p{M}\p{N}_./\\@+[\]() ,='#~-]+$/u;

/** Programs that read a script: what stands after the script goes to it. */
const READERS = new Set(['node', 'deno', 'tsx', 'ts-node', 'python', 'py', 'ruby', 'perl', 'php', 'java', 'dotnet', 'bash', 'sh', 'zsh', 'cscript', 'wscript']);
/** All programs after which the next word is what they run; for the ones named here it may be any program too. */
const RUNNERS = new Set([...READERS, 'pwsh', 'powershell', 'cmd', 'npm', 'npx', 'pnpm', 'pnpx', 'yarn', 'bun', 'bunx', 'uv', 'uvx', 'vp', 'go', 'cargo']);
/** What may stand between a program and what it runs. */
const RUN_WORDS = new Set(['run', 'exec', 'dlx', 'x']);
/** Programs and scripts that check what they are given, by the whole name. */
const CHECKS = /^(?:(?:tests?|spec|e2e|lint|check|typecheck)(?:[:-][\p{L}\p{N}:_-]+)?|vitest|jest|mocha|ava|playwright|eslint|oxlint|biome|prettier|stylelint|tsc|pytest|unittest|ruff|mypy|rspec|phpunit)$/u;
const KEY = /^(?:-|\/{1,2}[a-z]+$)/i;
/** The package a script lies in, without its scope: the name says what the script does with the files after it. */
const PACKAGE = /.*node_modules[/\\](?:@[^/\\]+[/\\])?([^/\\]+)[/\\]/;
/** Keys without a value. After any other one the word may be its value: a config, a module, a folder. */
const FREE_KEYS = new Set(['--', '--test', '--run']);
/** Keys after which the name of a check stands; the short ones mean something else to a program that checks nothing. */
const NAME_KEYS = new Set(['--only', '--grep', '--testNamePattern']);
const TEST_KEYS = new Set(['-t', '-k', '-g', '-run']);
/** Keys after which the number of a card stands. The value of any other key may say what is run or from where: a folder, a module. */
const CARD_KEYS = new Set(['--agent', '--card']);

/** The answers of this module with a code: the window has the words for them. */
class CheckError extends Error {
  /** @param {string} code @param {string} [what] */
  constructor(code, what = '') {
    super(what ? `${code}: ${what}` : code);
    this.code = code;
    this.what = what;
  }
}

/**
 * @typedef {{ project: string, allow: { pattern: string, at: string }[], lines: Record<string, string>, kept: Record<string, string> }} Store
 * @typedef {{ id: string, check_run?: string, words?: boolean, created?: string, status?: string }} Card words: the command is not of the key check_run, see ofJob
 * @typedef {'none' | 'new' | 'ok' | 'changed' | 'bad' | 'broken'} St
 * @typedef {{ st: St, line: string, was?: string, why?: string, what?: string, pattern: string, later?: boolean, absent?: string }} Verdict
 */

/** @param {string} dataDir @param {string} project */
const fileOf = (dataDir, project) => path.join(dataDir, DIR, `${projectKey.nameOf(project)}.json`);
/** @param {string} dataDir @param {string} project */
const formerOf = (dataDir, project) => projectKey.formerFiles(path.join(dataDir, DIR), project);
/** The command of a card; one sign past the limit is enough to see that it is too long. @param {Card} card */
const lineOf = (card) => String(card.check_run || '').trim().slice(0, LINE_MAX + 1);
/**
 * The card as its job on credits checks it: without the key check_run the command is the one of the job, taken from the words of
 * the card. It came with the board too, so it needs the same consent. @param {Card} card @param {string} [check] the command of the job @returns {Card}
 */
const ofJob = (card, check) => (lineOf(card) || !check ? card : { id: card.id, check_run: check, words: true, created: card.created, status: card.status });
/**
 * The line kept under this number is of another card: the board was made anew, so all its cards are later than the line. The
 * date of this card alone says nothing, its agent writes into the file too; nor does a board of one card: then the person is
 * asked once more. Only of a card that nobody has started yet. @param {Store} s @param {Card} card @param {string} project
 */
function anew(s, card, project) {
  const at = s.kept[card.id];
  if (card.status !== 'в очереди' || !at || !(String(card.created || '') > at)) return false;
  const others = board.read(project).cards.filter((/** @type {Card} */ c) => c.id !== card.id);
  return others.length > 0 && others.every((/** @type {Card} */ c) => String(c.created || '') > at);
}
/** The command and what it was when the agent started. Words do not take the place of a command that has been taken out of the card. @param {Store} s @param {Card} card @param {string} project */
function seen(s, card, project) {
  const was = Object.hasOwn(s.lines, card.id) && !anew(s, card, project) ? s.lines[card.id] : undefined;
  const line = card.words && was ? '' : lineOf(card);
  return { line, was: was === undefined || (card.words && !was) ? line : was };
}

/** What one file keeps; null if there is no file. @param {string} file @param {string} [key] the project it must be of @returns {(Store & { mtime: number }) | null} */
function readFile(file, key) {
  let text, mtime;
  try {
    const st = fs.statSync(file);
    if (st.size > FILE_MAX) throw new Error(`more than ${FILE_MAX} bytes`);
    mtime = st.mtimeMs;
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (/** @type {any} */ (e).code === 'ENOENT') return null;
    throw new CheckError('broken', `${file}: ${/** @type {any} */ (e).message}`);
  }
  let s;
  try { s = JSON.parse(text); } catch { throw new CheckError('broken', file); }
  const good = s && (!key || s.project === key) && Array.isArray(s.allow) && s.allow.every((/** @type {any} */ a) => a && typeof a.pattern === 'string')
    && s.lines && typeof s.lines === 'object' && !Array.isArray(s.lines) && Object.values(s.lines).every((l) => typeof l === 'string');
  if (!good) throw new CheckError('broken', file);
  // Files of an earlier version have no dates.
  const kept = Object.fromEntries(Object.entries(s.kept || {}).filter(([, at]) => typeof at === 'string'));
  return { ...s, kept, mtime };
}

/** Keeps the line of a card. @param {Store} s @param {string} id @param {string} line @param {string} [at] since when */
function keep(s, id, line, at) {
  s.lines[id] = line;
  if (at) s.kept[id] = at; else delete s.kept[id];
}

/** All that is kept for the project, under its former names too: what the person has approved counts together, of two commands of a card the later one. @param {string} dataDir @param {string} project @returns {Store} */
function read(dataDir, project) {
  const key = projectKey.keyOf(project);
  const all = [...formerOf(dataDir, project).map((f) => readFile(f)), readFile(fileOf(dataDir, project), key)];
  /** @type {Store} */
  const out = { project: key, allow: [], lines: {}, kept: {} };
  for (const s of all.filter((x) => x !== null).sort((a, b) => a.mtime - b.mtime)) {
    for (const a of s.allow) if (!out.allow.some((x) => x.pattern === a.pattern)) out.allow.push(a);
    for (const [id, line] of Object.entries(s.lines)) keep(out, id, line, s.kept[id]);
  }
  return out;
}

/** A whole text in place of a file of the data folder. @param {string} file @param {string} text */
function replace(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, text, 'utf8');
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, file); return; } catch (e) {
        // An antivirus or an indexer holds the file for a moment.
        if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(String(/** @type {any} */ (e).code))) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      }
    }
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* it was not made */ }
    throw new CheckError('unsaved', `${file}: ${/** @type {any} */ (e).message}`);
  }
}
/** s is what read() has given, with the change: the former files are in it, and what was taken back must not return from them. @param {string} dataDir @param {string} project @param {Store} s */
function write(dataDir, project, s) {
  const former = formerOf(dataDir, project);
  replace(fileOf(dataDir, project), `${JSON.stringify(s, null, 1)}\n`);
  try { projectKey.drop(former); } catch (e) { throw new CheckError('unsaved', /** @type {any} */ (e).message); }
}

/**
 * The words of a command or a pattern: divided by spaces outside of double quotes, each word as it is written.
 * @param {string} line @returns {string[]}
 */
function words(line) {
  if (line.length > LINE_MAX) throw new CheckError('long');
  const sign = SIGN.exec(line);
  if (sign) throw new CheckError('sign', /[!-~]/.test(sign[0]) ? sign[0] : `U+${(sign[0].codePointAt(0) || 0).toString(16).toUpperCase().padStart(4, '0')}`);
  // \" ends the quotes for one program and not for another.
  if (line.includes('\\"') || (line.split('"').length - 1) % 2) throw new CheckError('quote');
  return line.match(/(?:"[^"]*"|[^ "])+/g) || [];
}

/** The words of a command: a place belongs to a pattern, in a command it is an error. @param {string} line */
function commandWords(line) {
  const ws = words(line);
  const place = ws.find((w) => BRACES.test(w));
  if (place) throw new CheckError('place', place);
  return ws;
}

/** The words of a pattern, its places under their kept names. @param {string} pattern */
function patternWords(pattern) {
  const ws = words(pattern).map((w) => {
    if (!BRACES.test(w)) return w;
    const name = Object.entries(PLACES).find(([, all]) => all.some((n) => `{${n}}` === w.toLowerCase()));
    if (!name) throw new CheckError('place', w);
    return `{${name[0]}}`;
  });
  if (!ws.length) throw new CheckError('empty');
  if ([FILES, NAMES, CARD].includes(/** @type {string} */ (ws[0]))) throw new CheckError('program');
  // One group of files: with two the same command would fit in more ways than one.
  if (ws.filter((w) => w === FILES).length > 1) throw new CheckError('place', FILES);
  return ws;
}

/**
 * Whether the word is a file of the project, by a path from its folder. The file must be there: a word that is not a file
 * is a script, a package or an image to one program or another.
 * @param {string} project @param {string} word @param {boolean} [soon] a file that is not there yet will do
 */
function isFile(project, word, soon = false) {
  const quoted = /^"[^"]+"$/.test(word);
  const name = quoted ? word.slice(1, -1) : word;
  if (!(quoted ? QUOTED : BARE).test(name) || /^[-@~/\\ ]|[/\\ ]$/.test(name)) return false;
  if (POSIX && name.includes('\\')) return false;
  // Windows drops dots and spaces at the end of a name, so ".." and the name of a file can be written in more ways than one.
  if (name.split(/[/\\]/).some((p) => p !== '.' && /[. ]$/.test(p))) return false;
  const full = path.join(project, name);
  try {
    if (!fs.statSync(full).isFile()) return false;
    // The links on the way are followed: the file itself must be in the project.
    const rel = path.relative(fs.realpathSync.native(project), fs.realpathSync.native(full));
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  } catch (e) { return soon && /** @type {any} */ (e).code === 'ENOENT'; }
}
/** @param {string} word */
const isName = (word) => NAME.test(word) && /[\p{L}\p{N}]/u.test(word) && !word.split(',').some((n) => n.startsWith('-'));

/** What of the pattern stands at each word of the command; null if there are too many words or too few. @param {string[]} ws @param {string[]} pattern */
function laid(ws, pattern) {
  const at = pattern.indexOf(FILES);
  const extra = ws.length - pattern.length;
  if (at < 0 ? extra !== 0 : extra < 0) return null;
  return ws.map((_w, i) => (at < 0 || i < at ? pattern[i] : i <= at + extra ? FILES : pattern[i - extra]));
}

/** @param {string} project @param {string} id @param {string[]} ws @param {string[]} pattern @param {boolean} [soon] */
function fits(project, id, ws, pattern, soon) {
  const by = laid(ws, pattern);
  return !!by && ws.every((w, i) => {
    const p = by[i];
    if (p === FILES) return isFile(project, w, soon);
    if (p === NAMES) return isName(w);
    return p === CARD ? w === id : w === p;
  });
}

/** The first file at the place for files that is not there yet; '' if the command does not fit the pattern for another reason too. @param {string} project @param {string} id @param {string[]} ws @param {string[]} pattern */
function absentFile(project, id, ws, pattern) {
  if (!fits(project, id, ws, pattern, true)) return '';
  const by = laid(ws, pattern) || [];
  return (ws.find((w, i) => by[i] === FILES && !isFile(project, w)) || '').replace(/"/g, '');
}

/** The program a word names, without its folder and ending. @param {string} word */
const programOf = (word) => word.toLowerCase().replace(/"/g, '').replace(/^.*[/\\]/, '').replace(/\.(?:exe|cmd)$/, '').replace(/^python[\d.]+$/, 'python');

/** Whether the word may be the value of the key before it. @param {string[]} ws @param {number} i */
const isValue = (ws, i) => { const key = ws[i - 1] || ''; return KEY.test(key) && !FREE_KEYS.has(key) && !key.includes('='); };

/**
 * For every word of a command, whether only things to check stand there: after a known check, or after the script of the
 * project that a known program reads. What any other program does with a word is not known, it may run it, so the word
 * belongs to the command. In doubt it does: a pattern with a word too many only asks the person once more.
 * @param {string} project @param {string} id @param {string[]} ws @returns {boolean[]}
 */
function checked(project, id, ws) {
  /** run: the next word is what is run; open: things to check; shut: nobody knows. @type {'run' | 'open' | 'shut'} */
  let at = 'run';
  let runner = '';
  /** The script gets what stands after it; one of a package that is no check may run it. @param {string} w */
  const reads = (w) => { const [, name] = PACKAGE.exec(w) || []; return READERS.has(runner) && (!name || CHECKS.test(name)); };
  return ws.map((w, i) => {
    const here = at === 'open';
    if (at === 'shut') return false;
    if (KEY.test(w)) { if (w === '--test' && runner === 'node') at = 'open'; return here; }
    // "python -m" names what is run, the value of another key says nothing of the next word.
    if (isValue(ws, i) && !(ws[i - 1] === '-m' && /^py/.test(runner))) return here;
    const program = programOf(w);
    if (RUNNERS.has(program)) { at = 'run'; runner = program; }
    else if (CHECKS.test(program)) at = 'open';
    else if (!(i && RUN_WORDS.has(program))) at = (here && w === id) || ((here || reads(w)) && isFile(project, w)) ? 'open' : 'shut';
    return here;
  });
}

/** The pattern offered to the person: what is likely to change from card to card, the rest word by word. @param {string} project @param {string} id @param {string[]} ws */
function suggest(project, id, ws) {
  /** @type {string[]} */
  const out = [];
  const open = checked(project, id, ws);
  let files = false;
  ws.forEach((w, i) => {
    const prev = ws[i - 1] || '';
    const named = open[i] && (NAME_KEYS.has(prev) || TEST_KEYS.has(prev) || (i === 2 && ws[0] === 'cargo'));
    if (w === id && (named || CARD_KEYS.has(prev) || (open[i] && !isValue(ws, i)))) out.push(CARD);
    else if (i && named && isName(w)) out.push(NAMES);
    else if (open[i] && !isValue(ws, i) && isFile(project, w) && (/\.[\p{L}\p{N}]+"?$/u.test(w) || /[/\\]/.test(w))) {
      if (!files) out.push(FILES);
      else if (out.at(-1) !== FILES) out.push(w);
      files = true;
    } else out.push(w);
  });
  return fits(project, id, ws, out) ? out.join(' ') : ws.join(' ');
}

/**
 * Whether the check command of this card may be run now: only when st is "ok". The card is given as it is on the disk now.
 * none: there is no command; new: it is not approved; changed: it is not the one the agent started with (was);
 * bad: such a command is never run (why, what); broken: the approvals cannot be read (what).
 * later: it is new only because a file it names (absent) is not there yet.
 * @param {string} dataDir @param {string} project @param {Card} card @param {string} [root] where its files lie, if in a copy of the project @returns {Verdict}
 */
function verdict(dataDir, project, card, root = project) {
  /** @type {Store} */
  let s;
  try { s = read(dataDir, project); } catch (e) {
    const line = lineOf(card);
    return line ? { st: 'broken', line, what: /** @type {CheckError} */ (e).what, pattern: '' } : { st: 'none', line, pattern: '' };
  }
  const { line, was } = seen(s, card, project);
  const changed = was === line ? null : { st: /** @type {const} */ ('changed'), was };
  if (!line) return { st: 'none', line, pattern: '', ...changed };
  /** @type {string[]} */
  let ws;
  try { ws = commandWords(line); } catch (e) {
    const { code, what } = /** @type {CheckError} */ (e);
    return { st: 'bad', line, pattern: '', why: code, what, ...changed };
  }
  const find = (/** @type {boolean} */ soon) => s.allow.find((a) => { try { return fits(root, card.id, ws, patternWords(a.pattern), soon); } catch { return false; } });
  const found = find(false);
  if (found) return { st: 'ok', line, pattern: found.pattern, ...changed };
  const later = find(true);
  return { st: 'new', line, pattern: suggest(root, card.id, ws), ...(later ? { later: true, absent: absentFile(root, card.id, ws, patternWords(later.pattern)) } : {}), ...changed };
}

/** The command of the card, or that it has none, is kept from the start of its agent. @param {string} dataDir @param {string} project @param {string} id */
function keeps(dataDir, project, id) {
  try { return Object.hasOwn(read(dataDir, project).lines, id); } catch { return false; }
}

/**
 * The person approves a pattern for the command he sees; it also becomes the command of the card. A CheckError says why not.
 * @param {string} dataDir @param {string} project @param {Card} card @param {{ line: string, pattern: string, at: string }} o @param {string} [root] as in verdict()
 */
function approve(dataDir, project, card, o, root = project) {
  const s = read(dataDir, project);
  const { line } = seen(s, card, project);
  if (o.line !== line) throw new CheckError('moved');
  if (line) {
    const ws = commandWords(line);
    const p = patternWords(o.pattern);
    if (!fits(root, card.id, ws, p)) {
      const file = absentFile(root, card.id, ws, p);
      throw file ? new CheckError('absent', file) : new CheckError('other');
    }
    const pattern = p.join(' ');
    if (!s.allow.some((a) => a.pattern === pattern)) {
      if (s.allow.length >= ALLOW_MAX) throw new CheckError('many', String(ALLOW_MAX));
      s.allow.push({ pattern, at: o.at });
    }
  }
  // The line kept is the one of the key: the words of a card are not in it.
  if (Object.hasOwn(s.lines, card.id) && !anew(s, card, project)) s.lines[card.id] = card.words ? '' : line;
  write(dataDir, project, s);
}

/** The person has written another command into the card in the window: it is the one of the card from now on, and still needs the consent. @param {string} dataDir @param {string} project @param {Card} card */
function rewritten(dataDir, project, card) {
  const s = read(dataDir, project);
  if (!Object.hasOwn(s.lines, card.id) || s.lines[card.id] === lineOf(card)) return;
  s.lines[card.id] = lineOf(card);
  write(dataDir, project, s);
}

/** The person takes back every pattern the command of the card goes by. @param {string} dataDir @param {string} project @param {Card} card @param {string} [root] as in verdict() */
function forget(dataDir, project, card, root = project) {
  const s = read(dataDir, project);
  const ws = commandWords(lineOf(card));
  s.allow = s.allow.filter((a) => { try { return !fits(root, card.id, ws, patternWords(a.pattern)); } catch { return true; } });
  write(dataDir, project, s);
}

/**
 * The agents of these cards are about to start: their commands are kept, an empty one too, so that a command the agent
 * writes is seen. A command that is kept already stays: only the person replaces it, or a new card with the number of the old one. A card with a command does not start
 * without this (CheckError); one without a command does, and the error comes back in the answer.
 * undo is for a tab that did not open.
 * @param {string} dataDir @param {string} project @param {Card[]} cards @returns {{ error: string, undo: () => void }}
 */
function remember(dataDir, project, cards) {
  /** What was kept under these numbers before, if anything. @type {Map<string, { line: string, at: string } | null>} */
  const mine = new Map();
  try {
    const s = read(dataDir, project);
    for (const c of cards) {
      const had = Object.hasOwn(s.lines, c.id);
      if (had && !anew(s, c, project)) continue;
      mine.set(c.id, had ? { line: s.lines[c.id] || '', at: s.kept[c.id] || '' } : null);
      keep(s, c.id, lineOf(c), board.stamp());
    }
    if (mine.size) write(dataDir, project, s);
  } catch (e) {
    if (cards.some(lineOf)) throw e;
    return { error: String(/** @type {any} */ (e).message), undo: () => {} };
  }
  return {
    error: '',
    undo: () => {
      if (!mine.size) return;
      try {
        const s = read(dataDir, project);
        for (const [id, had] of mine) { if (had) keep(s, id, had.line, had.at); else { delete s.lines[id]; delete s.kept[id]; } }
        write(dataDir, project, s);
      } catch { /* the line stays: the person will be asked once more than needed */ }
    },
  };
}

module.exports = { verdict, keeps, ofJob, approve, rewritten, forget, remember, projectKey: projectKey.keyOf, replace, CheckError };
