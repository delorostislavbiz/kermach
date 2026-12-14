// A fiber of main that fails or dies writes one journal line with the cause (divergence: D-029; Migration 04, after
// S7, docs/answers-04-s10.md §2 item 10; red first: 9 of 12 on main before #83): before this a
// defect in a fiber of MainRuntime ended it without a word, where 1.1.1's throw from a timer reached Electron's uncaught
// handler. An interruption (the close of a scope, dispose(), a cancel) writes nothing. The start of the daemon link is
// start-critical: its death also goes to the uncaught handler (main/main-clock.ts raise; recorded here).
import '../unit/test-names.ts';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { hangWatch, TICK_MS } from '../../main/hang-watcher.ts';
import { limitsPoller } from '../../main/limits-pollers.ts';
import * as clock from '../../main/main-clock.ts';
import { Fibers, liveRunner, timer, useHost } from '../../main/main-clock.ts';
import { makeMainRuntime } from '../../main/runtime.ts';
import { world } from './harness.ts';

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

const host = () => {
  const lines: string[] = [];
  const mr = makeMainRuntime({ log: (m) => lines.push(m), dataDir: 'mem:/data', extra: TestClock.layer() });
  const adjust = async (ms: number) => {
    await mr.runtime.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { mr, lines, adjust };
};

afterEach(() => useHost(null));

describe('the fibers of MainRuntime write their failure (main/runtime.ts)', () => {
  it('a timer callback that throws: one line «фоновая задача упала» with the stack', async () => {
    const { mr, lines, adjust } = host();
    timer(mr.service(Fibers)!, 100, () => {
      throw new Error('проба: таймер');
    });
    await adjust(99);
    expect(lines).toEqual([]);
    await adjust(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^фоновая задача упала: Error: проба: таймер\n\s+at /);
    mr.dispose();
  });

  it('a cancelled timer, a timer pending at dispose(), and a timer after dispose() write nothing', async () => {
    const { mr, lines, adjust } = host();
    const runner = mr.service(Fibers)!;
    const boom = () => {
      throw new Error('never');
    };
    timer(runner, 50, boom).cancel();
    timer(runner, 500, boom);
    await adjust(100);
    mr.dispose();
    await turn();
    timer(runner, 10, boom);
    await turn();
    expect(lines).toEqual([]);
  });

  it('a poller that dies: one line with its name; one that sleeps at closePollers() writes nothing', async () => {
    const { mr, lines, adjust } = host();
    mr.forkPoller(
      Effect.andThen(
        Effect.sleep(50),
        Effect.sync(() => {
          throw new Error('проба: опрос');
        }),
      ),
      'лимиты Codex',
    );
    mr.forkPoller(Effect.andThen(Effect.sleep(5000), Effect.void), 'лимиты агентов');
    await adjust(50);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^лимиты Codex: опрос упал: Error: проба: опрос\n/);
    await mr.closePollers();
    await turn();
    expect(lines).toHaveLength(1);
    mr.dispose();
  });

  it('a limits poll whose start() throws keeps its own line, and only it', async () => {
    const { mr, lines, adjust } = host();
    mr.forkPoller(
      limitsPoller({
        delayMs: 5,
        what: 'лимиты Codex',
        log: (m) => lines.push(m),
        start: () => {
          throw new Error('нет codex');
        },
      }),
      'лимиты Codex',
    );
    await adjust(5);
    expect(lines).toEqual(['лимиты Codex: опрос не запущен: Error: нет codex']);
    mr.dispose();
  });

  it('a resource of the app scope that dies: one line with what did not start', async () => {
    const { mr, lines } = host();
    mr.inAppScope(
      Effect.sync(() => {
        throw new Error('проба: служба');
      }),
      'ловушка зависания не запущена',
    );
    await turn();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^ловушка зависания не запущена: Error: проба: служба\n/);
    mr.dispose();
  });

  it('the hang watch: a tick that throws writes «ловушка зависания: тик упал» once; dispose() writes nothing', async () => {
    const { mr, lines, adjust } = host();
    const beat = new Float64Array(1);
    beat[0] = mr.runtime.runSync(Effect.clockWith((c) => c.currentTimeMillis));
    let n = 0;
    mr.inAppScope(
      hangWatch({
        beat,
        log: (m) => lines.push(m),
        takeWindow: () => {
          if (++n === 3) throw new Error('проба: тик');
          return { calls: 0, ms: 0, max: 0, name: '' };
        },
        cpuUsage: () => ({ user: 0, system: 0 }),
        pauseLine: () => {},
        startThread: () => ({ on: () => {}, terminate: () => {} }),
      }),
      'ловушка зависания не запущена',
    );
    await adjust(TICK_MS * 2);
    expect(lines).toEqual([]);
    await adjust(TICK_MS);
    await adjust(TICK_MS * 5);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^ловушка зависания: тик упал: Error: проба: тик\n/);
    mr.dispose();
    await turn();
    expect(lines).toHaveLength(1);
  });
});

describe('the module runners without a host write to stderr (main/main-clock.ts)', () => {
  it('a timer callback that throws on the live runner: one stderr line', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      timer(liveRunner(), 0, () => {
        throw new Error('проба: без хозяина');
      });
      await new Promise((r) => setTimeout(r, 20));
      const said = write.mock.calls.map((c) => String(c[0])).filter((s) => s.includes('проба: без хозяина'));
      expect(said).toHaveLength(1);
      expect(said[0]).toMatch(/^Kermach: фоновая задача упала: Error: проба: без хозяина\n/);
    } finally {
      write.mockRestore();
    }
  });
});

describe('the test-only defect of the start (main/main-clock.ts testDefect)', () => {
  it('works only in a tree that is not packaged', () => {
    expect(clock.testDefect(true, 'link-start')).toBe('');
    expect(clock.testDefect(true, 'start')).toBe('');
    expect(clock.testDefect(false, undefined)).toBe('');
    expect(clock.testDefect(false, 'link-start')).toBe('link-start');
    expect(clock.testDefect(false, 'start')).toBe('start');
    expect(clock.testDefect(false, 'other')).toBe('');
  });
});

describe('the fibers of the daemon link write their failure (main/daemon-link-core.ts)', () => {
  it('the poll after a break dies: one line «опрос демона упал», no escalation', async () => {
    const fatal: unknown[] = [];
    const w = world(() => ({ kind: 'hello' }), { throwOnTake: 2, fatal: (e) => fatal.push(e) });
    void w.link.start();
    await w.tick(10);
    expect(w.conns).toHaveLength(1);
    w.conns[0]!.client.lose();
    await w.tick(1000);
    const failed = w.logs.map((l) => l.line).filter((l) => l.startsWith('опрос демона упал'));
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/^опрос демона упал: Error: проба: клиент 2 сломан\n/);
    expect(fatal).toEqual([]);
    await w.dispose();
  });

  it('the start of the link dies: one line, and the error goes to the uncaught handler once', async () => {
    const fatal: unknown[] = [];
    const w = world(() => ({ kind: 'hello' }), { defectAtStart: true, fatal: (e) => fatal.push(e) });
    await w.link.start();
    await w.settle();
    const failed = w.logs.map((l) => l.line).filter((l) => l.startsWith('запуск связи с демоном упал'));
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatch(/^запуск связи с демоном упал: Error: проба: запуск связи с демоном упал\n/);
    expect(fatal).toHaveLength(1);
    expect(String(fatal[0])).toBe('Error: проба: запуск связи с демоном упал');
    await w.dispose();
  });

  it('a defect in the first attempt: the start writes «демон не запустился» with the stack, ready rejects with it', async () => {
    const fatal: unknown[] = [];
    const w = world(
      () => {
        throw new Error('проба: провод');
      },
      { fatal: (e) => fatal.push(e) },
    );
    const ready = w.link.ready.then(
      () => 'ok',
      (e: unknown) => String(e),
    );
    await w.link.start();
    await w.settle();
    expect(await ready).toBe('Error: проба: провод');
    const lines = w.logs.map((l) => l.line);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^демон не запустился: Error: проба: провод\n\s+at /);
    // As 1.1.1: a throw inside the start of the daemon was a line, not an uncaught error.
    expect(fatal).toEqual([]);
    await w.dispose();
  });

  it('an ordinary start, a break and a stop write only the lines they wrote before', async () => {
    const w = world(({ n }) => (n === 1 ? { kind: 'hello' } : { kind: 'none' }));
    await w.link.start();
    w.conns[0]!.client.lose();
    await w.tick(3000);
    await w.dispose();
    expect(w.logs.map((l) => l.line)).toEqual([
      'подключился к демону, pid 4001; хуки Claude: mem:/hooks.json',
      'связь с демоном потеряна',
    ]);
  });
});
