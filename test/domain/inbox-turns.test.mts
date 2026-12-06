// Plan 03 S9: the dispatcher applies every signal that is already in the inbox before it gives the event loop back.
// A dispatcher that applies one signal per turn of the event loop falls behind as soon as the signals come faster
// than the turns: with three tabs pouring output the inbox of the daemon grew without a limit, a keystroke waited
// seconds for its echo and the memory of the process grew by hundreds of megabytes (the measurement is `echo-pouring`
// of test/golden/scenarios/perf.test.mts). Here the same is counted in turns, with no time in it.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { startDaemon, tab, type World } from './harness.ts';

let w: World;
afterEach(async () => {
  await w?.dispose();
});

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));
const N = 300;

describe('the inbox of the daemon', () => {
  it(`${N} chunks of output that came within one turn reach the window within a few turns, not ${N}`, async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    expect((await c.ask({ cmd: 'attach', sid: session.sid, cols: 100, rows: 30 })).ok).toBe(true);
    await w.screensSettled();
    await w.settle(20);
    const seen = (): number => c.frames.filter((f) => f.ev === 'data' && f.sid === session.sid).length;
    const before = seen();
    for (let i = 0; i < N; i++) w.ptys[0]!.emit(`chunk ${i}\r\n`);
    let turns = 0;
    while (seen() - before < N && turns < N * 4) {
      await turn();
      turns++;
    }
    expect(seen() - before).toBe(N);
    expect(turns).toBeLessThanOrEqual(10);
    // In the order they came.
    const data = c.frames.filter((f) => f.ev === 'data' && f.sid === session.sid).slice(before);
    expect(data.map((f) => f.data)).toEqual(Array.from({ length: N }, (_, i) => `chunk ${i}\r\n`));
  });

  it('a command that came after the output is answered after it, within the same few turns', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    await w.settle(20);
    for (let i = 0; i < N; i++) w.ptys[0]!.emit(`chunk ${i}\r\n`);
    c.send({ id: 9001, cmd: 'list' });
    let turns = 0;
    while (!c.frames.some((f) => f.id === 9001) && turns < N * 4) {
      await turn();
      turns++;
    }
    expect(c.frames.find((f) => f.id === 9001)).toMatchObject({ ok: true });
    expect(turns).toBeLessThanOrEqual(10);
    expect(session.sid).toBeTruthy();
  });
});
