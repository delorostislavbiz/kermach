// @ts-check
'use strict';
/**
 * What was already "done" when this computer saw the project for the first time. The window hands such cards to the checker
 * only after a press of the person; a card that becomes "done" later goes there by itself. The mark is kept in the data folder of the
 * program, next to the launch records, and not in the project.
 * The wave of the person waits for the press too, but not for what was "done" before the program did so (old): an update stops no wave.
 */

const DONE = 'готово';
const CARD_FILE = /^t(\d{1,6})\.md$/;

/**
 * cards: card → its closed: line at the first sight, null if its file could not be read then. Without cards the board was not looked through yet.
 * old: the same for the wave: the cards that were "done" at the first look of a program that has its waves wait for the press.
 * away: the cards of a phase of the main session that came "done" from elsewhere: their commands are kept from then on, as those of the cards made here are.
 * @typedef {{ cards?: Record<string, string | null>, old?: Record<string, string | null>, away?: Record<string, true> }} Sight
 */
/** @typedef {{ exists: boolean, cards: any[], errors: { file: string }[] }} Board */

/** @param {any} c */
const closedOf = (c) => String(c.closed || '').trim();

/** The mark of a project that has none. With records of launches the program has worked with it before. @param {boolean} records @returns {Sight} */
const begin = (records) => (records ? { cards: {} } : {});

/** The board is there and can be read; one file with an error does not matter. @param {Board} b @param {string} dir */
const readable = (b, dir) => b.exists && !b.errors.some((e) => e.file === dir);

/** The first look at the board. @param {Board} b @returns {Sight} */
function look(b) {
  /** @type {Record<string, string | null>} */
  const cards = {};
  for (const e of b.errors) {
    const m = CARD_FILE.exec(e.file);
    if (m) cards[`t${Number(m[1])}`] = null;
  }
  for (const c of b.cards) if (c.status === DONE) cards[c.id] = closedOf(c);
  return { cards, old: { ...cards } };
}

/** The mark without the cards that are in work again or were closed anew; the same object if there are none. A mark of an older program gets its "old". @param {Sight} s @param {Board} b @returns {Sight} */
function next(s, b) {
  if (!s.old) return next({ ...s, old: look(b).cards }, b);
  const cards = left(s.cards || {}, b), old = left(s.old, b);
  const back = b.cards.filter((c) => c.status !== DONE && isAway(s, c.id)).map((c) => c.id);
  if (cards === s.cards && old === s.old && !back.length) return s;
  return { ...s, cards, old, ...(back.length ? { away: Object.fromEntries(Object.entries(s.away || {}).filter(([id]) => !back.includes(id))) } : {}) };
}

/** @param {Sight} s @param {string} id */
const isAway = (s, id) => !!s.away && Object.hasOwn(s.away, id);
/** This card has come "done" from elsewhere; so it is until it is in work again. @param {Sight} s @param {string} id @returns {Sight} */
const withAway = (s, id) => ({ ...s, away: { ...s.away, [id]: true } });

/** @param {Record<string, string | null>} was0 @param {Board} b @returns {Record<string, string | null>} the same object if nothing has changed */
function left(was0, b) {
  const cards = { ...was0 };
  let same = true;
  for (const c of b.cards) {
    const was = cards[c.id];
    if (was === undefined) continue;
    if (c.status !== DONE || (was !== null && was !== closedOf(c))) delete cards[c.id];
    else if (was === null) cards[c.id] = closedOf(c);
    else continue;
    same = false;
  }
  return same ? was0 : cards;
}

/** @param {Sight} s @param {string} id @returns {Sight} */
function without(s, id) {
  const cards = { ...s.cards };
  delete cards[id];
  return { ...s, cards };
}

/** @param {Sight} s @param {string} id */
const held = (s, id) => !!s.cards && Object.hasOwn(s.cards, id);

/** This "done" was there before waves began to wait for the press. @param {Sight} s @param {any} c */
const before = (s, c) => !!s.old && Object.hasOwn(s.old, c.id) && (s.old[c.id] === null || s.old[c.id] === closedOf(c));

module.exports = { closedOf, begin, readable, look, next, without, held, before, isAway, withAway };
