// The places of the plugins in the project window and the work that loads them (docs/renderer-design.md §6.2).
// - `PluginPlace` is the mount of #bottom, #right and #sideFoot. The view gives these elements no children and controls
//   none of the attributes the plugins change, `hidden` first: a render puts a controlled attribute back
//   (BrowserHost.test.ts:1376), and a plugin removes `hidden` itself. The mount hides the place once, when it comes.
// - `Plugins` is a mount of the page that stays with it (on #rtabs). When the project is known it loads the plugins (loader.ts) and gives their hosts
//   the window: the tabs of the page as its arguments say them, the tab on the screen, a tab a plugin opens or closes.
//   What changes the tabs goes back to the page as a message: a new tab, a closed one.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Component, Mount } from 'effect/ui';
import type { Session } from '../../../../contract/shapes.ts';
import { Bridge } from '../adapter/bridge.ts';
import { RawBridge } from '../adapter/raw.ts';
import { Tab, tabOf } from '../adapter/terminals.ts';
import { langAtom, translator } from '../shared/i18n.ts';
import { settingsAtom } from '../shared/settings.ts';
import { measureNow } from '../project/create.ts';
import type { HostPage } from './host.ts';
import { startPlugins } from './loader.ts';

/** The place is hidden when it comes; after that it is the plugins'. */
export const PluginPlace = Mount.make('PluginPlace', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    node.hidden = true;
    return Component.noop;
  }),
);

const Project = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
  color: Schema.String,
  icon: Schema.String,
});
/** A terminal of the window, as `host.terminals()` gives it. */
export const PluginTab = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  alive: Schema.Boolean,
  state: Schema.String,
});
/** What the plugins did to the tabs of the page. */
export const PluginTold = Schema.Union([
  Schema.Struct({ what: Schema.Literal('opened'), tab: Tab, focus: Schema.Boolean }),
  Schema.Struct({ what: Schema.Literal('dropped'), sid: Schema.String }),
]);
export type PluginTold = typeof PluginTold.Type;

export const Plugins = Mount.makeStream(
  'Plugins',
  {
    args: {
      project: Schema.NullOr(Project),
      terminals: Schema.Array(PluginTab),
      active: Schema.String,
      /** For the size of a tab a plugin opens: the font and colours of the page, and the first measure of the area. */
      font: Schema.Finite,
      theme: Schema.Record(Schema.String, Schema.String),
      cols: Schema.Finite,
      rows: Schema.Finite,
    },
  },
  (_root: HTMLElement, first, changes) =>
    Stream.callback<PluginTold, never, Bridge | AtomRegistry.AtomRegistry>(
      (queue: Queue.Queue<PluginTold, Cause.Done>) =>
        Effect.gen(function* () {
          const raw = yield* RawBridge;
          const registry = yield* AtomRegistry.AtomRegistry;
          let now = first;
          let loader: ReturnType<typeof startPlugins> | null = null;
          const page = (project: NonNullable<typeof first.project>): HostPage => ({
            project,
            place: (id) => document.getElementById(id) as HTMLElement,
            terminals: () => now.terminals,
            isActive: (sid) => now.active === sid,
            say: (key, text) => translator(registry.get(langAtom)).t(key, text),
            openTab: async (kind, options, focus) => {
              const size = measureNow(now.font, now.theme) ?? { cols: now.cols, rows: now.rows };
              const r = (await raw.term
                .create(kind, size.cols, size.rows, options as never)
                .catch((e: unknown) => ({ error: String(e) }))) as { error?: string; session?: typeof Session.Type };
              if (r.error || !r.session) {
                raw.log(`не открыл ${kind}: ${r.error}`);
                return r;
              }
              Queue.offerUnsafe(queue, { what: 'opened', tab: tabOf(r.session), focus });
              return r;
            },
            closeSilently: async (sid) => {
              const r = (await raw.term.close(sid)) as { ok: true } | { error: string };
              if ('error' in r) return r;
              Queue.offerUnsafe(queue, { what: 'dropped', sid });
              return r;
            },
          });
          const begin = (): void => {
            if (loader || !now.project) return;
            loader = startPlugins(
              raw,
              page(now.project),
              { document, window: window as never },
              {
                now: () => registry.get(settingsAtom),
                subscribe: (cb) => registry.subscribe(settingsAtom, cb),
              },
            );
          };
          begin();
          yield* Effect.addFinalizer(() => Effect.sync(() => loader?.dispose()));
          yield* changes.pipe(
            Stream.runForEach((next) =>
              Effect.sync(() => {
                now = next;
                begin();
                // After each change of the page, as the legacy page tells them after each render.
                loader?.told();
              }),
            ),
            Effect.forkScoped,
          );
        }),
    ),
);
