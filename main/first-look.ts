// The look of a new page before its code runs (D-065, D-068): a script that the scheme answers itself
// (main/app-scheme.ts FIRST_LOOK) and both pages have in their <head>. The window is shown at `ready-to-show`, which comes
// before the page's first read; so the frame that the page has in its markup is drawn in the colours of the theme, and in
// the project window without the left panel where a person has hidden it. The page writes the same look again after its first read
// (renderer/next/src/shared/look.ts); test/unit/first-look.test.mts holds the two together on every look.
import type { LookAnswer } from './settings.ts';

type Colours = Readonly<Record<string, string | undefined>>;
type First = Pick<LookAnswer, 'id' | 'kind'> & {
  readonly ui?: string;
  readonly vars?: Readonly<Record<string, unknown>>;
  readonly window: Colours;
  readonly terminal?: Colours | null;
};

/** The variable of a colour: tabActive is --tab-active. One name is another word. */
const nameOf = (key: string): string =>
  key === 'tabInactiveFg' ? '--tab-fg' : `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
/** A colour that a theme may leave out, and the one it takes then (look.ts FALLBACK). */
const FALLBACK = { menu: 'input', viewBack: 'input', tileHover: 'raised' } as const;
const NEED = '#ECA855';

/** What the look writes on <html>: its variables, its attributes, its color-scheme. */
export function rootOf(look: First | null): { style: [string, string][]; data: Record<string, string>; mode: string } {
  const style = new Map<string, string>();
  const window = look?.window ?? {};
  for (const [k, v] of Object.entries(window)) if (v) style.set(nameOf(k), v);
  for (const [k, from] of Object.entries(FALLBACK)) {
    const v = window[k] || window[from];
    if (v) style.set(nameOf(k), v);
  }
  if (look?.window) {
    const fg = look.terminal?.['foreground'];
    if (fg) style.set('--term-fg', fg);
    style.set('--scheme', look.kind === 'light' ? 'light' : 'dark');
  }
  const need = window['warn'] || NEED;
  style.set('--need', need);
  style.set('--need-rgb', [1, 3, 5].map((i) => parseInt(need.slice(i, i + 2), 16)).join(','));
  if (look?.ui) for (const [k, v] of Object.entries(look.vars ?? {})) style.set(k, String(v));
  const mode = look?.ui && look.kind === 'light' ? 'light' : 'dark';
  return {
    style: [...style],
    data: { ...(look?.window ? { theme: look.id } : {}), ui: look?.ui || 'termius', mode },
    mode,
  };
}

/** The script. `sideOff`: the ids of the open projects whose left panel is hidden; the page has its own in the address. */
export function script(look: First | null, o: { mac: boolean; sideOff: readonly string[] }): string {
  const { style, data, mode } = rootOf(look);
  return `(() => {
  const r = document.documentElement;
  for (const [k, v] of ${JSON.stringify(style)}) r.style.setProperty(k, v);
  Object.assign(r.dataset, ${JSON.stringify(data)});
  r.style.colorScheme = ${JSON.stringify(mode)};
  r.classList.toggle('mac', ${o.mac});
  r.classList.toggle('side-off', ${JSON.stringify(o.sideOff)}.includes(new URLSearchParams(location.search).get('id')));
})();
`;
}
