// The rules of the cache warm of a Claude tab as a pure function (plan 03 S7, step 5.7): every branch of `mayWarm`,
// the mark at the ♨ icon, what is read and when.
import { describe, expect, it } from 'vite-plus/test';
import { Schema } from 'effect';
import { inputBox } from '../../../daemon/next/core/input-box.ts';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import { WARM_TEXT } from '../../../daemon/next/core/state-rules.ts';
import { mayWarm, warmBy, type WarmLook, type WarmTab } from '../../../daemon/next/core/warm.ts';
import { withLife, type Old } from './old-flags.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const NOW = 20 * 3600_000;
const WARM_MS = 50 * 60000;
const LINE = '─'.repeat(40);
const BOX = ['answer of claude', LINE, '❯', LINE];
const NO_BOX = ['Do you want to proceed?', '❯ 1. Yes', '  2. No'];
// The cases below are written with the flags of before S7.7 (ready, sleep, wakeQ, killed): see old-flags.ts.
const tabOf = (o: Old<WarmTab> = {}, meta: Record<string, unknown> = {}): WarmTab => withLife(flagsTab(o, meta));
const flagsTab = (o: Old<WarmTab> = {}, meta: Record<string, unknown> = {}) => ({
  desc: {
    sid: 'sid-1',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'claude.exe',
    args: [],
    meta: { kind: 'claude', claudeSessionId: A, warm: '1', ...meta },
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
  unseen: false,
  runs: '',
  runsKind: '',
  warmLast: null,
  sid: 'sid-1',
  agent: 'claude',
  ready: true,
  wakeQ: null,
  killed: false,
  ptyExited: false,
  menu: false,
  draft: false,
  humanAt: NOW - WARM_MS,
  warmAt: 0,
  warmMs: WARM_MS,
  warmMaxMs: 5 * 3600_000,
  warmOver: false,
  warmSkip: '',
  warmMiss: 0,
  warmTurn: null,
  gen: 4,
  ...o,
});
/** A look that counts what was read. */
const lookOf = (o: { block?: string; rows?: string[]; version?: string } = {}) => {
  const read: string[] = [];
  const look: WarmLook = {
    block: () => (read.push('block'), o.block ?? ''),
    rows: () => (read.push('rows'), o.rows ?? BOX),
    version: () => (read.push('version'), o.version ?? ''),
  };
  return { look, read };
};
const never: WarmLook = {
  block: () => {
    throw new Error('the screen must not be read');
  },
  rows: () => {
    throw new Error('the screen must not be read');
  },
  version: () => {
    throw new Error('the version must not be read');
  },
};
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
const logs = (s: { actions: readonly any[] }): string[] => s.actions.filter((a) => a._tag === 'Log').map((a) => a.line);
const frames = (s: { actions: readonly any[] }): any[] =>
  s.actions.filter((a) => a._tag === 'Broadcast').map((a) => a.msg);
const NONE = { patch: {}, actions: [] };

describe('the screens of these tests', () => {
  it('an empty input field of Claude, and a question without one', () => {
    expect(inputBox(BOX)).toBe(true);
    expect(inputBox(NO_BOX)).toBe(false);
  });
});

describe('mayWarm: the warm is sent', () => {
  it('to a Claude tab "done" for the pause, with an empty input field: the mark, the hidden turn, the text, Enter apart', () => {
    const { look, read } = lookOf();
    const step = mayWarm(tabOf(), NOW, look);
    expect(read).toEqual(['block', 'rows']);
    expect(step.patch).toEqual({
      warmMiss: 0,
      warmSkip: '',
      warmAt: NOW,
      warmLast: { how: 'sent', why: '', at: NOW },
      warmTurn: { at: NOW, hand: false, busy: false },
      warmEnterGen: 4,
    });
    expect(tags(step)).toEqual(['Broadcast', 'Log', 'WritePty', 'StartTimer']);
    const updated = frames(step)[0];
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(updated.session);
    expect(updated).toMatchObject({ ev: 'updated', session: { warmLast: { how: 'sent', at: NOW } } });
    expect(logs(step)).toEqual([`терминал sid-1: прогрев кеша, разговор ${A}`]);
    expect(step.actions[2]).toEqual({ _tag: 'WritePty', data: WARM_TEXT });
    expect(step.actions[3]).toEqual({ _tag: 'StartTimer', name: 'warm-enter', ms: 300 });
  });

  it('to a claude started by hand in a plain terminal: no number of a conversation is needed', () => {
    const tab = tabOf({ agent: '', runs: 'claude' }, { kind: 'shell', claudeSessionId: undefined });
    const step = mayWarm(tab, NOW, lookOf().look);
    expect(step.patch.warmTurn).toEqual({ at: NOW, hand: true, busy: false });
    expect(logs(step)).toEqual(['терминал sid-1: прогрев кеша, claude запущен руками в терминале']);
  });

  it('the pause counts from the later of the last real turn and the last warm', () => {
    expect(mayWarm(tabOf({ humanAt: NOW - WARM_MS + 1 }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ warmAt: NOW - WARM_MS + 1 }), NOW, never)).toEqual(NONE);
    expect(tags(mayWarm(tabOf({ warmAt: NOW - WARM_MS }), NOW, lookOf().look))).toContain('WritePty');
  });
});

describe('mayWarm: who is warmed', () => {
  it('warmBy: a Claude tab, a claude started by hand, nobody else', () => {
    expect(warmBy({ agent: 'claude', runs: '' })).toBe('tab');
    expect(warmBy({ agent: '', runs: 'claude' })).toBe('hand');
    expect(warmBy({ agent: 'codex', runs: 'claude' })).toBe('');
    expect(warmBy({ agent: '', runs: 'grok' })).toBe('');
  });

  it.each([
    ['the warm is off', {}, { warm: undefined }],
    ['a warm turn goes', { warmTurn: { at: NOW - 1000 } }, {}],
    ['the tab sleeps', { sleep: 'asleep' }, {}],
    ['input is held for the tab', { wakeQ: [] }, {}],
    ['the process has not started', { ready: false }, {}],
    ['the tab is not Claude', { agent: 'codex' }, {}],
    ['a menu is on the screen', { menu: true }, {}],
    ['the tab is being closed', { killed: true }, {}],
    ['the process has exited', { ptyExited: true }, {}],
    ['the tab has no state', { state: '' }, {}],
    ['the tab is in error', { state: 'error' }, {}],
  ] as [string, Old<WarmTab>, Record<string, unknown>][])('never when %s — nothing is read', (_name, o, meta) => {
    expect(mayWarm(tabOf(o, meta), NOW, never)).toEqual(NONE);
  });

  it('a Claude tab without a real number of the conversation is not warmed', () => {
    expect(mayWarm(tabOf({}, { claudeSessionId: 'not-a-number' }), NOW, never)).toEqual(NONE);
  });
});

describe('mayWarm: the warm is skipped, and the mark says why', () => {
  const skip = (step: { patch: any }): unknown => step.patch.warmLast;

  it('Claude still answers or waits for an answer when the pause has passed: only the mark', () => {
    const working = mayWarm(tabOf({ state: 'working' }), NOW, never);
    expect(working.patch).toEqual({ warmLast: { how: 'skip', why: 'answer', at: NOW } });
    expect(tags(working)).toEqual(['Broadcast']);
    expect(skip(mayWarm(tabOf({ state: 'waiting' }), NOW, never))).toEqual({ how: 'skip', why: 'ask', at: NOW });
    // Before the pause has passed there is nothing to say.
    expect(mayWarm(tabOf({ state: 'working', humanAt: NOW - WARM_MS + 1 }), NOW, never)).toEqual(NONE);
    // And not for a tab that would not be warmed anyway.
    expect(mayWarm(tabOf({ state: 'working', sleep: 'asleep' }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working', wakeQ: [] }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working', ready: false }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working', killed: true }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working', ptyExited: true }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working', agent: 'codex' }), NOW, never)).toEqual(NONE);
    expect(mayWarm(tabOf({ state: 'working' }, { warm: undefined }), NOW, never)).toEqual(NONE);
  });

  it('the same skip again is silent; another reason is told', () => {
    const was = { how: 'skip' as const, why: 'answer', at: NOW - 1000 };
    expect(mayWarm(tabOf({ state: 'working', warmLast: was, humanAt: NOW - WARM_MS - 5000 }), NOW, never)).toEqual(
      NONE,
    );
    const other = mayWarm(tabOf({ state: 'waiting', warmLast: was, humanAt: NOW - WARM_MS - 5000 }), NOW, never);
    expect(skip(other)).toEqual({ how: 'skip', why: 'ask', at: NOW });
  });

  it('the limit of the warm has passed: said once in the log, the mark "over"', () => {
    const step = mayWarm(tabOf({ warmOver: true }), NOW, never);
    expect(step.patch).toEqual({ warmSkip: 'предел', warmLast: { how: 'skip', why: 'over', at: NOW } });
    expect(logs(step)).toEqual(['терминал sid-1: прогрев — вышел предел 5 ч, больше не грею']);
    expect(tags(step)).toEqual(['Log', 'Broadcast']);
    expect(logs(mayWarm(tabOf({ warmOver: true, warmSkip: 'предел' }), NOW, never))).toEqual([]);
  });

  it('text typed without Enter: the bottom of the screen is not asked for, only the rows', () => {
    const { look, read } = lookOf();
    const step = mayWarm(tabOf({ draft: true }), NOW, look);
    expect(read).toEqual(['rows']);
    expect(step.patch).toEqual({
      warmSkip: 'в поле набран текст без Enter',
      warmLast: { how: 'skip', why: 'draft', at: NOW },
      warmMiss: 0,
    });
    expect(logs(step)).toEqual(['терминал sid-1: прогрев пропущен — в поле набран текст без Enter']);
  });

  it('background tasks or the limit line on the screen', () => {
    const tasks = mayWarm(tabOf(), NOW, lookOf({ block: 'на экране фоновые задачи («2 shells»)' }).look);
    expect(skip(tasks)).toEqual({ how: 'skip', why: 'tasks', at: NOW });
    expect(logs(tasks)).toEqual(['терминал sid-1: прогрев пропущен — на экране фоновые задачи («2 shells»)']);
    const limit = mayWarm(tabOf(), NOW, lookOf({ block: 'на экране строка лимита подписки' }).look);
    expect(skip(limit)).toEqual({ how: 'skip', why: 'limit', at: NOW });
  });

  it('the reason of a skip is logged once; the mark and the count are still kept', () => {
    const why = 'на экране строка лимита подписки';
    const step = mayWarm(tabOf({ warmSkip: why, warmMiss: 2 }), NOW, lookOf({ block: why }).look);
    expect(logs(step)).toEqual([]);
    expect(step.patch).toEqual({ warmLast: { how: 'skip', why: 'limit', at: NOW }, warmMiss: 0 });
  });

  it('no empty input field: the mark says what is there; the third miss in a row logs the version of Claude once', () => {
    const none = ['some output', 'more output'];
    expect(inputBox(none)).toBe(false);
    const first = mayWarm(tabOf(), NOW, lookOf({ rows: none }).look);
    expect(first.patch).toMatchObject({ warmLast: { how: 'skip', why: 'none' }, warmMiss: 1 });
    expect(logs(first)).toEqual([
      'терминал sid-1: прогрев пропущен — внизу экрана нет пустого поля ввода Claude (вопрос, меню или оболочка)',
    ]);
    const second = lookOf({ rows: none, version: '2.1.332' });
    const third = mayWarm(tabOf({ warmMiss: 2, warmSkip: logs(first)[0]!.split(' — ')[1]! }), NOW, second.look);
    expect(second.read).toEqual(['block', 'rows', 'version']);
    expect(third.patch.warmMiss).toBe(3);
    expect(logs(third)).toHaveLength(1);
    expect(logs(third)[0]).toContain('поле ввода Claude не найдено 3 раза подряд; Claude 2.1.332');
    const unknown = mayWarm(tabOf({ warmMiss: 2 }), NOW, lookOf({ rows: none }).look);
    expect(logs(unknown).at(-1)).toContain('Claude (версия неизвестна)');
    // The fourth miss is silent again, and the version is not read.
    const fourth = lookOf({ rows: none });
    expect(mayWarm(tabOf({ warmMiss: 3 }), NOW, fourth.look).patch.warmMiss).toBe(4);
    expect(fourth.read).toEqual(['block', 'rows']);
  });

  it('a question on the screen is not "no field": the count of misses starts again', () => {
    const step = mayWarm(tabOf({ warmMiss: 2 }), NOW, lookOf({ rows: NO_BOX }).look);
    expect(step.patch.warmMiss).toBe(0);
    expect((step.patch.warmLast as { why: string }).why).not.toBe('none');
  });
});

describe('mayWarm: the mark is taken off, the warm turn is not hidden for ever', () => {
  it('the warm is switched off: the mark goes, the windows are told a tab without it', () => {
    const step = mayWarm(
      tabOf({ warmLast: { how: 'sent', why: '', at: NOW - 1000 } }, { warm: undefined }),
      NOW,
      never,
    );
    expect(step.patch).toEqual({ warmLast: null });
    expect('warmLast' in frames(step)[0].session).toBe(false);
  });

  it('a skip after which the human worked is no longer true; a sent mark stays', () => {
    const skipped = { how: 'skip' as const, why: 'answer', at: NOW - WARM_MS - 10 };
    const step = mayWarm(tabOf({ warmLast: skipped, humanAt: NOW - WARM_MS + 5 }), NOW, never);
    expect(step.patch).toEqual({ warmLast: null });
    const sent = { how: 'sent' as const, why: '', at: NOW - WARM_MS - 10 };
    expect(mayWarm(tabOf({ warmLast: sent, humanAt: NOW - WARM_MS + 5 }), NOW, never)).toEqual(NONE);
  });

  it('a warm turn that goes longer than three minutes is not hidden any more', () => {
    const step = mayWarm(tabOf({ warmTurn: { at: NOW - 180000 }, humanAt: NOW }), NOW, never);
    expect(step.patch).toEqual({ warmTurn: null });
    expect(logs(step)).toEqual(['терминал sid-1: ход прогрева идёт дольше 180 с — больше не прячу его']);
    expect(mayWarm(tabOf({ warmTurn: { at: NOW - 179999 } }), NOW, never)).toEqual(NONE);
  });
});
