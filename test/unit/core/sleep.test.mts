// The rules of the sleep of a Claude tab as pure functions (plan 03 S7, step 5.5): every condition of `maySleep`, what
// on the screen is in the way, a sleep that got stuck, a tab that fell asleep.
import { describe, expect, it } from 'vite-plus/test';
import { Schema } from 'effect';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import * as rules from '../../../daemon/next/core/sleep.ts';
import { sleepBlockOf, type SleepTab } from '../../../daemon/next/core/sleep.ts';
import { old, withLife, type Old } from './old-flags.ts';

// The cases below are written with the flags of before S7.7 (ready, sleep, wakeQ, killed): see old-flags.ts.
const maySleep = old(rules.maySleep);
const sleepStuck = old(rules.sleepStuck);
const fellAsleep = old(rules.fellAsleep);
import { SLEEP_EXIT_MS } from '../../../daemon/next/core/state-rules.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const NOW = 10 * 3600_000;
const MIN = 15;
const tabOf = (o: Old<SleepTab> = {}, meta: Record<string, unknown> = {}): SleepTab => withLife(flagsTab(o, meta));
const flagsTab = (o: Old<SleepTab> = {}, meta: Record<string, unknown> = {}) => ({
  desc: {
    sid: 'sid-1',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'claude.exe',
    args: [],
    meta: { kind: 'claude', claudeSessionId: A, ...meta },
    createdAt: '2026-12-04T10:00:00.000Z',
    autoTitle: '',
    titleManual: false,
  },
  sleep: '',
  pid: 4001,
  cols: 80,
  rows: 24,
  attached: 0,
  hook: null,
  state: 'done',
  stateAt: '2026-12-04T10:00:00.000Z',
  prompt: null,
  reply: null,
  unseen: true,
  runs: '',
  runsKind: '',
  warmLast: null,
  sid: 'sid-1',
  agent: 'claude',
  ready: true,
  canWake: true,
  wakeNote: 'спит',
  wakeQ: null,
  killed: false,
  ptyExited: false,
  humanAt: NOW - MIN * 60000,
  warmOver: false,
  warmMaxMs: 5 * 3600_000,
  warmSkip: '',
  draft: false,
  sleepSkip: '',
  gen: 3,
  sleepGen: 0,
  ...o,
});
const clear = (): string => '';
const never = (): string => {
  throw new Error('the screen must not be read');
};
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
const logs = (s: { actions: readonly any[] }): string[] => s.actions.filter((a) => a._tag === 'Log').map((a) => a.line);
const NONE = { patch: {}, actions: [] };

describe('maySleep: is it time to put a Claude tab to sleep', () => {
  it('a Claude tab "done" for the threshold: the tree is killed, the tab is "going", a timer watches the exit', () => {
    const step = maySleep(tabOf(), MIN, NOW, clear);
    expect(step.patch).toEqual({ sleepSkip: '', sleep: 'going', sleepGen: 3 });
    expect(step.actions).toEqual([
      { _tag: 'Log', line: `терминал sid-1: «готово» дольше 15 мин — усыпляю claude: дерево pid 4001, разговор ${A}` },
      { _tag: 'StartTimer', name: 'sleep-stuck', ms: SLEEP_EXIT_MS },
      { _tag: 'KillTree', what: 'усыпление' },
    ]);
  });

  it.each([
    ['the threshold is 0 (sleep is off)', {}, 0],
    ['the tab sleeps already', { sleep: 'asleep' }, MIN],
    ['the tab is falling asleep', { sleep: 'going' }, MIN],
    ['input is held for the tab', { wakeQ: [] }, MIN],
    ['the process has not started yet', { ready: false }, MIN],
    ['the tab has no recipe of waking up', { canWake: false }, MIN],
    ['the tab is not Claude', { agent: 'codex' }, MIN],
    ['the tab is not "done"', { state: 'waiting' }, MIN],
    ['the tab is being closed', { killed: true }, MIN],
    ['the process has exited', { ptyExited: true }, MIN],
    ['the threshold has not passed', { humanAt: NOW - MIN * 60000 + 1 }, MIN],
  ] as [string, Old<SleepTab>, number][])('never when %s — and the screen is not read', (_name, o, min) => {
    expect(maySleep(tabOf(o), min, NOW, never)).toEqual(NONE);
  });

  it('never without a real number of the conversation', () => {
    expect(maySleep(tabOf({}, { claudeSessionId: 'not-a-number' }), MIN, NOW, never)).toEqual(NONE);
    expect(maySleep(tabOf({}, { claudeSessionId: undefined }), MIN, NOW, never)).toEqual(NONE);
  });

  it('a tab with the cache warm on is kept awake until the limit of the warm; then the limit is said once', () => {
    const warm = { warm: '1' };
    expect(maySleep(tabOf({}, warm), MIN, NOW, never)).toEqual(NONE);
    const over = maySleep(tabOf({ warmOver: true }, warm), MIN, NOW, clear);
    expect(over.patch).toMatchObject({ warmSkip: 'предел', sleep: 'going' });
    expect(logs(over)[0]).toBe('терминал sid-1: прогрев — вышел предел 5 ч, больше не грею');
    const again = maySleep(tabOf({ warmOver: true, warmSkip: 'предел' }, warm), MIN, NOW, clear);
    expect('warmSkip' in again.patch).toBe(false);
    expect(logs(again)).toHaveLength(1);
    // The limit is said even when something then keeps the tab awake.
    const blocked = maySleep(tabOf({ warmOver: true, draft: true }, warm), MIN, NOW, never);
    expect(blocked.patch).toEqual({ warmSkip: 'предел', sleepSkip: 'в поле набран текст без Enter' });
    // Without the warm the passed limit says nothing.
    expect(logs(maySleep(tabOf({ warmOver: true }), MIN, NOW, clear))).toHaveLength(1);
  });

  it('text typed without Enter keeps the tab awake, the screen is not even read; the reason is said once', () => {
    const step = maySleep(tabOf({ draft: true }), MIN, NOW, never);
    expect(step.patch).toEqual({ sleepSkip: 'в поле набран текст без Enter' });
    expect(logs(step)).toEqual([
      'терминал sid-1: «готово» дольше 15 мин, но не усыпляю — в поле набран текст без Enter',
    ]);
    expect(maySleep(tabOf({ draft: true, sleepSkip: 'в поле набран текст без Enter' }), MIN, NOW, never)).toEqual(NONE);
  });

  it('something on the screen keeps the tab awake; another reason is said again; a clear screen forgets the reason', () => {
    const step = maySleep(tabOf(), MIN, NOW, () => 'на экране строка лимита подписки');
    expect(step.patch).toEqual({ sleepSkip: 'на экране строка лимита подписки' });
    expect(tags(step)).toEqual(['Log']);
    const other = maySleep(tabOf({ sleepSkip: 'в поле набран текст без Enter' }), MIN, NOW, () => 'другое');
    expect(other.patch).toEqual({ sleepSkip: 'другое' });
    const then = maySleep(tabOf({ sleepSkip: 'другое' }), MIN, NOW, clear);
    expect(then.patch.sleepSkip).toBe('');
    expect(then.patch.sleep).toBe('going');
  });
});

describe('sleepBlockOf: what at the bottom of the screen is in the way of sleep', () => {
  const filler = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i}`);

  it('nothing on a plain screen', () => {
    expect(sleepBlockOf([])).toBe('');
    expect(sleepBlockOf(filler(30))).toBe('');
  });

  it('background tasks in the last six rows', () => {
    const found = sleepBlockOf([...filler(10), '2 background tasks running', 'esc to cancel']);
    expect(found).toContain('на экране фоновые задачи');
    // Higher than the last six rows it is the past.
    expect(sleepBlockOf(['2 background tasks running', ...filler(6)])).toBe('');
  });

  it('the line of the subscription limit in the last fifteen rows, behind any marks before the first letter', () => {
    const limit = "⚠ ● You've hit your session limit · resets 5pm";
    expect(sleepBlockOf([...filler(5), limit, ...filler(14)])).toBe('на экране строка лимита подписки');
    expect(sleepBlockOf([limit, ...filler(15)])).toBe('');
  });
});

describe('sleepStuck: the exit of the tree did not come in time', () => {
  const going = (o: Old<SleepTab> = {}): SleepTab => tabOf({ sleep: 'going', sleepGen: 3, ...o });

  it('the process lives: the sleep is cancelled, the held input goes to the process', () => {
    const step = sleepStuck(going({ wakeQ: ['ab', 'c\r'] }));
    expect(step.patch).toEqual({ sleep: '', wakeQ: null });
    expect(step.actions).toEqual([
      {
        _tag: 'Log',
        line: `терминал sid-1: claude не вышел за ${SLEEP_EXIT_MS} мс — сон отменён, вкладка работает как была`,
      },
      { _tag: 'Feed', data: 'abc\r' },
    ]);
    expect(tags(sleepStuck(going({ wakeQ: [] })))).toEqual(['Log']);
    expect(sleepStuck(going({ wakeQ: [] })).patch).toEqual({ sleep: '', wakeQ: null });
    expect(tags(sleepStuck(going()))).toEqual(['Log']);
  });

  it('the process has exited without its event: the tab counts as asleep', () => {
    const step = sleepStuck(going({ ptyExited: true }));
    expect(step.patch).toEqual({ busyTimer: null, sleep: 'asleep' });
    expect(logs(step)).toEqual([
      `терминал sid-1: claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — считаю уснувшим`,
      'терминал sid-1: claude уснул (код -1), экран оставлен, разбудит ввод',
    ]);
  });

  it('a timer of another process, or of a tab that is not falling asleep, does nothing', () => {
    expect(sleepStuck(going({ gen: 4 }))).toEqual(NONE);
    expect(sleepStuck(going({ sleep: '' }))).toEqual(NONE);
    expect(sleepStuck(going({ sleep: 'asleep' }))).toEqual(NONE);
  });
});

describe('fellAsleep: the tree is gone', () => {
  it('the timers of the process go, the screen gets the line, the windows are told the tab sleeps', () => {
    const step = fellAsleep(tabOf({ sleep: 'going', rows: 30 }), 1);
    expect(step.patch).toEqual({ busyTimer: null, sleep: 'asleep' });
    expect(step.actions.slice(0, 5)).toEqual([
      { _tag: 'DropTimer', name: 'sleep-stuck' },
      { _tag: 'DropTimer', name: 'busy-timer' },
      { _tag: 'DropTimer', name: 'jolt' },
      { _tag: 'DropTimer', name: 'jolt-back' },
      { _tag: 'DropTimer', name: 'warm-enter' },
    ]);
    expect(tags(step).slice(5)).toEqual(['Log', 'Output', 'Broadcast']);
    const out = (step.actions[6] as { data: string }).data;
    // Mouse and focus modes off, the scroll region reset, the cursor to the last row, the dim note.
    expect(out).toBe(
      '\x1b[?1004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?6l\x1b[r\x1b[30;1H\x1b[0m\r\n\x1b[2m[спит]\x1b[0m',
    );
    const updated = (step.actions[7] as { msg: any }).msg;
    expect(updated.ev).toBe('updated');
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(updated.session);
    expect(updated.session).toMatchObject({ asleep: true, pid: 0, state: 'done' });
  });

  it('input held while the tab was falling asleep wakes it at once; an empty hold does not', () => {
    expect(tags(fellAsleep(tabOf({ sleep: 'going', wakeQ: ['x'] }), 0)).at(-1)).toBe('WakeUp');
    expect(tags(fellAsleep(tabOf({ sleep: 'going', wakeQ: [] }), 0)).at(-1)).toBe('Broadcast');
    expect(tags(fellAsleep(tabOf({ sleep: 'going' }), 0)).at(-1)).toBe('Broadcast');
  });

  it('a tab without a note of waking shows empty brackets', () => {
    const step = fellAsleep(tabOf({ sleep: 'going', wakeNote: '' }), 0);
    expect((step.actions[6] as { data: string }).data.endsWith('\x1b[2m[]\x1b[0m')).toBe(true);
  });
});
