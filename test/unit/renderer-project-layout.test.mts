// The layouts of the new project page against the legacy page (docs/renderer-inventory.md P34, P35, and P19 inside a part;
// m05 S7, request 11). The geometry is renderer/layout.js itself, loaded as the page loads it; the parts and the focus are
// the functions cut out of renderer/project-page.js as text — `show`, `place`, `focusPart`, `kindOf`, `keyOf`, `findKey`,
// `restoreStep`, `layoutData`, `setLayout`, `dropInPart`, `dropTab` — and run on the same steps as
// renderer/next/src/project/layout.ts. After every step the layout, the tab on the screen, the recent tabs, the keys that
// wait, the focus before, what `layout.set` is given and the lines of the log are equal.
// Not here: the dividers and the menu as drawn (layout-view.ts), the places of site tabs (request 16).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  changed,
  cleanFr,
  clamp,
  closedIn,
  COUNT,
  dataOf,
  dragged,
  dropped,
  focused,
  fromSaved,
  FR,
  lineAt,
  lines,
  placeOf,
  partAt,
  rects,
  restored,
  shownIn,
  type State,
  type TabInfo,
} from '../../renderer/next/src/project/layout.ts';
import { LEGACY_SIDE, recorded, recordedRuns } from './legacy-record.mts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
const SRC = read('renderer/project-page.js');
const LAYOUT_JS = read('renderer/layout.js');

/** The text of renderer/project-page.js from `from` up to (not with) `to`, the first one after it. */
function cut(from: string, to: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`${from} ... ${to} is not where it was in renderer/project-page.js`);
  return SRC.slice(a, b);
}

type Old = {
  COUNT: Record<string, number>;
  FR: Record<string, number[]>;
  cleanFr: (kind: string, fr: unknown) => number[];
  rects: (kind: string, fr: number[]) => { x: number; y: number; w: number; h: number }[];
  partAt: (kind: string, fr: number[], fx: number, fy: number) => number;
  put: (el: { style: Record<string, string> }, r: unknown, pad: number) => void;
  grips: (
    box: unknown,
    kind: string,
    fr: number[],
    onMove: (f: number[]) => void,
    onEnd: (f: number[]) => void,
  ) => void;
  lines: (kind: string, fr: number[]) => unknown[];
  clamp: (kind: string, fr: number[], i: number, v: number) => number;
};
/** renderer/layout.js as the page has it; `lines` and `clamp` are shown too, the file keeps them inside. */
function oldLayout(): Old {
  const window: { Layout?: Old } = {};
  const text = LAYOUT_JS.replace('(window).Layout = { COUNT,', '(window).Layout = { lines, clamp, COUNT,');
  if (text === LAYOUT_JS) throw new Error('the export of renderer/layout.js is not where it was');
  new Function('window', 'document', text)(window, {});
  return window.Layout as Old;
}
const OLD = oldLayout();

const KINDS = ['one', 'cols2', 'cols3', 'one2', 'grid4', 'nope'];
const FRACTIONS: unknown[] = [
  undefined,
  null,
  'x',
  [],
  [0.5],
  [0.5, 0.5],
  [0.1],
  [0.9],
  [0.15],
  [0.85],
  [0.5, 0.1],
  [0.3, 0.9],
  [0.7, 0.55],
  [0.35, 0.5],
  [0.35, 0.5000000001],
  [0.2, 0.7, 0.9],
  ['a', 0.5],
  [0.123456, 0.654321],
  [Number.NaN, 0.5],
  [0.15, 0.3],
  [0.3, 0.45],
  [0.3, 0.4499],
];

describe('P34: the geometry of the layouts against renderer/layout.js', () => {
  it('P34: the number of parts and the default fractions are the same', () => {
    expect(COUNT).toEqual(OLD.COUNT);
    expect(Object.fromEntries(Object.entries(FR).map(([k, v]) => [k, [...v]]))).toEqual(OLD.FR);
  });

  it('P34: wrong fractions give the defaults, the right ones are rounded to 4 places (cleanFr)', () => {
    for (const kind of KINDS)
      for (const fr of FRACTIONS)
        expect(cleanFr(kind, fr), `${kind} ${JSON.stringify(fr)}`).toEqual(OLD.cleanFr(kind, fr));
  });

  it('P34: the rectangles of the parts, the dividers and the part under a point are the same', () => {
    for (const kind of KINDS) {
      for (const fr of [OLD.cleanFr(kind, undefined), OLD.cleanFr(kind, [0.2, 0.7]), OLD.cleanFr(kind, [0.4, 0.45])]) {
        expect(rects(kind, fr), `${kind} rects`).toEqual(OLD.rects(kind, fr));
        expect(lines(kind, fr), `${kind} lines`).toEqual(OLD.lines(kind, fr));
        for (const fx of [-0.1, 0, 0.1, fr[0] ?? 0.5, 0.5, 0.75, 1, 1.1])
          for (const fy of [-0.1, 0, 0.3, fr[1] ?? 0.5, 0.9, 1, 1.1])
            expect(partAt(kind, fr, fx, fy), `${kind} ${fx},${fy}`).toBe(OLD.partAt(kind, fr, fx, fy));
      }
    }
  });

  it('P34: a divider is kept between 0.15 and 0.85, and in 3 columns the middle part is 0.15 wide at least (clamp)', () => {
    for (const kind of KINDS)
      for (const fr of [OLD.cleanFr(kind, undefined), OLD.cleanFr(kind, [0.3, 0.6])])
        for (const i of [0, 1])
          for (const v of [-1, 0, 0.1, 0.15, 0.3, 0.5, 0.6, 0.7, 0.85, 0.9, 2, 0.123456])
            expect(clamp(kind, fr, i, v), `${kind} ${i} ${v}`).toBe(OLD.clamp(kind, fr, i, v));
  });

  it('P34: the place of a pane in a part and of a divider is what the old file writes into the style', () => {
    for (const kind of KINDS)
      for (const r of rects(kind, OLD.cleanFr(kind, undefined)))
        for (const pad of [0, 16]) {
          const el = { style: {} as Record<string, string> };
          OLD.put(el, r, pad);
          expect(placeOf(r, pad), `${kind} ${pad}`).toEqual(el.style);
        }
    // The dividers: the old file builds them in the box; the fake box keeps what was appended.
    const made: { style: Record<string, string>; className: string }[] = [];
    const doc = {
      createElement: () => ({
        style: {} as Record<string, string>,
        className: '',
        dataset: {} as Record<string, string>,
        classList: { contains: () => false, add() {}, remove() {} },
        addEventListener() {},
      }),
    };
    const old = (() => {
      const window: { Layout?: Old } = {};
      new Function('window', 'document', LAYOUT_JS)(window, doc);
      return window.Layout as Old;
    })();
    for (const kind of ['cols2', 'cols3', 'one2', 'grid4']) {
      made.length = 0;
      const fr = OLD.cleanFr(kind, [0.4, 0.6].slice(0, COUNT[kind] === 2 ? 1 : 2));
      const box = {
        querySelectorAll: () => [],
        appendChild: (e: (typeof made)[number]) => void made.push(e),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      };
      old.grips(
        box,
        kind,
        fr,
        () => {},
        () => {},
      );
      expect(
        lines(kind, fr).map((l) => lineAt(l)),
        kind,
      ).toEqual(made.map((e) => e.style));
    }
  });

  it('P34: a divider dragged to a value is kept within its limits (dragged)', () => {
    expect(dragged('cols2', [0.5], 0, 0.99)).toEqual([0.85]);
    expect(dragged('cols2', [0.5], 0, -1)).toEqual([0.15]);
    expect(dragged('cols3', [0.3, 0.6], 0, 0.8)).toEqual([0.45, 0.6]);
    expect(dragged('cols3', [0.3, 0.6], 1, 0.1)).toEqual([0.3, 0.45]);
    expect(dragged('grid4', [0.5, 0.5], 1, 0.7)).toEqual([0.5, 0.7]);
  });
});

// The same answers as data. `side` is renderer/layout.js or the new module under its names.
describe('P34: the geometry of the layouts against its record', () => {
  const record = recorded('layout-geometry');
  type Rect = { x: number; y: number; w: number; h: number };
  type Side = {
    COUNT: Readonly<Record<string, number>>;
    FR: Readonly<Record<string, readonly number[]>>;
    cleanFr: (kind: string, fr: unknown) => readonly number[];
    rects: (kind: string, fr: number[]) => readonly Rect[];
    lines: (kind: string, fr: number[]) => readonly unknown[];
    partAt: (kind: string, fr: number[], fx: number, fy: number) => number;
    clamp: (kind: string, fr: number[], i: number, v: number) => number;
    place: (r: Rect, pad: number) => unknown;
  };
  const X = [-0.1, 0, 0.1, 0.2, 0.33, 0.45, 0.5, 0.6, 0.75, 0.9, 1, 1.1];
  const V = [-1, 0, 0.1, 0.15, 0.3, 0.5, 0.6, 0.7, 0.85, 0.9, 2, 0.123456];
  const answers = (side: Side): Record<string, unknown> => {
    const out: Record<string, unknown> = { COUNT: side.COUNT, FR: side.FR };
    for (const kind of KINDS) {
      out[`${kind}: cleanFr`] = FRACTIONS.map((fr) => side.cleanFr(kind, fr));
      for (const given of [undefined, [0.2, 0.7], [0.4, 0.45]]) {
        const fr = [...side.cleanFr(kind, given)];
        const parts = side.rects(kind, fr);
        out[`${kind} ${JSON.stringify(fr)}${given ? '' : ', the default'}`] = {
          rects: parts,
          lines: side.lines(kind, fr),
          // The part under a point: a row for each height of X, a column for each width.
          partAt: X.map((fy) => X.map((fx) => side.partAt(kind, fr, fx, fy)).join(' ')),
          clamp: [0, 1].map((i) => V.map((v) => side.clamp(kind, fr, i, v))),
          style: [0, 16].map((pad) => parts.map((r) => side.place(r, pad))),
        };
      }
    }
    return out;
  };
  it(`${LEGACY_SIDE}: the recorded geometry is that of renderer/layout.js`, () => {
    const place = (r: Rect, pad: number) => {
      const el = { style: {} };
      OLD.put(el, r, pad);
      return el.style;
    };
    record.legacy(answers({ ...OLD, place }));
  });
  it('P34: the recorded fractions, rectangles, dividers, part under a point, limits and styles', () => {
    record.sameAll(answers({ COUNT, FR, cleanFr, rects, lines, partAt, clamp, place: placeOf }));
  });
  it('P34: the place of a divider as a style', () => {
    const styles = ['cols2', 'cols3', 'one2', 'grid4'].map((kind) => lines(kind, [0.4, 0.6]).map((l) => lineAt(l)));
    const down = (left: string) => ({ left, top: '0%', height: '100%' });
    const across = (left: string, width: string) => ({ left, top: '60%', width });
    expect(styles).toEqual([
      [down('40%')],
      [down('40%'), down('60%')],
      [down('40%'), across('40%', '60%')],
      [down('40%'), across('0%', '100%')],
    ]);
  });
});

// ---- The parts and the focus ------------------------------------------------------------------------------------

type Tab = { sid: string; kind: string; page: boolean; url?: string; pos?: number };
const TABS: Tab[] = [
  { sid: 'a', kind: 'shell', page: false },
  { sid: 'b', kind: 'claude', page: false },
  { sid: 'c', kind: 'shell', page: false },
  { sid: 'd', kind: 'codex', page: false },
  { sid: 'e', kind: 'claude', page: false },
  { sid: 'w', kind: 'browser', page: true, url: 'https://example.com/', pos: 2 },
  { sid: 'md', kind: 'markdown', page: true, url: 'C:/notes.md', pos: 9 },
];

type Step =
  | readonly ['layout', string, number[]?, string[]?]
  | readonly ['show', string, boolean?]
  | readonly ['close', string]
  | readonly ['part', number]
  | readonly ['drop', string, number]
  | readonly ['restore', boolean?];

type Seen = {
  lay: { kind: string; fr: number[]; parts: string[]; focus: number } | null;
  restoring: unknown[] | null;
  prevFocus: number;
  active: string;
  recent: string[];
  data: unknown;
  log: string[];
};

type Legacy = { run: (s: Step) => string[]; seen: () => Seen };
/** The legacy page with the tabs `sids` (all of `TABS` by the ids); `saved` is the layout of the file, read as the page reads it. */
function legacy(sids: readonly string[], saved: unknown, listedAlready: boolean): Legacy {
  const body = `
    let active = ''; let recent = []; let walk = null; let lay = null; let lastAgent = ''; let restoring = null; let restoreUntil = Infinity;
    let prevFocus = -1; let listed = listedAlready; let gripsFor = ''; let gripsKind = '';
    const L = Layout; const log = [];
    const tabs = new Map();
    const pane = () => ({ remove() {}, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, style: {} });
    for (const sid of sids) { const d = defs[sid]; tabs.set(sid, { sid, kind: d.kind, page: d.page ? { focus() {} } : null, url: d.url, pos: d.pos, x: null, pane: pane() }); }
    const t = { log: (m) => log.push(m) };
    const KermachSwitch = { setLog() {}, begin() {}, step(_n, f) { f(); } };
    const isAgent = () => false; const render = () => {}; const paint = () => {}; const paintWalk = () => {}; const saveLayout = () => {};
    const refocus = () => {}; const fitVisible = () => {};
    const ordered = () => {
      const l = [...tabs.values()];
      const out = l.filter((x) => !x.page);
      const pages = l.filter((x) => x.page).sort((a, b) => a.pos - b.pos || 0);
      for (const x of pages) out.splice(Math.min(x.pos, out.length), 0, x);
      return out;
    };
    ${cut('function show(sid, walking, beside) {', '/**')}
    ${cut('const setFocus = (j)', '\n')}
    ${cut('function place(sid, beside) {', '/** Whether a tab is visible')}
    ${cut('const inOther = (sid)', '\n')}
    ${cut('function focusPart(j) {', '/** The index of the part containing')}
    ${cut('const kindOf = (x)', '\n')}
    ${cut('function keyOf(sid) {', '/** The tab for a key from the file')}
    ${cut('function findKey(k) {', '/** Tabs from the layout file')}
    ${cut('function restoreStep() {', '/** The layout is written')}
    ${cut('const layoutData = () =>', '\n')}
    ${cut('function setLayout(kind, fr, kinds) {', '/** The side panel and tab strip')}
    ${cut('function dropInPart(sid, j) {', "document.addEventListener('mouseup'")}
    ${cut('function dropTab(sid) {', '/** Ctrl+Tab')}
    // The layout from the file, as the page reads it before the first tabs (project-page.js:221-228).
    if (saved && saved.kind !== 'one' && L.COUNT[saved.kind]) {
      const n = L.COUNT[saved.kind];
      lay = { kind: saved.kind, fr: L.cleanFr(saved.kind, saved.fr), parts: new Array(n).fill(''), focus: Math.min(saved.focus || 0, n - 1) };
      restoring = Array.from({ length: n }, (_, j) => (saved.parts && saved.parts[j]) || null);
    }
    return {
      run(s) {
        if (s[0] === 'layout') setLayout(s[1], s[2], s[3]);
        else if (s[0] === 'show') show(s[1], false, !!s[2]);
        else if (s[0] === 'close') dropTab(s[1]);
        else if (s[0] === 'part') focusPart(s[1]);
        else if (s[0] === 'drop') dropInPart(s[1], s[2]);
        else return restoreStep().map((x) => x.sid);
        return [];
      },
      seen: () => ({
        lay: lay && { kind: lay.kind, fr: [...lay.fr], parts: [...lay.parts], focus: lay.focus },
        restoring: restoring && [...restoring], prevFocus, active, recent: [...recent], data: layoutData(), log: [...log],
      }),
      has: (sid) => tabs.has(sid),
    };`;
  const defs = Object.fromEntries(TABS.map((x) => [x.sid, x]));
  const made = new Function('sids', 'saved', 'listedAlready', 'defs', 'Layout', body)(
    sids,
    saved,
    listedAlready,
    defs,
    OLD,
  ) as {
    run: (s: Step) => string[];
    seen: () => Seen;
    has: (sid: string) => boolean;
  };
  return {
    run: made.run,
    seen: () => JSON.parse(JSON.stringify(made.seen())) as Seen,
  };
}

/** The strip as the legacy `ordered` makes it: the terminals as they came, each site tab at its place. */
const stripOf = (alive: readonly string[]): TabInfo[] => {
  const all = TABS.filter((x) => alive.includes(x.sid));
  const out = all.filter((x) => !x.page);
  const pages = all.filter((x) => x.page).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
  for (const x of pages) out.splice(Math.min(x.pos ?? 0, out.length), 0, x);
  return out.map(({ sid, kind, page, url }) => (url === undefined ? { sid, kind, page } : { sid, kind, page, url }));
};

/** The new layout on the same steps. */
function model(sids: readonly string[], saved: unknown, listedAlready: boolean) {
  let alive = [...sids];
  let state: State = fromSaved(saved);
  const log: string[] = [];
  const run = (s: Step): string[] => {
    const strip = stripOf(alive);
    if (s[0] === 'layout') state = changed(state, strip, s[1], s[2], s[3]);
    else if (s[0] === 'show') state = shownIn(state, strip, s[1], false, !!s[2]);
    else if (s[0] === 'part') state = focused(state, s[1]);
    else if (s[0] === 'drop') {
      const r = dropped(state, strip, s[1], s[2]);
      state = r.state;
      if (r.line) log.push(r.line);
    } else if (s[0] === 'close') {
      if (!alive.includes(s[1])) return [];
      const keys = strip.map((x) => x.sid);
      alive = alive.filter((x) => x !== s[1]);
      const after = stripOf(alive);
      const r = closedIn(state, after, keys, s[1]);
      state = r.state;
      if (r.show) state = shownIn(state, after, r.show);
    } else {
      const r = restored(state, strip, listedAlready, !!s[1]);
      state = r.state;
      return [...r.put];
    }
    return [];
  };
  return {
    run,
    seen: (): Seen => ({
      lay: state.lay && {
        kind: state.lay.kind,
        fr: [...state.lay.fr],
        parts: [...state.lay.parts],
        focus: state.lay.focus,
      },
      restoring: state.restoring && [...state.restoring],
      prevFocus: state.prevFocus,
      active: state.active,
      recent: [...state.recent],
      data: JSON.parse(JSON.stringify(dataOf(state, stripOf(alive)))) as unknown,
      log: [...log],
    }),
  };
}

/** The states of a page over the steps, for the record: with the tabs each step placed and the lines it logged. */
const states = (page: Legacy, steps: readonly Step[]) => {
  let logged = 0;
  const state = (placed: readonly string[]) => {
    const seen = page.seen();
    const out = { ...seen, log: seen.log.slice(logged), placed };
    logged = seen.log.length;
    return out;
  };
  const start = state([]);
  // A close with no layout is the plain page (request 3): not asked of this model.
  return [start, steps, steps.map((s) => state(s[0] === 'close' && !page.seen().lay ? [] : page.run(s)))] as const;
};
const runs = recordedRuns('layout-runs');

/** The new page on the steps gives the recorded states; and, until S10, both pages on the same steps are equal after each. */
function same(
  steps: readonly Step[],
  sids: readonly string[] = ['a', 'b', 'c', 'd', 'e'],
  saved: unknown = null,
  listedAlready = true,
  drawn = '',
): void {
  const key = drawn || runs.key();
  // What runs the legacy page goes with it (S10): this line, and all below `runs.now`.
  runs.legacy(key, states(legacy(sids, saved, listedAlready), steps), !!drawn);
  runs.now(key, states(model(sids, saved, listedAlready), steps), !!drawn);

  const old = legacy(sids, saved, listedAlready);
  const now = model(sids, saved, listedAlready);
  expect(now.seen(), 'at the start').toEqual(old.seen());
  steps.forEach((s, n) => {
    const where = `after step ${n + 1}: ${JSON.stringify(s)}`;
    // A close with no layout is the plain page (request 3): not asked of this model.
    if (s[0] === 'close' && !old.seen().lay) return;
    const was = old.run(s);
    const got = now.run(s);
    expect(got, `${where}: placed`).toEqual(was);
    expect(now.seen(), where).toEqual(old.seen());
  });
}

/**
 * Steps drawn from a fixed seed, so a red run can be read again. `kind` is the layout at the start: a click falls only on a
 * part that is there.
 */
function drawn(seed: number, n: number, kind = 'one'): Step[] {
  let x = seed;
  let parts = COUNT[kind] as number;
  const rnd = (k: number) => {
    x = (x * 1103515245 + 12345) % 2147483648;
    // The low bits of such a generator hardly change: the high ones are drawn, as in renderer-project-list-legacy.test.mts.
    return Math.floor(x / 65536) % k;
  };
  const sid = () => (TABS[rnd(TABS.length)] as Tab).sid;
  const kinds = ['one', 'cols2', 'cols3', 'one2', 'grid4'];
  const out: Step[] = [];
  for (let i = 0; i < n; i++) {
    const r = rnd(24);
    if (r < 7) {
      const to = r < 5 ? (kinds[rnd(5)] as string) : (kinds[1 + rnd(4)] as string);
      parts = COUNT[to] as number;
      if (r < 5) out.push(['layout', to]);
      else
        out.push([
          'layout',
          to,
          [0.3 + rnd(40) / 100, 0.4 + rnd(40) / 100],
          ['terminal', 'claude', '', 'codex'].slice(rnd(2)),
        ]);
    } else if (r < 12) out.push(['show', sid(), rnd(3) === 0]);
    else if (r < 15) out.push(['close', sid()]);
    else if (r < 19) out.push(['part', rnd(parts)]);
    else if (r < 22) out.push(['drop', sid(), rnd(4)]);
    else out.push(['restore']);
  }
  return out;
}

const FIVE = ['a', 'b', 'c', 'd', 'e'];
const ALL = [...FIVE, 'w', 'md'];

describe('the layouts of the new page against the legacy page', () => {
  it('P34: the five layouts take the tabs on the screen first, then the recent ones, then the strip; "Single" gives them back', () => {
    for (const kind of ['cols2', 'cols3', 'one2', 'grid4', 'one'])
      same([
        ['show', 'c'],
        ['show', 'b'],
        ['layout', kind],
        ['show', 'e'],
        ['layout', 'one'],
        ['layout', kind],
      ]);
    same(
      [
        ['layout', 'cols3'],
        ['layout', 'grid4'],
        ['layout', 'cols2'],
        ['layout', 'one'],
      ],
      ALL,
    );
  });

  it('P34: a preset gives each part the first tab of its kind, the one open now going first; none leaves the part empty', () => {
    same([
      ['show', 'd'],
      ['layout', 'cols3', [0.2, 0.7], ['claude', 'terminal', 'codex']],
    ]);
    same([['layout', 'grid4', [0.4, 0.6], ['codex', 'codex', 'terminal', '']]]);
    same(
      [
        ['show', 'w'],
        ['layout', 'cols2', undefined, ['browser', 'markdown']],
      ],
      ALL,
    );
    same([['layout', 'cols2', [0.99], ['terminal', 'terminal']]]);
  });

  it('P34: the focused part receives a new tab; a tab that is in a part gets the focus; the part before is remembered (place, focusPart)', () => {
    same([
      ['layout', 'cols3'],
      ['show', 'd'],
      ['part', 2],
      ['show', 'e'],
      ['show', 'a'],
      ['part', 0],
      ['part', 1],
      ['part', 5],
      ['part', -1],
    ]);
  });

  it('P34: a page opened from a site goes beside the focused page: where the focus was before it, else the first part that is not a page (t398)', () => {
    same(
      [
        ['layout', 'cols3'],
        ['show', 'w'],
        ['show', 'md', true],
        ['part', 2],
        ['show', 'w', true],
        ['show', 'a', true],
      ],
      ALL,
    );
    same(
      [
        ['layout', 'cols2'],
        ['show', 'w'],
        ['show', 'md', true],
        ['show', 'a'],
      ],
      ALL,
    );
  });

  it('P34: a tab dropped into a part swaps with the tab there, or takes the place of the previous one; the line of the log says so (dropInPart)', () => {
    same([
      ['layout', 'cols2'],
      ['drop', 'a', 1],
      ['drop', 'a', 1],
      ['drop', 'e', 0],
      ['drop', 'zz', 0],
      ['drop', 'a', 7],
      ['drop', 'a', -1],
    ]);
    same([
      ['layout', 'grid4'],
      ['drop', 'c', 3],
      ['drop', 'b', 3],
      ['drop', 'd', 2],
      ['drop', 'a', 0],
    ]);
  });

  it('P19: a closed tab in the focused part gives it to a recent tab, else the next, else the one before, that is not in another part; in another part, that part is empty', () => {
    same([
      ['layout', 'cols2'],
      ['close', 'a'],
      ['close', 'c'],
      ['part', 1],
      ['close', 'e'],
    ]);
    same([
      ['layout', 'cols3'],
      ['close', 'b'],
      ['close', 'a'],
      ['close', 'c'],
      ['close', 'd'],
      ['close', 'e'],
    ]);
    same(
      [
        ['layout', 'grid4'],
        ['part', 3],
        ['close', 'd'],
        ['show', 'e'],
        ['close', 'e'],
        ['close', 'zz'],
      ],
      ALL,
    );
    same(
      [
        ['layout', 'cols2'],
        ['show', 'w'],
        ['close', 'w'],
        ['show', 'md'],
        ['close', 'a'],
      ],
      ALL,
    );
  });

  it('P35: the layout of the file is read before the tabs; each key finds its tab by sid, by the address of a page, or by kind and index after a daemon restart', () => {
    const saved = {
      v: 1,
      kind: 'cols3',
      fr: [0.2, 0.7],
      parts: [
        { sid: 'zz', kind: 'claude', n: 1 },
        { sid: 'c', kind: 'shell', n: 1 },
        { sid: 'old', kind: 'browser', url: 'https://example.com/' },
      ],
      focus: 1,
    };
    same([['restore'], ['layout', 'cols2'], ['restore']], ALL, saved);
    same([['restore'], ['show', 'a'], ['restore']], ['a', 'b', 'c'], saved, false);
    same([['restore'], ['restore', true], ['show', 'a']], FIVE, saved, false);
    // A part that is left with its key still gives it to the file.
    same([['restore'], ['drop', 'a', 1], ['restore']], ['a', 'b'], saved);
  });

  it('P35: what is written is the kind, the fractions, the key of each part and the focus; a part whose tab did not come keeps its key', () => {
    const saved = { v: 1, kind: 'cols2', fr: [0.4], parts: [{ sid: 'x', kind: 'codex', n: 0 }, null], focus: 5 };
    same([['restore'], ['show', 'a'], ['layout', 'one'], ['show', 'b']], FIVE, saved);
    same([['restore']], FIVE, { v: 1, kind: 'one' });
    same([['restore']], FIVE, { v: 1, kind: 'nope', parts: [] });
    same(
      [
        ['layout', 'cols2'],
        ['layout', 'cols3'],
      ],
      ['a'],
      null,
    );
  });

  it('P34, P35: a thousand steps drawn from a seed give the same layout, parts, focus and file on both pages', () => {
    for (const seed of [1, 2, 3, 4, 5, 6])
      same(
        drawn(seed, 200, seed % 2 ? 'one2' : 'one'),
        ALL,
        seed % 2
          ? {
              v: 1,
              kind: 'one2',
              fr: [0.5, 0.4],
              parts: [{ sid: 'b', kind: 'claude', n: 0 }, null, { sid: 'd', kind: 'codex', n: 0 }],
              focus: 2,
            }
          : null,
        seed % 3 !== 0,
        `seed ${seed}`,
      );
    // Forty steps to be read.
    same(drawn(7, 40), ALL);
  });
});
