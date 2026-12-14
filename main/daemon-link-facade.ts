// The plain facade of DaemonLink (Migration 04 S7, docs/main-design.md §5-§6), with the members of the old
// main/daemon-link.js — ready, ensure, current, onClient, stop — and start, the t1220 start of main.js (ensureLogged).
// The link itself is main/daemon-link-core.ts on MainRuntime (main/runtime.ts). The wire and the starter come in as a
// layer: main/daemon-link.ts gives the live ones (main/daemon-wire.ts, which loads daemon/protocol.js), the domain tests
// scripted ones, so this file loads no pipe and no daemon module.
import { Effect, Exit, Layer, Scope } from 'effect';
import {
  LinkLog,
  Stopped,
  makeDaemonLink,
  toError,
  type DaemonStarter,
  type DaemonWire,
  type LinkError,
} from './daemon-link-core.ts';
import type { DaemonClient } from './daemon-wire.ts';
import { AppScope, makeMainRuntime, type MainRuntime } from './runtime.ts';

export type { DaemonClient } from './daemon-wire.ts';

export interface Link {
  /** The first connection: the promise ctx.daemon. It rejects with the first try's error; start() may retry. */
  readonly ready: Promise<DaemonClient>;
  /** The current client; if none, a live daemon or a new one. Two calls in a row wait for one connection. */
  readonly ensure: () => Promise<DaemonClient>;
  /**
   * The start of the program (t1220): ensure, tried twice more on a hello timeout, with the journal lines «демон не
   * ответил на приветствие, жду», «демон ответил через N с», «демон не запустился: …». A second launch shares it.
   */
  readonly start: () => Promise<void>;
  /** The client if connected now, otherwise null. */
  readonly current: () => DaemonClient | null;
  /** Every new client; if already connected, the call comes at once. */
  readonly onClient: (fn: (c: DaemonClient) => void) => void;
  /** The program exits: no poll, the client closed, without the line that the link was lost. Synchronous. */
  readonly stop: () => void;
}

/**
 * @param o.runtime MainRuntime of the app process; without it the link makes a runtime of its own (disposed never:
 *   a process that makes a link without the app's runtime lives as long as the link).
 * @param o.layer the wire and the starter.
 */
export function makeLink(o: {
  readonly log: (msg: string) => void;
  readonly name: string;
  readonly runtime?: MainRuntime;
  readonly layer: Layer.Layer<DaemonWire | DaemonStarter>;
  /** The escalation of a start fiber that died (main/daemon-link-core.ts); the domain tests record it. */
  readonly fatal?: (error: unknown) => void;
  /** The test-only defect of the start fiber (main/main-clock.ts testDefect). */
  readonly defectAtStart?: boolean;
}): Link {
  const mr = o.runtime ?? makeMainRuntime({ log: o.log, dataDir: '' });
  const rt = mr.runtime;
  const link = rt.runSync(
    Effect.gen(function* () {
      const { scope } = yield* AppScope;
      return yield* makeDaemonLink({
        name: o.name,
        fork: (effect) => rt.runFork(effect),
        ...(o.fatal ? { fatal: o.fatal } : {}),
        ...(o.defectAtStart ? { defectAtStart: true } : {}),
      }).pipe(
        Effect.provideService(Scope.Scope, scope),
        Effect.provideService(LinkLog, { log: o.log }),
        Effect.provide(o.layer),
      );
    }),
  );

  /** The exit of the link as today's promise: a plain Error with today's message and code. */
  const settle = <A>(exit: Exit.Exit<A, LinkError>): A => {
    if (Exit.isSuccess(exit)) return exit.value;
    for (const r of exit.cause.reasons) if (r._tag === 'Fail') throw toError(r.error);
    // A defect of the attempt (a throw inside it): the promise rejects with that error, as 1.1.1's ensure did. The
    // runtime's own «ManagedRuntime disposed» is no Error: the program is exiting, as an interruption.
    for (const r of exit.cause.reasons) if (r._tag === 'Die' && r.defect instanceof Error) throw r.defect;
    // Interrupted: the runtime closes, the program is exiting.
    throw toError(new Stopped());
  };

  function ensure(): Promise<DaemonClient> {
    // The fast ways, as before: no hop through the runtime when the answer is known now.
    const c = link.current();
    if (c) return Promise.resolve(c as DaemonClient);
    return rt.runPromiseExit(link.ensure).then((exit) => settle(exit) as DaemonClient);
  }

  const ready = ensure();
  return {
    ready,
    ensure,
    // As the old ensureLogged: it never rejects, also when the runtime closes under it (the journal has the failure).
    start: () => rt.runPromiseExit(link.start).then(() => undefined),
    current: () => link.current() as DaemonClient | null,
    onClient: (fn) => link.onClient((c) => fn(c as DaemonClient)),
    stop: link.stop,
  };
}
