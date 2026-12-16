// The root of the projects window (docs/renderer-inventory.md W1–W3, W5, W10, W14, W15, W20): the window's buttons, the line of
// counts, the notice and the list. The ids and classes are those of the style sheets of 1.3.0, which the page loads as
// they are (docs/renderer-design.md §8.2); the testids are beside them.
// The header stands in #bar (header.ts). The places of the next parts of S5: the search and the keys of the list (PR 8), the sections
// in #secs (PR 9), the menu of a project on its row (PR 10). counts.ts and list.ts name the places inside them.
import { Layer, Schema, Stream } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { Command, Component, Subscription, UiAtom, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';
import * as P from '../adapter/projects.ts';
import { WindowClose, WindowMaximize, WindowMinimize } from '../adapter/windows.ts';
import { Lang, translator, type Translator } from '../shared/i18n.ts';
import { isNewLook, Look, type LookValue } from '../shared/look.ts';
import { mediaAtom } from '../shared/media.ts';
import { TESTID, type TestId } from '../shared/testids.ts';
import { waiting } from './asks.ts';
import { counts } from './counts.ts';
import { firstRun } from './empty.ts';
import { seeNew } from './feed.ts';
import { ProjectsHeader } from './header.ts';
import { feed, listClass } from './list.ts';
import { errorText, notice } from './notice.ts';
import { resorts } from './order.ts';
import { tinted } from './parts.ts';

/** Whether the column of the sections has its place; under 900 px it is behind a button (t2171). */
export const Wide = UiAtom.share(mediaAtom('(min-width: 900px)'), { name: 'Wide', schema: Schema.Boolean });

export const ProjectsMessage = UiSchema.TaggedEnum({
  /** The list came, for the first time or again. */
  Listed: {},
  Resorted: {},
  Waited: { counts: Schema.Record(Schema.String, Schema.Finite) },
  Seen: { visible: Schema.Boolean },
  PickedMode: { mode: Schema.Literals(['list', 'tiles']) },
  SetMode: { mode: Schema.String },
  FoundOrca: { has: Schema.Boolean },
  ClickedOrca: {},
  ClickedAdd: {},
  PickedFolder: { dir: Schema.String },
  Failed: { text: Schema.String },
  ClosedNotice: {},
  ClickedMinimize: {},
  ClickedMaximize: {},
  ClickedClose: {},
  Done: {},
});
const Msg = ProjectsMessage;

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
    /** The cards come in one after another: not yet, now, or they have. */
    cards: Schema.Literals(['new', 'appear', 'shown']),
  }),
  message: ProjectsMessage,
  reads: { lang: Lang, look: Look, wide: Wide },
  queries: {
    list: {
      query: P.ProjectsList,
      args: () => ({}),
      onChange: (result) => (AsyncResult.isSuccess(result) ? Msg.Listed() : undefined),
    },
  },
}).make({
  init: ($) =>
    $.set({ seen: {}, mode: null, error: '', orca: false, waits: {}, visible: false, cards: 'new' }).run(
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
      const { seen, cards, visible, mode } = $.model;
      const next = {
        seen: seeNew(seen, list.value.projects),
        mode: null,
        cards: cards === 'new' ? (visible ? 'appear' : 'new') : 'shown',
      } as const;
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
    Seen: ($, { visible }) => $.evolve({ visible }),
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
    // The folder only: the colour dialog, the highlight and the scroll to the new project come with PR 10 (W12).
    ClickedAdd: ($) =>
      $.evolve({ error: '' }).run(
        P.ProjectPick.make({ payload: [] }).pipe(
          Command.match({
            onSuccess: (dir) => Msg.PickedFolder({ dir }),
            onFailure: failed,
          }),
        ),
      ),
    PickedFolder: ($, { dir }) =>
      dir
        ? $.run(
            P.ProjectAdd.make({ payload: [dir] }).pipe(
              Command.match({ onSuccess: () => Msg.Done(), onFailure: failed }),
            ),
          )
        : $.model,
    Failed: ($, { text }) => $.evolve({ error: text || $.model.error }),
    ClosedNotice: ($) => $.evolve({ error: '' }),
    ClickedMinimize: ($) => $.run(WindowMinimize.make().pipe(Command.match(done))),
    ClickedMaximize: ($) => $.run(WindowMaximize.make().pipe(Command.match(done))),
    ClickedClose: ($) => $.run(WindowClose.make().pipe(Command.match(done))),
    Done: ($) => $.model,
  },
  subscriptions: () => [
    HtmlSubscription.onVisibility((visible) => Msg.Seen({ visible })),
    Subscription.make('resort', resorts().pipe(Stream.map(() => Msg.Resorted()))),
    Subscription.make('waits', waiting().pipe(Stream.map((now) => Msg.Waited({ counts: now })))),
  ],
  view: (h, model) => {
    const { lang, look, wide } = h.reads;
    const tr = translator(lang);
    const answer = AsyncResult.getOrElse(h.queries.list, () => null);
    const d = answer && {
      tr,
      look,
      waits: model.waits,
      list: model.mode === null ? answer : { ...answer, mode: model.mode },
    };
    return h.div.attr('data-testid', TESTID.projectsRoot).children(
      titleBar(h, tr, look),
      h.div.id('bar').children(
        ProjectsHeader(h, {
          key: 'header',
          props: {},
          onEmit: { Pressed: () => Msg.ClosedNotice(), Failed: ({ text }) => Msg.Failed({ text }) },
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
              ? feed(h, d, model.seen, model.cards === 'appear')
              : [firstRun(h, tr, { add: Msg.ClickedAdd(), orca: model.orca ? Msg.ClickedOrca() : null })]),
        ),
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
      P.ProjectPick.layer,
      P.ProjectAdd.layer,
      WindowMinimize.layer,
      WindowMaximize.layer,
      WindowClose.layer,
    ),
  ),
);
