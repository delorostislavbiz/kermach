// The layouts of the project page (docs/renderer-inventory.md P34, P35, and P19 inside a part; m05 S7, request 11) held to
// what the legacy page answered: its geometry (test/fixtures/legacy-pages/layout-geometry.json) and its states over the same
// steps (layout-runs.json). After every step the layout, the tab on the screen, the recent tabs, the keys that wait, the
// focus before, what `layout.set` is given and the lines of the log are the recorded ones.
// Not here: the dividers and the menu as drawn (layout-view.ts), the places of site tabs (request 16).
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
import { paneCorners } from '../../renderer/next/src/project/layout-view.ts';
import { recorded, recordedRuns } from './legacy-record.mts';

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

describe('P34: a divider of the layouts', () => {
  it('P34: a divider dragged to a value is kept within its limits (dragged)', () => {
    expect(dragged('cols2', [0.5], 0, 0.99)).toEqual([0.85]);
    expect(dragged('cols2', [0.5], 0, -1)).toEqual([0.15]);
    expect(dragged('cols3', [0.3, 0.6], 0, 0.8)).toEqual([0.45, 0.6]);
    expect(dragged('cols3', [0.3, 0.6], 1, 0.1)).toEqual([0.3, 0.45]);
    expect(dragged('grid4', [0.5, 0.5], 1, 0.7)).toEqual([0.5, 0.7]);
  });
});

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

/** The strip of the page: the terminals as they came, each site tab at its place. */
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
const states = (page: ReturnType<typeof model>, steps: readonly Step[]) => {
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

/** The page on the steps gives the recorded states. */
function same(
  steps: readonly Step[],
  sids: readonly string[] = ['a', 'b', 'c', 'd', 'e'],
  saved: unknown = null,
  listedAlready = true,
  drawn = '',
): void {
  const key = drawn || runs.key();
  runs.now(key, states(model(sids, saved, listedAlready), steps), !!drawn);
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

describe('the layouts of the page against the runs of the legacy page', () => {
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

  // The name is a key of layout-runs.json: the two pages were run side by side when it was recorded.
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

it('only a part in a lower corner of the area has that corner round, whatever the dividers are', () => {
  const none = { '--pane-left': '0', '--pane-right': '0' };
  const [left, right] = [
    { ...none, '--pane-left': '1' },
    { ...none, '--pane-right': '1' },
  ];
  const corners = (kind: string, fr: readonly number[]) => {
    const parts = rects(kind, fr).map((_r, i) => `s${i}`);
    return parts.map((sid) => paneCorners({ kind, fr, parts, focus: 0 } as never, sid));
  };
  for (const a of [0.15, 0.3333, 0.5, 0.8499]) {
    expect(corners('cols2', [a])).toEqual([left, right]);
    expect(corners('cols3', [a / 2, 0.8501])).toEqual([left, none, right]);
    expect(corners('one2', [a, 0.4567])).toEqual([left, none, right]);
    expect(corners('grid4', [a, 0.4567])).toEqual([none, none, left, right]);
  }
  expect(paneCorners(null, 's0')).toEqual({});
});
