// The life of a tab (plan 03 S7.7): the whole table of `next` — every stage with every event. An edge that is in the
// table gives the stage written here; every other one keeps the stage and is reported as illegal.
import { describe, expect, it } from 'vite-plus/test';
import {
  RUNNING,
  STARTING,
  acting,
  asleep,
  closing,
  defectLine,
  heldOf,
  holds,
  lifeName,
  listed,
  move,
  next,
  sleepy,
  type Life,
  type LifeEvent,
  type Live,
} from '../../../daemon/next/core/life.ts';

const FALLING: Live = { _tag: 'falling', held: null };
const FALLING_Q: Live = { _tag: 'falling', held: ['a'] };
const ASLEEP: Live = { _tag: 'asleep', held: null };
const ASLEEP_Q: Live = { _tag: 'asleep', held: ['a'] };
const WAKING: Live = { _tag: 'waking', held: ['a'] };
const EXITED: Life = { _tag: 'exited', code: 3, state: 'error' };
const LIVE: Record<string, Live> = {
  starting: STARTING,
  running: RUNNING,
  falling: FALLING,
  'falling, input held': FALLING_Q,
  asleep: ASLEEP,
  'asleep, input held': ASLEEP_Q,
  waking: WAKING,
};

const EVENTS: Record<string, LifeEvent> = {
  PidKnown: { _tag: 'PidKnown' },
  Fall: { _tag: 'Fall' },
  SleepCancelled: { _tag: 'SleepCancelled' },
  Slept: { _tag: 'Slept' },
  Hold: { _tag: 'Hold', piece: 'b' },
  Wake: { _tag: 'Wake' },
  WakeFailed: { _tag: 'WakeFailed' },
  'Rest, something': { _tag: 'Rest', held: ['c'] },
  'Rest, nothing': { _tag: 'Rest', held: null },
};

/** The legal edges between live stages: stage → event → the next stage. Everything not written here is illegal. */
const TABLE: Record<string, Record<string, Live>> = {
  starting: { PidKnown: RUNNING, 'Rest, nothing': STARTING },
  running: { Fall: FALLING, 'Rest, nothing': RUNNING },
  falling: {
    SleepCancelled: RUNNING,
    Slept: ASLEEP,
    Hold: { _tag: 'falling', held: ['b'] },
    'Rest, nothing': FALLING,
  },
  'falling, input held': {
    SleepCancelled: RUNNING,
    Slept: ASLEEP_Q,
    Hold: { _tag: 'falling', held: ['a', 'b'] },
    // A late piece timer of an earlier wake-up drops what was held since.
    'Rest, nothing': FALLING,
  },
  asleep: {
    Hold: { _tag: 'asleep', held: ['b'] },
    // Woken with nothing held: the tab runs from the start.
    Wake: RUNNING,
    'Rest, nothing': ASLEEP,
  },
  // Lasts for one step: the rule that held the input wakes the tab at once, so only the wake-up comes to it (and a
  // late piece timer). More input is not in the table (docs/answers-03-r23.md §3).
  'asleep, input held': {
    Wake: WAKING,
    'Rest, nothing': ASLEEP,
  },
  waking: {
    Hold: { _tag: 'waking', held: ['a', 'b'] },
    WakeFailed: ASLEEP,
    'Rest, something': { _tag: 'waking', held: ['c'] },
    'Rest, nothing': RUNNING,
  },
};

describe('the life of a tab: the table of a live stage', () => {
  for (const [stage, life] of Object.entries(LIVE))
    for (const [name, ev] of Object.entries(EVENTS)) {
      const want = TABLE[stage]![name];
      it(`${stage} + ${name}: ${want ? `→ ${lifeName(want)}` : 'not in the table'}`, () => {
        expect(next(life, ev)).toEqual(want ? { life: want, illegal: false } : { life, illegal: true });
      });
    }
});

describe('the life of a tab: the kill and the end', () => {
  it.each(Object.entries(LIVE).filter(([, l]) => l !== ASLEEP_Q))(
    '%s + Kill → closing, and `from` is the stage as it was',
    (_name, life) => {
      expect(next(life, { _tag: 'Kill' })).toEqual({ life: { _tag: 'closing', from: life }, illegal: false });
    },
  );

  it('asleep, input held + Kill: not in the table — the stage lasts for one step, no kill comes in it', () => {
    expect(next(ASLEEP_Q, { _tag: 'Kill' })).toEqual({ life: ASLEEP_Q, illegal: true });
  });

  // A stage that cannot get an end: asleep with held input, and an asleep tab that is closing.
  const NO_END: [string, Life][] = [
    ['asleep, input held', ASLEEP_Q],
    ['closing(asleep)', { _tag: 'closing', from: ASLEEP }],
    ['closing(asleep, input held)', { _tag: 'closing', from: ASLEEP_Q }],
  ];

  it.each(NO_END)(
    '%s + End: not in the table, and the tab is over all the same — its process is gone; a second end after it changes nothing',
    (_name, life) => {
      const over = next(life, { _tag: 'End', code: 3, state: 'error' });
      expect(over).toEqual({ life: EXITED, illegal: true });
      expect(next(over.life, { _tag: 'End', code: 0, state: 'exited' })).toEqual({ life: EXITED, illegal: false });
    },
  );

  it.each([
    ...Object.entries(LIVE).filter(([, l]) => l !== ASLEEP_Q),
    ['closing', { _tag: 'closing', from: WAKING } as Life],
  ])('%s + End → exited with the code and the state', (_name, life) => {
    expect(next(life, { _tag: 'End', code: 3, state: 'error' })).toEqual({ life: EXITED, illegal: false });
  });

  it('closed twice: still closing, `from` is not lost', () => {
    const c: Life = { _tag: 'closing', from: FALLING_Q };
    expect(next(c, { _tag: 'Kill' })).toEqual({ life: c, illegal: false });
  });

  it.each([ASLEEP, ASLEEP_Q])(
    'an asleep tab is closed only by the stop of the daemon, once: a second kill is not in the table',
    (from) => {
      const c: Life = { _tag: 'closing', from };
      expect(next(c, { _tag: 'Kill' })).toEqual({ life: c, illegal: true });
    },
  );

  it.each([...Object.entries(EVENTS), ['Kill', { _tag: 'Kill' }]] as [string, LifeEvent][])(
    'exited + %s: not in the table — nothing comes after the end',
    (_name, ev) => {
      expect(next(EXITED, ev)).toEqual({ life: EXITED, illegal: true });
    },
  );

  // divergence: D-007
  it('exited + End: in the table and changes nothing — the exit event of a tab that ended at a limit; the first code and state stay', () => {
    expect(next(EXITED, { _tag: 'End', code: 0, state: 'exited' })).toEqual({ life: EXITED, illegal: false });
  });
});

/** Legal for the live stage, not in the table for a tab closed in it (docs/answers-03-r23.md §3). */
const NOT_CLOSED: Record<string, string[]> = {
  starting: ['Rest, nothing'],
  falling: ['Slept'],
  'falling, input held': ['Slept'],
  asleep: ['Hold', 'Wake'],
  'asleep, input held': ['Hold', 'Wake', 'Rest, nothing'],
  waking: ['WakeFailed'],
};

describe('the life of a tab: closing goes on in `from` by the same table', () => {
  for (const [stage, from] of Object.entries(LIVE))
    for (const [name, ev] of Object.entries(EVENTS)) {
      // A closing tab is not put to sleep, and the number of its process does not come to it. And what the table of
      // the live stage allows but a closed tab cannot get (`cannotBeClosed` in core/life.ts).
      const never = name === 'Fall' || name === 'PidKnown' || (NOT_CLOSED[stage] || []).includes(name);
      const want = never ? undefined : TABLE[stage]![name];
      it(`closing(${stage}) + ${name}: ${want ? `→ closing(${lifeName(want)})` : 'not in the table'}`, () => {
        const life: Life = { _tag: 'closing', from };
        expect(next(life, ev)).toEqual(
          want ? { life: { _tag: 'closing', from: want }, illegal: false } : { life, illegal: true },
        );
      });
    }
});

describe('the life of a tab: what the rules ask of a stage', () => {
  const ALL: [string, Life][] = [
    ...Object.entries(LIVE),
    ...Object.entries(LIVE).map(([n, from]) => [`closing(${n})`, { _tag: 'closing', from }] as [string, Life]),
    ['exited', EXITED],
  ];
  const yes = (f: (l: Life) => boolean): string[] => ALL.filter(([, l]) => f(l)).map(([n]) => n);

  it('a closing tab follows the rules of `from`', () => {
    expect(acting({ _tag: 'closing', from: WAKING })).toBe(WAKING);
    expect(acting(RUNNING)).toBe(RUNNING);
    expect(acting(EXITED)).toBe(EXITED);
  });

  it('in `list`: every stage after the number of the process came; a tab closed while starting is not', () => {
    expect(ALL.filter(([, l]) => !listed(l)).map(([n]) => n)).toEqual(['starting', 'closing(starting)']);
  });

  it('input is held while the tab falls asleep, sleeps or wakes — closing or not', () => {
    const live = ['falling', 'falling, input held', 'asleep', 'asleep, input held', 'waking'];
    expect(yes(holds)).toEqual([...live, ...live.map((n) => `closing(${n})`)]);
  });

  it('the held input of a stage; nothing is held in the other stages', () => {
    expect(ALL.filter(([, l]) => heldOf(l)).map(([n]) => n)).toEqual([
      'falling, input held',
      'asleep, input held',
      'waking',
      'closing(falling, input held)',
      'closing(asleep, input held)',
      'closing(waking)',
    ]);
    expect(heldOf({ _tag: 'closing', from: WAKING })).toEqual(['a']);
  });

  it('no process: asleep; for the windows the tab sleeps from the moment its tree is being killed', () => {
    const a = ['asleep', 'asleep, input held'];
    expect(yes(asleep)).toEqual([...a, ...a.map((n) => `closing(${n})`)]);
    const s = ['falling', 'falling, input held', ...a];
    expect(yes(sleepy)).toEqual([...s, ...s.map((n) => `closing(${n})`)]);
  });

  it('closed by the command: only the closing stage', () => {
    expect(yes(closing)).toEqual(Object.keys(LIVE).map((n) => `closing(${n})`));
  });
});

describe('the life of a tab: an edge that is not in the table', () => {
  it('for a rule: the stage is kept and one line for the journal names the stage and the event', () => {
    const t = { sid: 'sid-1', life: { _tag: 'closing', from: RUNNING } as Life };
    const m = move(t, { _tag: 'Fall' });
    expect(m.life).toEqual(t.life);
    expect(m.actions).toEqual([
      { _tag: 'Log', line: 'терминал sid-1: ДЕФЕКТ — перехода жизни вкладки нет в таблице: closing(running) + Fall' },
    ]);
    expect(defectLine('sid-1', EXITED, { _tag: 'Kill' })).toBe(
      'терминал sid-1: ДЕФЕКТ — перехода жизни вкладки нет в таблице: exited + Kill',
    );
  });

  it('an edge of the table: no line', () => {
    expect(move({ sid: 'sid-1', life: RUNNING }, { _tag: 'Fall' })).toEqual({ life: FALLING, actions: [] });
  });
});
