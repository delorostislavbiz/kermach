// "Turn on change history" of the project window (docs/renderer-inventory.md P28; t1678, d374), from
// renderer/project-page.js `historyAsk` and the item of the menu "+": main is asked again whether the history can be
// turned on (from the head of the panel its menu has asked, and that answer is given here), then the person, in the words of the window "Projects"; a refusal of main is written in the journal and
// shown. One instance is one press, until it is closed; the terminal gets the focus back then.
import { Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { ProjectCanHistory, ProjectEnableHistory } from '../adapter/projects.ts';
import { Journal } from '../adapter/terminals.ts';
import { Confirm } from '../shared/confirm.ts';
import { errorText } from '../shared/error-text.ts';
import { Lang, translator } from '../shared/i18n.ts';

const Stage = Schema.TaggedUnion({
  Waiting: {},
  /** `git`: the project has its own. */
  Ask: { git: Schema.Boolean },
  Failed: { text: Schema.String },
});
const Msg = UiSchema.TaggedEnum({
  Knows: { can: Schema.NullOr(Schema.Struct({ git: Schema.Boolean })) },
  Answered: { yes: Schema.Boolean },
  Enabled: {},
  Refused: { text: Schema.String },
  /** The line of the journal is written: the instance may go. */
  Logged: {},
  Done: {},
});
export const HistoryEvents = UiSchema.TaggedEnum({ Closed: {} });

const say = (line: string) => Journal.make({ line });

const HistoryNoDeps = Html.component({
  name: 'ProjectHistory',
  /** `git`: the answer of main is known already (the menu of the head asked it); then main is not asked again (P33). */
  props: Schema.Struct({ id: Schema.String, name: Schema.String, git: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({ stage: Stage }),
  message: Msg,
  events: HistoryEvents,
  reads: { lang: Lang },
}).make({
  init: ($) =>
    $.props.git !== undefined
      ? $.set({ stage: Stage.cases.Ask.make({ git: $.props.git }) })
      : $.set({ stage: Stage.cases.Waiting.make({}) }).run(
          ProjectCanHistory.make({ payload: [$.props.id] }).pipe(
            Command.match({
              // `true` is a folder without a git of its own; an answer with an error, as a failed call, is "no".
              onSuccess: (can) =>
                Msg.Knows({
                  can:
                    can === true ? { git: false } : typeof can === 'object' && 'git' in can ? { git: can.git } : null,
                }),
              onFailure: () => Msg.Knows({ can: null }),
            }),
          ),
        ),
  update: {
    Knows: ($, { can }) => (can ? $.evolve({ stage: Stage.cases.Ask.make(can) }) : $.emit(HistoryEvents.Closed())),
    Answered: ($, { yes }) =>
      yes
        ? $.evolve({ stage: Stage.cases.Waiting.make({}) }).run(
            ProjectEnableHistory.make({ payload: [$.props.id] }).pipe(
              Command.match({
                onSuccess: () => Msg.Enabled(),
                onFailure: (error) => Msg.Refused({ text: errorText(error) || error.message || String(error) }),
              }),
            ),
          )
        : $.emit(HistoryEvents.Closed()),
    Enabled: ($) => $.run(say('история изменений включена из окна проекта').pipe(Command.map(() => Msg.Logged()))),
    Refused: ($, { text }) =>
      $.evolve({ stage: Stage.cases.Failed.make({ text }) }).run(
        say(`история изменений не включилась: ${text}`).pipe(Command.map(() => Msg.Done())),
      ),
    Logged: ($) => $.emit(HistoryEvents.Closed()),
    Done: ($) => $.model,
  },
  view: (h, { stage }) => {
    const { t } = translator(h.reads.lang);
    const title = t('projects.history', 'Turn on change history');
    const what = Stage.match(stage, {
      Waiting: () => null,
      Ask: ({ git }) =>
        Confirm(h, {
          key: 'history',
          props: {
            title,
            text: t(
              'projects.historyAsk',
              'Keep change history in “{name}”? Restore points will appear after agents’ work.',
              { name: h.props.name },
            ),
            note: git
              ? t(
                  'projects.historyNoteOwn',
                  'The project has its own git. Restore points are stored separately: the branch, commits and .gitignore don’t change.',
                )
              : t(
                  'projects.historyNote',
                  'A .git folder will be created. Videos, archives, node_modules and database dumps won’t go into history. The list is in the .gitignore file.',
                ),
            ok: t('projects.historyOk', 'Turn on'),
          },
          onEmit: { Closed: ({ yes }) => Msg.Answered({ yes }) },
        }),
      Failed: ({ text }) =>
        Confirm(h, {
          key: 'history failed',
          props: { title, text, ok: 'OK' },
          onEmit: { Closed: () => Msg.Answered({ yes: false }) },
        }),
    });
    return h.div.style({ display: 'contents' }).children(what);
  },
});

export const ProjectHistory = HistoryNoDeps.pipe(
  Component.provide(Layer.mergeAll(ProjectCanHistory.layer, ProjectEnableHistory.layer, Journal.layer)),
);
