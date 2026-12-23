// The rule of the live phases for the order of the bottom line (P12): test/smoke/bottom-order.cjs.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

type Times = { plugins?: number; git?: number; limits?: number; list?: number };
const { judge, USUAL, AROUND } = createRequire(import.meta.url)('../smoke/bottom-order.cjs') as {
  judge: (t: Times, ids: readonly string[]) => { ok: boolean; inTime: boolean; waited: number };
  USUAL: string;
  AROUND: string;
};
const ok = (t: Times, order: string) => judge(t, order.split(' ')).ok;

describe('smoke: the order of the bottom line', () => {
  const inTime = { plugins: 0, git: 100, limits: 110, list: 120 };
  const late = { plugins: 0, list: 500, git: 900, limits: 910 };

  it('the usual order is right whoever was first', () => {
    expect(ok(inTime, USUAL)).toBe(true);
    expect(ok(late, USUAL)).toBe(true);
  });

  it('the other order is right only with late plugins and a page that waited', () => {
    expect(ok(late, AROUND)).toBe(true);
    expect(ok({ ...late, list: 490 }, AROUND)).toBe(true);
    expect(ok({ ...late, list: 489 }, AROUND)).toBe(false);
    expect(ok(inTime, AROUND)).toBe(false);
    expect(ok({ plugins: 0, git: 400, list: 500, limits: 900 }, AROUND)).toBe(false);
  });

  it('a message that never came, or any third order, is red', () => {
    expect(ok({}, AROUND)).toBe(false);
    expect(ok({ list: 500, git: 900, limits: 910 }, AROUND)).toBe(false);
    expect(ok({ plugins: 0, list: 500 }, AROUND)).toBe(false);
    expect(ok(late, 'plugin-git plugin-limits plugin-limits-continue cacheLeft tabCount')).toBe(false);
  });
});
