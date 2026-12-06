// Golden scenario (docs/answers-03-r26.md §3): the real daemon keeps up with several tabs that pour output while a
// window follows each of them. What is pinned is the largest length of the inbox of the dispatcher: the daemon writes
// it to a file when KERMACH_INBOX_PEAK_FILE names one (infra/Probe.ts `inboxPeakProbe`). Before `ec9cf02` the inbox
// grew by hundreds of signals a second under this load (report §26.1). Legacy has no inbox: next only.
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, DATA, daemonLog, IMPL, sleep, startDaemon, teardown, waitFor, type Client } from '../harness.ts';

const POURING = 3;
const SECONDS = 5;
/**
 * The limit of the largest length of the inbox; the journal line of a daemon that falls behind is at 1000 (D-010).
 * A daemon that applies a signal per turn of the event loop grows by 100–500 signals a second under this load
 * (report §26.1). With the dispatcher woken by a microtask (docs/answers-03-r27.md §1, infra/Scheduler.ts) a signal
 * is applied before the next callback can post one, and the peak is 0; on `setImmediate` it was 11–15. There is no
 * lower bound for that reason — the fix removes the queue on purpose. That the probe is wired and that the load was
 * there are checked by themselves: the daemon wrote the file, and the window got megabytes. That the probe counts is
 * shown by test/domain/inbox-turns.test.mts, where 300 signals are posted in one turn.
 */
const LIMIT = 300;
const PEAK_FILE = path.join(DATA, 'inbox-peak.txt');

// Pours lines of 1024 bytes without an end, honours back-pressure.
const POUR = [
  `const line = 'x'.repeat(1022) + String.fromCharCode(13, 10);`,
  `const go = () => {`,
  `  for (;;) if (!process.stdout.write(line)) return process.stdout.once('drain', go);`,
  `};`,
  `go();`,
].join('\n');
// Sends back every byte it gets.
const ECHO = [
  `process.stdin.setRawMode(true);`,
  `process.stdin.on('data', (d) => process.stdout.write(d));`,
  `process.stdout.write('ECHO-' + 'READY');`,
].join('\n');
const nodeTab = (script: string): Record<string, unknown> => ({
  kind: 'shell',
  file: process.execPath,
  args: ['-e', script],
  cwd: os.tmpdir(),
  cols: 120,
  rows: 30,
  title: 'inbox',
});

describe.skipIf(IMPL !== 'next')('the inbox of the daemon under pouring tabs (next)', { timeout: 120000 }, () => {
  let c: Client;
  const got = new Map<string, number>();
  let echo = '';
  let onEcho: ((chunk: string) => void) | null = null;

  beforeAll(async () => {
    startDaemon({ env: { KERMACH_INBOX_PEAK_FILE: PEAK_FILE } });
    c = await connect();
    c.on('data', (m: any) => {
      got.set(m.sid, (got.get(m.sid) ?? 0) + String(m.data).length);
      if (m.sid === echo && onEcho) onEcho(String(m.data));
    });
  });
  afterAll(async () => {
    await c.request('shutdown', {}).catch(() => {});
    c.close();
    await teardown();
  });

  it(`${POURING} tabs pour for ${SECONDS} s with a window on each: the inbox stays short and a keystroke comes back`, async () => {
    const pouring: string[] = [];
    for (let i = 0; i < POURING; i++) {
      const sid = (await c.request('create', nodeTab(POUR))).session.sid;
      pouring.push(sid);
      await c.request('attach', { sid, cols: 120, rows: 30 });
    }
    echo = (await c.request('create', nodeTab(ECHO))).session.sid;
    let seenReady = '';
    onEcho = (chunk) => {
      seenReady += chunk;
    };
    await c.request('attach', { sid: echo, cols: 120, rows: 30 });
    expect(
      await waitFor(
        async () =>
          seenReady.includes('ECHO-READY') ||
          String((await c.request('read', { sid: echo })).text).includes('ECHO-READY'),
        30000,
      ),
    ).toBe(true);

    const until = Date.now() + SECONDS * 1000;
    let keys = 0;
    while (Date.now() < until) {
      const ch = 'abcdefghij'[keys % 10]!;
      const back = new Promise<boolean>((resolve) => {
        onEcho = (chunk) => {
          if (chunk.includes(ch)) resolve(true);
        };
        setTimeout(() => resolve(false), 5000);
      });
      await c.request('write', { sid: echo, data: ch });
      expect(await back, `keystroke ${keys}: no echo in 5 s`).toBe(true);
      keys++;
      await sleep(250);
    }
    onEcho = null;
    // Every tab did pour, and the window got it: megabytes, not a trickle.
    for (const sid of pouring) expect(got.get(sid) ?? 0, `data of ${sid}`).toBeGreaterThan(1024 * 1024);
    expect(keys).toBeGreaterThan(5);

    // The probe is wired: the daemon wrote the file, and what it holds is a length.
    expect(fs.existsSync(PEAK_FILE), 'the daemon wrote no peak file').toBe(true);
    const text = fs.readFileSync(PEAK_FILE, 'utf8');
    expect(text).toMatch(/^\d+$/);
    expect(Number(text)).toBeLessThan(LIMIT);
    // divergence: D-010 — the line of a daemon that falls behind is not in the journal.
    expect(daemonLog()).not.toMatch(/очередь демона/);

    for (const sid of [echo, ...pouring]) await c.request('kill', { sid });
    expect(await waitFor(async () => (await c.request('list', {})).sessions.length === 0, 20000, 100)).toBe(true);
  });
});
