// The layouts of the project window as the page draws them (docs/renderer-inventory.md P34, P35, N4), from
// renderer/project-page.js (`paint`, `slots`, the menu "Layout", `saveLayout`) and renderer/layout.js (`grips`): the
// Schema of what the page keeps, the divider that is dragged, the empty part with its list, the items of the menu, and the
// commands that touch what is outside the page (the file of the layout, the width of "Files", the place of the button).
// The model itself — the parts, the focus, the shares — is layout.ts, tested against the legacy page.
import { Effect, Queue, Schema, Stream, type Cause } from 'effect';
import { Command, Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { ProjectsClient } from '../adapter/clients.ts';
import { AdapterError } from '../adapter/errors.ts';
import type { Tab } from '../adapter/terminals.ts';
import type { Translator } from '../shared/i18n.ts';
import { iconView, safeColor } from '../shared/icons.ts';
import type { MenuEntry } from '../shared/menu.ts';
import {
  type Layout,
  type State,
  type Strip,
  closedIn,
  found,
  fromSaved,
  inOther,
  keyOf,
  kindOf,
  lineAt,
  lines,
  NO_LAYOUT,
  placed,
  placeIn,
  rects,
  restored,
  shownIn,
  tookPart,
} from './layout.ts';
import type { TabLook } from './tab-list.ts';
import {
  inStrip,
  listed,
  noted,
  type Pane,
  stepOrder,
  stepped,
  taken,
  type Tabs,
  walkCancelled,
  walkEnded,
  walked,
} from './tabs.ts';

// ---- What the page keeps ----------------------------------------------------------------------------------------

const KeyS = Schema.Struct({
  sid: Schema.optional(Schema.String),
  kind: Schema.String,
  url: Schema.optional(Schema.String),
  n: Schema.optional(Schema.Finite),
});
/** The layout in the Model: null is "Single". */
export const LayoutModel = Schema.Struct({
  lay: Schema.NullOr(
    Schema.Struct({
      kind: Schema.String,
      fr: Schema.Array(Schema.Finite),
      parts: Schema.Array(Schema.String),
      focus: Schema.Finite,
    }),
  ),
  /** The keys from the file whose tabs have not come, by part. */
  restoring: Schema.NullOr(Schema.Array(Schema.NullOr(KeyS))),
  /** The part where the focus was before this one, -1 none. */
  prevFocus: Schema.Finite,
  /** The waiting is over (5 s after the first list): tabs that come later do not go into their parts by the file. */
  late: Schema.Boolean,
  /** The number of the wait that goes now: the end of one before it says nothing. */
  wait: Schema.Finite,
  /** What was given to be written last, as text; '' nothing yet. */
  written: Schema.String,
});
export type LayoutModel = typeof LayoutModel.Type;
export const NO_LAYOUT_MODEL: LayoutModel = {
  lay: null,
  restoring: null,
  prevFocus: -1,
  late: false,
  wait: 0,
  written: '',
};

/** The dialogs and menus of the layout that are on the page. */
export const LayoutUi = Schema.Struct({
  /** The menu "Layout", at the button. */
  menu: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
  /** The name of a preset is being asked. */
  naming: Schema.Boolean,
  /** "There are already 20 presets". */
  full: Schema.Boolean,
  /** The list of the presets to delete from, and the preset a yes would delete. */
  deleting: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
  deleteAsk: Schema.NullOr(Schema.String),
});
export type LayoutUi = typeof LayoutUi.Type;
export const NO_LAYOUT_UI: LayoutUi = { menu: null, naming: false, full: false, deleting: null, deleteAsk: null };

/**
 * The tabs as the layout sees them: in the order of the strip, a page tab of a plugin (request 16) at its place, with its
 * address: the file keeps a page by its kind and address (`keyOf`).
 */
export const stripOf = (tabs: Tabs): Strip =>
  inStrip(tabs).map((p) =>
    p.page ? { sid: p.sid, kind: p.kind, page: true, url: p.page.url } : { sid: p.sid, kind: p.kind, page: false },
  );

/** What layout.ts works on: the layout and the tabs on the screen. */
export const stateOf = (tabs: Tabs, lm: LayoutModel): State => ({
  lay: lm.lay,
  restoring: lm.restoring,
  prevFocus: lm.prevFocus,
  active: tabs.active,
  recent: tabs.recent,
});
/** What a layout.ts function made, put back. A walk of Ctrl+Tab ends with a choice. */
export const merged = (tabs: Tabs, lm: LayoutModel, st: State): { tabs: Tabs; layout: LayoutModel } => ({
  tabs: noted(
    st.active === tabs.active && st.recent === tabs.recent && !tabs.walk
      ? tabs
      : { ...tabs, active: st.active, recent: [...st.recent], walk: null },
    st.chosen ?? '',
  ),
  layout: { ...lm, lay: st.lay, restoring: st.restoring, prevFocus: st.prevFocus },
});
export { NO_LAYOUT };

/**
 * After a change of the tabs, inside a layout: a tab that is gone leaves its part, the tabs of the file take their parts as
 * they come, and the tab on the screen is in a part (P19, P35).
 */
export const settled = (
  tabs: Tabs,
  lm: LayoutModel,
  revived: boolean,
  beside = false,
): { tabs: Tabs; layout: LayoutModel } => {
  if (!lm.lay) return { tabs, layout: lm };
  const alive = new Set(tabs.panes.map((p) => p.sid));
  const lay = { ...lm.lay, parts: lm.lay.parts.map((s) => (alive.has(s) ? s : '')) };
  const strip = stripOf(tabs);
  let st: State = stateOf(tabs, { ...lm, lay });
  // The order of the legacy page: `place` in `show`, then `restoreStep` in `render`.
  if (st.active) st = placed(st, strip, st.active, beside);
  st = restored(st, strip, revived, lm.late).state;
  const next = merged(tabs, lm, st);
  // A tab that takes its part by itself is no choice: a walk of Ctrl+Tab goes on (`restoreStep`).
  return { tabs: { ...next.tabs, walk: tabs.walk }, layout: next.layout };
};

/** A tab left the page (`dropTab`): `out` are the tabs without it. In a layout one that is not in view in another part takes its place (P19). */
export const leftIn = (
  before: Tabs,
  out: Tabs,
  sid: string,
  lm: LayoutModel,
  revived: boolean,
): { tabs: Tabs; layout: LayoutModel } => {
  // It was not here.
  if (out === before) return { tabs: before, layout: lm };
  if (!lm.lay) return { tabs: out, layout: lm };
  const after = stripOf(out);
  const r = closedIn(
    stateOf(before, lm),
    after,
    stripOf(before).map((x) => x.sid),
    sid,
  );
  // The neighbour that `out` shows is that of a page with no layout: it is not the agent shown last here.
  const kept = { ...out, agent: before.agent === sid ? '' : before.agent };
  const next = merged(kept, lm, r.show ? shownIn(r.state, after, r.show) : r.state);
  return settled(next.tabs, next.layout, revived);
};

/**
 * A new list (`sync`). In a layout the page chooses no tab by itself: an empty part with the focus stays empty (t397). A tab
 * that the daemon started again comes under another sid (t192): it takes the part of the old one, found by its kind and its
 * place among them, both read before the old one leaves (t398). When it is not in this list, its key waits in the part.
 * `first`: the first list of the window. `making`: see `taken`. `waits`: such a key waits, 5 s from now, and the keys of the
 * file with it (`restoreUntil`). `passed`: a tab that main asked to show and that lost the focused part to such a tab at
 * once, and one that had the focused part for a moment before the one main asked to show; the legacy page tells them as
 * looked at all the same (P24), in the order they came.
 */
export const listedIn = (
  tabs: Tabs,
  lm: LayoutModel,
  list: readonly Tab[],
  first: boolean,
  making = false,
): { tabs: Tabs; layout: LayoutModel; waits: boolean; passed: readonly string[] } => {
  if (!lm.lay) return { tabs: listed(tabs, list, making), layout: lm, waits: false, passed: [] };
  let out = taken(tabs, list, making);
  // The new tabs come one by one, with the ones they replace still there, and a key that waited may take each. In the first
  // list only a tab with the same sid is found so: a place among its kind says nothing until all are here.
  let st: State = stateOf(tabs, lm);
  let mid = tabs;
  const passed: string[] = [];
  for (const p of out.panes) {
    if (tabs.panes.some((x) => x.sid === p.sid)) continue;
    mid = { ...mid, panes: [...mid.panes, p] };
    const had = st.active;
    st = restored(st, stripOf(mid), !first, lm.late).state;
    if (st.active && st.active !== had) passed.push(st.active);
  }
  const before = stripOf(mid);
  const strip = stripOf(out);
  const here = (sid: string): boolean => strip.some((t) => t.sid === sid);
  const held = st.lay?.parts ?? [];
  const gone = before.flatMap(({ sid }) => {
    const key = held.includes(sid) && !here(sid) ? keyOf(before, sid) : null;
    return key ? [{ j: held.indexOf(sid), key: { kind: key.kind, n: key.n } }] : [];
  });
  st = {
    ...st,
    lay: st.lay && { ...st.lay, parts: held.map((sid) => (here(sid) ? sid : '')) },
    active: here(st.active) ? st.active : '',
    recent: st.recent.filter(here),
  };
  // A tab that main asked to show comes first; one that was started again takes its part back from it, as in `sync`.
  let { walk } = tabs;
  if (here(out.wanted)) {
    passed.push(out.wanted);
    // `show` draws, so a part that waits looks for its tab before the ones started again do.
    st = restored(shownIn(st, strip, out.wanted), strip, !first, lm.late).state;
    out = { ...out, wanted: '' };
    walk = null;
  }
  let waits = false;
  for (const { j, key } of gone) {
    if (!st.lay) break;
    const sid = found(strip, st.lay.parts, key, !first);
    if (sid) st = tookPart(st, j, sid);
    else {
      const wait = st.restoring ?? st.lay.parts.map(() => null);
      st = { ...st, restoring: wait.map((k, i) => (i === j ? key : k)) };
      waits = true;
    }
  }
  const next = merged(out, lm, st);
  const layout = waits ? { ...next.layout, late: false, wait: lm.wait + 1 } : next.layout;
  const { tabs: seen, layout: laid } = settled({ ...next.tabs, walk }, layout, true);
  return { tabs: seen, layout: laid, waits, passed: passed.filter((sid) => sid !== seen.active) };
};

// ---- The keys of the tabs inside a layout (P36) -------------------------------------------------------------------

/**
 * Ctrl+Tab (`walkRecent`): inside a layout the walk is over the tabs not seen in another part. In an empty focused part the
 * first press puts the first tab of the list into it. Without a layout it is `walked` of tabs.ts.
 */
export const walkedIn = (tabs: Tabs, lm: LayoutModel, dir: 1 | -1): { tabs: Tabs; layout: LayoutModel } => {
  if (!lm.lay) return { tabs: walked(tabs, dir), layout: lm };
  const st = stateOf(tabs, lm);
  const strip = stripOf(tabs);
  const has = (sid: string): boolean => tabs.panes.some((p) => p.sid === sid);
  let walk = tabs.walk;
  if (!walk) {
    const list = [...st.recent].reverse().filter((sid) => has(sid) && !inOther(st, sid));
    for (const { sid } of strip) if (!list.includes(sid) && !inOther(st, sid)) list.push(sid);
    const empty = !st.active;
    if (list.length < (empty ? 1 : 2)) return { tabs, layout: lm };
    walk = { list, i: empty ? (dir > 0 ? -1 : 0) : Math.max(0, list.indexOf(st.active)), from: st.active };
  }
  const i = (walk.i + dir + walk.list.length) % walk.list.length;
  const out = merged(tabs, lm, shownIn(st, strip, walk.list[i] ?? '', true));
  return { tabs: { ...out.tabs, walk: { ...walk, i } }, layout: out.layout };
};

/** Ctrl is released (`walkCommit`): the chosen tab becomes the recent one, and it is placed. */
export const walkEndedIn = (tabs: Tabs, lm: LayoutModel): { tabs: Tabs; layout: LayoutModel } => {
  if (!tabs.walk) return { tabs, layout: lm };
  // The tab went meanwhile and its part is empty: the legacy `show('')` does nothing, and the walk stays.
  if (!lm.lay || !tabs.active) return { tabs: walkEnded(tabs), layout: lm };
  return merged({ ...tabs, walk: null }, lm, shownIn(stateOf(tabs, lm), stripOf(tabs), tabs.active));
};

/** Esc or a blur (`walkCancel`): back to where the walk began; a part that was empty is empty again (t398). */
export const walkCancelledIn = (tabs: Tabs, lm: LayoutModel): { tabs: Tabs; layout: LayoutModel } => {
  if (!tabs.walk) return { tabs, layout: lm };
  if (!lm.lay) return { tabs: walkCancelled(tabs), layout: lm };
  const { from } = tabs.walk;
  const base: Tabs = { ...tabs, walk: null };
  if (!from) {
    const lay = { ...lm.lay, parts: lm.lay.parts.map((s, j) => (j === lm.lay?.focus ? '' : s)) };
    return { tabs: { ...base, active: '' }, layout: { ...lm, lay } };
  }
  const sid = tabs.panes.some((p) => p.sid === from) ? from : tabs.active;
  return merged(base, lm, shownIn(stateOf(base, lm), stripOf(base), sid));
};

/** Ctrl+PgUp and Ctrl+PgDn (`stepTab`): the neighbour among the tabs not seen in another part. `framed`: see `stepOrder`. */
export const steppedIn = (
  tabs: Tabs,
  lm: LayoutModel,
  dir: 1 | -1,
  framed: boolean,
): { tabs: Tabs; layout: LayoutModel } => {
  if (!lm.lay) return { tabs: stepped(tabs, dir, framed), layout: lm };
  const st = stateOf(tabs, lm);
  const keys = stepOrder(tabs, framed).filter((sid) => !inOther(st, sid));
  if (keys.length < (!st.active ? 1 : 2)) return { tabs, layout: lm };
  const i = keys.indexOf(st.active);
  const at = (i < 0 && dir > 0 ? -1 : i < 0 ? 0 : i) + dir;
  return merged(tabs, lm, shownIn(st, stripOf(tabs), keys[(at + keys.length) % keys.length] ?? ''));
};

/** The layout of the file (`layout:get`), read before the first tabs. */
export const readLayout = (saved: unknown): LayoutModel => {
  const st = fromSaved(saved);
  return { ...NO_LAYOUT_MODEL, lay: st.lay, restoring: st.restoring };
};

// ---- The commands ------------------------------------------------------------------------------------------------

/** The pause after a failed write, before the next change may write again (t399). */
export const RETRY_PAUSE_MS = 5000;
/**
 * The file of the layout, 300 ms after the change: a change that comes within the pause takes the place of the one waiting
 * (`saveLayout`). When the window is closed (`beforeunload`) the one that waits goes at once (`writeLayout`). A failed write
 * waits 5 s before it tells, so that a permanent error does not write on every redraw (t399).
 */
export class LayoutWrite extends Command.Service<LayoutWrite>()('kermach/LayoutWrite', {
  args: { data: Schema.Unknown },
  success: Schema.Struct({ ok: Schema.Boolean, text: Schema.String }),
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* ProjectsClient;
      const context = yield* Effect.context<never>();
      /** The data that waits for its 300 ms; undefined when none does. */
      let waiting: { readonly data: unknown } | undefined;
      const send = (data: unknown) =>
        client('layout:set', [data as never]).pipe(
          Effect.map((r) => {
            const text = r && typeof r === 'object' && 'error' in r ? String((r as { error: unknown }).error) : '';
            return { ok: !text, text };
          }),
          Effect.catch((e) => Effect.succeed({ ok: false, text: String(e) })),
        );
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const unload = (): void => {
            if (!waiting) return;
            const { data } = waiting;
            waiting = undefined;
            void Effect.runPromiseWith(context)(send(data));
          };
          window.addEventListener('beforeunload', unload);
          return unload;
        }),
        (unload) => Effect.sync(() => window.removeEventListener('beforeunload', unload)),
      );
      return ({ data }) => {
        const mine = { data };
        waiting = mine;
        return Effect.sleep(300).pipe(
          Effect.andThen(
            Effect.suspend(() => {
              // Another change came, or the window is closing: this one is not written here.
              if (waiting !== mine) return Effect.succeed({ ok: true, text: '' });
              waiting = undefined;
              return send(data).pipe(Effect.tap((r) => (r.ok ? Effect.void : Effect.sleep(RETRY_PAUSE_MS))));
            }),
          ),
        );
      };
    }),
  );
}

/** A pause, for the waiting that ends. */
export class LayoutWait extends Command.Service<LayoutWait>()('kermach/LayoutWait', {
  args: { ms: Schema.Finite },
  success: Schema.Void,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ ms }) => Effect.sleep(ms)));
}

/** Where the menu opens: under the button "Layout". */
export class LayoutSpot extends Command.Service<LayoutSpot>()('kermach/LayoutSpot', {
  success: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      Effect.sync(() => {
        const r =
          typeof document?.getElementById === 'function'
            ? document.getElementById('layoutBtn')?.getBoundingClientRect()
            : undefined;
        return r ? { x: r.left, y: r.bottom + 4 } : { x: 0, y: 0 };
      }),
    ),
  );
}

// ---- The divider ------------------------------------------------------------------------------------------------

/** A divider dragged: `v` is where the pointer is, as a fraction of the area; `end` when it is let go. */
export type Dragged = { readonly i: number; readonly v: number; readonly end: boolean };

/**
 * The work of a divider (layout.js `grips`): a press takes the pointer, a move tells where it is (once a frame), a release,
 * a lost pointer or a lost focus of the window ends it (t430). Site pages ignore the mouse while a divider is dragged: the
 * body has `rdrag` (a vertical divider) or `rdragh` (a horizontal one), as the legacy page.
 */
export const Grip = Mount.makeStream(
  'Grip',
  { args: { i: Schema.Finite, dir: Schema.Literals(['v', 'h']) } },
  (grip: HTMLElement, first, changes) =>
    Stream.callback<Dragged>((queue: Queue.Queue<Dragged, Cause.Done>) =>
      Effect.gen(function* () {
        let now = first;
        yield* changes.pipe(
          Stream.runForEach((args) => Effect.sync(() => void (now = args))),
          Effect.forkScoped,
        );
        const signal = yield* Effect.abortSignal;
        grip.addEventListener(
          'pointerdown',
          (ev) => {
            const box = grip.parentElement;
            if (!box || ev.button !== 0) return;
            ev.preventDefault();
            const r = box.getBoundingClientRect();
            const { i, dir } = now;
            const cls = dir === 'v' ? 'rdrag' : 'rdragh';
            let last = -1;
            let frame = 0;
            const at = (e: PointerEvent): number =>
              dir === 'v' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
            grip.setPointerCapture(ev.pointerId);
            grip.classList.add('drag');
            document.body.classList.add(cls);
            const move = (e: PointerEvent): void => {
              if (e.pointerId !== ev.pointerId) return;
              last = at(e);
              if (!frame)
                frame = requestAnimationFrame(() => {
                  frame = 0;
                  if (grip.isConnected) Queue.offerUnsafe(queue, { i, v: last, end: false });
                });
            };
            const end = (): void => {
              grip.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up, true);
              window.removeEventListener('lostpointercapture', up, true);
              window.removeEventListener('blur', end);
              if (frame) cancelAnimationFrame(frame);
              frame = 0;
              grip.classList.remove('drag');
              try {
                grip.releasePointerCapture(ev.pointerId);
              } catch {
                /* the pointer is gone */
              }
              // The last drag takes the class off: a second finger may still be dragging another divider.
              if (!document.querySelector(cls === 'rdrag' ? '.lgrip.v.drag, #rightGrip.drag' : '.lgrip.h.drag'))
                document.body.classList.remove(cls);
              if (grip.isConnected && last >= 0) Queue.offerUnsafe(queue, { i, v: last, end: true });
            };
            const up = (e: PointerEvent): void => {
              if (e.pointerId !== ev.pointerId) return;
              // The place where it is let go counts, whether or not a move came after the last one told.
              if (e.type === 'pointerup') last = at(e);
              end();
            };
            grip.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up, true);
            window.addEventListener('lostpointercapture', up, true);
            window.addEventListener('blur', end);
          },
          { signal },
        );
      }),
    ),
);

// ---- The view ---------------------------------------------------------------------------------------------------

/**
 * The place a pane takes in its part, or nothing in "Single". A terminal keeps the margin of its theme (`--pane-pad`); a
 * page tab of a plugin has none (`0px`, the legacy `place`).
 */
export const paneStyle = (lay: Layout | null, sid: string, pad = 'var(--pane-pad, 16px)'): Record<string, string> => {
  if (!lay) return {};
  const j = lay.parts.indexOf(sid);
  const r = rects(lay.kind, lay.fr)[j];
  return r ? placeIn(r, pad) : {};
};

/** Whether the part stands in a lower corner of the area, 1 or 0: the frame of the tab's colour is round there, as the panel is. */
export const paneCorners = (lay: Layout | null, sid: string): Record<string, string> => {
  const r = lay && rects(lay.kind, lay.fr)[lay.parts.indexOf(sid)];
  if (!r) return {};
  // The sums of the fractions of the dividers are not exact.
  const low = r.y + r.h > 1 - 1e-6;
  return { '--pane-left': low && r.x < 1e-6 ? '1' : '0', '--pane-right': low && r.x + r.w > 1 - 1e-6 ? '1' : '0' };
};

/** The dividers of a layout, each with the work that drags it; the horizontal one of "1 + 2" starts at the vertical one. */
export const grips = <M>(h: Html.H<M>, lay: Layout, onDrag: (d: Dragged) => M) =>
  lines(lay.kind, lay.fr).map((l) =>
    h.div
      .key(`grip ${lay.kind} ${l.i}`)
      .class('lgrip', l.dir)
      .style(lineAt(l))
      .onMount(Grip({ i: l.i, dir: l.dir }).pipe(Mount.map(onDrag))),
  );

/** An empty part: a question and the tabs that are not in view; a choice puts the tab into this part. */
export const slot = <M>(
  h: Html.H<M>,
  { tr, own }: Pick<TabLook, 'tr' | 'own'>,
  lay: Layout,
  j: number,
  panes: readonly Pane[],
  strip: Strip,
  on: { readonly pick: (j: number, sid: string) => M; readonly focus: (j: number) => M },
) => {
  const r = rects(lay.kind, lay.fr)[j];
  const free = strip.filter((x) => !lay.parts.includes(x.sid));
  const { t } = tr;
  return (
    h.div
      .key(`slot ${j}`)
      .class('lslot', j === lay.focus && 'focus')
      .attr('data-part', String(j))
      .style(r ? placeIn(r, '0px') : {})
      .on('mousedown', on.focus(j))
      // The focus that comes to one of its buttons by the keyboard chooses the part too (project-page.js:724).
      .on('focusin', on.focus(j))
      .children(
        ...(free.length
          ? [
              h.div.class('ask').children(t('layout.slotAsk', 'What to show here?')),
              h.div.class('btns').children(
                ...free.map((x) => {
                  const p = panes.find((q) => q.sid === x.sid);
                  return h.button
                    .key(x.sid)
                    .attr('data-sid', x.sid)
                    .on('click', on.pick(j, x.sid))
                    .children(
                      // Its own colour, not the one a tab of Codex is drawn in (project-page.js:674).
                      ...(p ? [iconView(h, own, p.icon, { color: safeColor(p.color), size: 14 })] : []),
                      h.span.children(p?.title ?? x.sid),
                    );
                }),
              ),
            ]
          : [h.div.children(t('layout.slotNone', 'All tabs are already shown. Open a new one with “+”.'))]),
      )
  );
};

// ---- The menu "Layout" and its presets ------------------------------------------------------------------------------

export const KINDS = ['one', 'cols2', 'cols3', 'one2', 'grid4'] as const;
/** The most presets there are (t397). */
export const MAX_PRESETS = 20;

/** A preset: the kind, the shares, the kind of tab in each part, whether "Files" is open in the right panel and how wide. */
export type Preset = {
  readonly name: string;
  readonly kind: string;
  readonly fr: readonly number[];
  readonly parts: readonly string[];
  readonly files?: { readonly open?: boolean; readonly width?: number };
};
/** The presets of the settings; what is not a preset is left out, as the legacy page takes only an array. */
export const presetsOf = (value: unknown): readonly Preset[] =>
  Array.isArray(value) ? (value as Preset[]).filter((p) => p && typeof p.name === 'string') : [];

export const layoutMenuItems = (
  names: (kind: string) => string,
  { t }: Translator,
  lay: Layout | null,
  presets: readonly Preset[],
): MenuEntry[] => {
  const cur = lay ? lay.kind : 'one';
  const items: MenuEntry[] = KINDS.map((k) => ({ id: `k:${k}`, label: names(k), icon: k === cur ? 'check' : 'grid' }));
  if (presets.length) items.push('-', ...presets.map((p, i) => ({ id: `p:${i}`, label: p.name, icon: 'bookmark' })));
  items.push('-');
  if (lay) items.push({ id: 'save', label: t('layout.save', 'Save as preset…'), icon: 'plus' });
  if (presets.length) items.push({ id: 'del', label: t('layout.del', 'Delete preset…'), icon: 'trash', danger: true });
  if (items[items.length - 1] === '-') items.pop();
  return items;
};

/** The preset of the layout now: the kind of the tab in each part, as `kindOf` gives it, and "Files" as it is (`filesOf`). */
export const presetOf = (
  name: string,
  lay: Layout,
  strip: Strip,
  files: { readonly open: boolean; readonly width: number },
): Preset => ({
  name,
  kind: lay.kind,
  fr: [...lay.fr],
  parts: lay.parts.map((s) => kindOf(strip.find((x) => x.sid === s))),
  files,
});
