// Golden scenario (docs/answers-03-r27.md §2): a promise rejected with no handler inside the daemon process. Neither
// daemon has an `unhandledRejection` listener; Node raises such a rejection as an uncaught exception, and the
// `uncaughtException` handler of the daemon (`daemon.js` 2559, `daemon/next/main.ts`) writes «необработанная ошибка: …»
// and the daemon goes on. This is checked on the real daemon and not assumed: with the dispatcher woken by a
// microtask a task of the scheduler runs inside a `Promise.then`.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { connect, DATA, daemonLog, ROOT, shellTab, startDaemon, teardown, waitFor, type Client } from '../harness.ts';

const TRIGGER = path.join(DATA, 'reject-now');
const INJECTOR = path.join(ROOT, 'test', 'golden', 'reject-once.cjs');

describe('a rejected promise that nobody handles', { timeout: 60000 }, () => {
  let c: Client;
  let daemon: ReturnType<typeof startDaemon>;

  beforeAll(async () => {
    daemon = startDaemon({ entry: INJECTOR, env: { GOLDEN_REJECT_FILE: TRIGGER } });
    c = await connect();
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it('is one line in the journal, and the daemon still answers and still runs a terminal', async () => {
    const made = await c.request('create', shellTab());
    expect((await c.request('list', {})).sessions.length).toBe(1);
    expect(daemonLog()).not.toMatch(/необработанная ошибка/);

    fs.writeFileSync(TRIGGER, '');
    expect(await waitFor(async () => /необработанная ошибка: Error: GOLDEN-INJECTED-REJECTION/.test(daemonLog()))).toBe(
      true,
    );
    expect(daemonLog().match(/необработанная ошибка/g)?.length).toBe(1);

    // The daemon did not exit, the tab is still there, and a new command is answered.
    expect(daemon.child.exitCode).toBe(null);
    const after = await c.request('list', {});
    expect(after.sessions.map((s: any) => s.sid)).toEqual([made.session.sid]);
    await c.request('kill', { sid: made.session.sid });
    expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 0, 20000, 100)).toBe(true);
  });
});
