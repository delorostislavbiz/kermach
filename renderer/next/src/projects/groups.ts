// The groups of the projects window (docs/renderer-inventory.md W7 and §7.2, t774, t2155), from renderer/projects-page.js: the
// buttons "New group" and "Collapse unpinned", the menu of a group, its new name, the question before it is deleted.
// The page keeps one of them open at a time (`Popup`) and draws it at its root. PR 10 adds the menu of a project there.
import type { View } from 'effect/ui';
import { Schema } from 'effect';
import type { Html } from 'effect/ui/html';
import { Confirm } from '../shared/confirm.ts';
import type { Translator } from '../shared/i18n.ts';
import { isNewLook, toneOf, type LookValue } from '../shared/look.ts';
import { Menu, type MenuEntry } from '../shared/menu.ts';
import { Rename } from '../shared/rename.ts';
import { TESTID } from '../shared/testids.ts';
import { blocksOf, type List } from './feed.ts';
import { tinted, type Draw } from './parts.ts';

const Group = { id: Schema.String, name: Schema.String };
/** What is open over the page. The group is the one that was pressed, as it was then. */
export const Popup = Schema.TaggedUnion({
  /** The menu of a group, at a point; `up`, `down`: whether it has where to go. */
  Menu: { ...Group, x: Schema.Finite, y: Schema.Finite, up: Schema.Boolean, down: Schema.Boolean },
  /** The name of a new group. */
  New: {},
  Rename: Group,
  /** `projects`: how many are in it. They are not deleted: they stay in the list, under "No group". */
  Remove: { ...Group, projects: Schema.Finite },
});
export type Popup = typeof Popup.Type;

/** The menu of a group at a point, or nothing when the group is gone. */
export const menuOf = (list: List, id: string, x: number, y: number): Popup | null => {
  const i = list.groups.findIndex((g) => g.id === id);
  const group = list.groups[i];
  return group
    ? Popup.cases.Menu.make({ id, name: group.name, x, y, up: i > 0, down: i < list.groups.length - 1 })
    : null;
};
const itemsOf = ({ t }: Translator, look: LookValue, p: typeof Popup.cases.Menu.Type): readonly MenuEntry[] => [
  ...(isNewLook(look) ? [{ head: t('projects.menuGroup', 'Group') }] : []),
  { id: 'rename', label: t('common.rename', 'Rename'), icon: 'pen' },
  ...(p.up ? [{ id: 'up', label: t('projects.vyshe', 'Move up'), icon: 'up' }] : []),
  ...(p.down ? [{ id: 'down', label: t('projects.nizhe', 'Move down'), icon: 'down' }] : []),
  '-',
  { id: 'remove', label: t('projects.udalitGruppu', 'Delete group'), icon: 'trash', danger: true },
];

/** What is open, for the root of the page. `null` and `false` in the answers are "cancelled". */
export const popup = <M>(
  h: Html.H<M>,
  d: { readonly tr: Translator; readonly look: LookValue },
  open: Popup,
  say: {
    readonly chose: (id: string | null) => M;
    readonly named: (name: string | null) => M;
    readonly agreed: (yes: boolean) => M;
  },
) => {
  const { t } = d.tr;
  return Popup.match(open, {
    Menu: (p) =>
      Menu(h, {
        key: 'menu',
        props: { x: p.x, y: p.y, items: itemsOf(d.tr, d.look, p) },
        onEmit: { Closed: ({ id }) => say.chose(id) },
      }),
    New: () =>
      Rename(h, {
        key: 'new-group',
        props: { title: t('projects.novayaGruppa', 'New group'), value: '' },
        onEmit: { Closed: ({ name }) => say.named(name) },
      }),
    Rename: ({ name: value }) =>
      Rename(h, {
        key: 'rename-group',
        props: { title: t('projects.pereimenovatGruppu', 'Rename group'), value, icon: 'layers' },
        onEmit: { Closed: ({ name }) => say.named(name) },
      }),
    Remove: ({ name, projects: n }) =>
      Confirm(h, {
        key: 'remove-group',
        props: {
          title: t('projects.udalitGruppu', 'Delete group'),
          text: t('projects.udalitGruppuName', 'Delete group “{name}”?', { name }),
          note: n
            ? t('projects.proektyOstanutsya', 'Projects stay in the list, under “No group”: {n}.', { n })
            : t('projects.vGruppeNetProektov', 'The group has no projects.'),
          ok: t('projects.udalit', 'Delete'),
          danger: true,
        },
        onEmit: { Closed: ({ yes }) => say.agreed(yes) },
      }),
  });
};

/** "New group": at the bottom of the column, or in the line of counts when the column is not there (t2171). */
export const newGroup = <M>(h: Html.H<M>, d: Draw, press: View.Handler<M, any>) =>
  h.button
    .id('newGroup')
    .class('tool')
    .attrs({
      'data-testid': TESTID.projectsNewGroup,
      title: d.tr.t(
        'projects.sozdatGruppu',
        'Create a group; move projects into it from the project menu or by dragging',
      ),
    })
    .on('click', press)
    .children(
      h.span.id('groupIcon').children(tinted(h, d, 'plus', 'text', '#C9D0DC', 12)),
      h.span(d.tr.t('projects.novayaGruppa', 'New group')),
    );

/** Whether every block that can be collapsed is; `null` when there is none in view. */
export const allShut = (d: Pick<Draw, 'list' | 'query'>): boolean | null => {
  const keys = blocksOf(d.list, {}, d.query).flatMap((b) => b.key || []);
  return keys.length ? keys.every((k) => d.list.collapsed.includes(k)) : null;
};
/** "Collapse unpinned" and, when all of them are, "Expand all". Only "All projects" has something to collapse (t2155). */
export const fold = <M>(h: Html.H<M>, d: Draw, press: View.Handler<M, any>) => {
  const { t } = d.tr;
  const shut = allShut(d);
  return h.button
    .id('fold')
    .class('tool')
    .attrs({
      'data-testid': TESTID.projectsFold,
      // What a click does, apart from the words: those are in the person's language (t731).
      'data-all-shut': shut ? '1' : '',
      title: d.query ? t('projects.pokaIdetPoiskGruppy', 'Groups don’t collapse while searching') : '',
      hidden: d.section === 'all' ? undefined : '',
    })
    .disabled(!!d.query || shut === null)
    .on('click', press)
    .children(
      h
        .el('svg')
        .attrs({ width: '12', height: '12', viewBox: '0 0 12 12' })
        .children(
          h.el('path').attrs({
            d: shut ? 'M3 2.5L6 5.5l3-3M3 5.5L6 8.5l3-3' : 'M3 6.5L6 3.5l3 3M3 9.5L6 6.5l3 3',
            fill: 'none',
            stroke: toneOf(d.look, 'text', '#C9D0DC'),
            'stroke-width': '1.3',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          }),
        ),
      h.span(
        shut ? t('projects.razvernutVse', 'Expand all') : t('projects.svernutNezakreplennye', 'Collapse unpinned'),
      ),
    );
};
