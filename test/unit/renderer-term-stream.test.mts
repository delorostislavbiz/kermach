// The attach order of the terminal island (docs/renderer-design.md §5.4, D-047): renderer/next/src/adapter/term-stream.ts
// on the fake bridge. Each case writes output during the attach and looks at what is on the screen at the end: every
// byte once, in order. The stand-in for xterm parses what is written later, as xterm does (src/common/input/WriteBuffer.ts):
// one that parsed at once would not see the fault of a direct reset.
// Beside the stream stand the wrong ways to do it (WRONG). Each is run on the cases it spoils, and the screen it leaves
// is written down, so a case that no longer tells them apart is red. The second part runs the reset on the real
// @xterm/headless.
import { describe, expect, it } from 'vite-plus/test';
import xterm from '@xterm/headless';
import { Effect, Fiber, Layer } from 'effect';
import type { KermachBridge } from '../../contract/bridge.ts';
import { call } from '../../renderer/next/src/adapter/call.ts';
import { makeFake, type Fake } from '../../renderer/next/src/adapter/fake.ts';
import { makeTermStream, RESET, TermStream } from '../../renderer/next/src/adapter/term-stream.ts';

/** A terminal whose screen is the text it has parsed. `write` only queues; `reset` acts at once, beside the queue. */
class SlowTerm {
  screen = '';
  private queue: string[] = [];
  write(data: string) {
    this.queue.push(data);
  }
  reset() {
    this.screen = '';
  }
  /** xterm's timer ran: everything queued is parsed. */
  parse() {
    for (const d of this.queue.splice(0)) {
      const at = d.lastIndexOf(RESET);
      this.screen = at < 0 ? this.screen + d : d.slice(at + RESET.length);
    }
  }
}

/** One way to bring the output of one tab to its terminal. */
type Way = {
  readonly claim: (term: SlowTerm) => () => void;
  /** The page asks main for the attach of a claimed tab (a first one, a relink, a redraw). */
  readonly request: (term: SlowTerm) => void;
  /** The reply of that attach came. */
  readonly reply: (term: SlowTerm) => void;
};
const S = 's1';

const right = (bridge: KermachBridge): Way => {
  const stream = makeTermStream(bridge);
  return { claim: (term) => stream.claim(S, term), request: () => {}, reply: () => {} };
};

/** A stream with its parts open to be done wrong. */
const build = (
  bridge: KermachBridge,
  o: {
    data?: (s: State, data: string) => void;
    mark?: (s: State) => void;
    request?: (term: SlowTerm) => void;
    reply?: (s: State) => void;
  },
): Way => {
  const s: State = { term: null, inbox: [], marked: false };
  const data = o.data ?? ((_s: State, d: string) => (s.term ? s.term.write(d) : void s.inbox.push(d)) as void);
  bridge.term.onData((_sid, d) => data(s, d));
  bridge.term.onAttached(() => o.mark?.(s));
  return {
    claim: (term) => {
      s.term = term;
      for (const d of s.inbox.splice(0)) term.write(d);
      return () => void (s.term = null);
    },
    request: (term) => o.request?.(term),
    reply: () => o.reply?.(s),
  };
};
type State = { term: SlowTerm | null; inbox: string[]; marked: boolean };
const clean = (s: State) => {
  s.inbox.length = 0;
  s.term?.write(RESET);
};

const WRONG = {
  /** The inbox begins with the claim: output before it is lost. */
  lateInbox: (b) => build(b, { mark: clean, data: (s, d) => s.term?.write(d) }),
  /** The snapshot is held for the reply of the attach, while live output is written at once. */
  snapshotAtReply: (b) =>
    build(b, {
      mark: (s) => {
        clean(s);
        s.marked = true;
      },
      data: (s, d) => {
        if (s.marked || !s.term) s.inbox.push(d);
        else s.term.write(d);
        s.marked = false;
      },
      reply: (s) => {
        for (const d of s.inbox.splice(0)) s.term?.write(d);
      },
    }),
  /** The mark calls `term.reset()` instead of writing the reset. */
  directReset: (b) =>
    build(b, {
      mark: (s) => {
        s.inbox.length = 0;
        s.term?.reset();
      },
    }),
  /** The mark is not listened to. */
  noMark: (b) => build(b, {}),
  /** The mark resets the terminal and forgets the inbox. */
  inboxKept: (b) => build(b, { mark: (s) => s.term?.write(RESET) }),
  /** The legacy page: reset, then request, no mark (renderer/project-page.js, reattach and the relink). */
  legacy: (b) => build(b, { request: (term) => term.reset() }),
} satisfies Record<string, (bridge: KermachBridge) => Way>;

/** What happens, in order: main's events, the page's own steps, and xterm's timer. */
type Step =
  | { mark: true }
  | { data: string }
  | { lost: true }
  | 'claim'
  | 'release'
  | 'request'
  | 'reply'
  | 'parse'
  /** The page writes a line of its own in the terminal («the link to the daemon is lost»). */
  | 'notice';
const mark = { mark: true } as const;
const data = (d: string) => ({ data: d });

const CASES: Array<{ name: string; steps: Step[]; screen: string; red: Partial<Record<keyof typeof WRONG, string>> }> =
  [
    {
      name: 'create: main attaches the window itself, the page knows the tab only after the reply',
      steps: [mark, data('AB'), data('C'), 'claim'],
      screen: 'ABC',
      red: { lateInbox: '' },
    },
    {
      name: 'first attach: live output comes between the snapshot and the reply',
      steps: ['claim', 'request', mark, data('AB'), data('C'), 'reply'],
      screen: 'ABC',
      red: { snapshotAtReply: 'CAB' },
    },
    {
      name: 'relink after a lost link: the old output and the page’s line are not parsed yet',
      steps: ['claim', data('A'), { lost: true }, 'notice', 'request', mark, data('A'), data('B'), 'reply'],
      screen: 'AB',
      red: { directReset: 'A!AB', legacy: 'A!AB' },
    },
    {
      name: 'show after background: output that came after the tab left is old',
      steps: ['claim', data('A'), 'release', data('B'), 'claim', 'request', mark, data('AB'), 'reply'],
      screen: 'AB',
      red: { noMark: 'BAB', directReset: 'BAB' },
    },
    {
      name: 'main attaches again before an island holds the tab: the inbox holds old output',
      steps: [data('A'), mark, data('AB'), data('C'), 'claim'],
      screen: 'ABC',
      red: { inboxKept: 'AABC', noMark: 'AABC' },
    },
    {
      name: 'redraw while the program writes: B of the old subscription is on its way',
      steps: ['claim', data('A'), 'parse', 'request', data('B'), mark, data('AB'), data('C'), 'reply'],
      screen: 'ABC',
      red: { legacy: 'BABC', noMark: 'ABABC', directReset: 'BABC' },
    },
    {
      name: 'the page is loaded again: the subscription of the page before it still writes',
      steps: [data('B'), 'claim', 'request', mark, data('AB'), 'reply'],
      screen: 'AB',
      red: { noMark: 'BAB', legacy: 'BAB' },
    },
    {
      name: 'redraw with output that is written and not parsed',
      steps: ['claim', data('A'), 'request', mark, data('A'), 'reply'],
      screen: 'A',
      red: { directReset: 'AA', legacy: 'AA' },
    },
  ];

/** Runs a case; `eager`: xterm's timer runs after every step, not only where the case says and at the end. */
const play = (way: (bridge: KermachBridge) => Way, steps: Step[], eager = false): string => {
  const fake = makeFake();
  const w = way(fake.bridge);
  let term = new SlowTerm();
  let release = () => {};
  for (const s of steps) {
    if (s === 'claim') {
      term = new SlowTerm();
      release = w.claim(term);
    } else if (s === 'release') release();
    else if (s === 'request') w.request(term);
    else if (s === 'reply') w.reply(term);
    else if (s === 'notice') term.write('!');
    else if (s === 'parse') term.parse();
    else if ('mark' in s) fake.fire('term:attached', S);
    else if ('data' in s) fake.fire('term:data', S, s.data);
    else fake.fire('term:lost');
    if (eager) term.parse();
  }
  term.parse();
  return term.screen;
};

// divergence: D-047
describe('the attach order (§5.4): every byte once, in order', () => {
  for (const c of CASES) {
    it(c.name, () => {
      expect(play(right, c.steps)).toBe(c.screen);
      expect(play(right, c.steps, true), 'a terminal that parses at once').toBe(c.screen);
      for (const [name, screen] of Object.entries(c.red)) {
        expect(screen, `${name} is a wrong screen`).not.toBe(c.screen);
        expect(play(WRONG[name as keyof typeof WRONG], c.steps), name).toBe(screen);
      }
    });
  }

  it('every wrong way is told apart by a case', () => {
    const told = new Set(CASES.flatMap((c) => Object.keys(c.red)));
    expect(Object.keys(WRONG).filter((n) => !told.has(n))).toEqual([]);
  });

  it('a terminal that parses at once does not see the direct reset: the stand-in has to be slow', () => {
    const c = CASES[CASES.length - 1]!;
    expect(play(WRONG.directReset, c.steps, true)).toBe(c.screen);
  });
});

describe('TermStream (§5.2)', () => {
  const tab = () => {
    const term = new SlowTerm();
    return { term, seen: () => (term.parse(), term.screen) };
  };

  it('one listener on each of its events for the life of the layer, and none after it', async () => {
    const fake = makeFake();
    const count = (f: Fake) => (['term:data', 'term:attached', 'term:lost'] as const).map((e) => f.listeners(e));
    const fiber = Effect.runFork(
      Effect.scoped(
        Effect.gen(function* () {
          const stream = yield* TermStream;
          for (const sid of ['s1', 's2', 's3']) stream.claim(sid, new SlowTerm());
          return yield* Effect.never;
        }).pipe(Effect.provide(TermStream.layer.pipe(Layer.provide(fake.layer)))),
      ),
    );
    await new Promise((r) => setTimeout(r, 5));
    expect(count(fake)).toEqual([1, 1, 1]);
    await Effect.runPromise(Fiber.interrupt(fiber));
    expect(count(fake)).toEqual([0, 0, 0]);
  });

  it('a claimed tab gets its chunk inside the listener; the tabs do not mix', () => {
    const fake = makeFake();
    const stream = makeTermStream(fake.bridge);
    const got: string[] = [];
    stream.claim('s1', { write: (d) => void got.push(`1:${d}`) });
    stream.claim('s2', { write: (d) => void got.push(`2:${d}`) });
    fake.fire('term:data', 's1', 'a');
    expect(got).toEqual(['1:a']);
    fake.fire('term:data', 's2', 'b');
    fake.fire('term:attached', 's1');
    expect(got).toEqual(['1:a', '2:b', `1:${RESET}`]);
  });

  it('a later claim takes the tab over, and the release of the first does not take it away', () => {
    const fake = makeFake();
    const stream = makeTermStream(fake.bridge);
    const first = tab();
    const second = tab();
    const release = stream.claim(S, first.term);
    const releaseSecond = stream.claim(S, second.term);
    release();
    fake.fire('term:data', S, 'A');
    expect([first.seen(), second.seen()]).toEqual(['', 'A']);
    releaseSecond();
    fake.fire('term:data', S, 'B');
    const third = tab();
    stream.claim(S, third.term);
    expect([second.seen(), third.seen()]).toEqual(['A', 'B']);
  });

  it('the keys and the sizes are sent at once, in order, as they are', () => {
    const fake = makeFake();
    const input = makeTermStream(fake.bridge).input(S);
    input.write('l');
    input.resize(120, 30);
    input.write('s\r');
    expect(fake.calls).toEqual([
      { ch: 'term:write', args: [S, 'l'] },
      { ch: 'term:resize', args: [S, 120, 30] },
      { ch: 'term:write', args: [S, 's\r'] },
    ]);
  });

  it('a lost link is told to each listener once, and main is not asked for anything', () => {
    const fake = makeFake();
    const stream = makeTermStream(fake.bridge);
    let n = 0;
    const off = stream.onLost(() => n++);
    fake.fire('term:lost');
    off();
    fake.fire('term:lost');
    expect(n).toBe(1);
    expect(fake.calls).toEqual([]);
  });

  it('what waits for a tab that the list no longer has is dropped, what waits for a new one is not', () => {
    const fake = makeFake();
    const stream = makeTermStream(fake.bridge);
    fake.fire('term:data', 'gone', 'A');
    fake.fire('term:data', 'stays', 'B');
    const answered = stream.listing();
    // This one came after the question, so the answer may not know it yet.
    fake.fire('term:data', 'new', 'C');
    answered(['stays']);
    const seen = ['gone', 'stays', 'new'].map((sid) => {
      const t = tab();
      stream.claim(sid, t.term);
      return t.seen();
    });
    expect(seen).toEqual(['', 'B', 'C']);
  });

  it('P18: the output of a tab that is being closed is neither written nor kept; after a refusal it is written again (project-page.js:2325)', () => {
    const fake = makeFake();
    const stream = makeTermStream(fake.bridge);
    const t = tab();
    stream.claim(S, t.term);
    fake.fire('term:data', S, 'A');
    const kept = stream.closing(S);
    fake.fire('term:data', S, 'B');
    fake.fire('term:data', 'other', 'C');
    // Nothing waits for it either: a later claim of the tab gets nothing of that time.
    fake.fire('term:data', 'shut', 'D');
    stream.closing('shut');
    fake.fire('term:data', 'shut', 'E');
    const late = tab();
    stream.claim('shut', late.term);
    kept();
    fake.fire('term:data', S, 'F');
    expect(t.seen()).toBe('AF');
    expect(late.seen()).toBe('');
  });

  it('while main creates a tab nothing is dropped: the list does not have it yet', async () => {
    const at = async (when: 'question' | 'answer') => {
      let created = (_v: unknown) => {};
      const fake = makeFake({ 'term:create': () => new Promise((r) => (created = r)) });
      const stream = makeTermStream(fake.bridge);
      const create = () =>
        Effect.runPromise(call(fake.bridge, 'term:create', { kind: 'shell', cols: 80, rows: 24, opts: undefined }));
      let done: Promise<unknown> | undefined;
      if (when === 'question') done = create();
      fake.fire('term:data', 'born', 'A');
      const answered = stream.listing();
      if (when === 'question') {
        created({ sid: 'born' });
        await done;
      } else done = create();
      answered([]);
      created({ sid: 'born' });
      await done;
      const t = tab();
      stream.claim('born', t.term);
      return t.seen();
    };
    expect(await at('question')).toBe('A');
    expect(await at('answer')).toBe('A');
  });
});

describe('the reset on the real xterm (@xterm/headless): why ESC c, and why through the queue', () => {
  const RESETS = {
    written: (t: xterm.Terminal) => t.write(RESET),
    direct: (t: xterm.Terminal) => t.reset(),
    inCallback: (t: xterm.Terminal) => t.write('', () => t.reset()),
  };
  const screen = async (before: string[], how: keyof typeof RESETS, after: string[]) => {
    const t = new xterm.Terminal({ cols: 20, rows: 6, scrollback: 50, allowProposedApi: true });
    for (const d of before) t.write(d);
    RESETS[how](t);
    for (const d of after) t.write(d);
    await new Promise<void>((r) => t.write('', r));
    const b = t.buffer.active;
    const rows = Array.from({ length: b.length }, (_, i) => b.getLine(i)?.translateToString(true) ?? '');
    t.dispose();
    return rows.filter(Boolean);
  };

  it('the stream’s reset: each line once; a direct reset() draws the lines twice', async () => {
    const before = ['A\r\n', 'B\r\n'];
    const after = ['A\r\nB\r\n', 'C\r\n'];
    expect(await screen(before, 'written', after)).toEqual(['A', 'B', 'C']);
    expect(await screen(before, 'inCallback', after)).toEqual(['A', 'B', 'C']);
    expect(await screen(before, 'direct', after)).toEqual(['A', 'B', 'A', 'B', 'C']);
  });

  it('old output cut inside a control sequence: the written reset ends it, a reset() loses the snapshot', async () => {
    const before = ['A\r\n', '\x1b]0;a title cut sho'];
    const after = ['A\r\nB\r\n'];
    expect(await screen(before, 'written', after)).toEqual(['A', 'B']);
    expect(await screen(before, 'inCallback', after)).toEqual([]);
  });

  it('through the stream: the output, the mark and the snapshot on a real terminal', async () => {
    const fake = makeFake();
    const t = new xterm.Terminal({ cols: 20, rows: 6, scrollback: 50, allowProposedApi: true });
    makeTermStream(fake.bridge).claim(S, t);
    fake.fire('term:data', S, 'A\r\nB\r\n\x1b]0;cut');
    fake.fire('term:attached', S);
    fake.fire('term:data', S, 'A\r\nB\r\n');
    fake.fire('term:data', S, 'C\r\n');
    await new Promise<void>((r) => t.write('', r));
    const rows = [0, 1, 2, 3].map((i) => t.buffer.active.getLine(i)?.translateToString(true));
    expect(rows).toEqual(['A', 'B', 'C', '']);
    t.dispose();
  });
});
