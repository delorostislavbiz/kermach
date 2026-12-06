// The run of scripts/perf-hops.cjs (GOLDEN_HOPS=1; not a check, nothing is asserted about the times): three tabs pour
// output into a window, a fourth sends back what it gets; the key «~» is typed GOLDEN_HOPS_ROUNDS times, 300 ms
// apart. The daemon is one with the timing marks of the script and writes them to KERMACH_HOP_FILE; the client
// writes t0 (before the key is sent) and e4 (the frame with the echo is read) to GOLDEN_HOPS_CLIENT. The script
// puts the two together. It ends with `shutdown`, so that a CPU profile (GOLDEN_HOPS_PROFILE=<dir>) is written.
import { afterAll, describe, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import { connect, startDaemon, teardown, waitFor } from '../harness.ts';

const POUR = [
  "const pad = 'x'.repeat(1000) + String.fromCharCode(13, 10);",
  'let n = 0;',
  'const go = () => {',
  '  for (;;) {',
  '    n++;',
  "    if (!process.stdout.write('POUR ' + String(n).padStart(16, '0') + ' ' + pad)) return process.stdout.once('drain', go);",
  '  }',
  '};',
  'go();',
].join('\n');
const ECHO = [
  'process.stdin.setRawMode(true);',
  "process.stdin.on('data', (d) => process.stdout.write(d));",
  "process.stdout.write('ECHO-' + 'READY');",
].join('\n');
const tab = (script: string): Record<string, unknown> => ({
  kind: 'shell',
  file: process.execPath,
  args: ['-e', script],
  cwd: os.tmpdir(),
  cols: 120,
  rows: 30,
  title: 'hops',
  // The tabs must not write a CPU profile of their own.
  env: { NODE_OPTIONS: '' },
});
const wall = (): number => performance.timeOrigin + performance.now();
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!process.env.GOLDEN_HOPS)('the echo of a keystroke, hop by hop (scripts/perf-hops.cjs)', () => {
  afterAll(async () => {
    await teardown();
  });

  it('types the key and writes the times of the client', { timeout: 280000 }, async () => {
    const daemonMarks = String(process.env.GOLDEN_HOPS_DAEMON);
    const clientMarks = String(process.env.GOLDEN_HOPS_CLIENT);
    const rounds = Number(process.env.GOLDEN_HOPS_ROUNDS || 40);
    const env: Record<string, string> = { KERMACH_HOP_FILE: daemonMarks };
    if (process.env.GOLDEN_HOPS_PROFILE)
      env.NODE_OPTIONS = `--cpu-prof --cpu-prof-dir=${process.env.GOLDEN_HOPS_PROFILE}`;
    const d = startDaemon({ env });
    const c = await connect();
    let onEcho: ((s: string) => void) | null = null;
    let echo = '';
    let bytes = 0;
    c.on('data', (m: any) => {
      if (m.sid === echo) onEcho?.(String(m.data));
      else bytes += String(m.data).length;
    });
    for (let i = 0; i < 3; i++) {
      const sid = (await c.request('create', tab(POUR))).session.sid;
      await c.request('attach', { sid, cols: 120, rows: 30 });
    }
    echo = (await c.request('create', tab(ECHO))).session.sid;
    await c.request('attach', { sid: echo, cols: 120, rows: 30 });
    await waitFor(
      async () => String((await c.request('read', { sid: echo })).text || '').includes('ECHO-READY'),
      60000,
    );
    await pause(2000);
    const from = wall();
    for (let i = 0; i < rounds; i++) {
      const seen = new Promise<number>((resolve) => {
        onEcho = (s) => {
          if (s.includes('~')) resolve(wall());
        };
      });
      const t0 = wall();
      void c.request('write', { sid: echo, data: '~' }).catch(() => {});
      const e4 = await Promise.race([seen, pause(10000).then(() => -1)]);
      onEcho = null;
      fs.appendFileSync(clientMarks, JSON.stringify({ t0, e4 }) + '\n');
      if (e4 < 0) break;
      await pause(300);
    }
    fs.appendFileSync(
      clientMarks,
      JSON.stringify({ end: true, pid: d.pid, clientMbPerS: bytes / 1048576 / ((wall() - from) / 1000) }) + '\n',
    );
    await c.request('shutdown', {}).catch(() => {});
    await Promise.race([d.exited, pause(15000)]);
    c.close();
  });
});
