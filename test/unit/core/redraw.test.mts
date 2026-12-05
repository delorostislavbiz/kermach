// The size of a tab and the redraw jolt as pure functions (plan 03 S7, step 5.11).
import { describe, expect, it } from 'vite-plus/test';
import { altScrollStep, joltBackStep, joltStep, resizeStep, type SizeTab } from '../../../daemon/next/core/redraw.ts';

const NOW = 70_000;
const tabOf = (o: Partial<SizeTab> = {}): SizeTab => ({ sid: 'sid-1', cols: 80, rows: 24, ptyExited: false, ...o });
const NONE = { patch: {}, actions: [] };

describe('resizeStep: the size from a window', () => {
  it('a new size: the log line, the process, then the copy of the screen; the row of the turn line is forgotten', () => {
    expect(resizeStep(tabOf(), 100, 30)).toEqual({
      patch: { cols: 100, rows: 30, busyRow: -1 },
      actions: [
        { _tag: 'Log', line: 'терминал sid-1: размер 80x24 → 100x30' },
        { _tag: 'ResizePty', cols: 100, rows: 30, onFail: 'log' },
        { _tag: 'ResizeScreen', cols: 100, rows: 30 },
      ],
    });
  });

  it('the same size is nothing; one side is enough for a change', () => {
    expect(resizeStep(tabOf(), 80, 24)).toEqual(NONE);
    expect(resizeStep(tabOf(), 80.9, 24.2)).toEqual(NONE);
    expect(resizeStep(tabOf(), 81, 24).patch).toEqual({ cols: 81, rows: 24, busyRow: -1 });
    expect(resizeStep(tabOf(), 80, 25).patch).toEqual({ cols: 80, rows: 25, busyRow: -1 });
  });

  it('not less than 2×2, whole numbers', () => {
    expect(resizeStep(tabOf(), 0, 1).patch).toEqual({ cols: 2, rows: 2, busyRow: -1 });
    expect(resizeStep(tabOf(), -5, 10.7).patch).toEqual({ cols: 2, rows: 10, busyRow: -1 });
    expect(resizeStep(tabOf({ cols: 2, rows: 2 }), 1, 1)).toEqual(NONE);
  });

  it('a size that is not a number changes nothing', () => {
    expect(resizeStep(tabOf(), Number.NaN, 30)).toEqual(NONE);
    expect(resizeStep(tabOf(), 100, Number.NaN)).toEqual(NONE);
  });

  it('the process has exited and the exit has not come yet: only the copy of the screen is resized', () => {
    const step = resizeStep(tabOf({ ptyExited: true }), 100, 30);
    expect(step.actions.map((a) => a._tag)).toEqual(['Log', 'ResizeScreen']);
    expect(step.patch).toEqual({ cols: 100, rows: 30, busyRow: -1 });
  });
});

describe('the redraw jolt', () => {
  it('a scroll of the alternate screen asks for a redraw once the output is quiet; not while the calm lasts', () => {
    expect(altScrollStep(NOW, 0)).toEqual([{ _tag: 'StartTimer', name: 'jolt', ms: 150 }]);
    expect(altScrollStep(NOW, NOW)).toEqual([{ _tag: 'StartTimer', name: 'jolt', ms: 150 }]);
    expect(altScrollStep(NOW, NOW + 1)).toEqual([]);
  });

  it('the first half: one column narrower, the way back in 300 ms; the calm covers both halves', () => {
    expect(joltStep(tabOf(), NOW)).toEqual({
      patch: { joltCalm: NOW + 300 + 1000 },
      actions: [
        { _tag: 'Log', line: 'терминал sid-1: альтернативный экран сдвинут не программой — перерисовка' },
        { _tag: 'ResizePty', cols: 79, rows: 24, onFail: 'stop' },
        { _tag: 'StartTimer', name: 'jolt-back', ms: 300 },
      ],
    });
  });

  it('no jolt for a process that has exited, nor for a tab narrower than three columns', () => {
    expect(joltStep(tabOf({ ptyExited: true }), NOW)).toEqual(NONE);
    expect(joltStep(tabOf({ cols: 2 }), NOW)).toEqual(NONE);
    expect(joltStep(tabOf({ cols: 3 }), NOW).actions).toHaveLength(3);
  });

  it('the second half: the width goes back, the calm starts again', () => {
    expect(joltBackStep(tabOf(), NOW)).toEqual({
      patch: { joltCalm: NOW + 1000 },
      actions: [{ _tag: 'ResizePty', cols: 80, rows: 24, onFail: 'ignore' }],
    });
    expect(joltBackStep(tabOf({ ptyExited: true }), NOW)).toEqual({ patch: { joltCalm: NOW + 1000 }, actions: [] });
  });
});
