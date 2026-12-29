// The places of the plugins in the project window and the work that loads them (docs/renderer-design.md §6.2).
// - `PluginPlace` is the mount of #bottom, #right and #sideFoot. The view gives these elements no children and controls
//   none of the attributes the plugins change, `hidden` first: a render puts a controlled attribute back
//   (BrowserHost.test.ts:1376), and a plugin removes `hidden` itself. The mount hides the place once, when it comes.
// - `Plugins` is a mount of the page that stays with it (on #rtabs). When the project is known it loads the plugins (loader.ts) and gives their hosts
//   the window: the tabs of the page as its arguments say them, the tab on the screen, a tab a plugin opens or closes.
//   What changes the tabs goes back to the page as a message: a new tab, a closed one, a page tab of a plugin and the items
//   of "+" (pages.ts); the page tells the mount the places of its page tabs and which item of "+" was pressed.
// - The browser's window part (browser-host.ts) also gets the agents of the strip, the recent tabs, the screen of a tab
//   and the keys of its page tabs, which come back to the page as a message.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Component, Mount } from 'effect/ui';
import type { Session } from '../../../../contract/shapes.ts';
import { Bridge } from '../adapter/bridge.ts';
import { RawBridge, type Raw } from '../adapter/raw.ts';
import { Tab, tabOf } from '../adapter/terminals.ts';
import { langAtom, translator } from '../shared/i18n.ts';
import { settingsAtom, settingsFailAtom } from '../shared/settings.ts';
import { measureNow, Part } from '../project/create.ts';
import type { HostPage } from './host.ts';
import { startPlugins } from './loader.ts';
import { makePages } from './pages.ts';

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
  claudeSessionId: Schema.optional(Schema.String),
  codexSessionId: Schema.optional(Schema.String),
});
const Words = Schema.optional(Schema.String);
/** What the plugins did to the tabs of the page and to the menu "+". */
export const PluginTold = Schema.Union([
  /** `term:create` of a plugin's tab is on its way: a list does not bring the tab (project-page.js:1617); main refused it. */
  Schema.Struct({ what: Schema.Literal('making') }),
  Schema.Struct({ what: Schema.Literal('unmade') }),
  Schema.Struct({ what: Schema.Literal('opened'), tab: Tab, focus: Schema.Boolean }),
  Schema.Struct({ what: Schema.Literal('dropped'), sid: Schema.String }),
  /** `term:close` is on its way for the tab: a list does not bring it back, its end writes no "exited" (project-page.js:1117-1119). */
  Schema.Struct({ what: Schema.Literal('closing'), sid: Schema.String }),
  /** Main refused the close: the tab stays, with the words of main. */
  Schema.Struct({ what: Schema.Literal('kept'), sid: Schema.String, text: Schema.String }),
  /** The plugin of a page tab has answered its close by Ctrl+Shift+W: the focus comes back (project-page.js:1207). */
  Schema.Struct({ what: Schema.Literal('refocus') }),
  /** A tab of the background that `kermach tab close` closed (project/cli.ts): it leaves the list of the background. */
  Schema.Struct({ what: Schema.Literal('unbackground'), sid: Schema.String }),
  /** A page tab (`host.pages.addTab`) at its place in the strip (tabs.ts `PAGE_END`: always at the end). */
  Schema.Struct({
    what: Schema.Literal('page'),
    sid: Schema.String,
    kind: Schema.String,
    title: Schema.String,
    color: Schema.String,
    icon: Schema.String,
    pos: Schema.Finite,
    look: Schema.optional(Schema.Literal(true)),
  }),
  Schema.Struct({
    what: Schema.Literal('pageSet'),
    sid: Schema.String,
    title: Words,
    url: Words,
    color: Words,
    icon: Words,
    busy: Schema.optional(Schema.Boolean),
  }),
  Schema.Struct({ what: Schema.Literal('show'), sid: Schema.String }),
  /** A page tab in view in another part of the layout was pressed, or the focus came into it (P34). */
  Schema.Struct({ what: Schema.Literal('focused'), sid: Schema.String }),
  Schema.Struct({
    what: Schema.Literal('button'),
    id: Schema.String,
    label: Schema.String,
    icon: Schema.String,
    color: Schema.String,
  }),
  Schema.Struct({ what: Schema.Literal('unbutton'), id: Schema.String }),
  /** Main refused the agent of the browser's `newAgent`: the "Error" tab (t1211); the host wrote its line. */
  Schema.Struct({ what: Schema.Literal('failed'), kind: Schema.String, text: Schema.String }),
  /** A key of a page tab of the browser (`host.tabKey`); `sid` is the tab that sent it, '' the one on the screen. */
  Schema.Struct({
    what: Schema.Literal('key'),
    kind: Schema.Literals(['close', 'recent', 'up', 'cancel', 'next', 'prev']),
    shift: Schema.Boolean,
    sid: Schema.String,
  }),
]);
export type PluginTold = typeof PluginTold.Type;

/** `host.openTab`: asks main for the tab and tells the page that it is being made, and how that ended. */
export const openFor = async (
  raw: Pick<Raw, 'log' | 'term'>,
  tell: (told: PluginTold) => void,
  size: { readonly cols: number; readonly rows: number },
  kind: string,
  options: unknown,
  focus: boolean,
) => {
  tell({ what: 'making' });
  const r = (await raw.term
    .create(kind, size.cols, size.rows, options as never)
    .catch((e: unknown) => ({ error: String(e) }))) as { error?: string; session?: typeof Session.Type };
  if (r.error || !r.session) {
    tell({ what: 'unmade' });
    raw.log(`не открыл ${kind}: ${r.error}`);
    return r;
  }
  tell({ what: 'opened', tab: tabOf(r.session), focus });
  return r;
};

/** `host.openTab`: the tab starts with the size it will have, in a layout that of the focused part (P29). */
export const openTabOf =
  (
    raw: Raw,
    told: (told: PluginTold) => void,
    now: () => {
      readonly font: number;
      readonly theme: Record<string, string>;
      readonly part: Part;
      readonly cols: number;
      readonly rows: number;
    },
  ) =>
  (kind: string, options: Readonly<Record<string, unknown>>, focus: boolean) => {
    const { font, theme, part, cols, rows } = now();
    return openFor(raw, told, measureNow(font, theme, part) ?? { cols, rows }, kind, options, focus);
  };

export const Plugins = Mount.makeStream(
  'Plugins',
  {
    args: {
      project: Schema.NullOr(Project),
      terminals: Schema.Array(PluginTab),
      active: Schema.String,
      /** The live agents that understand images, in strip order, and the tabs shown, the latest last (the browser's). */
      agents: Schema.Array(Schema.Struct({ sid: Schema.String, title: Schema.String })),
      recent: Schema.Array(Schema.String),
      /** The agent shown last, '' none. */
      agent: Schema.String,
      /** The agent of the tab on the screen, or the one that was open last (`host.openAgent()`). */
      openAgent: Schema.Struct({ kind: Schema.String, name: Schema.String }),
      /** The page tabs with their places, how many tabs the strip has, and the asks for the focus of the tab on the screen. */
      pages: Schema.Array(
        Schema.Struct({
          sid: Schema.String,
          pos: Schema.Finite,
          on: Schema.Boolean,
          focus: Schema.Boolean,
          style: Schema.Record(Schema.String, Schema.String),
        }),
      ),
      strip: Schema.Finite,
      focus: Schema.Finite,
      /** The redraws that change nothing else here and of which the watchers are told all the same (frame.ts `draws`). */
      draws: Schema.Finite,
      /** The item of a plugin in "+" pressed last, and how many presses there were. */
      pressed: Schema.Struct({ id: Schema.String, n: Schema.Finite }),
      /** The page tab whose close came last, how many there were, and whether the focus comes back after the answer. */
      closing: Schema.Struct({ sid: Schema.String, n: Schema.Finite, back: Schema.Boolean }),
      /** The colour and the icon chosen last for a page tab, and how many choices there were. */
      looking: Schema.Struct({ sid: Schema.String, color: Schema.String, icon: Schema.String, n: Schema.Finite }),
      /** For the size of a tab a plugin opens: the font and colours of the page, and the first measure of the area. */
      font: Schema.Finite,
      theme: Schema.Record(Schema.String, Schema.String),
      cols: Schema.Finite,
      rows: Schema.Finite,
      part: Part,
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
          const pages = makePages(document as never, (told) => void Queue.offerUnsafe(queue, told), {
            isActive: (sid) => now.active === sid,
            strip: () => now.strip,
          });
          const page = (project: NonNullable<typeof first.project>): HostPage => ({
            project,
            pages: pages.api,
            place: (id) => document.getElementById(id) as HTMLElement,
            terminals: () => now.terminals,
            openAgent: () => now.openAgent,
            isActive: (sid) => now.active === sid,
            tr: () => translator(registry.get(langAtom)),
            openTab: openTabOf(
              raw,
              (told) => void Queue.offerUnsafe(queue, told),
              () => now,
            ),
            closeSilently: async (sid) => {
              // The daemon does not know a page tab and would answer ok (project-page.js:1124).
              if (pages.has(sid))
                return { error: 'это вкладка-страница, а не терминал: закрывает host.pages.removeTab' };
              Queue.offerUnsafe(queue, { what: 'closing', sid });
              const r = (await raw.term.close(sid)) as { ok: true } | { error: string };
              if ('error' in r) {
                Queue.offerUnsafe(queue, { what: 'kept', sid, text: r.error });
                return r;
              }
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
                failure: (cb) => {
                  const failed = registry.get(settingsFailAtom);
                  if (failed !== null) cb(failed);
                  return registry.subscribe(settingsFailAtom, (why) => {
                    if (why !== null) cb(why);
                  });
                },
              },
              {
                agents: () => now.agents,
                recent: () => now.recent,
                agent: () => now.agent,
                active: () => now.active,
                tabKey: (kind, shift, sid) => void Queue.offerUnsafe(queue, { what: 'key', kind, shift, sid }),
                failed: (kind, text) => void Queue.offerUnsafe(queue, { what: 'failed', kind, text }),
                buffer: (sid) => {
                  const read = (window as { KermachTermBuffer?: (sid: string) => Promise<unknown> }).KermachTermBuffer;
                  return (read ? read(sid) : Promise.resolve(null)) as never;
                },
                icons: () => (window as { Icons?: unknown }).Icons,
              },
            );
          };
          begin();
          pages.seen(now.pages, now.active, now.focus);
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              loader?.dispose();
              pages.dispose();
            }),
          );
          yield* changes.pipe(
            Stream.runForEach((next) =>
              Effect.sync(() => {
                const press = next.pressed.n !== now.pressed.n && next.pressed.id;
                const shut = next.closing.n !== now.closing.n && next.closing.sid;
                const chosen = next.looking.n !== now.looking.n ? next.looking : null;
                now = next;
                begin();
                pages.seen(next.pages, next.active, next.focus);
                // Its action is the code of a plugin. What it throws is an error of the window, as in the click of the
                // legacy item (the journal names the plugin by its file), and must not end this stream for every plugin.
                if (press) queueMicrotask(() => pages.pressed(press));
                if (shut)
                  void pages.close(shut).then((answered) => {
                    if (answered && next.closing.back) Queue.offerUnsafe(queue, { what: 'refocus' });
                  });
                // After each change of the page, as the legacy page tells them after each render. A redraw that changes no
                // other argument is a change of `draws`; one that changes both is one change.
                const told = (): void => loader?.told();
                if (chosen) pages.look(chosen.sid, chosen, told);
                else told();
              }),
            ),
            Effect.forkScoped,
          );
        }),
    ),
);
