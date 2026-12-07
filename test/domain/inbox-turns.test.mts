// Plan 03 S9: the dispatcher applies every signal that is already in the inbox before it gives the event loop back.
// A dispatcher that applies one signal per turn of the event loop falls behind as soon as the signals come faster
// than the turns: with three tabs pouring output the inbox of the daemon grew without a limit, a keystroke waited
// seconds for its echo and the memory of the process grew by hundreds of megabytes (the measurement is `echo-pouring`
// of test/golden/scenarios/perf.test.mts). Here the same is counted in turns, with no time in it.
import '../unit/test-names.ts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { INBOX_WARN, INBOX_WARN_EVERY_MS } from '../../daemon/next/Daemon.ts';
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

  // docs/answers-03-r26.md §3: the daemon tells its probe how long the inbox is when it takes a signal.
  it('the probe sees the length of the inbox: the signals that waited behind the first one', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    await w.settle(20);
    expect(w.inboxPeak()).toBeLessThan(5);
    for (let i = 0; i < N; i++) w.ptys[0]!.emit(`chunk ${i}\r\n`);
    await w.settle(20);
    expect(w.inboxPeak()).toBe(N - 1);
  });

  // docs/answers-03-r27.md §1.3: the dispatcher gives the event loop back only when the inbox is empty, so a signal
  // whose handling posts another one into the same drain would hang the daemon. The harness counts the signals of one
  // drain and writes a defect line above its limit (10 000; 50 here), and a defect line fails the test.
  it('one drain above the limit of the harness is a defect line; at the limit it is not', async () => {
    w = await startDaemon({ drainLimit: 50 });
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    await w.settle(20);
    for (let i = 0; i < 50; i++) w.ptys[0]!.emit('x');
    await w.settle(20);
    expect(w.logs.filter((l) => l.includes('ДЕФЕКТ'))).toEqual([]);
    for (let i = 0; i < 51; i++) w.ptys[0]!.emit('x');
    await w.settle(20);
    expect(w.logs.filter((l) => l.includes('ДЕФЕКТ'))).toEqual([
      'ДЕФЕКТ — диспетчер разобрал больше 50 сигналов, не отдав цикл событий',
    ]);
    const world = w;
    w = undefined as unknown as World;
    await expect(world.dispose()).rejects.toThrow(/диспетчер разобрал больше 50 сигналов/);
  });

  // divergence: D-010. Legacy has no inbox and no such line.
  const LATE = /^очередь демона: (\d+) сигналов ждут разбора — демон не успевает$/;
  const late = (): string[] => w.logs.filter((l) => LATE.test(l));
  const pour = async (n: number): Promise<void> => {
    for (let i = 0; i < n; i++) w.ptys[0]!.emit('x');
    await w.settle(20);
  };

  it(`more than ${INBOX_WARN} signals wait: one line in the journal, and not again within a minute`, async () => {
    // The numbers of the answer (docs/answers-03-r26.md §3): above a thousand, at most once a minute.
    expect([INBOX_WARN, INBOX_WARN_EVERY_MS]).toEqual([1000, 60000]);
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    await w.settle(20);
    await pour(INBOX_WARN + 1);
    // The first signal is taken, a thousand wait: not more than the limit.
    expect(late()).toEqual([]);
    await pour(INBOX_WARN + 2);
    expect(late()).toEqual([`очередь демона: ${INBOX_WARN + 1} сигналов ждут разбора — демон не успевает`]);
    await pour(INBOX_WARN + 500);
    expect(late().length).toBe(1);
    await w.tick(INBOX_WARN_EVERY_MS - 1);
    await pour(INBOX_WARN + 500);
    expect(late().length).toBe(1);
    await w.tick(1);
    await pour(INBOX_WARN + 500);
    expect(late()).toEqual([
      `очередь демона: ${INBOX_WARN + 1} сигналов ждут разбора — демон не успевает`,
      `очередь демона: ${INBOX_WARN + 499} сигналов ждут разбора — демон не успевает`,
    ]);
  });
});
