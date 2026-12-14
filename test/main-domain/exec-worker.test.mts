// The lifetime of the launch thread (main/exec-worker-life.ts, Migration 04 S7) on the TestClock, with a fake thread:
// the start at a request, the idle end, the restart, stop() with and without the thread's answer, the thread that ends
// by itself, and settle() of the exit. Then the built file in a bare node: the launch thread's code loads no Effect,
// and a process whose thread idles exits at once (the timers keep no process alive, as the unref'd ones of 1.1.1).
import '../unit/test-names.ts';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ManagedRuntime } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vite-plus/test';
import {
  IDLE_MS,
  makeExecLife,
  settleWithin,
  SETTLE_MS,
  STOP_MS,
  type LaunchThread,
  type RunResult,
} from '../../main/exec-worker-life.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

class FakeThread implements LaunchThread {
  readonly handlers: Record<string, ((x: any) => void)[]> = {};
  readonly posted: any[] = [];
  terminated = 0;
  refs = 0;
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  terminate() {
    this.terminated++;
    return Promise.resolve(0);
  }
  ref() {
    this.refs++;
  }
  unref() {
    this.refs--;
  }
  on(event: string, f: (x: any) => void) {
    (this.handlers[event] ??= []).push(f);
    return this;
  }
  emit(event: string, x: unknown) {
    for (const f of this.handlers[event] ?? []) f(x);
  }
  /** The answer to request n. */
  answer(id: number, out = 'ok') {
    this.emit('message', { id, err: null, stdout: out, stderr: '' });
  }
}

function setup() {
  const rt = ManagedRuntime.make(TestClock.layer());
  const lines: string[] = [];
  const threads: FakeThread[] = [];
  const held: Promise<void>[] = [];
  let release: () => void = () => {};
  const life = makeExecLife({
    log: (m) => lines.push(m),
    hold: (p) => held.push(p),
    spawn: () => {
      const thread = new FakeThread();
      threads.push(thread);
      const done = new Promise<void>((r) => (release = r));
      return { thread, take: (m: any) => !!m && typeof m === 'object' && 'kid' in m, done };
    },
    runner: rt,
  });
  const adjust = async (ms: number) => {
    await rt.runPromise(TestClock.adjust(ms));
    await turn();
  };
  return { rt, lines, threads, held, life, adjust, release: () => release() };
}

describe('the launch thread (main/exec-worker-life.ts)', () => {
  it('has the numbers of 1.1.1, and the thread file keeps the same ones', () => {
    expect({ IDLE_MS, STOP_MS, SETTLE_MS }).toEqual({ IDLE_MS: 60000, STOP_MS: 3000, SETTLE_MS: 8000 });
    // The build: the source requires main's TypeScript modules without an extension (Migration 04 S8), which only
    // dist/main/ resolves.
    const plain = createRequire(import.meta.url)('../../dist/main/exec-worker.js');
    expect({ IDLE_MS: plain.IDLE_MS, STOP_MS: plain.STOP_MS }).toEqual({ IDLE_MS, STOP_MS });
  });

  it('one thread for the requests; with none for IDLE_MS it ends, and the next request starts a new one', async () => {
    const t = setup();
    const a = t.life.run('git', ['status']);
    const b = t.life.run('git', ['log']);
    expect(t.threads).toHaveLength(1);
    const x = t.threads[0]!;
    expect(x.posted).toEqual([
      { id: 1, file: 'git', args: ['status'], opts: {} },
      { id: 2, file: 'git', args: ['log'], opts: {} },
    ]);
    x.answer(1, 'one');
    expect(await a).toEqual({ err: null, stdout: 'one', stderr: '' } satisfies RunResult);
    await t.adjust(IDLE_MS);
    expect(x.terminated).toBe(0);
    x.answer(2, 'two');
    expect(await b).toEqual({ err: null, stdout: 'two', stderr: '' });
    await t.adjust(IDLE_MS - 1);
    // A request before the end cancels the idle timer.
    const c = t.life.run('git', ['diff']);
    await t.adjust(IDLE_MS);
    expect(x.terminated).toBe(0);
    x.answer(3);
    await c;
    await t.adjust(IDLE_MS - 1);
    expect(x.terminated).toBe(0);
    await t.adjust(1);
    expect(x.terminated).toBe(1);
    expect(x.posted.some((m) => m.stop)).toBe(false);
    void t.life.run('git', ['show']);
    expect(t.threads).toHaveLength(2);
    expect(t.lines).toEqual([]);
    await t.rt.dispose();
  });

  it('stop(): pending requests get STOPPED, the thread is asked to kill its children, its answer ends it', async () => {
    const t = setup();
    const a = t.life.run('git', ['fetch']);
    const x = t.threads[0]!;
    t.life.stop();
    expect(await a).toEqual({ err: { message: 'поток запуска остановлен', code: 'STOPPED' }, stdout: '', stderr: '' });
    expect(x.posted.at(-1)).toEqual({ stop: true });
    expect(t.held).toHaveLength(1);
    x.emit('message', { stopped: true });
    expect(x.terminated).toBe(1);
    await t.adjust(STOP_MS * 2);
    expect(x.terminated).toBe(1);
    expect(t.lines).toEqual([]);
    expect(await t.life.run('git', ['status'])).toEqual({
      err: { message: 'поток запуска остановлен', code: 'STOPPED' },
      stdout: '',
      stderr: '',
    });
    expect(t.threads).toHaveLength(1);
    await t.rt.dispose();
  });

  it('stop() with no answer: after STOP_MS one line and terminate', async () => {
    const t = setup();
    void t.life.run('git', ['fetch']);
    const x = t.threads[0]!;
    t.life.stop();
    await t.adjust(STOP_MS - 1);
    expect(x.terminated).toBe(0);
    await t.adjust(1);
    expect(x.terminated).toBe(1);
    expect(t.lines).toEqual([
      'поток запуска не ответил на остановку за 3000 мс — завершаю, его программы погашу по снимку',
    ]);
    await t.rt.dispose();
  });

  it('a thread that ends by itself: one line, the waiting requests get WORKER, the next request starts another', async () => {
    const t = setup();
    const a = t.life.run('git', ['gc']);
    const x = t.threads[0]!;
    x.emit('exit', 1);
    expect(await a).toEqual({ err: { message: 'поток запуска завершился', code: 'WORKER' }, stdout: '', stderr: '' });
    expect(t.lines).toEqual(['поток запуска завершился сам, код 1; ждущих запросов 1']);
    void t.life.run('git', ['gc']);
    expect(t.threads).toHaveLength(2);
    await t.rt.dispose();
  });

  it('a thread that fails: the line with its stack, and the kill of its children is held for the exit', async () => {
    const t = setup();
    void t.life.run('git', ['gc']);
    t.threads[0]!.emit('error', { stack: 'Error: boom\n    at x' });
    expect(t.lines).toEqual(['поток запуска упал: Error: boom\n    at x']);
    expect(t.held).toHaveLength(1);
    await t.rt.dispose();
  });

  it('the output held by descendants: one line with their numbers', async () => {
    const t = setup();
    const a = t.life.run('git', ['commit']);
    t.threads[0]!.emit('message', { id: 1, err: null, stdout: '', stderr: '', swept: [11, 12] });
    expect(await a).toEqual({ err: null, stdout: '', stderr: '' });
    expect(t.lines).toEqual(['программа вышла, а вывод держали её потомки — погашены: 11, 12']);
    await t.rt.dispose();
  });

  it('settle(): null with nothing held; else the held stops, at most SETTLE_MS', async () => {
    const rt = ManagedRuntime.make(TestClock.layer());
    expect(settleWithin(new Set(), rt)).toBeNull();
    let done = false;
    const s = settleWithin(new Set([new Promise<void>(() => {})]), rt)!.then(() => (done = true));
    await rt.runPromise(TestClock.adjust(SETTLE_MS - 1));
    await turn();
    expect(done).toBe(false);
    await rt.runPromise(TestClock.adjust(1));
    await s;
    expect(done).toBe(true);
    let release: () => void = () => {};
    const quick = settleWithin(new Set([new Promise<void>((r) => (release = r))]), rt)!;
    release();
    await quick;
    await rt.dispose();
  });

  it('in a bare node: the thread file loads no Effect, and an idle thread keeps no process alive', () => {
    const script = `
      const t0 = Date.now();
      const ew = require(${JSON.stringify(path.join(ROOT, 'dist', 'main', 'exec-worker.js'))});
      const effectAtLoad = Object.keys(require.cache).some((k) => /effect-main|[\\\\/]effect[\\\\/]/.test(k));
      ew.execWorker().run(process.execPath, ['-e', 'process.stdout.write("hi")']).then((r) => {
        console.log(JSON.stringify({ effectAtLoad, out: r.stdout, err: r.err, ms: Date.now() - t0 }));
      });
      process.on('exit', () => console.log('exit ' + (Date.now() - t0)));`;
    const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 30000, windowsHide: true });
    const [first, last] = r.stdout.trim().split(/\r?\n/);
    const res = JSON.parse(first!);
    expect(res).toMatchObject({ effectAtLoad: false, out: 'hi', err: null });
    const exitMs = Number(last!.replace('exit ', ''));
    // The idle end is 60 s later: an exit within 10 s means the idle timer did not hold the process.
    expect(exitMs).toBeLessThan(10000);
    expect(r.status).toBe(0);
  });
});
