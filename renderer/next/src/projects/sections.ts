// The column of the sections (docs/renderer-inventory.md W6, t2155, t2171), from renderer/projects-page.js: "Waiting for reply",
// "Working", "All projects", "Pinned", the groups, "No group", each with how many projects it has. The looks Kermach and
// Termius Dark have it: on the left from 900 px, under that behind the button #secBtn, over the list. Which project is in which
// section is in feed.ts; what a group in the column takes when something is dropped on it, in drag.ts.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command, type View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { Translator } from '../shared/i18n.ts';
import { isNewLook } from '../shared/look.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import { agentsOf } from './counts.ts';
import { held, type Over } from './drag.ts';
import { groupOf, inSection, needOf, NO_GROUP, ofGroup, totalsOf, type List } from './feed.ts';
import { dialogOpen } from './keyboard.ts';
import { stateIcon, tinted, type Draw } from './parts.ts';

const NONE = ofGroup(NO_GROUP);

/** The sections in the order of the column. An empty "Pinned" and "No group" are there only when they are the chosen one. */
export const sectionsOf = (list: List, chosen: string): readonly string[] => [
  'wait',
  'run',
  'all',
  ...['pin', ...list.groups.map((g) => ofGroup(g.id)), NONE].filter(
    (s) => (s !== 'pin' && s !== NONE) || s === chosen || inSection(list, s).length > 0,
  ),
];
/** The section a key goes to from another one; nothing past the ends. */
export const sectionAt = (all: readonly string[], from: string, key: string): string | undefined => {
  const i = all.indexOf(from);
  return key === 'ArrowDown'
    ? all[i + 1]
    : key === 'ArrowUp'
      ? all[i - 1]
      : key === 'Home'
        ? all[0]
        : key === 'End'
          ? all.at(-1)
          : undefined;
};

/** The name of a section. */
export const sectionName = ({ t }: Translator, list: List, section: string): string => {
  if (section === 'wait') return t('projects.secWait', 'Waiting for reply');
  if (section === 'run') return t('projects.secRun', 'Working');
  if (section === 'pin') return t('projects.zakreplennye', 'Pinned');
  if (section === NONE) return t('projects.bezGruppy', 'No group');
  return list.groups.find((g) => g.id === groupOf(section))?.name ?? t('projects.secAll', 'All projects');
};

const icon = <M>(h: Html.H<M>, d: Draw, section: string) =>
  section === 'wait'
    ? stateIcon(h, d, 'waiting')
    : section === 'run'
      ? stateIcon(h, d, 'working')
      : section === 'all'
        ? tinted(h, d, 'layers', 'muted', '#8D91A5', 14)
        : section === 'pin'
          ? tinted(h, d, 'pin', 'muted', '#8D91A5', 14)
          : section === NONE
            ? tinted(h, d, 'folder', 'faint', '#5E6278', 14)
            : tinted(h, d, 'folder', 'muted', '#8D91A5', 14);

/** What the column says. The handlers of a row get the section they stand for. */
export type SideActs<M> = {
  readonly choose: (section: string) => View.Handler<M, Html.PointerPayload>;
  /** A key on a row; undefined: it is not the column's. */
  readonly key: (section: string) => View.Handler<M, Html.KeyPayload>;
  /** A right click on a group, at a point. */
  readonly menu: (group: string, x: number, y: number) => M;
  /** The button "⋯" of a group. */
  readonly more: (section: string) => M;
};

/** The rows. While a search runs none is chosen: what is shown is from all the projects, and the counts stay. */
export const sideList = <M>(
  h: Html.H<M>,
  d: Draw,
  o: {
    /** The row that Tab goes to, when the arrows moved it; '' is the chosen one. */
    readonly tab: string;
    readonly over: Over | null;
    /** A group is carried, not a project: the mark of the place is another. */
    readonly order: boolean;
  },
  act: SideActs<M>,
) => {
  const item = (section: string) => {
    const group = groupOf(section);
    const own = group !== NO_GROUP ? group : '';
    const items = inSection(d.list, section);
    const name = sectionName(d.tr, d.list, section);
    const on = !d.query && section === d.section;
    const stop = o.tab || (d.query ? 'all' : d.section);
    const lit = o.over?.place === 'side' && !!group && o.over.key === group;
    return h.div
      .key(section)
      .class('si', section === 'wait' && 'wait', own && 'grp', on && 'on', lit && (o.order ? 'gdrop' : 'drop'))
      .attrs({
        'data-testid': TESTID.projectsSideItem,
        role: 'option',
        'aria-selected': `${on}`,
        tabindex: section === stop ? '0' : '-1',
        'data-sec': section,
        'data-gid': own || undefined,
        'data-drop': group ? '1' : undefined,
        title: group || section === 'pin' ? `${name} · ${agentsOf(d.tr, totalsOf(d.list, items).agents)}` : name,
      })
      .on('click', act.choose(section))
      .on('keydown', act.key(section), { preventDefault: true })
      .on('contextmenu', ({ x, y }) => (own ? act.menu(own, x, y) : undefined), { preventDefault: 'always' })
      .children(
        h.span.class('ic').children(icon(h, d, section)),
        h.span.class('nm').children(name),
        own && items.some((p) => needOf(d.list, p.id) > 0) && h.i.class('nd'),
        h.span.class('cn').children(`${items.length}`),
        own &&
          h.span
            .class('more')
            .attrs({
              'data-testid': TESTID.projectsSideMore,
              role: 'button',
              title: d.tr.t('projects.secMore', 'Group menu'),
            })
            .on('click', act.more(section))
            .children(sign(h, 'more', 15)),
      );
  };
  return sectionsOf(d.list, d.section).flatMap((s) =>
    s === 'all' ? [h.div.key('sep').class('sep').attr('role', 'separator'), item(s)] : [item(s)],
  );
};

/** The button that opens the column in a narrow window. `open`: null until it was opened once. */
export const sideButton = <M>(h: Html.H<M>, d: Draw, open: boolean | null, press: View.Handler<M, any>) =>
  h.button
    .id('secBtn')
    .class('tool')
    .attrs({
      'data-testid': TESTID.projectsSideOpen,
      'aria-haspopup': 'listbox',
      'aria-controls': 'secs',
      'aria-expanded': open === null ? undefined : `${open}`,
      title: d.tr.t('projects.secBtn', 'Sections'),
    })
    .on('click', press)
    .children(tinted(h, d, 'sidebar', 'text', '#C9D0DC', 14));

/** A section with no project: what comes here and how, and the way to "All projects". */
export const sideEmpty = <M>(h: Html.H<M>, d: Draw, all: View.Handler<M, any>) => {
  const { t } = d.tr;
  const why =
    d.section === 'wait'
      ? t('projects.emptyWait', 'No agent is waiting for a reply right now.')
      : d.section === 'run'
        ? t('projects.emptyRun', 'No agent is working right now.')
        : d.section === 'pin'
          ? t('projects.emptyPin', 'No pinned projects. To pin a project, right-click it.')
          : t('projects.emptyGroup', 'This group has no projects. Drag a project here from “All projects”.');
  return h.div
    .key('sec-empty')
    .class('emptyBox')
    .children(
      h.div.class('epic'),
      h.div.class('secEmpty').attr('data-testid', TESTID.projectsSideEmpty).children(why),
      h.button
        .class('bbtn', 'eact')
        .attrs({ 'data-testid': TESTID.projectsSideAll, 'data-go': 'all' })
        .on('click', all)
        .children(t('projects.secAll', 'All projects')),
    );
};

/** The column of the page; nothing where there is no page (a test). */
const rows = (): readonly HTMLElement[] => [
  ...(globalThis.document?.getElementById?.('secList')?.querySelectorAll<HTMLElement>('.si') ?? []),
];
const rowOf = (section: string): HTMLElement | undefined => rows().find((el) => el.dataset['sec'] === section);

/**
 * The column over the list, for as long as it is open in a narrow window: the class that shows it, the focus on its row, and
 * what closes it — Esc, and a press outside it. Esc is the search's again after that; while a menu or a dialog is
 * open, or something is held by the mouse, it is theirs. `escaped`: the focus goes back to the search.
 */
export const overList: Stream.Stream<{ readonly escaped: boolean }> = Stream.callback<{ readonly escaped: boolean }>(
  (queue: Queue.Queue<{ readonly escaped: boolean }, Cause.Done>) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;
      const body = document.body as HTMLElement | undefined;
      body?.classList.add('secsOpen');
      yield* Effect.addFinalizer(() => Effect.sync(() => body?.classList.remove('secsOpen')));
      // The class first: what is not shown takes no focus.
      (rows().find((el) => el.tabIndex === 0) ?? rows()[0])?.focus();
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Escape' || dialogOpen() || held()) return;
          e.preventDefault();
          e.stopPropagation();
          Queue.offerUnsafe(queue, { escaped: true });
        },
        { capture: true, signal },
      );
      window.addEventListener(
        'mousedown',
        (e) => {
          const el = e.target as HTMLElement | null;
          if (!el?.closest?.('#secs, #secBtn, .dlg-menu-back, .dlg-back')) Queue.offerUnsafe(queue, { escaped: false });
        },
        { capture: true, signal },
      );
    }),
);

/** Moves the focus to a row of the column: the arrows, Home and End. */
export class FocusSection extends Command.Service<FocusSection>()('kermach/ProjectsFocusSection', {
  args: { section: Schema.String },
  success: Schema.Void,
  // Nothing here fails; the type is for Command.match, which asks for both ways.
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ section }) => Effect.sync(() => rowOf(section)?.focus())));
}

/** Where the menu of a group opens without a right click: under its button "⋯", or at its row for the keys. */
export class MenuSpot extends Command.Service<MenuSpot>()('kermach/ProjectsMenuSpot', {
  args: { section: Schema.String, at: Schema.Literals(['more', 'row']) },
  success: Schema.Struct({ x: Schema.Finite, y: Schema.Finite }),
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ section, at }) =>
      Effect.sync(() => {
        const row = rowOf(section);
        const r = (at === 'more' ? row?.querySelector('.more') : row)?.getBoundingClientRect();
        if (!r) return { x: 0, y: 0 };
        return at === 'more' ? { x: r.left, y: r.bottom + 4 } : { x: r.left + 16, y: r.bottom };
      }),
    ),
  );
}

/** A chosen section is shown from its top. */
export class ListToTop extends Command.Service<ListToTop>()('kermach/ProjectsListToTop', {
  success: Schema.Void,
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      Effect.sync(() => {
        const list = globalThis.document?.getElementById?.('list');
        if (list) list.scrollTop = 0;
      }),
    ),
  );
}

/** The column itself. Its place is there in every look; the older ones have nothing in it, and it is not shown. */
export const side = <M>(
  h: Html.H<M>,
  tr: Translator,
  d: Draw | null,
  rowsOf: (d: Draw) => ReturnType<typeof sideList<M>>,
  bottom: View.Content<M> | false | null,
) =>
  h.nav
    .id('secs')
    .attrs({ 'data-testid': TESTID.projectsSide, 'aria-label': tr.t('projects.secsLabel', 'Sections') })
    .children(
      h.div
        .id('secList')
        .attr('role', 'listbox')
        .children(...(d && isNewLook(d.look) ? rowsOf(d) : [])),
      bottom,
    );
