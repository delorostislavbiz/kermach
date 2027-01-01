// What a row of the list of tabs says and where it stands (renderer/next/src/project/tab-words.ts, plan 1.5.0 §4.3), with the
// words of the picture docs/design/pictures/list-of-tabs.png.
import { describe, expect, it } from 'vite-plus/test';
import { groupOf, isBold, rowWords, type RowFacts } from '../../renderer/next/src/project/tab-words.ts';
import { translator } from '../../renderer/next/src/shared/i18n.ts';
import { langOf } from './legacy-page.mts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const ago = (min: number): string => new Date(NOW - min * 60_000).toISOString();
const en = translator(langOf('en'));
const says = (x: RowFacts, bg = false) => {
  const { sign, words } = rowWords(en, x, NOW, bg);
  return [groupOf(x), sign, words];
};
const done = { state: 'done', alive: true } as const;

describe('a row of the list of tabs', () => {
  it.each<readonly [RowFacts, string, string, string]>([
    [{ state: 'waiting', perm: 'Bash' }, 'you', 'waiting', 'Asks to run a command'],
    [{ state: 'waiting', perm: 'PowerShell' }, 'you', 'waiting', 'Asks to run a command'],
    [{ state: 'waiting', perm: 'Edit' }, 'you', 'waiting', 'Asks for permission'],
    [{ state: 'waiting', perm: 'AskUserQuestion' }, 'you', 'waiting', 'Asks a question'],
    [{ state: 'waiting' }, 'you', 'waiting', 'Waits for your answer'],
    [{ state: 'waiting', perm: 'Bash', hushed: true }, 'work', 'working', 'Waits for the main session'],
    [{ ...done, asks: true, unseen: true, stateAt: ago(4) }, 'you', 'waiting', 'Ended with a question'],
    [{ ...done, asks: true, stateAt: ago(4) }, 'quiet', 'done', 'Ready, 4 min ago'],
    [{ state: 'error', alive: false }, 'you', 'error', 'Stopped with an error'],
    [
      { state: 'exited', alive: false, failed: true, why: 'Gemini not found, no gemini.exe in PATH' },
      'you',
      'failed',
      'Did not start: Gemini not found, no gemini.exe in PATH',
    ],
    // The reason of main is a whole sentence often: it is not said twice.
    [
      { state: 'exited', alive: false, failed: true, why: 'Could not restart: no folder' },
      'you',
      'failed',
      'Could not restart: no folder',
    ],
    [
      { state: 'exited', alive: false, failed: true, why: 'The folder is not trusted' },
      'you',
      'failed',
      'The folder is not trusted',
    ],
    [{ state: 'working', stateAt: ago(3) }, 'work', 'working', 'Working, 3 min'],
    [{ state: 'working', stateAt: ago(0.9) }, 'work', 'working', 'Working'],
    [{ ...done, stateAt: ago(50) }, 'quiet', 'done', 'Ready, 50 min ago'],
    [{ ...done }, 'quiet', 'done', 'Ready'],
    [{ state: 'exited', alive: false, stateAt: ago(200) }, 'quiet', 'exited', 'Finished, 3 h ago'],
    [{ state: 'exited', alive: false, stateAt: ago(3 * 24 * 60) }, 'quiet', 'exited', 'Finished, 3 d ago'],
    [{ state: '', alive: false, connecting: true }, 'quiet', 'connecting', 'Connecting…'],
    [{ state: '', alive: true }, 'quiet', '', ''],
  ])('%j', (x, group, sign, words) => {
    expect(says(x)).toEqual([group, sign, words]);
  });

  it('a lost link says so and moves no row', () => {
    expect(says({ state: 'waiting', lost: true })).toEqual(['you', 'lost', 'No connection']);
    expect(says({ state: 'working', lost: true })).toEqual(['work', 'lost', 'No connection']);
  });

  it('a tab in the background says so only when it needs the person', () => {
    expect(says({ state: 'waiting', perm: 'AskUserQuestion' }, true)[2]).toBe('Asks a question, in background');
    expect(says({ state: 'working', stateAt: ago(120) }, true)[2]).toBe('Working, 2 h');
  });

  it('the name is bold for what needs the person and for a finished tab until it is opened', () => {
    expect(isBold({ state: 'waiting' })).toBe(true);
    expect(isBold({ ...done, unseen: true })).toBe(true);
    expect(isBold(done)).toBe(false);
    expect(isBold({ state: 'working', unseen: true })).toBe(false);
  });

  it('a clock that is behind and a time that is not one give no time', () => {
    expect(says({ state: 'working', stateAt: ago(-5) })[2]).toBe('Working');
    expect(says({ state: 'working', stateAt: 'x' })[2]).toBe('Working');
  });
});
