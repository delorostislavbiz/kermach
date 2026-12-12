// Golden scenario (docs/answers-03-r27.md §3, docs/port-gaps.md): a daemon that cannot start says so in the journal
// and leaves with code 1 — the window shows the crashed line to the user (t1456). Two branches of `daemon.js`
// (65–67 and 76–77) that no test named: an error nobody catches while the daemon starts, and a module with native
// code that does not load. Both daemons. The first one found a gap of the port: the next daemon gave `startFail` a
// new error made of the printed cause, and the unhandled-error line and the crashed line both read "Error: Error: …"; it gives the error itself now, as legacy does.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { connect, DATA, daemonLog, IMPL, pipeGone, ROOT, startDaemon, teardown } from '../harness.ts';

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

  // divergence: D-011 (docs/answers-03-r28.md §2). The next daemon has taken the pipe and serves nothing yet, so an
  // unknown error there is a failed start: the crashed line, code 1, and the pipe is free for the daemon started next. Legacy
  // has swapped its handler of the start at the end of its file: it writes the error and goes on.
  it('an error from a callback before the daemon serves: next ends with «упал» and frees the pipe (D-011)', async () => {
    const before = daemonLog().length;
    const d = startDaemon({ entry: ENTRY, env: { GOLDEN_FAIL: 'late' } });
    if (IMPL === 'next') {
      expect(await ended(d)).toBe(1);
      const log = daemonLog().slice(before);
      // The pipe was taken when the error came: the injector says in the text of the error what it saw.
      expect(log).toMatch(/\] необработанная ошибка: Error: GOLDEN-START-FAIL-LATE \(the pipe is taken\)\r?\n\s+at /);
      expect(log).toMatch(/\] упал: GOLDEN-START-FAIL-LATE \(the pipe is taken\)\r?$/m);
      expect(log.match(/\] упал: /g)?.length).toBe(1);
      expect(log).not.toMatch(/\] слушаю /);
      expect(await pipeGone()).toBe(true);
      // A daemon started on the same pipe takes it and serves.
      const at = daemonLog().length;
      startDaemon();
      const c = await connect();
      expect(Array.isArray((await c.request('list', {})).sessions)).toBe(true);
      expect(daemonLog().slice(at)).toMatch(/\] слушаю /);
      await c.request('shutdown', {}).catch(() => {});
      c.close();
    } else {
      const c = await connect();
      const log = daemonLog().slice(before);
      // Legacy puts the receiver of hooks on its port first: the pipe is not asked for yet.
      expect(log).toMatch(
        /\] необработанная ошибка: Error: GOLDEN-START-FAIL-LATE \(the pipe is not asked for\)\r?\n\s+at /,
      );
      expect(log).not.toMatch(/\] упал: /);
      expect(Array.isArray((await c.request('list', {})).sessions)).toBe(true);
      await c.request('shutdown', {}).catch(() => {});
      c.close();
    }
  });

  // divergence: D-013 (docs/answers-03-r32.md §1). `daemon.key` is a folder, so every rename over it is refused
  // (EPERM on Windows, another code elsewhere): the next daemon retries for about 2 s, writes the "leaving" ending of the line, leaves with
  // code 1 before serving and frees the pipe; a daemon started next takes it and serves. Legacy logs the same line
  // without that ending and serves with a key no client can read — not run here.
  it.runIf(IMPL === 'next')(
    'the key cannot be written: «… — выхожу», exit code 1, the pipe free; the next start serves (D-013)',
    async () => {
      const keyFile = path.join(DATA, 'daemon.key');
      fs.rmSync(keyFile, { recursive: true, force: true });
      fs.mkdirSync(keyFile, { recursive: true });
      fs.writeFileSync(path.join(keyFile, 'inside'), 'x');
      const before = daemonLog().length;
      const d = startDaemon();
      expect(await ended(d)).toBe(1);
      const log = daemonLog().slice(before);
      expect(log).toMatch(/\] не записал ключ канала .*daemon\.key: E[A-Z]+ — окна не подключатся — выхожу\r?$/m);
      expect(log).not.toMatch(/\] слушаю /);
      expect(log).not.toMatch(/\] упал: /);
      expect(await pipeGone()).toBe(true);
      expect(fs.readdirSync(DATA).filter((n) => /^daemon\.key\.\d+\.tmp$/.test(n))).toEqual([]);
      fs.rmSync(keyFile, { recursive: true, force: true });
      const at = daemonLog().length;
      startDaemon();
      const c = await connect();
      expect(Array.isArray((await c.request('list', {})).sessions)).toBe(true);
      expect(daemonLog().slice(at)).toMatch(/\] слушаю /);
      await c.request('shutdown', {}).catch(() => {});
      c.close();
    },
  );
});
