// `Dialogs.menu` and `Dialogs.rename` for the code of the plugins (renderer/dialogs.js): a plugin asks, the page draws
// its own menu or dialog (menu.ts, rename.ts) and the answer goes back to the plugin as a promise.
// - The promise never rejects: it is the id chosen, the new name, or null (Esc, a press outside, the same name, or another
//   menu or dialog took the place: the legacy `closeOpen`). A second ask closes the first one with null.
// - The page keeps one ask at a time (`now`), draws it, and tells `answer(n, value)` when it closes. An answer to an ask
//   that is not the one on the screen does nothing.
// - The items go to the menu as the page's schema has them: the keys it does not know are dropped, as the legacy menu
//   reads only those it uses.
import { Schema } from 'effect';
import { MenuEntry } from './menu.ts';

export const Ask = Schema.Union([
  Schema.Struct({
    n: Schema.Finite,
    kind: Schema.Literal('menu'),
    x: Schema.Finite,
    y: Schema.Finite,
    items: Schema.Array(MenuEntry),
  }),
  Schema.Struct({
    n: Schema.Finite,
    kind: Schema.Literal('rename'),
    value: Schema.String,
    title: Schema.optionalKey(Schema.String),
    max: Schema.optionalKey(Schema.Finite),
    icon: Schema.optionalKey(Schema.String),
    color: Schema.optionalKey(Schema.String),
  }),
]);
export type Ask = typeof Ask.Type;

type Raw = unknown;
/** A word of an item: a string or a number as it is, nothing else. */
const word = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? `${v}` : '');
/** One item as the menu reads it: a line, a label of a group, or an item with the keys it knows. */
const entryOf = (it: Raw): MenuEntry => {
  if (it === '-') return '-';
  const o = (it ?? {}) as Record<string, unknown>;
  if ('head' in o) return { head: word(o['head']) };
  return {
    id: word(o['id']),
    label: word(o['label']),
    ...(o['icon'] ? { icon: word(o['icon']) } : {}),
    ...(o['danger'] === undefined ? {} : { danger: !!o['danger'] }),
    ...(o['kbd'] ? { kbd: word(o['kbd']) } : {}),
    ...(o['disabled'] === undefined ? {} : { disabled: !!o['disabled'] }),
    ...(o['title'] ? { title: word(o['title']) } : {}),
  };
};
/** The items of a menu ask. */
export const menuItemsOf = (ask: Extract<Ask, { kind: 'menu' }>): readonly MenuEntry[] => ask.items;

export type RenameOptions = {
  readonly value: string;
  readonly title?: string;
  readonly max?: number;
  readonly icon?: string;
  readonly color?: string;
};

/** The place of the asks: one for a page. */
export const dialogHost = () => {
  let n = 0;
  let current: { readonly ask: Ask; readonly resolve: (v: string | null) => void } | null = null;
  const watchers = new Set<(ask: Ask | null) => void>();
  const tell = () => {
    for (const w of watchers) w(current?.ask ?? null);
  };
  const put = (make: (n: number) => Ask): Promise<string | null> =>
    new Promise((resolve) => {
      const before = current;
      current = { ask: make(++n), resolve };
      before?.resolve(null);
      tell();
    });
  return {
    menu: (x: number, y: number, items: readonly Raw[]) =>
      put((k) => ({ n: k, kind: 'menu', x: Number(x), y: Number(y), items: (items ?? []).map(entryOf) })),
    rename: (o: RenameOptions) =>
      put((k) => ({
        n: k,
        kind: 'rename',
        value: String(o.value ?? ''),
        ...(o.title === undefined ? {} : { title: String(o.title) }),
        ...(o.max ? { max: Number(o.max) } : {}),
        ...(o.icon ? { icon: String(o.icon) } : {}),
        ...(o.color ? { color: String(o.color) } : {}),
      })),
    /** The ask on the screen, null none. */
    now: (): Ask | null => current?.ask ?? null,
    /** The page tells how the ask `n` ended. */
    answer: (k: number, value: string | null): void => {
      if (!current || current.ask.n !== k) return;
      const { resolve } = current;
      current = null;
      resolve(value);
      tell();
    },
    /** The page listens: each new ask, and null when the ask ended. The answer takes the listener away. */
    watch: (cb: (ask: Ask | null) => void) => {
      watchers.add(cb);
      return () => void watchers.delete(cb);
    },
  };
};

/** The asks of the plugins on this page. */
export const pageDialogs = dialogHost();
