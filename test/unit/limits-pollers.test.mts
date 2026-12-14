// The limits pollers on MainRuntime (main/limits-pollers.ts, Migration 04 S7): the behaviour of 1.1.1 in main.js —
// the poll starts after its delay, an exit before that starts nothing, the exit stops a started poll within its bound
// with the journal lines of 1.1.1, and two stops take as long as the longest, not their sum.
import { describe, expect, it } from 'vite-plus/test';
import { limitsPoller, STOP_MS, stopWithin } from '../../main/limits-pollers.ts';
import { makeMainRuntime } from '../../main/runtime.ts';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A poll whose stop takes `stopTakes` ms (null: never ends) or fails with `fails`. */
function fakePoll(o: { stopTakes?: number | null; fails?: string }) {
  const s = { started: 0, stopped: 0 };
  const start = () => {
    s.started++;
    return {
      stop: () => {
        s.stopped++;
        if (o.fails) return Promise.reject(new Error(o.fails));
        if (o.stopTakes === null) return new Promise<void>(() => {});
        return wait(o.stopTakes ?? 0);
      },
    };
  };
  return { s, start };
}

describe('limits pollers', () => {
  it('the bound of the stop is 6 s, as CODEX_STOP_MS of 1.1.1', () => {
    expect(STOP_MS).toBe(6000);
  });

  it('an exit during the delay: the poll never starts, nothing is stopped, no line', async () => {
    const lines: string[] = [];
    const mr = makeMainRuntime({ log: (m) => lines.push(m), dataDir: 'x' });
    const p = fakePoll({});
    mr.forkPoller(limitsPoller({ delayMs: 200, start: p.start, what: 'лимиты Codex', log: (m) => lines.push(m) }));
    await wait(20);
    await mr.closePollers();
    await wait(300);
    expect(p.s).toEqual({ started: 0, stopped: 0 });
    expect(lines).toEqual([]);
    mr.dispose();
  });

  it('a started poll is stopped at the exit, and the exit waits for its stop', async () => {
    const lines: string[] = [];
    const mr = makeMainRuntime({ log: (m) => lines.push(m), dataDir: 'x' });
    const p = fakePoll({ stopTakes: 80 });
    mr.forkPoller(limitsPoller({ delayMs: 10, start: p.start, what: 'лимиты Codex', log: (m) => lines.push(m) }));
    await wait(50);
    expect(p.s).toEqual({ started: 1, stopped: 0 });
    const t = Date.now();
    await mr.closePollers();
    expect(Date.now() - t).toBeGreaterThanOrEqual(70);
    expect(p.s).toEqual({ started: 1, stopped: 1 });
    expect(lines).toEqual([]);
    mr.dispose();
  });

  it('two stops that hang: both lines, and the exit waits for one bound, not for two', async () => {
    const lines: string[] = [];
    const log = (m: string) => lines.push(m);
    const mr = makeMainRuntime({ log, dataDir: 'x' });
    const codex = fakePoll({ stopTakes: null });
    const agents = fakePoll({ stopTakes: null });
    mr.forkPoller(limitsPoller({ delayMs: 5, start: codex.start, what: 'лимиты Codex', log, stopMs: 300 }));
    mr.forkPoller(limitsPoller({ delayMs: 5, start: agents.start, what: 'лимиты агентов', log, stopMs: 300 }));
    await wait(40);
    const t = Date.now();
    await mr.closePollers();
    const took = Date.now() - t;
    expect(took).toBeGreaterThanOrEqual(280);
    expect(took).toBeLessThan(550);
    expect(lines.sort()).toEqual([
      'лимиты Codex: опрос не остановился за 0.3 с — выход его не ждёт',
      'лимиты агентов: опрос не остановился за 0.3 с — выход его не ждёт',
    ]);
    mr.dispose();
  });

  it('a stop that fails: the line of 1.1.1, the exit goes on', async () => {
    const lines: string[] = [];
    await stopWithin(fakePoll({ fails: 'нет доступа' }).start(), 'лимиты агентов', (m) => lines.push(m));
    expect(lines).toEqual(['лимиты агентов: опрос не остановлен: Error: нет доступа']);
  });

  it('a start that throws: one journal line, nothing to stop, the exit adds no line', async () => {
    const lines: string[] = [];
    const log = (m: string) => lines.push(m);
    const mr = makeMainRuntime({ log, dataDir: 'x' });
    const start = () => {
      throw new Error('нет codex');
    };
    mr.forkPoller(limitsPoller({ delayMs: 5, start, what: 'лимиты Codex', log }));
    await wait(40);
    expect(lines).toEqual(['лимиты Codex: опрос не запущен: Error: нет codex']);
    await mr.closePollers();
    expect(lines).toEqual(['лимиты Codex: опрос не запущен: Error: нет codex']);
    mr.dispose();
  });
});
