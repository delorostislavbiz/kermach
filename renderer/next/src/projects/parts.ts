// What the rows and the tiles of the projects window share (docs/renderer-inventory.md W2, W3): who runs in a project, the
// states of its terminals, its path.
import type { Html } from 'effect/ui/html';
import { agentId, logoOf, logoView } from '../shared/agents.ts';
import type { Translator } from '../shared/i18n.ts';
import { iconView } from '../shared/icons.ts';
import { toneOf, type LookValue } from '../shared/look.ts';
import { stateColor, stateShapes, stateWord, type StateName } from '../shared/states.ts';
import { bgOf, kindsOf, shownStates, statesOf, type List } from './feed.ts';

/** What every part of the list is drawn from. */
export type Draw = {
  readonly list: List;
  readonly tr: Translator;
  readonly look: LookValue;
  /** The search, as `queryOf` made it: '' is no search. */
  readonly query: string;
  /** The project the arrow keys stand on, or ''. */
  readonly kb: string;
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
export const stateIcon = <M>(h: Html.H<M>, d: Draw, name: StateName) =>
  h
    .el('svg')
    .attrs({ width: '12', height: '12', viewBox: '0 0 12 12' })
    .children(...stateShapes(h, d.look, name));

const terminals = (d: Draw, n: number): string =>
  [
    d.tr.t('projects.terminal', 'terminal'),
    d.tr.t('projects.terminala', 'terminals'),
    d.tr.t('projects.terminalov', 'terminals'),
  ][d.tr.form(n)] ?? '';
/** Who runs in a project, as marks with "×N" (t325); the names are in the tooltips. Nothing without a tab. */
export const agents = <M>(h: Html.H<M>, d: Draw, id: string) => {
  const kinds = kindsOf(d.list, id);
  if (!kinds.length) return null;
  return h.div.class('agents').children(
    kinds.map(([kind, n]) => {
      const logo = logoOf(kind);
      const name = kind === 'term' ? terminals(d, n) : (logo?.title ?? agentId(kind));
      return h.span
        .key(kind)
        .class('agi', kind === 'term' && 'term')
        .attrs({ 'data-kind': kind, title: `${n} ${name}` })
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
  return h.span
    .key(name)
    .class('st', name)
    .style({ color: stateColor(d.look, name) })
    .attr('title', `${n} ${word}`)
    .children(
      stateIcon(h, d, name),
      as === 'cell' ? h.span.class('k').children(`${n}`) : `${n}`,
      as !== 'short' && h.span.class('w').children(` ${word}`),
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
