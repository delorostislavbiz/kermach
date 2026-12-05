// `hookStep` (plan 03 S7, step 5.3) as a function: what cannot be seen through the daemon — that it changes nothing it
// was given, that the two clocks are not mixed, that the frame of `updated` is finished inside the step, that the tail
// of the transcript comes from the caller. The behaviour itself is pinned by test/domain/hooks.test.mts.
import { describe, expect, it } from 'vite-plus/test';
import { RUNNING } from '../../../daemon/next/core/life.ts';
import { Schema } from 'effect';
import { hookStep, type HookTab } from '../../../daemon/next/core/hook-step.ts';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import { SETTLE_MS } from '../../../daemon/next/core/state-rules.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const NOW = 5_000;
const WALL = 1_800_000_000_000;
const at = { now: NOW, wall: WALL };

const tabOf = (meta: Record<string, unknown>, o: Partial<HookTab> = {}): HookTab => ({
  desc: {
    sid: '11111111-2222-4333-8444-555555555555',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'claude.exe',
    args: [],
    meta,
    createdAt: '2026-12-04T10:00:00.000Z',
    autoTitle: '',
    titleManual: false,
  },
  life: RUNNING,
  pid: 4001,
  cols: 80,
  rows: 24,
  attached: 1,
  hook: null,
  state: '',
  stateAt: '',
  prompt: null,
  reply: null,
  unseen: false,
  runs: '',
  runsKind: '',
  warmLast: null,
  sid: '11111111-2222-4333-8444-555555555555',
  agent: String(meta.kind || ''),
  stateAgent: String(meta.kind || ''),
  stateBy: '',
  workingAt: 0,
  busySeen: false,
  busyOn: 0,
  busyOff: 0,
  settleUntil: 0,
  warmTurn: null,
  statusAt: 0,
  claudeIdAt: 0,
  transcript: '',
  cmdSecrets: new Set<string>(),
  ...o,
});
const claude = (o: Partial<HookTab> = {}, meta: Record<string, unknown> = {}): HookTab =>
  tabOf({ kind: 'claude', ...meta }, o);
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);

describe('hookStep', () => {
  it('changes nothing it was given: the tab, its description, its set of secrets', () => {
    const secrets = new Set(['old-value']);
    const tab = claude({ cmdSecrets: secrets });
    const before = JSON.stringify({ ...tab, cmdSecrets: [...secrets] });
    const step = hookStep(
      tab,
      'claude',
      { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'deploy --token zq81-not-a-real-token-77' },
      at,
    );
    expect(JSON.stringify({ ...tab, cmdSecrets: [...secrets] })).toBe(before);
    expect([...secrets]).toEqual(['old-value']);
    expect([...(step.patch.cmdSecrets ?? [])]).toEqual(['old-value', 'zq81-not-a-real-token-77']);
    expect(step.meta).toEqual({ kind: 'claude', claudeSessionId: A });
    expect('desc' in step.patch).toBe(false);
  });

  it('a new number: log, save, the finished frame of the tab as it is in the middle of the event, then the hook and the state', () => {
    const step = hookStep(claude(), 'claude', { hook_event_name: 'Stop', session_id: A }, at);
    expect(tags(step)).toEqual(['Log', 'Persist', 'Broadcast', 'Broadcast', 'Log', 'Broadcast']);
    const updated = (step.actions[2] as { msg: any }).msg;
    expect(updated.ev).toBe('updated');
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(updated.session);
    expect(updated.session).toMatchObject({ meta: { claudeSessionId: A }, hook: null, state: '' });
    expect((step.actions[3] as { msg: any }).msg).toMatchObject({ ev: 'hook', hook: { event: 'Stop' } });
    expect((step.actions[5] as { msg: any }).msg).toMatchObject({ ev: 'state', state: 'done', by: 'hook' });
    expect(step.patch).toMatchObject({ state: 'done', stateBy: 'hook', settleUntil: NOW + SETTLE_MS });
  });

  it('the time of the number is the system clock; everything else is the time of the turn', () => {
    const step = hookStep(claude(), 'claude', { hook_event_name: 'StatusLine', session_id: A, startedAt: 0 }, at);
    expect(step.patch.claudeIdAt).toBe(WALL);
    expect(step.patch.statusAt).toBe(NOW);
    const stop = hookStep(claude(), 'claude', { hook_event_name: 'Stop', session_id: A }, at);
    expect(stop.patch.hook?.at).toBe(new Date(NOW).toISOString());
    expect(stop.patch.stateAt).toBe(new Date(NOW).toISOString());
  });

  it('a status line only remembers when it came, when the number is the same', () => {
    const step = hookStep(
      claude({}, { claudeSessionId: A }),
      'claude',
      { hook_event_name: 'StatusLine', session_id: A, startedAt: WALL },
      at,
    );
    expect(step).toEqual({ patch: { statusAt: NOW }, meta: undefined, actions: [] });
  });

  it('the tail of the transcript comes from the caller and is used only without last_assistant_message', () => {
    const tab = claude({ state: 'working', stateBy: 'hook' }, { claudeSessionId: A });
    const read = hookStep(tab, 'claude', { hook_event_name: 'Stop', session_id: A }, at, 'из журнала');
    expect(read.patch.reply).toEqual({ text: 'из журнала', at: new Date(NOW).toISOString() });
    const said = hookStep(
      tab,
      'claude',
      { hook_event_name: 'Stop', session_id: A, last_assistant_message: 'из события' },
      at,
      'из журнала',
    );
    expect(said.patch.reply?.text).toBe('из события');
    const none = hookStep(tab, 'claude', { hook_event_name: 'Stop', session_id: A }, at, '');
    expect('reply' in none.patch).toBe(false);
  });

  it('a dropped event changes nothing and only writes a log line', () => {
    const tab = claude({ state: 'working', stateBy: 'hook' }, { claudeSessionId: A });
    const step = hookStep(tab, 'claude', { hook_event_name: 'Stop', session_id: B }, at);
    expect(step.patch).toEqual({});
    expect(step.meta).toBeUndefined();
    expect(tags(step)).toEqual(['Log']);
  });

  it('the oldest secret is pushed out past the limit; a repeated one becomes the newest', () => {
    const many = new Set(Array.from({ length: 64 }, (_, i) => `value-${i}`));
    const step = hookStep(
      claude({ cmdSecrets: many }, { claudeSessionId: A }),
      'claude',
      { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'run --token value-1 then --token brand-new-77' },
      at,
    );
    const now = [...(step.patch.cmdSecrets ?? [])];
    expect(now).toHaveLength(64);
    expect(now.slice(-2)).toEqual(['value-1', 'brand-new-77']);
    expect(now).not.toContain('value-0');
    expect(now[0]).toBe('value-2');
  });

  it('remembers the transcript of the conversation, from Claude only', () => {
    const e = { hook_event_name: 'PreCompact', session_id: A, transcript_path: 'C:/t/a.jsonl' };
    expect(hookStep(claude({}, { claudeSessionId: A }), 'claude', e, at).patch.transcript).toBe('C:/t/a.jsonl');
    const cx = tabOf({ kind: 'codex', codexSessionId: A });
    expect('transcript' in hookStep(cx, 'codex', e, at).patch).toBe(false);
  });

  it('the Stop of a warm turn is hidden from the windows, ends the warm turn and starts the pause', () => {
    const tab = claude({ state: 'done', stateBy: 'hook', warmTurn: { at: NOW - 500 } }, { claudeSessionId: A });
    const step = hookStep(tab, 'claude', { hook_event_name: 'Stop', session_id: A }, at);
    expect(step.patch).toEqual({ settleUntil: NOW + SETTLE_MS, warmTurn: null });
    expect(tags(step)).toEqual(['Log']);
    const prompt = hookStep(tab, 'claude', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'ok' }, at);
    expect(prompt).toEqual({ patch: {}, meta: undefined, actions: [] });
  });

  it('the start of a turn ends the pause at once', () => {
    const tab = claude({ state: 'done', stateBy: 'hook', settleUntil: NOW + 1000 }, { claudeSessionId: A });
    const step = hookStep(tab, 'claude', { hook_event_name: 'UserPromptSubmit', session_id: A }, at);
    expect(step.patch.settleUntil).toBe(0);
    expect(step.patch.state).toBe('working');
  });
});
