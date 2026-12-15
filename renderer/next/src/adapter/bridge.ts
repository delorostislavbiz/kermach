// The only reader of window.kermach in renderer/next/ (docs/answers-05-outline.md §3.4). Everything else asks the
// services of this folder. The bridge is typed from the contract (contract/bridge.ts), as the preload is.
import { Effect, Layer, Schedule, Schema } from 'effect';
import { Reactivity } from 'effect/reactivity';
import type { KermachBridge } from '../../../../contract/bridge.ts';

declare global {
  interface Window {
    readonly kermach: KermachBridge;
  }
}

/** main/sender.ts refused(): the page is not the program's. */
const REFUSED = 'вызов не из окна программы';

/** The call came from a page main does not accept (sender.allowed). */
export class Denied extends Schema.TaggedError<Denied>()('Denied', { channel: Schema.String }) {}
/** The channel answered `{ error }`, or the invoke itself failed. */
export class IpcError extends Schema.TaggedError<IpcError>()('IpcError', {
  channel: Schema.String,
  message: Schema.String,
}) {}
export const AdapterError = Schema.Union([Denied, IpcError]);

const isErrorAnswer = (u: unknown): u is { readonly error: string } =>
  typeof u === 'object' && u !== null && 'error' in u && typeof u.error === 'string';

/**
 * One invoke: the promise of the bridge, with the error inside the success union moved to the error channel (§3.4: the
 * wire keeps the 1.2.0 shape, the renderer side does the move). `retry`: only for idempotent reads, never for create,
 * close or write.
 */
export const invoke = <A>(
  channel: string,
  call: () => Promise<A | { readonly error: string }>,
  retry: boolean,
): Effect.Effect<A, Denied | IpcError> => {
  const once = Effect.tryPromise({
    try: call,
    catch: (e) => new IpcError({ channel, message: String(e) }),
  }).pipe(
    Effect.flatMap((answer) =>
      isErrorAnswer(answer)
        ? Effect.fail(
            answer.error === REFUSED ? new Denied({ channel }) : new IpcError({ channel, message: answer.error }),
          )
        : Effect.succeed(answer as A),
    ),
  );
  return retry
    ? once.pipe(
        Effect.retry({
          schedule: Schedule.spaced('100 millis'),
          times: 2,
          while: (e) => e._tag === 'IpcError',
        }),
      )
    : once;
};

/** The bridge, for the services of this folder only. */
export const bridge = (): KermachBridge => window.kermach;

/**
 * The coarse change events become Reactivity publications: `term:changed` publishes the key `term:list`, and every
 * query entry that declares it refetches. One subscription per window, removed with the layer's scope.
 */
export const ChangeEvents = Layer.effectDiscard(
  Effect.gen(function* () {
    const reactivity = yield* Reactivity.Reactivity;
    const off = bridge().term.onChanged(() => reactivity.invalidateUnsafe(['term:list']));
    yield* Effect.addFinalizer(() => Effect.sync(off));
  }),
);


/** The projects list, for the spike's check that main accepts the new projects page (`access: 'app'`). */
export const projectsCount: Effect.Effect<number, Denied | IpcError> = invoke(
  'projects:list',
  () => bridge().projects.list() as Promise<unknown>,
  true,
).pipe(Effect.map((answer) => JSON.stringify(answer).length));
