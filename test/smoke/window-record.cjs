// What a person reads in a window at each step of a check, and what the step asked of main, kept as data in
// test/fixtures/window-smoke/. Nothing of the look is in a record: no tag, class, nesting, colour, size, place or drawing. A window
// may be drawn anew without a change of its record; a word, an order, a state or a call that changed is red.
// The records say what the legacy pages of 1.3.0 said (Migration 05 S10). A record that is missing, or has no answer for a step, is
// red: it is never made on the way.
//
// The file. `lines`: each line that is said anywhere, once, so a changed word is a change of one line. `states`: by the name of a
// step the numbers of its lines, "3 5-9 12", and its facts: the calls of main, the focus, the disk.
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'fixtures', 'window-smoke');

/**
 * In the page: the lines of the asked parts, from the top. A line is an element that says something: its state, its role and name
 * (in <>) for a reader of the screen, its tooltip in {}, its own words, what a field holds and what it takes. A choice of a list
 * says what it stands for, `"Opus" = opus`: the list holds that, not the word. "of password" is a field that hides what is
 * typed; "not spelled" and "not filled in" are what the browser is told not to do there; "by 0.5" is the step of a number. A
 * part that is inert is a drawing: what it stands for says it. Of a
 * part that is not on the screen only that is said.
 * The function goes to the page as text: it reads nothing from outside.
 * @param {string[]} parts @param {{ out?: string, focus?: boolean }} more `out`: what is told on its own
 */
const read = (parts, { out = '', focus = false }) => {
  // The one thing asked of the names of the page: which of them mean a state.
  const STATES = {
    on: 'chosen',
    shut: 'collapsed',
    kb: 'at the arrows',
    fresh: 'new',
    cur: 'marked',
    dragging: 'carried',
    drop: 'takes it',
    gdrop: 'takes it',
    nd: 'needs a look',
  };
  const lines = [];
  const walk = (el) => {
    if (out && el.matches(out)) return;
    if (el.localName === 'svg' || el.inert || getComputedStyle(el).display === 'none') return;
    if (el.matches('[role="separator"]')) lines.push('---');
    if (getComputedStyle(el).visibility === 'visible') {
      const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data);
      const said = Object.keys(STATES).flatMap((c) => (el.classList.contains(c) ? [STATES[c]] : []));
      if (el.localName === 'img' && el.ariaHidden !== 'true') said.push('a picture');
      if (el.role && el.role !== 'separator') said.push(`as ${el.role}`);
      if (el.ariaHasPopup) {
        const its = el.getAttribute('aria-controls');
        // Effect makes the ids that begin with `_`: they are long, and say only that it is open.
        said.push(`opens a ${el.ariaHasPopup}${!its ? '' : its.startsWith('_') ? ', open' : `, #${its}`}`);
      }
      if (el.ariaLabel) said.push(`<${el.ariaLabel}>`);
      if (el.title) said.push(`{${el.title}}`);
      if (words.join('').trim()) said.push(`"${words.join('').trim()}"`);
      if (el.matches('.dlg-menu [role="option"]'))
        said.push(`= ${el.dataset.id}${el.ariaSelected === 'true' ? ' chosen' : ''}`);
      if (el.role === 'switch') said.push(el.ariaChecked === 'true' ? 'is on' : 'is off');
      if (el.matches('input, textarea')) {
        if (/^(checkbox|radio)$/.test(el.type)) said.push(el.checked ? 'is on' : 'is off');
        else said.push(`(${el.placeholder || ''}) = ${el.value}`);
        if (/^(password|number|date|color)$/.test(el.type)) said.push(`of ${el.type}`);
        if (el.getAttribute('spellcheck') === 'false') said.push('not spelled');
        if (el.getAttribute('autocomplete') === 'off') said.push('not filled in');
        if (el.min || el.max) said.push(`from ${el.min} to ${el.max}`);
        if (el.step) said.push(`by ${el.step}`);
        if (el.maxLength > 0) said.push(`up to ${el.maxLength} letters`);
      }
      if (el.disabled) said.push('disabled');
      if (focus && document.activeElement === el) said.push('focus');
      if (said.length) lines.push(said.join(' '));
    }
    for (const kid of el.children) walk(kid);
  };
  for (const part of parts) {
    const el = document.querySelector(part);
    const seen = el && getComputedStyle(el).display !== 'none';
    lines.push(`${part}${seen ? '' : el ? ' is not shown' : ' is not there'}`);
    if (seen) walk(el);
  }
  return lines;
};
/** The code that reads the parts of a page. @param {string[]} parts @param {{ out?: string, focus?: boolean }} [more] */
const linesOf = (parts, more = {}) => `(${String(read)})(${JSON.stringify(parts)}, ${JSON.stringify(more)})`;

/**
 * What the list of projects shows only when there is room, so by the width of the screen: the column of folders, and the count of
 * the background in a tile. Not in a record.
 */
const ROOM = '#list .p, #list .ktile .bg';

/** @typedef {{ lines?: string[], facts?: unknown }} Seen */

/** "3 5-9 12": numbers in their order. @param {number[]} numbers */
const packed = (numbers) => {
  /** @type {[number, number][]} */
  const runs = [];
  for (const n of numbers) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' ');
};
/** @param {string} text @returns {number[]} */
const unpacked = (text) =>
  text
    .split(' ')
    .filter(Boolean)
    .flatMap((run) => {
      const [a, b = a] = run.split('-').map(Number);
      return Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => Number(a) + i);
    });

/** The text of a file. @param {Record<string, Seen>} states */
const fileOf = (states) => {
  /** @type {Map<string, number>} */
  const pool = new Map();
  const id = (/** @type {string} */ line) => {
    if (!pool.has(line)) pool.set(line, pool.size);
    return Number(pool.get(line));
  };
  // DEL, C1 and the no-break space are written as escapes: nobody sees them in a file.
  const text = (/** @type {unknown} */ v) =>
    JSON.stringify(v).replace(/[\x7f-\xa0]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const rows = Object.entries(states).map(([name, { lines = [], facts }]) => {
    const said = packed(lines.map(id));
    return `${text(name)}: ${text(facts === undefined ? [said] : [said, facts])}`;
  });
  return `{\n"lines": [\n${[...pool.keys()].map(text).join(',\n')}\n],\n"states": {\n${rows.join(',\n')}\n}\n}\n`;
};
/** The states of the text of a file. @param {string} text @returns {Record<string, Seen>} */
const statesOf = (text) => {
  const { lines, states } = JSON.parse(text);
  const of = (/** @type {[string, unknown?]} */ [said, facts]) => ({
    lines: unpacked(said).map((n) => {
      if (lines[n] === undefined) throw new Error(`the record has no line ${n}`);
      return lines[n];
    }),
    ...(facts !== undefined && { facts }),
  });
  return Object.fromEntries(Object.entries(states).map(([name, state]) => [name, of(state)]));
};

/** The first difference of what is said in words, '' when there is none. @param {string[]} had @param {string[]} now */
const apart = (had, now) => {
  const from = had.findIndex((line, i) => line !== now[i]);
  const at = from < 0 ? had.length : from;
  if (at === had.length && at === now.length) return '';
  let same = 0;
  while (same < Math.min(had.length, now.length) - at && had.at(-1 - same) === now.at(-1 - same)) same++;
  const some = (/** @type {string[]} */ all) => {
    const part = all.slice(at, all.length - same);
    const more = part.length > 4 ? `\n         and ${part.length - 4} more` : '';
    return part.length ? part.slice(0, 4).join('\n         ') + more : 'nothing';
  };
  return `line ${at}: recorded\n         ${some(had)}\n       is\n         ${some(now)}`;
};
const asData = (/** @type {unknown} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** The record <name>.json. @param {string} name */
const recordOf = (name) => {
  /** @type {Record<string, Seen> | undefined} */
  let read;
  const states = () => {
    const file = path.join(DIR, `${name}.json`);
    if (!fs.existsSync(file)) throw new Error(`there is no record ${name}.json in test/fixtures/window-smoke/`);
    return (read ??= statesOf(fs.readFileSync(file, 'utf8')));
  };
  /** The names of the states that were asked for. @type {Set<string>} */
  const held = new Set();
  return {
    states,
    /** What of the record no check has asked for. */
    left: () => Object.keys(states()).filter((state) => !held.has(state)),
    /** @param {string} state */
    get: (state) => {
      const it = states()[state];
      if (!it) throw new Error(`${name}.json has no answer for «${state}»`);
      held.add(state);
      return it;
    },
    /** How a state differs from the recorded one, in words; '' when it does not. @param {string} state @param {Seen} now */
    differs(state, now) {
      try {
        const had = this.get(state);
        const [a, b] = [JSON.stringify(had.facts), JSON.stringify(asData(now.facts))];
        return [a === b ? '' : `recorded ${a}, is ${b}`, apart(had.lines ?? [], now.lines ?? [])]
          .filter(Boolean)
          .join('\n       ');
      } catch (e) {
        return String(e);
      }
    },
  };
};

/**
 * The calls of a step, where two of them are made by two parts of the page that do not wait for each other: which comes first
 * is chance. When each of the two is there once, they stand in the order of `pair`, in the two places they had; every other
 * call keeps its place, and a call that is missing or made twice stays so.
 * @param {string[]} calls @param {[string, string]} pair
 */
const eitherOrder = (calls, pair) => {
  const places = calls.flatMap((c, i) => (pair.includes(c) ? [i] : []));
  if (places.length !== 2 || calls[places[0]] === calls[places[1]]) return calls;
  return calls.map((c, i) => (places.includes(i) ? pair[places.indexOf(i)] : c));
};

module.exports = { DIR, ROOM, linesOf, recordOf, apart, fileOf, statesOf, eitherOrder };
