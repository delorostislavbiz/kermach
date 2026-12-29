// The one rule "who needs the person" (main/tab-need.ts, plan 1.5.0 §4.3 point 2), and that it imports nothing: the pages
// take the file itself.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { asksNow, countedState, factsOf, needOf, type TabFacts } from '../../main/tab-need.ts';

const FILE = path.join(import.meta.dirname, '..', '..', 'main', 'tab-need.ts');

const TABLE: ReadonlyArray<readonly [what: string, tab: TabFacts, need: string, counted: string]> = [
  ['waits for an answer', { state: 'waiting' }, 'you', 'waiting'],
  ['its question is with the main session', { state: 'waiting', hushed: true }, 'work', 'working'],
  ['stopped with an error', { state: 'error' }, 'you', 'error'],
  ['stopped with an error, was with the main session', { state: 'error', hushed: true }, 'you', 'error'],
  ['did not start', { state: 'exited', failed: true }, 'you', 'error'],
  ['works', { state: 'working' }, 'work', 'working'],
  ['works after a question that was not opened', { state: 'working', unseen: true, asks: true }, 'work', 'working'],
  ['ended with a question, not opened', { state: 'done', unseen: true, asks: true }, 'you', 'waiting'],
  ['ended with a question, opened', { state: 'done', asks: true }, 'quiet', 'done'],
  [
    'ended with a question for the main session',
    { state: 'done', unseen: true, asks: true, hushed: true },
    'work',
    'working',
  ],
  ['finished, not opened', { state: 'done', unseen: true }, 'quiet', 'done'],
  ['finished', { state: 'done' }, 'quiet', 'done'],
  ['its program ended', { state: 'exited' }, 'quiet', 'exited'],
  ['a plain terminal', { state: '' }, 'quiet', ''],
];

describe('who needs the person', () => {
  it.each(TABLE)('%s', (_what, tab, need, counted) => {
    expect(needOf(tab)).toBe(need);
    expect(countedState(tab)).toBe(counted);
  });
  it('a question counts only until the tab is opened', () => {
    expect(asksNow({ state: 'done', asks: true, unseen: true })).toBe(true);
    expect(asksNow({ state: 'done', asks: true })).toBe(false);
  });
  it('the facts of a session of the daemon; an old daemon sends none of them', () => {
    expect(factsOf({ state: 'done', unseen: true, reply: { ask: 'Go on?' } }, false)).toEqual({
      state: 'done',
      hushed: false,
      unseen: true,
      asks: true,
    });
    expect(needOf(factsOf({}, false))).toBe('quiet');
  });
  it('imports nothing: the pages take the file itself', () => {
    expect(fs.readFileSync(FILE, 'utf8')).not.toMatch(/^\s*import\s|require\(|process\./m);
  });
});
