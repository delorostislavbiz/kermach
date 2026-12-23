// The "looked at" mark (docs/renderer-inventory.md P24), from renderer/project-page.js `markSeen` (:80-90) and its line of
// `render` (:851): the tab that came on the screen is told to the daemon (`term:seen`) once per change, only while the
// window has the focus; the focus of the window tells the open tab again. A page tab of a plugin is not told. The model
// of it is `looked` (tabs.ts); this mount gives it the moments and the focus of the window.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command, Mount } from 'effect/ui';
import { AdapterError } from '../adapter/errors.ts';

/** What the mount says: a redraw with another tab on the screen, or the focus of the window (`refocus`). */
export const Glance = Schema.Struct({ focused: Schema.Boolean, refocus: Schema.Boolean });
export type Glance = typeof Glance.Type;

/**
 * Says when the tab on the screen changed, with `document.hasFocus()` of that moment, as the legacy `render` asks it;
 * and the window's `focus` event, as the legacy listener of `markSeen`.
 */
export const Looked = Mount.makeStream(
  'Looked',
  { args: { active: Schema.String } },
  (el: HTMLElement, first, changes) =>
    Stream.callback<Glance>((queue: Queue.Queue<Glance, Cause.Done>) =>
      Effect.gen(function* () {
        const signal = yield* Effect.abortSignal;
        const doc = el.ownerDocument;
        const win = doc.defaultView ?? window;
        let { active } = first;
        win.addEventListener('focus', () => Queue.offerUnsafe(queue, { focused: true, refocus: true }), { signal });
        Queue.offerUnsafe(queue, { focused: doc.hasFocus(), refocus: false });
        yield* changes.pipe(
          Stream.runForEach((args) =>
            Effect.sync(() => {
              if (args.active === active) return;
              active = args.active;
              Queue.offerUnsafe(queue, { focused: doc.hasFocus(), refocus: false });
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);

/** Whether the window has the focus now: asked when an agent finishes in the tab on the screen (project-page.js:85, :2229). */
export class WindowFocused extends Command.Service<WindowFocused>()('kermach/WindowFocused', {
  success: Schema.Boolean,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(Effect.succeed(() => Effect.sync(() => document.hasFocus())));
}
