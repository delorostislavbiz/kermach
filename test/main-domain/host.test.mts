// The services of main's plain facades on MainRuntime (Migration 04 S7, the rest; main/main-clock.ts serviceOf,
// main/runtime.ts): with a host (the app process) a facade's service is MainRuntime's, and its timers are fibers of
// MainRuntime on its Clock (here the TestClock); dispose() interrupts them. Without a host the same layer runs on the
// module runner of main-clock.ts.
import '../unit/test-names.ts';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { ExecWorkers, execWorkers, IDLE_MS, type LaunchThread } from '../../main/exec-worker-life.ts';
import { Fibers, liveRunner, useHost } from '../../main/main-clock.ts';
import { makeMainRuntime } from '../../main/runtime.ts';
import { TelegramPoll, telegramPoll } from '../../main/telegram-poll.ts';
import { BUSY_WAIT_MS, Worktrees, worktrees } from '../../main/worktree-retry.ts';

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

class FakeThread implements LaunchThread {
  readonly handlers: Record<string, ((x: any) => void)[]> = {};
  terminated = 0;
  postMessage() {}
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
}

const ports = (threads: FakeThread[]) => ({
  log: () => {},
  hold: () => {},
  spawn: () => {
    const thread = new FakeThread();
    threads.push(thread);
    return { thread, take: () => false, done: Promise.resolve() };
  },
});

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

describe('the facades on MainRuntime (main/main-clock.ts serviceOf)', () => {
  it('with a host the service is MainRuntime’s, and its idle timer runs on MainRuntime’s clock', async () => {
    const { mr, adjust } = host();
    expect(execWorkers()).toBe(mr.service(ExecWorkers));
    const threads: FakeThread[] = [];
    const life = execWorkers().make(ports(threads));
    const a = life.run('git', ['status']);
    threads[0]!.emit('message', { id: 1, err: null, stdout: 'ok', stderr: '' });
    await a;
    // The TestClock of MainRuntime decides: no real time passes.
    await adjust(IDLE_MS - 1);
    expect(threads[0]!.terminated).toBe(0);
    await adjust(1);
    expect(threads[0]!.terminated).toBe(1);
    mr.dispose();
  });

  it('dispose() interrupts the fibers of the facades: a pending idle timer never fires', async () => {
    const { mr } = host();
    const threads: FakeThread[] = [];
    const life = execWorkers().make(ports(threads));
    const a = life.run('git', ['status']);
    threads[0]!.emit('message', { id: 1, err: null, stdout: 'ok', stderr: '' });
    await a;
    const clock = mr.runtime.runSync(TestClock.testClockWith(Effect.succeed));
    mr.dispose();
    await turn();
    // After dispose the service is not there: a facade falls back to the module runner.
    expect(mr.service(ExecWorkers)).toBeNull();
    await Effect.runPromise(clock.adjust(IDLE_MS * 2));
    await turn();
    expect(threads[0]!.terminated).toBe(0);
  });

  it('dispose() interrupts a running fiber of the Fibers runner, and a fiber asked for after it never runs', async () => {
    const { mr } = host();
    const runner = mr.service(Fibers)!;
    let interrupted = 0;
    let ran = 0;
    runner.runFork(Effect.onInterrupt(Effect.never, () => Effect.sync(() => interrupted++)));
    await turn();
    mr.dispose();
    await turn();
    await turn();
    expect(interrupted).toBe(1);
    runner.runFork(Effect.sync(() => ran++));
    await turn();
    expect(ran).toBe(0);
  });

  it('without a host the service is built once on the module runner', () => {
    const a = execWorkers();
    expect(execWorkers()).toBe(a);
    const { mr } = host();
    expect(execWorkers()).not.toBe(a);
    useHost(null);
    expect(execWorkers()).toBe(a);
    mr.dispose();
    expect(liveRunner()).toBeTruthy();
  });

  it('settle() of the exit runs on MainRuntime: nothing held gives null, a held stop is waited for', async () => {
    host();
    expect(execWorkers().settle(new Set())).toBeNull();
    let release: () => void = () => {};
    const p = new Promise<void>((r) => (release = r));
    let done = false;
    void execWorkers()
      .settle(new Set([p]))!
      .then(() => (done = true));
    await turn();
    expect(done).toBe(false);
    release();
    await turn();
    await turn();
    expect(done).toBe(true);
  });

  it('the busy-folder retry of worktree.js waits on MainRuntime’s clock', async () => {
    const { mr, adjust } = host();
    expect(worktrees()).toBe(mr.service(Worktrees));
    let tries = 0;
    let out: unknown = 'pending';
    void worktrees()
      .retryBusy(() => {
        tries++;
        if (tries < 3) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      })
      .then((r) => (out = r));
    await turn();
    expect(tries).toBe(1);
    await adjust(BUSY_WAIT_MS);
    expect(tries).toBe(2);
    await adjust(BUSY_WAIT_MS);
    await turn();
    expect(tries).toBe(3);
    expect(out).toBeNull();
    mr.dispose();
  });

  it('the Telegram poll loop runs its timer on MainRuntime’s clock', async () => {
    const { mr, adjust } = host();
    expect(telegramPoll()).toBe(mr.service(TelegramPoll));
    let passes = 0;
    let wait = true;
    const loop = telegramPoll().makePollLoop({
      can: () => wait,
      poll: async () => {
        passes++;
        wait = false;
      },
      pollMs: () => 5000,
    });
    loop.kick();
    await adjust(4999);
    expect(passes).toBe(0);
    await adjust(1);
    expect(passes).toBe(1);
    await adjust(50000);
    expect(passes).toBe(1);
    mr.dispose();
  });
});
