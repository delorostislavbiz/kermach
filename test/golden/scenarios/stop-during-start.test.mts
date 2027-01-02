// Golden scenario: the person stops everything while a tab still starts. Its program runs already, but the daemon does not know
// the number of the process yet. The stop must wait for the number: after it neither the program of the tab nor what that
// program started is alive. On a quick system this moment is a few milliseconds, so test/golden/late-number.cjs holds it until
// the stop is on its way. The order of the steps, with stand-in terminals: test/domain/life.test.mts.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { alive, connect, DATA, IMPL, leftovers, ROOT, sleep, startDaemon, teardown, waitFor } from '../harness.ts';

// The program of the tab starts another one outside its console, which a closed console does not end.
const PROGRAM = `
const fs = require('fs');
const path = require('path');
if (process.argv[2] === 'inner') fs.writeFileSync(path.join(__dirname, 'inner.json'), String(process.pid));
else require('child_process').spawn(process.execPath, [__filename, 'inner'], { detached: true, stdio: 'ignore', windowsHide: true });
setTimeout(() => {}, 120000);
`;

describe(`the stop while a tab starts (${IMPL})`, { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('the daemon ends, and no program of the tab is alive', async () => {
    const file = path.join(DATA, 'program.cjs');
    const number = path.join(DATA, 'number');
    const inner = (): number => Number(fs.readFileSync(path.join(DATA, 'inner.json'), 'utf8'));
    fs.writeFileSync(file, PROGRAM);
    const daemon = startDaemon({
      entry: path.join(ROOT, 'test', 'golden', 'late-number.cjs'),
      env: { GOLDEN_NUMBER_FILE: number },
    });
    const c = await connect();
    let opened = false;
    const tab = { file: process.execPath, args: [file], cwd: DATA, cols: 80, rows: 24, title: 'golden' };
    void c.request('create', tab).then(
      () => (opened = true),
      () => {},
    );
    expect(await waitFor(() => inner() > 0)).toBe(true);
    expect(alive(inner())).toBe(true);
    expect(opened).toBe(false);
    // The answer, or the end of the connection: the daemon is stopping.
    await c.request('shutdown').catch(() => {});
    // A daemon that does not wait for the number ends in this time. One that waits is not in a hurry: no answer hangs on it.
    await sleep(500);
    fs.writeFileSync(number, '');
    expect(await Promise.race([daemon.exited, sleep(30000).then(() => 'still runs')])).toBe(0);
    c.close();
    // Every process of the tab has the folder of this test in its command line.
    await waitFor(() => leftovers().length === 0, 5000, 500);
    expect(leftovers()).toEqual([]);
  });
});
