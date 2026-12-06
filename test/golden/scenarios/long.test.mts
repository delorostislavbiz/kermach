// A long run, not a check of behaviour (plan 03 S9): 500 tabs opened and closed and 200 sleeps and wake-ups on one
// daemon, with the private bytes, the working set and the handles of its process written down on the way. What is
// looked for is growth that does not stop. Skipped in a usual run; asked for with GOLDEN_LONG=1. The rows go to
// GOLDEN_PERF_OUT (a JSON line each), the same way as perf.test.mts.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import {
  connect,
  daemonLog,
  IMPL,
  leftovers,
  procStats,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
  type DaemonHandle,
} from '../harness.ts';

const ON = process.env.GOLDEN_LONG === '1';
const OUT = process.env.GOLDEN_PERF_OUT || '';
const SHELL = process.env.ComSpec || 'cmd.exe';
const BATCH = 10;
const OPEN_CLOSE = 500;
const SLEEPERS = 10;
const SLEEP_ROUNDS = 20;
// 0.05 min = 3 s of "done"; the daemon looks every 5 s at least.
const SLEEP_MIN = '0.05';

describe.skipIf(!ON)(`long run (${IMPL})`, { timeout: 3600000 }, () => {
  let c: Client;
  let daemon: DaemonHandle;

  const report = (name: string, row: Record<string, unknown>): void => {
    const st = procStats(daemon.pid);
    const line = {
      impl: IMPL,
      runtime: process.env.GOLDEN_RUNTIME === 'electron' ? 'electron' : 'node',
      name,
      ...row,
      privateMb: st?.privateMb ?? 0,
      workingSetMb: st?.workingSetMb ?? 0,
      handles: st?.handles ?? 0,
      freeMb: Math.round(os.freemem() / 1048576),
    };
    console.log(JSON.stringify(line));
    if (OUT) fs.appendFileSync(OUT, JSON.stringify(line) + '\n');
  };
  const list = async (): Promise<any[]> => (await c.request('list', {})).sessions;

  beforeAll(async () => {
    daemon = startDaemon({ env: { KERMACH_SLEEP_MIN: SLEEP_MIN } });
    c = await connect();
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it(`${OPEN_CLOSE} tabs opened and closed, ${BATCH} at a time`, async () => {
    report('long-open-close', { cycles: 0 });
    for (let done = 0; done < OPEN_CLOSE;) {
      const sids: string[] = [];
      for (let i = 0; i < BATCH; i++) sids.push((await c.request('create', shellTab())).session.sid);
      expect((await list()).length).toBe(BATCH);
      for (const sid of sids) await c.request('kill', { sid });
      expect(await waitFor(async () => (await list()).length === 0, 30000, 50)).toBe(true);
      done += BATCH;
      if (done % 100 === 0) report('long-open-close', { cycles: done });
    }
    // Nothing of the tabs is left: the only process of this test file is the daemon.
    expect(await waitFor(() => leftovers().every((l) => l.startsWith(`${daemon.pid} `)), 20000, 500)).toBe(true);
  });

  it(`${SLEEPERS * SLEEP_ROUNDS} sleeps and wake-ups: ${SLEEPERS} tabs, ${SLEEP_ROUNDS} rounds`, async () => {
    const sids: string[] = [];
    for (let i = 0; i < SLEEPERS; i++) {
      const made = await c.request(
        'create',
        shellTab({
          meta: { kind: 'claude' },
          wake: { file: SHELL, args: ['/k', 'echo', 'WOKE', '--resume', 'placeholder'], note: 'спит — long' },
        }),
      );
      sids.push(made.session.sid);
    }
    await c.request('write', { sid: sids[0]!, data: 'set KERMACH_\r' });
    expect(await waitFor(async () => /KERMACH_HOOK_PORT=\d+/.test(await screen(c, sids[0]!)))).toBe(true);
    const text = await screen(c, sids[0]!);
    const port = Number(/KERMACH_HOOK_PORT=(\d+)/.exec(text)?.[1]);
    const token = /KERMACH_HOOK_TOKEN=(\S+)/.exec(text)?.[1] ?? '';
    const stop = (sid: string, n: number): Promise<number> =>
      new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path: '/hook/claude',
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-kermach-token': token, 'x-kermach-tab': sid },
          },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
          },
        );
        req.on('error', reject);
        const id = `11111111-2222-4333-8444-${String(n).padStart(12, '0')}`;
        req.end(JSON.stringify({ hook_event_name: 'Stop', session_id: id, last_assistant_message: 'done' }));
      });
    for (const [n, sid] of sids.entries()) expect(await stop(sid, n)).toBe(200);
    const mine = async (): Promise<any[]> => (await list()).filter((s) => sids.includes(s.sid));
    const allAsleep = (): Promise<boolean> =>
      waitFor(async () => (await mine()).every((s) => s.asleep === true && s.pid === 0), 60000, 250);
    const allAwake = (): Promise<boolean> =>
      waitFor(async () => (await mine()).every((s) => s.pid > 0 && s.asleep === undefined), 60000, 250);

    report('long-sleep-wake', { cycles: 0 });
    for (let round = 1; round <= SLEEP_ROUNDS; round++) {
      expect(await allAsleep(), `round ${round}: all asleep`).toBe(true);
      for (const sid of sids) await c.request('write', { sid, data: `echo round-${round}\r` });
      expect(await allAwake(), `round ${round}: all awake`).toBe(true);
      // The held input goes in when the woken program has been quiet for 3 s; the tab is "done" and sleeps again.
      await sleep(4000);
      if (round % 5 === 0) report('long-sleep-wake', { cycles: round * SLEEPERS });
    }
    expect((await mine()).length).toBe(SLEEPERS);
    for (const sid of sids) await c.request('kill', { sid });
    expect(await waitFor(async () => (await list()).length === 0, 30000, 100)).toBe(true);
    expect(await waitFor(() => leftovers().every((l) => l.startsWith(`${daemon.pid} `)), 20000, 500)).toBe(true);
    report('long-end', { cycles: OPEN_CLOSE + SLEEPERS * SLEEP_ROUNDS });
    expect(daemonLog()).not.toMatch(/необработанная ошибка|упал:|ДЕФЕКТ/);
  });
});
