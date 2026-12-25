// @ts-check
// Roadmap: a search by words over the cards of the board, the done ones too: `kermach roadmap find "words"`.
// It works on a board that board.js has already read and does not touch the disk. The search is by words, not by meaning.
const board = require('./board.js');

/** No more card lines than this in one answer. */
const LIMIT = 10;
/** A longer title is cut. */
const TITLE_MAX = 90;
/** A longer word is compared by its beginning, so that the forms of one word are one word (as for similar titles). */
const STEM = 5;

/** The lines of the answer: ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  none: [
    'по этим словам карточек не нашлось (карточек на доске {n})',
    'за цими словами карток не знайдено (карток на дошці {n})',
    'no cards for these words (cards on the board: {n})',
    'keine Karten zu diesen Wörtern (Karten auf dem Board: {n})',
  ],
  partial: [
    'всех слов вместе нет ни в одной карточке; показаны карточки, где их {k} из {n}',
    'усіх слів разом немає в жодній картці; показано картки, де їх {k} з {n}',
    'no card has all the words; shown are the cards with {k} of {n}',
    'keine Karte enthält alle Wörter; gezeigt werden Karten mit {k} von {n}',
  ],
  unread: [
    'не прочитано файлов карточек: {n} — в поиск они не вошли',
    'не прочитано файлів карток: {n} — у пошук вони не ввійшли',
    'card files not read: {n} — they are not in the search',
    'nicht gelesene Kartendateien: {n} — sie fehlen in der Suche',
  ],
  shown: ['показано {n} из {m}', 'показано {n} з {m}', 'shown {n} of {m}', 'angezeigt {n} von {m}'],
  noWords: [
    'roadmap find: нужны слова в кавычках, например kermach roadmap find "корзина доставка". Справка — kermach roadmap --help',
    'roadmap find: потрібні слова в лапках, наприклад kermach roadmap find "кошик доставка". Довідка — kermach roadmap --help',
    'roadmap find: words in quotes are needed, for example kermach roadmap find "cart delivery". Help — kermach roadmap --help',
    'roadmap find: Wörter in Anführungszeichen sind nötig, zum Beispiel kermach roadmap find "Warenkorb Lieferung". Hilfe — kermach roadmap --help',
  ],
};

/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, number>} [vars] */
function text(key, lang, vars = {}) {
  const t = TEXT[key][Math.max(0, board.LANGS.indexOf(lang))];
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m));
}

/** The words of a text: without case, the Russian yo as ye, an apostrophe inside a word does not split it. @param {string} s */
const tokens = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ]/g, '').match(/[\p{L}\p{N}]+/gu) || [];

/** The words to look for, each once. One or two Cyrillic letters are prepositions and are dropped if there is anything else. @param {string} query */
function queryWords(query) {
  const all = [...new Set(tokens(query))];
  const long = all.filter((w) => !/^\p{Script=Cyrillic}{1,2}$/u.test(w));
  return long.length ? long : all;
}

/** Whether one of the words of a text is the word looked for. Short words and words with digits only as a whole. @param {string[]} have @param {string} word */
function has(have, word) {
  if (word.length < 3 || /\p{N}/u.test(word)) return have.includes(word);
  const stem = word.slice(0, STEM);
  return have.some((w) => w.startsWith(stem));
}

/** The day shown for a card: when it was closed, else when it was made. @param {{ closed: string, created: string }} c */
const dayOf = (c) => String(c.closed || c.created || '').slice(0, 10);

/**
 * The cards with every word of the query; if there is none, the cards with the most of them. More words in the title go first,
 * then the later day, then the larger number.
 * @param {any[]} cards cards of a read board @param {string} query
 * @returns {{ cards: any[], words: number, best: number }} words: how many were looked for, best: how many of them a found card has
 */
function find(cards, query) {
  const words = queryWords(query);
  const hits = [];
  let best = 0;
  for (const card of words.length ? cards : []) {
    const title = tokens(card.title);
    const all = title.concat(tokens(`${card.fields.what} ${card.fields.done} ${card.fields.files}`));
    const n = words.filter((w) => has(all, w)).length;
    if (!n || n < best) continue;
    if (n > best) { best = n; hits.length = 0; }
    hits.push({ card, inTitle: words.filter((w) => has(title, w)).length });
  }
  hits.sort((a, z) => z.inTitle - a.inTitle || dayOf(z.card).localeCompare(dayOf(a.card)) || z.card.num - a.card.num);
  return { cards: hits.map((h) => h.card), words: words.length, best };
}

/** @param {string} s */
const cut = (s) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > TITLE_MAX ? `${t.slice(0, TITLE_MAX - 1)}…` : t;
};

/**
 * The answer of the command in the board language: up to LIMIT cards (number, state, day, title) and "shown N of M".
 * Null if the query has no words.
 * @param {any} b the result of board.read @param {string} query @returns {string[] | null}
 */
function lines(b, query) {
  if (!queryWords(query).length) return null;
  const lang = b.lang;
  const found = find(b.cards, query);
  const shown = found.cards.slice(0, LIMIT);
  const out = [];
  if (!found.cards.length) out.push(text('none', lang, { n: b.cards.length }));
  else if (found.best < found.words) out.push(text('partial', lang, { k: found.best, n: found.words }));
  for (const c of shown) out.push(`${c.id}  ${board.say(c.status, lang)}  ${dayOf(c)}  ${cut(c.title)}`);
  // A card file with an error is not on the read board: without this line a card in it would just not be there.
  const unread = b.errors.filter((/** @type {{ file: string }} */ e) => /^t\d+\.md$/.test(e.file)).length;
  if (unread) out.push(text('unread', lang, { n: unread }));
  out.push(text('shown', lang, { n: shown.length, m: found.cards.length }));
  return out;
}

module.exports = { LIMIT, find, lines, text };
