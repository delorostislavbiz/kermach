// The start of a new page (docs/renderer-design.md §2.3): the body stays hidden until the root is mounted, then
// `data-ready` on <html> shows it. First the adapter's services (the bridge, the six flat clients, the EventHub) and the
// page's one AtomRegistry, then the shared layer (shared/shell.ts: the first read, the look, the language, the icons, the
// settings, the surface for the plugins), the root, `data-ready`. The screens replace the frame (frame.ts) in S5–S8. A
// failed or refused first read mounts with the defaults, as a refused sync read gives the legacy page; no journal line.
// A page whose first frame needs fonts the system loads slowly lays them out while it waits for the first read, in a
// hidden `.font-warm` of its HTML (projects.html); it goes at `data-ready`.
import { Effect, Layer, type Scope } from 'effect';
import { AtomRegistry, Reactivity } from 'effect/reactivity';
import { Bridge } from './adapter/bridge.ts';
import { ClientsLayer } from './adapter/clients.ts';
import { EventHub } from './adapter/events.ts';
import type { Page } from './first-read.ts';
import { SettingsChange } from './shared/settings.ts';
import { startShell } from './shared/shell.ts';

/** The adapter's services over a bridge: the page's (window.kermach), or the fake one of the workbench. */
export const adapterLayer = (bridge: Layer.Layer<Bridge>) =>
  Layer.mergeAll(ClientsLayer, EventHub.layer).pipe(Layer.provideMerge(Layer.mergeAll(bridge, Reactivity.layer)));

/** The services every component of the page may ask for: the adapter's, the values of the shared layer, the commands. */
export const pageLayer = (bridge: Layer.Layer<Bridge>) =>
  SettingsChange.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        adapterLayer(bridge),
        Layer.sync(AtomRegistry.AtomRegistry, () => AtomRegistry.make()),
      ),
    ),
  );

/** The services a page has when its root is mounted. */
type PageServices = Layer.Success<ReturnType<typeof pageLayer>>;

/**
 * Runs the start of the page for the life of the page, then marks the page ready. `mount` puts the page's root component
 * into #app. Each page brings its own, so the code of one (the terminal) is not in the build of the other.
 */
export const start = (
  name: Page,
  mount: (root: HTMLElement) => Effect.Effect<unknown, unknown, PageServices | Scope.Scope>,
  bridge: Layer.Layer<Bridge> = Bridge.layer,
): void => {
  const root = document.getElementById('app');
  if (!root) return;
  const App = Layer.effectDiscard(
    Effect.gen(function* () {
      yield* startShell(name);
      yield* mount(root);
      document.documentElement.setAttribute('data-ready', '');
      // The warm-up of the fonts of the page's HTML, if it has one, has done its work (answers-05-s7 §6).
      document.querySelector('.font-warm')?.remove();
    }),
  ).pipe(Layer.provide(pageLayer(bridge)));
  Effect.runFork(Layer.launch(App));
};
