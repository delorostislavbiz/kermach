// Golden scenario: the files of the program are replaced while the daemon works, as an update does. The daemon cannot open a
// new terminal any more. It must say what to do and go on serving the tabs that are open. The daemon here runs from a copy of its
// own, so that the files of this tree stay in their place. The words alone are held by test/unit/core/create-refusal.test.mts;
// this one shows that the real error of node-pty still leads to them.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { connect, DATA, IMPL, ROOT, shellTab, startDaemon, teardown, waitFor } from '../harness.ts';

const APP = path.join(DATA, 'app');
const ENTRY = path.join(APP, 'dist', 'daemon-next.cjs');
const PTY = path.join(APP, 'node_modules', 'node-pty');

// The frozen daemon has no build of one file to copy.
describe.runIf(IMPL === 'next')(
  'the files of the program are replaced while the daemon works',
  { timeout: 60000 },
  () => {
    beforeAll(() => {
      fs.mkdirSync(path.dirname(ENTRY), { recursive: true });
      fs.mkdirSync(path.dirname(PTY), { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'dist', 'daemon-next.cjs'), ENTRY);
      // The daemon reads its channel from it.
      fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(APP, 'package.json'));
      const from = fs.realpathSync.native(path.join(ROOT, 'node_modules', 'node-pty'));
      for (const part of ['package.json', 'lib', 'build', 'prebuilds'])
        if (fs.existsSync(path.join(from, part)))
          fs.cpSync(path.join(from, part), path.join(PTY, part), { recursive: true });
      fs.symlinkSync(path.join(ROOT, 'node_modules', '@xterm'), path.join(APP, 'node_modules', '@xterm'), 'junction');
    });
    afterAll(async () => {
      await teardown();
    });

    it('a new terminal is refused with what to do, and the daemon still answers', async () => {
      startDaemon({ entry: ENTRY });
      const c = await connect();
      const ended = new Set<string>();
      c.on('exit', (m: any) => ended.add(m.sid));
      // Before that a terminal opens, so the refusal is not the fault of the copy.
      const { sid } = (await c.request('create', shellTab({ args: ['/c', 'exit 0'] }))).session;
      expect(await waitFor(() => ended.has(sid))).toBe(true);
      // The system lets the folder go a moment after the terminal has ended.
      const renamed = await waitFor(() => {
        fs.renameSync(PTY, `${PTY}-before`);
        return true;
      });
      expect(renamed).toBe(true);

      const refusal = await c.request('create', shellTab()).then(
        () => 'the terminal is open',
        (e: Error) => e.message,
      );
      expect(refusal).toMatch(/Остановите программу полностью/);
      expect((await c.request('list', {})).sessions).toEqual([]);
      c.close();
    });
  },
);
