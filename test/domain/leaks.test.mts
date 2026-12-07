// A daemon that runs for days must not grow (docs/answers-03-s6b.md §5). Its collections cannot be seen from
// outside, so the daemon tells a probe about them (infra/Probe.ts), and the probe of the harness gives their sizes:
// the clients, the handles and the records of the tabs, their lifetimes, their timers, the remembered waits for the
// number of a process, the subscribers. After many tabs opened and closed, and after many sleeps and wake-ups of one
// tab, every size is where it was.
import '../unit/test-names.ts';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { CLOSED_MS, NO_EXIT_MS } from '../../daemon/next/Daemon.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const CONVERSATION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CLAUDE = {
  file: 'claude.exe',
  args: [],
  meta: { kind: 'claude', claudeSessionId: CONVERSATION },
  wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
};

let w: World;
let c: TestClient;
afterEach(async () => {
  await w?.dispose();
});
const exits = (): any[] => c.frames.filter((f) => f.ev === 'exit');

describe('the sizes of what the daemon keeps', () => {
  it('the probe names them', async () => {
    w = await startDaemon();
    c = w.connect();
    await c.hello();
    expect(w.sizes()).toEqual({
      clients: 1,
      handles: 0,
      tabs: 0,
      runtimes: 0,
      timers: 0,
      'pid waits': 0,
      subscribers: 0,
      // The look for warm tabs; the world of the tests has the sleep off, so there is no look for sleep.
      looks: 1,
    });
  });

  // docs/answers-03-r28.md §5: `stop` of a named loop. A new fork under the same name ends the old loop anyway, so
  // the one place where `stop` alone decides is a threshold of 0: no look for sleep may stay behind, waking for
  // nothing every 5–30 s.
  it('the sleep threshold set to 0 leaves no look for sleep; set again — one look, not two', async () => {
    w = await startDaemon({ config: { sleepEnv: null } });
    c = w.connect();
    await c.hello();
    expect(w.sizes().looks).toBe(2);
    expect(await c.ask({ cmd: 'sleep', min: 0 })).toMatchObject({ min: 0, env: false });
    await w.settle(5);
    expect(w.sizes().looks).toBe(1);
    expect(await c.ask({ cmd: 'sleep', min: 3 })).toMatchObject({ min: 3, env: false });
    await w.settle(5);
    expect(w.sizes().looks).toBe(2);
    expect(await c.ask({ cmd: 'sleep', min: 5 })).toMatchObject({ min: 5, env: false });
    await w.settle(5);
    expect(w.sizes().looks).toBe(2);
  });

  it('100 tabs opened, subscribed to and closed: every size is back', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    c = w.connect();
    await c.hello();
    const base = w.sizes();
    for (let i = 0; i < 100; i++) {
      const sid = (await c.ask(tab())).session.sid;
      await c.ask({ cmd: 'attach', sid });
      w.ptys[i]!.emit('some output');
      if (i === 0) expect(w.sizes()).toMatchObject({ handles: 1, tabs: 1, runtimes: 1, subscribers: 1 });
      await c.ask({ cmd: 'kill', sid });
      await w.until('the exit', () => exits().length === i + 1);
    }
    await w.settle(10);
    expect(w.sizes()).toEqual(base);
    expect(w.lifetimes).toEqual({ open: 100, closed: 100 });
  });

  it('one Claude tab put to sleep and woken 100 times: the sizes after the last sleep are the ones after the first; closed — every size is back', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 } });
    c = w.connect();
    await c.hello();
    const base = w.sizes();
    const sid = (await c.ask(tab(CLAUDE))).session.sid;
    const sleeps = (): number => w.logs.filter((l) => l.includes('claude уснул')).length;
    const toSleep = async (n: number): Promise<void> => {
      w.hook('claude', { hook_event_name: 'Stop' }, sid);
      await w.settle();
      for (let i = 0; i < 8 && sleeps() < n; i++) {
        await w.tick(15000);
        await w.settle();
      }
      await w.until(`sleep ${n}`, () => sleeps() === n);
    };
    await toSleep(1);
    const asleep = w.sizes();
    for (let n = 2; n <= 100; n++) {
      // Input wakes the tab; the new claude prints, gets quiet and is given what was typed.
      await c.ask({ cmd: 'write', sid, data: 'hi\r' });
      await w.until('claude is started again', () => w.ptys.length === n);
      await w.tick(10);
      w.ptys[n - 1]!.emit('claude is back\r\n');
      await w.settle();
      await w.screensSettled();
      await w.tick(5000);
      await w.settle(20);
      await w.tick(2000);
      await w.settle(20);
      expect(w.ptys[n - 1]!.writes).toEqual(['hi', '\r']);
      await toSleep(n);
    }
    expect(w.sizes()).toEqual(asleep);
    await c.ask({ cmd: 'kill', sid });
    await w.until('the exit', () => exits().length === 1);
    await w.settle(10);
    expect(w.sizes()).toEqual(base);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
  }, 120000);

  it('tabs that end at a limit, not by an exit (D-003, D-006): every size is back', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 }, treeHangs: true });
    c = w.connect();
    await c.hello();
    const base = w.sizes();
    // D-003: the wait for the number fails and the process never exits.
    const fail = w.breakNextPid();
    c.send({ id: 9001, ...tab() });
    await w.settle(5);
    fail('the query of the process tree broke');
    await w.until('the reply to create', () => c.frames.some((x) => x.id === 9001));
    expect(w.sizes()).toMatchObject({ tabs: 1, runtimes: 1, timers: 1 });
    await w.tick(NO_EXIT_MS);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 1);
    expect(w.sizes()).toEqual(base);
    // D-006: a closed tab whose tree does not die.
    const sid = (await c.ask(tab())).session.sid;
    await c.ask({ cmd: 'attach', sid });
    await c.ask({ cmd: 'kill', sid });
    expect(w.sizes()).toMatchObject({ handles: 1, tabs: 1, runtimes: 1, subscribers: 1 });
    await w.tick(CLOSED_MS);
    await w.until('the lifetime is closed', () => w.lifetimes.closed === 2);
    await w.settle(10);
    expect(w.sizes()).toEqual(base);
  });
});
