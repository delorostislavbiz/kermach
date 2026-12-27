// @ts-check
'use strict';
/**
 * What was already "done" when this computer saw the project for the first time. The window hands such cards to the checker
 * only after a press of the person; a card that becomes "done" later goes there by itself. The mark is kept in the data folder of the
 * program, next to the launch records, and not in the project.
 */

const DONE = 'готово';
const CARD_FILE = /^t(\d{1,6})\.md$/;

/**
 * cards: card → its closed: line at the first sight, null if its file could not be read then. Without cards the board was not looked through yet.
 * @typedef {{ cards?: Record<string, string | null> }} Sight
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
  return { cards };
}

/** The mark without the cards that are in work again or were closed anew; the same object if there are none. @param {Sight} s @param {Board} b @returns {Sight} */
function next(s, b) {
  const cards = { ...s.cards };
  let same = true;
  for (const c of b.cards) {
    const was = cards[c.id];
    if (was === undefined) continue;
    if (c.status !== DONE || (was !== null && was !== closedOf(c))) delete cards[c.id];
    else if (was === null) cards[c.id] = closedOf(c);
    else continue;
    same = false;
  }
  return same ? s : { cards };
}

/** @param {Sight} s @param {string} id @returns {Sight} */
function without(s, id) {
  const cards = { ...s.cards };
  delete cards[id];
  return { cards };
}

/** @param {Sight} s @param {string} id */
const held = (s, id) => !!s.cards && Object.hasOwn(s.cards, id);

module.exports = { begin, readable, look, next, without, held };
