// The right panel of the project window (docs/renderer-inventory.md P9, P10), from renderer/project-page.js:2021-2160 (the
// tab strip) and renderer/right-resize.js (the width).
// - The squeeze of the tab strip is a pure function (`fit`): the strip does not fit, so the padding of the tabs goes from
//   10 to 4 px, and when that is not enough the captions get an ellipsis. "More", "Expand" and "Close" are never squeezed:
//   without "Close" the panel cannot be closed. The numbers were those of `placeR`; the 10 is of the look of 1.5.2.
// - The view only puts the classes `rt-pad` (with the padding in `--rt-pad`) and `rt-ell` by the step. The widths are
//   measured with those classes taken off (`unsqueezed`), else the squeeze would feed itself. They are measured once for a
//   place and a markup (`placed`, t2130): the same key is the same model, so there is no flicker.
// - The width of the panel is the model's: the drag changes `want` by the pointer, and the end of it writes `rightWidth`
//   once. The default belongs to the look and is never written (t2143). `window.RightResize` of the plugins (`fit` of Git, `get`,
//   `set`) is `resizeSurface`: it tells the model, and `fitted` keeps the rule that a fit is dropped after a drag.
import { Schema } from 'effect';

export const PANEL_MIN = 150;
export const TAB_MIN = 400;
/** The padding of a tab not squeezed, and the least it goes to. */
export const PAD_FULL = 10;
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
  /** The width of #main without the gaps of the middle and the right panel, and the width the left panel takes (with its margins). */
  readonly mainW: number;
  readonly sideW: number;
  /** The width the plugin asked the panel to fit its content (Git, `RightResize.fit`); null none. */
  readonly fit: number | null;
  /** The person dragged the edge: a fit does not come back until the plugin clears it with `fit(null)` (right-resize.js `manual`). */
  readonly manual: boolean;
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
  manual: false,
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
export const dragStart = (r: Right, x0: number, w0: number): Right => ({
  ...r,
  drag: { x0, w0 },
  // A fit on the screen becomes the width chosen, so the panel does not jump (right-resize.js pointerdown).
  want: r.fit === null ? r.want : Math.round(w0),
  fit: null,
  manual: true,
});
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

/** A tab of the panel: the id of the row of its plugin, its caption (the row's text without counters; '' when the page names it), and whether its panel is open. */
export const PanelTab = Schema.Struct({ op: Schema.String, text: Schema.String, on: Schema.Boolean });
/** A row of "...": the other plugin rows, and the lines of the plugins of a person. */
export const MoreRow = Schema.Struct({ id: Schema.String, label: Schema.String });
/** The copy of the "N waiting" icon of the "History" row (t1117, t2113). */
export const Badge = Schema.Struct({ text: Schema.String, title: Schema.String });
export type Badge = typeof Badge.Type;
export const Rows = Schema.Struct({
  /** The panel is on the screen (#right is not hidden). */
  shown: Schema.Boolean,
  tabs: Schema.Array(PanelTab),
  more: Schema.Array(MoreRow),
  badge: Schema.NullOr(Badge),
});
export type Rows = typeof Rows.Type;
export const NO_ROWS: Rows = { shown: false, tabs: [], more: [], badge: null };
/** The rows of the four panels: the tabs, in this order. Their captions are the page's words (right-view.ts). */
export const PANEL_ROWS = ['plugin-roadmap', 'plugin-files', 'plugin-history', 'plugin-git'] as const;
/** What the mount tells the page. */
export const RightTold = Schema.Union([
  Schema.Struct({ what: Schema.Literal('rows'), rows: Rows }),
  /** The room of the window: #main without the gaps of the middle and the right panel, the left panel with its margins, and the look. */
  Schema.Struct({ what: Schema.Literal('sized'), mainW: Schema.Finite, sideW: Schema.Finite, ui: Schema.String }),
  /** The strip measured not squeezed: the room, the widths of the tabs, the rest of the width, and the key of the place and the markup. */
  Schema.Struct({
    what: Schema.Literal('placed'),
    room: Schema.Finite,
    widths: Schema.Array(Schema.Finite),
    rest: Schema.Finite,
    key: Schema.String,
  }),
  Schema.Struct({ what: Schema.Literal('dragStart'), x0: Schema.Finite, w0: Schema.Finite }),
  Schema.Struct({ what: Schema.Literal('dragMove'), x: Schema.Finite }),
  Schema.Struct({ what: Schema.Literal('dragEnd') }),
  /** A plugin called `RightResize.fit`: the width that fits its content, or null to take it back. */
  Schema.Struct({ what: Schema.Literal('fit'), px: Schema.NullOr(Schema.Finite) }),
  /** A plugin called `RightResize.set`: the width the person chose, as after a drag. */
  Schema.Struct({ what: Schema.Literal('set'), px: Schema.Finite }),
]);
export type RightTold = typeof RightTold.Type;

/** The width asked for, as `RightResize.get` tells it: the person's, else the one of the look. */
export const wantedWidth = (r: Right): number => Math.round(r.want || defaultWidth(r.ui));
/** `RightResize.fit`: the width that fits the content of the plugin, or null to take it back. Dropped after a drag until null comes. */
export const fitted = (r: Right, px: number | null): Right =>
  px === null ? { ...r, fit: null, manual: false } : r.manual ? r : { ...r, fit: Math.max(PANEL_MIN, Math.round(px)) };
/** The width the strip needs changed: the plugins hear `kermach:rtabs` (project-page.js:2078). */
export const rtabsChanged = (before: number, now: number): boolean => before !== now;
/** `window.RightResize`: what the plugins call; `tell` carries it to the model, `get` reads the width asked for. */
export const resizeSurface = (tell: (t: RightTold) => void, get: () => number) => ({
  fit: (px: number | null) => tell({ what: 'fit', px }),
  get,
  set: (px: number) => tell({ what: 'set', px }),
});

/**
 * What the page asks the mount to do with the rows of the plugins: `show` a panel, `close` all, press a `row`, press the
 * `badge`, open the `last` panel. `n` grows with each ask.
 */
export const RightAct = Schema.Struct({ n: Schema.Finite, what: Schema.String, id: Schema.String });
export type RightAct = typeof RightAct.Type;
export const NO_ACT: RightAct = { n: 0, what: '', id: '' };

/** The model of the panel as the page keeps it: Right, the rows of the plugins, "Expand", the last ask of the mount, the menu "...". */
export const RightModel = Schema.Struct({
  want: Schema.Finite,
  drag: Schema.NullOr(Schema.Struct({ x0: Schema.Finite, w0: Schema.Finite })),
  ui: Schema.String,
  mainW: Schema.Finite,
  sideW: Schema.Finite,
  fit: Schema.NullOr(Schema.Finite),
  manual: Schema.Boolean,
  placed: Schema.String,
  need: Schema.Finite,
  step: Schema.Struct({ pad: Schema.Finite, ellipsis: Schema.Boolean }),
});
export const Panel = Schema.Struct({
  right: RightModel,
  rows: Rows,
  wide: Schema.Boolean,
  act: RightAct,
  /** Where the menu "..." is open, null closed. */
  more: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
});
export type Panel = typeof Panel.Type;
export const NO_PANEL: Panel = { right: NO_RIGHT, rows: NO_ROWS, wide: false, act: NO_ACT, more: null };

/** The width the person chose, as the preferences have it (0: none), while no drag is going on. */
export const withWidth = (p: Panel, want: number): Panel =>
  p.right.drag || p.right.want === want ? p : { ...p, right: { ...p.right, want } };

/** What the mount told: the new model, and the width to write to the preferences (null: nothing). */
export const told = (p: Panel, t: RightTold): { panel: Panel; write: number | null } => {
  switch (t.what) {
    case 'rows':
      // A closed panel is not expanded (legacy paintR), and its strip is measured again when it opens (t2136).
      return {
        panel: {
          ...p,
          rows: t.rows,
          wide: t.rows.shown && p.wide,
          right: t.rows.shown ? p.right : { ...p.right, placed: '', need: 0, step: NO_SQUEEZE },
          // A menu with no item left (a plugin took its line away) closes too.
          more: t.rows.shown && t.rows.more.length ? p.more : null,
        },
        write: null,
      };
    case 'sized':
      return { panel: { ...p, right: { ...p.right, mainW: t.mainW, sideW: t.sideW, ui: t.ui } }, write: null };
    case 'placed': {
      const right = placed(p.right, t);
      return { panel: right === p.right ? p : { ...p, right }, write: null };
    }
    case 'dragStart':
      return { panel: { ...p, right: dragStart(p.right, t.x0, t.w0) }, write: null };
    case 'dragMove':
      return { panel: { ...p, right: dragMove(p.right, t.x) }, write: null };
    case 'dragEnd': {
      const e = dragEnd(p.right);
      return { panel: { ...p, right: e.right }, write: e.write };
    }
    case 'fit': {
      const right = fitted(p.right, t.px);
      return { panel: right === p.right ? p : { ...p, right }, write: null };
    }
    case 'set': {
      const want = Math.max(PANEL_MIN, Math.round(t.px));
      return { panel: { ...p, right: { ...p.right, want } }, write: want };
    }
  }
};
/** A press on the panel: the same ask with a new number, so the mount does it once. */
export const asked = (p: Panel, what: string, id = ''): Panel => ({ ...p, act: { n: p.act.n + 1, what, id } });

const FILES = 'plugin-files';
/** "Files" for a preset of the layout: whether its panel is open, and the width asked for (project-page.js:1910). */
export const filesOf = (p: Panel): { readonly open: boolean; readonly width: number } => ({
  open: p.rows.tabs.some((t) => t.op === FILES && t.on),
  width: wantedWidth(p.right),
});
/**
 * "Files" as a preset has it (project-page.js:1874 `applyFiles`): the width only when the preset opens it, and a press on
 * the row of the plugin when the panel is not as the preset says. Without the plugin nothing changes.
 */
export const withFiles = (
  p: Panel,
  files: { readonly open?: boolean; readonly width?: number } | undefined,
): { panel: Panel; write: number | null } => {
  const tab = p.rows.tabs.find((t) => t.op === FILES);
  if (!files || !tab) return { panel: p, write: null };
  const next = files.open && files.width ? told(p, { what: 'set', px: files.width }) : { panel: p, write: null };
  return typeof files.open === 'boolean' && files.open !== tab.on
    ? { ...next, panel: asked(next.panel, 'row', FILES) }
    : next;
};
