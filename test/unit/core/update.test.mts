// `update` (core/update.ts) on its own: the same tab, message and facts give the same step, the record that came in
// is not changed, and each message does what the tab did for it. The rules of the groups have their own tests
// (sleep, wake, warm, agent-state, …); here — what `update` adds: the choice of the rule, the generations of the
// process, the order of the commands.
import { describe, expect, it } from 'vite-plus/test';
import { update, infoOf, type TabEnv, type TabLook, type TabMsg } from '../../../daemon/next/core/update.ts';
import { newTab, type Tab } from '../../../daemon/next/core/tab.ts';
import { RUNNING } from '../../../daemon/next/core/life.ts';
import { DA1_MS, DA1_REPLY } from '../../../daemon/next/core/state-rules.ts';

const SID = '11111111-2222-4333-8444-555555555555';
const TALK = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const NOW = 1_700_000_000_000;
const WALL = 1_700_000_500_000;

const look = (o: Partial<TabLook> = {}): TabLook => ({
  lines: () => [],
  visible: () => {
    throw new Error('the screen is not looked at');
  },
  transcriptVersion: () => '',
  rollouts: () => [],
  taken: () => new Set(),
  same: (a, b) => a === b,
  ...o,
});
const env = (o: Partial<TabEnv> = {}): TabEnv => ({
  now: NOW,
  wall: WALL,
  pid: 4242,
  ptyExited: false,
  attached: 0,
  alive: true,
  sleepMin: 0,
  warmMs: 50 * 60000,
  warmMaxMs: 5 * 3600000,
  look: look(),
  ...o,
});

const fresh = (meta: Record<string, unknown> = {}, wake: Tab['wake'] = null): Tab =>
  newTab({
    sid: SID,
    desc: { sid: SID, title: 't', cwd: 'C:/work', file: 'shell.exe', args: [], meta },
    cols: 80,
    rows: 24,
    wake,
    inputAt: NOW,
  });
/** A tab whose first process runs and whose number is known. */
const running = (meta: Record<string, unknown> = {}, wake: Tab['wake'] = null): Tab => ({
  ...update(update(fresh(meta, wake), { _tag: 'Spawning' }, env()).tab, { _tag: 'Spawned' }, env()).tab,
  life: RUNNING,
  da1Until: 0,
});
const RECIPE = { file: 'claude.exe', args: ['--resume', 'x'], env: undefined, note: 'спит' };
const claude = (): Tab => running({ kind: 'claude', claudeSessionId: TALK }, RECIPE);
const tags = (s: { readonly commands: readonly { readonly _tag: string }[] }): string[] =>
  s.commands.map((c) => c._tag);

const freeze = <A,>(x: A): A => {
  if (x && typeof x === 'object' && !Object.isFrozen(x) && !(x instanceof Set)) {
    Object.freeze(x);
    for (const v of Object.values(x)) freeze(v);
  }
  return x;
};

const EVERY: readonly TabMsg[] = [
  { _tag: 'PtyOutput', gen: 1, data: 'text' },
  { _tag: 'PtyPid', gen: 1, at: 5 },
  { _tag: 'PtyExited', gen: 1, code: 0 },
  { _tag: 'Woke', gen: 1 },
  { _tag: 'TitleChanged', title: '✳ topic' },
  { _tag: 'Osc9', data: 'turn done' },
  { _tag: 'AltScrolled' },
  { _tag: 'BusyLooked', seq: 1 },
  { _tag: 'TimerDue', name: 'warm-enter' },
  { _tag: 'TimerDue', name: 'sleep-stuck' },
  { _tag: 'TimerDue', name: 'wake-look' },
  { _tag: 'TimerDue', name: 'wake-input' },
  { _tag: 'TimerDue', name: 'busy-timer' },
  { _tag: 'TimerDue', name: 'jolt' },
  { _tag: 'TimerDue', name: 'jolt-back' },
  { _tag: 'Input', data: 'ls\r' },
  { _tag: 'Resize', cols: 100, rows: 30 },
  { _tag: 'SetState', state: 'working', by: 'hook' },
  { _tag: 'SetRuns', kind: 'claude' },
  { _tag: 'Hook', source: 'claude', e: { hook_event_name: 'Stop', session_id: TALK }, reply: undefined },
  { _tag: 'MaySleep' },
  { _tag: 'MayWarm' },
  { _tag: 'KindChanged', was: 'codex' },
  { _tag: 'Desc', fields: { title: 'new' } },
  { _tag: 'Seen' },
  { _tag: 'PidKnown' },
  { _tag: 'Kill' },
  { _tag: 'End', code: 0, state: 'exited' },
  { _tag: 'Spawning' },
  { _tag: 'Spawned' },
  { _tag: 'WakeSpawned' },
  { _tag: 'WakeFailed', error: 'no such file' },
  { _tag: 'Feed', data: 'x' },
  { _tag: 'WakeUp' },
  { _tag: 'LookBusy', ms: 300 },
];

describe('update is pure', () => {
  it.each(EVERY.map((m) => [m._tag === 'TimerDue' ? `TimerDue ${m.name}` : m._tag, m] as const))(
    '%s: a frozen tab is not changed, and the same step comes out twice',
    (_name, msg) => {
      for (const tab of [fresh(), running(), claude(), running({ kind: 'codex' })]) {
        freeze(tab);
        const a = update(tab, msg, env());
        const b = update(tab, msg, env());
        expect(a).toEqual(b);
        expect(a.tab.sid).toBe(SID);
      }
    },
  );

  it('there is a case for every message of a tab', () => {
    const seen = new Set(EVERY.map((m) => m._tag));
    expect([...seen].sort()).toEqual(
      [
        'AltScrolled',
        'BusyLooked',
        'Desc',
        'End',
        'Feed',
        'Hook',
        'Input',
        'Kill',
        'KindChanged',
        'LookBusy',
        'MaySleep',
        'MayWarm',
        'Osc9',
        'PidKnown',
        'PtyExited',
        'PtyOutput',
        'PtyPid',
        'Resize',
        'Seen',
        'SetRuns',
        'SetState',
        'Spawned',
        'Spawning',
        'TimerDue',
        'TitleChanged',
        'WakeFailed',
        'WakeSpawned',
        'WakeUp',
        'Woke',
      ].sort(),
    );
  });

  it('a message that changes nothing gives the same record back', () => {
    const tab = running();
    expect(update(tab, { _tag: 'PtyOutput', gen: 7, data: 'x' }, env()).tab).toBe(tab);
    expect(update(tab, { _tag: 'TimerDue', name: 'no such timer' }, env()).tab).toBe(tab);
    expect(update(tab, { _tag: 'BusyLooked', seq: 99 }, env()).tab).toBe(tab);
  });
});

describe('the start of a process', () => {
  it('Spawning: the next generation, the window of the start opens on the system clock, the DA1 window on the time of the daemon', () => {
    const s = update(fresh(), { _tag: 'Spawning' }, env());
    expect(s.tab).toMatchObject({ gen: 1, spawnFrom: WALL, spawnTo: 0, da1Tail: '', da1Until: NOW + DA1_MS });
    expect(s.commands).toEqual([]);
    expect(update(s.tab, { _tag: 'Spawning' }, env()).tab.gen).toBe(2);
  });

  it('Spawned closes the window; the number of the process moves its end, for the current process only', () => {
    const tab = update(running(), { _tag: 'Spawned' }, env({ wall: WALL + 7 })).tab;
    expect(tab.spawnTo).toBe(WALL + 7);
    const mine = update(tab, { _tag: 'PtyPid', gen: 1, at: WALL + 90 }, env());
    expect(mine.tab.spawnTo).toBe(WALL + 90);
    expect(mine.commands).toEqual([{ _tag: 'PidApplied', gen: 1 }]);
    const old = update(tab, { _tag: 'PtyPid', gen: 0, at: WALL + 90 }, env());
    expect(old.tab).toBe(tab);
    // The wait ends for the process it was started for, the current one or not.
    expect(old.commands).toEqual([{ _tag: 'PidApplied', gen: 0 }]);
  });
});

describe('the output of the process', () => {
  it('goes to the screen and the subscribers, and the time of the last output is noted', () => {
    const s = update(running(), { _tag: 'PtyOutput', gen: 1, data: 'hello' }, env());
    expect(s.commands).toEqual([{ _tag: 'Output', data: 'hello' }]);
    expect(s.tab.outAt).toBe(NOW);
    expect(s.tab.dataAt).toBe(0);
  });

  it('of a process that was replaced is nobody’s', () => {
    expect(update(running(), { _tag: 'PtyOutput', gen: 0, data: 'late' }, env()).commands).toEqual([]);
  });

  it('a Codex tab: the look at the turn line is asked for before the output is shown', () => {
    const s = update(running({ kind: 'codex' }), { _tag: 'PtyOutput', gen: 1, data: 'x' }, env());
    expect(s.commands).toEqual([
      { _tag: 'LookBusy', ms: 300 },
      { _tag: 'Output', data: 'x' },
    ]);
    expect(s.tab.dataAt).toBe(NOW);
  });

  it('the first question of the console (DA1) is answered and cut out; the window closes after it', () => {
    const tab = update(fresh(), { _tag: 'Spawning' }, env()).tab;
    const s = update(tab, { _tag: 'PtyOutput', gen: 1, data: 'a\x1b[cb' }, env());
    expect(s.commands).toEqual([
      { _tag: 'WriteQuiet', data: DA1_REPLY },
      { _tag: 'Output', data: 'ab' },
    ]);
    expect(s.tab.da1Until).toBe(0);
    // The next question is of a program: the window answers it.
    expect(update(s.tab, { _tag: 'PtyOutput', gen: 1, data: '\x1b[c' }, env()).commands).toEqual([
      { _tag: 'Output', data: '\x1b[c' },
    ]);
  });

  it('a chunk that is only the question shows nothing', () => {
    const tab = update(fresh(), { _tag: 'Spawning' }, env()).tab;
    const s = update(tab, { _tag: 'PtyOutput', gen: 1, data: '\x1b[c' }, env());
    expect(s.commands).toEqual([{ _tag: 'WriteQuiet', data: DA1_REPLY }]);
    expect(s.tab.outAt).toBe(0);
  });
});

describe('the exit of the process', () => {
  it('of a running tab is told to the daemon; the record does not change', () => {
    const tab = running();
    const s = update(tab, { _tag: 'PtyExited', gen: 1, code: 3 }, env());
    expect(s.commands).toEqual([{ _tag: 'Exit', code: 3 }]);
    expect(s.tab).toBe(tab);
  });

  it('of a process that was replaced is nothing', () => {
    expect(update(running(), { _tag: 'PtyExited', gen: 0, code: 3 }, env()).commands).toEqual([]);
  });

  it('of a tab that is falling asleep is not an exit of the tab: it sleeps', () => {
    const tab: Tab = { ...claude(), life: { _tag: 'falling', held: null } };
    const s = update(tab, { _tag: 'PtyExited', gen: 1, code: 1 }, env({ ptyExited: true }));
    expect(tags(s)).not.toContain('Exit');
    expect(s.tab.life._tag).toBe('asleep');
  });
});

describe('input', () => {
  it('of a running tab goes to the process', () => {
    const s = update(running(), { _tag: 'Input', data: 'ls\r' }, env());
    expect(s.commands).toContainEqual({ _tag: 'WritePty', data: 'ls\r' });
    expect(s.tab.inputAt).toBe(NOW);
  });

  it('of an asleep tab is held, and the tab is woken: `WakeUp` is the last command', () => {
    const tab: Tab = { ...claude(), life: { _tag: 'asleep', held: null } };
    const s = update(tab, { _tag: 'Input', data: 'hi' }, env({ ptyExited: true }));
    expect(tags(s)).not.toContain('WritePty');
    expect(tags(s).at(-1)).toBe('WakeUp');
    expect(s.tab.life).toEqual({ _tag: 'asleep', held: ['hi'] });
  });

  it('`WakeUp`: the process is asked for last, after the line in the journal and the cleared screen', () => {
    const tab: Tab = { ...claude(), life: { _tag: 'asleep', held: ['hi'] } };
    const s = update(tab, { _tag: 'WakeUp' }, env({ ptyExited: true }));
    expect(tags(s)).toEqual(['Log', 'Output', 'SpawnWake']);
    expect(s.commands.at(-1)).toEqual({ _tag: 'SpawnWake', args: ['--resume', TALK] });
    expect(s.tab.life._tag).toBe('waking');
  });

  it('the outcome of the start: started — the looks at the waking claude begin; failed — the tab sleeps on and says why', () => {
    const tab: Tab = { ...claude(), life: { _tag: 'waking', held: ['hi'] }, gen: 2 };
    const ok = update(tab, { _tag: 'WakeSpawned' }, env());
    expect(ok.commands).toEqual([{ _tag: 'StartTimer', name: 'wake-look', ms: 250, every: true }]);
    expect(ok.tab.wakeGen).toBe(2);
    const bad = update(tab, { _tag: 'WakeFailed', error: 'не запустился: нет файла' }, env({ ptyExited: true }));
    expect(tags(bad)).toEqual(['Log', 'Output']);
    expect(bad.tab.life).toEqual({ _tag: 'asleep', held: null });
  });
});

describe('timers', () => {
  it('busy-timer: the look is asked for after the screen has parsed what was written, with the number of this look', () => {
    const tab: Tab = { ...running({ kind: 'codex' }), busyStarted: 41 };
    expect(update(tab, { _tag: 'TimerDue', name: 'busy-timer' }, env()).commands).toEqual([
      { _tag: 'AfterScreen', sig: { _tag: 'BusyLooked', seq: 41 } },
    ]);
  });

  it('warm-enter: Enter goes to the process the warm text was sent to, and only while it lives', () => {
    const tab: Tab = { ...claude(), warmEnterGen: 1 };
    expect(update(tab, { _tag: 'TimerDue', name: 'warm-enter' }, env()).commands).toEqual([
      { _tag: 'WritePty', data: '\r' },
    ]);
    expect(update(tab, { _tag: 'TimerDue', name: 'warm-enter' }, env({ ptyExited: true })).commands).toEqual([]);
    expect(update({ ...tab, gen: 2 }, { _tag: 'TimerDue', name: 'warm-enter' }, env()).commands).toEqual([]);
  });

  // divergence: D-005 (1) — this line is for the look itself; a command of the look that fails is the dispatcher's.
  it('a look at the turn line: the number of the look is forgotten; a screen that cannot be read is a line in the journal', () => {
    const tab: Tab = { ...running({ kind: 'codex' }), busyTimer: 5 };
    const s = update(tab, { _tag: 'BusyLooked', seq: 5 }, env());
    expect(s.tab.busyTimer).toBe(null);
    expect(s.commands).toEqual([
      {
        _tag: 'Log',
        line: expect.stringMatching(/^терминал \S+: строка хода не разобрана: Error: the screen is not looked at/),
      },
    ]);
    // Not in the list of the daemon any more, or not a Codex tab: the screen is not looked at.
    expect(update(tab, { _tag: 'BusyLooked', seq: 5 }, env({ alive: false })).commands).toEqual([]);
    expect(update({ ...running(), busyTimer: 5 }, { _tag: 'BusyLooked', seq: 5 }, env()).commands).toEqual([]);
  });
});

describe('the life of the tab', () => {
  it('PidKnown, Kill, End move the stage; End gives up the screen and names the log file of the tab', () => {
    const started = update(fresh({ logPath: 'C:/logs/tab.log' }), { _tag: 'PidKnown' }, env());
    expect(started.tab.life).toEqual(RUNNING);
    const closing = update(started.tab, { _tag: 'Kill' }, env());
    expect(closing.tab.life).toEqual({ _tag: 'closing', from: RUNNING });
    expect(closing.commands).toEqual([]);
    const over = update({ ...closing.tab, busyTimer: 3 }, { _tag: 'End', code: 2, state: 'exited' }, env());
    expect(over.tab.life).toEqual({ _tag: 'exited', code: 2, state: 'exited' });
    expect(over.tab.busyTimer).toBe(null);
    expect(over.commands).toEqual([{ _tag: 'CloseScreen', logPath: 'C:/logs/tab.log' }]);
  });

  it('a move that is not in the table is a defect: the line in the journal comes first', () => {
    const over = update(running(), { _tag: 'End', code: 0, state: 'exited' }, env()).tab;
    const again = update(over, { _tag: 'Kill' }, env());
    expect(tags(again)).toEqual(['Log']);
    expect(again.commands[0]).toMatchObject({ line: expect.stringContaining('ДЕФЕКТ') });
  });

  it('an end in a stage that cannot get one (an asleep tab that is closing): a defect line, and the tab is over all the same; a second end does nothing', () => {
    const asleep: Tab = { ...claude(), life: { _tag: 'closing', from: { _tag: 'asleep', held: null } } };
    const over = update(asleep, { _tag: 'End', code: 0, state: 'exited' }, env());
    expect(over.tab.life).toEqual({ _tag: 'exited', code: 0, state: 'exited' });
    expect(tags(over)).toEqual(['Log', 'CloseScreen']);
    expect(over.commands[0]).toMatchObject({ line: expect.stringContaining('ДЕФЕКТ') });
    expect(update(over.tab, { _tag: 'End', code: 1, state: 'error' }, env()).commands).toEqual([]);
  });

  // divergence: D-007
  it('a second end of a tab that is over: the same record, no command — the screen is not closed twice, the journal of the tab is not written twice', () => {
    const over = update(running({ logPath: 'C:/logs/tab.log' }), { _tag: 'End', code: 0, state: 'exited' }, env()).tab;
    const again = update(over, { _tag: 'End', code: 3, state: 'error' }, env());
    expect(again.commands).toEqual([]);
    expect(again.tab).toEqual(over);
  });
});

describe('what the daemon asks', () => {
  it('Desc: new fields over the old description, the keys keep their order; Seen takes «не смотрел» off', () => {
    const tab = running({ kind: 'claude' });
    const s = update(tab, { _tag: 'Desc', fields: { title: 'new', color: 'red' } }, env());
    expect(Object.keys(s.tab.desc)).toEqual([...Object.keys(tab.desc), 'color']);
    expect(s.tab.desc).toMatchObject({ title: 'new', color: 'red', cwd: 'C:/work' });
    expect(update({ ...tab, unseen: true }, { _tag: 'Seen' }, env()).tab.unseen).toBe(false);
  });

  it('SetRuns: the agent the window found in a plain terminal is in the record; an agent tab takes none', () => {
    const s = update(running(), { _tag: 'SetRuns', kind: 'claude' }, env());
    expect(s.tab.runs).toBe('claude');
    expect(tags(s)).toEqual(['Log']);
    expect(update(claude(), { _tag: 'SetRuns', kind: 'claude' }, env()).tab.runs).toBe('');
  });

  it('KindChanged from codex: the turn line is forgotten first, then the state is reset', () => {
    const tab: Tab = { ...running({ kind: 'claude' }), state: 'working', busyTimer: 4 };
    const s = update(tab, { _tag: 'KindChanged', was: 'codex' }, env());
    expect(tags(s)[0]).toBe('DropTimer');
    expect(s.tab.busyTimer).toBe(null);
    expect(s.tab.state).toBe('');
    expect(tags(update(tab, { _tag: 'KindChanged', was: 'gemini' }, env()))).not.toContain('DropTimer');
  });

  it('Resize of a tab with the same size does nothing; a new size goes to the process and the screen', () => {
    const tab = running();
    expect(update(tab, { _tag: 'Resize', cols: 80, rows: 24 }, env()).commands).toEqual([]);
    const s = update(tab, { _tag: 'Resize', cols: 100, rows: 30 }, env());
    expect(s.tab).toMatchObject({ cols: 100, rows: 30 });
    expect(tags(s)).toEqual(expect.arrayContaining(['ResizePty', 'ResizeScreen']));
  });

  it('the sleep look asks the screen for its rows only when the tab could sleep, and reads the 40 bottom ones', () => {
    let looks = 0;
    const rows = ['2 background tasks running', ...Array.from({ length: 45 }, () => ''), 'prompt'];
    const e = env({
      sleepMin: 1,
      now: NOW + 10 * 60000,
      look: look({ lines: () => (looks++, rows) }),
    });
    update(running(), { _tag: 'MaySleep' }, e);
    expect(looks).toBe(0);
    const done: Tab = { ...claude(), state: 'done', stateAt: new Date(NOW).toISOString() };
    const s = update(done, { _tag: 'MaySleep' }, e);
    expect(looks).toBe(1);
    // The plate is above the 40 bottom rows: old output, the tab falls asleep.
    expect(s.tab.life._tag).toBe('falling');
    expect(tags(s)).toContain('KillTree');
  });
});

describe('the sleep look reads the 40 bottom rows of the buffer, as legacy did (docs/answers-03-s6.md §5)', () => {
  const PLATE = '2 background tasks running';
  /** The plate `up` rows above the last row of a buffer of 60 rows; the look gets what it asks for. */
  const sleepWith = (up: number, give: (rows: string[], last?: number) => string[]) => {
    const rows = Array.from({ length: 60 }, (_, i) => (i === 59 - up ? PLATE : i === 59 ? 'prompt' : ''));
    const asked: (number | undefined)[] = [];
    const e = env({
      sleepMin: 1,
      now: NOW + 10 * 60000,
      look: look({ lines: (last) => (asked.push(last), give(rows, last)) }),
    });
    const done: Tab = { ...claude(), state: 'done', stateAt: new Date(NOW).toISOString() };
    return { life: update(done, { _tag: 'MaySleep' }, e).tab.life._tag, asked };
  };
  const bottom = (rows: string[], last?: number): string[] => (last === undefined ? rows : rows.slice(-last));

  it('asks the screen for 40 rows, once', () => {
    expect(sleepWith(50, bottom).asked).toEqual([40]);
  });

  it('a plate in the 40th row from the bottom is seen; in the 41st it is old output and the tab falls asleep', () => {
    // The plate counts only in the six bottom rows that have text, so the rows between are empty.
    expect(sleepWith(39, bottom).life).toBe('running');
    expect(sleepWith(40, bottom).life).toBe('falling');
  });

  it('a look that gives every row of the buffer is cut to the 40 bottom ones here', () => {
    expect(sleepWith(39, (rows) => rows).life).toBe('running');
    expect(sleepWith(40, (rows) => rows).life).toBe('falling');
  });
});

describe('infoOf', () => {
  it('what the windows see: the record and the facts of the shell', () => {
    const info = infoOf(running({ kind: 'claude' }), { pid: 77, attached: 2 });
    expect(info).toMatchObject({ sid: SID, pid: 77, attached: 2, cols: 80, rows: 24 });
  });
});

describe('who made the last turn', () => {
  it('a wake-up counts as a turn of the human: a tab woken a moment ago does not fall asleep', () => {
    const now = NOW + 10 * 60000;
    const e = env({ sleepMin: 1, now });
    const done: Tab = { ...claude(), state: 'done', stateAt: new Date(NOW).toISOString() };
    expect(update(done, { _tag: 'MaySleep' }, e).tab.life._tag).toBe('falling');
    const s = update({ ...done, wokeAt: now - 1000 }, { _tag: 'MaySleep' }, e);
    expect(s.tab.life._tag).toBe('running');
    expect(tags(s)).not.toContain('KillTree');
  });
});
