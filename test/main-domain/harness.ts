// The domain harness of main (Migration 04 S7, docs/main-design.md §4.4, §6.6): DaemonLink through its plain facade
// (main/daemon-link.ts create) on MainRuntime with the TestClock of Effect, a scripted DaemonWire and a recording
// DaemonStarter. No pipe, no process and no file is touched.
// Each connection is an outcome on the test clock, decided by the script from the pipe, the number of the connection and
// the time: no listener, a hello answer after N ms, no answer at all, a close during hello, a refusal.
// The first import, as every test entry: the names of a test pipe and data folder (the guard, test/guard.cjs).
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import { makeLink, type Link } from '../../main/daemon-link-facade.ts';
import {
  DaemonStarter,
  DaemonWire,
  NoDaemonFile,
  type HelloFailure,
  type HelloReply,
  type Opened,
} from '../../main/daemon-link-core.ts';
import { makeMainRuntime, type MainRuntime } from '../../main/runtime.ts';

export const PIPE = 'mem:/pipe';

/** What a connection meets. */
export type Outcome =
  | { readonly kind: 'none' }
  | { readonly kind: 'hello'; readonly after?: number; readonly pid?: number }
  | { readonly kind: 'silent' }
  | { readonly kind: 'closed'; readonly after?: number }
  | { readonly kind: 'refuse'; readonly reply: Record<string, unknown>; readonly after?: number };

/** One connection the link made: when, and what became of its socket. */
export interface Conn {
  readonly n: number;
  readonly at: number;
  readonly pipe: string;
  readonly outcome: Outcome['kind'];
  readonly key: string[];
  ended: boolean;
  destroyed: boolean;
  /** The client of this connection, when it said hello. */
  readonly client: FakeClient;
}

export class FakeClient extends EventEmitter {
  daemonPid = 0;
  hooksSettings = '';
  codexHookArgs: string[] = [];
  spawnedVia = '';
  closed = false;
  constructor(readonly n: number) {
    super();
  }
  close(): void {
    this.closed = true;
  }
  /** The daemon closes the channel. */
  lose(): void {
    this.emit('close');
  }
}

export interface World {
  readonly link: Link;
  readonly mr: MainRuntime;
  /** Log lines, each with the test clock's time in ms. */
  readonly logs: { at: number; line: string }[];
  readonly lines: () => string[];
  readonly conns: Conn[];
  /** Every connection try, with its time: also the ones nobody listened to. */
  readonly opens: { at: number; pipe: string }[];
  /** The times of the daemon starts. */
  readonly spawns: number[];
  readonly now: () => number;
  /** Moves the test clock sleeper by sleeper; what woke runs before the clock moves on. */
  readonly tick: (ms: number) => Promise<void>;
  readonly settle: () => Promise<void>;
  /** The next starts throw this (no daemon file). */
  noDaemonFile: string | null;
  readonly dispose: () => Promise<void>;
}

const turn = (): Promise<void> => new Promise((r) => setImmediate(r));

/** script: what the n-th connection try (from 1) to `pipe` at time `at` meets. */
export function world(
  script: (c: { n: number; pipe: string; at: number }) => Outcome,
  o: {
    pipes?: string[];
    noDaemonFile?: string;
    /** The client of this connection throws when the link takes it (a defect inside the fiber that takes it). */
    throwOnTake?: number;
    /** The escalation of a failed start (main/main-clock.ts raise in the app): recorded here, not thrown. */
    fatal?: (e: unknown) => void;
    /** The test-only defect at the start of the link's start fiber. */
    defectAtStart?: boolean;
  } = {},
): World {
  const logs: { at: number; line: string }[] = [];
  const conns: Conn[] = [];
  const opens: { at: number; pipe: string }[] = [];
  const spawns: number[] = [];
  const w = { noDaemonFile: (o.noDaemonFile ?? null) as string | null };
  const clockNow = Effect.flatMap(TestClock.testClockWith(Effect.succeed), (c) =>
    Effect.sync(() => c.stateUnsafe().timestamp),
  );

  const wire = Layer.succeed(DaemonWire, {
    pipes: o.pipes ?? [PIPE],
    readKey: () => 'k',
    open: (pipe) =>
      Effect.gen(function* () {
        const at = yield* clockNow;
        opens.push({ at, pipe });
        const n = opens.length;
        const outcome = script({ n, pipe, at });
        if (outcome.kind === 'none') return null;
        const client = new FakeClient(n);
        if (o.throwOnTake === n)
          client.setMaxListeners = () => {
            throw new Error(`проба: клиент ${n} сломан`);
          };
        const conn: Conn = { n, at, pipe, outcome: outcome.kind, key: [], ended: false, destroyed: false, client };
        conns.push(conn);
        const after = 'after' in outcome ? (outcome.after ?? 0) : 0;
        const opened: Opened = {
          client,
          hello: (fields): Effect.Effect<HelloReply, HelloFailure> => {
            conn.key.push(fields.key);
            if (outcome.kind === 'silent') return Effect.never;
            const wait = after > 0 ? Effect.sleep(after) : Effect.void;
            if (outcome.kind === 'hello')
              return Effect.as(wait, { pid: outcome.pid ?? 4000 + n, hooksSettings: 'mem:/hooks.json' });
            if (outcome.kind === 'closed') return Effect.andThen(wait, Effect.fail({ _tag: 'closed' as const }));
            return Effect.andThen(wait, Effect.fail({ _tag: 'reply' as const, reply: outcome.reply }));
          },
          close: () => {
            conn.ended = true;
            client.close();
          },
          destroy: () => {
            conn.destroyed = true;
          },
        };
        return opened;
      }),
  });
  const starter = Layer.succeed(DaemonStarter, {
    spawn: Effect.gen(function* () {
      spawns.push(yield* clockNow);
      if (w.noDaemonFile) return yield* new NoDaemonFile({ text: w.noDaemonFile });
      return 'rundll32';
    }),
  });

  const mr = makeMainRuntime({
    log: () => {},
    dataDir: 'mem:/data',
    extra: TestClock.layer(),
  });
  const rt = mr.runtime;
  const clock = rt.runSync(TestClock.testClockWith(Effect.succeed));
  const readNow = (): number => clock.stateUnsafe().timestamp;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await turn();
  };
  const link = makeLink({
    log: (line) => logs.push({ at: readNow(), line }),
    name: 'main 1',
    runtime: mr as MainRuntime,
    layer: Layer.merge(wire, starter),
    ...(o.fatal ? { fatal: o.fatal } : {}),
    ...(o.defectAtStart ? { defectAtStart: true } : {}),
  });
  // main.js does the same: the journal has the failure (start), the promise is read by whoever needs it.
  link.ready.catch(() => {});

  return Object.assign(w, {
    link,
    mr: mr as MainRuntime,
    logs,
    lines: () => logs.map((l) => `${l.at} ${l.line}`),
    conns,
    opens,
    spawns,
    now: readNow,
    settle,
    tick: async (ms: number) => {
      const target = clock.stateUnsafe().timestamp + ms;
      for (;;) {
        await settle();
        const { timestamp, sleeps } = clock.stateUnsafe();
        const due = sleeps.map(([at]) => at).find((at) => at > timestamp && at <= target);
        const next = due === undefined ? target : due;
        await rt.runPromise(TestClock.setTime(next));
        if (next >= target) break;
      }
      await settle();
    },
    dispose: async () => {
      link.stop();
      mr.dispose();
      await settle();
    },
  });
}
