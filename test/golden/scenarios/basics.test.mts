// Golden scenarios (plan 6.3), first set: start, terminal, persistence across a daemon restart, shutdown, no leftovers.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import path from 'node:path';
import {
  connect,
  DATA,
  daemonLog,
  IMPL,
  leftovers,
  readJson,
  screen,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  alive,
} from '../harness.ts';

describe(`daemon basics (${IMPL})`, { timeout: 40000 }, () => {
  let sid = '';
  let rootPid = 0;

  afterAll(async () => {
    await teardown();
  });

  it('starts and answers on the isolated pipe with no terminals', async () => {
    const d = startDaemon();
    expect(d.pid).toBeGreaterThan(0);
    const c = await connect();
    const list = await c.request('list', {});
    expect(list.sessions).toEqual([]);
    c.close();
  });

  it('creates a shell terminal that answers a command', async () => {
    const c = await connect();
    const made = await c.request('create', shellTab());
    sid = made.session.sid;
    rootPid = made.session.pid;
    expect(sid).toMatch(/^[0-9a-f-]{36}$/);
    expect(rootPid).toBeGreaterThan(0);
    await c.request('write', { sid, data: 'echo golden-marker\r' });
    // Twice on the screen: once typed, once printed by the shell.
    const ok = await waitFor(async () => ((await screen(c, sid)).match(/golden-marker/g) || []).length >= 2);
    expect(ok).toBe(true);
    const list = await c.request('list', {});
    expect(list.sessions.map((s: any) => s.sid)).toEqual([sid]);
    c.close();
  });

  it('writes the terminal into sessions.json', async () => {
    // Without a terminal the search below would find the empty string in any file.
    expect(sid).not.toBe('');
    const ok = await waitFor(() => JSON.stringify(readJson('sessions.json') || '').includes(sid));
    expect(ok).toBe(true);
  });

  it('a program gets its arguments whole: spaces, quotes, a backslash at the end, an empty one', async () => {
    const c = await connect();
    const file = path.join(DATA, 'arguments.json');
    const program = "require('fs').writeFileSync(process.argv[1], JSON.stringify(process.argv.slice(2)))";
    const args = ['c d', '"a b"', 'e"f', 'g h' + String.fromCharCode(92), '"h"', '', 'last'];
    await c.request('create', shellTab({ file: process.execPath, args: ['-e', program, file, ...args] }));
    await waitFor(() => readJson('arguments.json'));
    expect(readJson('arguments.json')).toEqual(args);
    c.close();
  });

  it('shutdown stops the daemon and kills the terminal process', async () => {
    const c = await connect();
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    expect(await waitFor(() => !alive(rootPid), 15000, 200)).toBe(true);
    expect(await waitFor(() => leftovers().length === 0, 15000, 500)).toBe(true);
  });

  // The daemon does not reopen terminals by itself: the app does it from what it remembers. A daemon started on the
  // same data dir comes up clean and answers.
  it('a new daemon on the same data dir starts clean', async () => {
    startDaemon();
    const c = await connect();
    await sleep(1500);
    const list = await c.request('list', {});
    expect(list.sessions).toEqual([]);
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await sleep(500);
    expect(await waitFor(() => leftovers().length === 0, 15000, 500)).toBe(true);
  });

  it('daemon.log has no unhandled errors', () => {
    expect(daemonLog()).not.toMatch(/uncaught|unhandled|необработан/i);
  });
});
