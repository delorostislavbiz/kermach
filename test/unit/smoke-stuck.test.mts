// When a phase of test/smoke/run-pages.cjs may begin again for a window that draws no frame (#216, #230; the owners'
// answer, docs/answers-05-s8.md §3.3): only when test/smoke/stuck.cjs has measured 0 animation frames in 1 s and no answer
// from `capturePage`, and nothing failed before that.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const { FROZEN, frozen, frozenStart } = require('../smoke/stuck.cjs') as {
  FROZEN: string;
  frozen: (frames: { v?: number; no?: string }, picture: { v?: unknown; no?: string }) => boolean;
  frozenStart: (text: string) => boolean;
};

const silent = { no: 'no answer in 3 s' };

describe('stuck.cjs: a window that draws nothing', () => {
  it('no frame in 1 s and no answer from capturePage, both', () => {
    expect(frozen({ v: 0 }, silent)).toBe(true);
  });
  it('one of the two is not enough, and a failed call is not silence', () => {
    expect(frozen({ v: 60 }, silent)).toBe(false);
    expect(frozen({ v: 0 }, { v: {} })).toBe(false);
    expect(frozen({ no: 'no answer in 3 s' }, silent)).toBe(false);
    expect(frozen({ v: 0 }, { no: 'failed: UnknownVizError' })).toBe(false);
  });
});

describe('run-pages.cjs: whether the start ended by such a window', () => {
  const report = `info a wait was in vain: the page is visible; 0 animation frames in 1 s\n${FROZEN}`;
  it('the measured window, then what failed because of it', () => {
    expect(frozenStart(`ok   drawn\n${report}\nFAIL the row is marked\nRESULT: FAILED\n`)).toBe(true);
    expect(frozenStart(`${report}\r\nerror: Error: waited in vain\r\nRESULT: FAILED\r\n`)).toBe(true);
  });
  it('a failure with live frames is final', () => {
    const live = 'info a wait was in vain: the page is visible; 61 animation frames in 1 s; capturePage answered';
    expect(frozenStart(`${live}\nerror: Error: waited in vain\nRESULT: FAILED\n`)).toBe(false);
    expect(frozenStart('FAIL the row is marked\nRESULT: FAILED\n')).toBe(false);
    expect(frozenStart('')).toBe(false);
  });
  it('a check that failed before the window was measured is final', () => {
    expect(frozenStart(`FAIL the row is marked\n${report}\nRESULT: FAILED\n`)).toBe(false);
  });
  it('the words inside another line are not the report', () => {
    expect(frozenStart(`ok   the console — ${FROZEN}\nRESULT: FAILED\n`)).toBe(false);
  });
});
