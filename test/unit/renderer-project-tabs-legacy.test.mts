// The tab model of the project page (docs/renderer-inventory.md P19, P24, P36, P37; m05 S7, request 3) held to the states
// of the legacy page over the same steps (test/fixtures/legacy-pages/tabs-runs.json): after every step the tab on the
// screen, the recent tabs, the order, the walk, the reorder sent to main and the "looked at" marks are the recorded ones.
// Not here: the layout (the parts of P19 and P36: request 11) and the site tabs with their places (request 16).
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
  strip,
  type Tabs,
  walkCancelled,
  walked,
  walkEnded,
} from '../../renderer/next/src/project/tabs.ts';
import { recordedRuns } from './legacy-record.mts';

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
    else if (s[0] === 'step') tabs = stepped(tabs, s[1], strip(tabs));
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

/** The states of a page over the steps, for the record: with what each step told and sent. */
const states = (page: Omit<ReturnType<typeof model>, 'run'>, steps: readonly Step[], run: (s: Step) => void) => {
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

/** The page on the steps gives the recorded states. */
const same = (sids: readonly string[], steps: readonly Step[], drawn = ''): void => {
  const key = drawn || runs.key();
  const page = model(sids);
  runs.now(key, states(page, steps, page.run), !!drawn);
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

describe('the tab model against the runs of the legacy page', () => {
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

describe('P37: the list is asked again at most once every 250 ms', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The EventHub's publisher of `term:list` (adapter/events.ts), the list asked through the adapter's call: the same times. */
  const asksOf = async (events: readonly number[], takes: number, until: number): Promise<number[]> => {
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

  /** `asks`: when the page asks main, in ms from the start. */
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
      expect(GAP_MS).toBe(250);
      expect(await asksOf(events, takes, Math.max(...events) + 2000)).toEqual(asks);
    });
});
