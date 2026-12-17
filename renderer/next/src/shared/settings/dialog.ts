// The window "Settings" (docs/renderer-inventory.md S15: t669, D-19), from renderer/dialogs.js `settings`: the sections on
// the left, the cards of the chosen one on the right. A change works at once; there is no "Apply".
//   model.settings && SettingsWindow(h, { onEmit: { Closed: () => Msg.ClosedSettings() } })
// Nothing is drawn until the settings and the colour schemes are read: the window comes whole, as in 1.3.0.
//
// HOW A SECTION IS MADE (look.ts, general.ts, plugins.ts):
// - A file with one component of `SectionProps` (section.ts) whose root is `pane(h, id, shown, …cards)`, and one line in
//   SECTIONS below. The order of the lines is the order of the list.
// - It reads: the settings by `reads: { settings: Settings }`, never from the props. The props carry what several
//   sections need and the window asks once: the plugins, the schemes. What only one section needs, it asks itself, in
//   its `init`: all sections are made when the window opens, the hidden ones too, so a typed text stays when the person
//   goes to another section.
// - It writes: `SettingsChange.make({ patch })` with the changed keys only. The page has the new value before main
//   answers, so nothing of the settings is copied into the model. A text that is being typed is in the model, null when
//   the field shows the settings.
// - Its questions to main are in adapter/settings.ts, their layers in the section's `Component.provide`.
// - Its texts are `t('dialogs.…', 'English')`, the English of plugins/translate/en.json; the testids are
//   `settings.<thing>` of testids.ts, the id of an element of a list in `data-id` or `data-plugin`.
// - Its classes are those of the legacy window: shared/css/dialogs.css is its style sheet.
// - Its `Case`s are in settings.cases.ts: the `layer` is `settingsPage({ …changed settings })`.
// "Agents" does not open the window of the agents itself: its "Manage…" and "Add an agent…" make this window say
// `OpenedAgents({ focus })` (`focus`: the id of the agent, or 'new'). The host takes "Settings" away and puts
// `AgentsDialog(h, { props: { focus } })` of shared/agents-dialog.ts in its place, as the legacy window does; the settings
// do not come back. test/smoke/settings-next.cjs holds both (settings.probe.ts is the host there).
import { Effect, Layer, Schema, Stream } from 'effect';
import { Command, Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { PluginsList, SettingsParts } from '../../adapter/settings.ts';
import { Lang, msg, translator, type Text } from '../i18n.ts';
import { Modal } from '../modal.ts';
import { FONT, Settings, SettingsChange } from '../settings.ts';
import { TESTID } from '../testids.ts';
import { AgentsSection } from './agents.ts';
import { BrowserSection } from './browser.ts';
import { CreditsSection } from './credits.ts';
import { Footer } from './footer.ts';
import { GeneralSection } from './general.ts';
import { LookSection } from './look.ts';
import { PluginsSection } from './plugins.ts';
import { TelegramSection } from './telegram.ts';
import { Plugin, Scheme, pluginsOf, type SectionProps } from './section.ts';

const Msg = UiSchema.TaggedEnum({
  Chose: { id: Schema.String },
  CameSchemes: { schemes: Schema.Array(Scheme), version: Schema.String },
  CamePlugins: { plugins: Schema.Array(Plugin) },
  CameAgents: {},
  PressedEnter: {},
  ClickedReset: {},
  OpenedAgents: { focus: Schema.String },
  Left: {},
  Done: {},
});
export const SettingsEvents = UiSchema.TaggedEnum({ Closed: {}, OpenAgents: { focus: Schema.String } });

type H = Html.H<typeof Msg.Type>;
/** A section of the window: its name, in the list and over its cards, and its component. */
const section = <N>(id: string, title: Text, draw: (h: H, props: SectionProps) => N) => ({ id, title, draw });
const FIRST = section('look', msg('dialogs.secLook', 'Appearance'), (h, props) => LookSection(h, { props }));
const SECTIONS = [
  FIRST,
  section('gen', msg('dialogs.secGeneral', 'General'), (h, props) => GeneralSection(h, { props })),
  section('plg', msg('dialogs.plaginy', 'Plugins'), (h, props) => PluginsSection(h, { props })),
  section('brw', msg('dialogs.brauzer', 'Browser'), (h, props) => BrowserSection(h, { props })),
  section('agt', msg('dialogs.agenty', 'Agents'), (h, props) =>
    AgentsSection(h, {
      props,
      onEmit: { Opened: ({ focus }) => Msg.OpenedAgents({ focus }), Listed: () => Msg.CameAgents() },
    }),
  ),
  section('api', msg('dialogs.secApi', 'API credits'), (h, props) => CreditsSection(h, { props })),
  section('tg', msg('dialogs.secTg', 'Telegram'), (h, props) => TelegramSection(h, { props })),
];

/** What the window takes of the first read. */
const PARTS = { parts: ['schemes', 'version'] } as const;
/** "Reset": these keys and no others (t245, t1097). */
const DEFAULTS = { uiZoom: 100, termFont: FONT.normal, mdShift: 0, sound: true, notify: true, copySelect: true };

/** Another section starts from its top. */
const ToTop = Mount.make('SettingsToTop', { args: { section: Schema.String } }, (node: HTMLElement, _args, changes) =>
  changes.pipe(Stream.runForEach(() => Effect.sync(() => void (node.scrollTop = 0)))),
);

const SettingsView = Html.component({
  name: 'SettingsWindow',
  model: Schema.Struct({
    section: Schema.String,
    /** null until main answers. */
    schemes: Schema.NullOr(Schema.Array(Scheme)),
    /** The version of the program, '' while main has not said. */
    version: Schema.String,
    plugins: Schema.NullOr(Schema.Array(Plugin)),
    enters: Schema.Finite,
    came: Schema.Finite,
  }),
  message: Msg,
  events: SettingsEvents,
  reads: { lang: Lang, settings: Settings },
}).make({
  init: ($) =>
    $.set({ section: FIRST.id, schemes: null, version: '', plugins: null, enters: 0, came: 0 }).run(
      SettingsParts.make({ payload: [PARTS] }).pipe(
        Command.match({
          onSuccess: ({ schemes, version }) => Msg.CameSchemes({ schemes: schemes ?? [], version: version ?? '' }),
          onFailure: () => Msg.CameSchemes({ schemes: [], version: '' }),
        }),
      ),
    ),
  update: {
    Chose: ($, { id }) => $.evolve({ section: id }),
    // The window is drawn now, and then the plugins are asked for, as in 1.3.0: the section "General" sees them come.
    CameSchemes: ($, { schemes, version }) =>
      $.evolve({ schemes, version }).run(
        PluginsList.make().pipe(
          Command.match({
            onSuccess: (list) => Msg.CamePlugins({ plugins: pluginsOf(list) }),
            onFailure: () => Msg.CamePlugins({ plugins: [] }),
          }),
        ),
      ),
    CamePlugins: ($, { plugins }) => $.evolve({ plugins, came: $.model.came + 1 }),
    CameAgents: ($) => $.evolve({ came: $.model.came + 1 }),
    PressedEnter: ($) => $.evolve({ enters: $.model.enters + 1 }),
    ClickedReset: ($) =>
      $.run(
        SettingsChange.make({ patch: DEFAULTS }).pipe(
          Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }),
        ),
      ),
    OpenedAgents: ($, { focus }) => $.emit(SettingsEvents.OpenAgents({ focus })),
    Left: ($) => $.emit(SettingsEvents.Closed()),
    Done: ($) => $.model,
  },
  view: (h, { section: chosen, schemes, version, plugins, enters, came }) => {
    if (!h.reads.settings || !schemes) return h.div.attr('hidden', '');
    const { t, say } = translator(h.reads.lang);
    const now = SECTIONS.find((s) => s.id === chosen) ?? FIRST;
    return Modal(h, {
      props: { title: t('dialogs.nastroyki', 'Settings'), width: 780, kind: 'set', enter: true },
      onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.PressedEnter() },
      slots: {
        body: [
          h.div.class('set-wrap').children(
            h.div.class('set-nav').children(
              ...SECTIONS.map((s) =>
                h.button
                  .class(s === now && 'on')
                  .attrs({ 'data-testid': TESTID.settingsSection, 'data-id': s.id, 'data-p': s.id })
                  .on('click', Msg.Chose({ id: s.id }))
                  .children(say(s.title)),
              ),
            ),
            h.div
              .class('set-main')
              .onMount(ToTop({ section: now.id }).pipe(Mount.map(() => Component.noop)))
              .children(
                h.div.class('set-h').children(say(now.title)),
                ...SECTIONS.map((s) => s.draw(h, { shown: s === now, plugins, schemes, enters, came })),
              ),
          ),
          Footer(h, {
            props: { version },
            onEmit: { Reset: () => Msg.ClickedReset(), Close: () => Msg.Left() },
          }),
        ],
      },
    });
  },
});

export const SettingsWindow = SettingsView.pipe(
  Component.provide(Layer.mergeAll(SettingsParts.layer, PluginsList.layer)),
);
