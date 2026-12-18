// The capabilities of the built-in plugins (docs/main-design.md §8.1, docs/renderer-design.md §6.1), from
// renderer/project-page.js `makeCaps`: each a thin function over today's member of window.kermach, with today's answer.
// - `keep` collects the unsubscribes of one activation of the plugin, so that its stop removes them; the caps of
//   `kermachPluginCore` live as long as the page and keep nothing.
// - `tabs.closeSilently` closes with no question, and the tab leaves the strip (t705): the page does that part.
import type { Caps } from '../../../../contract/plugin.ts';
import type { Raw } from '../adapter/raw.ts';

/** What the caps need of the page besides the bridge. */
export type CapsPage = {
  readonly closeSilently: (sid: string) => Promise<{ readonly ok: true } | { readonly error: string }>;
};

/** The caps of plugin `id`. The arguments are the plugin's, so they are passed on as they came. */
export const makeCaps = (raw: Raw, page: CapsPage, keep: (off: () => void) => () => void): Caps => {
  const loose = (fn: unknown) => fn as (...args: readonly unknown[]) => never;
  return {
    links: {
      open: (target, from) => loose(raw.openLink)(target, from),
      has: (target) => loose(raw.linkHas)(target),
    },
    settings: {
      get: () => raw.settings.get(),
      set: (patch) => loose(raw.settings.set)(patch),
      onChanged: (cb) => keep(loose(raw.settings.onChanged)(cb)),
    },
    clipboard: {
      write: (text) => loose(raw.clipWrite)(text),
    },
    projects: {
      list: () => raw.projects.list(),
      open: (id) => loose(raw.projects.open)(id),
      copy: (id) => loose(raw.projects.copy)(id),
      removeCopy: (id, force) => loose(raw.projects.removeCopy)(id, force),
      update: (id, look) => loose(raw.projects.update)(id, look),
    },
    tabs: {
      closeSilently: (sid) => page.closeSilently(sid),
    },
    agents: {
      list: () => loose(raw.agents.list)(),
    },
    // Since S6 the preload's project.onChanged, win.onBlur and win.onFocus return the real unsubscribe.
    project: {
      info: () => raw.project.info(),
      onChanged: (cb) => keep(loose(raw.project.onChanged)(cb)),
    },
    window: {
      onBlur: (cb) => keep(loose(raw.win.onBlur)(cb)),
      onFocus: (cb) => keep(loose(raw.win.onFocus)(cb)),
    },
  };
};
