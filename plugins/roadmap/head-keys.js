// @ts-check
// Roadmap: the optional header keys of a card whose value has a form: one table, and how a value of each form is read and
// written. A key added to CARD_KEYS is at once a field of a read card, is written by board.create and board.update in the words
// of the board language, is translated by a change of the board language, and gives a remark when its word is wrong.
// Its words must be in WORDS of board.js; without the key a card has an empty field and nothing else changes.
// board.js requires this file, so its functions come here as an argument, not by require.

/** Who decides that the work of a card is right. */
const CHECK_BY = ['программа', 'проверяющий', 'человек'];
const YES_NO = ['да', 'нет'];

/**
 * line: one line of text as it is. yes: true or false in the program, "yes" in the file. word: a word of the list `of`; with
 * `why`, a reason may follow the word after a dash, and it goes to the field of that name.
 * @typedef {{ form: 'line' } | { form: 'yes' } | { form: 'word', of: string[], why?: string }} HeadKey
 */
/** @type {Record<string, HeadKey>} */
const CARD_KEYS = {
  // The command that checks the card. It is only text here: reading a board runs nothing.
  check_run: { form: 'line' },
  check_by: { form: 'word', of: CHECK_BY, why: 'check_by_why' },
  // The check loads the computer: it waits for its turn.
  check_heavy: { form: 'yes' },
};

/**
 * What board.js gives: a value from a list by a word of any language or ''; a word in a language; a dash as empty; a remark by its template.
 * @typedef {{ canon: (list: string[], v: string) => string, say: (v: string, lang?: string) => string, blank: (v: string) => string,
 *   warnSay: (k: string, lang: string, vars?: Record<string, string>) => string }} Words
 */

/** @param {string} key */
const has = (key) => Object.hasOwn(CARD_KEYS, key);

/** "word — reason": a hyphen parts them only with spaces around it, a dash always. @param {string} v @returns {{ word: string, tail: string, why: string }} */
function parts(v) {
  const m = /^(.*?)(\s+-+\s+|\s*[—–]+\s*)(.*)$/.exec(v);
  return m ? { word: m[1], tail: m[2] + m[3], why: m[3] } : { word: v, tail: '', why: '' };
}

/** One value as the fields of a card; bad is the list of allowed words when the word is not one of them. @param {string} key @param {string} value @param {Words} w */
function readKey(key, value, w) {
  const k = CARD_KEYS[key];
  const v = w.blank(value);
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
  const { bad } = readKey(key, value, w);
  return bad ? w.warnSay('{key}: «{v}» — допустимы {list}', lang, { key, v: value, list: bad.map((x) => w.say(x, lang)).join(', ') }) : '';
}

/**
 * All keys of the table from the header of a card: its fields and the remarks. A wrong word does not hide the card from the board.
 * @param {Record<string, string>} head @param {string} lang @param {Words} w @returns {{ fields: Record<string, string | boolean>, warn: string[] }}
 */
function readKeys(head, lang, w) {
  /** @type {Record<string, string | boolean>} */
  const fields = {};
  const warn = [];
  for (const key of Object.keys(CARD_KEYS)) {
    const v = head[key] || '';
    Object.assign(fields, readKey(key, v, w).fields);
    const bad = badKey(key, v, lang, w);
    if (bad) warn.push(bad);
  }
  return { fields, warn };
}

/**
 * A value for writing: its word in the board language, the reason as it is. A wrong word stays as it came: reading gives a remark about it.
 * @param {string} key @param {unknown} value @param {string} lang @param {Words} w @returns {unknown}
 */
function writeKey(key, value, lang, w) {
  const k = CARD_KEYS[key];
  if (k.form === 'yes' && typeof value === 'boolean') return value ? w.say(YES_NO[0], lang) : '';
  if (k.form === 'line' || typeof value !== 'string') return value;
  const v = value.trim();
  const p = k.form === 'word' && k.why ? parts(v) : { word: v, tail: '' };
  const c = w.canon(k.form === 'yes' ? YES_NO : k.of, p.word);
  return c ? w.say(c, lang) + p.tail : value;
}

module.exports = { CARD_KEYS, has, readKeys, badKey, writeKey };
