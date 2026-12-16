// The look of a new page (docs/renderer-inventory.md S1: t257, t506, t651, t1582), ported from renderer/theme.js: the
// colours of the theme as CSS variables on <html>, `data-ui` (the interface theme: kermach, termius, studio, deck, glass),
// `data-mode` (light or dark), `color-scheme`. `null` is Termius Dark without a scheme: theme.css gives the colours.
// test/unit/renderer-look.test.mts runs both files on every look of main and compares <html>.
// Who applies it and when: shell.ts. A component reads it through `Look` in `reads`.
import { Atom } from 'effect/reactivity';
import { UiAtom } from 'effect/ui';
import { Schema } from 'effect';
import { Look as LookSchema } from '../../../../contract/shapes.ts';

const LookOrNull = Schema.NullOr(LookSchema);
export type LookValue = typeof LookOrNull.Type;

export const lookAtom = Atom.make<LookValue>(null).pipe(Atom.keepAlive);
/** The key a component lists in `reads`; it draws again when the theme changes. */
export const Look = UiAtom.share(lookAtom, { name: 'Look', schema: LookOrNull });

/** A colour of the theme -> its CSS variable. */
export const VARS: Readonly<Record<string, string>> = {
  bg: '--bg',
  text: '--text',
  side: '--side',
  title: '--title',
  tabbar: '--tabbar',
  tabActive: '--tab-active',
  tabActiveFg: '--tab-active-fg',
  tabInactiveFg: '--tab-fg',
  status: '--status',
  statusFg: '--status-fg',
  line: '--line',
  hover: '--hover',
  selected: '--selected',
  input: '--input',
  menu: '--menu',
  viewBack: '--view-back',
  raised: '--raised',
  tileHover: '--tile-hover',
  muted: '--muted',
  mutedRgb: '--muted-rgb',
  faint: '--faint',
  disabled: '--disabled',
  accent: '--accent',
  accentRgb: '--accent-rgb',
  accentHover: '--accent-hover',
  accentBg: '--accent-bg',
  onAccent: '--on-accent',
  button: '--button',
  buttonFg: '--button-fg',
  focus: '--focus',
  danger: '--danger',
  dangerRgb: '--danger-rgb',
  dangerHover: '--danger-hover',
  warn: '--warn',
  info: '--info',
  claude: '--claude',
  codex: '--codex',
  agent: '--agent',
  overlay: '--overlay',
  tileNeed: '--tile-need',
  tileNeedHover: '--tile-need-hover',
  ok: '--ok',
};
/** When a theme has no such colour: the menu and the place around a site take the input's, a tile under the mouse the raised one. */
const FALLBACK: Readonly<Record<string, string>> = { menu: 'input', viewBack: 'input', tileHover: 'raised' };
/** "Needs an answer" without a theme (states.ts); a theme gives its `warn`. */
export const NEED = '#ECA855';
const rgb = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');

/** The interface theme: kermach, termius, studio, deck, glass (macOS). A scheme without `ui` is termius. */
export const uiOf = (look: LookValue): string => (look && look.ui) || 'termius';
export const modeOf = (look: LookValue): 'light' | 'dark' =>
  look && look.ui && look.kind === 'light' ? 'light' : 'dark';
/** A colour of the theme by its name (muted, accent…), '' without a theme. */
export const colorOf = (look: LookValue, name: string): string => (look && look.window && look.window[name]) || '';

/** The two looks with the sections, the table and the new tiles; the other themes keep the older list and header. */
export const isNewLook = (look: LookValue): boolean => ['kermach', 'termius'].includes(uiOf(look));
/**
 * A colour for an icon, which is painted with a value and not with a variable: the theme's, else what the style sheets
 * give the variable (Termius Dark has a green text, t753), else `base`.
 */
export const toneOf = (look: LookValue, name: string, base: string): string =>
  colorOf(look, name) ||
  (typeof getComputedStyle === 'function'
    ? getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()
    : '') ||
  base;

/** Writes a look on the root element; keeps what it wrote, so the next look removes what it does not set. */
export const lookWriter = (root: HTMLElement): ((look: LookValue) => void) => {
  /** The theme's own variables (fonts, surfaces, radii; t506) of the previous look. */
  let own: string[] = [];
  return (look) => {
    const st = root.style;
    const colours = look && look.window ? look.window : null;
    if (look && colours) {
      for (const [k, v] of Object.entries(VARS)) {
        const value = colours[k] || colours[FALLBACK[k] ?? ''];
        if (value) st.setProperty(v, value);
        else st.removeProperty(v);
      }
      const fg = look.terminal && look.terminal['foreground'];
      if (fg) st.setProperty('--term-fg', fg);
      else st.removeProperty('--term-fg');
      st.setProperty('--scheme', look.kind === 'light' ? 'light' : 'dark');
      root.dataset['theme'] = look.id;
    } else {
      for (const v of [...Object.values(VARS), '--term-fg', '--scheme']) st.removeProperty(v);
      delete root.dataset['theme'];
    }
    const need = (colours && colours['warn']) || NEED;
    st.setProperty('--need', need);
    st.setProperty('--need-rgb', rgb(need));
    for (const v of own) st.removeProperty(v);
    own = [];
    for (const [k, v] of Object.entries((look && look.ui && look.vars) || {})) {
      st.setProperty(k, String(v));
      own.push(k);
    }
    const mode = modeOf(look);
    root.dataset['ui'] = uiOf(look);
    root.dataset['mode'] = mode;
    st.colorScheme = mode;
  };
};
