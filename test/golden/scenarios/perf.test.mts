// Measurements, not a check of behaviour (plan 7.6): how fast large output of a terminal reaches a subscriber and how
// long one typed character takes to come back. Skipped in a usual run; asked for with GOLDEN_PERF=1. The numbers are
// printed and written to GOLDEN_PERF_OUT (a JSON line per run) to compare the two daemons on one machine.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import { connect, IMPL, startDaemon, teardown, waitFor, type Client } from '../harness.ts';

const ON = process.env.GOLDEN_PERF === '1';
const OUT = process.env.GOLDEN_PERF_OUT || '';
const MB = 20;
const ROUNDS = 200;

// Prints MB megabytes in lines of 1024 bytes, honours back-pressure, then a mark, then stays alive.
const FLOOD = [
  `const line = 'x'.repeat(1022) + '\\r\\n';`,
  `let n = 0;`,
  `const total = ${MB} * 1024;`,
  `const go = () => {`,
  `  while (n < total) { n++; if (!process.stdout.write(line)) return process.stdout.once('drain', go); }`,
  `  process.stdout.write('FLOOD-' + 'DONE\\r\\n');`,
  `};`,
  `go();`,
  `setInterval(() => {}, 1000);`,
].join('\n');
// Sends back every byte it gets, with no line editing.
const ECHO = [
  `process.stdin.setRawMode(true);`,
  `process.stdin.on('data', (d) => process.stdout.write(d));`,
  `process.stdout.write('ECHO-' + 'READY\\r\\n');`,
].join('\n');

const nodeTab = (script: string): Record<string, unknown> => ({
  kind: 'shell',
  file: process.execPath,
  args: ['-e', script],
  cwd: os.tmpdir(),
  cols: 120,
  rows: 30,
  title: 'perf',
});
const report = (name: string, value: Record<string, number>): void => {
  const line = JSON.stringify({ impl: IMPL, runtime: process.env.GOLDEN_RUNTIME || 'node', name, ...value });
  console.log(`PERF ${line}`);
  if (OUT) fs.appendFileSync(OUT, line + '\n');
};

describe.skipIf(!ON)(`daemon throughput and echo (${IMPL})`, { timeout: 180000 }, () => {
  let c: Client;
  const got = new Map<string, { bytes: number; tail: string; on: ((chunk: string) => void) | null }>();

  beforeAll(async () => {
    startDaemon();
    c = await connect();
    c.on('data', (m: any) => {
      const g = got.get(m.sid);
      if (!g) return;
      g.bytes += Buffer.byteLength(m.data);
      g.tail = (g.tail + m.data).slice(-64);
      if (g.on) g.on(m.data);
    });
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it(`${MB} MB of output reach an attached client`, async () => {
    const t0 = performance.now();
    const made = await c.request('create', nodeTab(FLOOD));
    const sid = made.session.sid;
    got.set(sid, { bytes: 0, tail: '', on: null });
    await c.request('attach', { sid, cols: 120, rows: 30 });
    const g = got.get(sid)!;
    // The snapshot of attach may already hold the start of the flood: the mark at the end is what is waited for.
    const done = await waitFor(() => g.tail.includes('FLOOD-DONE'), 150000, 20);
    const ms = performance.now() - t0;
    expect(done).toBe(true);
    report('flood', { mb: MB, ms: Math.round(ms), mbPerS: Math.round((g.bytes / 1048576 / ms) * 100000) / 100 });
    await c.request('kill', { sid });
  });

  it(`${ROUNDS} characters, one at a time: the delay from write to the echo`, async () => {
    const made = await c.request('create', nodeTab(ECHO));
    const sid = made.session.sid;
    const g = { bytes: 0, tail: '', on: null as ((chunk: string) => void) | null };
    got.set(sid, g);
    await c.request('attach', { sid, cols: 120, rows: 30 });
    expect(
      await waitFor(async () => String((await c.request('read', { sid })).text || '').includes('ECHO-READY')),
    ).toBe(true);
    const times: number[] = [];
    const alphabet = 'abcdefghijklmnopqrstuvwxyz';
    for (let i = 0; i < ROUNDS; i++) {
      const ch = alphabet[i % alphabet.length]!;
      const seen = new Promise<number>((resolve) => {
        g.on = (chunk) => {
          if (chunk.includes(ch)) resolve(performance.now());
        };
      });
      const t0 = performance.now();
      await c.request('write', { sid, data: ch });
      const t1 = await Promise.race([seen, new Promise<number>((r) => setTimeout(() => r(-1), 5000))]);
      g.on = null;
      expect(t1, `round ${i}: no echo in 5 s`).toBeGreaterThan(0);
      times.push(t1 - t0);
    }
    times.sort((a, b) => a - b);
    const at = (q: number): number =>
      Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]! * 100) / 100;
    report('echo', { rounds: ROUNDS, medianMs: at(0.5), p95Ms: at(0.95), maxMs: at(1) });
    await c.request('kill', { sid });
  });
});
