// The record of a tab (plan 03 S7.6): what a new tab starts with. The start values are part of the rules: a tab that
// starts "ready", "asleep" or with a look already planned behaves differently from its first signal on.
import { describe, expect, it } from 'vite-plus/test';
import { newTab } from '../../../daemon/next/core/tab.ts';

const desc = { sid: 'tab-1', title: 't', meta: { kind: 'codex' } };
const wake = { file: 'claude.exe', args: ['--resume', 'id'], env: undefined, note: 'спит' };

describe('a new tab', () => {
  it('keeps what it was given', () => {
    const t = newTab({ sid: 'tab-1', desc, cols: 132, rows: 43, wake, inputAt: 1700000000000 });
    expect(t.sid).toBe('tab-1');
    expect(t.desc).toBe(desc);
    expect([t.cols, t.rows]).toEqual([132, 43]);
    expect(t.wake).toBe(wake);
    expect(t.inputAt).toBe(1700000000000);
  });

  it('starts with nothing known: every other field, one by one', () => {
    const {
      sid: _sid,
      desc: _desc,
      cols: _cols,
      rows: _rows,
      wake: _wake,
      inputAt: _inputAt,
      cmdSecrets,
      ...rest
    } = newTab({
      sid: 'tab-1',
      desc,
      cols: 100,
      rows: 30,
      wake: null,
      inputAt: 5,
    });
    expect(cmdSecrets.size).toBe(0);
    expect(rest).toEqual({
      spawnFrom: 0,
      spawnTo: 0,
      sleep: '',
      wakeQ: null,
      draft: false,
      wokeAt: 0,
      outAt: 0,
      statusAt: 0,
      sleepSkip: '',
      warmAt: 0,
      warmTurn: null,
      warmSkip: '',
      warmLast: null,
      warmMiss: 0,
      transcript: '',
      ready: false,
      killed: false,
      hook: null,
      prompt: null,
      reply: null,
      unseen: false,
      state: '',
      stateBy: '',
      stateAt: '',
      runs: '',
      runsKind: '',
      menu: false,
      settleUntil: 0,
      workingAt: 0,
      busyOn: 0,
      busyOff: 0,
      busySeen: false,
      busyRow: -1,
      dataAt: 0,
      busyTimer: null,
      busyStarted: 0,
      busyDue: 0,
      claudeIdAt: 0,
      codexLooked: false,
      enterAt: 0,
      joltCalm: 0,
      warmEnterGen: 0,
      sleepGen: 0,
      wakeGen: 0,
      wakeT0: 0,
      wakeInputGen: 0,
      gen: 0,
      da1Tail: '',
      da1Until: 0,
    });
  });
});
