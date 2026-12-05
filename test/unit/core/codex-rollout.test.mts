// OSC 9 of Codex and the number of the conversation from the rollout journals, as a pure function (plan 03 S7,
// step 5.12): what is an OSC 9 of Codex, what it does to the state, when the journals are asked for and which one fits.
import { describe, expect, it } from 'vite-plus/test';
import { RUNNING } from '../../../daemon/next/core/life.ts';
import { Schema } from 'effect';
import {
  osc9Step,
  ownsOsc9,
  type Osc9Look,
  type Osc9Tab,
  type RolloutMeta,
} from '../../../daemon/next/core/codex-rollout.ts';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const CREATED = '2026-12-04T10:00:00.000Z';
const BORN = Date.parse(CREATED);
const NOW = BORN + 60_000;
const tabOf = (o: Partial<Osc9Tab> = {}, meta: Record<string, unknown> = {}): Osc9Tab => ({
  desc: {
    sid: 'sid-1',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'codex.exe',
    args: [],
    meta: { kind: 'codex', ...meta },
    createdAt: CREATED,
    autoTitle: '',
    titleManual: false,
  },
  life: RUNNING,
  pid: 4001,
  cols: 80,
  rows: 24,
  attached: 0,
  hook: null,
  prompt: null,
  reply: null,
  runs: '',
  runsKind: '',
  warmLast: null,
  sid: 'sid-1',
  agent: 'codex',
  stateAgent: 'codex',
  state: 'working',
  stateBy: 'screen',
  stateAt: CREATED,
  unseen: false,
  workingAt: BORN + 30_000,
  busySeen: true,
  busyOn: 0,
  busyOff: 0,
  settleUntil: 0,
  warmTurn: null,
  codexLooked: false,
  enterAt: 0,
  ...o,
});
const journal = (id: unknown, o: Partial<RolloutMeta> = {}): RolloutMeta => ({
  id,
  timestamp: new Date(BORN + 5000).toISOString(),
  cwd: 'C:/work',
  ...o,
});
/** A look that remembers what was asked. */
const lookOf = (rollouts: RolloutMeta[] = [], taken: unknown[] = []) => {
  const asked: (number | string)[] = [];
  const look: Osc9Look = {
    rollouts: (from) => (asked.push(from), rollouts),
    taken: () => (asked.push('taken'), new Set(taken)),
    same: (a, b) => a.toLowerCase() === b.toLowerCase(),
  };
  return { look, asked };
};
const never: Osc9Look = {
  rollouts: () => {
    throw new Error('the journals must not be read');
  },
  taken: () => {
    throw new Error('the tabs must not be asked');
  },
  same: () => {
    throw new Error('no folders to compare');
  },
};
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
const logs = (s: { actions: readonly any[] }): string[] => s.actions.filter((a) => a._tag === 'Log').map((a) => a.line);
const frames = (s: { actions: readonly any[] }): any[] =>
  s.actions.filter((a) => a._tag === 'Broadcast').map((a) => a.msg);

describe('ownsOsc9: which OSC 9 is a notification of Codex', () => {
  it('any text in a Codex tab, an answer of digits too', () => {
    expect(ownsOsc9('codex', 'Done: the file is written')).toBe(true);
    expect(ownsOsc9('codex', '1572')).toBe(true);
    expect(ownsOsc9('codex', '')).toBe(true);
  });

  it('the ConEmu kinds "code;parameters" are not: progress, the folder', () => {
    expect(ownsOsc9('codex', '4;1;50')).toBe(false);
    expect(ownsOsc9('codex', '9;C:/work')).toBe(false);
    expect(ownsOsc9('codex', '12;x')).toBe(false);
    expect(ownsOsc9('codex', '123;x')).toBe(true);
  });

  it('never in a tab that is not Codex', () => {
    expect(ownsOsc9('claude', 'Done')).toBe(false);
    expect(ownsOsc9('', 'Done')).toBe(false);
  });
});

describe('osc9Step: the state', () => {
  const known = { codexSessionId: A };

  it('the end of a turn: done by osc9, and late frames change nothing for a while', () => {
    const step = osc9Step(tabOf({}, known), 'All tests pass', NOW, never);
    expect(step.patch).toMatchObject({ state: 'done', stateBy: 'osc9', settleUntil: NOW + 1500 });
    expect(frames(step)[0]).toMatchObject({ ev: 'state', sid: 'sid-1', state: 'done', by: 'osc9' });
    expect(step.meta).toBeUndefined();
    expect('codexLooked' in step.patch).toBe(false);
  });

  it.each([
    'Approval requested: run npm test',
    'Codex wants to edit a.ts',
    'Plan mode prompt: go?',
    'Question: which?',
  ])('a question (%s): waiting', (d) => {
    expect(osc9Step(tabOf({}, known), d, NOW, never).patch).toMatchObject({ state: 'waiting', stateBy: 'osc9' });
  });

  it('the words of a question in the middle of an answer are the end of a turn', () => {
    expect(osc9Step(tabOf({}, known), 'I asked: Question: which?', NOW, never).patch.state).toBe('done');
  });

  it('the pause for late frames is set even when the state does not change', () => {
    const step = osc9Step(tabOf({ state: 'done', stateBy: 'osc9' }, known), 'again', NOW, never);
    expect(step.patch.settleUntil).toBe(NOW + 1500);
  });
});

describe('osc9Step: the number of the conversation from the journals', () => {
  it('one journal fits: the number is set, saved, and the windows are told the tab with it — after the state', () => {
    const { look, asked } = lookOf([journal(A)]);
    const step = osc9Step(tabOf(), 'Done', NOW, look);
    expect(step.meta).toEqual({ kind: 'codex', codexSessionId: A });
    expect(step.patch.codexLooked).toBe(true);
    expect(tags(step).slice(-3)).toEqual(['Log', 'Persist', 'Broadcast']);
    expect(logs(step).at(-1)).toBe(
      `вкладка sid-1: разговор Codex нет → ${A} (SessionStart не пришёл после первого ответа — номер из журнала разговора)`,
    );
    const updated = frames(step).at(-1);
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(updated.session);
    expect(updated).toMatchObject({ ev: 'updated', session: { state: 'done', meta: { codexSessionId: A } } });
    expect(frames(step)[0].ev).toBe('state');
    // The journals are asked for from the start of the turn, two seconds earlier.
    expect(asked).toContain(BORN + 30_000 - 2000);
  });

  it('the start of the turn is the last Enter; without it the start of "working"; without both the start of the tab', () => {
    const from = (o: Partial<Osc9Tab>): unknown => {
      const { look, asked } = lookOf();
      osc9Step(tabOf(o), 'Done', NOW, look);
      return asked.find((x) => typeof x === 'number');
    };
    expect(from({ enterAt: BORN + 40_000 })).toBe(BORN + 38_000);
    expect(from({ enterAt: 0, workingAt: BORN + 30_000 })).toBe(BORN + 28_000);
    expect(from({ enterAt: 0, workingAt: 0, state: 'done' })).toBe(BORN - 2000);
    // Never earlier than the start of the tab.
    expect(from({ enterAt: BORN - 50_000 })).toBe(BORN - 2000);
  });

  it('once per tab: the number is known, or the journals were looked through, or the tab is not Codex by its kind', () => {
    expect(tags(osc9Step(tabOf({}, { codexSessionId: A }), 'Done', NOW, never))).toEqual(['Log', 'Broadcast']);
    expect('codexLooked' in osc9Step(tabOf({ codexLooked: true }), 'Done', NOW, never).patch).toBe(false);
    expect('codexLooked' in osc9Step(tabOf({}, { kind: 'agent:codex' }), 'Done', NOW, never).patch).toBe(false);
  });

  it('no journal fits: one line in the log, the look is not repeated', () => {
    const step = osc9Step(tabOf(), 'Done', NOW, lookOf().look);
    expect(step.meta).toBeUndefined();
    expect(step.patch.codexLooked).toBe(true);
    expect(logs(step).at(-1)).toBe(
      'вкладка sid-1: SessionStart от Codex не пришёл после первого ответа; журналов разговора в C:/work с её запуска: 0 — номер не ставлю',
    );
    expect(tags(step)).not.toContain('Persist');
  });

  it('two journals fit (two tabs in one folder): no number — a wrong one is worse than none', () => {
    const step = osc9Step(tabOf(), 'Done', NOW, lookOf([journal(A), journal(B)]).look);
    expect(step.meta).toBeUndefined();
    expect(logs(step).at(-1)).toContain('с её запуска: 2 — номер не ставлю');
  });

  it.each([
    ['its number is not a number of a conversation', journal('not-a-number')],
    ['its number is taken by another tab', journal(B)],
    ['it was started before the tab', journal(A, { timestamp: new Date(BORN - 2001).toISOString() })],
    ['it has no time', journal(A, { timestamp: undefined })],
    ['it is of another folder', journal(A, { cwd: 'C:/other' })],
    ['it has no folder', journal(A, { cwd: undefined })],
  ] as [string, RolloutMeta][])('a journal does not fit when %s', (_name, j) => {
    const step = osc9Step(tabOf(), 'Done', NOW, lookOf([j], [B]).look);
    expect(step.meta).toBeUndefined();
    expect(logs(step).at(-1)).toContain('с её запуска: 0');
  });

  it('a journal started up to two seconds before the tab still fits; the folder is compared as the shell says', () => {
    const early = journal(A, { timestamp: new Date(BORN - 2000).toISOString(), cwd: 'c:/WORK' });
    expect(osc9Step(tabOf(), 'Done', NOW, lookOf([early]).look).meta).toEqual({ kind: 'codex', codexSessionId: A });
  });

  it('one of two journals is taken by another tab: the other one is ours', () => {
    const step = osc9Step(tabOf(), 'Done', NOW, lookOf([journal(A), journal(B)], [B]).look);
    expect(step.meta).toEqual({ kind: 'codex', codexSessionId: A });
  });

  it('a question looks for the number too: the first turn has ended with it', () => {
    const step = osc9Step(tabOf(), 'Question: which?', NOW, lookOf([journal(A)]).look);
    expect(step.patch.state).toBe('waiting');
    expect(frames(step).at(-1)).toMatchObject({ session: { state: 'waiting', meta: { codexSessionId: A } } });
  });
});
