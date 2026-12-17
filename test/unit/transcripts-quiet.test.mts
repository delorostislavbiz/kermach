// The end of a step of the transcripts (test/transcripts/quiet.cjs): quiet, and every page answers. On a clock of its own.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { quietPages, ask } = req('../transcripts/quiet.cjs');

/** A clock that goes on only when everything waits for it. */
function clock() {
  let t = 1000;
  const timers: { at: number; run: () => void }[] = [];
  const at = (when: number, run: () => void) => void timers.push({ at: when, run });
  return {
    now: () => t,
    at: (ms: number, run: () => void) => at(1000 + ms, run),
    /** The process stands still: no timer runs meanwhile. */
    stand: (ms: number) => void (t += ms),
    sleep: (ms: number) => new Promise<void>((r) => at(t + ms, r)),
    /** Runs until `p` is settled; returns its value and the time it took. */
    run: async <A,>(p: Promise<A>): Promise<{ value: A; ms: number }> => {
      let out: { value: A; ms: number } | null = null;
      void p.then((value) => (out = { value, ms: t - 1000 }));
      for (;;) {
        await new Promise((r) => setImmediate(r));
        if (out) return out;
        let next = 0;
        for (const [i, x] of timers.entries()) if (x.at < (timers[next]?.at ?? Infinity)) next = i;
        const [due] = timers.splice(next, 1);
        if (!due) throw new Error('nothing to wait for');
        t = Math.max(t, due.at);
        due.run();
      }
    },
  };
}

/** A page that stands still from `from` to `to` ms: it answers then. */
const go = async (
  o: { stops?: [number, number][]; records?: number[]; max?: number; quiet?: number },
  more: object = {},
) => {
  const c = clock();
  let last = c.now();
  for (const ms of o.records ?? []) c.at(ms, () => (last = c.now()));
  const said: string[] = [];
  const answer = async () => {
    const ms = c.now() - 1000;
    const stop = (o.stops ?? []).find(([from, to]) => ms >= from && ms < to);
    if (stop) await c.sleep(stop[1] - ms);
  };
  const r = await c.run<boolean>(
    quietPages({
      quiet: o.quiet ?? 2200,
      max: o.max ?? 15000,
      lastAt: () => last,
      windows: () => ['p1'],
      name: String,
      ask: answer,
      now: c.now,
      sleep: c.sleep,
      diag: (m: string) => said.push(m),
      ...more,
    }),
  );
  return { ...r, said };
};

describe('transcripts: the end of a step', () => {
  it('pages that answer do not make the quiet longer', async () => {
    expect(await go({})).toEqual({ value: true, ms: 2200, said: [] });
    expect(await go({ records: [1000] })).toEqual({ value: true, ms: 3200, said: [] });
  });
  it('the quiet is counted again after a page stood still, at its end or in the middle', async () => {
    expect((await go({ stops: [[100, 6000]] })).ms).toBe(8200);
    expect((await go({ stops: [[2100, 6000]] })).ms).toBe(8200);
    // Over before the quiet was: its 1.5 s timers begin only then.
    expect((await go({ stops: [[100, 2000]] })).ms).toBe(4200);
  });
  it('a record that comes while the pages are asked, or right after, begins the quiet again', async () => {
    expect((await go({ stops: [[2150, 2350]], records: [2300] })).ms).toBeGreaterThanOrEqual(4500);
    expect((await go({ stops: [[2100, 6000]], records: [6050] })).ms).toBe(8300);
  });
  it('the quiet is counted again after main itself stood still', async () => {
    const c = clock();
    const said: string[] = [];
    c.at(1000, () => c.stand(3000));
    const r = await c.run<boolean>(
      quietPages({
        quiet: 2200,
        max: 15000,
        lastAt: () => 1000,
        windows: () => ['p1'],
        name: String,
        ask: async () => undefined,
        now: c.now,
        sleep: c.sleep,
        diag: (m: string) => said.push(m),
      }),
    );
    expect(r).toEqual({ value: true, ms: 6200 });
    expect(said).toEqual([expect.stringMatching(/^main stood still/)]);
  });
  it('a page that never answers ends the step at its longest time, and is named', async () => {
    const r = await go({ stops: [[500, Infinity]], max: 5000 });
    expect([r.value, r.ms]).toEqual([false, 5000]);
    expect(r.said).toEqual([expect.stringContaining('no answer of p1')]);
  });
  it('records without an end are told too', async () => {
    const r = await go({ records: Array.from({ length: 60 }, (_, i) => i * 100), max: 5000 });
    expect([r.value, r.said]).toEqual([false, ['not quiet within the 5000 ms of a step']]);
  });
  it('a closed window and one with no page are not waited for; one that closes meanwhile neither', async () => {
    let closed: () => void = () => undefined;
    let asked = 0;
    const win = (url: string, loading: boolean, destroyed = false) => ({
      isDestroyed: () => destroyed,
      webContents: {
        getURL: () => url,
        isLoading: () => loading,
        once: (_: string, f: () => void) => void (closed = f),
        removeListener: () => undefined,
        executeJavaScript: () => {
          asked += 1;
          return new Promise(() => undefined);
        },
      },
    });
    await ask(win('', false));
    await ask(win('file:///a', false, true));
    expect(asked).toBe(0);
    // A page that still loads is asked.
    for (const w of [win('file:///a', false), win('', true)]) {
      const p = ask(w);
      closed();
      await p;
    }
    expect(asked).toBe(2);
  });
});
