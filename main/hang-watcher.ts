// The watch of main's thread as a service of MainRuntime (Migration 04 S7, docs/main-design.md §4.3, §5): HangWatch ←
// Log, Clock. The plain part stays in main/hang-watch.js: wrapSync() (first in main.js, before the runtime and before
// Effect is loaded), the counts of the wrapped calls, the pause line, the code of the watch thread and the probe's
// pauses. What moved here is the lifetime:
// - the tick every TICK_MS: it writes the time into the beat that the watch thread reads, and measures how late it is
//   itself. A tick late by SHORT_MS or more gives «подвисание главного потока: N мс», at most once per SHORT_EVERY_MS;
//   the ticks skipped within that time are counted in the next line. A gap over LIMIT_MS gives the pause line.
// - the watch thread: started after the first tick is set up; a start that throws gives «ловушка зависания не
//   запущена: …» and the tick goes on (as in 1.1.1); a thread that fails stops the tick and gives «ловушка зависания:
//   поток упал: …».
// Both live in the app's scope, not in the pollers' one: the watch goes on during the waits of will-quit and ends with
// dispose(), the last call of quit, without a line. The lateness is measured on the wall clock (the live Clock).
import { Clock, Effect, Fiber, Scope } from 'effect';
import { watch } from './main-clock.ts';

export const TICK_MS = 200;
export const SHORT_MS = 300;
export const SHORT_EVERY_MS = 60000;
export const LIMIT_MS = 2000;

/** The wrapped calls of one tick's window (main/hang-watch.js takeWindow). */
export interface CallWindow {
  readonly calls: number;
  readonly ms: number;
  readonly max: number;
  readonly name: string;
}

/** The thread of the watch, started by the plain part. */
export interface WatchThread {
  /** The thread's messages (a profile written or not) and its failure. */
  on(event: 'message', f: (m: { hang?: string; lag: number; error?: string }) => void): unknown;
  on(event: 'error', f: (e: unknown) => void): unknown;
  terminate(): unknown;
}

/** What the watch needs from the plain part and from the process. */
export interface HangWatchPorts {
  /** The beat shared with the thread: [0] is the time of the last tick. */
  readonly beat: Float64Array;
  readonly log: (m: string) => void;
  /** The wrapped calls since the previous tick; the count is reset. */
  readonly takeWindow: () => CallWindow;
  /** The CPU time of the process, µs (process.cpuUsage). */
  readonly cpuUsage: () => { readonly user: number; readonly system: number };
  /** The line for a pause that no wrapped call explains (main/hang-watch.js pauseLine). */
  readonly pauseLine: (late: number, w: CallWindow, cpuMs: number) => void;
  /** Starts the watch thread (new Worker); may throw. */
  readonly startThread: () => WatchThread;
}

const errText = (e: unknown): string => {
  const m = e && typeof e === 'object' && 'message' in e ? (e as { message: unknown }).message : undefined;
  return String(m || e);
};

/** The state of the minute's line, between ticks. */
interface Minute {
  lastLine: number;
  skipped: number;
  skippedMax: number;
}

/** One tick: the lines of 1.1.1's setInterval callback, in its order. */
const tick = (p: HangWatchPorts, m: Minute, cpu: { at: { user: number; system: number } }) =>
  Effect.map(Clock.currentTimeMillis, (now) => {
    const late = now - p.beat[0]! - TICK_MS;
    p.beat[0] = now;
    const win = p.takeWindow();
    const c = p.cpuUsage();
    const cpuMs = Math.round((c.user - cpu.at.user + c.system - cpu.at.system) / 1000);
    cpu.at = c;
    // The gap between ticks is late + TICK_MS; the threshold is the same as the thread's (t2086).
    if (late + TICK_MS > LIMIT_MS) p.pauseLine(late, win, cpuMs);
    if (late < SHORT_MS) return;
    if (now - m.lastLine < SHORT_EVERY_MS) {
      m.skipped++;
      m.skippedMax = Math.max(m.skippedMax, late);
      return;
    }
    const more = m.skipped ? `; за прошлую минуту ещё ${m.skipped}, самое долгое ${m.skippedMax} мс` : '';
    p.log(`подвисание главного потока: ${late} мс${more}`);
    m.lastLine = now;
    m.skipped = 0;
    m.skippedMax = 0;
  });

/**
 * The watch in a scope: the tick fiber and the thread, both released with the scope (the thread terminated, no line).
 * The beat must hold the start time already, and the window must be reset (as 1.1.1 did before its setInterval).
 */
export const hangWatch = (p: HangWatchPorts): Effect.Effect<void, never, Scope.Scope> =>
  Effect.gen(function* () {
    const minute: Minute = { lastLine: -Infinity, skipped: 0, skippedMax: 0 };
    const cpu = { at: p.cpuUsage() };
    const ticks = yield* Effect.forkScoped(Effect.forever(Effect.andThen(Effect.sleep(TICK_MS), tick(p, minute, cpu))));
    // A tick that throws ends the ticks with one line (in 1.1.1 the throw of its setInterval callback reached the
    // uncaught handler). Their interruption (the thread's failure below, dispose()) writes nothing.
    watch(ticks, (text) => p.log(`ловушка зависания: тик упал: ${text}`));
    const thread = yield* Effect.sync((): WatchThread | null => {
      try {
        return p.startThread();
      } catch (e) {
        p.log(`ловушка зависания не запущена: ${errText(e)}`);
        return null;
      }
    });
    if (!thread) return;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        try {
          void thread.terminate();
        } catch {
          // the thread is gone already
        }
      }),
    );
    const services = yield* Effect.context<never>();
    thread.on('message', (m) => {
      if (m.hang)
        p.log(`ловушка зависания: главный поток не отвечал ${(m.lag / 1000).toFixed(1)} с, профиль: ${m.hang}`);
      else if (m.error) p.log(`ловушка зависания: профиль не снят: ${m.error}`);
    });
    thread.on('error', (e) => {
      // The tick stops at once, as 1.1.1's clearInterval did.
      Effect.runForkWith(services)(Fiber.interrupt(ticks));
      p.log(`ловушка зависания: поток упал: ${errText(e)}`);
    });
  });
