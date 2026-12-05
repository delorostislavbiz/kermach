// The two imperative helpers of infra/safe.ts: a promise settled from outside and a call whose failure is dropped.
import { describe, expect, it } from 'vite-plus/test';
import { gate, quiet } from '../../../daemon/next/infra/safe.ts';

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
