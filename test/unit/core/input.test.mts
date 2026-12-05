// The rules of input that goes to the process of a tab, as a pure function (plan 03 S7, step 5.9): an answer to a
// question changes the state, the marks of time, the text typed without Enter, the warm turn.
import { describe, expect, it } from 'vite-plus/test';
import { feedStep, type InputTab } from '../../../daemon/next/core/input.ts';

const NOW = 1_800_000_000_000;
const tabOf = (o: Partial<InputTab> = {}): InputTab => ({
  sid: 'sid-1',
  agent: 'claude',
  stateAgent: 'claude',
  state: 'done',
  stateBy: 'hook',
  stateAt: '2026-12-04T10:00:00.000Z',
  unseen: false,
  workingAt: 0,
  busySeen: false,
  busyOn: 0,
  busyOff: 0,
  settleUntil: 0,
  warmTurn: null,
  menu: false,
  ...o,
});
const tags = (s: { actions: readonly { _tag: string }[] }): string[] => s.actions.map((a) => a._tag);
const event = (s: { actions: readonly any[] }): any => s.actions.find((a) => a._tag === 'Broadcast')?.msg;
const FOCUS = '\x1b[I';

describe('feedStep: input always goes to the process, last', () => {
  it('a letter in a tab that is done: typed text, the time of input, the bytes', () => {
    const step = feedStep(tabOf(), 'a', NOW);
    expect(step.patch).toEqual({ inputAt: NOW, draft: true });
    expect(step.actions).toEqual([{ _tag: 'WritePty', data: 'a' }]);
  });

  it('the focus of the window is not input, yet it goes to the process', () => {
    const step = feedStep(tabOf(), FOCUS, NOW);
    expect(step.patch).toEqual({});
    expect(step.actions).toEqual([{ _tag: 'WritePty', data: FOCUS }]);
  });

  it('the state event of an answer comes before the bytes', () => {
    const step = feedStep(tabOf({ state: 'waiting' }), '\r', NOW);
    expect(tags(step).at(-1)).toBe('WritePty');
    expect(tags(step).indexOf('Broadcast')).toBeLessThan(tags(step).indexOf('WritePty'));
  });
});

describe('feedStep: an answer to a question', () => {
  it.each(['\r', '\x1b', '\x03', '1', 'y', 'N', 'yes\r'])('Claude waiting, %j: done by input', (d) => {
    const step = feedStep(tabOf({ state: 'waiting', settleUntil: NOW + 5000 }), d, NOW);
    expect(step.patch).toMatchObject({ state: 'done', stateBy: 'input', settleUntil: 0 });
    expect(event(step)).toMatchObject({ ev: 'state', sid: 'sid-1', state: 'done', by: 'input' });
  });

  it.each(['\x1b[A', '\x1b[B', FOCUS, 'ab', '\t', ' '])('%j is not an answer', (d) => {
    const step = feedStep(tabOf({ state: 'waiting', settleUntil: NOW + 5000 }), d, NOW);
    expect(step.patch.state).toBeUndefined();
    expect(step.patch.settleUntil).toBeUndefined();
    expect(tags(step)).toEqual(['WritePty']);
  });

  it('Codex: Esc and Ctrl+C make it done, anything else starts work', () => {
    const codex = tabOf({ agent: 'codex', stateAgent: 'codex', state: 'waiting' });
    expect(feedStep(codex, '\x1b', NOW).patch.state).toBe('done');
    expect(feedStep(codex, '\x03', NOW).patch.state).toBe('done');
    const work = feedStep(codex, '\r', NOW);
    expect(work.patch).toMatchObject({ state: 'working', stateBy: 'input', workingAt: NOW });
    expect(feedStep(codex, '2', NOW).patch.state).toBe('working');
  });

  it('an answer to a menu before the conversation is not the start of a turn', () => {
    const step = feedStep(tabOf({ agent: 'codex', stateAgent: 'codex', state: 'waiting', menu: true }), '\r', NOW);
    expect(step.patch.state).toBeUndefined();
    expect(tags(step)).toEqual(['WritePty']);
  });

  it.each(['done', 'working', 'error', ''])('in the state %j Enter changes no state', (state) => {
    const step = feedStep(tabOf({ state }), '\r', NOW);
    expect(step.patch.state).toBeUndefined();
    expect(tags(step)).toEqual(['WritePty']);
  });
});

describe('feedStep: the marks of time', () => {
  it('Enter is remembered apart from the time of input', () => {
    expect(feedStep(tabOf(), 'go\r', NOW).patch).toMatchObject({ enterAt: NOW, inputAt: NOW });
    expect(feedStep(tabOf(), 'go', NOW).patch.enterAt).toBeUndefined();
  });

  it('what is not input moves no time of input', () => {
    expect(feedStep(tabOf(), FOCUS, NOW).patch.inputAt).toBeUndefined();
    expect(feedStep(tabOf(), `${FOCUS}x`, NOW).patch.inputAt).toBe(NOW);
  });
});

describe('feedStep: text typed without Enter', () => {
  it('letters set it; Enter and Ctrl+C take it off', () => {
    expect(feedStep(tabOf(), 'hello', NOW).patch.draft).toBe(true);
    expect(feedStep(tabOf(), '\r', NOW).patch.draft).toBe(false);
    expect(feedStep(tabOf(), '\x03', NOW).patch.draft).toBe(false);
    expect(feedStep(tabOf(), 'hello\r', NOW).patch.draft).toBe(false);
  });

  it('text after Enter in the same piece is typed text again', () => {
    expect(feedStep(tabOf(), 'one\rtwo', NOW).patch.draft).toBe(true);
  });

  it('arrows, function keys, Backspace and Tab are not text', () => {
    for (const d of ['\x1b[A', '\x1bOP', '\x1b[3~', '\x7f', '\t', '\x1bb'])
      expect(feedStep(tabOf(), d, NOW).patch.draft).toBeUndefined();
  });
});

describe('feedStep: the warm turn', () => {
  const warm = { at: NOW - 1000 };

  it('Enter or Ctrl+C of the human during the warm: the turn is his from now on', () => {
    expect(feedStep(tabOf({ warmTurn: warm }), 'mine\r', NOW).patch.warmTurn).toBe(null);
    expect(feedStep(tabOf({ warmTurn: warm }), '\x03', NOW).patch.warmTurn).toBe(null);
  });

  it('letters without Enter do not take the warm turn off', () => {
    const step = feedStep(tabOf({ warmTurn: warm }), 'abc', NOW);
    expect('warmTurn' in step.patch).toBe(false);
    expect(step.patch.draft).toBe(true);
  });

  it('no warm turn — nothing about it in the patch', () => {
    expect('warmTurn' in feedStep(tabOf(), '\r', NOW).patch).toBe(false);
  });
});
