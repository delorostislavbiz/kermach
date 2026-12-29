// kermach-transcript: declares the texts of plugins/translate/uk.json that the recorded dictionary has not.
//
//   node test/transcripts/declare-texts.cjs D-0xx
//       rewrites the entries of that id for the answer of settings:dict (session settings, step language-uk) in
//       divergences.json: "insert" for the new keys, "change" for a key that is gone or has another text (replay.cjs). What
//       the other ids declare stays as it is, so run it again after each change of the dictionary, with the id of the change
//       that is open. Then it names the keys that the row of that id in docs/divergence-register.md does not have: write them
//       there by hand, in backticks, each or as a family (`roadmap.grp.*`), with what a person sees. The entries are laid
//       out as `vp check --fix` does it. If the keys of another id stand on the ones of this id, it says which id to take.
//   test/unit/transcripts-dictionary.test.mts is red until both are done; it needs no run of the app.
//
// It writes a declaration, not a decision: whether the new texts are right is for the reader of the change.
'use strict';
const fs = require('fs');
const path = require('path');
const { adjusted, fileValue } = require('./replay.cjs');

const FILE = path.join(__dirname, 'divergences.json');
const REGISTER = path.join(__dirname, '..', '..', 'docs', 'divergence-register.md');
/** The only answer of the baselines with a dictionary in it. */
const AT = { session: 'settings', launch: 0, step: 'language-uk', win: 'projects', ch: 'settings:dict' };
const FIELD = 'dict';
/** The width of a line in the formatter's settings (vite.config.ts). */
const WIDTH = 120;

/** @typedef {Record<string, string | string[]>} Dict */
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/** Whether an entry is one of this file: of that id, about the texts of that answer. @param {any} d @param {string} id */
const isMine = (d, id) =>
  d.id === id && !!(d.insert || d.change) && Object.entries(AT).every(([name, value]) => d[name] === value);

/**
 * The entries that make the dictionary `old` the dictionary `now`, in its order.
 * @param {string} id @param {Dict} old @param {Dict} now @returns {any[]}
 */
function entriesOf(id, old, now) {
  const stay = (/** @type {Dict} */ a, /** @type {Dict} */ b) => Object.keys(a).filter((k) => Object.hasOwn(b, k));
  if (!same(stay(old, now), stay(now, old)))
    throw new Error('the keys that were there stand in another order now: put them back, only the text may change');
  /** @type {Record<string, { from: unknown, to: unknown }>} */
  const keys = {};
  for (const [k, from] of Object.entries(old)) {
    const to = Object.hasOwn(now, k) ? now[k] : null;
    if (!same(from, to)) keys[k] = { from, to };
  }
  const out = Object.keys(keys).length ? [{ id, ...AT, change: { field: FIELD, keys } }] : [];
  let after = '';
  /** @type {any} */
  let run = null;
  for (const [k, text] of Object.entries(now)) {
    if (Object.hasOwn(old, k)) {
      after = k;
      run = null;
      continue;
    }
    if (!after) throw new Error(`the first key of the dictionary is new (${k}): put it after one that was there`);
    if (!run) out.push((run = { id, ...AT, insert: { field: FIELD, after, keys: {} } }));
    run.insert.keys[k] = text;
  }
  return out;
}

/**
 * A value as the formatter writes it: an object in lines, a list of texts on one line if it fits there with the comma.
 * A sign two columns wide (⏳, 中) is counted here as one: a list with it at the very edge needs `vp check --fix`.
 * @param {any} value @param {string} indent of its line @param {number} taken the signs of the line beside the value
 * @returns {string}
 */
function written(value, indent, taken) {
  if (!value || typeof value !== 'object') return JSON.stringify(value);
  const list = Array.isArray(value);
  const line = list && `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
  if (line && value.every((v) => typeof v === 'string') && taken + line.length <= WIDTH) return line;
  const inner = `${indent}  `;
  const rows = Object.entries(value).map(([k, v], i, all) => {
    const head = `${inner}${list ? '' : `${JSON.stringify(k)}: `}`;
    return head + written(v, inner, head.length + (i < all.length - 1 ? 1 : 0));
  });
  const [open, close] = list ? '[]' : '{}';
  return rows.length ? `${open}\n${rows.join(',\n')}\n${indent}${close}` : `${open}${close}`;
}

/** The entries of divergences.json as they stand there: each from `  {` to `  }`. @param {string} text @returns {string[]} */
function blocksOf(text) {
  const blocks = text.match(/^ {2}\{\n[\s\S]*?^ {2}\}(?=,?$)/gm) || [];
  if (blocks.length !== JSON.parse(text).length)
    throw new Error('divergences.json is not formatted: run vp check --fix');
  return blocks;
}
const blockOf = (/** @type {any} */ entry) => `  ${written(entry, '  ', 0)}`;

/**
 * The text of divergences.json without the entries of that id, and with these at its end. The rest is not formatted again.
 * @param {string} text @param {string} id @param {any[]} entries
 */
function rewritten(text, id, entries) {
  const kept = blocksOf(text).filter((b) => !isMine(JSON.parse(b), id));
  return `[\n${[...kept, ...entries.map(blockOf)].join(',\n')}\n]\n`;
}

/**
 * The recorded dictionary with what every other id declares. An id on whose keys a later id stands is refused: without its
 * entries the later ones have no place.
 * @param {string} id @param {any[]} all the entries of divergences.json @returns {Dict}
 */
function declaredBy(id, all) {
  const mine = all.filter((d) => isMine(d, id));
  const others = all.filter((d) => !isMine(d, id));
  const added = new Set(mine.flatMap((d) => Object.keys(d.insert?.keys || {})));
  const touched = new Set([...added, ...mine.flatMap((d) => Object.keys(d.change?.keys || {}))]);
  for (const d of others.filter((o) => isMine(o, o.id))) {
    const key =
      d.insert && added.has(d.insert.after)
        ? d.insert.after
        : Object.keys(d.change?.keys || {}).find((k) => touched.has(k));
    if (key)
      throw new Error(
        `the entries of ${d.id} stand on ${key}, a key that ${id} declares, so ${id} cannot be written again under them: ` +
          `run it with ${d.id}, which takes what is new`,
      );
  }
  return dictWith(others);
}

/** The recorded dictionary with these entries. @param {any[]} entries @returns {Dict} */
function dictWith(entries) {
  const records = fs
    .readFileSync(path.join(__dirname, 'main', `${AT.session}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  return adjusted(AT.session, records, undefined, entries).find(
    (/** @type {any} */ r) => r.ch === AT.ch && r.answer?.lang === 'uk',
  ).answer[FIELD];
}

/**
 * Whether divergences.json has these entries of that id, and in a place where they do give the dictionary `now`.
 * @param {string} text @param {string} id @param {any[]} entries @param {Dict} now
 */
function isDeclared(text, id, entries, now) {
  const mine = blocksOf(text).filter((b) => isMine(JSON.parse(b), id));
  if (!same(mine, entries.map(blockOf))) return false;
  try {
    return same(dictWith(JSON.parse(text)), now);
  } catch {
    // An entry before the one it stands on: replay.cjs refuses it.
    return false;
  }
}

/**
 * What makes `now` the dictionary declared under that id: the entries of the id, and the text of divergences.json with them.
 * They go to its end, after all they may stand on; a file that says the same already stays as it is.
 * @param {string} text @param {string} id @param {Dict} now @returns {{ text: string, entries: any[] }}
 */
function declaring(text, id, now) {
  const entries = entriesOf(id, declaredBy(id, JSON.parse(text)), now);
  return { text: isDeclared(text, id, entries, now) ? text : rewritten(text, id, entries), entries };
}

/** The keys which the entries of an id have and its row of the register does not name. @param {string} id @returns {string[]} */
function unnamed(id) {
  const row =
    fs
      .readFileSync(REGISTER, 'utf8')
      .split('\n')
      .find((l) => l.startsWith(`| ${id} |`)) || '';
  // A family of keys: `a.b.*`, or `a.b*` when they begin alike.
  const names = [...row.matchAll(/`([\w.-]+)(\*)?`/g)].map((m) => ({ name: m[1], family: !!m[2] }));
  return JSON.parse(fs.readFileSync(FILE, 'utf8'))
    .filter((/** @type {any} */ d) => d.id === id && (d.insert || d.change))
    .flatMap((/** @type {any} */ d) => Object.keys((d.insert || d.change).keys))
    .filter((/** @type {string} */ k) => !names.some((n) => (n.family ? k.startsWith(n.name) : k === n.name)));
}

module.exports = { declaredBy, declaring, entriesOf, rewritten, unnamed };

if (require.main === module) {
  const id = process.argv[2] || '';
  if (!/^D-\d{3}$/.test(id) || process.argv.length > 3) {
    console.error('usage: node test/transcripts/declare-texts.cjs D-0xx');
    process.exit(2);
  }
  const text = fs.readFileSync(FILE, 'utf8');
  let next = text;
  /** @type {any[]} */
  let entries = [];
  try {
    ({ text: next, entries } = declaring(text, id, fileValue('plugins/translate/uk.json')));
  } catch (e) {
    // Each of them says what to do; divergences.json is as it was.
    console.error(`${id}: ${/** @type {Error} */ (e).message}`);
    process.exit(1);
  }
  if (next !== text) fs.writeFileSync(FILE, next);
  const count = (/** @type {string} */ form) =>
    entries.reduce((n, d) => n + Object.keys(d[form]?.keys || {}).length, 0);
  console.log(
    `${id}: ${count('insert')} new keys, ${count('change')} gone or changed${next === text ? ' (as before)' : ''}`,
  );
  const left = unnamed(id);
  if (left.length) console.log(`name them in the row ${id} of docs/divergence-register.md:\n  ${left.join('\n  ')}`);
}
