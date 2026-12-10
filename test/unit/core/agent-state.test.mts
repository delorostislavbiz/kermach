// Unit tests of the pure reducer of the agent state (plan 7.1). The reference is the legacy code itself: the methods
// `setState` and `titleState` are cut out of daemon/daemon.js as text and run on a fake tab; the reducer of
// daemon/next/core/agent-state.ts has to give the same fields, the same log lines and the same event on every input of a
// grid (agent × state × who set it × new state × who sets × warm turn × time). Then a few cases by hand, as documentation.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  kindChanged,
  runsChanged,
  setState,
  stepEvent,
  stepLogs,
  titleSignal,
  type AgentModel,
  type WarmTurn,
} from '../../../daemon/next/core/agent-state.ts';
import * as rules from '../../../daemon/next/core/state-rules.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'), 'utf8');
const methodOf = (head: string): string => {
  const a = SRC.indexOf(`\n  ${head}`);
  if (a < 0) throw new Error(`not found in daemon/daemon.js: ${head}`);
  return SRC.slice(a + 1, SRC.indexOf('\n  }\n', a) + 4).trim();
};
const NAMES = [
  'SETTLE_MS',
  'LOUD_WORK_MS',
  'TITLE_RULES',
  'CLAUDE_WORK',
  'CLAUDE_IDLE',
  'CODEX_ASK_TITLE',
  'CODEX_WORK',
] as const;
/** A legacy method as a function of a fake tab; the clock, the log and the broadcast are ours. */
const legacy = (head: string) => {
  const make = new Function('log', 'broadcast', 'Date', ...NAMES, `return function ${methodOf(head)}`);
  return (self: any, now: number, args: unknown[]): { logs: string[]; events: unknown[] } => {
    const logs: string[] = [];
    const events: unknown[] = [];
    class At extends Date {
      static override now(): number {
        return now;
      }
    }
    const fn = make(
      (m: string) => logs.push(m),
      (m: unknown) => events.push(m),
      At,
      ...NAMES.map((n) => (rules as any)[n]),
    );
    fn.apply(self, args);
    return { logs, events };
  };
};
const legacySetState = legacy('setState(state, by) {');
const legacyTitleState = legacy('titleState(t) {');

const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);
const model = (o: Partial<AgentModel> = {}): AgentModel => ({
  sid: 'sid-1',
  agent: 'claude',
  stateAgent: 'claude',
  state: '',
  stateBy: '',
  stateAt: '',
  unseen: false,
  workingAt: 0,
  busySeen: true,
  busyOn: 7,
  busyOff: 9,
  settleUntil: 0,
  warmTurn: null,
  ...o,
});
const applied = (m: AgentModel, patch: Partial<AgentModel>): AgentModel => ({ ...m, ...patch });

const OTHER = Object.keys(rules.TITLE_RULES)[0] as string;
const AGENTS: Array<[string, string]> = [
  ['claude', 'claude'],
  ['codex', 'codex'],
  [OTHER, OTHER],
  ['', ''],
  // The agent of the tab has changed, the state is still counted by the earlier one.
  ['codex', 'claude'],
];
const STATES = ['', 'working', 'done', 'waiting', 'error'];
const BYS = ['hook', 'osc9', 'title', 'input', 'busy'];
const WARMS: Array<WarmTurn | null> = [
  null,
  { at: NOW - 1000, hand: false, busy: false },
  { at: NOW - 1000, hand: true, busy: false },
  { at: NOW - 1000, hand: true, busy: true },
];

describe('agent state reducer against the legacy setState', () => {
  it('gives the same fields, log lines and event on the whole grid', { timeout: 30000 }, () => {
    expect(OTHER).toBeTruthy();
    let n = 0;
    for (const [agent, stateAgent] of AGENTS)
      for (const state of STATES)
        for (const stateBy of ['', ...BYS])
          for (const next of STATES.slice(1))
            for (const by of BYS)
              for (const warmTurn of WARMS)
                for (const workingAt of [0, NOW - 100, NOW - 5000])
                  for (const unseen of [false, true]) {
                    const m = model({ agent, stateAgent, state, stateBy, warmTurn, workingAt, unseen, stateAt: 'was' });
                    const self: any = { ...m, warmTurn: warmTurn && { ...warmTurn } };
                    const ref = legacySetState(self, NOW, [next, by]);
                    const step = setState(m, next, by, NOW);
                    const where = JSON.stringify({
                      agent,
                      stateAgent,
                      state,
                      stateBy,
                      next,
                      by,
                      warmTurn,
                      workingAt,
                      unseen,
                    });
                    expect(applied(m, step.patch), where).toEqual(self);
                    expect(stepLogs(step), where).toEqual(ref.logs);
                    const event = stepEvent(step);
                    expect(event ? [event] : [], where).toEqual(ref.events);
                    n++;
                  }
    expect(n).toBe(5 * 5 * 6 * 4 * 5 * 4 * 3 * 2);
  });

  it('does not change the model it was given', () => {
    const m = Object.freeze(model({ state: 'working', warmTurn: Object.freeze({ at: 1, hand: true, busy: false }) }));
    expect(() => setState(m, 'working', 'title', NOW)).not.toThrow();
    expect(() => setState(m, 'done', 'hook', NOW)).not.toThrow();
  });
});

describe('title signal against the legacy titleState', () => {
  const TITLES = [
    '◐ work',
    '◑ work',
    '✳ idle',
    '⠋ codex',
    '[ ! ] Action Required',
    'plain title',
    '',
    // Titles of the agents known only by their title (TITLE_RULES).
    '⚠ Action Required - ⠙ - x',
    'x - grok',
    '✋ wait',
    '✦ work',
    '◇ ready',
    'π ! x',
    'π : x',
    'π > x',
    'OC | x',
    'x - action required',
    '⠙ droid',
    'cursor',
    'hermes',
  ];
  it('gives the same signal on the whole grid', { timeout: 30000 }, () => {
    let n = 0;
    for (const a of ['claude', 'codex', '', ...Object.keys(rules.TITLE_RULES)])
      for (const state of STATES)
        for (const settleUntil of [0, NOW + 1, NOW])
          for (const warmTurn of WARMS)
            for (const t of TITLES) {
              const m = model({ stateAgent: a, state, settleUntil, warmTurn });
              const calls: unknown[][] = [];
              const self: any = { ...m, setState: (...x: unknown[]) => calls.push(x) };
              legacyTitleState(self, NOW, [t]);
              const sig = titleSignal(m, t, NOW);
              const where = JSON.stringify({ a, state, settleUntil, warmTurn, t });
              expect(sig ? [[sig, 'title']] : [], where).toEqual(calls);
              n++;
            }
    expect(n).toBeGreaterThan(1000);
  });
});

describe('agent state reducer, cases by hand', () => {
  it('a Stop hook on a "done" tab is told again (the sound), a repeated "working" is not', () => {
    const done = model({ state: 'done', stateBy: 'title', unseen: true });
    expect(stepEvent(setState(done, 'done', 'hook', NOW))).toMatchObject({ state: 'done', by: 'hook', unseen: true });
    expect(stepEvent(setState(model({ state: 'working', stateBy: 'title' }), 'working', 'hook', NOW))).toBeNull();
  });

  it('Codex: the same state from the hook and then from OSC 9 is one event', () => {
    const m = model({ agent: 'codex', stateAgent: 'codex', state: 'done', stateBy: 'hook' });
    expect(setState(m, 'done', 'osc9', NOW)).toEqual({ patch: {}, actions: [] });
    expect(stepEvent(setState(m, 'done', 'hook', NOW))).not.toBeNull();
  });

  it('"done" marks the tab unseen, "working" clears the mark and restarts the busy line count', () => {
    const w = setState(model({ state: 'done', unseen: true }), 'working', 'title', NOW);
    expect(w.patch).toEqual({
      workingAt: NOW,
      busySeen: false,
      busyOn: 0,
      busyOff: 0,
      state: 'working',
      stateBy: 'title',
      stateAt: '2026-12-02T10:00:00.000Z',
      unseen: false,
    });
    expect(stepLogs(w)).toEqual(['терминал sid-1: состояние done → working (title)']);
  });

  it('a warm turn hides "working" and the end of the turn; the Stop hook ends the warm turn', () => {
    const m = model({ state: 'done', stateBy: 'hook', warmTurn: { at: NOW - 500, hand: false, busy: false } });
    expect(setState(m, 'working', 'hook', NOW)).toEqual({ patch: {}, actions: [] });
    expect(setState(m, 'done', 'hook', NOW)).toEqual({
      patch: { warmTurn: null },
      actions: [{ _tag: 'Log', line: 'терминал sid-1: прогрев кеша — ход закончен' }],
    });
  });

  it('a permission request during a warm turn is an ordinary state and ends the warm turn', () => {
    const m = model({ state: 'done', stateBy: 'hook', warmTurn: { at: NOW - 500, hand: false, busy: false } });
    const s = setState(m, 'waiting', 'hook', NOW);
    expect(s.patch.warmTurn).toBeNull();
    expect(stepEvent(s)).toMatchObject({ state: 'waiting', by: 'hook' });
  });

  it('a warm turn of a claude started by hand ends by the idle title after its spinner, with a settle pause', () => {
    const m = model({ state: 'done', warmTurn: { at: NOW - 500, hand: true, busy: false } });
    expect(setState(m, 'done', 'title', NOW)).toEqual({ patch: {}, actions: [] });
    const busy = setState(m, 'working', 'title', NOW);
    expect(busy).toEqual({ patch: { warmTurn: { at: NOW - 500, hand: true, busy: true } }, actions: [] });
    const end = setState({ ...m, ...busy.patch }, 'done', 'title', NOW);
    expect(end.patch).toEqual({ warmTurn: null, settleUntil: NOW + rules.SETTLE_MS });
    expect(stepLogs(end)).toEqual(['терминал sid-1: прогрев кеша — ход закончен (заголовок)']);
    expect(stepEvent(end)).toBeNull();
  });

  it('an agent known only by its title: "waiting" is loud, "done" is loud only after real work', () => {
    const m = model({ agent: OTHER, stateAgent: OTHER, state: 'working', workingAt: NOW - rules.LOUD_WORK_MS });
    expect(stepEvent(setState(m, 'done', 'title', NOW))).toMatchObject({ loud: true });
    expect(stepEvent(setState({ ...m, workingAt: NOW - 10 }, 'done', 'title', NOW))).not.toHaveProperty('loud');
    expect(stepEvent(setState(m, 'waiting', 'title', NOW))).toMatchObject({ loud: true });
    expect(stepEvent(setState(model({ state: 'working' }), 'done', 'title', NOW))).not.toHaveProperty('loud');
  });

  it('a tab without an agent has no states', () => {
    expect(setState(model({ agent: '', stateAgent: '' }), 'done', 'hook', NOW)).toEqual({
      patch: {},
      actions: [],
    });
  });
});

describe('the agent in a plain terminal and the change of the kind of a tab', () => {
  const plain = { sid: 'sid-1', agent: '', state: '', runs: '' };

  it('an agent noticed in a plain terminal is taken: a log line, no event while there is no state', () => {
    const step = runsChanged(plain, 'claude', NOW);
    expect(step.runs).toBe('claude');
    expect(step.patch).toEqual({ runsKind: 'claude', runs: 'claude', settleUntil: 0, workingAt: 0, warmTurn: null });
    expect(step.actions).toEqual([{ _tag: 'Log', line: 'терминал sid-1: агент во вкладке нет → claude' }]);
  });

  it('the agent left: the state goes to "none" — the log line first, then the event', () => {
    const step = runsChanged({ ...plain, runs: 'claude', state: 'working' }, '', NOW);
    const at = new Date(NOW).toISOString();
    expect(step.runs).toBe('');
    expect(step.patch).toMatchObject({ runs: '', runsKind: '', state: '', stateAt: at, warmTurn: null });
    expect(step.actions).toEqual([
      { _tag: 'Log', line: 'терминал sid-1: агент во вкладке claude → нет' },
      { _tag: 'Broadcast', msg: { ev: 'state', sid: 'sid-1', state: '', by: 'runs', at } },
    ]);
  });

  it('the same agent again changes only the kind as it was named; nothing is logged or told', () => {
    expect(runsChanged({ ...plain, runs: 'grok', state: 'working' }, 'agent:grok', NOW)).toEqual({
      runs: 'grok',
      patch: { runsKind: 'agent:grok' },
      actions: [],
    });
  });

  it('Codex and an unknown name are not taken, and the log says so; an agent tab takes nothing', () => {
    const codex = runsChanged({ ...plain, runs: 'claude' }, 'codex', NOW);
    expect(codex.runs).toBe('');
    expect(stepLogs(codex)).toEqual(['терминал sid-1: агент во вкладке claude → нет (codex не принят)']);
    expect(runsChanged(plain, 'no-such-agent', NOW)).toEqual({
      runs: '',
      patch: { runsKind: 'no-such-agent' },
      actions: [],
    });
    expect(runsChanged({ ...plain, agent: 'claude' }, 'claude', NOW).runs).toBe('');
  });

  it('the kind of a tab changed: the state of the former agent goes to "none"', () => {
    const at = new Date(NOW).toISOString();
    expect(kindChanged({ sid: 'sid-1', agent: 'codex', state: 'done' }, 'claude', NOW)).toEqual({
      patch: { settleUntil: 0, workingAt: 0, state: '', stateAt: at },
      actions: [
        { _tag: 'Log', line: 'терминал sid-1: вид claude → codex, состояние done → нет (kind)' },
        { _tag: 'Broadcast', msg: { ev: 'state', sid: 'sid-1', state: '', by: 'kind', at } },
      ],
    });
    expect(kindChanged({ sid: 'sid-1', agent: '', state: '' }, 'claude', NOW)).toEqual({
      patch: { settleUntil: 0, workingAt: 0 },
      actions: [],
    });
  });
});
