// The three conditions of the hour of memory (scripts/perf-memory-verdict.cjs; docs/plan-migration-05.md, the row
// "Memory"), on made rows: each condition alone turns the verdict, and a timer of the start does not hide a new one.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

type Row = Record<string, unknown>;
const { verdict } = createRequire(import.meta.url)('../../scripts/perf-memory-verdict.cjs') as {
  verdict: (rows: Row[]) => { passed: boolean; why?: string; lines?: { ok: boolean; text: string }[] };
};

const row = (phase: string, over: Row = {}): Row => ({
  kind: 'sample',
  phase,
  minute: phase === 'start' ? 0 : phase === 'base' ? 10 : 60,
  working_set_mb: 200,
  listeners: 180,
  tabs: 0,
  active: '',
  timeouts: 1,
  intervals: 1,
  pending: ['15000 ms tick', '30000 ms poll'],
  ...over,
});
/** Which of the three conditions hold: memory, listeners, timers. */
const run = (end: Row, start: Row = {}) => {
  const v = verdict([row('start', start), row('base'), row('end', end)]);
  return v.lines?.map((l) => l.ok);
};

describe('the verdict of the hour of memory', () => {
  it('passes a page that stayed as it was', () => {
    expect(verdict([row('start'), row('base'), row('end')]).passed).toBe(true);
  });

  it('allows the memory 10 % over the base and no more', () => {
    expect(run({ working_set_mb: 220 })).toEqual([true, true, true]);
    expect(run({ working_set_mb: 221 })).toEqual([false, true, true]);
  });

  it('allows no listener more than at the start', () => {
    expect(run({ listeners: 181 })).toEqual([true, false, true]);
  });

  it('allows no timer more than at the start', () => {
    expect(run({ timeouts: 2, pending: ['15000 ms tick', '30000 ms poll', '1500 ms soon'] })).toEqual([
      true,
      true,
      false,
    ]);
  });

  it('is not misled by a one-shot timer of the start: the sum is the same, a line is new', () => {
    const v = verdict([
      row('start', { pending: ['1500 ms soon', '30000 ms poll'] }),
      row('base'),
      row('end', { pending: ['3600000 ms left', '30000 ms poll'] }),
    ]);
    expect(v.passed).toBe(false);
    expect(v.lines?.[2]?.text).toContain('more at the end than at the start: 1 × 3600000 ms left');
  });

  it('counts equal lines: a second timer of the same kind is one more', () => {
    expect(
      run({ pending: ['30000 ms poll', '30000 ms poll'] }, { pending: ['1500 ms soon', '30000 ms poll'] }),
    ).toEqual([true, true, false]);
  });

  it('fails a run that has no end, or whose start and end differ in tabs', () => {
    expect(verdict([row('start'), row('base'), { kind: 'error', error: 'stopped' }])).toEqual({
      passed: false,
      why: 'stopped',
    });
    expect(verdict([row('start'), row('base'), row('end', { tabs: 3 })]).passed).toBe(false);
  });
});
