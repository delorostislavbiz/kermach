// The wait of the window checks for a value that follows a change late (test/smoke/settled.cjs): a wait of a fixed length
// reads the old width of a terminal when the frame that fits it comes later.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
type Settled = (
  read: () => number,
  done: (value: number) => boolean,
  o: { limit: number; ms: number },
) => Promise<{ value: number; ok: boolean }>;
const { settled } = require('../smoke/settled.cjs') as { settled: Settled };

/** What `read` says in turn; the last one is repeated. */
const ask = (values: (n: number) => number) => {
  let n = 0;
  return settled(
    () => values(n++),
    (v) => v !== 126,
    { limit: 200, ms: 1 },
  );
};

describe('the wait for a value that follows a change late', () => {
  it('passes over the old value and over one that does not stay', async () => {
    expect(await ask((n) => [126, 126, 93, 88][Math.min(n, 3)]!)).toEqual({ value: 88, ok: true });
  });
  it('gives up at its limit when the value never changes', async () => {
    expect(await ask(() => 126)).toEqual({ value: 126, ok: false });
  });
  it('gives up at its limit when the value never stays', async () => {
    expect((await ask((n) => n)).ok).toBe(false);
  });
});
