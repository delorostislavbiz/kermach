// The layouts of the project window (docs/renderer-inventory.md P34, P35 and the part of P19 that is inside a part), from
// renderer/layout.js (the geometry: the parts and the dividers) and renderer/project-page.js (`place`, `setLayout`,
// `focusPart`, `dropInPart`, `keyOf`, `findKey`, `restoreStep`, `layoutData` and the close of a tab inside a part): the
// middle of the window is split into parts, each with its own tab. Everything here is a function of values: the page keeps
// the value and draws it (the panes are never moved, only given a place).
// Not here: the dividers and the menu as drawn, and the page tabs at their places in the strip (layout-view.ts).
export type Kind = 'one' | 'cols2' | 'cols3' | 'one2' | 'grid4';

/** Number of parts in a layout. `one` is the single-part layout, as before the layouts. */
export const COUNT: Readonly<Record<string, number>> = { one: 1, cols2: 2, cols3: 3, one2: 3, grid4: 4 };
/** Default fractions: part borders measured from the left (top) edge of the area, 0...1. */
export const FR: Readonly<Record<string, readonly number[]>> = {
  one: [],
  cols2: [0.5],
  cols3: [1 / 3, 2 / 3],
  one2: [0.6, 0.5],
  grid4: [0.5, 0.5],
};
export const MIN = 0.15;
export const MAX = 0.85;

/** Fractions from a file or a preset: a wrong count or a value out of range gives the defaults of the layout. */
export const cleanFr = (kind: string, fr: unknown): number[] => {
  const def = FR[kind] ?? [];
  if (!Array.isArray(fr) || fr.length !== def.length || !fr.every((v) => typeof v === 'number' && v >= MIN && v <= MAX))
    return [...def];
  const list = fr as number[];
  // Tolerance: 0.7 - 0.55 in floating point is below 0.15, and that is a result of dragging itself (t398).
  if (kind === 'cols3' && (list[1] ?? 0) - (list[0] ?? 0) < MIN - 1e-6) return [...def];
  return list.map((v) => Math.round(v * 1e4) / 1e4);
};

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
/** The part rectangles as fractions of the area, in the order of the parts. "1 + 2" is one big part on the left and two on the right. */
export const rects = (kind: string, fr: readonly number[]): Rect[] => {
  const a = fr[0] ?? 0;
  const b = fr[1] ?? 0;
  if (kind === 'cols2')
    return [
      { x: 0, y: 0, w: a, h: 1 },
      { x: a, y: 0, w: 1 - a, h: 1 },
    ];
  if (kind === 'cols3')
    return [
      { x: 0, y: 0, w: a, h: 1 },
      { x: a, y: 0, w: b - a, h: 1 },
      { x: b, y: 0, w: 1 - b, h: 1 },
    ];
  if (kind === 'one2')
    return [
      { x: 0, y: 0, w: a, h: 1 },
      { x: a, y: 0, w: 1 - a, h: b },
      { x: a, y: b, w: 1 - a, h: 1 - b },
    ];
  if (kind === 'grid4')
    return [
      { x: 0, y: 0, w: a, h: b },
      { x: a, y: 0, w: 1 - a, h: b },
      { x: 0, y: b, w: a, h: 1 - b },
      { x: a, y: b, w: 1 - a, h: 1 - b },
    ];
  return [{ x: 0, y: 0, w: 1, h: 1 }];
};

export interface Line {
  /** The index of the fraction the line moves. */
  readonly i: number;
  /** `v` is a vertical line (dragged left-right), `h` a horizontal one. */
  readonly dir: 'v' | 'h';
  readonly at: number;
  /** Where the line spans across, as fractions. */
  readonly from: number;
  readonly to: number;
}
/** The dividers of a layout. */
export const lines = (kind: string, fr: readonly number[]): Line[] => {
  const a = fr[0] ?? 0;
  const b = fr[1] ?? 0;
  if (kind === 'cols2') return [{ i: 0, dir: 'v', at: a, from: 0, to: 1 }];
  if (kind === 'cols3')
    return [
      { i: 0, dir: 'v', at: a, from: 0, to: 1 },
      { i: 1, dir: 'v', at: b, from: 0, to: 1 },
    ];
  if (kind === 'one2')
    return [
      { i: 0, dir: 'v', at: a, from: 0, to: 1 },
      { i: 1, dir: 'h', at: b, from: a, to: 1 },
    ];
  if (kind === 'grid4')
    return [
      { i: 0, dir: 'v', at: a, from: 0, to: 1 },
      { i: 1, dir: 'h', at: b, from: 0, to: 1 },
    ];
  return [];
};

/** A new fraction `i` kept within the limits; in "3 columns" the middle part is also at least `MIN` wide. */
export const clamp = (kind: string, fr: readonly number[], i: number, v: number): number => {
  let lo = MIN;
  let hi = MAX;
  if (kind === 'cols3') {
    if (i === 0) hi = (fr[1] ?? 0) - MIN;
    else lo = (fr[0] ?? 0) + MIN;
  }
  return Math.round(Math.max(lo, Math.min(hi, v)) * 1e4) / 1e4;
};

/** The index of the part under a point (fx, fy as fractions of the area); -1 if the point is outside the area. */
export const partAt = (kind: string, fr: readonly number[], fx: number, fy: number): number => {
  if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return -1;
  return rects(kind, fr).findIndex((r) => fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h);
};

const pct = (v: number): string => `${Math.round(v * 1e6) / 1e4}%`;
/** The inline place of a pane in a part; `pad` is the inset in CSS (`16px`, `var(--pane-pad)`), `0px` for a page. */
export const placeIn = (r: Rect, pad: string) => ({
  left: `calc(${pct(r.x)} + ${pad})`,
  top: `calc(${pct(r.y)} + ${pad})`,
  width: `calc(${pct(r.w)} - 2 * ${pad})`,
  height: `calc(${pct(r.h)} - 2 * ${pad})`,
});
/** The same with the inset in pixels, as `layout.js` `put` writes it. */
export const placeOf = (r: Rect, pad: number) => ({
  left: `calc(${pct(r.x)} + ${pad}px)`,
  top: `calc(${pct(r.y)} + ${pad}px)`,
  width: `calc(${pct(r.w)} - ${2 * pad}px)`,
  height: `calc(${pct(r.h)} - ${2 * pad}px)`,
});
/** The place of a divider, in percent of the area. */
export const lineAt = (l: Pick<Line, 'dir' | 'at' | 'from' | 'to'>) =>
  l.dir === 'v'
    ? { left: pct(l.at), top: pct(l.from), height: pct(l.to - l.from) }
    : { top: pct(l.at), left: pct(l.from), width: pct(l.to - l.from) };

// ---- The parts and the focus: what the page keeps ----------------------------------------------------------------

/** The key of a tab in the file of the layout (`keyOf`): a page tab by its sid and address, a terminal by its kind and its index among the same kind. */
export interface Key {
  readonly sid?: string | undefined;
  readonly kind: string;
  readonly url?: string | undefined;
  readonly n?: number | undefined;
}
/** What the layout asks of a tab. */
export interface TabInfo {
  readonly sid: string;
  /** The kind: `shell`, `claude`, `codex`, a site's `browser`, a page's own kind. */
  readonly kind: string;
  /** A page (a site tab or a Markdown page), not a terminal. */
  readonly page: boolean;
  readonly url?: string | undefined;
}
/** The tabs the layout looks at: in the order of the strip. */
export type Strip = readonly TabInfo[];

export interface Layout {
  readonly kind: string;
  readonly fr: readonly number[];
  /** The sid of the tab in each part, '' for an empty part. */
  readonly parts: readonly string[];
  readonly focus: number;
}
/** The whole of it: the layout (null is `one`), the keys that wait for their tabs, the part that had the focus before, and the tab on the screen and the recent ones. */
export interface State {
  readonly lay: Layout | null;
  /** The keys from the file whose tabs have not come yet, by part (`restoring`). */
  readonly restoring: readonly (Key | null)[] | null;
  /** The part where the focus was before this one, -1 none (t398). */
  readonly prevFocus: number;
  readonly active: string;
  readonly recent: readonly string[];
  /** The tab `show` or `focusPart` put on the screen last, not one that took a part by itself or that a walk passes; absent: none did. */
  readonly chosen?: string;
}
export const NO_LAYOUT: State = { lay: null, restoring: null, prevFocus: -1, active: '', recent: [] };

const without = (list: readonly string[], sid: string): readonly string[] => list.filter((s) => s !== sid);
const has = (strip: Strip, sid: string): boolean => strip.some((t) => t.sid === sid);
const infoOf = (strip: Strip, sid: string): TabInfo | undefined => strip.find((t) => t.sid === sid);
const withPart = (parts: readonly string[], j: number, sid: string): string[] =>
  parts.map((s, k) => (k === j ? sid : s));
const recently = (recent: readonly string[], sid: string): readonly string[] => [...without(recent, sid), sid];

/** A layout read from the file before the first tabs (project-page.js:221-228): `one` and an unknown kind are no layout. */
export const fromSaved = (saved: unknown): State => {
  const s = saved as { kind?: string; fr?: unknown; parts?: unknown; focus?: number } | null;
  if (!s || typeof s.kind !== 'string' || s.kind === 'one' || !COUNT[s.kind]) return NO_LAYOUT;
  const n = COUNT[s.kind] as number;
  const parts = Array.isArray(s.parts) ? (s.parts as (Key | null)[]) : [];
  return {
    ...NO_LAYOUT,
    lay: {
      kind: s.kind,
      fr: cleanFr(s.kind, s.fr),
      parts: new Array<string>(n).fill(''),
      focus: Math.min(s.focus || 0, n - 1),
    },
    restoring: Array.from({ length: n }, (_, j) => parts[j] || null),
  };
};

/** The focus moves to part `j`; the one before is remembered (`setFocus`). */
const refocused = (lay: Layout, prev: number, j: number): { lay: Layout; prevFocus: number } =>
  j !== lay.focus ? { lay: { ...lay, focus: j }, prevFocus: lay.focus } : { lay, prevFocus: prev };

/**
 * A tab is put into the layout (`place`): if it is in a part, the focus goes there; otherwise it goes into the focused part, in
 * place of the previous one. With `beside` and a page in the focused part (t398) it goes into a neighbouring part: the one
 * where the focus was before the page, else the first that is not a page.
 */
export const placed = (now: State, strip: Strip, sid: string, beside = false): State => {
  const lay = now.lay;
  if (!lay) return now;
  let j = lay.parts.indexOf(sid);
  let parts = lay.parts;
  if (j < 0) {
    j = lay.focus;
    const page = (k: number): boolean => !!infoOf(strip, lay.parts[k] ?? '')?.page;
    if (beside && lay.parts.length > 1 && page(j)) {
      const other = lay.parts.map((_, k) => k).filter((k) => k !== j);
      const before = now.prevFocus >= 0 && now.prevFocus !== j && now.prevFocus < lay.parts.length;
      j =
        before && !page(now.prevFocus)
          ? now.prevFocus
          : (other.find((k) => !page(k)) ?? (before ? now.prevFocus : (other[0] as number)));
    }
    parts = withPart(lay.parts, j, sid);
  }
  const f = refocused({ ...lay, parts }, now.prevFocus, j);
  const restoring = now.restoring ? now.restoring.map((k, i) => (i === j ? null : k)) : now.restoring;
  return { ...now, lay: f.lay, prevFocus: f.prevFocus, restoring };
};

/** `show` of a tab in a layout: the tab is on the screen, it is the recent one unless a walk goes (`walking`), and it is placed. */
export const shownIn = (now: State, strip: Strip, sid: string, walking = false, beside = false): State => {
  if (!has(strip, sid)) return now;
  const next: State = walking
    ? { ...now, active: sid }
    : { ...now, active: sid, recent: recently(now.recent, sid), chosen: sid };
  return placed(next, strip, sid, beside);
};

/** Whether a tab is visible in another part, not the focused one: Ctrl+Tab and Ctrl+PgUp/PgDn skip it (`inOther`). */
export const inOther = (now: State, sid: string): boolean =>
  !!now.lay && now.lay.parts.includes(sid) && now.lay.parts.indexOf(sid) !== now.lay.focus;

/** The tab kind for a preset: a plain terminal is `terminal`, the others use their own kind (`kindOf`). */
export const kindOf = (x: TabInfo | undefined): string =>
  !x ? '' : x.page ? x.kind : x.kind === 'shell' ? 'terminal' : x.kind;

/**
 * A different layout (`setLayout`). From the menu: the tabs visible now (the focused one first), then the recent ones, then the
 * strip. From a preset (`kinds` is the tab kind in each part): a part gets the first not yet placed tab of that kind, the one
 * open now going first; none: the part is empty. `one` ends the layout: the tab on the screen stays, else the first terminal.
 */
export const changed = (now: State, strip: Strip, kind: string, fr?: unknown, kinds?: readonly string[]): State => {
  const base: State = { ...now, restoring: null, prevFocus: -1 };
  if (!COUNT[kind] || kind === 'one') {
    const first = strip.find((t) => !t.page) ?? strip[0];
    const a = now.active && has(strip, now.active) ? now.active : (first?.sid ?? '');
    return { ...base, lay: null, active: a, recent: a ? recently(now.recent, a) : now.recent, chosen: a };
  }
  const n = COUNT[kind] as number;
  const parts: string[] = new Array<string>(n).fill('');
  const seen = new Set<string>();
  const uniq = (l: readonly string[]): string[] => l.filter((s) => s && has(strip, s) && !seen.has(s) && seen.add(s));
  if (kinds) {
    const order = uniq([now.active, ...strip.map((x) => x.sid)]);
    const used = new Set<string>();
    kinds.slice(0, n).forEach((k, j) => {
      const sid = k ? order.find((s) => !used.has(s) && kindOf(infoOf(strip, s)) === k) : '';
      if (sid) {
        parts[j] = sid;
        used.add(sid);
      }
    });
  } else {
    const vis = now.lay ? [now.lay.parts[now.lay.focus] ?? '', ...now.lay.parts] : [now.active];
    uniq([...vis, ...[...now.recent].reverse(), ...strip.map((x) => x.sid)])
      .slice(0, n)
      .forEach((s, j) => {
        parts[j] = s;
      });
  }
  const focus = Math.max(0, parts.indexOf(now.active));
  return { ...base, lay: { kind, fr: cleanFr(kind, fr), parts, focus }, active: parts[focus] ?? '' };
};

/**
 * A part was chosen with the mouse, or the focus moved into its tab (`focusPart`): the focus of the layout moves to it; the
 * tab in it is on the screen and the recent one. An empty part leaves no tab on the screen.
 */
export const focused = (now: State, j: number): State => {
  const lay = now.lay;
  if (!lay || j < 0 || j === lay.focus) return now;
  const f = refocused(lay, now.prevFocus, j);
  const sid = lay.parts[j] ?? '';
  return {
    ...now,
    lay: f.lay,
    prevFocus: f.prevFocus,
    active: sid,
    recent: sid ? recently(now.recent, sid) : now.recent,
    chosen: sid,
  };
};

/**
 * A tab dropped onto part `j` (`dropInPart`, t408). If it was visible in another part, the tabs swap places; if not, it takes
 * `j` in place of the previous one. Dropped where it already is, it is only shown. `line` is what the page writes in its log.
 */
export const dropped = (
  now: State,
  strip: Strip,
  sid: string,
  j: number,
): { readonly state: State; readonly line: string } => {
  const lay = now.lay;
  if (!lay || !has(strip, sid) || j < 0 || j >= lay.parts.length) return { state: now, line: '' };
  const from = lay.parts.indexOf(sid);
  if (from === j) return { state: shownIn(now, strip, sid), line: '' };
  const other = lay.parts[j] ?? '';
  let parts = lay.parts;
  if (from >= 0) parts = withPart(parts, from, other);
  parts = withPart(parts, j, sid);
  let restoring = now.restoring;
  if (restoring) {
    const k = restoring[j] ?? null;
    restoring = restoring.map((v, i) => (i === j ? null : i === from && from >= 0 ? (other ? null : k) : v));
  }
  const line = `раскладка: вкладка ${sid} перенесена в часть ${j + 1}${from >= 0 ? `, ${other || 'пустая часть'} — в часть ${from + 1}` : ''}`;
  return { state: shownIn({ ...now, lay: { ...lay, parts }, restoring }, strip, sid), line };
};

/**
 * A tab was closed and is not in the strip any more (`dropTab`, inside a layout). Its part becomes empty. If it was in the
 * focused part, a recent tab, else the next, else the one before — one that is not in view in another part — takes its place:
 * `show` is the sid to show, '' none. `save` says whether the layout is to be written.
 */
export const closedIn = (
  now: State,
  strip: Strip,
  keys: readonly string[],
  sid: string,
): { readonly state: State; readonly show: string; readonly save: boolean } => {
  const lay = now.lay;
  if (!lay) return { state: now, show: '', save: false };
  const i = keys.indexOf(sid);
  const j = lay.parts.indexOf(sid);
  const recent = without(now.recent, sid);
  let state: State = { ...now, recent };
  if (j >= 0) state = { ...state, lay: { ...lay, parts: withPart(lay.parts, j, '') } };
  if (j >= 0 && j === lay.focus) {
    state = { ...state, active: '' };
    const parts = (state.lay as Layout).parts;
    const free = (x: string): boolean => has(strip, x) && !parts.includes(x);
    const next =
      [...recent].reverse().find(free) || keys.slice(i + 1).find(free) || keys.slice(0, i).reverse().find(free) || '';
    if (next) return { state, show: next, save: false };
  }
  return { state, show: '', save: j >= 0 };
};

/** The key of a tab for the file (`keyOf`). `null`: the tab is not there. */
export const keyOf = (strip: Strip, sid: string): Key | null => {
  const x = infoOf(strip, sid);
  if (!x) return null;
  if (x.page) return { sid, kind: x.kind, url: x.url };
  const terminals = strip.filter((y) => !y.page && !y.sid.startsWith('-') && y.kind === x.kind);
  return { sid, kind: x.kind, n: terminals.indexOf(x) };
};

/**
 * The tab for a key from the file that is not yet in a part; '' means there is none yet (`findKey`). The terminals only after
 * the first list (`listed`): before it the indices are wrong.
 */
export const found = (strip: Strip, parts: readonly string[], k: Key, listed: boolean): string => {
  const free = (x: TabInfo | undefined): x is TabInfo => !!x && !parts.includes(x.sid);
  if (k.sid && free(infoOf(strip, k.sid))) return k.sid;
  if (k.url && k.kind !== 'browser') {
    const x = strip.find((y) => y.page && y.kind === k.kind && y.url === k.url && free(y));
    if (x) return x.sid;
  }
  if (listed && typeof k.n === 'number') {
    const x = strip.filter((y) => !y.page && !y.sid.startsWith('-') && y.kind === k.kind)[k.n];
    if (free(x)) return x.sid;
  }
  return '';
};

/** A tab that came takes part `j`, without a move of the focus: in the focused part it is on the screen, and the recent one. */
export const tookPart = (now: State, j: number, sid: string): State =>
  now.lay
    ? {
        ...now,
        lay: { ...now.lay, parts: withPart(now.lay.parts, j, sid) },
        ...(j === now.lay.focus && { active: sid, recent: recently(now.recent, sid) }),
      }
    : now;

/**
 * The tabs from the file go into parts as soon as they arrive (`restoreStep`). `late` is the time of waiting being over
 * (`Date.now() > restoreUntil`). `put` are the tabs that were placed.
 */
export const restored = (
  now: State,
  strip: Strip,
  listed: boolean,
  late = false,
): { readonly state: State; readonly put: readonly string[] } => {
  const lay = now.lay;
  const restoring = now.restoring;
  if (!lay || !restoring || late) return { state: now, put: [] };
  let parts = lay.parts;
  const wait: (Key | null)[] = [...restoring];
  let active = now.active;
  let recent = now.recent;
  const put: string[] = [];
  let left = 0;
  for (let j = 0; j < wait.length; j++) {
    const k = wait[j];
    if (!k) continue;
    if (parts[j]) {
      wait[j] = null;
      continue;
    }
    const sid = found(strip, parts, k, listed);
    if (!sid) {
      left++;
      continue;
    }
    parts = withPart(parts, j, sid);
    wait[j] = null;
    put.push(sid);
    if (j === lay.focus) {
      active = sid;
      recent = [...recent.filter((x) => x !== sid), sid];
    }
  }
  return { state: { ...now, lay: { ...lay, parts }, restoring: left ? wait : null, active, recent }, put };
};

/** What is written by `layout:set` (`layoutData`). A part whose tab has not come keeps its key from the file. */
export const dataOf = (now: State, strip: Strip): Record<string, unknown> =>
  now.lay
    ? {
        v: 1,
        kind: now.lay.kind,
        fr: now.lay.fr,
        parts: now.lay.parts.map((s, j) => (s ? keyOf(strip, s) : (now.restoring?.[j] ?? null))),
        focus: now.lay.focus,
      }
    : { v: 1, kind: 'one' };

/** A divider dragged to `v` (a fraction of the area): the new fractions, each kept within the limits. */
export const dragged = (kind: string, fr: readonly number[], i: number, v: number): number[] => {
  const now = [...fr];
  now[i] = clamp(kind, now, i, v);
  return now;
};

/** The sid of the part's tab that a tab chosen in an empty part goes to is `focused` first, then shown: the order of the click on `.lslot`. */
export const chosenInSlot = (now: State, strip: Strip, j: number, sid: string): State =>
  shownIn(focused(now, j), strip, sid);
