// The start of a new page (docs/renderer-design.md §2.3): the body stays hidden until the root is mounted, then
// `data-ready` on <html> shows it. S4 mounts an empty root; the first read and the screens come in their steps.
import { Effect, Layer, Schema } from 'effect';
import { BrowserHost, Html } from 'effect/ui/html';

/** An empty root, named by its page. */
const empty = (name: string) =>
  Html.component({ name, model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) => h.div.attr('data-testid', `${name.toLowerCase()}.root`),
  });

/** Mounts the page's root into #app for the life of the page, then marks the page ready. */
export const start = (name: string): void => {
  const root = document.getElementById('app');
  if (!root) return;
  const App = Layer.effectDiscard(
    Effect.gen(function* () {
      yield* BrowserHost.mountEffect(empty(name), {}, root);
      document.documentElement.setAttribute('data-ready', '');
    }),
  );
  Effect.runFork(Layer.launch(App));
};
