// Measurements, not a check of behaviour (plan 7.6; plan 03 S9): the memory of the daemon without tabs and with ten,
// how fast large output of a terminal reaches a subscriber, how long one typed character takes to come back — on a
// quiet daemon, while three other tabs pour output, and the same with a window on each of them. Skipped in a usual run; asked for with GOLDEN_PERF=1. The
// numbers are printed and written to GOLDEN_PERF_OUT (a JSON line per measurement, with the free memory of the
// machine) to compare daemons on one machine: scripts/perf-abba.cjs runs two of them in turn.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import {
  connect,
  IMPL,
  procStats,
  shellTab,
  sleep,
  startDaemon,
  teardown,
  waitFor,
  type Client,
  type DaemonHandle,
} from '../harness.ts';

const ON = process.env.GOLDEN_PERF === '1';
const OUT = process.env.GOLDEN_PERF_OUT || '';
const MB = 20;
const ROUNDS = 200;
const TABS = 10;
const POURING = 3;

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
// Pours lines of 1024 bytes without an end, honours back-pressure; every line starts with its number.
const POUR = [
  `const pad = 'x'.repeat(1000) + '\\r\\n';`,
  `let n = 0;`,
  `const go = () => {`,
  `  for (;;) { n++; if (!process.stdout.write('POUR ' + String(n).padStart(16, '0') + ' ' + pad)) return process.stdout.once('drain', go); }`,
  `};`,
  `go();`,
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
  const line = JSON.stringify({
    impl: IMPL,
    runtime: process.env.GOLDEN_RUNTIME || 'node',
    name,
    ...value,
    freeMb: Math.round(os.freemem() / 1048576),
  });
  console.log(`PERF ${line}`);
  if (OUT) fs.appendFileSync(OUT, line + '\n');
};

describe.skipIf(!ON)(`daemon memory, throughput and echo (${IMPL})`, { timeout: 180000 }, () => {
  let c: Client;
  let daemon: DaemonHandle;
  const got = new Map<string, { bytes: number; tail: string; on: ((chunk: string) => void) | null }>();

  beforeAll(async () => {
    daemon = startDaemon();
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

  /**
   * The delay from `write` of one character to its echo, ROUNDS times, sorted. Without a ceiling a round with no echo
   * in 5 s fails the test. With a ceiling such a round is counted as the ceiling, and after the third one the rounds
   * stop: a daemon that falls behind still gives a number, not a failure (the "before" side of a comparison).
   */
  const echoTimes = async (
    sid: string,
    g: { on: ((chunk: string) => void) | null },
    ceilingMs = 0,
  ): Promise<{ times: number[]; missed: number }> => {
    const times: number[] = [];
    const alphabet = 'abcdefghijklmnopqrstuvwxyz';
    let missed = 0;
    for (let i = 0; i < ROUNDS && missed < 3; i++) {
      const ch = alphabet[i % alphabet.length]!;
      const seen = new Promise<number>((resolve) => {
        g.on = (chunk) => {
          if (chunk.includes(ch)) resolve(performance.now());
        };
      });
      const t0 = performance.now();
      const wrote = c.request('write', { sid, data: ch });
      if (ceilingMs) void wrote.catch(() => {});
      else await wrote;
      const t1 = await Promise.race([seen, new Promise<number>((r) => setTimeout(() => r(-1), ceilingMs || 5000))]);
      g.on = null;
      if (!ceilingMs) expect(t1, `round ${i}: no echo in 5 s`).toBeGreaterThan(0);
      if (t1 < 0) missed++;
      times.push(t1 < 0 ? ceilingMs : t1 - t0);
    }
    return { times: times.sort((a, b) => a - b), missed };
  };
  const quantiles = (times: number[]): Record<string, number> => {
    const at = (q: number): number =>
      Math.round(times[Math.min(times.length - 1, Math.floor(times.length * q))]! * 100) / 100;
    return { rounds: times.length, medianMs: at(0.5), p95Ms: at(0.95), maxMs: at(1) };
  };
  const echoTab = async (): Promise<{ sid: string; g: { on: ((chunk: string) => void) | null } }> => {
    const made = await c.request('create', nodeTab(ECHO));
    const sid = made.session.sid;
    const g = { bytes: 0, tail: '', on: null as ((chunk: string) => void) | null };
    got.set(sid, g);
    await c.request('attach', { sid, cols: 120, rows: 30 });
    expect(
      await waitFor(async () => String((await c.request('read', { sid })).text || '').includes('ECHO-READY')),
    ).toBe(true);
    return { sid, g };
  };

  it(`the memory of the daemon: no tab, then ${TABS} shell tabs`, async () => {
    await sleep(3000);
    const idle = procStats(daemon.pid);
    expect(idle).not.toBeNull();
    report('memory-idle', { ...idle! });
    const sids: string[] = [];
    for (let i = 0; i < TABS; i++) sids.push((await c.request('create', shellTab())).session.sid);
    for (const sid of sids) await c.request('write', { sid, data: 'echo ready\r' });
    await sleep(5000);
    const busy = procStats(daemon.pid);
    expect(busy).not.toBeNull();
    report('memory-tabs', { tabs: TABS, ...busy! });
    for (const sid of sids) await c.request('kill', { sid });
    expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 0, 20000, 100)).toBe(true);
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
    const { sid, g } = await echoTab();
    report('echo', quantiles((await echoTimes(sid, g)).times));
    await c.request('kill', { sid });
  });

  // The pouring tabs are NOT attached by this client: their output is parsed by the daemon (the screen copy, the
  // rules) and sent to nobody, so the process of the test is not the narrow place. What is measured is how long the
  // daemon keeps a keystroke of one tab waiting while it works for the others.
  it(`the same while ${POURING} other tabs pour output without an end`, async () => {
    const pouring: string[] = [];
    for (let i = 0; i < POURING; i++) pouring.push((await c.request('create', nodeTab(POUR))).session.sid);
    /** The number of the last whole line on the screen of a pouring tab. */
    const line = async (sid: string): Promise<number> => {
      const all = [...String((await c.request('read', { sid })).text || '').matchAll(/POUR (\d{16}) /g)];
      return all.length ? Number(all.at(-1)![1]) : 0;
    };
    expect(await waitFor(async () => (await Promise.all(pouring.map(line))).every((n) => n > 1000), 30000, 100)).toBe(
      true,
    );
    const { sid, g } = await echoTab();
    const before = await Promise.all(pouring.map(line));
    const t0 = performance.now();
    const { times, missed } = await echoTimes(sid, g, 5000);
    const ms = performance.now() - t0;
    const after = await Promise.all(pouring.map(line));
    // Every tab poured before the first keystroke and went on to the last: the daemon was not idle.
    const poured = after.map((n, i) => n - before[i]!);
    expect(Math.min(...poured), `lines poured by each tab during the echo: ${poured.join(' ')}`).toBeGreaterThan(100);
    report('echo-pouring', {
      ...quantiles(times),
      // Rounds with no echo in 5 s (counted as 5000 ms); three of them end the rounds.
      missed,
      pouring: POURING,
      // What the screens of the pouring tabs took in, not what the programs wrote: a daemon that falls behind shows less.
      pouredMbPerS: Math.round((poured.reduce((a, b) => a + b, 0) / 1024 / (ms / 1000)) * 10) / 10,
      privateMb: procStats(daemon.pid)?.privateMb ?? 0,
    });
    for (const s of [sid, ...pouring]) void c.request('kill', { sid: s }).catch(() => {});
    // A daemon that fell behind has a long queue before these kills: it is stopped by the teardown.
    if (!missed)
      expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 0, 20000, 100)).toBe(true);
  });

  // docs/answers-03-r26.md §2: the same with a window on every pouring tab — the case of a user who looks at the tabs
  // that pour. Here the daemon also sends every chunk to this client, so the process of the test is a part of what
  // is measured: the number compares two daemons under one client, it is not the delay of the daemon alone.
  it(`the same while ${POURING} other tabs pour output and a window is attached to each`, async () => {
    const pouring: string[] = [];
    for (let i = 0; i < POURING; i++) {
      const sid = (await c.request('create', nodeTab(POUR))).session.sid;
      pouring.push(sid);
      got.set(sid, { bytes: 0, tail: '', on: null });
      await c.request('attach', { sid, cols: 120, rows: 30 });
    }
    const bytes = (): number[] => pouring.map((sid) => got.get(sid)!.bytes);
    expect(await waitFor(async () => bytes().every((n) => n > 1024 * 1024), 30000, 100)).toBe(true);
    const { sid, g } = await echoTab();
    const before = bytes();
    const t0 = performance.now();
    const { times, missed } = await echoTimes(sid, g, 5000);
    const ms = performance.now() - t0;
    const poured = bytes().map((n, i) => n - before[i]!);
    // Every window got output from the first keystroke to the last: megabytes, not a trickle.
    expect(Math.min(...poured), `bytes each window got during the echo: ${poured.join(' ')}`).toBeGreaterThan(
      1024 * 1024,
    );
    report('echo-pouring-attached', {
      ...quantiles(times),
      missed,
      pouring: POURING,
      // What this client read from the pouring tabs.
      clientMbPerS: Math.round((poured.reduce((a, b) => a + b, 0) / 1048576 / (ms / 1000)) * 10) / 10,
      privateMb: procStats(daemon.pid)?.privateMb ?? 0,
    });
    for (const s of [sid, ...pouring]) void c.request('kill', { sid: s }).catch(() => {});
    if (!missed)
      expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 0, 20000, 100)).toBe(true);
  });
});
