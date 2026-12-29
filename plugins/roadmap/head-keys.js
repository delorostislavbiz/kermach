// @ts-check
// Roadmap: the optional header keys of a card whose value has a form: one table, and how a value of each form is read and
// written. A key added to CARD_KEYS is at once a field of a read card, is written by board.create and board.update in the words
// of the board language, is translated by a change of the board language, and gives a remark when its word is wrong.
// Its words must be in WORDS of board.js; without the key a card has an empty field and nothing else changes.
// board.js requires this file, so its functions come here as an argument, not by require.

/** Who decides that the work of a card is right. */
const CHECK_BY = ['программа', 'проверяющий', 'человек'];
/** How soon the card is needed and how hard it is. */
const PRIORITY = ['высокая', 'обычная', 'низкая'];
const COMPLEXITY = ['простая', 'сложная'];
const YES_NO = ['да', 'нет'];

/**
 * A number of a condition of the goal, as goal.js reads it: "c3", the letter may be a capital or the Cyrillic one. '' is not one.
 * @param {string} v
 */
function conditionId(v) {
  const m = /^[cс](\d{1,6})$/i.exec(v);
  return m ? `c${Number(m[1])}` : '';
}

/**
 * Does a card say how it is checked: by a command, or why a command cannot check it? The first word of CHECK_BY, the
 * program, promises a command, so a reason beside it is not one.
 * @param {{ check_run: string, check_by: string, check_by_why: string }} card
 */
const saysCheck = (card) => !!card.check_run || (!!card.check_by && card.check_by !== CHECK_BY[0] && /[^\s—–-]/.test(card.check_by_why));

/**
 * line: one line of text as it is. yes: true or false in the program, "yes" in the file. word: a word of the list `of`; with
 * `why`, a reason may follow the word after a dash, and it goes to the field of that name; with `reasonKey`, the reason is
 * required and stands in the key of that name. list: items through commas, in brackets or not; an item is a word of `of`, when
 * there is one, or what `item` makes of it ('' when it is not right); `numbered` is the letter of the numbers that such a
 * list holds, for the remark, otherwise the remark names the words of `of`.
 * @typedef {{ form: 'line' } | { form: 'yes' } | { form: 'word', of: string[], why?: string, reasonKey?: string }
 *   | { form: 'list', of?: string[], item?: (v: string) => string, numbered?: string }} HeadKey
 */
/** @type {Record<string, HeadKey>} */
const CARD_KEYS = {
  // The command that checks the card. It is only text here: reading a board runs nothing.
  check_run: { form: 'line' },
  check_by: { form: 'word', of: CHECK_BY, why: 'check_by_why' },
  // The check loads the computer: it waits for its turn.
  check_heavy: { form: 'yes' },
  priority: { form: 'word', of: PRIORITY },
  priority_why: { form: 'line' },
  complexity: { form: 'word', of: COMPLEXITY, reasonKey: 'complexity_why' },
  complexity_why: { form: 'line' },
  // The conditions of the goal that the card brings closer. Whether the goal has them is for `roadmap check` (goal.js).
  goal: { form: 'list', item: conditionId, numbered: 'c' },
};

/**
 * What board.js gives: a value from a list by a word of any language or ''; a word in a language; a dash as empty; a remark by its template.
 * @typedef {{ canon: (list: string[], v: string) => string, say: (v: string, lang?: string) => string, blank: (v: string) => string,
 *   warnSay: (k: string, lang: string, vars?: Record<string, string>) => string }} Words
 */

/** @param {string} key */
const has = (key) => Object.hasOwn(CARD_KEYS, key);

/**
 * The text before and after the first dash, without the spaces around it: a hyphen is a dash only with spaces on both sides. No dash: null.
 * It goes from dash to dash and not by one regular expression with the spaces in it: on a long run of spaces that one takes a time that
 * grows as the square of the run, and a board with such a line would hang the program.
 * @param {string} v @param {RegExp} dashes what counts as one dash, with the flag g @returns {{ before: string, after: string } | null}
 */
function atDash(v, dashes) {
  for (const m of v.matchAll(dashes)) {
    const end = m.index + m[0].length;
    if (m[0][0] === '-' && !(/\s/.test(v[m.index - 1] || '') && /\s/.test(v[end] || ''))) continue;
    return { before: v.slice(0, m.index).trimEnd(), after: v.slice(end).trimStart() };
  }
  return null;
}

/** "word — reason". @param {string} v @returns {{ word: string, tail: string, why: string }} */
function parts(v) {
  const d = atDash(v, /-+|[—–]+/g);
  return d ? { word: d.before, tail: v.slice(d.before.length), why: d.after } : { word: v, tail: '', why: '' };
}

/**
 * The items of a value of the form list: the right ones, each once, and the wrong ones as they are written.
 * @param {string} key @param {string} value @param {Words} w @returns {{ got: string[], wrong: string[] }}
 */
function readList(key, value, w) {
  const k = /** @type {Extract<HeadKey, { form: 'list' }>} */ (CARD_KEYS[key]);
  const v = w.blank(value);
  const inner = /^\[(.*)\]$/.exec(v);
  /** @type {Set<string>} */
  const got = new Set();
  const wrong = [];
  for (const s of (inner ? inner[1] : v).split(',').map((x) => w.blank(x.trim()))) {
    if (!s) continue;
    const c = (k.of && w.canon(k.of, s)) || (k.item ? k.item(s) : '');
    if (c) got.add(c);
    else wrong.push(s);
  }
  return { got: [...got], wrong };
}

/** One value as the fields of a card; bad is the list of allowed words when the word is not one of them. @param {string} key @param {string} value @param {Words} w */
function readKey(key, value, w) {
  const k = CARD_KEYS[key];
  const v = w.blank(value);
  if (k.form === 'list') return { fields: { [key]: readList(key, v, w).got }, bad: null };
  if (k.form === 'line') return { fields: { [key]: v }, bad: null };
  if (k.form === 'yes') {
    const c = w.canon(YES_NO, v);
    return { fields: { [key]: c === YES_NO[0] }, bad: v && !c ? YES_NO : null };
  }
  const p = k.why ? parts(v) : { word: v, why: '' };
  const c = v ? w.canon(k.of, p.word) : '';
  return { fields: { [key]: c, ...(k.why ? { [k.why]: c ? p.why : '' } : {}) }, bad: v && !c ? k.of : null };
}

/** The remark about a wrong value in the board language or ''. @param {string} key @param {string} value @param {string} lang @param {Words} w */
function badKey(key, value, lang, w) {
  const k = CARD_KEYS[key];
  const words = (/** @type {string[]} */ of) => of.map((x) => w.say(x, lang)).join(', ');
  if (k.form === 'list') {
    const v = readList(key, value, w).wrong.join(', ');
    if (!v) return '';
    return k.numbered ? w.warnSay('{key}: «{v}» — нужно {p}<номер>', lang, { key, v, p: k.numbered })
      : w.warnSay('{key}: «{v}» — допустимы {list}', lang, { key, v, list: words(k.of || []) });
  }
  const { bad } = readKey(key, value, w);
  return bad ? w.warnSay('{key}: «{v}» — допустимы {list}', lang, { key, v: value, list: words(bad) }) : '';
}

/**
 * The remarks about a word whose required reason is not written. A wrong or empty word asks for no reason. name is how the
 * remark calls a key: the flags of a command have their own names.
 * @param {Record<string, unknown>} head @param {string} lang @param {Words} w @param {(key: string) => string} [name]
 */
function noReason(head, lang, w, name = (key) => key) {
  const warn = [];
  for (const [key, k] of Object.entries(CARD_KEYS)) {
    if (k.form !== 'word' || !k.reasonKey) continue;
    const v = w.blank(String(head[key] || ''));
    if (!w.canon(k.of, v) || w.blank(String(head[k.reasonKey] || ''))) continue;
    warn.push(w.warnSay('{key}: «{v}» без причины — допишите {why}', lang, { key: name(key), v, why: name(k.reasonKey) }));
  }
  return warn;
}

/**
 * All keys of the table from the header of a card: its fields and the remarks. A wrong word does not hide the card from the board.
 * @param {Record<string, string>} head @param {string} lang @param {Words} w @returns {{ fields: Record<string, string | boolean | string[]>, warn: string[] }}
 */
function readKeys(head, lang, w) {
  /** @type {Record<string, string | boolean | string[]>} */
  const fields = {};
  const warn = [];
  for (const key of Object.keys(CARD_KEYS)) {
    const v = head[key] || '';
    Object.assign(fields, readKey(key, v, w).fields);
    const bad = badKey(key, v, lang, w);
    if (bad) warn.push(bad);
  }
  warn.push(...noReason(head, lang, w));
  return { fields, warn };
}

/**
 * A value for writing: its word in the board language, the reason as it is. A wrong word stays as it came: reading gives a remark about it.
 * @param {string} key @param {unknown} value @param {string} lang @param {Words} w @returns {unknown}
 */
function writeKey(key, value, lang, w) {
  const k = CARD_KEYS[key];
  if (k.form === 'yes' && typeof value === 'boolean') return value ? w.say(YES_NO[0], lang) : '';
  // A list is written without brackets: the program gives an array, a change of the language gives the text of the file.
  if (k.form === 'list') {
    const s = Array.isArray(value) ? value.join(', ') : value;
    return typeof s === 'string' ? writeList(s, k.of || [], lang, w) : s;
  }
  if (k.form === 'line' || typeof value !== 'string') return value;
  const v = value.trim();
  const p = k.form === 'word' && k.why ? parts(v) : { word: v, tail: '' };
  const c = w.canon(k.form === 'yes' ? YES_NO : k.of, p.word);
  return c ? w.say(c, lang) + p.tail : value;
}

/**
 * A list of words in language lang, every word in its place: commas, spaces and a word that is not in `of` stay as they were.
 * @param {string} value @param {string[]} of @param {string} lang @param {Words} w
 */
function writeList(value, of, lang, w) {
  return value.replace(/[^,[\]]+/g, (s) => {
    const word = s.trim();
    const c = word && w.canon(of, word);
    return c ? s.replace(word, () => w.say(c, lang)) : s;
  });
}

module.exports = { CARD_KEYS, YES_NO, saysCheck, has, atDash, readKeys, readList, badKey, noReason, writeKey, writeList };
