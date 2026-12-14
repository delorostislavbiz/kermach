// The retry of a busy folder (main/worktree-retry.ts, Migration 04 S7) on the TestClock: the tries and waits of
// main/worktree.js remove() in 1.1.1 — EBUSY and EPERM are tried again 300 ms apart, 10 tries in all; any other error
// ends at once; the answer carries the code, or the error itself when it has none.
import '../unit/test-names.ts';
import { ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vite-plus/test';
import { BUSY_TRIES, BUSY_WAIT_MS, retryBusy } from '../../main/worktree-retry.ts';

const turn = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};
const fail = (code?: string) => Object.assign(new Error(code ? `${code}: busy` : 'odd'), code ? { code } : {});

/** op fails with `codes` in turn, then goes through. */
function setup(codes: (string | undefined)[]) {
  const rt = ManagedRuntime.make(TestClock.layer());
  const tries: number[] = [];
  let now = 0;
  const op = () => {
    tries.push(now);
    const c = codes[tries.length - 1];
    if (tries.length <= codes.length) throw fail(c);
  };
  const result = retryBusy(op, rt);
  const adjust = async (ms: number) => {
    now += ms;
    await rt.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { rt, tries, result, adjust };
}

describe('the retry of a busy folder (main/worktree-retry.ts)', () => {
  it('10 tries in all, 300 ms apart, as 1.1.1', () => {
    expect({ BUSY_TRIES, BUSY_WAIT_MS }).toEqual({ BUSY_TRIES: 10, BUSY_WAIT_MS: 300 });
  });

  it('a folder busy twice: the third try 600 ms later goes through', async () => {
    const t = setup(['EBUSY', 'EPERM']);
    await turn();
    expect(t.tries).toEqual([0]);
    await t.adjust(299);
    expect(t.tries).toEqual([0]);
    await t.adjust(1);
    await t.adjust(300);
    expect(await t.result).toBeNull();
    expect(t.tries).toEqual([0, 300, 600]);
    await t.rt.dispose();
  });

  it('busy every time: 10 tries over 2.7 s, then the code', async () => {
    const t = setup(Array.from({ length: 20 }, () => 'EBUSY'));
    for (let i = 0; i < 12; i++) await t.adjust(300);
    expect(await t.result).toEqual({ why: 'EBUSY' });
    expect(t.tries).toEqual([0, 300, 600, 900, 1200, 1500, 1800, 2100, 2400, 2700]);
    await t.rt.dispose();
  });

  it('another error ends at once; an error with no code is given itself', async () => {
    const a = setup(['ENOENT']);
    expect(await a.result).toEqual({ why: 'ENOENT' });
    expect(a.tries).toEqual([0]);
    await a.rt.dispose();
    const b = setup([undefined]);
    const r = await b.result;
    expect(String(r?.why)).toBe('Error: odd');
    await b.rt.dispose();
  });
});
