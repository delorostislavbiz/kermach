// The start of a new page (docs/renderer-design.md §2.3): the body stays hidden until the root is mounted, then
// `data-ready` on <html> shows it. In S4: the first read (settings:first), the one-time import of the preferences, the
// adapter's services (the bridge, the six flat clients, the EventHub), an empty root, then `data-ready`. The look, the
// dictionary, the own icons and the page surface come with the screens (S5–S8). A failed or refused first read mounts
// with the defaults, as a refused sync read gives the legacy page; no journal line.
import { Effect, Layer, Schema } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { BrowserHost, Html } from 'effect/ui/html';
import { Bridge } from './adapter/bridge.ts';
import { call } from './adapter/call.ts';
import { ClientsLayer } from './adapter/clients.ts';
import { EventHub } from './adapter/events.ts';
import { importPrefs } from './adapter/prefs-import.ts';

/** An empty root, named by its page. */
const empty = (name: string) =>
  Html.component({ name, model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) => h.div.attr('data-testid', `${name.toLowerCase()}.root`),
  });

/** The first read and the import; `null` when the first read fails. */
const firstRead = Effect.gen(function* () {
  const bridge = yield* Bridge;
  const first = yield* call(bridge, 'settings:first', []);
  // A failed import keeps the first read's preferences; the next start tries again.
  const prefs = first.prefs
    ? yield* importPrefs(bridge, first.prefs).pipe(Effect.orElseSucceed(() => first.prefs))
    : undefined;
  return { ...first, ...(prefs ? { prefs } : {}) };
}).pipe(Effect.orElseSucceed(() => null));

/** The adapter's services over the page's bridge. */
export const AdapterLayer = Layer.mergeAll(ClientsLayer, EventHub.layer).pipe(
  Layer.provideMerge(Layer.mergeAll(Bridge.layer, Reactivity.layer)),
);

/** Runs the start of the page for the life of the page, then marks the page ready. */
export const start = (name: string): void => {
  const root = document.getElementById('app');
  if (!root) return;
  const App = Layer.effectDiscard(
    Effect.gen(function* () {
      yield* firstRead;
      yield* BrowserHost.mountEffect(empty(name), {}, root);
      document.documentElement.setAttribute('data-ready', '');
    }),
  ).pipe(Layer.provide(AdapterLayer));
  Effect.runFork(Layer.launch(App));
};
