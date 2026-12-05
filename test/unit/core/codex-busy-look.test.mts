// The bookkeeping of the look at the turn line of Codex as pure functions (plan 03 S7, step 5.10): one look per
// window of time, a later look is replaced by a sooner one, a reset forgets the line.
import { describe, expect, it } from 'vite-plus/test';
import { busyResetStep, lookBusyStep } from '../../../daemon/next/core/codex-busy.ts';

const NOW = 50_000;
const NONE = { patch: {}, actions: [] };

describe('lookBusyStep', () => {
  it('no look is due: one is started, numbered after the last one', () => {
    expect(lookBusyStep({ busyTimer: null, busyDue: 0, busyStarted: 6 }, 200, NOW)).toEqual({
      patch: { busyStarted: 7, busyTimer: 7, busyDue: NOW + 200 },
      actions: [{ _tag: 'StartTimer', name: 'busy-timer', ms: 200 }],
    });
  });

  it('the very first look has the number 1, which counts as "a look is due"', () => {
    const first = lookBusyStep({ busyTimer: null, busyDue: 0, busyStarted: 0 }, 200, NOW);
    expect(first.patch).toEqual({ busyStarted: 1, busyTimer: 1, busyDue: NOW + 200 });
    expect(lookBusyStep({ busyTimer: 1, busyDue: NOW + 200, busyStarted: 1 }, 200, NOW + 10)).toEqual(NONE);
  });

  it('a look that is due sooner or at the same time stays: output comes in pieces tens of times a second', () => {
    expect(lookBusyStep({ busyTimer: 7, busyDue: NOW + 100, busyStarted: 7 }, 200, NOW)).toEqual(NONE);
    expect(lookBusyStep({ busyTimer: 7, busyDue: NOW + 200, busyStarted: 7 }, 200, NOW)).toEqual(NONE);
  });

  it('a look that is due later than needed is replaced: the old timer is dropped first', () => {
    expect(lookBusyStep({ busyTimer: 7, busyDue: NOW + 3000, busyStarted: 7 }, 200, NOW)).toEqual({
      patch: { busyStarted: 8, busyTimer: 8, busyDue: NOW + 200 },
      actions: [
        { _tag: 'DropTimer', name: 'busy-timer' },
        { _tag: 'StartTimer', name: 'busy-timer', ms: 200 },
      ],
    });
  });

  it('a stale time of a look that is not due any more does not matter', () => {
    const step = lookBusyStep({ busyTimer: null, busyDue: NOW - 5, busyStarted: 3 }, 200, NOW);
    expect(step.patch.busyTimer).toBe(4);
    expect(step.actions).toHaveLength(1);
  });
});

describe('busyResetStep', () => {
  it('drops the look and forgets the turn line; the count of looks goes on', () => {
    const step = busyResetStep();
    expect(step.patch).toEqual({ busyTimer: null, busyOn: 0, busyOff: 0, busySeen: false, busyRow: -1 });
    expect('busyStarted' in step.patch).toBe(false);
    expect(step.actions).toEqual([{ _tag: 'DropTimer', name: 'busy-timer' }]);
  });
});
