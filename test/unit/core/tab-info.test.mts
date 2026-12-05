// `tabInfo` (plan 03 S7): what the clients are told about a tab, as a pure function, checked against the wire
// contract of core/protocol.ts.
import { describe, expect, it } from 'vite-plus/test';
import { RUNNING } from '../../../daemon/next/core/life.ts';
import { Schema } from 'effect';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import { tabAgent, tabInfo, warmOn, type TabView } from '../../../daemon/next/core/tab-info.ts';

const desc = (meta: unknown = {}): Record<string, unknown> => ({
  sid: '11111111-2222-4333-8444-555555555555',
  project: 'p',
  title: 't',
  color: '',
  icon: '',
  cwd: 'C:/work',
  file: 'claude.exe',
  args: ['--x'],
  meta,
  createdAt: '2026-12-04T10:00:00.000Z',
  autoTitle: '',
  titleManual: false,
});
const view = (o: Partial<TabView> = {}): TabView => ({
  desc: desc(),
  life: RUNNING,
  pid: 4001,
  cols: 80,
  rows: 24,
  attached: 0,
  hook: null,
  state: '',
  stateAt: '',
  prompt: null,
  reply: null,
  unseen: false,
  runs: '',
  runsKind: '',
  warmLast: null,
  ...o,
});
const fits = (info: unknown): void => void Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(info);

describe('tabInfo', () => {
  it('an awake tab: the description, the process, the size, the state — and nothing about sleep or warm', () => {
    const info = tabInfo(view({ state: 'working', stateAt: '2026-12-04T10:00:01.000Z', attached: 2, unseen: true }));
    fits(info);
    expect(info).toEqual({
      ...desc(),
      pid: 4001,
      cols: 80,
      rows: 24,
      attached: 2,
      hook: null,
      state: 'working',
      stateAt: '2026-12-04T10:00:01.000Z',
      prompt: null,
      reply: null,
      unseen: true,
      runs: '',
      runsKind: '',
    });
    expect('asleep' in info).toBe(false);
    expect('warmLast' in info).toBe(false);
  });

  it('falling asleep: already `asleep` for the windows, the number of the process being killed is still shown', () => {
    const info = tabInfo(view({ life: { _tag: 'falling', held: null }, state: 'done' }));
    fits(info);
    expect(info).toMatchObject({ asleep: true, pid: 4001 });
  });

  it('asleep: no process, the number is 0; the state stays', () => {
    const info = tabInfo(view({ life: { _tag: 'asleep', held: null }, state: 'done' }));
    fits(info);
    expect(info).toMatchObject({ asleep: true, pid: 0, state: 'done' });
  });

  it('the mark of the warm is shown only while the warm is on, and as a copy', () => {
    const mark = { at: '2026-12-04T10:00:00.000Z', how: 'sent' };
    const on = tabInfo(view({ desc: desc({ kind: 'claude', warm: '1' }), warmLast: mark }));
    fits(on);
    expect(on.warmLast).toEqual(mark);
    expect(on.warmLast).not.toBe(mark);
    expect('warmLast' in tabInfo(view({ desc: desc({ kind: 'claude' }), warmLast: mark }))).toBe(false);
    expect('warmLast' in tabInfo(view({ desc: desc({ kind: 'claude', warm: '1' }) }))).toBe(false);
  });

  it('the size and the process of the tab win over fields of the same name in the description', () => {
    const info = tabInfo(view({ desc: { ...desc(), pid: 1, cols: 1, state: 'error' }, state: 'done' }));
    expect(info).toMatchObject({ pid: 4001, cols: 80, state: 'done' });
  });
});

describe('the kind of a tab', () => {
  it('claude, codex, credits, an agent of the catalogue; everything else is a plain terminal', () => {
    expect(tabAgent(desc({ kind: 'claude' }))).toBe('claude');
    expect(tabAgent(desc({ kind: 'codex' }))).toBe('codex');
    expect(tabAgent(desc({ kind: 'credits' }))).toBe('credits');
    expect(tabAgent(desc({ kind: 'agent:grok' }))).toBe('grok');
    expect(tabAgent(desc({ kind: 'shell' }))).toBe('');
    expect(tabAgent(desc({}))).toBe('');
    expect(tabAgent(desc('text instead of an object'))).toBe('');
    expect(tabAgent(desc(null))).toBe('');
  });

  it('the warm is on only with the mark "1"', () => {
    expect(warmOn(desc({ warm: '1' }))).toBe(true);
    expect(warmOn(desc({ warm: 1 }))).toBe(false);
    expect(warmOn(desc({}))).toBe(false);
    expect(warmOn(desc(null))).toBe(false);
  });
});
