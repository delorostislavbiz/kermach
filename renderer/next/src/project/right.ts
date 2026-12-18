// The right panel of the project window (docs/renderer-inventory.md P9, P10), from renderer/project-page.js:2021-2160 (the
// tab strip) and renderer/right-resize.js (the width).
// - The squeeze of the tab strip is a pure function (`fit`): the strip does not fit, so the padding of the tabs goes from 8
//   to 4 px, and when that is not enough the captions get an ellipsis. The icons "... ⤢ x" are never squeezed: without "x"
//   the panel cannot be closed. The numbers are those of `placeR`.
// - The view only puts the classes `rt-pad` (with the padding in `--rt-pad`) and `rt-ell` by the step. The widths are
//   measured with those classes taken off (`unsqueezed`), else the squeeze would feed itself. They are measured once for a
//   place and a markup (`placed`, t2130): the same key is the same model, so there is no flicker.
// - The width of the panel is the model's: the drag changes `want` by the pointer, and the end of it writes `rightWidth`
//   once. The default belongs to the look and is never written (t2143). `RightResize.fit` of Git is request 17.
export const PANEL_MIN = 150;
export const TAB_MIN = 400;
/** The padding of a tab not squeezed, and the least it goes to. */
export const PAD_FULL = 8;
export const PAD_LEAST = 4;

/** What the squeeze does to the tabs: their padding (px) and whether the captions get an ellipsis. */
export type Squeeze = { readonly pad: number; readonly ellipsis: boolean };
export const NO_SQUEEZE: Squeeze = { pad: PAD_FULL, ellipsis: false };

/**
 * The step of the squeeze for a strip of `room` px. `widths` are the tabs not squeezed; `rest` is all the other width of
 * the strip not squeezed (the icons, the gaps, the padding of the strip itself).
 */
export const fit = (room: number, widths: readonly number[], rest: number): Squeeze => {
  const need = widths.reduce((s, w) => s + w, 0) + rest;
  if (need <= room || widths.length === 0) return NO_SQUEEZE;
  const pad = Math.max(PAD_LEAST, PAD_FULL - Math.ceil((need - room) / (2 * widths.length)));
  // Each tab has its padding on both sides: the strip is shorter by twice the difference for each of them.
  const left = need - 2 * widths.length * (PAD_FULL - pad);
  return { pad, ellipsis: left > room };
};

/** The classes the view puts for the step; they are the ones `unsqueezed` takes off. */
export const SQUEEZE_CLASSES = ['rt-pad', 'rt-ell'] as const;
type Classes = {
  classList: { add: (c: string) => void; remove: (c: string) => void; contains: (c: string) => boolean };
};
export type Strip = { readonly widths: readonly number[]; readonly rest: number };

/** The strip measured as if it were not squeezed: the classes of the squeeze come off for the reading and come back. */
export const unsqueezed = (el: Classes, read: () => Strip): Strip => {
  const had = SQUEEZE_CLASSES.filter((c) => el.classList.contains(c));
  for (const c of had) el.classList.remove(c);
  try {
    return read();
  } finally {
    for (const c of had) el.classList.add(c);
  }
};

/** The model of the panel: what the person chose, the drag, the room of the window and the step of the squeeze. */
export type Right = {
  /** The width the person chose, 0 if none. */
  readonly want: number;
  /** A drag going on: where the pointer was, and the width then. */
  readonly drag: { readonly x0: number; readonly w0: number } | null;
  readonly ui: string;
  /** The width of #main and the width the left panel takes (with its margins). */
  readonly mainW: number;
  readonly sideW: number;
  /** The width the plugin asked the panel to fit its content (Git, request 17); null none. */
  readonly fit: number | null;
  /** The key of the last measure of the strip: the place and the markup. */
  readonly placed: string;
  /** The width the strip needs not squeezed, 0 if there is no strip. */
  readonly need: number;
  readonly step: Squeeze;
};
export const NO_RIGHT: Right = {
  want: 0,
  drag: null,
  ui: '',
  mainW: 0,
  sideW: 0,
  fit: null,
  placed: '',
  need: 0,
  step: NO_SQUEEZE,
};

/** The width of the panel by the look: it is not written to the preferences. */
export const defaultWidth = (ui: string): number => (/^(kermach|termius)$/.test(ui) ? 380 : 350);
/** The widest the panel may be so that the tab keeps TAB_MIN; not below PANEL_MIN. */
export const most = (mainW: number, sideW: number): number => Math.max(PANEL_MIN, mainW - sideW - TAB_MIN);
/** The width on the screen. Before the window is measured (mainW 0) the width is not cut. */
export const shownWidth = (r: Right): number => {
  const wanted = r.fit ?? (r.want || defaultWidth(r.ui));
  return Math.round(r.mainW > 0 ? Math.min(wanted, most(r.mainW, r.sideW)) : wanted);
};

/** The strip was measured for a place and a markup (`key`). The same key is the same model. */
export const placed = (r: Right, m: { room: number; widths: readonly number[]; rest: number; key: string }): Right => {
  if (m.key === r.placed) return r;
  return {
    ...r,
    placed: m.key,
    need: Math.ceil(m.widths.reduce((s, w) => s + w, 0) + m.rest),
    step: fit(m.room, m.widths, m.rest),
  };
};

/** The pointer went down on the edge. `w0` is the width of the panel then. */
export const dragStart = (r: Right, x0: number, w0: number): Right => ({ ...r, drag: { x0, w0 }, fit: null });
/** The pointer moved: the panel is as much wider as the pointer went to the left. */
export const dragMove = (r: Right, x: number): Right =>
  r.drag
    ? {
        ...r,
        want: Math.max(PANEL_MIN, Math.min(most(r.mainW, r.sideW), r.drag.w0 + r.drag.x0 - x)),
      }
    : r;
/** The drag ended: the width to write (null when the edge was only clicked, t2143) and the model without the drag. */
export const dragEnd = (r: Right): { right: Right; write: number | null } => {
  if (!r.drag) return { right: r, write: null };
  const want = r.want ? Math.round(r.want) : 0;
  return { right: { ...r, drag: null, want }, write: want || null };
};
