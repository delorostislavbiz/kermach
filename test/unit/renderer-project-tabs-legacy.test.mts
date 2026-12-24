// The tab model of the new project page against the legacy functions (docs/renderer-inventory.md P19, P24, P36, P37;
// m05 S7, request 3). The old functions are cut out of renderer/project-page.js as text — `show`, `dropTab`,
// `walkRecent`, `walkCommit`, `walkCancel`, `stepTab`, `moveTab`, `markSeen` and the line of `render` that calls it,
// `syncSoon` — and run on the same steps as renderer/next/src/project/tabs.ts. After every step the tab on the screen,
// the recent tabs, the order, the walk, the reorder sent to main and the "looked at" marks are equal.
// Not here: the layout (the parts of P19 and P36: request 11) and the site tabs with their places (request 16).
import fs from 'node:fs';
import path from 'node:path';
import { Effect } from 'effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Tab } from '../../renderer/next/src/adapter/terminals.ts';
import { call } from '../../renderer/next/src/adapter/call.ts';
import { GAP_MS, heldPublisher } from '../../renderer/next/src/adapter/events.ts';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import {
  closed,
  listed,
  looked,
  moved,
  NO_TABS,
  reorderOf,
  shown,
  stepped,
  type Tabs,
  walkCancelled,
  walked,
  walkEnded,
} from '../../renderer/next/src/project/tabs.ts';
import { recordedRuns } from './legacy-record.mts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'renderer', 'project-page.js'), 'utf8').replaceAll('\r\n', '\n');

/** The text of renderer/project-page.js from `from` up to (not with) `to`, the first one after it. */
function cut(from: string, to: string): string {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`${from} ... ${to} is not where it was in renderer/project-page.js`);
  return SRC.slice(a, b);
}

/** The line of `render` that tells the daemon a tab was looked at (project-page.js:851). */
const SEEN_LINE = 'if (active !== seenSid) { seenSid = active; markSeen(); }';

type Legacy = {
  show: (sid: string) => void;
  dropTab: (sid: string) => void;
  walkRecent: (dir: number) => void;
  walkCommit: () => void;
  walkCancel: () => void;
  stepTab: (dir: number) => void;
  moveTab: (sid: string, at: number) => void;
  focus: () => void;
  blur: () => void;
  state: () => {
    active: string;
    recent: string[];
    order: string[];
    walk: { list: string[]; i: number; from: string } | null;
  };
  seen: string[];
  reorders: string[][];
};

/** The legacy page with terminal tabs `sids`, no layout, no site tabs, the old frame; the first tab shown as at the start. */
function legacy(sids: readonly string[]): Legacy {
  if (!SRC.includes(SEEN_LINE)) throw new Error('the "looked at" line of render is not where it was');
  const body = `
    let active = ''; let recent = []; let walk = null; let lay = null; let lastAgent = ''; let seenSid = ''; let focused = true;
    const seen = []; const reorders = [];
    const tabs = new Map();
    const pane = () => ({ remove() {}, classList: { toggle() {} } });
    for (const sid of sids) tabs.set(sid, { sid, x: null, page: null, pane: pane() });
    const document = { hasFocus: () => focused, documentElement: { dataset: { ui: '' } } };
    const t = { log() {}, term: { seen: (sid) => seen.push(sid), reorder: (o) => { reorders.push(o); return Promise.resolve({}); } } };
    const KermachSwitch = { setLog() {}, begin() {}, step(_n, f) { f(); } };
    ${cut('const isAgent = (x)', '\n')}
    ${cut('const inOther = (sid)', '\n')}
    ${cut('const frameOn = () =>', '\n')}
    const place = () => {}; const paintWalk = () => {}; const paint = () => {}; const saveLayout = () => {};
    const ordered = () => [...tabs.values()];
    const render = () => { ${SEEN_LINE} };
    ${cut('function markSeen() {', "window.addEventListener('focus'")}
    ${cut('function show(sid, walking, beside) {', '/**')}
    ${cut('function dropTab(sid) {', '/** Ctrl+Tab')}
    ${cut('function walkRecent(dir) {', '/**')}
    ${cut('function walkCommit() {', '/** Esc')}
    ${cut('function walkCancel() {', '// The Ctrl release')}
    ${cut('function stepTab(dir) {', '// A right click')}
    ${cut('function moveTab(sid, at) {', "document.addEventListener('mousedown'")}
    if (sids.length) show(sids[0]);
    return {
      show, dropTab, walkRecent, walkCommit, walkCancel, stepTab, moveTab,
      // The window's focus event calls markSeen (project-page.js:87); a blur cancels the walk (:1047).
      focus: () => { focused = true; markSeen(); },
      blur: () => { focused = false; walkCancel(); },
      state: () => ({ active, recent: [...recent], order: ordered().map((x) => x.sid), walk: walk && { list: [...walk.list], i: walk.i, from: walk.from } }),
      seen, reorders,
    };`;
  return new Function('sids', body)(sids) as Legacy;
}

const tab = (sid: string): Tab => ({
  sid,
  kind: 'shell',
  title: sid,
  color: '',
  runs: '',
  icon: '',
  bypass: false,
  warm: false,
  warmLast: null,
  state: '',
  alive: true,
  hidden: false,
  connecting: false,
  failed: false,
  notice: '',
});

type Step =
  | readonly ['show', string]
  | readonly ['close', string]
  | readonly ['walk', 1 | -1]
  | readonly ['commit']
  | readonly ['cancel']
  | readonly ['step', 1 | -1]
  | readonly ['move', string, number]
  | readonly ['focus']
  | readonly ['blur'];

/** The new model on the same steps, with what the page sends: the "looked at" marks and the new orders. */
function model(sids: readonly string[]) {
  let tabs: Tabs = listed(NO_TABS, sids.map(tab));
  let focused = true;
  const seen: string[] = [];
  const reorders: string[][] = [];
  const look = () => {
    const r = looked(tabs, focused);
    tabs = r.tabs;
    if (r.tell) seen.push(r.tell);
  };
  look();
  const run = (s: Step): void => {
    const before = tabs;
    if (s[0] === 'show') tabs = shown(tabs, s[1]);
    else if (s[0] === 'close') tabs = closed(tabs, s[1]);
    else if (s[0] === 'walk') tabs = walked(tabs, s[1]);
    else if (s[0] === 'commit') tabs = walkEnded(tabs);
    else if (s[0] === 'cancel') tabs = walkCancelled(tabs);
    else if (s[0] === 'step') tabs = stepped(tabs, s[1]);
    else if (s[0] === 'move') {
      tabs = moved(tabs, s[1], s[2]);
      if (tabs !== before) reorders.push([...reorderOf(tabs)]);
    } else if (s[0] === 'focus') {
      focused = true;
      // What the window's focus event sends: the open tab, whether or not it was told before.
      if (tabs.active) seen.push(tabs.active);
    } else {
      focused = false;
      tabs = walkCancelled(tabs);
    }
    look();
  };
  return {
    run,
    state: () => ({
      active: tabs.active,
      recent: [...tabs.recent],
      order: [...tabs.order],
      walk: tabs.walk && { list: [...tabs.walk.list], i: tabs.walk.i, from: tabs.walk.from },
    }),
    seen,
    reorders,
  };
}

const legacyRun = (old: Legacy, s: Step): void => {
  if (s[0] === 'show') old.show(s[1]);
  else if (s[0] === 'close') old.dropTab(s[1]);
  else if (s[0] === 'walk') old.walkRecent(s[1]);
  else if (s[0] === 'commit') old.walkCommit();
  else if (s[0] === 'cancel') old.walkCancel();
  else if (s[0] === 'step') old.stepTab(s[1]);
  else if (s[0] === 'move') old.moveTab(s[1], s[2]);
  else if (s[0] === 'focus') old.focus();
  else old.blur();
};

/** The states of a page over the steps, for the record: with what each step told and sent. */
const states = (page: Pick<Legacy, 'state' | 'seen' | 'reorders'>, steps: readonly Step[], run: (s: Step) => void) => {
  let [seen, reorders] = [0, 0];
  const state = () => {
    const out = { ...page.state(), looked: page.seen.slice(seen), sent: page.reorders.slice(reorders) };
    [seen, reorders] = [page.seen.length, page.reorders.length];
    return out;
  };
  const start = state();
  return [start, steps, steps.map((s) => (run(s), state()))] as const;
};
const runs = recordedRuns('tabs-runs');

/** The new page on the steps gives the recorded states; and, until S10, both pages on the same steps are equal after each. */
const same = (sids: readonly string[], steps: readonly Step[], drawn = ''): void => {
  const key = drawn || runs.key();
  // What runs the legacy page goes with it (S10): from here to the next blank line, and all below `runs.now`.
  const was = legacy(sids);
  runs.legacy(
    key,
    states(was, steps, (s) => legacyRun(was, s)),
    !!drawn,
  );

  const page = model(sids);
  runs.now(key, states(page, steps, page.run), !!drawn);

  const old = legacy(sids);
  const now = model(sids);
  expect(now.state(), 'at the start').toEqual(old.state());
  steps.forEach((s, n) => {
    legacyRun(old, s);
    now.run(s);
    const where = `after step ${n + 1}: ${JSON.stringify(s)}`;
    expect(now.state(), where).toEqual(old.state());
    expect(now.seen, `${where}: looked at`).toEqual(old.seen);
    expect(now.reorders, `${where}: reorder`).toEqual(old.reorders);
  });
};

/** Steps drawn from a fixed seed, so a red run can be read again. */
function drawn(seed: number, sids: readonly string[], n: number): Step[] {
  let x = seed;
  const rnd = (k: number) => {
    x = (x * 1103515245 + 12345) % 2147483648;
    // The low bits of such a generator hardly change: the high ones are drawn, as in renderer-project-list-legacy.test.mts.
    return Math.floor(x / 65536) % k;
  };
  const pick = () => sids[rnd(sids.length)] as string;
  const out: Step[] = [];
  for (let i = 0; i < n; i++) {
    const r = rnd(20);
    if (r < 3) out.push(['show', pick()]);
    else if (r < 4) out.push(['close', pick()]);
    else if (r < 9) out.push(['walk', rnd(4) === 0 ? -1 : 1]);
    else if (r < 11) out.push(['commit']);
    else if (r < 12) out.push(['cancel']);
    else if (r < 14) out.push(['step', rnd(2) ? 1 : -1]);
    else if (r < 17) out.push(['move', pick(), rnd(sids.length + 1)]);
    else if (r < 18) out.push(['blur']);
    else out.push(['focus']);
  }
  return out;
}

const FIVE = ['a', 'b', 'c', 'd', 'e'];

describe('the tab model against the legacy page', () => {
  it('P19: a closed tab gives its place to the one open before it, else the next, else the one before (t76)', () => {
    same(FIVE, [
      ['show', 'c'],
      ['show', 'e'],
      ['close', 'e'],
    ]);
    same(FIVE, [
      ['close', 'a'],
      ['close', 'b'],
    ]);
    same(FIVE, [
      ['show', 'e'],
      ['close', 'e'],
      ['close', 'a'],
    ]);
    same(
      ['a'],
      [
        ['close', 'a'],
        ['walk', 1],
        ['step', 1],
      ],
    );
    same(FIVE, [
      ['show', 'c'],
      ['close', 'a'],
      ['close', 'x'],
    ]);
    // No recent tab left: the next one, not the one before.
    same(FIVE, [
      ['show', 'c'],
      ['close', 'a'],
      ['close', 'c'],
    ]);
    same(FIVE, [
      ['show', 'e'],
      ['close', 'a'],
      ['close', 'e'],
    ]);
  });

  it('P36: Ctrl+Tab walks the recent tabs, then the ones never opened; the release keeps it, Esc goes back (t78)', () => {
    same(FIVE, [['show', 'c'], ['show', 'b'], ['walk', 1], ['walk', 1], ['walk', 1], ['commit'], ['walk', 1]]);
    same(FIVE, [['show', 'd'], ['walk', 1], ['walk', 1], ['cancel']]);
    same(FIVE, [['walk', -1], ['walk', -1], ['commit'], ['walk', 1], ['commit']]);
    same(['a'], [['walk', 1], ['commit'], ['cancel']]);
    same(FIVE, [['walk', 1], ['close', 'a'], ['walk', 1], ['blur'], ['focus']]);
  });

  it('P36: Ctrl+PgUp and Ctrl+PgDn step to the neighbour, wrapping (t228)', () => {
    same(FIVE, [
      ['step', -1],
      ['step', -1],
      ['step', 1],
      ['step', 1],
      ['step', 1],
    ]);
    same(
      ['a', 'b'],
      [
        ['walk', 1],
        ['step', 1],
        ['walk', 1],
      ],
    );
  });

  it('P20: a tab dropped at a place is one new order sent to main; the same place sends nothing (t211)', () => {
    same(FIVE, [
      ['move', 'e', 0],
      ['move', 'a', 5],
      ['move', 'c', 2],
      ['move', 'c', 3],
      ['step', 1],
      ['walk', 1],
    ]);
    same(FIVE, [['walk', 1], ['move', 'b', 4], ['commit']]);
  });

  it('P24: the open tab is told once per change, and not while the window is not in focus (t1470, t154)', () => {
    same(FIVE, [['show', 'b'], ['show', 'b'], ['blur'], ['show', 'c'], ['focus'], ['show', 'c'], ['show', 'd']]);
    same(FIVE, [['walk', 1], ['walk', 1], ['commit'], ['close', 'c'], ['focus']]);
  });

  it('P19, P20, P24, P36: 40 drawn runs of 60 steps over five tabs', () => {
    for (let seed = 1; seed <= 40; seed++) same(FIVE, drawn(seed, FIVE, 60), `seed ${seed}`);
    // One of them step by step, to be read.
    same(FIVE, drawn(1, FIVE, 60));
  });
});

describe('P37: the list is asked again at most once every 250 ms, as the legacy page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The legacy `syncSoon` with the head and the end of `sync` around a list that takes `takes` ms: the times the list was asked. */
  const legacyAsks = async (events: readonly number[], takes: number, until: number): Promise<number[]> => {
    // The head and the end of sync (project-page.js:2207-2210, :2302-2305), as the stub below has them.
    for (const line of [
      'if (creating || syncing) { dirty = true; return; }',
      'lastSync = Date.now();',
      'if (dirty && !creating) { dirty = false; syncSoon(); }',
    ])
      expect(SRC.slice(SRC.indexOf('async function sync() {'), SRC.indexOf('const SYNC_GAP'))).toContain(line);
    const t0 = Date.now();
    const asks: number[] = [];
    const body = `
      let creating = false; let syncing = false; let dirty = false; let lastSync = 0;
      async function sync() {
        if (creating || syncing) { dirty = true; return; }
        syncing = true;
        lastSync = Date.now();
        try { await list(); } finally {
          syncing = false;
          if (dirty && !creating) { dirty = false; syncSoon(); }
        }
      }
      ${cut('const SYNC_GAP = 250;', '// Subscriptions are set')}
      return syncSoon;`;
    const list = () => {
      asks.push(Date.now() - t0);
      return new Promise((r) => setTimeout(r, takes));
    };
    const syncSoon = new Function('list', body)(list) as () => void;
    await play(events, until, syncSoon);
    return asks;
  };

  /** The EventHub's publisher of `term:list` (adapter/events.ts), the list asked through the adapter's call: the same times. */
  const newAsks = async (events: readonly number[], takes: number, until: number): Promise<number[]> => {
    const t0 = Date.now();
    const asks: number[] = [];
    const fake = makeFake({
      'term:list': () => {
        asks.push(Date.now() - t0);
        return new Promise((r) => setTimeout(() => r({ sessions: [] }), takes));
      },
    });
    const pub = heldPublisher({
      bridge: fake.bridge,
      held: 'term:list',
      publish: () => void Effect.runPromise(Effect.ignore(call(fake.bridge, 'term:list', {} as never))),
    });
    await play(events, until, pub.event);
    pub.close();
    return asks;
  };

  const play = async (events: readonly number[], until: number, fire: () => void): Promise<void> => {
    let at = 0;
    for (const e of events) {
      await vi.advanceTimersByTimeAsync(e - at);
      at = e;
      fire();
    }
    await vi.advanceTimersByTimeAsync(until - at);
  };

  /** `asks`: when the new page asks main, in ms from the start. */
  const CASES: Array<[name: string, events: number[], takes: number, asks: number[]]> = [
    ['one event', [0], 30, [0]],
    ['a burst of 20 in 100 ms, the list takes 400 ms', Array.from({ length: 20 }, (_, i) => i * 5), 400, [0, 400]],
    [
      'an event every 100 ms for a second, the list takes 50 ms',
      Array.from({ length: 11 }, (_, i) => i * 100),
      50,
      [0, 250, 500, 750, 1000, 1250],
    ],
    ['two events 300 ms apart', [0, 300], 20, [0, 300]],
    ['an event while the list is out, and one after it', [0, 100, 700], 200, [0, 250, 700]],
    ['events 240 and 260 ms after the first', [0, 240, 260], 10, [0, 250, 500]],
  ];

  for (const [name, events, takes, asks] of CASES)
    it(`P37: ${name}: main is asked at ${asks.join(', ')} ms`, async () => {
      expect(await newAsks(events, takes, Math.max(...events) + 2000)).toEqual(asks);
    });

  for (const [name, events, takes] of CASES)
    it(`P37: ${name}`, async () => {
      expect(GAP_MS).toBe(250);
      const until = Math.max(...events) + 2000;
      const old = await legacyAsks(events, takes, until);
      const now = await newAsks(events, takes, until);
      expect(old.length).toBeGreaterThan(0);
      // The same asks at the same times. The legacy page asks again after an answer through setTimeout(…, 0), which the
      // fake clock fires 1 ms later; the hub asks on the answer itself. So a time may differ by that one millisecond.
      expect(now).toHaveLength(old.length);
      now.forEach((at, i) =>
        expect(Math.abs(at - (old[i] as number)), `ask ${i + 1}: ${at} and ${old[i]}`).toBeLessThanOrEqual(1),
      );
    });
});
