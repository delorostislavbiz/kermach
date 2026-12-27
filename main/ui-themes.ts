// The three interface themes (D-090): Termius Dark, Light and Dark.
// kermach is Light and Dark by appearance, or as the system is; termius is Termius Dark, always dark, the default: its colours are
// in renderer/theme.css and renderer/ui-kermach.css, so its look is null.
// The answer of look() has the shape { id, ui, kind, window, terminal, vars }: ui is the theme name for ui.css, and vars are the CSS
// variables that window lacks (fonts, surface, radii). renderer/next/src/shared/look.ts paints it.
// Pure functions: the light/dark look of the system is passed as a parameter.

/** The theme names. An unknown saved value is read as the default theme (settings.ts); an older theme is moved first (moved). */
export const UIS = ['kermach', 'termius'];
/** The default theme (decision t643, question 1): Termius Dark, the program's current colours. */
export const DEFAULT_UI = 'termius';
export const APPEARANCES = ['system', 'light', 'dark'];

/** The themes that went: each was a light and a dark look, so it goes on as Light and Dark with the same appearance. */
const GONE_UIS = ['studio', 'deck', 'glass'];
/** The one light scheme of the plugin "Themes". The others were dark, or are unknown. */
const LIGHT_SCHEME = 'github-light-default';
/** The scheme that was Termius Dark itself. */
const OLD_TERMIUS = 'termius-dark';

/**
 * The theme a settings.json of an older version goes on with (D-090): `was` is the name of the theme or of the scheme that went,
 * `now` the fields to put in its place. null: the window looks as before, there is nothing to move.
 * A scheme counts only as it was shown: over Termius Dark and with its plugin turned on (it was off by itself).
 * @param {any} raw settings.json as it was read
 */
export function moved(raw: any): { was: string; now: { ui: string; appearance?: string } } | null {
  if (GONE_UIS.includes(raw.ui)) return { was: raw.ui, now: { ui: 'kermach' } };
  const scheme = raw.ui !== 'kermach' && raw.plugins?.themes === true && typeof raw.theme === 'string' && raw.theme;
  if (!scheme || scheme === OLD_TERMIUS) return null;
  return { was: scheme, now: scheme === LIGHT_SCHEME ? { ui: 'kermach', appearance: 'light' } : { ui: 'termius' } };
}

const rgb = (h: string): string => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',');

/** A scheme window from a short entry: the *Rgb fields are derived from the colour. @param {Record<string, string>} w */
function win(w: { muted: string; accent: string; danger: string; [k: string]: string }) {
  return { ...w, mutedRgb: rgb(w.muted), accentRgb: rgb(w.accent), dangerRgb: rgb(w.danger) };
}

/** The layout font (t652): Segoe UI Variable on Windows 11, the system one on macOS. */
const FONT_KERMACH =
  "'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', -apple-system, BlinkMacSystemFont, system-ui, sans-serif";

/**
 * The palettes of Light and Dark (the layout, t651). ok is "working" (renderer/next/src/shared/states.ts), info is links and the site tab's "ready".
 * @param {'light' | 'dark'} mode
 */
export function palette(mode: 'light' | 'dark'): {
  window: Record<string, string>;
  terminal: Record<string, string>;
  vars: Record<string, string>;
} {
  const dark = mode === 'dark';
  return dark
    ? {
        window: win({
          bg: '#1E1E20',
          text: '#F2F2F5',
          side: '#29292C',
          title: '#1E1E20',
          tabbar: '#1E1E20',
          tabActive: '#3A3A3D',
          tabActiveFg: '#F2F2F5',
          tabInactiveFg: '#98989F',
          status: '#1E1E20',
          statusFg: '#98989F',
          line: 'rgba(255,255,255,.08)',
          hover: 'rgba(255,255,255,.08)',
          selected: 'rgba(255,255,255,.08)',
          input: '#161618',
          menu: '#2E2E31',
          viewBack: '#161618',
          raised: '#3A3A3D',
          tileHover: 'rgba(255,255,255,.10)',
          muted: '#98989F',
          faint: '#636366',
          disabled: '#48484A',
          accent: '#0A84FF',
          accentHover: '#409CFF',
          accentBg: 'rgba(10,132,255,.22)',
          onAccent: '#FFFFFF',
          button: '#0A84FF',
          buttonFg: '#FFFFFF',
          focus: '#0A84FF',
          danger: '#FF453A',
          dangerHover: '#FF6961',
          warn: '#FF9F0A',
          info: '#64D2FF',
          ok: '#32D74B',
          claude: '#0A84FF',
          codex: '#FF9F0A',
          agent: '#30C8B0',
          overlay: 'rgba(0,0,0,.45)',
          tileNeed: 'rgba(255,159,10,.14)',
          tileNeedHover: 'rgba(255,159,10,.2)',
        }),
        vars: {
          '--card': '#2A2A2D',
          '--term': '#161618',
          '--line-strong': 'rgba(255,255,255,.14)',
          '--off': 'rgba(255,255,255,.18)',
          '--knob': '#FFFFFF',
          '--tint-a': '.2',
          '--surface': '#2A2A2D',
          '--chrome': '#1E1E20',
          '--card-shadow': 'none',
        },
        terminal: term(dark, { background: '#161618', foreground: '#E5E5EA', cursor: '#0A84FF' }),
      }
    : {
        window: win({
          bg: '#F2F2F4',
          text: '#1D1D1F',
          side: '#E8E8EB',
          title: '#F2F2F4',
          tabbar: '#F2F2F4',
          tabActive: '#FFFFFF',
          tabActiveFg: '#1D1D1F',
          tabInactiveFg: '#6E6E73',
          status: '#F2F2F4',
          statusFg: '#6E6E73',
          line: 'rgba(0,0,0,.08)',
          hover: 'rgba(0,0,0,.06)',
          selected: 'rgba(0,0,0,.06)',
          input: '#FFFFFF',
          menu: '#FFFFFF',
          viewBack: '#E8E8EB',
          raised: '#E2E2E6',
          tileHover: 'rgba(0,0,0,.06)',
          muted: '#6E6E73',
          faint: '#A1A1A6',
          disabled: '#C7C7CC',
          accent: '#0A7AFF',
          accentHover: '#0060D6',
          accentBg: 'rgba(10,122,255,.12)',
          onAccent: '#FFFFFF',
          button: '#0A7AFF',
          buttonFg: '#FFFFFF',
          focus: '#0A7AFF',
          danger: '#E0352B',
          dangerHover: '#C42D24',
          warn: '#B86E00',
          info: '#0A64D6',
          ok: '#1E9E52',
          claude: '#0A7AFF',
          codex: '#E08600',
          agent: '#0E9C8C',
          overlay: 'rgba(0,0,0,.2)',
          tileNeed: 'rgba(184,110,0,.12)',
          tileNeedHover: 'rgba(184,110,0,.18)',
        }),
        vars: {
          '--card': '#FFFFFF',
          '--term': '#FFFFFF',
          '--line-strong': 'rgba(0,0,0,.14)',
          '--off': 'rgba(0,0,0,.14)',
          '--knob': '#FFFFFF',
          '--tint-a': '.14',
          '--surface': '#FFFFFF',
          '--chrome': '#F2F2F4',
          '--card-shadow': 'none',
        },
        terminal: term(dark, { background: '#FFFFFF', foreground: '#1D1D1F', cursor: '#0A7AFF' }),
      };
}

/** The xterm theme: ANSI colours for a light or a dark background. @param {boolean} dark @param {{ background: string, foreground: string, cursor: string }} o */
function term(dark: boolean, o: { background: string; foreground: string; cursor: string }) {
  const ansi = dark
    ? {
        black: '#2A2E35',
        red: '#F07171',
        green: '#4CC38A',
        yellow: '#E2A543',
        blue: '#6AA6F8',
        magenta: '#C792EA',
        cyan: '#4FC1C9',
        white: '#B8BFC9',
        brightBlack: '#5F6773',
        brightRed: '#F48C8C',
        brightGreen: '#6FD7A2',
        brightYellow: '#F0BE75',
        brightBlue: '#8DBBFA',
        brightMagenta: '#D7ADF0',
        brightCyan: '#7AD4DA',
        brightWhite: '#E6E8EB',
      }
    : {
        black: '#1A1C20',
        red: '#C93C3C',
        green: '#13795B',
        yellow: '#9A6200',
        blue: '#2F6FD6',
        magenta: '#8B44AC',
        cyan: '#0E7C86',
        white: '#8A919C',
        brightBlack: '#646B77',
        brightRed: '#B33232',
        brightGreen: '#0F6A4F',
        brightYellow: '#7E5100',
        brightBlue: '#2459B0',
        brightMagenta: '#743A90',
        brightCyan: '#0B6770',
        brightWhite: '#3A3F47',
      };
  return {
    ...ansi,
    ...o,
    cursorAccent: o.background,
    selectionBackground: dark ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.14)',
  };
}

/** The fonts and shape of Light and Dark: CSS variables for ui.css. Those of Termius Dark are in renderer/ui-kermach.css. */
const shape = (): Record<string, string> => ({
  '--font-ui': FONT_KERMACH,
  '--font-label': FONT_KERMACH,
  '--r-sm': '6px',
  '--r-md': '8px',
  '--r-lg': '10px',
});

/**
 * A theme's look for a window. null is Termius Dark: the window takes the colours of the style sheets.
 * @param {{ ui: string, appearance: string, systemDark: boolean }} o
 */
export function look(o: { ui: string; appearance: string; systemDark: boolean }) {
  if (o.ui !== 'kermach') return null;
  const mode = o.appearance === 'light' ? 'light' : o.appearance === 'dark' ? 'dark' : o.systemDark ? 'dark' : 'light';
  const p = palette(mode);
  return {
    id: `${o.ui}-${mode}`,
    ui: o.ui,
    kind: mode,
    window: p.window,
    terminal: p.terminal,
    vars: { ...shape(), ...p.vars },
    list: [],
  };
}
