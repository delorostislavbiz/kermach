// divergence: D-022 — the journal lines a page sends by term:log have a limit (main/ipc/page-log.ts).
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { BURST, LINE_MAX, _reset, take } from '../../main/ipc/page-log.ts';

describe('term:log with a limit (D-022)', () => {
  beforeEach(() => _reset());

  it('writes a line as it came, and cuts a long one with the length it had', () => {
    expect(take(1, 'окно открыто', 0)).toEqual(['окно открыто']);
    const long = 'x'.repeat(100000);
    const [cut] = take(1, long, 0);
    expect(cut?.length).toBeLessThan(LINE_MAX + 60);
    expect(cut).toBe(`${'x'.repeat(LINE_MAX)}… (обрезано, в строке было 100000 знаков)`);
    expect(take(1, 7, 0)).toEqual(['7']);
  });

  it('lets a window write BURST lines at once (a window start writes up to 28), then one a second', () => {
    const n = (id: number, k: number, at: number) =>
      Array.from({ length: k }, (_, i) => take(id, `л${i}`, at)).filter((x) => x.length).length;
    expect(n(1, 28, 0)).toBe(28);
    _reset();
    expect(n(1, BURST + 40, 0)).toBe(BURST);
    // Another window has its own.
    expect(n(2, 5, 0)).toBe(5);
    // A second later: one more line, after the line of how many were dropped.
    expect(take(1, 'дальше', 1000)).toEqual([
      `журнал окна: пропущено строк — 40 (больше ${BURST} подряд, дальше не чаще одной в секунду)`,
      'дальше',
    ]);
    expect(take(1, 'ещё', 1000)).toEqual([]);
    expect(take(1, 'через секунду', 2000)).toEqual([
      `журнал окна: пропущено строк — 1 (больше ${BURST} подряд, дальше не чаще одной в секунду)`,
      'через секунду',
    ]);
    // A minute of quiet fills the window's room again.
    expect(n(1, BURST, 62000)).toBe(BURST);
  });
});
