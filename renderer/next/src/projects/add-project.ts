// The two ways to add a project (docs/renderer-inventory.md W12, W13 and §7.2: d150, t1174, t2153), from
// renderer/projects-page.js: "Add folder" asks for a folder and, when it is new in the list, for its colour, icon and name;
// "New project" is a dialog (new-project.ts); "+ Project" of the looks Kermach and Termius Dark is the menu of the two.
// One instance is one press of a button, until main's last answer (as ProjectMenu). `addButtons` are the buttons in #bar.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema, type View } from 'effect/ui';
import { Html } from 'effect/ui/html';
import * as P from '../adapter/projects.ts';
import { TrustOf, TrustView } from '../adapter/trust.ts';
import { ColorIcon, LookChoice } from '../shared/color-icon.ts';
import { Lang, translator, type Translator } from '../shared/i18n.ts';
import type { LookValue } from '../shared/look.ts';
import { Menu } from '../shared/menu.ts';
import { TESTID } from '../shared/testids.ts';
import { sign } from '../shared/sign.ts';
import { TrustDialog } from '../shared/trust-lazy.ts';
import { ProjectValue } from './feed.ts';
import { NewProject, Presets } from './new-project.ts';
import { errorText } from './notice.ts';
import { tinted } from './parts.ts';

/** What was pressed; the menu opens at a point. */
export const How = Schema.TaggedUnion({
  Menu: { x: Schema.Finite, y: Schema.Finite },
  Folder: {},
  New: {},
});

const Stage = Schema.TaggedUnion({
  /** Main is asked or is at work: nothing is drawn. */
  Waiting: {},
  Menu: How.cases.Menu.fields,
  /** The folder is in the list, and nobody has answered whether it is trusted. */
  Trust: { project: ProjectValue, trust: TrustView },
  /** The folder is in the list: its colour, icon and name. */
  Look: { project: ProjectValue },
  New: Presets.fields,
});
const AddProjectMessage = UiSchema.TaggedEnum({
  Chose: { id: Schema.NullOr(Schema.String) },
  Picked: { dir: Schema.String },
  Added: { project: ProjectValue, added: Schema.Boolean },
  /** `trust`: the question about the added folder; null when there is nothing to answer. */
  Knows: { project: ProjectValue, trust: Schema.NullOr(TrustView) },
  Trusted: { project: ProjectValue },
  Looked: { look: LookChoice },
  GotPresets: Presets.fields,
  Created: { project: ProjectValue, warn: Schema.String },
  Failed: { text: Schema.String },
  Finished: {},
});
const Msg = AddProjectMessage;

export const AddProjectEvents = UiSchema.TaggedEnum({
  /** A new attempt: the old error goes from the bar of errors. */
  Began: {},
  Failed: { text: Schema.String },
  /** The project to show. `expand`: the block it is in is to be open. */
  Added: { project: ProjectValue, expand: Schema.Boolean },
  Closed: {},
});
const Say = AddProjectEvents;

const failed = (error: Parameters<typeof errorText>[0]) => Msg.Failed({ text: errorText(error) });
const pick = () =>
  P.ProjectPick.make({ payload: [] }).pipe(
    Command.match({ onSuccess: (dir) => Msg.Picked({ dir }), onFailure: failed }),
  );
const presets = () =>
  P.ProjectPresets.make().pipe(Command.match({ onSuccess: (answer) => Msg.GotPresets(answer), onFailure: failed }));

const AddProjectView = Html.component({
  name: 'AddProject',
  props: Schema.Struct({ how: How }),
  model: Schema.Struct({ stage: Stage }),
  message: AddProjectMessage,
  events: AddProjectEvents,
  reads: { lang: Lang },
}).make({
  init: ($) => {
    const waiting = $.set({ stage: Stage.cases.Waiting.make({}) });
    return How.match($.props.how, {
      Menu: ({ x, y }) => $.set({ stage: Stage.cases.Menu.make({ x, y }) }),
      Folder: () => waiting.run(pick()),
      New: () => waiting.run(presets()),
    });
  },
  update: ($, message) => {
    const waiting = $.evolve({ stage: Stage.cases.Waiting.make({}) });
    const closed = $.emit(Say.Closed());
    return Msg.match(message, {
      Chose: ({ id }) =>
        id === 'new'
          ? waiting.emit(Say.Began()).run(presets())
          : id === 'add'
            ? waiting.emit(Say.Began()).run(pick())
            : closed,
      Picked: ({ dir }) =>
        dir
          ? $.run(
              P.ProjectAdd.make({ payload: [dir] }).pipe(
                Command.match({
                  onSuccess: ({ project, added }) => Msg.Added({ project, added }),
                  onFailure: failed,
                }),
              ),
            )
          : closed,
      Added: ({ project, added }) => {
        const shown = Say.Added({ project, expand: true });
        // A folder that was in the list already is only shown.
        if (!added) return $.emit(shown, Say.Closed());
        const none = Msg.Knows({ project, trust: null });
        return waiting.emit(shown).run(
          TrustOf.make({ payload: [project.id] }).pipe(
            Command.match({
              onSuccess: (trust) => (trust.st !== 'yes' && trust.ask ? Msg.Knows({ project, trust }) : none),
              // The folder is added all the same; its own window asks.
              onFailure: () => none,
            }),
          ),
        );
      },
      Knows: ({ project, trust }) =>
        $.evolve({
          stage: trust ? Stage.cases.Trust.make({ project, trust }) : Stage.cases.Look.make({ project }),
        }),
      Trusted: ({ project }) => $.evolve({ stage: Stage.cases.Look.make({ project }) }),
      // Cancelled: the project keeps the name of the folder and the grey colour.
      Looked: ({ look }) =>
        look && $.model.stage._tag === 'Look'
          ? waiting.run(
              P.ProjectUpdate.make({ id: $.model.stage.project.id, look }).pipe(
                Command.match({ onSuccess: () => Msg.Finished(), onFailure: failed }),
              ),
            )
          : closed,
      GotPresets: ({ base, fromFile, presets: list }) =>
        $.evolve({ stage: Stage.cases.New.make({ base, fromFile, presets: list }) }),
      Created: ({ project, warn }) =>
        $.emit(Say.Added({ project, expand: false }), ...(warn ? [Say.Failed({ text: warn })] : []), Say.Closed()),
      Failed: ({ text }) => $.emit(Say.Failed({ text }), Say.Closed()),
      Finished: () => closed,
    });
  },
  view: (h, { stage }) => {
    const { t } = translator(h.reads.lang);
    const what = Stage.match(stage, {
      Waiting: () => null,
      Menu: ({ x, y }) =>
        Menu(h, {
          key: 'menu',
          props: {
            x,
            y,
            items: [
              { id: 'new', label: t('projects.newProject', 'New project'), icon: 'plus' },
              { id: 'add', label: t('projects.dobavitPapku', 'Add folder'), icon: 'folder' },
            ],
          },
          onEmit: { Closed: ({ id }) => Msg.Chose({ id }) },
        }),
      Trust: ({ project, trust }) =>
        TrustDialog(h, {
          key: 'trust',
          props: { trust },
          onEmit: { Closed: () => Msg.Trusted({ project }) },
        }),
      Look: ({ project: p }) =>
        ColorIcon(h, {
          key: 'look',
          props: { name: p.name, sub: p.path, color: p.color, icon: p.icon, image: p.image ?? '', rename: true },
          onEmit: { Closed: ({ look }) => Msg.Looked({ look }) },
        }),
      New: ({ base, fromFile, presets: list }) =>
        NewProject(h, {
          key: 'new',
          props: { base, fromFile, presets: list },
          onEmit: {
            Created: ({ project, warn }) => Msg.Created({ project, warn }),
            Closed: () => Msg.Finished(),
          },
        }),
    });
    return h.div.style({ display: 'contents' }).children(what);
  },
});

export const AddProject = AddProjectView.pipe(
  Component.provide(
    Layer.mergeAll(
      P.ProjectPick.layer,
      P.ProjectAdd.layer,
      P.ProjectUpdate.layer,
      P.ProjectPresets.layer,
      TrustOf.layer,
    ),
  ),
);

/** The buttons after the search. The style sheets show "+ Project" in the looks Kermach and Termius Dark, the two others elsewhere. */
export const addButtons = <M>(
  h: Html.H<M>,
  d: { readonly tr: Translator; readonly look: LookValue },
  box: ReturnType<typeof Html.ref<'button'>>,
  act: {
    readonly menu: View.Handler<M, any>;
    readonly create: View.Handler<M, any>;
    readonly folder: View.Handler<M, any>;
  },
) => {
  const { t } = d.tr;
  const plus = (id: string) => h.span.id(id).children(tinted(h, d, 'plus', 'accent', '#21B568', 14));
  return [
    h.button
      .id('addMenu')
      .ref(box)
      .class('bbtn')
      .attrs({ 'data-testid': TESTID.projectsAddMenu, 'aria-haspopup': 'menu' })
      .on('click', act.menu)
      .children(
        sign(h, 'plus', 16),
        // The plus of the words is drawn beside them.
        h.span.id('addMenuName').children(t('projects.addMenu', '+ Project').replace(/^\+\s*/, '')),
        h.span.class('dd').children(sign(h, 'chevD', 9)),
      ),
    h.button
      .id('newProj')
      .class('bbtn')
      .attr('data-testid', TESTID.projectsNewProject)
      .on('click', act.create)
      .children(plus('newIcon'), h.span.id('newName').children(t('projects.newProject', 'New project'))),
    h.button
      .id('add')
      .class('bbtn')
      .attr('data-testid', TESTID.projectsAdd)
      .on('click', act.folder)
      .children(plus('plusIcon'), h.span(t('projects.dobavitPapku', 'Add folder'))),
  ] as const;
};
