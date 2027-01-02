// A project in the view "List" (docs/renderer-inventory.md W3): a row of the table (t2164) in the looks Kermach and Termius
// Dark, the older row of two lines of the themes that went (t27, D-090). The classes are those of the style sheets.
import type { Html } from 'effect/ui/html';
import type { View } from 'effect/ui';
import { ProjectArt, safeColor } from '../shared/icons.ts';
import { isNewLook } from '../shared/look.ts';
import type { StateName } from '../shared/states.ts';
import { stateColor } from '../shared/states.ts';
import { bgOf, failedOf, needOf, shownStates, type Project } from './feed.ts';
import {
  agents,
  asProject,
  background,
  pathParts,
  running,
  state,
  stateIcon,
  states,
  tinted,
  waitBadge,
  type Draw,
  type ProjectActs,
} from './parts.ts';

/** The project's colour and its icon or picture. */
const picture = <M>(h: Html.H<M>, p: Project, size: number) =>
  h.div
    .class('pic', 'ptile')
    .style({ '--p': safeColor(p.color) })
    .children(
      ProjectArt(h, {
        key: p.id,
        props: { icon: p.icon, image: p.image, color: p.color, size },
      }),
    );

/** The names of the columns. In a narrow list the sign stands for the word, which stays in the tooltip (t2171). */
export const tableHead = <M>(h: Html.H<M>, d: Draw) => {
  const { t } = d.tr;
  const column = (cls: string, name: string, sign: View.Content<M>) =>
    h.span
      .class('c', cls)
      .attr('title', name)
      .children(h.span.class('hw').children(name), h.span.class('hg').children(sign));
  return h.div
    .key('head')
    .class('thead')
    .attr('aria-hidden', 'true')
    .children(
      h.div.class('tpic'),
      h.div
        .class('text')
        .children(
          h.div.class('nc').children(t('projects.colProject', 'Project')),
          h.div.class('p').children(t('projects.colFolder', 'Folder')),
        ),
      h.div
        .class('right')
        .children(
          column('cw', t('projects.colWait', 'Waiting'), stateIcon(h, d, 'waiting')),
          column('cr', t('projects.colRun', 'Working'), stateIcon(h, d, 'working')),
          column('cd', t('projects.colDone', 'Done'), stateIcon(h, d, 'done')),
          column('cb', t('projects.colBg', 'Background'), tinted(h, d, 'eye', 'muted', '#8D91A5', 12)),
          column('ca', t('projects.colAgents', 'Agents'), tinted(h, d, 'bot', 'muted', '#8D91A5', 13)),
        ),
    );
};

/** The cells of a row of the table; a column without a number has no cell. */
const cells = <M>(h: Html.H<M>, d: Draw, p: Project) => {
  const n = d.list.counts[p.id] ?? 0;
  const have = shownStates(d.list, p.id);
  const bg = bgOf(d.list, p.id);
  if (!n && !have.length && !bg) return h.div.class('cols0');
  /** The states of one column; with two of them the words do not fit and are hidden. */
  const cell = (cls: string, names: readonly StateName[]) => {
    const here = names.filter((k) => have.includes(k));
    return here.length
      ? h.span.class('c', cls, here.length > 1 && 'two').children(...here.map((k) => state(h, d, p.id, k, 'cell')))
      : null;
  };
  const hidden = (after: boolean) =>
    bg
      ? h.span
          .class('c', 'cb')
          .attr('title', background(d, bg))
          .children(
            h.span
              .class('bg')
              .children(
                after && h.span.class('sep').children(' · '),
                h.span.class('k').children(`${bg}`),
                h.span.class('w').children(` ${d.tr.t('projects.vFone', 'in background')}`),
              ),
          )
      : null;
  const who = agents(h, d, p.id);
  return h.div.class('right').children(
    have.length
      ? h.div
          .class('states')
          .children(
            cell('cw', ['waiting', 'error']),
            cell('cr', ['working']),
            cell('cd', ['done', 'exited']),
            hidden(true),
          )
      : // Tabs without a state yet count as working, with that state's sign.
        h.div.class('status').children(
          n > 0 &&
            h.span
              .class('c', 'cr', 'cs')
              .style({ color: stateColor(d.look, 'working') })
              .children(
                stateIcon(h, d, 'working'),
                h.span.class('k').children(`${n}`),
                h.span.class('w').children(` ${running(d, n)}`),
              ),
          hidden(n > 0),
        ),
    who && h.span.class('c', 'ca').children(who),
  );
};
const tableRow = <M>(h: Html.H<M>, d: Draw, p: Project) =>
  h.div
    .class('row', 'trow', needOf(d.list, p.id) > 0 && 'need', failedOf(d.list, p.id) && 'err', p.id === d.kb && 'kb')
    .children(
      picture(h, p, 16),
      h.div.class('text').children(
        h.div.class('nc').children(h.div.class('n').attr('title', p.name).children(p.name), waitBadge(h, d, p.id)),
        h.div
          .class('p')
          .attr('title', p.path)
          .children(...pathParts(h, p.path)),
      ),
      cells(h, d, p),
    );

/** Two lines: the name and the path on the left, the states and who runs on the right. */
const oldRow = <M>(h: Html.H<M>, d: Draw, p: Project) => {
  const n = d.list.counts[p.id] ?? 0;
  const bg = background(d, bgOf(d.list, p.id));
  const has = shownStates(d.list, p.id).length > 0;
  return h.div
    .class('row', needOf(d.list, p.id) > 0 && 'need', p.id === d.kb && 'kb')
    .children(
      picture(h, p, 18),
      h.div.class('text').children(h.div.class('n').children(p.name), h.div.class('p').children(p.path)),
      waitBadge(h, d, p.id),
      (n > 0 || has || !!bg) &&
        h.div
          .class('right')
          .children(
            has
              ? h.div.class('states').children(...states(h, d, p.id), !!bg && h.span.class('bg').children(` · ${bg}`))
              : h.div
                  .class('status')
                  .children(
                    n > 0 && h.i,
                    n > 0 && `${n} ${running(d, n)}`,
                    !!bg && h.span.class('bg').children(n > 0 ? ` · ${bg}` : bg),
                  ),
            agents(h, d, p.id),
          ),
    );
};

/** `act`: what a click and a right click on the row say (W9, W11). */
export const row = <M>(h: Html.H<M>, d: Draw, p: Project, act: ProjectActs<M>) =>
  asProject((isNewLook(d.look) ? tableRow(h, d, p) : oldRow(h, d, p)).key(p.id), d, p, act);
