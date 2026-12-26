// The part of a project window's scope that is pure (docs/main-design.md §1.8, docs/answers-04-s10.md §3 part A 3):
// main/terminals/dispatch.ts ties a window's webContents to its terminals (attachTo), to the revive mark
// (beginRevive), to the first-list deadline (armFirstList) and to the state subscribers (onState). A window that is
// closed and opened again must leave nothing behind in main/terminals/state.ts, no daemon subscription that is not
// detached, and no timer; each new window gets the same listeners. The live half, with the real app and every kind of
// window, is test/smoke/listeners.cjs.
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

// The build, as the app loads it (as test/unit/ipc-adapter.test.mts). agents.js is a stand-in: dispatch only pokes it
// on Enter, and the real one loads settings and Electron.
const req = createRequire(import.meta.url);
const AGENTS = req.resolve('../../dist/main/agents.js');
const hadAgents = req.cache[AGENTS];
req.cache[AGENTS] = { exports: { pokeShell: () => {} } } as unknown as NodeJS.Module;
const dispatch = req('../../dist/main/terminals/dispatch.js') as typeof import('../../main/terminals/dispatch.ts');
// dispatch holds its own reference now; the next require of agents.js in this worker gets the real one.
if (hadAgents) req.cache[AGENTS] = hadAgents;
else delete req.cache[AGENTS];
const state = req('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');

/** A webContents as dispatch sees it (state.ts Wc), with the sends it got. */
class FakeWc extends EventEmitter {
  destroyed = false;
  sent: Array<[string, unknown]> = [];
  constructor(readonly id: number) {
    super();
  }
  isDestroyed() {
    return this.destroyed;
  }
  getURL() {
    return 'kermach-app://app/renderer/dist/project.html';
  }
  send(ch: string, m: unknown) {
    this.sent.push([ch, m]);
  }
  /** The window closed: Electron destroys its webContents. */
  close() {
    this.destroyed = true;
    this.emit('destroyed');
  }
}

/** A wire client with attach: the subscriptions that are not detached. */
const fakeClient = () => {
  const live = new Set<string>();
  let made = 0;
  return {
    live,
    made: () => made,
    client: {
      attach: async (sid: string, _size: unknown, onData: (d: string) => void) => {
        made++;
        const key = `${sid} ${made}`;
        live.add(key);
        onData(`snapshot of ${sid}`);
        return { cols: 80, rows: 24, detach: () => live.delete(key) };
      },
      send: () => {},
    } as unknown as import('../../main/daemon-wire.ts').DaemonClient,
  };
};

/** The sizes of every table of main/terminals/state.ts. */
const tables = () => {
  const o: Record<string, number> = {};
  for (const [k, v] of Object.entries(state)) if (v instanceof Map || v instanceof Set) o[k] = v.size;
  return o;
};

afterEach(() => {
  vi.useRealTimers();
});

describe("a project window's scope in main/terminals/dispatch.ts, closed and opened again", () => {
  it('five windows, three tabs each: nothing is left in the tables, no subscription, no timer', async () => {
    vi.useFakeTimers();
    const before = tables();
    const d = fakeClient();
    const listeners: number[] = [];
    for (let i = 0; i < 5; i++) {
      const wc = new FakeWc(1000 + i);
      for (const sid of ['s1', 's2', 's3']) await dispatch.attachTo(d.client, wc, sid, 80, 24);
      // The page reloaded and attached one tab again: the old subscription goes first.
      await dispatch.attachTo(d.client, wc, 's1', 80, 24);
      dispatch.beginRevive(wc as never);
      dispatch.armFirstList(wc as never, `p${i}`);
      const off = dispatch.onState(`p${i}`, () => {});
      expect(d.live.size).toBe(3);
      expect(state.subs.get(wc.id)?.size).toBe(3);
      expect(wc.sent.filter(([ch]) => ch === 'term:data')).toHaveLength(4);
      listeners.push(wc.listenerCount('destroyed'));
      off();
      wc.close();
      expect(d.live.size).toBe(0);
      expect(tables()).toEqual(before);
      expect(vi.getTimerCount()).toBe(0);
      expect(wc.listenerCount('destroyed')).toBe(0);
    }
    expect(d.made()).toBe(20);
    // Each new window gets the same listeners: one per kind of tie (attach, revive, first list), not one per tab.
    expect(new Set(listeners).size).toBe(1);
    expect(listeners[0]).toBe(3);
  });

  it('a window closed while the daemon answers attach: the late subscription is detached at once', async () => {
    const before = tables();
    for (let i = 0; i < 3; i++) {
      const wc = new FakeWc(2000 + i);
      const live = new Set<string>();
      let answer: (() => void) | null = null;
      const client = {
        attach: (sid: string) =>
          new Promise((resolve) => {
            answer = () => {
              live.add(sid);
              resolve({ cols: 80, rows: 24, detach: () => live.delete(sid) });
            };
          }),
        send: () => {},
      } as unknown as import('../../main/daemon-wire.ts').DaemonClient;
      const p = dispatch.attachTo(client, wc, 'late', 80, 24);
      wc.close();
      (answer as unknown as () => void)();
      await expect(p).rejects.toThrow('окно закрыто');
      expect(live.size).toBe(0);
      expect(tables()).toEqual(before);
    }
  });
});
