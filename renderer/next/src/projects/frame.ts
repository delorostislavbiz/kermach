// The root of the projects window (docs/renderer-inventory.md W1–W3, W5, W10, W14, W15, W20): the window's buttons, the line of
// counts, the notice and the list. The ids and classes are those of the style sheets of 1.3.0, which the page loads as
// they are (docs/renderer-design.md §8.2); the testids are beside them.
// The search stands in #bar with the keys of the list (keyboard.ts) and the zoom, and the header after it (header.ts). The
// sections are in #secs (sections.ts), the groups in groups.ts, the drag in drag.ts. The menu of a project (project-menu.ts) and
// what adds one (add-project.ts) are drawn at the root, as the menu of a group is.
import { Layer, Option, Schema, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Command, Component, Subscription, UiAtom, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import * as P from '../adapter/projects.ts';
import { WindowClose, WindowMaximize, WindowMinimize } from '../adapter/windows.ts';
import { Lang, translator, type Translator } from '../shared/i18n.ts';
import { isMac, mod, zoom } from '../shared/keys.ts';
import { isNewLook, Look, type LookValue } from '../shared/look.ts';
import { mediaAtom } from '../shared/media.ts';
import { Settings, SettingsChange, zoomPatch } from '../shared/settings.ts';
import { TESTID, type TestId } from '../shared/testids.ts';
import { waiting } from './asks.ts';
import { addButtons, AddProject, How } from './add-project.ts';
import { counts } from './counts.ts';
import { DragSays, drags, ghost, Over, projectHeld } from './drag.ts';
import { firstRun } from './empty.ts';
import {
  blocksOf,
  groupOf,
  idsOf,
  NO_GROUP,
  ProjectValue,
  queryOf,
  sectionNow,
  seeNew,
  type List,
  type Project,
  type Seen,
} from './feed.ts';
import { allShut, menuOf, newGroup, Popup, popup } from './groups.ts';
import { ProjectsHeader } from './header.ts';
import { AgentsDialog } from '../shared/agents-dialog.ts';
import { SettingsWindow } from '../shared/settings/dialog.ts';
import { Box, dialogOpen, focusOnList, inDialog, isArrow, nextOf, ReadBoxes, Reveal } from './keyboard.ts';
import { feed, listClass } from './list.ts';
import { errorText, notice } from './notice.ts';
import { nothing, searchBar } from './search.ts';
import { byMouse, clickNumber, counting, opens } from './open.ts';
import { resorts } from './order.ts';
import { FreshProject, tinted } from './parts.ts';
import { ProjectMenu } from './project-menu.ts';
import {
  FocusSection,
  ListToTop,
  MenuSpot,
  overList,
  sectionAt,
  sectionsOf,
  side,
  sideEmpty,
  sideList,
} from './sections.ts';

const SearchBox = Html.ref('ProjectsSearch', 'input');
const AddBox = Html.ref('ProjectsAddMenu', 'button');

/** A menu or a dialog with its work, from the press to main's last answer (project-menu.ts, add-project.ts). */
const Task = Schema.TaggedUnion({
  Project: { key: Schema.Finite, project: ProjectValue, x: Schema.Finite, y: Schema.Finite },
  Add: { key: Schema.Finite, how: How },
  /** "Settings" of the header, and the window of the agents that "Settings" leads to (shared/settings/dialog.ts). */
  Settings: { key: Schema.Finite },
  Agents: { key: Schema.Finite, focus: Schema.String },
});
type Task = typeof Task.Type;

/** Whether the column of the sections has its place; under 900 px it is behind a button (t2171). */
export const Wide = UiAtom.share(mediaAtom('(min-width: 900px)'), { name: 'Wide', schema: Schema.Boolean });

export const ProjectsMessage = UiSchema.TaggedEnum({
  /** The list came, for the first time or again. */
  Listed: {},
  Resorted: {},
  Waited: { counts: Schema.Record(Schema.String, Schema.Finite) },
  Seen: { visible: Schema.Boolean },
  /** The search field: its text, Esc in it, the button "Clear search". */
  Typed: { value: Schema.String },
  ClearedSearch: {},
  ClickedClear: {},
  /** A click on a project; `n` is its place in the series of clicks (open.ts). */
  ClickedRow: { id: Schema.String, n: Schema.Finite },
  /** An arrow key; `Moved` is the same with where the tiles stand. */
  Arrow: { key: Schema.String },
  Moved: { key: Schema.String, boxes: Schema.Array(Box) },
  PressedEnter: {},
  /** Ctrl K: the focus into the search field, then its text selected. */
  FocusSearch: {},
  /** The header has been fitted into its width (fit.ts). */
  Fitted: { narrow: Schema.Boolean },
  Zoomed: { dir: Schema.Literals([1, -1, 0]) },
  PickedMode: { mode: Schema.Literals(['list', 'tiles']) },
  SetMode: { mode: Schema.String },
  /** A section: a click of the mouse, a click that a script makes, a key, the button "All projects" of an empty one. */
  Chose: { section: Schema.String, by: Schema.Literals(['mouse', 'script', 'key', 'button']) },
  /** An arrow, Home or End in the column. */
  Walked: { from: Schema.String, key: Schema.String },
  /** The column over the list, in a narrow window. */
  ClickedSections: {},
  LeftSections: { escaped: Schema.Boolean },
  Widened: {},
  /** A click on the heading of a block, the button "Collapse unpinned", and what is collapsed after that. */
  Collapse: { key: Schema.String, shut: Schema.Boolean },
  ClickedFold: {},
  SetCollapsed: { collapsed: Schema.Array(Schema.String), turned: Schema.String },
  /** The menu of a group: where it opens, what was chosen in it, and the two dialogs. */
  AskedMenu: { section: Schema.String, at: Schema.Literals(['more', 'row']) },
  OpenedMenu: { group: Schema.String, x: Schema.Finite, y: Schema.Finite },
  ChoseInMenu: { id: Schema.NullOr(Schema.String) },
  ClickedNewGroup: {},
  Named: { name: Schema.NullOr(Schema.String) },
  Agreed: { yes: Schema.Boolean },
  /** The mouse carries something (drag.ts); `Regrouped`: the project is in the group `key` now. */
  Dragged: { says: DragSays },
  Regrouped: { key: Schema.String },
  FoundOrca: { has: Schema.Boolean },
  ClickedOrca: {},
  /** "+ Project", and where its menu opens. */
  ClickedAddMenu: {},
  Add: { how: How },
  RightClicked: { project: ProjectValue, x: Schema.Finite, y: Schema.Finite },
  /** A menu or a dialog began a new attempt; it is done with its work. */
  Began: {},
  Ended: { key: Schema.Finite },
  /** "Settings" of the header; "Settings" asked for the window of the agents in its own place. */
  OpenedSettings: {},
  OpenedAgents: { key: Schema.Finite, focus: Schema.String },
  /** A project was added or made: it is shown. `expand`: in an open block; `Expanded` is main's answer to that, null when it failed. */
  Added: { project: ProjectValue, expand: Schema.Boolean },
  /** A copy was made: it opens when the list has it. */
  Copied: { id: Schema.String },
  Expanded: { collapsed: Schema.NullOr(Schema.Array(Schema.String)) },
  Failed: { text: Schema.String },
  ClosedNotice: {},
  ClickedMinimize: {},
  ClickedMaximize: {},
  ClickedClose: {},
  Done: {},
});
const Msg = ProjectsMessage;

/** The id of a project at a click: the place of the click in its series is read when the click comes (open.ts). */
const openProject = (id: string) =>
  P.ProjectOpen.make({ payload: id }).pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }));
/** Brings the project into view and the focus back to the search field. */
const reveal = (id: string) => Reveal.make({ id }).pipe(Command.match(done));
const focusSearch = () => HtmlCommand.focus(SearchBox, () => Msg.Done());
/** What the window shows of main's answer: three parts of it the person may have changed since, and main sends no event then. */
type Shown = { readonly list: List; readonly seen: Seen; readonly section: string };
const showing = (
  m: {
    readonly mode: string | null;
    readonly collapsed: readonly string[] | null;
    readonly section: string | null;
    readonly seen: Seen;
  },
  answer: List,
  look: LookValue,
): Shown => ({
  list: { ...answer, mode: m.mode ?? answer.mode, collapsed: m.collapsed ?? answer.collapsed },
  seen: m.seen,
  section: isNewLook(look) ? sectionNow(answer, m.section ?? answer.section) : 'all',
});
/** What is open over the page, and what is carried, is not a part of the list: the legacy page forgets the rest with each drawing. */
const DRAWN = { turned: '', tab: '' } as const;
/** The list as it is shown, for `update`; null before the first one. */
const shownOf = ($: {
  readonly model: Parameters<typeof showing>[0];
  readonly queries: { readonly list: AsyncResult.AsyncResult<List, unknown> };
  readonly reads: { readonly look: LookValue };
}): Shown | null =>
  AsyncResult.isSuccess($.queries.list) ? showing($.model, $.queries.list.value, $.reads.look) : null;
/** The projects in view, in the order of the page: where the arrow keys can stand. */
const inView = (now: Shown | null, query: string): readonly string[] =>
  now ? idsOf(blocksOf(now.list, now.seen, queryOf(query), now.section)) : [];

/** Opens one more task; its key is its own among those that are open. */
const start = (tasks: readonly Task[], make: (key: number) => Task): readonly Task[] => [
  ...tasks,
  make(1 + Math.max(0, ...tasks.map((c) => c.key))),
];
const hasProject = (list: List, id: string): boolean => list.projects.some((p) => p.id === id);
/** Whether the project that was added can be scrolled to now. */
const toShow = (fresh: { id: string; scroll: boolean; expanding: boolean }, list: List): boolean =>
  fresh.scroll && !fresh.expanding && hasProject(list, fresh.id);
/** Scrolls the list to the project that was added. */
const showFresh = () => HtmlCommand.scrollIntoView(FreshProject, () => Msg.Done(), { block: 'nearest' });

const failed = (error: Parameters<typeof errorText>[0]) => Msg.Failed({ text: errorText(error) });
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };
/** A command about a group. After it main says `projects:changed`, and the list is asked again. */
const orError = { onSuccess: () => Msg.Done(), onFailure: failed };
/** Collapses or expands blocks. One of them alone turns its arrow. */
const collapse = (keys: readonly string[], shut: boolean) =>
  P.ProjectsCollapse.make({ payload: [keys, shut] }).pipe(
    Command.match({
      onSuccess: ({ collapsed }) => Msg.SetCollapsed({ collapsed, turned: keys.length === 1 ? (keys[0] ?? '') : '' }),
      onFailure: failed,
    }),
  );

/** What the mouse carries. `was`: the list when the drag began, which is shown until it ends. */
const Carried = Schema.Struct({
  kind: Schema.Literals(['project', 'group']),
  id: Schema.String,
  name: Schema.String,
  x: Schema.Finite,
  y: Schema.Finite,
  over: Schema.NullOr(Over),
  was: Schema.declare((u): u is Shown => typeof u === 'object' && u !== null),
});

/** The title of the window, by which it is dragged, and its own buttons. The style sheet hides the buttons on macOS. */
const titleBar = (h: Html.H<typeof Msg.Type>, tr: Translator, look: LookValue) => {
  const button = (
    id: string,
    testid: TestId,
    title: string,
    press: typeof Msg.Type,
    shape: 'path' | 'rect',
    attrs: Readonly<Record<string, string>>,
  ) =>
    h.div
      .id(id)
      .attrs({ 'data-testid': testid, title })
      .on('click', press)
      .children(
        h
          .el('svg')
          .attrs({ width: '10', height: '10', viewBox: '0 0 10 10' })
          .children(h.el(shape).attrs({ ...attrs, stroke: 'currentColor', 'stroke-width': '1' })),
      );
  const box = { x: '.5', y: '.5', width: '9', height: '9', fill: 'none' };
  const cross = { d: 'M0 0l10 10M10 0L0 10' };
  return h.div.id('title').children(
    h.div
      .class('name')
      .children(
        h.span.id('appIcon').children(tinted(h, { look }, 'terminal', 'accent', '#21B568', 14)),
        h.span('Kermach'),
        h.span.class('muted').children(tr.t('projects.proekty', '— Projects')),
      ),
    h.div.class('btns').children(
      button('min', TESTID.projectsMinimize, tr.t('common.minimize', 'Minimize'), Msg.ClickedMinimize(), 'path', {
        d: 'M0 5h10',
      }),
      button('max', TESTID.projectsMaximize, tr.t('common.maximize', 'Maximize'), Msg.ClickedMaximize(), 'rect', box),
      button('close', TESTID.projectsClose, tr.t('common.close', 'Close'), Msg.ClickedClose(), 'path', cross),
    ),
  );
};

const ProjectsNoDeps = Html.component({
  name: 'Projects',
  model: Schema.Struct({
    /** When each project was opened last, as the order of the list knows it (feed.ts). */
    seen: Schema.Record(Schema.String, Schema.String),
    /** The answer of `projects:mode`, until the next list: main sends no event after it. */
    mode: Schema.NullOr(Schema.String),
    /** The answer of the last `projects:collapse`: main keeps the same, and no one else changes it. */
    collapsed: Schema.NullOr(Schema.Array(Schema.String)),
    /** The section, saved by main: taken from the first list, then the window's own. */
    section: Schema.NullOr(Schema.String),
    /** The group whose arrow turns, and the row of the column that Tab goes to, '' for the chosen one: until the next drawing. */
    turned: Schema.String,
    tab: Schema.String,
    /** The column is open over the list; null until the first time. */
    column: Schema.NullOr(Schema.Boolean),
    popup: Schema.NullOr(Popup),
    drag: Schema.NullOr(Carried),
    error: Schema.String,
    orca: Schema.Boolean,
    /** How many conversations wait for the person, by project (asks.ts). */
    waits: Schema.Record(Schema.String, Schema.Finite),
    visible: Schema.Boolean,
    /** The text of the search field, as typed. */
    query: Schema.String,
    /** The project the arrow keys stand on, '' none. It stays through a new list: it is the id. */
    kb: Schema.String,
    /** The hint "Ctrl K" is hidden: the search field is under 240 px wide. */
    narrow: Schema.Boolean,
    /** The cards come in one after another: not yet, now, or they have. */
    cards: Schema.Literals(['new', 'appear', 'shown']),
    /** The project added last; it keeps its mark until the next one. `scroll`: it is to be scrolled to, when the list has it and the block it is in is open (`expanding`). */
    fresh: Schema.Struct({ id: Schema.String, scroll: Schema.Boolean, expanding: Schema.Boolean }),
    /** The copies that open with the list that has them. */
    copies: Schema.Array(Schema.String),
    tasks: Schema.Array(Task),
  }),
  message: ProjectsMessage,
  reads: {
    lang: Lang,
    look: Look,
    wide: { provider: Wide, onChange: () => Msg.Widened() },
    settings: Settings,
  },
  queries: {
    list: {
      query: P.ProjectsList,
      args: () => ({}),
      // While the list is asked again the result is still the one before: what the person has chosen since stays.
      onChange: (result) => (AsyncResult.isSuccess(result) && !result.waiting ? Msg.Listed() : undefined),
    },
  },
}).make({
  init: ($) =>
    $.set({
      seen: {},
      mode: null,
      collapsed: null,
      section: null,
      turned: '',
      tab: '',
      column: null,
      popup: null,
      drag: null,
      error: '',
      orca: false,
      waits: {},
      visible: false,
      query: '',
      kb: '',
      narrow: false,
      cards: 'new',
      fresh: { id: '', scroll: false, expanding: false },
      copies: [],
      tasks: [],
    }).run(
      P.OrcaHas.make().pipe(
        Command.match({
          onSuccess: (has) => Msg.FoundOrca({ has: has === true }),
          onFailure: () => Msg.Done(),
        }),
      ),
    ),
  update: {
    Listed: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      const { seen, cards, visible, mode, section, turned, tab, fresh, copies } = $.model;
      const next = {
        ...DRAWN,
        seen: seeNew(seen, list.value.projects),
        mode: null,
        section: section ?? list.value.section,
        cards: cards === 'new' ? (visible ? 'appear' : 'new') : 'shown',
      } as const;
      const made = copies.filter((id) => hasProject(list.value, id));
      const show = toShow(fresh, list.value);
      if (show || made.length)
        return $.evolve({
          ...next,
          ...(show && { fresh: { ...fresh, scroll: false } }),
          copies: copies.filter((id) => !made.includes(id)),
        }).run(...(show ? [showFresh()] : []), ...made.map(openProject));
      // The list itself has drawn the page: the same Model again would draw it twice.
      return next.seen === seen && mode === null && next.cards === cards && section !== null && !turned && !tab
        ? $.model
        : $.evolve(next);
    },
    Resorted: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      const { cards } = $.model;
      return $.evolve({ ...DRAWN, seen: seeNew({}, list.value.projects), cards: cards === 'new' ? 'new' : 'shown' });
    },
    Waited: ($, { counts: waits }) => $.evolve({ waits }),
    // Focus goes to the search field from code, not by the attribute `autofocus` (the console would warn, t897).
    Seen: ($, { visible }) => $.evolve({ visible }).run(focusSearch()),
    Typed: ($, { value }) => $.evolve({ ...DRAWN, query: value, kb: '' }),
    ClearedSearch: ($) => $.evolve({ ...DRAWN, query: '', kb: '' }),
    ClickedClear: ($) => $.evolve({ ...DRAWN, query: '', kb: '' }).run(focusSearch()),
    // The second click of a double click opens nothing (t2168); a failed opening says nothing, as before.
    ClickedRow: ($, { id, n }) => (opens(n) ? $.run(openProject(id)) : $.model),
    PressedEnter: ($) => {
      const ids = inView(shownOf($), $.model.query);
      return $.model.kb && ids.includes($.model.kb) ? $.run(openProject($.model.kb)) : $.model;
    },
    Arrow: ($, { key }) => {
      const now = shownOf($);
      const ids = inView(now, $.model.query);
      if (!isArrow(key) || !ids.length || !now) return $.model;
      const tiles = now.list.mode === 'tiles';
      // Up and down in the tiles need to know where they stand; a list is one column, the order says it.
      return tiles && (key === 'ArrowUp' || key === 'ArrowDown') && ids.includes($.model.kb)
        ? $.run(
            ReadBoxes.make().pipe(
              Command.match({ onSuccess: (boxes) => Msg.Moved({ key, boxes }), onFailure: () => Msg.Done() }),
            ),
          )
        : $.evolve({ kb: nextOf(ids, $.model.kb, key) ?? '' }).run(reveal(nextOf(ids, $.model.kb, key) ?? ''));
    },
    Moved: ($, { key, boxes }) => {
      if (!isArrow(key)) return $.model;
      const kb = nextOf(inView(shownOf($), $.model.query), $.model.kb, key, boxes) ?? '';
      return $.evolve({ kb }).run(reveal(kb));
    },
    FocusSearch: ($) =>
      $.run(
        HtmlCommand.focus(SearchBox, () => Msg.Done()),
        HtmlCommand.select(SearchBox, () => Msg.Done()),
      ),
    Fitted: ($, { narrow }) => ($.model.narrow === narrow ? $.model : $.evolve({ narrow })),
    Zoomed: ($, { dir }) => {
      const cur = $.reads.settings;
      return cur ? $.run(SettingsChange.make({ patch: zoomPatch(cur, dir) }).pipe(Command.match(done))) : $.model;
    },
    PickedMode: ($, { mode }) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list) || ($.model.mode ?? list.value.mode) === mode) return $.model;
      return $.run(
        P.ProjectsMode.make({ payload: [mode] }).pipe(
          Command.match({
            onSuccess: (answer) => Msg.SetMode({ mode: answer.mode }),
            onFailure: failed,
          }),
        ),
      );
    },
    SetMode: ($, { mode }) => $.evolve({ ...DRAWN, mode }),
    // A section chosen during a search ends the search: the person left what it found.
    Chose: ($, { section, by }) => {
      const open = $.model.column === true;
      const focus = by === 'mouse' || (by === 'key' && open);
      const shut = open && by !== 'button' ? { column: false } : {};
      const same = section === ($.model.section ?? '') && !$.model.query;
      const commands = focus ? [focusSearch()] : [];
      return same
        ? $.evolve(shut).run(...commands)
        : $.evolve({ ...DRAWN, ...shut, query: '', kb: '', section }).run(
            ListToTop.make().pipe(Command.match(done)),
            P.ProjectsSection.make({ payload: [section] }).pipe(Command.match(orError)),
            ...commands,
          );
    },
    Walked: ($, { from, key }) => {
      const now = shownOf($);
      const to = now && sectionAt(sectionsOf(now.list, now.section), from, key);
      return to ? $.evolve({ tab: to }).run(FocusSection.make({ section: to }).pipe(Command.match(done))) : $.model;
    },
    // Wide enough for the column, or in a look without it, there is nothing to open.
    ClickedSections: ($) =>
      $.model.column
        ? $.evolve({ column: false })
        : isNewLook($.reads.look) && !$.reads.wide
          ? $.evolve({ column: true })
          : $.model,
    LeftSections: ($, { escaped }) =>
      escaped ? $.evolve({ column: false }).run(focusSearch()) : $.evolve({ column: false }),
    Widened: ($) => $.evolve({ ...DRAWN, ...($.model.column ? { column: false } : {}) }),
    Collapse: ($, { key, shut }) => $.run(collapse([key], shut)),
    // All the groups and "No group", an empty one too: only what is pinned stays in view.
    ClickedFold: ($) => {
      const now = shownOf($);
      if (!now) return $.model;
      const keys = [...now.list.groups.map((g) => g.id), NO_GROUP];
      return $.run(collapse(keys, !allShut({ list: now.list, query: queryOf($.model.query) })));
    },
    SetCollapsed: ($, { collapsed, turned }) => $.evolve({ ...DRAWN, collapsed, turned }),
    AskedMenu: ($, { section, at }) =>
      $.run(
        MenuSpot.make({ section, at }).pipe(
          Command.match({
            onSuccess: ({ x, y }) => Msg.OpenedMenu({ group: groupOf(section), x, y }),
            onFailure: () => Msg.Done(),
          }),
        ),
      ),
    OpenedMenu: ($, { group, x, y }) => {
      const now = shownOf($);
      const menu = now && menuOf(now.list, group, x, y);
      return menu ? $.evolve({ error: '', popup: menu }) : $.model;
    },
    ChoseInMenu: ($, { id: chosen }) => {
      const at = $.model.popup;
      if (at?._tag !== 'Menu') return $.model;
      const { id, name } = at;
      if (chosen === 'rename') return $.evolve({ popup: Popup.cases.Rename.make({ id, name }) });
      if (chosen === 'remove') {
        const projects = shownOf($)?.list.projects.filter((p) => p.group === id).length ?? 0;
        return $.evolve({ popup: Popup.cases.Remove.make({ id, name, projects }) });
      }
      const closed = $.evolve({ popup: null });
      return chosen === 'up' || chosen === 'down'
        ? closed.run(P.GroupMove.make({ payload: [id, chosen === 'up' ? -1 : 1] }).pipe(Command.match(orError)))
        : closed;
    },
    ClickedNewGroup: ($) => $.evolve({ error: '', popup: Popup.cases.New.make({}) }),
    Named: ($, { name }) => {
      const at = $.model.popup;
      const closed = $.evolve({ popup: null });
      if (!name) return closed;
      if (at?._tag === 'New') return closed.run(P.GroupAdd.make({ payload: [name] }).pipe(Command.match(orError)));
      return at?._tag === 'Rename'
        ? closed.run(P.GroupRename.make({ payload: [at.id, name] }).pipe(Command.match(orError)))
        : closed;
    },
    Agreed: ($, { yes }) => {
      const at = $.model.popup;
      const closed = $.evolve({ popup: null });
      return yes && at?._tag === 'Remove'
        ? closed.run(P.GroupRemove.make({ payload: [at.id] }).pipe(Command.match(orError)))
        : closed;
    },
    Dragged: ($, { says }) => {
      const now = shownOf($);
      const drag = $.model.drag;
      if (says._tag === 'Began') {
        const { kind, id, x, y } = says;
        const what = now && (kind === 'project' ? now.list.projects : now.list.groups).find((it) => it.id === id);
        return now && what ? $.evolve({ drag: { kind, id, name: what.name, x, y, over: null, was: now } }) : $.model;
      }
      if (!drag) return $.model;
      if (says._tag === 'Aimed') return $.evolve({ drag: { ...drag, over: says.over } });
      // What came meanwhile is drawn now.
      const { to } = says;
      const ended = { drag: null };
      if (!to || !now) return $.evolve(ended);
      if (drag.kind === 'group') {
        const index = now.list.groups.findIndex((g) => g.id === to.key);
        return $.evolve({ ...ended, error: '' }).run(
          P.GroupPlace.make({ payload: [drag.id, index] }).pipe(Command.match(orError)),
        );
      }
      const project = now.list.projects.find((p) => p.id === drag.id);
      if (!project) return $.evolve(ended);
      const group = to.key === NO_GROUP ? null : to.key;
      const next = $.evolve({ ...ended, error: '' });
      return (project.group || null) === group
        ? next
        : next.run(
            P.ProjectSetGroup.make({ payload: [project.id, group] }).pipe(
              Command.match({
                onSuccess: () => Msg.Regrouped({ key: project.pinned ? '' : to.key }),
                onFailure: failed,
              }),
            ),
          );
    },
    // The block the project came into is opened, or the project would be gone from view. A failure says nothing, as before.
    Regrouped: ($, { key }) =>
      key && shownOf($)?.list.collapsed.includes(key)
        ? $.run(
            P.ProjectsCollapse.make({ payload: [[key], false] }).pipe(
              Command.match({
                onSuccess: ({ collapsed }) => Msg.SetCollapsed({ collapsed, turned: '' }),
                onFailure: () => Msg.Done(),
              }),
            ),
          )
        : $.model,
    FoundOrca: ($, { has }) => $.evolve({ orca: has }),
    ClickedOrca: ($) =>
      $.evolve({ error: '' }).run(
        P.OrcaImport.make().pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: failed })),
      ),
    ClickedAddMenu: ($) =>
      $.run(
        HtmlCommand.measure(AddBox, (rect) =>
          Option.isSome(rect)
            ? Msg.Add({ how: How.cases.Menu.make({ x: rect.value.left, y: rect.value.bottom + 4 }) })
            : Msg.Done(),
        ),
      ),
    // The keyboard can reach the button under an open dialog: a second "New project" does not open over it.
    Add: ($, { how }) => {
      const next = how._tag === 'Menu' ? $.evolve({}) : $.evolve({ error: '' });
      return how._tag === 'New' && inDialog()
        ? next
        : next.evolve({ tasks: start($.model.tasks, (key) => Task.cases.Add.make({ key, how })) });
    },
    RightClicked: ($, { project, x, y }) =>
      $.evolve({ error: '', tasks: start($.model.tasks, (key) => Task.cases.Project.make({ key, project, x, y })) }),
    Began: ($) => $.evolve({ error: '' }),
    Ended: ($, { key }) => $.evolve({ tasks: $.model.tasks.filter((c) => c.key !== key) }),
    OpenedSettings: ($) => $.evolve({ tasks: start($.model.tasks, (key) => Task.cases.Settings.make({ key })) }),
    // The window of the agents takes the place of "Settings", which does not come back (as in the legacy window).
    OpenedAgents: ($, { key, focus }) => {
      const rest = $.model.tasks.filter((c) => c.key !== key);
      return $.evolve({ tasks: start(rest, (next) => Task.cases.Agents.make({ key: next, focus })) });
    },
    // Only "All projects" is sure to have it (t2155), and the search ends. A collapsed block is opened for a folder, or it would
    // not be seen; "New project" leaves it collapsed, as it was.
    Added: ($, { project: p, expand }) => {
      const now = shownOf($);
      const block = p.pinned ? '' : now?.list.groups.some((g) => g.id === p.group) ? (p.group ?? '') : NO_GROUP;
      const expanding = expand && now?.list.collapsed.includes(block) === true;
      const fresh = { id: p.id, scroll: true, expanding };
      // A folder that was in the list already: no new list comes.
      const here = now !== null && toShow(fresh, now.list);
      const commands = [
        ...(($.model.section ?? 'all') === 'all'
          ? []
          : [P.ProjectsSection.make({ payload: ['all'] }).pipe(Command.match(done))]),
        ...(expanding
          ? [
              P.ProjectsCollapse.make({ payload: [[block], false] }).pipe(
                Command.match({
                  onSuccess: ({ collapsed }) => Msg.Expanded({ collapsed }),
                  onFailure: () => Msg.Expanded({ collapsed: null }),
                }),
              ),
            ]
          : []),
        ...(here ? [showFresh()] : []),
      ];
      return $.evolve({ ...DRAWN, query: '', section: 'all', fresh: { ...fresh, scroll: !here } }).run(...commands);
    },
    // As in 1.3.0 the copy opens after a list that has it, so its place in the list is of the moment before. Main says that
    // the list changed before it answers, and that list comes before the answer or after it.
    Copied: ($, { id }) => {
      const now = shownOf($);
      return now && hasProject(now.list, id) ? $.run(openProject(id)) : $.evolve({ copies: [...$.model.copies, id] });
    },
    Expanded: ($, { collapsed }) => {
      const fresh = { ...$.model.fresh, expanding: false };
      const now = shownOf($);
      const here = now !== null && toShow(fresh, now.list);
      const next = $.evolve({ ...(collapsed && { collapsed }), fresh: { ...fresh, scroll: fresh.scroll && !here } });
      return here ? next.run(showFresh()) : next;
    },
    Failed: ($, { text }) => $.evolve({ error: text || $.model.error }),
    ClosedNotice: ($) => $.evolve({ error: '' }),
    ClickedMinimize: ($) => $.run(WindowMinimize.make().pipe(Command.match(done))),
    ClickedMaximize: ($) => $.run(WindowMaximize.make().pipe(Command.match(done))),
    ClickedClose: ($) => $.run(WindowClose.make().pipe(Command.match(done))),
    Done: ($) => $.model,
  },
  subscriptions: ($) => {
    const mac = isMac();
    const list = $.queries.list;
    const tiles = AsyncResult.isSuccess(list) && ($.model.mode ?? list.value.mode) === 'tiles';
    const kb = $.model.kb;
    return [
      Subscription.make('drag', drags.pipe(Stream.map((says) => Msg.Dragged({ says })))),
      $.model.column === true &&
        Subscription.make('column', overList.pipe(Stream.map((left) => Msg.LeftSections(left)))),
      HtmlSubscription.onVisibility((visible) => Msg.Seen({ visible })),
      Subscription.make('resort', resorts().pipe(Stream.map(() => Msg.Resorted()))),
      Subscription.make('waits', waiting().pipe(Stream.map((now) => Msg.Waited({ counts: now })))),
      // The count of a click in its series, for the second click of a double click (open.ts).
      Subscription.make('clicks', counting()),
      // The arrows, Enter and Ctrl K. While a menu or a dialog is open the keys are its own; the arrows and Enter are for the
      // list when the focus is on the page, in the search field or in the list. The arrows in the search are not text's.
      HtmlSubscription.onDocument(
        'keydown',
        (e) => {
          if (e.code === 'KeyK' && !e.shift && mod(e, mac) && !dialogOpen()) return Msg.FocusSearch();
          if (e.alt || e.ctrl || e.meta || dialogOpen() || projectHeld() || !focusOnList()) return undefined;
          if (e.key === 'Enter') return kb ? Msg.PressedEnter() : undefined;
          if (!isArrow(e.key)) return undefined;
          // Left and right are for the tiles, and only with a project chosen.
          if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(tiles && kb)) return undefined;
          return Msg.Arrow({ key: e.key });
        },
        { preventDefault: true },
      ),
      // Ctrl with plus, minus and 0 change the zoom of the window; the key is taken before the page and does not go further.
      HtmlSubscription.onDocument(
        'keydown',
        (e) => {
          const dir = zoom(e, mac);
          return dir === null ? undefined : Msg.Zoomed({ dir });
        },
        { capture: true, preventDefault: true },
      ),
    ];
  },
  view: (h, model) => {
    const { lang, look, wide } = h.reads;
    const tr = translator(lang);
    const answer = AsyncResult.getOrElse(h.queries.list, () => null);
    const query = queryOf(model.query);
    const { drag } = model;
    // While something is carried the list stays as it was: a row that moves away under the cursor is dropped elsewhere.
    const now = drag?.was ?? (answer && showing(model, answer, look));
    const d = now && {
      tr,
      look,
      query,
      kb: model.kb,
      waits: model.waits,
      list: now.list,
      section: now.section,
      fresh: model.fresh.id,
    };
    const beside = isNewLook(look) && wide;
    const menu = (group: string, x: number, y: number) => Msg.OpenedMenu({ group, x, y });
    const onKey = (section: string) => (e: Html.KeyPayload) => {
      if (e.alt || e.ctrl || e.meta) return undefined;
      if (e.key === 'Enter' || e.key === ' ') return Msg.Chose({ section, by: 'key' });
      const group = groupOf(section);
      if ((e.key === 'ContextMenu' || (e.shift && e.key === 'F10')) && group && group !== NO_GROUP)
        return Msg.AskedMenu({ section, at: 'row' });
      return ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
        ? Msg.Walked({ from: section, key: e.key })
        : undefined;
    };
    const act = (p: Project) => ({
      open: () => Msg.ClickedRow({ id: p.id, n: clickNumber() }),
      menu: (x: number, y: number) => Msg.RightClicked({ project: p, x, y }),
    });
    return h.div.attr('data-testid', TESTID.projectsRoot).children(
      titleBar(h, tr, look),
      h.div
        .id('bar')
        .class(model.narrow && 'nokbd')
        .children(
          searchBar(h, {
            tr,
            look,
            mac: isMac(),
            text: model.query,
            box: SearchBox,
            typed: (value) => Msg.Typed({ value }),
            escaped: Msg.ClearedSearch(),
          }),
          ...addButtons(h, { tr, look }, AddBox, {
            menu: Msg.ClickedAddMenu(),
            create: Msg.Add({ how: How.cases.New.make({}) }),
            folder: Msg.Add({ how: How.cases.Folder.make({}) }),
          }),
          ProjectsHeader(h, {
            key: 'header',
            props: {},
            onEmit: {
              Pressed: () => Msg.ClosedNotice(),
              Failed: ({ text }) => Msg.Failed({ text }),
              Fitted: ({ narrow }) => Msg.Fitted({ narrow }),
              OpenedSettings: () => Msg.OpenedSettings(),
            },
          }),
        ),
      side(
        h,
        tr,
        d,
        (drawn) =>
          sideList(
            h,
            drawn,
            { tab: model.tab, over: drag?.over ?? null, order: drag?.kind === 'group' },
            {
              choose: (section) => () => Msg.Chose({ section, by: byMouse() ? 'mouse' : 'script' }),
              key: onKey,
              menu,
              more: (section) => Msg.AskedMenu({ section, at: 'more' }),
            },
          ),
        d && beside && newGroup(h, d, Msg.ClickedNewGroup()),
      ),
      notice(h, { tr, look }, model.error, Msg.ClosedNotice()),
      d &&
        counts(
          h,
          d,
          { side: beside, open: model.column },
          {
            list: Msg.PickedMode({ mode: 'list' }),
            tiles: Msg.PickedMode({ mode: 'tiles' }),
            sections: Msg.ClickedSections(),
            group: Msg.ClickedNewGroup(),
            fold: Msg.ClickedFold(),
          },
        ),
      h.div
        .id('list')
        .attr('data-testid', TESTID.projectsList)
        // The legacy page draws the list anew, so it stays as far as it was scrolled. Here the rows live on, and the browser would
        // scroll the list to keep them in place when a block above them opens.
        .style({ overflowAnchor: 'none' })
        .class(!!d && listClass(d))
        .children(
          ...(!d || !now
            ? []
            : d.list.projects.length
              ? blocksOf(d.list, now.seen, query, d.section).length
                ? feed(
                    h,
                    d,
                    now.seen,
                    model.cards === 'appear',
                    {
                      turned: model.turned,
                      dragged: drag?.kind === 'project' ? drag.id : '',
                      over: drag?.over ?? null,
                    },
                    {
                      project: act,
                      collapse: (key, shut) => Msg.Collapse({ key, shut }),
                      menu,
                    },
                  )
                : [
                    query
                      ? nothing(h, tr, look, Msg.ClickedClear())
                      : sideEmpty(h, d, Msg.Chose({ section: 'all', by: 'button' })),
                  ]
              : [
                  firstRun(h, tr, {
                    add: Msg.Add({ how: How.cases.Folder.make({}) }),
                    orca: model.orca ? Msg.ClickedOrca() : null,
                  }),
                ]),
        ),
      drag && ghost(h, drag),
      model.popup &&
        popup(h, { tr, look }, model.popup, {
          chose: (id) => Msg.ChoseInMenu({ id }),
          named: (name) => Msg.Named({ name }),
          agreed: (yes) => Msg.Agreed({ yes }),
        }),
      ...model.tasks.map((task) => {
        const key = `task:${task.key}`;
        const common = {
          Began: () => Msg.Began(),
          Failed: ({ text }: { readonly text: string }) => Msg.Failed({ text }),
          Closed: () => Msg.Ended({ key: task.key }),
        };
        if (task._tag === 'Settings')
          return SettingsWindow(h, {
            key,
            onEmit: {
              Closed: () => Msg.Ended({ key: task.key }),
              OpenAgents: ({ focus }) => Msg.OpenedAgents({ key: task.key, focus }),
            },
          });
        if (task._tag === 'Agents')
          return AgentsDialog(h, {
            key,
            props: { focus: task.focus },
            onEmit: { Closed: () => Msg.Ended({ key: task.key }) },
          });
        return task._tag === 'Add'
          ? AddProject(h, {
              key,
              props: { how: task.how },
              onEmit: { ...common, Added: ({ project, expand }) => Msg.Added({ project, expand }) },
            })
          : ProjectMenu(h, {
              key,
              props: {
                project: task.project,
                x: task.x,
                y: task.y,
                groups: answer?.groups ?? [],
                kinds: answer?.kinds?.[task.project.id] ?? {},
              },
              onEmit: {
                ...common,
                Moved: ({ key: group }) => Msg.Regrouped({ key: group }),
                Copied: ({ id }) => Msg.Copied({ id }),
              },
            });
      }),
    );
  },
});

/** The root of the projects window. It needs the clients of the adapter (mount.ts pageLayer). */
export const ProjectsFrame = ProjectsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      P.ProjectsList.layer,
      P.ProjectsMode.layer,
      P.ProjectsCollapse.layer,
      P.ProjectsSection.layer,
      P.ProjectSetGroup.layer,
      P.GroupAdd.layer,
      P.GroupRename.layer,
      P.GroupMove.layer,
      P.GroupPlace.layer,
      P.GroupRemove.layer,
      P.OrcaHas.layer,
      P.OrcaImport.layer,
      P.ProjectOpen.layer,
      ReadBoxes.layer,
      Reveal.layer,
      FocusSection.layer,
      ListToTop.layer,
      MenuSpot.layer,
      WindowMinimize.layer,
      WindowMaximize.layer,
      WindowClose.layer,
    ),
  ),
);
