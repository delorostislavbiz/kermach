// The lifecycles of a plugin's main part (main/plugin-bridge.ts, docs/answers-04-s10.md §3 part B item 6) on the
// TestClock of MainRuntime. The bridge itself keeps no timer: attach at the first call, the remembered failure of the
// factory, stop() when the project window closes, the main part without stop(), and the call it awaits without a bound
// are all synchronous or untimed. What runs on time is the plugin's own part, through the host cell: the Git plugin's
// main.js takes the launch thread (execWorker of dist/main/exec-worker.js → ExecWorkers of MainRuntime), with its idle
// end, its STOP_MS forced end and the exit's settle(); and a plugin's timer that sends plugin:event. So each test drives
// the real bridge (the build, as test/unit/plugin-contract.test.mts) with a fixture main part shaped as the Git
// plugin's, whose timers run on a MainRuntime with the TestClock (useHost, as host.test.mts), and asserts the journal
// lines, the instances left (count()) and that no sleeper is left on the clock.
// Not here, because the code has no such timer: a ready timeout of the factory, a grace time of stop() (stop() is a
// synchronous call; the only bound is the launch thread's STOP_MS), a restart or back-off of a failed main part (the
// failure is kept until the window closes), and a timeout of plugin:call or plugin:event. The Worker of a user plugin
// lives in the window (renderer/project-page.js) on plain timers, outside MainRuntime.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { execWorkers, IDLE_MS, SETTLE_MS, STOP_MS, type LaunchThread } from '../../main/exec-worker-life.ts';
import { fibers, sleepMs, timer, useHost } from '../../main/main-clock.ts';
import { makeMainRuntime, type MainRuntime } from '../../main/runtime.ts';
import type { Project } from '../../main/projects.ts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
// The build, as the app loads it: main's sources require TypeScript siblings that only the build resolves (S8).
const bridge = require('../../dist/main/plugin-bridge.js') as typeof import('../../main/plugin-bridge.ts');
const adapter = require('../../dist/main/ipc/adapter.js') as typeof import('../../main/ipc/adapter.ts');
const settings = require('../../dist/main/settings.js') as typeof import('../../main/settings.ts');

const turn = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

class FakeThread implements LaunchThread {
  readonly handlers: Record<string, ((x: any) => void)[]> = {};
  readonly posted: any[] = [];
  terminated = 0;
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated++;
    return Promise.resolve(0);
  }
  ref() {}
  unref() {}
  on(event: string, f: (x: any) => void) {
    (this.handlers[event] ??= []).push(f);
    return this;
  }
  emit(event: string, x: unknown) {
    for (const f of this.handlers[event] ?? []) f(x);
  }
  answer(id: number, out = 'ok') {
    this.emit('message', { id, err: null, stdout: out, stderr: '' });
  }
}

/** The ctx of a main part, as far as these tests use it. */
type Ctx = { id: string; log: (m: string) => void; send: (event: string, payload?: unknown) => boolean };
type Api = { handle: (cmd: string, ...args: any[]) => unknown; stop?: (why?: string) => void };
declare global {
  var __kermachPluginLife: ((ctx: Ctx) => Api) | undefined;
}

// One data folder for the file: the bridge keeps the dataDir and the log of its first serve() for the process.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-plugin-life-'));
const logs: { at: number; line: string }[] = [];
let now = (): number => 0;
const log = (line: string) => logs.push({ at: now(), line });
const lines = () => logs.map((l) => `${l.at} ${l.line}`);

/** The open project windows, by project id: what project-window.js gives the bridge (projectOf, windowFor). */
const windows = new Map<string, { project: Project; wc: any; win: any; sent: unknown[][] }>();
const open = (id: string) => {
  const project = { id, name: id, path: `C:\\proj\\${id}` } as Project;
  const sent: unknown[][] = [];
  const wc = { isDestroyed: () => false, send: (...a: unknown[]) => sent.push(a) };
  const win = { isDestroyed: () => false, webContents: wc };
  windows.set(id, { project, wc, win, sent });
  return { project, sent };
};
/** The window closed: its 'closed' handler (project-window.js) forgets it and stops its instances. */
const close = (id: string) => {
  windows.delete(id);
  bridge.closeProject(id);
};

const MAIN_JS = 'module.exports = (ctx) => globalThis.__kermachPluginLife(ctx);\n';

beforeAll(() => {
  for (const id of ['probe', 'nostop']) {
    const dir = path.join(data, 'plugins', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name: id, main: 'main.js', apiVersion: 1 }));
    fs.writeFileSync(path.join(dir, 'window.js'), '');
    fs.writeFileSync(path.join(dir, 'main.js'), MAIN_JS);
  }
  // User plugins (the data folder): on, with the "main part" checkbox (t1384).
  fs.writeFileSync(
    path.join(data, 'settings.json'),
    JSON.stringify({ lang: 'ru', plugins: { probe: true, nostop: true }, pluginMain: { probe: true, nostop: true } }),
  );
  settings.load(data);
  // A stand-in ipcMain: register() serves plugin:call through the IPC adapter, as the app does.
  adapter._use({ ipcMain: { handle: () => {}, on: () => {} }, allowed: () => true, log: () => {}, loadAfterMs: 0 });
  bridge.register(
    { dataDir: data, log },
    {
      projectOf: (wc) => [...windows.values()].find((w) => w.wc === wc)?.project ?? null,
      windowFor: (id) => windows.get(id)?.win ?? null,
    },
  );
});

afterAll(() => {
  try {
    removeFolder(data);
  } catch {
    // a folder of the system temp: left for the system
  }
});

/** A MainRuntime with the TestClock as the host of the facades (main.js useHost). */
function host() {
  const mr: MainRuntime = makeMainRuntime({ log, dataDir: data, extra: TestClock.layer() });
  useHost(mr);
  const clock = mr.runtime.runSync(TestClock.testClockWith(Effect.succeed));
  now = () => clock.stateUnsafe().timestamp;
  logs.length = 0;
  const adjust = async (ms: number) => {
    await mr.runtime.runPromise(TestClock.adjust(ms));
    await turn();
  };
  /** The sleepers on the clock: the timers still waiting. */
  const sleepers = () => clock.stateUnsafe().sleeps.length;
  return { mr, clock, adjust, sleepers };
}

/**
 * The Git plugin's main part (plugins/git/main.js): a launch thread made by the factory, run by handle, stopped by
 * stop(). The thread is a fake; the stops held for the exit (exec-worker.js hold) are kept in `held`.
 */
function gitLike(o: { stop?: boolean; stopThrows?: boolean } = {}) {
  const threads: FakeThread[] = [];
  const held = new Set<Promise<void>>();
  const done: (() => void)[] = [];
  let made = 0;
  globalThis.__kermachPluginLife = (ctx) => {
    made++;
    const ex = execWorkers().make({
      log: ctx.log,
      hold: (p) => {
        held.add(p);
        void p.finally(() => held.delete(p));
      },
      spawn: () => {
        const thread = new FakeThread();
        threads.push(thread);
        return { thread, take: () => false, done: new Promise<void>((r) => done.push(r)) };
      },
    });
    const api: Api = { handle: (cmd, ...args) => ex.run(cmd, args) };
    if (o.stop !== false)
      api.stop = () => {
        ex.stop();
        if (o.stopThrows) throw new Error('проба: stop упал');
      };
    return api;
  };
  return { threads, held, done, made: () => made };
}

const OK = { err: null, stdout: 'ok', stderr: '' };
const STOPPED = { err: { message: 'поток запуска остановлен', code: 'STOPPED' }, stdout: '', stderr: '' };

afterEach(() => {
  useHost(null);
  globalThis.__kermachPluginLife = undefined;
});

describe('a plugin main part on MainRuntime’s clock (main/plugin-bridge.ts)', () => {
  it('load at the first call; the thread’s idle end at IDLE_MS; the window closes: stop(), no instance and no timer left', async () => {
    const h = host();
    const g = gitLike();
    const { project } = open('p-load');
    const before = bridge.count();
    expect(g.made()).toBe(0);
    const a = bridge.callFor('p-load', 'probe', 'git', ['status']);
    await turn();
    expect(g.made()).toBe(1);
    expect(bridge.count()).toBe(before + 1);
    g.threads[0]!.answer(1);
    expect(await a).toEqual(OK);
    // The idle end runs on MainRuntime's clock.
    await h.adjust(IDLE_MS - 1);
    expect(g.threads[0]!.terminated).toBe(0);
    expect(h.sleepers()).toBe(1);
    await h.adjust(1);
    expect(g.threads[0]!.terminated).toBe(1);
    expect(h.sleepers()).toBe(0);
    // The next call starts another thread in the same instance: the factory is not run again.
    const b = bridge.callFor('p-load', 'probe', 'git', ['log']);
    await turn();
    expect(g.threads).toHaveLength(2);
    // The request numbers go on in the same life: this is its second request.
    g.threads[1]!.answer(2);
    await b;
    close('p-load');
    expect(g.threads[1]!.posted.at(-1)).toEqual({ stop: true });
    g.threads[1]!.emit('message', { stopped: true });
    expect(g.threads[1]!.terminated).toBe(1);
    expect(bridge.count()).toBe(before);
    await turn();
    expect(h.sleepers()).toBe(0);
    expect(lines()).toEqual([
      `0 плагин probe: главная часть подключена для ${project.path} (${path.join(data, 'plugins', 'probe', 'main.js')})`,
      `${IDLE_MS} плагин probe: главная часть остановлена — окно проекта закрыто (${project.path})`,
    ]);
    // A window opened again reads main.js anew and runs the factory again.
    open('p-load');
    void bridge.callFor('p-load', 'probe', 'git', ['status']);
    await turn();
    expect(g.made()).toBe(2);
    close('p-load');
    h.mr.dispose();
  });

  it('a factory that throws: one line, the failure answers each call until the window closes, no retry and no timer', async () => {
    const h = host();
    let made = 0;
    globalThis.__kermachPluginLife = () => {
      made++;
      throw new Error('проба: фабрика упала');
    };
    open('p-fail');
    const before = bridge.count();
    const want = { error: 'главная часть не подключилась: проба: фабрика упала' };
    expect(await bridge.callFor('p-fail', 'probe', 'x', [])).toEqual(want);
    await h.adjust(3_600_000);
    expect(await bridge.callFor('p-fail', 'probe', 'x', [])).toEqual(want);
    expect(made).toBe(1);
    // The failed instance stays, with its error, until the window closes; then nothing of it is left.
    expect(bridge.count()).toBe(before + 1);
    close('p-fail');
    expect(bridge.count()).toBe(before);
    expect(h.sleepers()).toBe(0);
    expect(logs.map((l) => l.line.split('\n')[0])).toEqual([
      'плагин probe: главная часть не подключилась: проба: фабрика упала',
    ]);
    expect(logs[0]!.line).toContain('\n    at ');
    open('p-fail');
    await bridge.callFor('p-fail', 'probe', 'x', []);
    expect(made).toBe(2);
    close('p-fail');
    h.mr.dispose();
  });

  it('stop while the thread hangs: the pending call gets STOPPED, after STOP_MS one line and the forced end, settle() ends at SETTLE_MS', async () => {
    const h = host();
    const g = gitLike();
    const { project } = open('p-hang');
    const a = bridge.callFor('p-hang', 'probe', 'git', ['fetch']);
    await turn();
    const x = g.threads[0]!;
    close('p-hang');
    expect(await a).toEqual(STOPPED);
    expect(x.posted.at(-1)).toEqual({ stop: true });
    // The exit waits for the held stop (will-quit: execWorkers().settle, beside closePollers()).
    expect(g.held.size).toBe(1);
    let settled = -1;
    void execWorkers()
      .settle(g.held)!
      .then(() => (settled = now()));
    await h.adjust(STOP_MS - 1);
    expect(x.terminated).toBe(0);
    await h.adjust(1);
    expect(x.terminated).toBe(1);
    // The children's kill never ends here (done is never released): settle() gives up at SETTLE_MS.
    await h.adjust(SETTLE_MS - STOP_MS - 1);
    expect(settled).toBe(-1);
    await h.adjust(1);
    expect(settled).toBe(SETTLE_MS);
    expect(h.sleepers()).toBe(0);
    expect(lines()).toEqual([
      `0 плагин probe: главная часть подключена для ${project.path} (${path.join(data, 'plugins', 'probe', 'main.js')})`,
      `0 плагин probe: главная часть остановлена — окно проекта закрыто (${project.path})`,
      `${STOP_MS} плагин probe: поток запуска не ответил на остановку за ${STOP_MS} мс — завершаю, его программы погашу по снимку`,
    ]);
    h.mr.dispose();
  });

  it('stop() that throws: its line, the instance is gone anyway, and the thread’s stop still runs on the clock', async () => {
    const h = host();
    const g = gitLike({ stopThrows: true });
    const { project } = open('p-throw');
    const before = bridge.count();
    const a = bridge.callFor('p-throw', 'probe', 'git', ['status']);
    await turn();
    close('p-throw');
    expect(await a).toEqual(STOPPED);
    expect(bridge.count()).toBe(before);
    g.threads[0]!.emit('message', { stopped: true });
    g.done[0]!();
    await turn();
    expect(g.held.size).toBe(0);
    expect(h.sleepers()).toBe(0);
    const first = logs.map((l) => l.line.split('\n')[0]);
    expect(first).toEqual([
      `плагин probe: главная часть подключена для ${project.path} (${path.join(data, 'plugins', 'probe', 'main.js')})`,
      'плагин probe: ошибка в stop(): Error: проба: stop упал',
      `плагин probe: главная часть остановлена — окно проекта закрыто (${project.path})`,
    ]);
    h.mr.dispose();
  });

  it('a call whose handle never answers: no bound on plugin:call, no sleeper of the bridge, pending after the window closed', async () => {
    const h = host();
    globalThis.__kermachPluginLife = () => ({ handle: () => new Promise(() => {}), stop() {} });
    open('p-never');
    let answered = false;
    void bridge.callFor('p-never', 'probe', 'x', []).then(() => (answered = true));
    await h.adjust(24 * 3_600_000);
    expect(answered).toBe(false);
    expect(h.sleepers()).toBe(0);
    close('p-never');
    await turn();
    expect(answered).toBe(false);
    h.mr.dispose();
  });

  it('a call that waits on the host’s clock answers at its time; the window closing does not cut it short', async () => {
    const h = host();
    globalThis.__kermachPluginLife = () => ({
      handle: async (_cmd, ms: number) => {
        await sleepMs(fibers('live'), ms);
        return { waited: ms };
      },
      stop() {},
    });
    open('p-wait');
    let got: unknown = null;
    void bridge.callFor('p-wait', 'probe', 'wait', [5000]).then((r) => (got = r));
    await h.adjust(2000);
    close('p-wait');
    await h.adjust(2999);
    expect(got).toBeNull();
    await h.adjust(1);
    expect(got).toEqual({ waited: 5000 });
    expect(h.sleepers()).toBe(0);
    h.mr.dispose();
  });

  it('plugin:event from a plugin’s timer reaches its window; stop() ends the timer, and no event and no sleeper is left', async () => {
    const h = host();
    globalThis.__kermachPluginLife = (ctx) => {
      let n = 0;
      let t: { cancel: () => void } | null = null;
      const tick = () => {
        ctx.send('tick', ++n);
        t = timer(fibers('live'), 1000, tick);
      };
      t = timer(fibers('live'), 1000, tick);
      return { handle: () => n, stop: () => t?.cancel() };
    };
    const { sent } = open('p-event');
    await bridge.callFor('p-event', 'probe', 'start', []);
    await h.adjust(1000);
    await h.adjust(1000);
    await h.adjust(1000);
    expect(sent).toEqual([1, 2, 3].map((n) => ['plugin:event', { id: 'probe', event: 'tick', payload: n }]));
    close('p-event');
    await turn();
    expect(h.sleepers()).toBe(0);
    await h.adjust(10_000);
    expect(sent).toHaveLength(3);
    h.mr.dispose();
  });

  it('a main part without stop(): it keeps running after its window closed, its send answers false; dispose() (the quit) ends its timers', async () => {
    const h = host();
    const said: boolean[] = [];
    globalThis.__kermachPluginLife = (ctx) => {
      const tick = () => {
        said.push(ctx.send('tick'));
        timer(fibers('live'), 1000, tick);
      };
      timer(fibers('live'), 1000, tick);
      return { handle: () => 'ok' };
    };
    const { project, sent } = open('p-nostop');
    const before = bridge.count();
    await bridge.callFor('p-nostop', 'nostop', 'start', []);
    await h.adjust(1000);
    close('p-nostop');
    // The bridge cannot stop it: the instance stays until the program exits, as in 1.1.1.
    expect(bridge.count()).toBe(before + 1);
    await h.adjust(1000);
    await h.adjust(1000);
    expect(said).toEqual([true, false, false]);
    expect(sent).toHaveLength(1);
    expect(h.sleepers()).toBe(1);
    // The quit: MainRuntime's second phase interrupts the timer; nothing fires after it.
    h.mr.dispose();
    await turn();
    await Effect.runPromise(h.clock.adjust(10_000));
    await turn();
    expect(said).toHaveLength(3);
    expect(h.sleepers()).toBe(0);
    expect(lines()).toEqual([
      `0 плагин nostop: главная часть подключена для ${project.path} (${path.join(data, 'plugins', 'nostop', 'main.js')}), без stop()`,
      `1000 плагин nostop: окно проекта закрыто — главная часть без stop(), остаётся работать до выхода программы (${project.path})`,
    ]);
  });

  it('the quit with an open window’s idle thread and a Projects-window instance: dispose() ends both timers, nothing is left', async () => {
    const h = host();
    const g = gitLike();
    open('p-quit');
    const a = bridge.callFor('p-quit', 'probe', 'git', ['status']);
    await turn();
    g.threads[0]!.answer(1);
    await a;
    // The Projects window's instance (callOutside, t1127): no project window ever closes it.
    const o = bridge.callOutside(
      'probe',
      'git',
      ['log'],
      { send: () => {}, terminals: async () => ({ tabs: [] }) },
      { dataDir: data, log },
    );
    await turn();
    g.threads[1]!.answer(1);
    expect(await o).toEqual(OK);
    expect(h.sleepers()).toBe(2);
    await h.adjust(IDLE_MS - 1);
    h.mr.dispose();
    await turn();
    expect(h.sleepers()).toBe(0);
    await Effect.runPromise(h.clock.adjust(IDLE_MS * 2));
    await turn();
    expect(g.threads.map((t) => t.terminated)).toEqual([0, 0]);
    expect(logs.filter((l) => !l.line.includes('главная часть подключена'))).toEqual([]);
    close('p-quit');
  });
});
