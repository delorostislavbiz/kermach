// The page surface the plugins and the built-in window parts read (docs/renderer-design.md §6.3): the names of the
// legacy page over the shared layer, put on `window` by shell.ts before the root is mounted and before any plugin.
// Here are I18n, Theme, Icons and the part of Dialogs the page draws: `menu` and `rename` (dialogs-host.ts). The rest of
// Dialogs, `onSettings` and `change`, is the loader's (plugins/loader.ts), and RightResize, KermachTermTabs and
// KermachTermClose are the project window's (project/right-mount.ts, project/cli.ts). test/unit/renderer-globals.test.mts compares the answers with the legacy files.
import type { AtomRegistry } from 'effect/reactivity';
import { langAtom, translator, type Forms, type Vars } from './i18n.ts';
import {
  acceptOwn,
  BUILTIN,
  cleanSvg,
  DEFAULT_COLOR,
  gridOf,
  ICONS,
  iconText,
  isImage,
  MAX_OWN,
  MAX_OWN_FILE,
  ownAtom,
  ownName,
  ownOf,
  PALETTE,
  safeColor,
  SVC,
  tilePNG,
  TITLES,
} from './icons.ts';
import { pageDialogs, type RenameOptions } from './dialogs-host.ts';
import { colorOf, lookAtom, modeOf, uiOf } from './look.ts';

type Registry = AtomRegistry.AtomRegistry;

/** The subscribers of a legacy `onChange`: one that throws does not stop the others. */
const subscribers = () => {
  const subs = new Set<() => void>();
  return {
    tell: (): void => {
      for (const cb of subs) {
        try {
          cb();
        } catch {
          // a plugin's own error, as on the legacy page
        }
      }
    },
    onChange: (cb: () => void) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
};

/**
 * window.I18n: the texts of the pages' own translator, for the window parts of the plugins. Their texts are English in the
 * code, so Russian is a dictionary like the others, and no dictionary is English (D-093). `lang()` is still '' for Russian:
 * the parts hand it to main, where '' is the Russian of a new board and of the scene.
 */
export const legacyI18n = (registry: Registry) => {
  const now = () => translator(registry.get(langAtom));
  const { tell, onChange } = subscribers();
  registry.subscribe(langAtom, tell);
  return {
    t: (key: string, text: string, vars?: Vars): string => now().t(key, text, vars),
    n: (key: string, count: number, forms: Forms, vars?: Vars): string => now().n(key, count, forms, vars),
    form: (count: number) => now().form(count),
    lang: (): string => {
      const { lang } = now();
      return lang === 'ru' ? '' : lang;
    },
    onChange,
  };
};

/** window.Theme. */
export const legacyTheme = (registry: Registry) => {
  const look = () => registry.get(lookAtom);
  const { tell, onChange } = subscribers();
  registry.subscribe(lookAtom, tell);
  return {
    /** The xterm theme, or null: the terminal uses its own (Termius). */
    terminal: () => look()?.terminal ?? null,
    color: (name: string) => colorOf(look(), name),
    ui: () => uiOf(look()),
    mode: () => modeOf(look()),
    id: () => look()?.id ?? '',
    onChange,
  };
};

/** window.Icons. The list of own icons is the page's; main's `tabIcons:changed` fills it (shell.ts). */
export const legacyIcons = (registry: Registry) => {
  const own = () => registry.get(ownAtom);
  const svg = (name: string, color: string = DEFAULT_COLOR, size = 18, width = 1.75): string =>
    iconText(own(), name, { color, size, width });
  return {
    SVC,
    ICONS,
    BUILTIN,
    PALETTE,
    DEFAULT_COLOR,
    MAX_OWN_FILE,
    MAX_OWN,
    get GRID() {
      return gridOf(own());
    },
    get TITLES() {
      const { say } = translator(registry.get(langAtom));
      return Object.fromEntries(Object.entries(TITLES).map(([k, text]) => [k, say(text)]));
    },
    svg,
    tilePNG: (name: string, color: string, size?: number, image?: string) => tilePNG(own(), name, color, size, image),
    isImage,
    projectArt: (p: { icon: string; image?: string }, color: string = DEFAULT_COLOR, size = 18): string => {
      if (!isImage(p.image)) return svg(p.icon, color, size);
      const icon = String(p.icon).replace(/[^\w-]/g, '');
      return `<img src="${p.image}" alt="" width="${size}" height="${size}" draggable="false" data-art-icon="${icon}" data-art-color="${safeColor(color)}" style="position:relative;flex:none;display:block;object-fit:contain;border-radius:22%">`;
    },
    cleanSvg,
    setOwn: (list: unknown): string[] => {
      const next = acceptOwn(list);
      registry.set(ownAtom, next);
      return Object.keys(next);
    },
    ownList: (): string[] => Object.keys(own()),
    ownOf: (name: string) => ownOf(own(), name),
    ownName,
  };
};

/** window.Dialogs, the part the page draws. The page keeps one ask at a time; the plugins' answers are promises that never reject. */
export const legacyDialogs = () => ({
  menu: (x: number, y: number, items: readonly unknown[]) => pageDialogs.menu(x, y, items),
  rename: (o: RenameOptions) => pageDialogs.rename(o),
});

/** Puts the surface on the page. */
export const installGlobals = (registry: Registry): void => {
  const icons = legacyIcons(registry);
  Object.assign(window, {
    I18n: legacyI18n(registry),
    Theme: legacyTheme(registry),
    Icons: icons,
    Dialogs: legacyDialogs(),
  });
  // A project picture a plugin drew as text and that cannot be read gives way to its icon (t1659). The error does not
  // bubble, so it is caught on the way down. The pages' own pictures do it themselves (icons.ts ProjectArt).
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.dataset['artIcon']) return;
      img.outerHTML = icons.svg(img.dataset['artIcon'], img.dataset['artColor'], Number(img.getAttribute('width')));
    },
    true,
  );
};
