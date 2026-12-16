// The line above the list (docs/renderer-inventory.md W3, W5, W6, W7): the section, how many projects, agents and tabs that need
// an answer it has, and the buttons: the sections of a narrow window, "New group", "Collapse unpinned", "List" and "Tiles".
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { isNewLook, toneOf } from '../shared/look.ts';
import { stateWord } from '../shared/states.ts';
import { TESTID } from '../shared/testids.ts';
import { found, inSection, totalsOf } from './feed.ts';
import { fold, newGroup } from './groups.ts';
import { background, stateIcon, tinted, type Draw } from './parts.ts';
import { sectionName, sideButton } from './sections.ts';

export const projectsOf = ({ t, form }: Translator, n: number): string =>
  `${n} ${[t('projects.proekt', 'project'), t('projects.proekta', 'projects'), t('projects.proektov', 'projects')][form(n)]}`;
export const agentsOf = ({ t, form }: Translator, n: number): string =>
  `${n} ${[t('projects.agent', 'agent'), t('projects.agenta', 'agents'), t('projects.agentov', 'agents')][form(n)]}`;

/** Three bars; the four squares of "Tiles" are the icon `grid`. */
const bars = <M>(h: Html.H<M>, color: string) =>
  h
    .el('svg')
    .attrs({ width: '14', height: '14', viewBox: '0 0 14 14' })
    .children(
      h
        .el('path')
        .attrs({ d: 'M2 3.5h10M2 7h10M2 10.5h10', stroke: color, 'stroke-width': '1.4', 'stroke-linecap': 'round' }),
    );

/** `side`: the column is beside the list, and "New group" is in it; `open`: it is open over the list (sections.ts). */
export const counts = <M>(
  h: Html.H<M>,
  d: Draw,
  { side, open }: { readonly side: boolean; readonly open: boolean | null },
  pick: {
    readonly list: View.Handler<M, any>;
    readonly tiles: View.Handler<M, any>;
    readonly sections: View.Handler<M, any>;
    readonly group: View.Handler<M, any>;
    readonly fold: View.Handler<M, any>;
  },
) => {
  const { t } = d.tr;
  const n = totalsOf(d.list, d.query ? d.list.projects : inSection(d.list, d.section));
  // A search counts what it found, out of all; the agents and those who wait are not counted then.
  const hits = d.query ? found(d.list, d.query).length : 0;
  const bg = d.query ? '' : background(d, n.background);
  const now = isNewLook(d.look);
  const tiles = d.list.mode === 'tiles';
  const names = { list: t('projects.spisok', 'List'), tiles: t('projects.plitka', 'Tiles') };
  // The chosen one is brighter in the older themes; the new looks have words.
  const tone = (on: boolean): string => (on ? toneOf(d.look, 'text', '#C9D0DC') : toneOf(d.look, 'muted', '#8D91A5'));
  return h.div.id('count').children(
    sideButton(h, d, open, pick.sections),
    h.span.id('secName').children(now && !d.query && sectionName(d.tr, d.list, d.section)),
    h.span
      .id('total')
      .attr('data-testid', TESTID.projectsTotal)
      .children(
        d.query
          ? t('projects.naydenoIz', '{length} of {total} found', { length: hits, total: n.projects })
          : projectsOf(d.tr, n.projects),
      ),
    h.span
      .id('allAgents')
      .attr('data-testid', TESTID.projectsAgents)
      .children(d.query ? '' : `· ${agentsOf(d.tr, n.agents)}${bg && ` · ${bg}`}`),
    h.span
      .id('allNeed')
      .attr('data-testid', TESTID.projectsNeed)
      .children(
        ...(!d.query && n.need > 0
          ? ['· ', stateIcon(h, d, 'waiting'), `${n.need} ${stateWord(d.tr, 'waiting', n.need)}`]
          : []),
      ),
    !side && newGroup(h, d, pick.group),
    fold(h, d, pick.fold),
    h.span.id('views').children(
      h.button
        .id('vList')
        .class(!tiles && 'on')
        .attrs({ 'data-testid': TESTID.projectsViewList, title: names.list })
        .on('click', pick.list)
        .children(now ? h.span.class('vw').children(names.list) : bars(h, tone(!tiles))),
      h.button
        .id('vTiles')
        .class(tiles && 'on')
        .attrs({ 'data-testid': TESTID.projectsViewTiles, title: names.tiles })
        .on('click', pick.tiles)
        .children(
          now
            ? h.span.class('vw').children(names.tiles)
            : tinted(h, d, 'grid', tiles ? 'text' : 'muted', tiles ? '#C9D0DC' : '#8D91A5', 14),
        ),
    ),
  );
};
