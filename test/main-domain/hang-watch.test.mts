// The hang watch as a service of MainRuntime (main/hang-watcher.ts, Migration 04 S7) on the TestClock: the lines of
// 1.1.1's tick (main/hang-watch.js before S7), the thread's start and failure, and the end with dispose() without a line.
// A stall is made by moving the beat back before a tick: the tick reads it as a tick that came that much later.
import '../unit/test-names.ts';
import { createRequire } from 'node:module';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vite-plus/test';
import { hangWatch, LIMIT_MS, SHORT_EVERY_MS, SHORT_MS, TICK_MS, type CallWindow } from '../../main/hang-watcher.ts';
import { makeMainRuntime } from '../../main/runtime.ts';

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

class FakeThread {
  readonly handlers: Record<string, ((x: never) => void)[]> = {};
  terminated = 0;
  on(event: string, f: (x: never) => void) {
    (this.handlers[event] ??= []).push(f);
    return this;
  }
  emit(event: string, x: unknown) {
    for (const f of this.handlers[event] ?? []) f(x as never);
  }
  terminate() {
    this.terminated++;
  }
}

function setup(o: { threadThrows?: string } = {}) {
  const lines: string[] = [];
  const pauses: { late: number; w: CallWindow; cpuMs: number }[] = [];
  const log = (m: string) => lines.push(m);
  const mr = makeMainRuntime({ log, dataDir: 'x', extra: TestClock.layer() });
  const beat = new Float64Array(1);
  beat[0] = mr.runtime.runSync(Effect.clockWith((c) => c.currentTimeMillis));
  const thread = new FakeThread();
  let cpu = 0;
  let calls: CallWindow = { calls: 0, ms: 0, max: 0, name: '' };
  mr.inAppScope(
    hangWatch({
      beat,
      log,
      takeWindow: () => {
        const w = calls;
        calls = { calls: 0, ms: 0, max: 0, name: '' };
        return w;
      },
      cpuUsage: () => ({ user: cpu, system: 0 }),
      pauseLine: (late, w, cpuMs) => pauses.push({ late, w, cpuMs }),
      startThread: () => {
        if (o.threadThrows) throw new Error(o.threadThrows);
        return thread;
      },
    }),
  );
  const adjust = async (ms: number) => {
    await mr.runtime.runPromise(TestClock.adjust(ms));
    await turn();
  };
  /** The next tick comes `ms` late. */
  const stall = (ms: number) => {
    beat[0] = beat[0]! - ms;
  };
  return {
    lines,
    pauses,
    beat,
    thread,
    mr,
    adjust,
    stall,
    setCpu: (us: number) => (cpu = us),
    setCalls: (w: CallWindow) => (calls = w),
  };
}

describe('hang watch (main/hang-watcher.ts)', () => {
  it('has the numbers of 1.1.1, and the plain part reads the same ones', () => {
    expect({ TICK_MS, SHORT_MS, SHORT_EVERY_MS, LIMIT_MS }).toEqual({
      TICK_MS: 200,
      SHORT_MS: 300,
      SHORT_EVERY_MS: 60000,
      LIMIT_MS: 2000,
    });
    const plain = createRequire(import.meta.url)('../../dist/main/hang-watch.js');
    expect({ TICK_MS: plain.TICK_MS, SHORT_MS: plain.SHORT_MS, LIMIT_MS: plain.LIMIT_MS }).toEqual({
      TICK_MS,
      SHORT_MS,
      LIMIT_MS,
    });
  });

  it('a tick on time writes the beat and no line', async () => {
    const t = setup();
    const t0 = t.beat[0]!;
    await t.adjust(TICK_MS);
    expect(t.beat[0]).toBe(t0 + TICK_MS);
    await t.adjust(TICK_MS * 5);
    expect(t.beat[0]).toBe(t0 + TICK_MS * 6);
    expect(t.lines).toEqual([]);
    expect(t.pauses).toEqual([]);
    t.mr.dispose();
  });

  it('a late tick: one line a minute, the skipped ones counted in the next line', async () => {
    const t = setup();
    t.stall(SHORT_MS - 1);
    await t.adjust(TICK_MS);
    expect(t.lines).toEqual([]);
    t.stall(400);
    await t.adjust(TICK_MS);
    expect(t.lines).toEqual(['подвисание главного потока: 400 мс']);
    t.stall(700);
    await t.adjust(TICK_MS);
    t.stall(500);
    await t.adjust(TICK_MS);
    expect(t.lines).toHaveLength(1);
    await t.adjust(SHORT_EVERY_MS);
    t.stall(350);
    await t.adjust(TICK_MS);
    expect(t.lines).toEqual([
      'подвисание главного потока: 400 мс',
      'подвисание главного потока: 350 мс; за прошлую минуту ещё 2, самое долгое 700 мс',
    ]);
    t.mr.dispose();
  });

  it('a gap over 2 s gives the pause line with the window of the calls and the CPU time', async () => {
    const t = setup();
    t.stall(LIMIT_MS - TICK_MS);
    await t.adjust(TICK_MS);
    expect(t.pauses).toEqual([]);
    t.setCalls({ calls: 3, ms: 120, max: 90, name: 'fs.readFileSync' });
    t.setCpu(2_500_000);
    t.stall(LIMIT_MS);
    await t.adjust(TICK_MS);
    expect(t.pauses).toEqual([
      { late: LIMIT_MS, w: { calls: 3, ms: 120, max: 90, name: 'fs.readFileSync' }, cpuMs: 2500 },
    ]);
    // The 1.8 s tick gave the minute's line; the 2 s one is counted for the next.
    expect(t.lines).toEqual([`подвисание главного потока: ${LIMIT_MS - TICK_MS} мс`]);
    t.mr.dispose();
  });

  it("the thread's messages give the lines of 1.1.1", async () => {
    const t = setup();
    t.thread.emit('message', { hang: 'D:\\data\\diag\\hang-1.txt', lag: 2345 });
    t.thread.emit('message', { error: 'нет доступа', lag: 0 });
    expect(t.lines).toEqual([
      'ловушка зависания: главный поток не отвечал 2.3 с, профиль: D:\\data\\diag\\hang-1.txt',
      'ловушка зависания: профиль не снят: нет доступа',
    ]);
    t.mr.dispose();
  });

  it('a thread that does not start: one line, and the tick goes on', async () => {
    const t = setup({ threadThrows: 'нет потоков' });
    expect(t.lines).toEqual(['ловушка зависания не запущена: нет потоков']);
    t.stall(400);
    await t.adjust(TICK_MS);
    expect(t.lines).toEqual(['ловушка зависания не запущена: нет потоков', 'подвисание главного потока: 400 мс']);
    t.mr.dispose();
  });

  it('a thread that fails stops the tick, with one line', async () => {
    const t = setup();
    await t.adjust(TICK_MS);
    t.thread.emit('error', new Error('упал'));
    await turn();
    expect(t.lines).toEqual(['ловушка зависания: поток упал: упал']);
    const b = t.beat[0];
    t.stall(400);
    await t.adjust(TICK_MS * 3);
    expect(t.beat[0]).toBe(b! - 400);
    expect(t.lines).toEqual(['ловушка зависания: поток упал: упал']);
    t.mr.dispose();
  });

  it('lives through the close of the pollers, and dispose() ends it without a line', async () => {
    const t = setup();
    expect(t.mr.closePollers()).toBeNull();
    const b = t.beat[0]!;
    await t.adjust(TICK_MS);
    expect(t.beat[0]).toBe(b + TICK_MS);
    expect(t.thread.terminated).toBe(0);
    t.mr.dispose();
    await turn();
    await turn();
    expect(t.thread.terminated).toBe(1);
    expect(t.lines).toEqual([]);
  });
});
