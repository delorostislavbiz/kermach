// The xterm options of the terminals of the new project page (docs/renderer-inventory.md X1: t277, t257, t693, t1145, t448),
// ported from renderer/terminal.js (THEME, `termOptions`, `contrastOf`); the same for a tab and for measuring the area.
// test/unit/renderer-terminal-options.test.mts runs both files on every look of main.
import type { ITerminalOptions } from '@xterm/xterm';
import type { LookValue } from '../shared/look.ts';

/** The colours of the terminal as main gives them (contract/shapes.ts `Look.terminal`): an xterm theme. */
export type TermTheme = Readonly<Record<string, string>>;

/**
 * Without a theme: Termius Dark. The background is --term of its layout (#11142A, ui-kermach.css), not the window's --bg
 * #141729 (t693).
 */
export const THEME: TermTheme = {
  background: '#11142A',
  foreground: '#21B568',
  cursor: '#21B568',
  black: '#1A1D2F',
  red: '#F24E50',
  green: '#21B568',
  yellow: '#ECA855',
  blue: '#2091F6',
  magenta: '#C13282',
  cyan: '#008463',
  white: '#8D91A5',
  brightBlack: '#5E6278',
  brightRed: '#F46E70',
  brightGreen: '#41D68A',
  brightYellow: '#F0BE75',
  brightBlue: '#62B0FA',
  brightMagenta: '#D45CA0',
  brightCyan: '#20A98C',
  brightWhite: '#C9D0DC',
};

export const themeOf = (look: LookValue): TermTheme => (look && look.terminal) || THEME;

/**
 * The minimum contrast of a text against the background of its cell (t1145): 4.5 on a light terminal, 1 (xterm leaves the
 * colours alone) on a dark one. In a light palette the message bar of Claude Code (bright white on bright black) is grey on
 * grey. Light means closer to white than to black, by the background itself: a scheme from the person's folder may not say.
 */
export const contrastOf = (theme: TermTheme): number => {
  const hex = /^#([0-9a-f]{6})$/i.exec(theme['background'] || '')?.[1];
  if (!hex) return 1;
  const part = (i: number): number => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * part(0) + 0.7152 * part(2) + 0.0722 * part(4);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? 4.5 : 1;
};

/** @param fontSize in px of the page (`fontPx`) */
export const termOptions = (theme: TermTheme, fontSize: number): ITerminalOptions => ({
  // The second one has only the signs that the first lacks, such as those of Claude Code (#422, D-111).
  fontFamily: '"Kermach Mono", "Kermach Signs"',
  fontSize,
  fontWeight: 100,
  fontWeightBold: 900,
  lineHeight: 1.3,
  cursorStyle: 'bar',
  cursorBlink: true,
  scrollback: 5000,
  allowProposedApi: true,
  // The row of the cursor is reflowed too when the width changes (t448): conpty reflows its own screen and redraws nothing.
  // Without this xterm cuts the prompt of PowerShell at the edge.
  reflowCursorLine: true,
  theme,
  minimumContrastRatio: contrastOf(theme),
});

/**
 * S14, t181: the font of the terminal in px of the page. The setting is divided by the zoom of the window, otherwise 125 %
 * would enlarge the letters of the terminal too. Before the settings are read: 17, the default of main.
 */
export const fontPx = (settings: { readonly termFont: number; readonly uiZoom: number } | null): number =>
  settings ? settings.termFont / (settings.uiZoom / 100) : 17;
