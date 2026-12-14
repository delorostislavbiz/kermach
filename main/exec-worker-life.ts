// The lifetime of the launch thread of main/exec-worker.js (Migration 04 S7, docs/main-design.md §4.3, §5): ExecWorker
// ← Log, Clock. What moved here from execWorker() and settle():
// - start: the thread is started at the first request, and again at the first request after it ended;
// - the idle end: with no requests for IDLE_MS the thread is ended (terminate, no children to kill);
// - stop(): for good; the thread is asked to kill its children, and after STOP_MS without an answer it is ended
//   (one line); the kill of what it left is held for the exit;
// - settle(): the exit (will-quit, phase 1 of MainRuntime's close) waits for the held stops, at most SETTLE_MS.
// The timers sleep on Effect's clock. The live one is `unrefClock`: its timers keep no process alive, as the unref'd
// timers of 1.1.1 did (a plugin's bare-node process, `--automation`, must exit while a thread idles). The thread
// itself, its messages and the kill of its children (watchKids) stay in main/exec-worker.js: that file is also the
// thread's code, and the thread never loads this module.
import { Clock, Duration, Effect, Fiber, Layer, ManagedRuntime } from 'effect';

/** How long the thread lives without requests. */
export const IDLE_MS = 60000;
/** How long stop() waits for the thread to kill its children before ending it with terminate(). */
export const STOP_MS = 3000;
/** How long the program's exit waits for the threads to stop and kill their children (settle). */
export const SETTLE_MS = STOP_MS + 5000;

/** A Clock whose sleeps keep no process alive (setTimeout + unref); the time is the default clock's. */
export const unrefClock: Layer.Layer<never> = Layer.effect(
  Clock.Clock,
  Effect.map(Effect.clockWith(Effect.succeed), (base) => ({
    currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
    currentTimeMillis: base.currentTimeMillis,
    currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
    currentTimeNanos: base.currentTimeNanos,
    monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: base.monotonicTimeNanos,
    sleep: (d) =>
      Effect.callback<void>((resume) => {
        const t = setTimeout(() => resume(Effect.void), Math.max(0, Duration.toMillis(d)));
        if (t.unref) t.unref();
        return Effect.sync(() => clearTimeout(t));
      }),
  })),
) as Layer.Layer<never>;

/** What runs the timers: the runtime of the module (live) or a test runtime with the TestClock. */
export interface Runner {
  readonly runFork: <A>(effect: Effect.Effect<A>) => Fiber.Fiber<A>;
}

let live: ManagedRuntime.ManagedRuntime<never, never> | null = null;
/** The live runner, made at the first timer of the process. */
export const liveRunner = (): Runner => (live ??= ManagedRuntime.make(unrefClock));

/** A timer on the runner's clock: f after ms; cancel() before that and f never runs. */
const timer = (runner: Runner, ms: number, f: () => void): { cancel: () => void } => {
  const fiber = runner.runFork(Effect.andThen(Effect.sleep(ms), Effect.sync(f)));
  return { cancel: () => void runner.runFork(Fiber.interrupt(fiber)) };
};

/** The result of a request (exec-worker.js RunResult). */
export interface RunResult {
  err: { message: string; code?: string | number; killed?: boolean; signal?: string | null } | null;
  stdout: string;
  stderr: string;
  swept?: number[];
}

/** One started thread, as exec-worker.js makes it. */
export interface LaunchThread {
  postMessage(m: unknown): void;
  terminate(): Promise<unknown>;
  ref(): void;
  unref(): void;
  on(event: 'message', f: (m: any) => void): unknown;
  on(event: 'error', f: (e: unknown) => void): unknown;
  on(event: 'exit', f: (code: number) => void): unknown;
}

export interface LifePorts {
  readonly log: (m: string) => void;
  /** Starts a thread and the watch of its children: take(m) takes their messages, done ends after their kill. */
  readonly spawn: () => { thread: LaunchThread; take: (m: unknown) => boolean; done: Promise<void> };
  /** The exit waits for this (exec-worker.js hold). */
  readonly hold: (p: Promise<void>) => void;
  readonly runner?: Runner;
}

const errStack = (e: unknown): string => String((e && typeof e === 'object' && 'stack' in e && e.stack) || e);

/** execWorker(): the same requests, answers and lines as 1.1.1. */
export function makeExecLife(o: LifePorts): {
  run: (file: string, args: string[], opts?: object) => Promise<RunResult>;
  stop: () => void;
} {
  const runner = o.runner ?? liveRunner();
  let w: LaunchThread | null = null;
  /** The current thread's children were killed after its exit. */
  let wDone: Promise<void> | null = null;
  let seq = 0;
  const wait = new Map<number, (r: RunResult) => void>();
  let idle: { cancel: () => void } | null = null;
  let stopped = false;
  const failAll = (code: string, message: string) => {
    for (const f of wait.values()) f({ err: { message, code }, stdout: '', stderr: '' });
    wait.clear();
  };
  const noIdle = () => {
    if (idle) {
      idle.cancel();
      idle = null;
    }
  };
  /** kill: kill the thread's children first (stop); with no requests (idle) there are none, so terminate at once. */
  const end = (kill = false) => {
    noIdle();
    if (!w) return;
    const x = w;
    w = null;
    if (!kill) {
      x.terminate().catch(() => {});
      return;
    }
    // The program's exit waits for this stop (settle): the thread's answer and the snapshot kill of what it left.
    if (wDone) {
      o.hold(wDone);
      wDone = null;
    }
    const t = timer(runner, STOP_MS, () => {
      o.log(`поток запуска не ответил на остановку за ${STOP_MS} мс — завершаю, его программы погашу по снимку`);
      x.terminate().catch(() => {});
    });
    x.on('message', (m: any) => {
      if (m && m.stopped) {
        t.cancel();
        x.terminate().catch(() => {});
      }
    });
    x.postMessage({ stop: true });
  };
  const start = (): LaunchThread => {
    const k = o.spawn();
    const x = k.thread;
    wDone = k.done;
    x.on('message', (m: RunResult & { id: number }) => {
      if (k.take(m) || 'stopped' in m) return;
      const f = wait.get(m.id);
      if (!f) return;
      wait.delete(m.id);
      if (m.swept && m.swept.length)
        o.log(`программа вышла, а вывод держали её потомки — погашены: ${m.swept.join(', ')}`);
      f({ err: m.err, stdout: m.stdout, stderr: m.stderr });
      if (!wait.size && w === x) {
        // With no requests the thread does not hold the program and ends after IDLE_MS.
        x.unref();
        idle = timer(runner, IDLE_MS, () => end());
      }
    });
    // A thread failure: its programs are killed by watchKids from a snapshot after the thread exits; here only a line.
    x.on('error', (e) => {
      o.log(`поток запуска упал: ${errStack(e)}`);
      o.hold(k.done);
    });
    x.on('exit', (code) => {
      if (w !== x) return;
      w = null;
      o.log(`поток запуска завершился сам, код ${code}; ждущих запросов ${wait.size}`);
      failAll('WORKER', 'поток запуска завершился');
    });
    return x;
  };
  return {
    run(file, args, opts = {}) {
      return new Promise((resolve) => {
        if (stopped) {
          resolve({ err: { message: 'поток запуска остановлен', code: 'STOPPED' }, stdout: '', stderr: '' });
          return;
        }
        noIdle();
        if (!w) w = start();
        w.ref();
        const id = ++seq;
        wait.set(id, resolve);
        w.postMessage({ id, file, args, opts });
      });
    },
    stop() {
      stopped = true;
      failAll('STOPPED', 'поток запуска остановлен');
      end(true);
    },
  };
}

/**
 * The program's exit (t463): wait for the held stops, but no longer than SETTLE_MS. Nothing held gives null, and then
 * will-quit adds no wait.
 */
export function settleWithin(
  pending: ReadonlySet<Promise<void>>,
  runner: Runner = liveRunner(),
  ms: number = SETTLE_MS,
): Promise<void> | null {
  if (!pending.size) return null;
  return new Promise<void>((resolve) => {
    const t = timer(runner, ms, resolve);
    const done = () => {
      t.cancel();
      resolve();
    };
    Promise.all(pending).then(done, done);
  });
}
