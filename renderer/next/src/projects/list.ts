// The list of the projects window (docs/renderer-inventory.md W2, W3, W5): the blocks of the feed with their headings, as a
// table, as older rows or as tiles. A heading collapses its block and opens the menu of its group (W7).
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { isNewLook, toneOf } from '../shared/look.ts';
import { stateWord } from '../shared/states.ts';
import { TESTID } from '../shared/testids.ts';
import type { Over } from './drag.ts';
import { blocksOf, needOf, totalsOf, type Block, type Project, type Seen } from './feed.ts';
import { agentsOf, projectsOf } from './counts.ts';
import { stateIcon, tinted, type Draw, type ProjectActs } from './parts.ts';
import { row, tableHead } from './row.ts';
import { tile } from './tile.ts';

/** One drawing, "right"; the style sheet turns it down on an open group (t664). */
const chevron = <M>(h: Html.H<M>, d: Draw) =>
  h
    .el('svg')
    .attrs({ class: 'chev', width: '12', height: '12', viewBox: '0 0 12 12' })
    .children(
      h.el('path').attrs({
        d: 'M4.5 2.5L8 6l-3.5 3.5',
        fill: 'none',
        stroke: toneOf(d.look, 'muted', '#8D91A5'),
        'stroke-width': '1.4',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );

const nameOf = (d: Draw, b: Block): string =>
  b.kind === 'pinned'
    ? d.tr.t('projects.zakreplennye', 'Pinned')
    : b.kind === 'none'
      ? d.tr.t('projects.bezGruppy', 'No group')
      : b.name;

/** "16 projects · 4 agents" of a collapsed group, and "1 needs a reply" if there is one. */
const summary = <M>(h: Html.H<M>, d: Draw, b: Block) => {
  const n = totalsOf(d.list, b.items);
  return [
    h.span.class('sum').children(`${projectsOf(d.tr, n.projects)} · ${agentsOf(d.tr, n.agents)}`),
    n.need > 0 &&
      h.span.class('need').children(stateIcon(h, d, 'waiting'), `${n.need} ${stateWord(d.tr, 'waiting', n.need)}`),
  ] as const;
};

/** What the list says: what a project says, a click on a heading, a right click on the heading of a group. */
export type FeedActs<M> = {
  readonly project: (p: Project) => ProjectActs<M>;
  readonly collapse: (key: string, shut: boolean) => M;
  readonly menu: (group: string, x: number, y: number) => M;
};
/** What of the list stands out for a moment. */
export type Marks = {
  /** The group whose arrow turns: it was just collapsed or expanded by a click (t664). */
  readonly turned: string;
  /** The project that is dragged, '' none, and the block under it. */
  readonly dragged: string;
  readonly over: Over | null;
};

const heading = <M>(h: Html.H<M>, d: Draw, b: Block, turned: boolean, act: FeedActs<M>) => {
  const { t } = d.tr;
  const base = h.div
    // A collapsed group with a project that waits is lit as its row would be.
    .class(
      'group',
      b.shut && 'shut',
      b.shut && b.items.some((p) => needOf(d.list, p.id) > 0) && 'need',
      turned && 'turn',
    )
    .attrs({ 'data-testid': TESTID.projectsGroup, 'data-key': b.key || undefined })
    .children(
      b.key ? chevron(h, d) : tinted(h, d, 'pin', 'muted', '#8D91A5', 12),
      h.span.class('gn').children(nameOf(d, b)),
      ...(b.shut ? summary(h, d, b) : [h.span.class('gc').children(`${b.items.length}`)]),
    );
  // "Pinned" is not collapsed and has no menu.
  if (!b.key) return base;
  const menu = base.on('contextmenu', ({ x, y }) => (b.kind === 'group' ? act.menu(b.key, x, y) : undefined), {
    preventDefault: 'always',
  });
  // While searching the blocks are open, and a click on a heading does nothing (t791).
  return d.query
    ? menu
    : menu
        .attr('title', b.shut ? t('common.maximize', 'Maximize') : t('common.minimize', 'Minimize'))
        .on('click', act.collapse(b.key, !b.shut));
};

/**
 * The blocks of the feed. `appear`: the cards come in one after another (t664), only with the first list of a visible
 * window; a list is drawn with each answer of an agent, and it would flash.
 */
export const feed = <M>(h: Html.H<M>, d: Draw, seen: Seen, appear: boolean, marks: Marks, act: FeedActs<M>) => {
  const blocks = blocksOf(d.list, seen, d.query, d.section);
  const tiles = d.list.mode === 'tiles';
  // The head of the table stands above the cards, and only over rows that are in view.
  const head = !tiles && isNewLook(d.look) && blocks.some((b) => !b.shut && b.items.length > 0);
  const card = (b: Block) =>
    tiles
      ? h.div
          .class('tiles')
          .children(b.items.map((p) => tile(h, d, p, act.project(p)).class(p.id === marks.dragged && 'dragging')))
      : b.items.map((p) => row(h, d, p, act.project(p)).class(p.id === marks.dragged && 'dragging'));
  return [
    head && tableHead(h, d),
    ...blocks.map((b, i) =>
      b.kind === 'section'
        ? h.div.key('section').class('gcard', 'sec').children(card(b))
        : h.div
            .key(`block:${b.key}`)
            .class(
              'gcard',
              appear && 'k-in',
              !!b.key && marks.over?.place === 'list' && marks.over.key === b.key && 'drop',
            )
            .style({ animationDelay: appear && `${i * 40}ms` })
            .children(
              heading(h, d, b, !!b.key && b.key === marks.turned, act),
              !b.shut &&
                (b.items.length === 0
                  ? h.div.class('gempty').children(d.tr.t('projects.peretaschiteSyudaProekt', 'Drag a project here'))
                  : card(b)),
            ),
    ),
  ] as const;
};
/** The class of #list that goes with it: `tbl` with the table's head, `tl` with the new tiles (t2163: no :has). */
export const listClass = (d: Draw): string | false =>
  isNewLook(d.look) &&
  (d.list.mode === 'tiles'
    ? 'tl'
    : blocksOf(d.list, {}, d.query, d.section).some((b) => !b.shut && b.items.length > 0) && 'tbl');
