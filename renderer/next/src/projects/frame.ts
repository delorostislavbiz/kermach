// The root of the projects window (docs/renderer-inventory.md W1–W3, W5, W10, W14, W15, W20): the window's buttons, the line of
// counts, the notice and the list. The ids and classes are those of the style sheets of 1.3.0, which the page loads as
// they are (docs/renderer-design.md §8.2); the testids are beside them.
// The search stands in #bar with the keys of the list (keyboard.ts) and the zoom, and the header after it (header.ts).
// The places of the next parts of S5: the sections in #secs (PR 9), the menu of a project on its row (PR 10). counts.ts and
// list.ts name the places inside them.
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
import { firstRun } from './empty.ts';
import { blocksOf, idsOf, ProjectValue, queryOf, seeNew, type List, type Project, type Seen } from './feed.ts';
import { ProjectsHeader } from './header.ts';
import { Box, dialogOpen, focusOnList, inDialog, isArrow, nextOf, ReadBoxes, Reveal } from './keyboard.ts';
import { feed, listClass } from './list.ts';
import { errorText, notice } from './notice.ts';
import { nothing, searchBar } from './search.ts';
import { clickNumber, counting, opens } from './open.ts';
import { resorts } from './order.ts';
import { FreshProject, tinted } from './parts.ts';
import { ProjectMenu } from './project-menu.ts';

const SearchBox = Html.ref('ProjectsSearch', 'input');
const AddBox = Html.ref('ProjectsAddMenu', 'button');

/** A menu or a dialog with its work, from the press to main's last answer (project-menu.ts, add-project.ts). */
const Task = Schema.TaggedUnion({
  Project: { key: Schema.Finite, project: ProjectValue, x: Schema.Finite, y: Schema.Finite },
  Add: { key: Schema.Finite, how: How },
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
  FoundOrca: { has: Schema.Boolean },
  ClickedOrca: {},
  /** "+ Project", and where its menu opens. */
  ClickedAddMenu: {},
  Add: { how: How },
  RightClicked: { project: ProjectValue, x: Schema.Finite, y: Schema.Finite },
  /** A menu or a dialog began a new attempt; it is done with its work. */
  Began: {},
  Ended: { key: Schema.Finite },
  /** A project was added or made: it is shown. */
  Added: { project: ProjectValue },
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
/** The projects in view, in the order of the page: where the arrow keys can stand. */
const shown = ($: {
  readonly model: { readonly seen: Seen; readonly query: string };
  readonly queries: { readonly list: AsyncResult.AsyncResult<List, unknown> };
}): readonly string[] => {
  const list = $.queries.list;
  return AsyncResult.isSuccess(list) ? idsOf(blocksOf(list.value, $.model.seen, queryOf($.model.query))) : [];
};

/** Opens one more task; its key is its own among those that are open. */
const start = (tasks: readonly Task[], make: (key: number) => Task): readonly Task[] => [
  ...tasks,
  make(1 + Math.max(0, ...tasks.map((c) => c.key))),
];
/** Scrolls the list to the project that was added. */
const showFresh = () => HtmlCommand.scrollIntoView(FreshProject, () => Msg.Done(), { block: 'nearest' });

const failed = (error: Parameters<typeof errorText>[0]) => Msg.Failed({ text: errorText(error) });
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };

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
    /** The project added last; it keeps its mark until the next one. `scroll`: the list that has it has not come yet. */
    fresh: Schema.Struct({ id: Schema.String, scroll: Schema.Boolean }),
    tasks: Schema.Array(Task),
  }),
  message: ProjectsMessage,
  reads: { lang: Lang, look: Look, wide: Wide, settings: Settings },
  queries: {
    list: {
      query: P.ProjectsList,
      args: () => ({}),
      onChange: (result) => (AsyncResult.isSuccess(result) ? Msg.Listed() : undefined),
    },
  },
}).make({
  init: ($) =>
    $.set({
      seen: {},
      mode: null,
      error: '',
      orca: false,
      waits: {},
      visible: false,
      query: '',
      kb: '',
      narrow: false,
      cards: 'new',
      fresh: { id: '', scroll: false },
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
      const { seen, cards, visible, mode, fresh } = $.model;
      const next = {
        seen: seeNew(seen, list.value.projects),
        mode: null,
        cards: cards === 'new' ? (visible ? 'appear' : 'new') : 'shown',
      } as const;
      if (fresh.scroll && list.value.projects.some((p) => p.id === fresh.id))
        return $.evolve({ ...next, fresh: { ...fresh, scroll: false } }).run(showFresh());
      // The list itself has drawn the page: the same Model again would draw it twice.
      return next.seen === seen && mode === null && next.cards === cards ? $.model : $.evolve(next);
    },
    Resorted: ($) => {
      const list = $.queries.list;
      if (!AsyncResult.isSuccess(list)) return $.model;
      const { cards } = $.model;
      return $.evolve({ seen: seeNew({}, list.value.projects), cards: cards === 'new' ? 'new' : 'shown' });
    },
    Waited: ($, { counts: waits }) => $.evolve({ waits }),
    // Focus goes to the search field from code, not by the attribute `autofocus` (the console would warn, t897).
    Seen: ($, { visible }) => $.evolve({ visible }).run(focusSearch()),
    Typed: ($, { value }) => $.evolve({ query: value, kb: '' }),
    ClearedSearch: ($) => $.evolve({ query: '', kb: '' }),
    ClickedClear: ($) => $.evolve({ query: '', kb: '' }).run(focusSearch()),
    // The second click of a double click opens nothing (t2168); a failed opening says nothing, as before.
    ClickedRow: ($, { id, n }) => (opens(n) ? $.run(openProject(id)) : $.model),
    PressedEnter: ($) => {
      const ids = shown($);
      return $.model.kb && ids.includes($.model.kb) ? $.run(openProject($.model.kb)) : $.model;
    },
    Arrow: ($, { key }) => {
      const ids = shown($);
      const list = $.queries.list;
      if (!isArrow(key) || !ids.length || !AsyncResult.isSuccess(list)) return $.model;
      const tiles = ($.model.mode ?? list.value.mode) === 'tiles';
      // Up and down in the tiles need to know where they stand; a list is one column, the order says it.
      return tiles && (key === 'ArrowUp' || key === 'ArrowDown') && ids.includes($.model.kb)
        ? $.run(
            ReadBoxes.make().pipe(
              Command.match({ onSuccess: (boxes) => Msg.Moved({ key, boxes }), onFailure: () => Msg.Done() }),
            ),
          )
        : $.evolve({ kb: nextOf(ids, $.model.kb, key) ?? '' }).run(reveal(nextOf(ids, $.model.kb, key) ?? ''));
    },
    Moved: ($, { key, boxes }) =>
      isArrow(key)
        ? $.evolve({ kb: nextOf(shown($), $.model.kb, key, boxes) ?? '' }).run(
            reveal(nextOf(shown($), $.model.kb, key, boxes) ?? ''),
          )
        : $.model,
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
    SetMode: ($, { mode }) => $.evolve({ mode }),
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
    Added: ($, { project: { id } }) => {
      const list = $.queries.list;
      // A folder that was in the list already: no new list comes.
      const here = AsyncResult.isSuccess(list) && list.value.projects.some((p) => p.id === id);
      const next = $.evolve({ query: '', fresh: { id, scroll: !here } });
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
          if (e.alt || e.ctrl || e.meta || dialogOpen() || !focusOnList()) return undefined;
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
    const d = answer && {
      tr,
      look,
      query,
      kb: model.kb,
      waits: model.waits,
      fresh: model.fresh.id,
      list: model.mode === null ? answer : { ...answer, mode: model.mode },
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
            },
          }),
        ),
      isNewLook(look) && wide && h.nav.id('secs'),
      notice(h, { tr, look }, model.error, Msg.ClosedNotice()),
      d && counts(h, d, { list: Msg.PickedMode({ mode: 'list' }), tiles: Msg.PickedMode({ mode: 'tiles' }) }),
      h.div
        .id('list')
        .attr('data-testid', TESTID.projectsList)
        .class(!!d && listClass(d))
        .children(
          ...(!d
            ? []
            : d.list.projects.length
              ? blocksOf(d.list, model.seen, query).length
                ? feed(h, d, model.seen, model.cards === 'appear', act)
                : [nothing(h, tr, look, Msg.ClickedClear())]
              : [
                  firstRun(h, tr, {
                    add: Msg.Add({ how: How.cases.Folder.make({}) }),
                    orca: model.orca ? Msg.ClickedOrca() : null,
                  }),
                ]),
        ),
      ...model.tasks.map((task) => {
        const key = `task:${task.key}`;
        const common = {
          Began: () => Msg.Began(),
          Failed: ({ text }: { readonly text: string }) => Msg.Failed({ text }),
          Closed: () => Msg.Ended({ key: task.key }),
        };
        return task._tag === 'Add'
          ? AddProject(h, {
              key,
              props: { how: task.how },
              onEmit: { ...common, Added: ({ project }) => Msg.Added({ project }) },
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
              onEmit: { ...common, Moved: () => Msg.Done() },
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
      P.OrcaHas.layer,
      P.OrcaImport.layer,
      P.ProjectOpen.layer,
      ReadBoxes.layer,
      Reveal.layer,
      WindowMinimize.layer,
      WindowMaximize.layer,
      WindowClose.layer,
    ),
  ),
);
