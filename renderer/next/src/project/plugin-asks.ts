// The menus and dialogs the plugins ask for with `Dialogs.menu` and `Dialogs.rename` (shared/dialogs-host.ts): the window
// listens to the host, keeps the ask in its model, draws `Menu` or `Rename` for it, and tells the host how it ended.
// A new ask takes the place of the one on the screen: the old one ends with null in the host, and the page's own menus
// and dialogs close by the surface (shared/surface.ts), as the legacy `closeOpen` closed them.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command } from 'effect/ui';
import { type Ask, pageDialogs } from '../shared/dialogs-host.ts';

/** The ask on the screen now, and null when none is: from the host to the model. */
export const asks = Stream.callback<Ask | null>((queue: Queue.Queue<Ask | null, Cause.Done>) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const first = pageDialogs.now();
      if (first) Queue.offerUnsafe(queue, first);
      return pageDialogs.watch((ask) => void Queue.offerUnsafe(queue, ask));
    }),
    (off) => Effect.sync(off),
  ),
);

/** The ask number `ask` ended with `value`: the id chosen, the new name, or null. */
export class PluginAnswer extends Command.Service<PluginAnswer>()('kermach/PluginAnswer', {
  args: { ask: Schema.Finite, value: Schema.NullOr(Schema.String) },
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ ask, value }) =>
      Effect.sync(() => {
        pageDialogs.answer(ask, value);
      }),
    ),
  );
}
