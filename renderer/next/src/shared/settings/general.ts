// "Settings", the section "General" (docs/renderer-inventory.md S17): the sound, the notifications, the copy of a selection
// (t1097), the sleep of a Claude tab (t1771, t1836), the two folders (t1286), the language of the program (t184).
// From renderer/dialogs.js `settings`, `langRow`, `saveDir`.
import { Effect, Layer, Schema, Stream } from 'effect';
import { Command, Component, Subscription, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { EventHub } from '../../adapter/events.ts';
import { SettingsPickDir, SleepState } from '../../adapter/settings.ts';
import { errorText } from '../error-text.ts';
import { Lang, translator } from '../i18n.ts';
import { Select } from '../select.ts';
import { Folder, FolderChange, Settings, SettingsChange, type SettingsPatch } from '../settings.ts';
import { errorSign } from '../sign.ts';
import { Switch } from '../switch.ts';
import { TESTID, type TestId } from '../testids.ts';
import { SectionProps, isOn, pane } from './section.ts';

/** The longest delay of the sleep, in minutes: a day. */
const SLEEP_MAX = 1440;
/** The folder of tasks without a project, as it is named on the disk: not a text to translate. */
const INBOX = '_дела';

const Msg = UiSchema.TaggedEnum({
  Put: { patch: Schema.Record(Schema.String, Schema.Unknown) },
  /** The field of the minutes, and the box "Never". */
  TypedSleep: { text: Schema.String },
  TookSleep: { text: Schema.String },
  ToggledSleep: { off: Schema.Boolean },
  /** A folder: what is typed; what is to be written; the button "Choose…"; the answers. */
  TypedFolder: { folder: Folder, text: Schema.String },
  TookFolder: { folder: Folder, text: Schema.String },
  ClickedPick: { folder: Folder },
  SavedFolder: { folder: Folder },
  FailedFolder: { folder: Folder, text: Schema.String },
  /** The settings changed, here or in another window, or the plugins or the agents came: is the daemon still too old? */
  Came: { times: Schema.Finite },
  Slept: { refused: Schema.Boolean },
  Done: {},
});
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };
const askSleep = () =>
  SleepState.make().pipe(
    Command.match({ onSuccess: ({ refused }) => Msg.Slept({ refused }), onFailure: () => Msg.Done() }),
  );
/** One question for each thing that has come. */
const asks = (times: number) => Array.from({ length: times }, askSleep);

/** The field of a folder: the typed text, until the settings have it, and main's error. */
const Field = Schema.Struct({ text: Schema.NullOr(Schema.String), error: Schema.String });
const EMPTY: typeof Field.Type = { text: null, error: '' };

const GeneralView = Html.component({
  name: 'SettingsGeneral',
  props: SectionProps,
  model: Schema.Struct({
    /** The typed minutes, until the settings have them. */
    sleep: Schema.NullOr(Schema.String),
    /** The last minutes there were: unchecking "Never" brings them back. */
    minutes: Schema.Finite,
    refused: Schema.Boolean,
    folders: Schema.Struct({ projectsBase: Field, inboxDir: Field }),
  }),
  message: Msg,
  reads: { lang: Lang, settings: { provider: Settings, onChange: () => Msg.Came({ times: 1 }) } },
}).make({
  // 1.3.0 asks for the sleep when the window is drawn, again when the plugins come and again when the agents come
  // (dialogs.js `paint`). They may come before this section is drawn, or both at once: each is asked for all the same, so
  // the calls do not depend on the moment (the session `settings` counts them).
  init: ($) =>
    $.set({ sleep: null, minutes: 60, refused: false, folders: { projectsBase: EMPTY, inboxDir: EMPTY } }).run(
      ...asks(1 + $.props.came),
    ),
  onPropsChange: (props, previous) =>
    props.came > previous.came ? Msg.Came({ times: props.came - previous.came }) : undefined,
  update: ($, message) => {
    const now = $.reads.settings;
    const { model } = $;
    if (!now) return model;
    const put = (patch: SettingsPatch) => SettingsChange.make({ patch }).pipe(Command.match(done));
    const minutes = now.sleepMin > 0 ? now.sleepMin : model.minutes;
    const folder = (id: Folder, field: typeof Field.Type) => ({ folders: { ...model.folders, [id]: field } });
    return Msg.match(message, {
      Put: ({ patch }) => $.run(put(patch)),
      TypedSleep: ({ text }) => ({ ...model, sleep: text === String(now.sleepMin) ? null : text }),
      TookSleep: ({ text }) => {
        const n = Math.round(Number(text));
        if (!Number.isFinite(n) || n < 1) return { ...model, sleep: null };
        const sleepMin = Math.min(SLEEP_MAX, n);
        return $.evolve({ sleep: sleepMin === now.sleepMin ? null : String(sleepMin) }).run(put({ sleepMin }));
      },
      ToggledSleep: ({ off }) => $.evolve({ minutes }).run(put({ sleepMin: off ? 0 : minutes })),
      TypedFolder: ({ folder: id, text }) => {
        const { error } = model.folders[id];
        return { ...model, ...folder(id, { text: text === now[id] && !error ? null : text, error }) };
      },
      TookFolder: ({ folder: id, text }) =>
        $.evolve(folder(id, { text, error: model.folders[id].error })).run(
          FolderChange.make({ folder: id, path: text }).pipe(
            Command.match({
              onSuccess: () => Msg.SavedFolder({ folder: id }),
              onFailure: (e) => Msg.FailedFolder({ folder: id, text: errorText(e) }),
            }),
          ),
        ),
      ClickedPick: ({ folder: id }) =>
        $.run(
          SettingsPickDir.make({ payload: [id] }).pipe(
            Command.match({
              onSuccess: (text) => (text ? Msg.TookFolder({ folder: id, text }) : Msg.Done()),
              onFailure: () => Msg.Done(),
            }),
          ),
        ),
      SavedFolder: ({ folder: id }) => ({ ...model, ...folder(id, EMPTY) }),
      FailedFolder: ({ folder: id, text }) => {
        const was = model.folders[id];
        return { ...model, ...folder(id, { text: was.text, error: text || was.error }) };
      },
      Came: ({ times }) =>
        $.evolve({ minutes, sleep: model.sleep === String(now.sleepMin) ? null : model.sleep }).run(...asks(times)),
      Slept: ({ refused }) => ({ ...model, minutes, refused }),
      Done: () => model,
    });
  },
  // Once more after main has written a change: only then does the daemon know the new delay.
  subscriptions: () => [
    Subscription.make(
      'written',
      Stream.unwrap(Effect.map(EventHub, (hub) => hub.stream('settings:changed'))).pipe(
        Stream.map(() => Msg.Came({ times: 1 })),
      ),
    ),
  ],
  view: (h, model) => {
    const { shown, plugins } = h.props;
    const { lang, settings: s } = h.reads;
    if (!s) return pane(h, 'gen', shown);
    const { t } = translator(lang);
    /** A switch with its text: the two children of a label. */
    const box = (
      testid: TestId,
      name: string,
      on: boolean,
      text: string,
      message: (on: boolean) => typeof Msg.Type,
    ) => [
      Switch(h, {
        key: name,
        props: { on, kind: name, attrs: { 'data-testid': testid } },
        onEmit: { Changed: (event) => message(event.on) },
      }),
      h.span.class(name === 'slpo' ? 'slpt' : `${name}t`).children(text),
    ];
    const never = s.sleepMin === 0;
    /** The caption, the field with its button, the hint, the error. */
    const folder = (id: Folder, caption: string, hint: string) => {
      const { text, error } = model.folders[id];
      return [
        h.div.class('cap').attr('data-k', id).children(caption),
        h.div.class('stepper').children(
          h.input
            .class('dir')
            .attrs({
              'data-testid': TESTID.settingsFolder,
              'data-id': id,
              'data-k': id,
              type: 'text',
              spellcheck: 'false',
            })
            .value(text ?? s[id])
            .on('input', ({ value }) => Msg.TypedFolder({ folder: id, text: value }))
            .on('change', ({ value }) => Msg.TookFolder({ folder: id, text: value })),
          h.button
            .class('pick')
            .attrs({ 'data-testid': TESTID.settingsFolderPick, 'data-id': id, 'data-k': id })
            .on('click', Msg.ClickedPick({ folder: id }))
            .children(t('dialogs.dirPick', 'Choose…')),
        ),
        h.div.class('dirh').attr('data-k', id).children(hint),
        h.div
          .class('dire')
          .attrs({ 'data-k': id, hidden: error ? undefined : '' })
          .children(error && errorSign(h), error),
      ];
    };
    // A later plugin with the same language gives its name, as main/i18n.ts takes its dictionary.
    const langs = new Map([['', 'Русский']]);
    for (const p of plugins ?? [])
      if (isOn(s, plugins, p.id)) for (const [code, name] of Object.entries(p.langs)) langs.set(code, name);
    return pane(
      h,
      'gen',
      shown,
      h.div
        .class('sec')
        .children(
          h.label
            .class('chk')
            .children(
              ...box(
                TESTID.settingsSound,
                'snd',
                s.sound,
                t('dialogs.zvukKogdaAgentZakonchil', 'Sound when an agent finishes or waits for a reply'),
                (sound) => Msg.Put({ patch: { sound } }),
              ),
            ),
          h.label
            .class('chk', 'ntfr')
            .children(
              ...box(
                TESTID.settingsNotify,
                'ntf',
                s.notify,
                t('dialogs.notifyAgent', 'Pop-up notification when an agent finishes or waits for a reply'),
                (notify) => Msg.Put({ patch: { notify } }),
              ),
            ),
          h.label
            .class('chk', 'ntfr')
            .children(
              ...box(
                TESTID.settingsCopySelect,
                'cps',
                s.copySelect,
                t('dialogs.copySelect', 'Copy selected text right away, without Ctrl+C'),
                (copySelect) => Msg.Put({ patch: { copySelect } }),
              ),
            ),
        ),
      h.div.class('sec', 'slp').children(
        h.div
          .class('cap', 'slpc')
          .children(t('dialogs.sleepCap', 'Put the Claude tab to sleep when it has been “done” longer than')),
        h.div.class('stepper').children(
          h.input
            .class('slpn')
            .attrs({ 'data-testid': TESTID.settingsSleep, type: 'number', min: '1', max: String(SLEEP_MAX), step: '1' })
            .disabled(never)
            .value(model.sleep ?? String(never ? model.minutes : s.sleepMin))
            .on('input', ({ value }) => Msg.TypedSleep({ text: value }))
            .on('change', ({ value }) => Msg.TookSleep({ text: value })),
          h.span.class('hint', 'slpu').children(t('dialogs.sleepUnit', 'min')),
          h.label
            .class('chk')
            .attr('style', 'margin:0 0 0 12px')
            .children(
              ...box(TESTID.settingsSleepOff, 'slpo', never, t('dialogs.sleepOff', 'Never'), (off) =>
                Msg.ToggledSleep({ off }),
              ),
            ),
        ),
        h.div
          .class('dirh', 'slpr')
          .attr('hidden', model.refused ? undefined : '')
          .children(
            t(
              'dialogs.sleepRestart',
              'Takes effect after the daemon restarts: the running daemon does not know this setting',
            ),
          ),
      ),
      h.div
        .class('sec', 'dirs')
        .children(
          ...folder(
            'projectsBase',
            t('dialogs.projectsBase', 'New projects folder'),
            t('dialogs.projectsBaseHint', 'Empty — home folder. “New project” offers to create its folder here.'),
          ),
          h.div.class('dirs-gap'),
          ...folder(
            'inboxDir',
            t('dialogs.inboxDir', 'Inbox folder'),
            t(
              'dialogs.inboxDirHint',
              'Empty — the {d} folder inside the new projects folder (or the home folder). “Tasks” put tasks without a project here.',
              { d: INBOX },
            ),
          ),
        ),
      langs.size > 1 &&
        h.div.class('sec', 'lng').children(
          h.div.class('stepper').children(
            h.span.attr('style', 'flex:none').children(t('dialogs.yazykProgrammy', 'Interface language')),
            Select(h, {
              props: {
                // The language of a plugin that is off is not used: the window is in Russian then, as the list says.
                value: langs.has(s.lang) ? s.lang : '',
                items: [...langs].map(([value, label]) => ({ value, label })),
                label: t('dialogs.yazykProgrammy', 'Interface language'),
                testid: TESTID.settingsLang,
              },
              onEmit: { Changed: ({ value }) => Msg.Put({ patch: { lang: value } }) },
            }),
          ),
        ),
    );
  },
});

export const GeneralSection = GeneralView.pipe(
  Component.provide(Layer.mergeAll(SettingsPickDir.layer, SleepState.layer, FolderChange.layer)),
);
