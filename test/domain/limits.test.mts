// Every tab whose end is decided has a limit running (docs/answers-03-r23.md §2). The rule itself is checked by the
// probe of the harness after every turn of every domain test: a tab that is closed, or that left the list because
// its start failed, and has no limit timer is a defect line, and a test fails on it. Here — the last path that had no
// limit: a tab that never got a console.
import '../unit/test-names.ts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { NO_EXIT_MS } from '../../daemon/next/Daemon.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

let w: World;
let c: TestClient;
afterEach(async () => {
  await w?.dispose();
});

/** A tab is asked for, and its console does not connect: the number of its process is 0 when the wait for it ends. */
const noConsole = async (id: number): Promise<void> => {
  const release = w.holdNextPid();
  c.send({ id, ...tab() });
  await w.settle(5);
  (w.ptys.at(-1) as { pid: number }).pid = 0;
  release();
  await w.until('the reply to create', () => c.frames.some((f) => f.id === id));
};
const limitLines = (): string[] => w.logs.filter((l) => l.includes('выхода нет'));

// divergence: D-003
describe('a tab that never got a console (D-003)', () => {
  it('its exit does not come: 9 s later the tab is closed, its lifetime ends, one line in the journal, nothing is told to the windows', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 }, treeHangs: true });
    c = w.connect();
    await c.hello();
    const base = w.sizes();
    await noConsole(9401);
    expect(c.frames.find((f) => f.id === 9401)).toMatchObject({
      ok: false,
      error: 'терминал не запустился: консоль не подключилась, попробуйте открыть вкладку ещё раз',
    });
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ sessions: [] });
    expect(w.sizes()).toMatchObject({ handles: 0, tabs: 1, runtimes: 1, timers: 1 });
    await w.tick(NO_EXIT_MS - 1);
    await w.settle(10);
    expect(limitLines()).toEqual([]);
    expect(w.lifetimes).toEqual({ open: 1, closed: 0 });
    await w.tick(1);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    expect(limitLines()).toEqual([
      expect.stringMatching(
        /^терминал \S+: консоль не подключилась, выхода нет 9000 мс — вкладка закрыта, её консоль отпущена$/,
      ),
    ]);
    expect(c.frames.filter((f) => f.ev === 'created' || f.ev === 'exit' || f.ev === 'updated')).toEqual([]);
    expect(w.sizes()).toEqual(base);
    // What comes from it later changes nothing (D-007).
    const frames = c.frames.length;
    const logs = w.logs.length;
    w.ptys[0]!.emit('late output');
    w.ptys[0]!.exit(1);
    await w.settle(10);
    await w.tick(60000);
    await w.settle(10);
    expect(c.frames.length).toBe(frames);
    expect(w.logs.slice(logs)).toEqual([]);
  });

  it('its exit comes before the limit: the limit ends with the tab, no line about it', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 }, treeHangs: true });
    c = w.connect();
    await c.hello();
    const base = w.sizes();
    await noConsole(9402);
    await w.tick(NO_EXIT_MS - 1);
    w.ptys[0]!.exit(0);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    await w.tick(NO_EXIT_MS);
    await w.settle(10);
    expect(limitLines()).toEqual([]);
    expect(w.sizes()).toEqual(base);
  });
});
