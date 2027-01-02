// The section "Projects" of the left panel (docs/renderer-inventory.md P7, the menu §7.2 "Projects section "...""), from
// renderer/project-page.js:252-422 (t2073, t2084), with the look of 1.5.0 (plan §4.3, point 9): every project with its tile, its
// name, and in words how many of its tabs need the person, or else work. The number of all its tabs, or that it has no window,
// is in the hint. A click on a row brings that project's window forward or opens it (`projects:railOpen`);
// the row of this window does nothing. Ctrl+1...9 (Cmd on the Mac) pick the rows 1...9 in the order of the section: the
// key is keys.ts, the row is here (`railRows`).
// - The list is main's (`projects:rail`, the query ProjectsRail): asked again on `projects:railChanged` (its Reactivity
//   key) and when the window gets the focus (`win:focus`, `RailAgain`), as the legacy `t.win.onFocus(loadRail)`.
// - The settings (what to show, the height, the order) are main's `rail` (`prefs:get`, `prefs:set { rail }` whole, and
//   `prefs:changed` from another window, D-036); the legacy page keeps them in its localStorage (`kermach.rail`) and hears
//   the other windows by `storage`. The old `kermach.railOff` came over with the import (main/window-prefs.ts cleanRail).
// - The "..." menu has three groups with one item checked in each; with a height of its own (the handle) no height is
//   checked. A click on the heading folds the section to it and opens it again at the height before (`back`). Folded, the
//   heading says how many tabs of all the projects need the person, as nothing else there would.
// - The handle above the heading drags the height: the tab list above keeps 72 px, the section keeps its heading. The
//   height is drawn while the mouse moves and written once, when it is let go (`RailGrip`).
// The ids and classes are those of the legacy page: its style sheets know the section by them.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command, Mount } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { ProjectsClient } from '../adapter/clients.ts';
import { AdapterError } from '../adapter/errors.ts';
import { ProjectsRail } from '../adapter/projects.ts';
import type { Translator } from '../shared/i18n.ts';
import { ProjectArt, safeColor } from '../shared/icons.ts';
import type { MenuEntry } from '../shared/menu.ts';
import { sign } from '../shared/sign.ts';

/** The settings of the section, as main keeps them (contract/shapes.ts Rail). */
export const RailCfg = Schema.Struct({
  show: Schema.String,
  height: Schema.String,
  px: Schema.Finite,
  order: Schema.String,
  back: Schema.String,
});
export type RailCfg = typeof RailCfg.Type;
export const DEFAULT_RAIL: RailCfg = { show: 'all', height: 'half', px: 0, order: 'wait', back: 'half' };

/** The settings by the rules of the legacy `loadCfg`: what is not known is the default. */
export const railOf = (x: unknown): RailCfg => {
  const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const one = <A extends string>(value: unknown, of: readonly A[], or: A): A =>
    of.includes(value as A) ? (value as A) : or;
  const px = typeof v['px'] === 'number' && Number.isFinite(v['px']) && v['px'] > 0 ? Math.round(v['px']) : 0;
  const cfg = {
    show: one(v['show'], ['all', 'pinned', 'open'], 'all'),
    height: one(v['height'], ['half', 'full', 'cap', 'px'], 'half'),
    px,
    order: one(v['order'], ['wait', 'list'], 'wait'),
    back: one(v['back'], ['half', 'full', 'px'], 'half'),
  };
  if (cfg.height === 'px' && !cfg.px) cfg.height = 'half';
  if (cfg.back === 'px' && !cfg.px) cfg.back = 'half';
  return cfg;
};

/** A project of the section as main lists it (contract/ipc/projects.ts RailProject). */
export const RailRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  image: Schema.optionalKey(Schema.UndefinedOr(Schema.String)),
  open: Schema.Boolean,
  openedAt: Schema.String,
  pinned: Schema.Boolean,
  place: Schema.Finite,
  tabs: Schema.Finite,
  waiting: Schema.Finite,
  working: Schema.Finite,
});
export type RailRow = typeof RailRow.Type;
/** What the section has: main's projects and the project of this window. */
export const Rail = Schema.Struct({ all: Schema.Array(RailRow), me: Schema.String });
export type Rail = typeof Rail.Type;
export const NO_RAIL: Rail = { all: [], me: '' };

/**
 * The rows of the section in its order (the legacy `pick`). "Pinned only" and "Only with an open window" do not hide this
 * window's project nor one where an agent waits for a reply: the question would be missed. The order "as in the Projects
 * window" is the pinned ones first, then by the place in the list; the other, the waiting ones first, then the recent.
 */
export const railRows = ({ all, me }: Rail, cfg: RailCfg): readonly RailRow[] => {
  const keep = (r: RailRow) =>
    r.id === me || r.waiting > 0 || (cfg.show === 'pinned' ? r.pinned : cfg.show === 'open' ? r.open : true);
  const byPlace = (a: RailRow, b: RailRow) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || a.place - b.place;
  const byWait = (a: RailRow, b: RailRow) =>
    (b.waiting ? 1 : 0) - (a.waiting ? 1 : 0) || b.openedAt.localeCompare(a.openedAt);
  return all.filter(keep).sort(cfg.order === 'list' ? byPlace : byWait);
};

/** Another height; folding remembers the one to come back to (the legacy `setHeight`). */
export const withHeight = (cfg: RailCfg, height: string): RailCfg => ({
  ...cfg,
  back: height === 'cap' && cfg.height !== 'cap' ? cfg.height : cfg.back,
  height,
});
/** A click on the heading: folded opens at the height before, else folds. */
export const folded = (cfg: RailCfg): RailCfg => withHeight(cfg, cfg.height === 'cap' ? cfg.back : 'cap');

/** The "..." menu: three groups, one item checked in each; the head of a group is a grey item, as on the legacy page. */
export const railMenu = ({ t }: Translator, cfg: RailCfg): readonly MenuEntry[] => {
  const it = (id: string, label: string, on: boolean): MenuEntry => (on ? { id, label, icon: 'check' } : { id, label });
  const head = (id: string, label: string): MenuEntry => ({ id, label, disabled: true });
  return [
    head('h-show', t('page.railMenuShow', 'Show')),
    it('show:all', t('page.railShowAll', 'All projects'), cfg.show === 'all'),
    it('show:pinned', t('page.railShowPinned', 'Pinned only'), cfg.show === 'pinned'),
    it('show:open', t('page.railShowOpen', 'Only with an open window'), cfg.show === 'open'),
    '-',
    head('h-height', t('page.railMenuHeight', 'Height')),
    it('height:half', t('page.railHeightHalf', 'Fit projects, at most half'), cfg.height === 'half'),
    it('height:full', t('page.railHeightFull', 'Full height (collapse tabs)'), cfg.height === 'full'),
    it('height:cap', t('page.railHeightCap', 'Collapse to header'), cfg.height === 'cap'),
    '-',
    head('h-order', t('page.railMenuOrder', 'Order')),
    it('order:wait', t('page.railOrderWait', 'Waiting for reply first, then recent'), cfg.order === 'wait'),
    it('order:list', t('page.railOrderList', 'As in the Projects window'), cfg.order === 'list'),
  ];
};
/** The settings after an item of the menu; null for nothing to change. */
export const chosen = (cfg: RailCfg, id: string): RailCfg | null => {
  const [k, v = ''] = id.split(':');
  if (k === 'height') return withHeight(cfg, v);
  if (k === 'show') return { ...cfg, show: v };
  if (k === 'order') return { ...cfg, order: v };
  return null;
};

/** The "..." of the heading: the menu opens under it. */
export const RailMore = Html.ref('ProjectRailMore', 'span');

/** A click on a row: main brings the project's window forward or opens it. */
export class RailOpen extends Command.Service<RailOpen>()('kermach/RailOpen', {
  args: { id: Schema.String },
  success: Schema.Void,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const projects = yield* ProjectsClient;
      return ({ id }) => projects('projects:railOpen', id).pipe(Effect.asVoid);
    }),
  );
}
/** Asks the list of the section again (the window got the focus). */
export class RailAgain extends Command.Service<RailAgain>()('kermach/RailAgain', {}) {
  static readonly layer = this.toLayer(() => ProjectsRail.invalidate());
}

/** What the handle says: pressed, moved to a height, let go. */
export const Grab = Schema.Struct({ phase: Schema.Literals(['down', 'move', 'up']), px: Schema.Finite });
export type Grab = typeof Grab.Type;
/**
 * The handle above the heading: up makes the section taller, down lower. The tab list above keeps at least 72 px (t2082),
 * the section at least its heading. The moves are heard on the window, as the legacy `grip.addEventListener`.
 */
export const RailGrip = Mount.makeStream('RailGrip', { args: {} }, (grip: HTMLElement) =>
  Stream.callback<Grab>((queue: Queue.Queue<Grab, Cause.Done>) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      const doc = grip.ownerDocument;
      const win = doc.defaultView ?? window;
      grip.addEventListener(
        'mousedown',
        (ev) => {
          const box = grip.parentElement;
          if (ev.button !== 0 || !box) return;
          ev.preventDefault();
          const y0 = ev.clientY;
          const h0 = box.getBoundingClientRect().height;
          const room = Math.max(0, (doc.getElementById('list')?.getBoundingClientRect().height ?? 0) - 72);
          const min = grip.offsetHeight + (doc.getElementById('sideProjCap')?.offsetHeight ?? 0) + 17;
          const max = Math.max(min, h0 + room);
          let px = Math.round(h0);
          Queue.offerUnsafe(queue, { phase: 'down', px });
          const move = (e: MouseEvent) => {
            px = Math.round(Math.max(min, Math.min(max, h0 + (y0 - e.clientY))));
            Queue.offerUnsafe(queue, { phase: 'move', px });
          };
          const up = () => {
            win.removeEventListener('mousemove', move, true);
            win.removeEventListener('mouseup', up, true);
            Queue.offerUnsafe(queue, { phase: 'up', px });
          };
          win.addEventListener('mousemove', move, { capture: true, signal });
          win.addEventListener('mouseup', up, { capture: true, signal });
        },
        { signal },
      );
    }),
  ),
);

export type RailProps<M> = {
  readonly tr: Translator;
  readonly rail: Rail;
  readonly cfg: RailCfg;
  /** The handle is held. */
  readonly dragging: boolean;
  readonly mac: boolean;
  /** The heading was clicked. */
  readonly fold: M;
  /** "..." was clicked. */
  readonly more: M;
  /** A row was clicked. */
  readonly open: (id: string) => M;
  readonly grip: (grab: Grab) => M;
};

/** How many tabs of a project need the person, and of one where none does, how many work; '' none. */
const need = (tr: Translator, n: number): string =>
  tr.n('page.railNeed', n, ['{n} waiting for you', '{n} waiting for you', '{n} waiting for you']);
const saysOf = (tr: Translator, r: RailRow): string =>
  r.waiting
    ? need(tr, r.waiting)
    : r.working
      ? tr.n('page.railBusy', r.working, ['{n} working', '{n} working', '{n} working'])
      : '';

/** #sideProj: the handle, the heading with "..." and the rows. */
export const railView = <M>(h: Html.H<M>, p: RailProps<M>) => {
  const { t } = p.tr;
  const rows = railRows(p.rail, p.cfg);
  const waiting = p.rail.all.reduce((sum, r) => sum + r.waiting, 0);
  const { height } = p.cfg;
  // Main's list has come: it names the project of the window. Until then no ", 0" (D-065).
  const listed = p.rail.me !== '' || rows.length > 0;
  const row = (r: RailRow, i: number) => {
    const c = safeColor(r.color);
    const code = r.waiting ? 'waiting' : r.working ? 'working' : '';
    const what =
      code === 'waiting'
        ? t('page.railWaiting', 'agent is waiting for your reply')
        : code === 'working'
          ? t('page.railWorking', 'agent is working')
          : t('page.railQuiet', 'quiet');
    const key = i < 9 ? `${p.mac ? '⌘' : 'Ctrl+'}${i + 1}` : '';
    const has = r.open || r.id === p.rail.me;
    const tip = has ? t('page.railTabs', 'tabs: {n}', { n: r.tabs || 0 }) : t('page.railNoWindow', 'window not open');
    return h.div
      .key(r.id)
      .class('prow', r.id === p.rail.me && 'on', r.open && 'open')
      .attrs({
        'data-id': r.id,
        'data-st': code || 'quiet',
        title: `${r.name} — ${what}, ${tip}${key ? ` (${key})` : ''}`,
      })
      .on('click', p.open(r.id))
      .children(
        h.span
          .class('ptile')
          .attr('style', `--p:${c}`)
          .children(ProjectArt(h, { key: `art-${r.id}`, props: { icon: r.icon, image: r.image, color: c, size: 16 } })),
        h.span.class('n').children(r.name),
        h.span.class('k').children(saysOf(p.tr, r)),
      );
  };
  return h.div
    .id('sideProj')
    .class(`h-${height}`, height === 'cap' && 'off', p.dragging && 'drag')
    .attr('style', `--rows: ${rows.length}${height === 'px' ? `; --own: ${p.cfg.px}px; height: ${p.cfg.px}px` : ''}`)
    .children(
      h.div
        .class('grip')
        .id('sideProjGrip')
        .attr('title', t('page.railGrip', 'Drag to change the section height'))
        .onMount(RailGrip({}).pipe(Mount.map(p.grip)))
        .children(h.i),
      h.div
        .class('cap')
        .id('sideProjCap')
        .attr('role', 'button')
        .on('click', p.fold)
        .children(
          h.span
            .class('tx')
            .children(
              listed
                ? t('page.grpHead', '{name}, {n}', { name: t('page.railProjects', 'Projects'), n: rows.length })
                : t('page.railProjects', 'Projects'),
            ),
          h.span.class('w').children(height === 'cap' && waiting ? need(p.tr, waiting) : ''),
          h.span
            .class('more')
            .id('sideProjMore')
            .ref(RailMore)
            .attrs({ role: 'button', title: t('page.railSettings', 'Section settings') })
            .on('click', p.more)
            .children(sign(h, 'more', 16)),
          h.span.class('ch').children(sign(h, height === 'cap' ? 'chevR' : 'chevD', 12)),
        ),
      h.div.id('sideProjList').children(...rows.map(row)),
    );
};
