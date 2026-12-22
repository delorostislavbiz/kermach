// The limits polls on Effect (main/limits-poll.ts, Migration 04 S7, the rest): the loop of codex-limits.js and
// agent-limits/index.js start() on the TestClock of MainRuntime (at once, then every interval, no overlap, the stop
// aborts and waits, no read after it). Then the built agent-limits (dist/main: its require of '../limits-poll' is the
// build's) with no host: start() with fake providers, and the read's limit of run() on a program of our own that
// never ends (killed by its tree). Run `vp pack` first, as the other tests of built files.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { TestClock } from 'effect/testing';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { LimitsPolls, pollTicks, readTimers } from '../../main/limits-poll.ts';
import { STOP_MS, stopWithin } from '../../main/limits-pollers.ts';
import { useHost } from '../../main/main-clock.ts';
import { makeMainRuntime } from '../../main/runtime.ts';

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));
const req = createRequire(import.meta.url);
const built = () => req('../../dist/main/agent-limits/index.js');

const host = () => {
  const mr = makeMainRuntime({ log: () => {}, dataDir: 'mem:/data', extra: TestClock.layer() });
  useHost(mr);
  const adjust = async (ms: number) => {
    await mr.runtime.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { mr, adjust };
};

afterEach(() => useHost(null));

describe('the poll loop (main/limits-poll.ts)', () => {
  it('is MainRuntime’s service in the app process', () => {
    const { mr } = host();
    expect(pollTicks()).toBe(mr.service(LimitsPolls));
    expect(readTimers()).toBe(mr.service(LimitsPolls));
    mr.dispose();
  });

  it('a read at once, then every interval; a tick while a read runs gives no second read', async () => {
    const { mr, adjust } = host();
    const reads: { signal: AbortSignal; end: (v: number) => void }[] = [];
    const poll = pollTicks().loop<number>({
      intervalMs: 1000,
      read: (signal) => new Promise<number>((end) => reads.push({ signal, end })),
    });
    expect(reads).toHaveLength(1);
    const now = poll.readNow();
    expect(reads).toHaveLength(1);
    await adjust(1000);
    expect(reads).toHaveLength(1);
    reads[0]!.end(7);
    expect(await now).toBe(7);
    await adjust(999);
    expect(reads).toHaveLength(1);
    await adjust(1);
    expect(reads).toHaveLength(2);
    reads[1]!.end(8);
    await turn();
    await adjust(1000);
    expect(reads).toHaveLength(3);
    mr.dispose();
  });

  it('stop(): the running read is aborted and waited for, and no read comes after it', async () => {
    const { mr, adjust } = host();
    const reads: AbortSignal[] = [];
    let release: () => void = () => {};
    const poll = pollTicks().loop<string>({
      intervalMs: 1000,
      read: (signal) => {
        reads.push(signal);
        return new Promise<string>((end) => {
          release = () => end('done');
        });
      },
    });
    let stopped = false;
    void poll.stop().then(() => (stopped = true));
    expect(reads[0]!.aborted).toBe(true);
    await turn();
    expect(stopped).toBe(false);
    release();
    await turn();
    await turn();
    expect(stopped).toBe(true);
    await adjust(10000);
    expect(reads).toHaveLength(1);
    expect(await poll.readNow()).toBeNull();
    mr.dispose();
  });
});

describe('agent-limits start() on the loop', () => {
  it('fake providers: a read at once, its line and file; stop ends the poll', async () => {
    const agentLimits = built();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-limits-poll-'));
    const lines: string[] = [];
    let n = 0;
    const list = [
      {
        id: 'fake',
        title: 'Fake',
        kinds: ['agent:fake'],
        read: async () => {
          n++;
          return { status: 'no_data', windows: [], reason: 'timeout', message: 'нет ответа' };
        },
      },
    ];
    const poll = agentLimits.start({ dataDir, log: (m: string) => lines.push(m), intervalMs: 0, list });
    await turn();
    await turn();
    expect(n).toBe(1);
    expect(lines).toEqual(['лимиты Fake: нет данных (timeout): нет ответа']);
    expect(agentLimits.readFile(dataDir, 'fake').reason).toBe('timeout');
    await poll.stop();
    expect(await poll.readNow()).toBeNull();
    expect(n).toBe(1);
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
});

describe('agent-limits run(): the read’s limit', () => {
  it('a program that never ends is stopped at timeoutMs and killed with its tree', async () => {
    const agentLimits = built();
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-limits-run-'));
    const t0 = Date.now();
    const r = await agentLimits.run({ file: process.execPath, pre: ['-e', 'setTimeout(() => {}, 60000)'] }, [], {
      cwd,
      timeoutMs: 600,
    });
    const ms = Date.now() - t0;
    expect(r.timedOut).toBe(true);
    expect(ms).toBeGreaterThanOrEqual(550);
    expect(ms).toBeLessThan(15000);
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
});

describe('the 6 s bound of the stop at the exit (limits-pollers.ts stopWithin)', () => {
  it('runs on MainRuntime’s clock: a stop that hangs gives the line of 1.1.1 at 6 s, not before', async () => {
    const { mr, adjust } = host();
    const lines: string[] = [];
    let done = false;
    void stopWithin({ stop: () => new Promise<void>(() => {}) }, 'лимиты Codex', (m) => lines.push(m)).then(
      () => (done = true),
    );
    await adjust(STOP_MS - 1);
    expect(done).toBe(false);
    await adjust(1);
    await turn();
    expect(done).toBe(true);
    expect(lines).toEqual(['лимиты Codex: опрос не остановился за 6 с — выход его не ждёт']);
    mr.dispose();
  });
});
