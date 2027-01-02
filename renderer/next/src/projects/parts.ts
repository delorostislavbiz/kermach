// What the rows and the tiles of the projects window share (docs/renderer-inventory.md W2, W3): who runs in a project, the
// states of its terminals, its path.
import type { AtomRegistry } from 'effect/reactivity';
import type { View } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { agentId, logoOf, logoView } from '../shared/agents.ts';
import type { Translator } from '../shared/i18n.ts';
import { iconView } from '../shared/icons.ts';
import { modeOf, toneOf, type LookValue } from '../shared/look.ts';
import { stateColor, stateSign, stateWord, type StateName } from '../shared/states.ts';
import { TESTID } from '../shared/testids.ts';
import type { Waiting } from './asks.ts';
import { bgOf, inOrder, kindsOf, shownStates, statesOf, type List, type Project } from './feed.ts';

/** What every part of the list is drawn from. */
export type Draw = {
  readonly list: List;
  readonly tr: Translator;
  readonly look: LookValue;
  /** How many conversations wait for the person, by project (asks.ts). */
  readonly waits: Waiting;
  /** The search, as `queryOf` made it: '' is no search. */
  readonly query: string;
  /** The project the arrow keys stand on, or ''. */
  readonly kb: string;
  /** The project added last, or ''. */
  readonly fresh: string;
  /** The section that is shown (feed.ts `sectionNow`): 'all' in the looks without the column. */
  readonly section: string;
};
/** What a project of the list says: a click on it, a right click (the point is in the window). */
export type ProjectActs<M> = {
  readonly open: View.Handler<M, any>;
  readonly menu: (x: number, y: number) => M;
};
/** The row or the tile of the project added last: the list is scrolled to it. */
export const FreshProject = Html.ref('FreshProject', 'div');
/** What a row and a tile have in common: the project, the clicks, the mark of a new one. */
export const asProject = <M>(
  el: Html.Element<M, AtomRegistry.AtomRegistry, Html.Events, HTMLDivElement, 'div'>,
  d: Draw,
  p: Project,
  act: ProjectActs<M>,
) => {
  const base = el
    .class(p.id === d.fresh && 'fresh')
    .attrs({ 'data-testid': TESTID.projectsRow, 'data-id': p.id, title: p.path })
    .on('click', act.open)
    .on('contextmenu', ({ x, y }) => act.menu(x, y), { preventDefault: 'always' });
  return p.id === d.fresh ? base.ref(FreshProject) : base;
};

/** An icon in a colour of the theme. */
export const tinted = <M>(
  h: Html.H<M>,
  d: Pick<Draw, 'look'>,
  name: string,
  tone: string,
  base: string,
  size: number,
) => iconView(h, {}, name, { color: toneOf(d.look, tone, base), size });
export const stateIcon = <M>(h: Html.H<M>, d: Draw, name: StateName) => stateSign(h, d.look, name, 16);

/** "Waiting for you" (t1127): the conversations of History, not the states of the tabs. Nothing for none. */
export const waitBadge = <M>(h: Html.H<M>, d: Draw, id: string) => {
  const n = d.waits[id] ?? 0;
  if (!n) return null;
  return h.span
    .class('wn')
    .attr(
      'title',
      d.tr.n('history.badgeTitle', n, [
        '{n} conversation is waiting for your reply',
        '{n} conversations are waiting for your reply',
        '{n} conversations are waiting for your reply',
      ]),
    )
    .style({
      flexShrink: '0',
      minWidth: '1.25rem',
      height: '1.25rem',
      padding: '0 5px',
      boxSizing: 'border-box',
      borderRadius: '0.625rem',
      background: '#F59E0B',
      color: '#111',
      fontSize: '0.8125rem',
      fontWeight: '600',
      lineHeight: '1.25rem',
      textAlign: 'center',
    })
    .children(n > 99 ? '99+' : `${n}`);
};

/** The name of a kind of tab: the agent's own, its id without a mark, or the word "terminal". */
const kindName = ({ t, form }: Translator, kind: string, n: number): string =>
  kind === 'term'
    ? ([
        t('projects.terminal', 'terminal'),
        t('projects.terminala', 'terminals'),
        t('projects.terminalov', 'terminals'),
      ][form(n)] ?? '')
    : (logoOf(kind)?.title ?? agentId(kind));
/** Who runs in a project, in words and in the order of the marks: "2 Claude · 1 terminal"; '' without a tab. */
export const whoRuns = (tr: Translator, kinds: Readonly<Record<string, number>>): string =>
  inOrder(kinds)
    .map(([kind, n]) => `${n} ${kindName(tr, kind, n)}`)
    .join(' · ');
/** Who runs in a project, as marks with "×N" (t325); the names are in the tooltips. Nothing without a tab. */
export const agents = <M>(h: Html.H<M>, d: Draw, id: string) => {
  const kinds = kindsOf(d.list, id);
  if (!kinds.length) return null;
  return h.div.class('agents').children(
    kinds.map(([kind, n]) => {
      const logo = logoOf(kind);
      return h.span
        .key(kind)
        .class('agi', kind === 'term' && 'term')
        .attrs({ 'data-kind': kind, title: `${n} ${kindName(d.tr, kind, n)}` })
        .children(
          h.span
            .class('ag')
            .children(
              kind === 'term'
                ? tinted(h, d, 'terminal', 'faint', '#5E6278', 13)
                : logo
                  ? logoView(h, logo)
                  : tinted(h, d, 'bot', 'muted', '#8D91A5', 15),
            ),
          n > 1 && h.span.class('x').children(`×${n}`),
        );
    }),
  );
};

/** One state of a project: the icon, the number, the word. `cell`: the number has its own place in the table's column. */
export const state = <M>(h: Html.H<M>, d: Draw, id: string, name: StateName, as: 'cell' | 'line' | 'short') => {
  const n = statesOf(d.list, id)[name] ?? 0;
  const word = stateWord(d.tr, name, n);
  return (
    h.span
      .key(name)
      .class('st', name)
      // In Light the words are in the colour of the text; the sign has the colour of the state itself.
      .style({ color: modeOf(d.look) === 'light' ? 'var(--text)' : stateColor(d.look, name) })
      .attr('title', `${n} ${word}`)
      .children(
        stateIcon(h, d, name),
        as === 'cell' ? h.span.class('k').children(`${n}`) : `${n}`,
        as !== 'short' && h.span.class('w').children(` ${word}`),
      )
  );
};
/** The states of a project in a line; `short` is for a tile, without the words. */
export const states = <M>(h: Html.H<M>, d: Draw, id: string, short = false) =>
  shownStates(d.list, id).map((k) => state(h, d, id, k, short ? 'short' : 'line'));

/** "2 in background": the hidden tabs (t1238); '' without them. */
export const background = (d: Draw, n: number): string =>
  n ? `${n} ${d.tr.t('projects.vFone', 'in background')}` : '';
/** The hidden tabs of a tile. */
export const tileBackground = <M>(h: Html.H<M>, d: Draw, id: string) => {
  const text = background(d, bgOf(d.list, id));
  return text ? h.span.class('bg').attr('title', text).children(` · ${text}`) : null;
};
/** "running" for the tabs of a project that have no state yet. */
export const running = (d: Draw, n: number): string =>
  d.tr.form(n) === 0 ? d.tr.t('projects.rabotaet', 'running') : d.tr.t('projects.rabotayut', 'running');

/** A path in two parts: the beginning shrinks, the last folder is always in view, projects are told apart by it. */
export const pathParts = <M>(h: Html.H<M>, path: string) => {
  const cut = Math.max(path.lastIndexOf('\x5c'), path.lastIndexOf('/')) + 1;
  return [h.span.class('ph').children(path.slice(0, cut)), h.span.class('pt').children(path.slice(cut))] as const;
};
