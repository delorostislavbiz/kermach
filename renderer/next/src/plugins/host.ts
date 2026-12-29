// The host of a built-in plugin (docs/renderer-design.md §6.1, contract/plugin.ts `BuiltInHost`), from
// renderer/project-page.js `makeHost`: what one activation of the plugin gets from the window.
// - The places are the window's elements #bottom, #right and #sideFoot; the page hands them over hidden, and the plugin
//   removes `hidden` itself (places.ts).
// - `terminals()` is what the page told last (the root's mount, after each change of its tabs), `onTerminals` adds a
//   watcher of this activation; the loader calls the watchers and drops them when the plugin stops.
// - `openTab` refuses `human` and `bypass`: "no permission questions" is the person's choice only (t851). The rest goes
//   to main as the plugin gave it, and main checks each field (launch-spec.ts `checkExtra`).
// - `pages` (the page tabs and the plugin items of the menu "+") is the one of the page (pages.ts), shared by the plugins as
//   the legacy `pageApi`.
import type { BuiltInHost, WindowProject, WindowTab } from '../../../../contract/plugin.ts';
import type { Raw } from '../adapter/raw.ts';
import { makeCaps, type CapsPage } from './caps.ts';
import type { makePages } from './pages.ts';

/** What the window gives the hosts: the places, its tabs, and the ways to open and close one. */
export type HostPage = CapsPage & {
  readonly project: WindowProject;
  readonly place: (id: 'bottom' | 'right' | 'sideFoot') => object;
  readonly terminals: () => readonly WindowTab[];
  readonly openAgent: () => ReturnType<BuiltInHost['openAgent']>;
  readonly isActive: (sid: string) => boolean;
  /** `host.pages`: the page tabs and the items of "+". */
  readonly pages: ReturnType<typeof makePages>['api'];
  /** A tab the plugin opens: main's answer, `{ session }` or `{ error }`. */
  readonly openTab: (kind: string, options: Readonly<Record<string, unknown>>, focus: boolean) => Promise<unknown>;
  /** The words of the page in its language: the key, and the English text. */
  /** The translator of the page in its language now; its `t` is called with the key itself (i18n-keys.test.mts). */
  readonly tr: () => { readonly t: (key: string, text: string) => string };
};

/** One activation's own: its watchers of the tabs and its unsubscribes, both dropped when the plugin stops. */
export type Activation = {
  readonly watch: (cb: () => void) => void;
  readonly keep: (off: () => void) => () => void;
};

/** The host of plugin `id` for one activation. */
export const makeHost = (raw: Raw, page: HostPage, id: string, act: Activation): BuiltInHost => {
  const { project } = page;
  return {
    id,
    project: { id: project.id, name: project.name, path: project.path, color: project.color, icon: project.icon },
    bottom: page.place('bottom'),
    right: page.place('right'),
    side: page.place('sideFoot'),
    terminals: () => page.terminals().map((tab) => ({ ...tab })),
    onTerminals: (cb) => {
      if (typeof cb === 'function') act.watch(cb);
    },
    openAgent: () => ({ ...page.openAgent() }),
    log: (text) => raw.log(`плагин ${id}: ${text}`),
    caps: makeCaps(raw, page, act.keep),
    pages: page.pages as unknown as BuiltInHost['pages'],
    call: (cmd, ...args) => raw.plugin.call(id, cmd, ...(args as never[])),
    openTab: async (o) => {
      const tr = page.tr();
      if (!o || typeof o !== 'object')
        return { error: tr.t('page.opentabZhdalObektKind', 'openTab: expected an object { kind, ... }') };
      const { kind, focus, ...rest } = o;
      if ('human' in rest || 'bypass' in rest)
        return {
          error: tr.t(
            'page.bypassHuman',
            'Only a person can turn on “no permission prompts” mode: the “+” menu item or the project setting',
          ),
        };
      return (await page.openTab(String(kind), rest, focus !== false)) as never;
    },
    on: (event, cb) => act.keep(raw.plugin.on(id, event, cb)),
  };
};
