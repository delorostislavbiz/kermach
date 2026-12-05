// The topic of a Claude tab from the title a program sets, and the first question of the console "who are you" (DA1),
// as pure functions (plan 03 S7, step 5.8).
import { describe, expect, it } from 'vite-plus/test';
import { RUNNING } from '../../../daemon/next/core/life.ts';
import { Schema } from 'effect';
import { SessionInfo } from '../../../daemon/next/core/protocol.ts';
import { da1Step, topicStep } from '../../../daemon/next/core/title.ts';
import type { TabView } from '../../../daemon/next/core/tab-info.ts';

const tabOf = (agent = 'claude', autoTitle = ''): TabView & { agent: string } => ({
  desc: {
    sid: 'sid-1',
    project: '',
    title: 't',
    color: '',
    icon: '',
    cwd: 'C:/work',
    file: 'claude.exe',
    args: [],
    meta: { kind: agent || 'shell' },
    createdAt: '2026-12-04T10:00:00.000Z',
    autoTitle,
    titleManual: false,
  },
  life: RUNNING,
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
  agent,
});
const SAME = { actions: [] };

describe('topicStep: the topic of a tab from its title', () => {
  it('a title with an icon gives the topic: it is saved, and the windows are told the tab with it', () => {
    const tab = tabOf();
    const step = topicStep(tab, '✳ Fix the daemon');
    expect(step.autoTitle).toBe('Fix the daemon');
    expect(step.actions.map((a) => a._tag)).toEqual(['Persist', 'Broadcast']);
    const msg = (step.actions[1] as { msg: any }).msg;
    Schema.decodeUnknownSync(SessionInfo, { onExcessProperty: 'error' })(msg.session);
    expect(msg).toMatchObject({ ev: 'updated', session: { sid: 'sid-1', autoTitle: 'Fix the daemon' } });
    // The tab it was given is not changed in place.
    expect(tab.desc.autoTitle).toBe('');
  });

  it('spaces around the title do not matter; the icon may carry a variation selector', () => {
    expect(topicStep(tabOf(), '  ◐ Topic  \n').autoTitle).toBe('Topic');
    expect(topicStep(tabOf(), '✳️ Topic').autoTitle).toBe('Topic');
  });

  it('the same topic with another icon is not news', () => {
    expect(topicStep(tabOf('claude', 'Topic'), '◑ Topic')).toEqual(SAME);
  });

  it('a title without an icon is not a topic: a program name, a path, an empty title', () => {
    expect(topicStep(tabOf(), 'claude')).toEqual(SAME);
    expect(topicStep(tabOf(), 'C:\\Windows\\system32\\cmd.exe')).toEqual(SAME);
    expect(topicStep(tabOf(), '')).toEqual(SAME);
    expect(topicStep(tabOf(), '✳')).toEqual(SAME);
  });

  it('a braille spinner frame anywhere in the title is a frame of an animation, not a topic', () => {
    expect(topicStep(tabOf(), '⠋ Thinking')).toEqual(SAME);
    expect(topicStep(tabOf(), '✳ Thinking ⠙')).toEqual(SAME);
  });

  it('a plain terminal takes the topic too; a tab of another agent never does', () => {
    expect(topicStep(tabOf(''), '✳ Topic').autoTitle).toBe('Topic');
    expect(topicStep(tabOf('codex'), '✳ Topic')).toEqual(SAME);
    expect(topicStep(tabOf('grok'), '✳ Topic')).toEqual(SAME);
  });
});

describe('da1Step: the first question of the console "who are you"', () => {
  const UNTIL = 10000;

  it('the question is cut out of the output and answered; the daemon answers no more', () => {
    expect(da1Step('', 'before\x1b[cafter', 5, UNTIL)).toEqual({ out: 'beforeafter', tail: '', until: 0, reply: true });
    expect(da1Step('', 'a\x1b[0cb', 5, UNTIL)).toEqual({ out: 'ab', tail: '', until: 0, reply: true });
  });

  it("only the first question in a piece is the console's", () => {
    expect(da1Step('', '\x1b[cx\x1b[c', 5, UNTIL).out).toBe('x\x1b[c');
  });

  it('a question cut between two pieces: its start is held, the next piece finishes it', () => {
    const first = da1Step('', 'before\x1b[', 5, UNTIL);
    expect(first).toEqual({ out: 'before', tail: '\x1b[', until: UNTIL, reply: false });
    expect(da1Step(first.tail, 'cafter', 6, first.until)).toEqual({ out: 'after', tail: '', until: 0, reply: true });
    expect(da1Step('', 'x\x1b', 5, UNTIL).tail).toBe('\x1b');
    expect(da1Step('', 'x\x1b[0', 5, UNTIL).tail).toBe('\x1b[0');
  });

  it('a held start that turned out to be another sequence goes on as it is', () => {
    expect(da1Step('\x1b[', '31mred', 6, UNTIL)).toEqual({ out: '\x1b[31mred', tail: '', until: UNTIL, reply: false });
  });

  it('other escape sequences before the question are kept', () => {
    expect(da1Step('', '\x1b[31mred\x1b[c!', 5, UNTIL)).toEqual({
      out: '\x1b[31mred!',
      tail: '',
      until: 0,
      reply: true,
    });
  });

  it('output without the question changes nothing', () => {
    expect(da1Step('', 'plain \x1b[2J text', 5, UNTIL)).toEqual({
      out: 'plain \x1b[2J text',
      tail: '',
      until: UNTIL,
      reply: false,
    });
  });

  it("after the time of the console the question is not the daemon's: it goes on, with what was held", () => {
    expect(da1Step('\x1b[', 'c', UNTIL + 1, UNTIL)).toEqual({ out: '\x1b[c', tail: '', until: 0, reply: false });
    // At the very last moment the daemon still answers.
    expect(da1Step('', '\x1b[c', UNTIL, UNTIL).reply).toBe(true);
  });
});
