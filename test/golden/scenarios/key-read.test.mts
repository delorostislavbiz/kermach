// Golden scenario (issue #291): the harness and the key file of the channel. A daemon takes the pipe first and writes
// daemon.key after it (D-013), by a rename over the file of the daemon before. On Windows that rename fails with EPERM
// while another process has the file open, and the client of the harness opens it on every try of `connect`. The frozen
// legacy daemon then serves on with a key nobody can read (persist.test.mts on a runner, run 50328780719: «не записал
// ключ канала …: EPERM», then «чужой ключ канала» for 15 s). So `connect` asks a daemon this file started only after
// that daemon said «слушаю», which both daemons write after the key is on disk. slow-key.cjs holds the rename for 600 ms
// to make the moment wide.
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { connect, DATA, daemonLog, pipeGone, ROOT, startDaemon, teardown, type Client } from '../harness.ts';

const ENTRY = path.join(ROOT, 'test', 'golden', 'slow-key.cjs');
const KEY = path.join(DATA, 'daemon.key');

describe('the key file of the channel and the harness', { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('connect opens the key file only after the daemon it started has written it: never while the daemon renames over it', async () => {
    // A daemon before, as between two tests of persist.test.mts: its key stays in the file.
    const first = startDaemon();
    let c: Client = await connect();
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await first.exited;
    expect(await pipeGone()).toBe(true);
    expect(fs.existsSync(KEY)).toBe(true);

    const d = startDaemon({ entry: ENTRY, env: { GOLDEN_KEY_HOLD_MS: '600' } });
    const said = new RegExp(`\\[${d.pid}\\] слушаю`);
    // Each open of the key file in this process, and whether the new daemon had said «слушаю» by then.
    const opens: boolean[] = [];
    const read = fs.readFileSync;
    const spy = vi.spyOn(fs, 'readFileSync').mockImplementation(((...args: Parameters<typeof read>) => {
      if (path.resolve(String(args[0])) === KEY) opens.push(said.test(daemonLog()));
      return read(...args);
    }) as typeof read);
    try {
      c = await connect();
    } finally {
      spy.mockRestore();
    }
    expect(opens.length).toBeGreaterThan(0);
    expect(opens.filter((done) => !done)).toEqual([]);
    expect(daemonLog()).not.toMatch(new RegExp(`\\[${d.pid}\\] отказал клиенту[^\\n]*чужой ключ канала`));
    expect((await c.request('list', {})).sessions).toEqual([]);
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    expect(await d.exited).toBe(0);
  });
});
