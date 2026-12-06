// Golden scenario (docs/answers-03-r27.md §3, docs/port-gaps.md): a daemon that cannot start says so in the journal
// and leaves with code 1 — the window shows the line «упал: …» to the user (t1456). Two branches of `daemon.js`
// (65–67 and 76–77) that no test named: an error nobody catches while the daemon starts, and a module with native
// code that does not load. Both daemons. The first one found a gap of the port: the next daemon gave `startFail` a
// new error made of the printed cause, and the lines were «необработанная ошибка: Error: Error: …» and
// «упал: Error: …»; it gives the error itself now, as legacy does.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import path from 'node:path';
import { daemonLog, ROOT, startDaemon, teardown } from '../harness.ts';

const ENTRY = path.join(ROOT, 'test', 'golden', 'fail-start.cjs');
const ended = (d: ReturnType<typeof startDaemon>): Promise<number | null | 'still runs'> =>
  Promise.race([d.exited, new Promise<'still runs'>((r) => setTimeout(() => r('still runs'), 30000))]);

describe('a daemon that cannot start', { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('an error nobody catches while it starts: the error and «упал: …» in the journal, exit code 1', async () => {
    const d = startDaemon({ entry: ENTRY, env: { GOLDEN_FAIL: 'throw' } });
    expect(await ended(d)).toBe(1);
    const log = daemonLog();
    expect(log).toMatch(/\] необработанная ошибка: Error: GOLDEN-START-FAIL\r?\n\s+at /);
    expect(log).toMatch(/\] упал: GOLDEN-START-FAIL\r?$/m);
    expect(log.match(/\] упал: /g)?.length).toBe(1);
  });

  it('a module that does not load: «упал: модуль … не загрузился — …» in the journal, exit code 1', async () => {
    const before = daemonLog().length;
    const d = startDaemon({ entry: ENTRY, env: { GOLDEN_FAIL: 'module', GOLDEN_FAIL_MODULE: 'node-pty' } });
    expect(await ended(d)).toBe(1);
    const log = daemonLog().slice(before);
    expect(log).toMatch(/\] упал: модуль node-pty не загрузился — Cannot find module 'node-pty'\r?$/m);
    expect(log.match(/\] упал: /g)?.length).toBe(1);
  });
});
