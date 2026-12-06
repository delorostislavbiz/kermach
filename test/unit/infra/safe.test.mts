// The imperative helpers of infra/safe.ts: a promise settled from outside, and the calls whose failure is dropped.
import { describe, expect, it } from 'vite-plus/test';
import { attempt, gate, orElse, quiet } from '../../../daemon/next/infra/safe.ts';

describe('gate', () => {
  it('waits until it is opened and gives the value it was opened with', async () => {
    const g = gate<string>();
    let got = '';
    void g.wait.then((v) => (got = v));
    await Promise.resolve();
    expect(got).toBe('');
    g.open('value');
    await g.wait;
    expect(got).toBe('value');
  });

  it('a failed gate rejects with the given error', async () => {
    const g = gate<string>();
    g.fail(new Error('broken'));
    await expect(g.wait).rejects.toThrow('broken');
  });

  it('is settled once: what comes after the first is nothing', async () => {
    const g = gate<number>();
    g.open(1);
    g.open(2);
    g.fail(new Error('late'));
    expect(await g.wait).toBe(1);
  });
});

describe('quiet', () => {
  it('runs the call', () => {
    let ran = 0;
    quiet(() => void ran++);
    expect(ran).toBe(1);
  });

  it('drops what the call throws', () => {
    expect(() =>
      quiet(() => {
        throw new Error('the other side is gone');
      }),
    ).not.toThrow();
  });
});

describe('attempt', () => {
  it('runs the step', () => {
    let ran = 0;
    attempt(() => void ran++);
    expect(ran).toBe(1);
  });

  it('drops what the step throws, and what was done before the throw stays done', () => {
    const done: string[] = [];
    expect(() =>
      attempt(() => {
        done.push('first');
        throw new Error('no journal yet');
      }),
    ).not.toThrow();
    expect(done).toEqual(['first']);
  });
});

describe('orElse', () => {
  it('the value when there is one — also a falsy one, not the fallback', () => {
    expect(orElse(() => 'value', 'fallback')).toBe('value');
    expect(orElse(() => 0, 7)).toBe(0);
    expect(orElse(() => '', 'fallback')).toBe('');
    expect(orElse<string | null>(() => null, 'fallback')).toBeNull();
  });

  it('the fallback when getting the value throws', () => {
    expect(
      orElse<string>(() => {
        throw new Error('not JSON');
      }, 'fallback'),
    ).toBe('fallback');
    expect(orElse(() => JSON.parse('{'), null)).toBeNull();
  });
});
