// What the legacy pages painted and asked in the checks of this folder, kept as data in test/fixtures/legacy-smoke/ (Migration 05
// S10: both legacy pages go in one release, and the phases `-old` with them). The same rule as test/unit/legacy-record.mts:
//   - the new page is held to the record; that needs nothing of the legacy pages and stays;
//   - a phase `-old` (and the legacy side of settings-next.cjs) is held to the same record. It goes with the legacy pages (S10),
//     and so do `RECORDING`, `make` and `save` here.
// A record is written only from the legacy page, and only when asked. The projects window is as wide as the screen lets it be, so
// it is recorded for the screens of a desk and of the runners of CI (`screen` below):
//   KERMACH_RECORD_LEGACY=1 SMOKE_ONLY=list,side,menu,settings,own node test/smoke/run-pages.cjs
//   KERMACH_RECORD_LEGACY=1 SMOKE_SCREEN=1024x728 SMOKE_ONLY=list,side node test/smoke/run-pages.cjs
// A record that is missing, or has no answer for a state, is red: it is never made on the way.
//
// What is kept does not depend on the fonts, the scale and the paths of a machine: the elements in their order, their classes,
// attributes, tooltips and words, what a field holds, the focus, the colours, and what a check adds (the calls of main, the files).
// Places, sizes, fonts and the other styles are not here: only the comparison with the live legacy page saw them.
//
// The file. `lines`: an element as `tag#id.classes [attributes] {tooltip} "words" = value`; an icon is one line with a digest of its
// shapes. `colours`: `words; on background; border …`. `nodes`: an element of a drawing, "line.colours", then its children as
// numbers of nodes. `states`: the nodes at the top of the drawing, and the facts. A changed word is a change of one line.
'use strict';
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'fixtures', 'legacy-smoke');
const RECORDING = process.env.KERMACH_RECORD_LEGACY === '1';

/** @typedef {Record<string, any>} Painted an element of painted.cjs or of settings-next.cjs */
/** @typedef {{ s: string, c: string, kids: Drawn[] }} Drawn an element: its line, its colours, what is inside */
/** @typedef {{ draw?: Drawn[], facts?: unknown }} Seen */

const digest = (/** @type {unknown} */ v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 8);

/** The colours of a style: #rrggbb, #rrggbb/.5 with its opacity, `none`. @param {string} css */
const colour = (css) =>
  css.replace(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/g, (_, r, g, b, a) => {
    if (a === '0') return 'none';
    const hex = [r, g, b].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return `#${hex}${a === undefined ? '' : `/${a.replace(/^0/, '')}`}`;
  });
/** The colours a person sees of an element. The colour of words is told only of an element that has some. @param {Painted} i @param {boolean} svg */
const coloursOf = (i, svg) => {
  const out = [];
  if (i.text || 'value' in i) out.push(colour(i.color));
  if (svg) out.push(`fill ${colour(i.fill)}`, `stroke ${colour(i.stroke)}`);
  const ground = colour(i['background-color']);
  if (ground !== 'none') out.push(`on ${ground}`);
  if (i['background-image'] !== 'none') out.push(`image ${colour(i['background-image'])}`);
  // The width of a border is rounded by the scale of the screen: only whether there is one.
  const sides = ['top', 'right', 'bottom', 'left'].map((side) => {
    const [, width, style, tone] = /^([\d.]+)px (\w+) (.*)$/.exec(i[`border-${side}`]) || [];
    return !Number(width) || style === 'none' ? '-' : colour(String(tone));
  });
  if (sides.some((x) => x !== '-')) out.push(`border ${new Set(sides).size === 1 ? sides[0] : sides.join(' ')}`);
  if (i['box-shadow'] !== 'none') out.push(`shadow ${colour(i['box-shadow'])}`);
  if (i.opacity !== '1') out.push(`opacity ${i.opacity}`);
  return out.join('; ');
};
/** The line of an element. @param {Painted} i @param {string} own its tag, id and classes @param {boolean} root */
const lineOf = (i, own, root) =>
  [
    own,
    i.attrs && `[${i.attrs}]`,
    i.title && `{${i.title}}`,
    i.text && `"${i.text}"`,
    'value' in i && `= ${i.value}`,
    i.checked && 'checked',
    i.disabled && 'disabled',
    i.focus && 'focus',
    i.visibility !== 'visible' && 'invisible',
    root && i.display === 'none' && 'not shown',
  ]
    .filter(Boolean)
    .join(' ');

/** What is painted, as it is kept. @param {Painted[]} painted @returns {Drawn[]} */
const drawingOf = (painted) => {
  /** @type {Drawn[]} */
  const top = [];
  /** The elements around the next one, from the top. @type {Drawn[]} */
  let around = [];
  /** @type {{ deep: number, node: Drawn, inside: unknown[], tones: Set<string> } | null} */
  let icon = null;
  const end = () => {
    if (icon?.inside.length) {
      icon.node.s += ` ${digest(icon.inside)}`;
      icon.node.c = [...icon.tones].join(' + ');
    }
    icon = null;
  };
  for (const i of painted) {
    // "/div#bar[1]/span#barTools[0]/button": the last name is the element's own, `[1]` is its place in the parent.
    const names = String(i.name).split('/');
    const own = String(names.at(-1));
    const deep = Math.max(names.length - 2, 0);
    if (icon && deep > icon.deep) {
      icon.inside.push([names.slice(icon.deep + 2).join('/'), i.attrs, i.text]);
      icon.tones.add(coloursOf(i, true));
      continue;
    }
    end();
    const svg = /^svg\b/.test(own);
    // What has no styles is a word of the check itself: "no #error", the language of the page.
    const plain = !i.display;
    const node = {
      s: plain ? [own, i.lang].filter(Boolean).join(' ') : lineOf(i, own, !deep),
      c: plain ? '' : coloursOf(i, svg),
      kids: [],
    };
    around = around.slice(0, deep);
    (around.at(-1)?.kids ?? top).push(node);
    around.push(node);
    if (svg) icon = { deep, node, inside: [], tones: new Set([node.c]) };
  }
  end();
  return top;
};
/** Without the elements that `out` names, with all that is in them. @param {Drawn[]} draw @param {(line: string) => boolean} out @returns {Drawn[]} */
const without = (draw, out) => draw.filter((n) => !out(n.s)).map((n) => ({ ...n, kids: without(n.kids, out) }));
/** The first element that `is` names, wherever it is. @param {Drawn[]} draw @param {(line: string) => boolean} is @returns {Drawn | undefined} */
const find = (draw, is) => {
  for (const n of draw) {
    const it = is(n.s) ? n : find(n.kids, is);
    if (it) return it;
  }
  return undefined;
};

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

/** @typedef {Record<string, Record<string, Seen>>} States by the screen, then by the name of the state */
/** The text of a file. @param {States} states */
const fileOf = (states) => {
  const pools = { lines: new Map(), colours: new Map(), nodes: new Map() };
  const id = (/** @type {Map<string, number>} */ pool, /** @type {string} */ text) => {
    if (!pool.has(text)) pool.set(text, pool.size);
    return Number(pool.get(text));
  };
  /** @param {Drawn[]} draw @returns {string} */
  const put = (draw) =>
    packed(
      draw.map((n) => {
        const inside = put(n.kids);
        return id(pools.nodes, `${id(pools.lines, n.s)}.${id(pools.colours, n.c)}${inside && ` ${inside}`}`);
      }),
    );
  // DEL, C1 and the no-break space are written as escapes: nobody sees them in a file.
  const text = (/** @type {unknown} */ v) =>
    JSON.stringify(v).replace(/[\x7f-\xa0]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const block = (/** @type {string[]} */ rows, /** @type {string} */ ends) =>
    `${ends[0]}${rows.length ? `\n${rows.join(',\n')}\n` : ''}${ends[1]}`;
  const told = Object.keys(states)
    .sort()
    .map((screen) => {
      const rows = Object.entries(states[screen] ?? {}).map(
        ([name, { draw = [], facts }]) =>
          `${text(name)}: ${text(facts === undefined ? [put(draw)] : [put(draw), facts])}`,
      );
      return `${text(screen)}: ${block(rows, '{}')}`;
    });
  const pool = (/** @type {'lines' | 'colours' | 'nodes'} */ name) =>
    `${text(name)}: ${block([...pools[name].keys()].map(text), '[]')}`;
  return `${block([pool('lines'), pool('colours'), pool('nodes'), `"states": ${block(told, '{}')}`], '{}')}\n`;
};
/** The states of the text of a file. @param {string} text @returns {States} */
const statesOf = (text) => {
  const { lines, colours, nodes, states } = JSON.parse(text);
  /** @param {string} numbers @returns {Drawn[]} */
  const get = (numbers) =>
    unpacked(numbers).map((n) => {
      const [, s, c, inside] = /^(\d+)\.(\d+)(?: (.*))?$/.exec(nodes[n]) || [];
      if (!s || !c) throw new Error(`the record has no node ${n}`);
      return { s: lines[Number(s)], c: colours[Number(c)], kids: get(inside ?? '') };
    });
  return Object.fromEntries(
    Object.entries(states).map(([screen, all]) => [
      screen,
      Object.fromEntries(
        Object.entries(/** @type {Record<string, [string, unknown?]>} */ (all)).map(([name, [draw, facts]]) => [
          name,
          { draw: get(draw), ...(facts !== undefined && { facts }) },
        ]),
      ),
    ]),
  );
};

/** The elements one under another: each with its colours. @param {Drawn[]} draw @param {string} [deep] @returns {string[]} */
const told = (draw, deep = '') =>
  draw.flatMap((n) => [`${deep}${n.s}${n.c && ` | ${n.c}`}`, ...told(n.kids, `${deep}  `)]);
/** The first difference of two drawings in words, '' when there is none. @param {Drawn[]} had @param {Drawn[]} now */
const apart = (had, now) => {
  const [a, b] = [told(had), told(now)];
  const from = a.findIndex((line, i) => line !== b[i]);
  const at = from < 0 ? a.length : from;
  if (at === a.length && at === b.length) return '';
  let same = 0;
  while (same < Math.min(a.length, b.length) - at && a.at(-1 - same) === b.at(-1 - same)) same++;
  const some = (/** @type {string[]} */ all) => {
    const part = all.slice(at, all.length - same);
    const more = part.length > 4 ? `\n         and ${part.length - 4} more` : '';
    return part.length ? part.slice(0, 4).join('\n         ') + more : 'nothing';
  };
  return `element ${at}: recorded\n         ${some(a)}\n       is\n         ${some(b)}`;
};
const asData = (/** @type {unknown} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * The record test/fixtures/legacy-smoke/<name>.json. `screen`: what of the screen the states depend on (the width it lets the
 * projects window have); a record that does not depend on it has none.
 * @param {string} name @param {string} [screen]
 */
const recordOf = (name, screen = 'any') => {
  const file = path.join(DIR, `${name}.json`);
  /** @type {States | undefined} */
  let read;
  const all = () => {
    if (!fs.existsSync(file)) throw new Error(`there is no record ${name}.json in test/fixtures/legacy-smoke/`);
    return (read ??= statesOf(fs.readFileSync(file, 'utf8')));
  };
  const states = () => {
    const mine = all()[screen];
    if (!mine) throw new Error(`${name}.json has no states for ${screen}, only for ${Object.keys(all()).join(', ')}`);
    return mine;
  };
  /** @type {Record<string, Seen>} */
  const made = {};
  return {
    states,
    /** @param {string} state */
    get: (state) => {
      const it = states()[state];
      if (!it) throw new Error(`${name}.json has no answer for «${state}»`);
      return it;
    },
    /** How a state differs from the recorded one, in words; '' when it does not. @param {string} state @param {Seen} now */
    differs: (state, now) => {
      try {
        const had = states()[state];
        if (!had) return `${name}.json has no answer for «${state}»`;
        const [a, b] = [JSON.stringify(had.facts), JSON.stringify(asData(now.facts))];
        return [a === b ? '' : `recorded ${a}, is ${b}`, apart(had.draw ?? [], now.draw ?? [])]
          .filter(Boolean)
          .join('\n       ');
      } catch (e) {
        return String(e);
      }
    },
    /** A state of the legacy page, for `save`. @param {string} state @param {Seen} now */
    make: (state, now) => {
      if (state in made) throw new Error(`${name}: «${state}» is recorded twice`);
      made[state] = now;
    },
    /** Writes what was made; the states for other screens stay. Only from the legacy page, and only when asked. */
    save: () => {
      if (!RECORDING) throw new Error('a record is written with KERMACH_RECORD_LEGACY=1');
      const rest = fs.existsSync(file) ? all() : {};
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file, fileOf({ ...rest, [screen]: made }));
      read = undefined;
    },
  };
};

module.exports = { DIR, RECORDING, recordOf, drawingOf, without, find, apart, fileOf, statesOf };
