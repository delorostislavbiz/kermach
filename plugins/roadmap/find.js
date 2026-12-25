// @ts-check
// Roadmap: a search by words over the cards of the board, the done ones too: `kermach roadmap find "words"`, and the cards with
// a title like the title of a card, for `roadmap new` and for the task of an agent.
// It works on a board that board.js has already read and does not touch the disk. The search is by words, not by meaning.
const board = require('./board.js');

/** No more card lines than this in one answer. */
const LIMIT = 10;
/** A longer title is cut. */
const TITLE_MAX = 90;
/** No more cards with a similar title than this are named. */
const SIMILAR = 3;
/** The task of an agent grows by no more than this many characters for them, the head line and the line breaks included. */
const TASK_MAX = 600;
/** In a line about a similar card a longer title or result is cut. */
const LIKE_TITLE_MAX = 70, RESULT_MAX = 120;
/** A longer word is compared by its beginning (as for similar titles); the forms of shorter words are compared by their endings. */
const STEM = 5;
/** What two forms of one word have in common is no shorter than this. */
const ROOT_MIN = 3;
/** Endings of Russian and Ukrainian words, then of English and German ones; the empty one is an ending too. */
const ENDINGS = new Set([
  '', ...'а я о е є и і ї ы у ю ь й'.split(' '),
  ...'ой ей ою ею єю ью ом ем єм ам ям ах ях ов ев ів їв ами ями'.split(' '),
  ...'ый ий ая яя ое ее ые ие ую юю ых их ым им ыми ими ого его ому ему ої ій'.split(' '),
  ...'e s es en'.split(' '),
]);

/** The lines of the answer: ru, uk, en, de; {name} are substitutions. */
const TEXT = {
  none: [
    'по этим словам карт не нашлось (карт на доске {n})',
    'за цими словами карток не знайдено (карток на дошці {n})',
    'no cards for these words (cards on the board: {n})',
    'keine Karten zu diesen Wörtern (Karten auf dem Board: {n})',
  ],
  partial: [
    'всех слов вместе нет ни в одной карте; показаны карты, где их {k} из {n}',
    'усіх слів разом немає в жодній картці; показано картки, де їх {k} з {n}',
    'no card has all the words; shown are the cards with {k} of {n}',
    'keine Karte enthält alle Wörter; gezeigt werden Karten mit {k} von {n}',
  ],
  unread: [
    'не прочитано файлов карт: {n} — в поиск они не вошли',
    'не прочитано файлів карток: {n} — у пошук вони не ввійшли',
    'card files not read: {n} — they are not in the search',
    'nicht gelesene Kartendateien: {n} — sie fehlen in der Suche',
  ],
  shown: ['показано {n} из {m}', 'показано {n} з {m}', 'shown {n} of {m}', 'angezeigt {n} von {m}'],
  like: ['похоже на', 'схоже на', 'looks like', 'ähnelt'],
  result: ['итог', 'підсумок', 'result', 'Ergebnis'],
  duplicate: [
    'проверьте, не дубль ли: та же задача — допишите находку в ту карту, а файл {file} удалите',
    'перевірте, чи це не дубль: та сама задача — допишіть знахідку в ту картку, а файл {file} видаліть',
    'check for a duplicate: if the task is the same, add the finding to that card and delete the file {file}',
    'auf ein Duplikat prüfen: bei derselben Aufgabe den Fund in jener Karte ergänzen und die Datei {file} löschen',
  ],
  likeHead: [
    'Похожие карты по названию — прочитай их до работы, чтобы не делать дважды:',
    'Схожі картки за назвою — прочитай їх до роботи, щоб не робити двічі:',
    'Cards with a similar title — read them before the work, so as not to do it twice:',
    'Karten mit ähnlichem Titel — vor der Arbeit lesen, um nichts doppelt zu tun:',
  ],
  noWords: [
    'roadmap find: нужны слова в кавычках, например kermach roadmap find "корзина доставка". Справка — kermach roadmap --help',
    'roadmap find: потрібні слова в лапках, наприклад kermach roadmap find "кошик доставка". Довідка — kermach roadmap --help',
    'roadmap find: words in quotes are needed, for example kermach roadmap find "cart delivery". Help — kermach roadmap --help',
    'roadmap find: Wörter in Anführungszeichen sind nötig, zum Beispiel kermach roadmap find "Warenkorb Lieferung". Hilfe — kermach roadmap --help',
  ],
  badFlag: [
    'roadmap find: не понял аргумент {flag}. Справка — kermach roadmap --help',
    'roadmap find: не зрозумів аргумент {flag}. Довідка — kermach roadmap --help',
    'roadmap find: unknown argument {flag}. Help — kermach roadmap --help',
    'roadmap find: unbekanntes Argument {flag}. Hilfe — kermach roadmap --help',
  ],
};

/** @param {keyof typeof TEXT} key @param {string} lang @param {Record<string, number | string>} [vars] */
function text(key, lang, vars = {}) {
  const t = TEXT[key][Math.max(0, board.LANGS.indexOf(lang))];
  return t.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? String(vars[n]) : m));
}

/** A file name with its extension: it is looked for as a whole. Folders before it are ordinary words. */
const FILE_RE = /(?<![\p{L}\p{N}_-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[a-z][a-z0-9]{0,4}(?![\p{L}\p{N}_-])/gu;

/** Without case, the Russian yo as ye, an apostrophe inside a word does not split it. @param {string} s */
const plain = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ]/g, '');
/** The words of a plain text. @param {string} s @returns {string[]} */
const tokens = (s) => s.match(/[\p{L}\p{N}]+/gu) || [];

/** The words and file names to look for, each once. One or two Cyrillic letters are prepositions and are dropped if there is anything else. @param {string} query */
function queryWords(query) {
  const s = plain(query);
  const all = [...new Set([...(s.match(FILE_RE) || []), ...tokens(s.replace(FILE_RE, ' '))])];
  const long = all.filter((w) => !/^\p{Script=Cyrillic}{1,2}$/u.test(w));
  return long.length ? long : all;
}

/** A word and its other spellings before an ending: without a vowel that comes and goes, Ukrainian k for c before i, English y for ies. @param {string} w */
const variants = (w) => [...new Set([w, w.replace(/([^аеиоуыэюяіїє])[оеі]([^аеиоуыэюяіїє])ь?$/, '$1$2'), w.replace(/ці$/, 'кі'), w.replace(/ies$/, 'y')])];

/** Whether two words are one root with two endings. An empty ending is not after a vowel, or a preposition would be a form of a noun. @param {string} a @param {string} b */
function sameRoot(a, b) {
  for (let n = ROOT_MIN; n <= a.length && n <= b.length && a.startsWith(b.slice(0, n)); n++) {
    const x = a.slice(n), y = b.slice(n);
    if (ENDINGS.has(x) && ENDINGS.has(y) && ((x && y) || x === y || !/[аеиоуыэюяіїє]/.test(a[n - 1]))) return true;
  }
  return false;
}

/**
 * Whether a word is the word looked for: the same beginning or another form of it. Short words and words with digits only as a whole.
 * The answers are kept: the words of a board are the same from card to card.
 * @param {string} word @returns {(w: string) => boolean}
 */
function matcher(word) {
  if (word.length < 3 || /\p{N}/u.test(word)) return (w) => w === word;
  const start = word.slice(0, STEM), forms = variants(word);
  /** @type {Map<string, boolean>} */
  const known = new Map();
  return (w) => {
    let yes = known.get(w);
    if (yes === undefined) {
      yes = w.startsWith(start) || (w.startsWith(word.slice(0, 2)) && variants(w).some((v) => forms.some((f) => sameRoot(v, f))));
      known.set(w, yes);
    }
    return yes;
  };
}

/**
 * Whether a plain text with these words has what is looked for. A file name is met as a whole, not as a part of a longer name.
 * @param {string} word a word or a file name @returns {(text: string, words: string[]) => boolean}
 */
function seeker(word) {
  if (word.includes('.')) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_-])${word.replace(/\./g, '\\.')}(?![\\p{L}\\p{N}_-])`, 'u');
    return (s) => re.test(s);
  }
  const is = matcher(word);
  return (_, words) => words.some(is);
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
  const words = queryWords(query).map(seeker);
  const hits = [];
  let best = 0;
  for (const card of words.length ? cards : []) {
    const title = plain(card.title);
    const all = `${title}\n${plain(`${card.fields.what} ${card.fields.done} ${card.fields.files}`)}`;
    const inTitle = tokens(title), inAll = tokens(all);
    const n = words.filter((has) => has(all, inAll)).length;
    if (!n || n < best) continue;
    if (n > best) { best = n; hits.length = 0; }
    hits.push({ card, inTitle: words.filter((has) => has(title, inTitle)).length });
  }
  hits.sort((a, z) => z.inTitle - a.inTitle || dayOf(z.card).localeCompare(dayOf(a.card)) || z.card.num - a.card.num);
  return { cards: hits.map((h) => h.card), words: words.length, best };
}

/** One line no longer than max. @param {string} s @param {number} [max] */
const cut = (s, max = TITLE_MAX) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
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

/**
 * The cards with a title like the title of card id, the closest first. The measure and the threshold are those of the
 * "similar to" mark (board.alike), so the card of the mark comes first here.
 * @param {any[]} cards cards of a read board @param {string} id @param {string} [slot] the board folder, for the parsed titles it keeps
 * @returns {any[]} no more than SIMILAR cards
 */
function similar(cards, id, slot = '') {
  const own = cards.find((c) => c.id === id);
  if (!own) return [];
  const a = board.titleOf(slot, own.title);
  const hits = [];
  for (const card of cards) {
    if (card.id === id) continue;
    const z = board.titleOf(slot, card.title);
    let n = 0;
    for (const w of a.ws) if (z.ws.has(w)) n++;
    const share = a.nt && a.nt === z.nt ? 1 : n ? n / (a.ws.size + z.ws.size - n) : 0;
    if (share >= board.ALIKE) hits.push({ card, share });
  }
  // The sort is stable: of two equally close cards the one with the smaller number stays first, as in board.alike.
  return hits.sort((x, y) => y.share - x.share).slice(0, SIMILAR).map((h) => h.card);
}

/** A similar card in one line: number, title, state and, if there is one, the result. @param {any} c @param {string} lang */
function likeRow(c, lang) {
  const result = cut(c.fields.done, RESULT_MAX);
  const tail = result && !/^[—–-]$/.test(result) ? ` — ${text('result', lang)}: ${result}` : '';
  return `${c.id} «${cut(c.title, LIKE_TITLE_MAX)}» (${board.say(c.status, lang)})${tail}`;
}

/** The lines of `roadmap new` about the cards like the new one; none if no card is like it. @param {any} b the result of board.read @param {string} id */
function likeNew(b, id) {
  const found = similar(b.cards, id, b.root);
  if (!found.length) return [];
  return [...found.map((c) => `${text('like', b.lang)} ${likeRow(c, b.lang)}`), text('duplicate', b.lang, { file: `${id}.md` })];
}

/** The block of the task of the agent of card id, shorter than TASK_MAX; '' if no card is like it. @param {any} b the result of board.read @param {string} id */
function likeTask(b, id) {
  const found = similar(b.cards, id, b.root);
  if (!found.length) return '';
  const head = text('likeHead', b.lang);
  // Every card gets an equal share of what is left after the head and the line breaks: a long line is cut, a card is not dropped.
  const room = Math.floor((TASK_MAX - 1 - head.length) / found.length) - 1;
  return [head, ...found.map((c) => cut(`- ${likeRow(c, b.lang)}`, room))].join('\n');
}

module.exports = { LIMIT, find, lines, text, similar, likeNew, likeTask };
