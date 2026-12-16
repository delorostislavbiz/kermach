// "Settings", the section "Plugins" (docs/renderer-inventory.md S18): a switch for each plugin (t182); the project windows
// take it at once. From renderer/dialogs.js `settings`.
// - "Themes" has no switch: a scheme chosen in the list "Theme" turns it on (t723).
// - "Browser" is no plugin of the list and stands last (t188). Main turns it off itself and asks first when there are
//   tabs with sites, so its switch waits for the answer.
// - A person's own plugin says under its switch what it may do, and its main part has a box of its own (t855, t1384).
import { Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { BrowserDisable } from '../../adapter/settings.ts';
import { Lang, translator } from '../i18n.ts';
import { Settings, SettingsChange, type SettingsPatch } from '../settings.ts';
import { TESTID } from '../testids.ts';
import { SectionProps, isOn, pane } from './section.ts';

const BROWSER = 'browser';

const Msg = UiSchema.TaggedEnum({
  Switched: { id: Schema.String, on: Schema.Boolean },
  SwitchedMain: { id: Schema.String, on: Schema.Boolean },
  /** Main's answer about "Browser". */
  Left: { off: Schema.Boolean },
  /** The settings changed, here or in another window. */
  Came: {},
  Done: {},
});

const PluginsView = Html.component({
  name: 'SettingsPlugins',
  props: SectionProps,
  /** `leaving`: "Browser" is shown as off before the settings say so, while main asks. */
  model: Schema.Struct({ leaving: Schema.Boolean }),
  message: Msg,
  reads: { lang: Lang, settings: { provider: Settings, onChange: () => Msg.Came() } },
}).make({
  init: () => ({ leaving: false }),
  update: ($, message) => {
    const now = $.reads.settings;
    if (!now) return $.model;
    const put = (patch: SettingsPatch) =>
      SettingsChange.make({ patch }).pipe(Command.match({ onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() }));
    return Msg.match(message, {
      Switched: ({ id, on }) => {
        if (id === BROWSER && !on)
          return $.set({ leaving: true }).run(
            BrowserDisable.make({}).pipe(
              Command.match({
                onSuccess: (r) => Msg.Left({ off: (r as { readonly ok?: unknown } | null)?.ok === true }),
                onFailure: () => Msg.Left({ off: false }),
              }),
            ),
          );
        const langs = $.props.plugins?.find((p) => p.id === id)?.langs ?? {};
        // The chosen language goes with its plugin, in the same call (t184): no settings with a language and no dictionary.
        const gone = !on && !!now.lang && Object.hasOwn(langs, now.lang);
        return $.set({ leaving: false }).run(put({ plugins: { [id]: on }, ...(gone ? { lang: '' } : {}) }));
      },
      SwitchedMain: ({ id, on }) => $.run(put({ pluginMain: { [id]: on } })),
      Left: ({ off }) => ({ leaving: off && now.plugins[BROWSER] !== false }),
      Came: () => ({ leaving: false }),
      Done: () => $.model,
    });
  },
  view: (h, { leaving }) => {
    const { shown, plugins } = h.props;
    const { lang, settings: s } = h.reads;
    if (!s) return pane(h, 'plg', shown);
    const { t, plugin } = translator(lang);
    const box = (attrs: Readonly<Record<string, string>>, on: boolean, change: (on: boolean) => typeof Msg.Type) =>
      h.input
        .attrs({ ...attrs, type: 'checkbox' })
        .checked(on)
        .on('change', ({ checked }) => change(checked));
    const row = (id: string, name: string, on: boolean) =>
      h.label
        .key(id)
        .class('chk')
        .children(
          box({ 'data-testid': TESTID.settingsPluginSwitch, 'data-plugin': id, 'data-id': id }, on, (next) =>
            Msg.Switched({ id, on: next }),
          ),
          h.span(name),
        );
    return pane(
      h,
      'plg',
      shown,
      h.div
        .class('sec', 'plg')
        .attr('hidden', plugins ? undefined : '')
        .children(
          h.div.class('cap').children(t('dialogs.plaginy', 'Plugins')),
          ...(plugins ?? [])
            .filter((p) => p.id !== 'themes')
            .flatMap((p) => [
              row(p.id, plugin(p.id, p.name), isOn(s, plugins, p.id)),
              p.own &&
                h.div
                  .key(`${p.id} own`)
                  .class('muted', 'pown')
                  .attrs({ 'data-id': p.id, style: 'margin:-4px 0 6px 22px;font-size:11px' })
                  .children(
                    t(
                      'dialogs.pluginOwn',
                      'Your own plugin: the window code runs apart from the window — it does not write to terminals, files and network are closed to it. The main part (main.js), if there is one and the checkbox allows it, gets the same rights as the program: runs commands, reads and changes files. Turn it on only if you trust its author.',
                    ),
                  ),
              p.own &&
                p.main &&
                h.label
                  .key(`${p.id} main`)
                  .class('chk', 'pmain')
                  .attr('style', 'margin:-2px 0 6px 22px')
                  .children(
                    box(
                      { 'data-testid': TESTID.settingsPluginMain, 'data-plugin': p.id, 'data-main': p.id },
                      s.pluginMain[p.id] === true,
                      (on) => Msg.SwitchedMain({ id: p.id, on }),
                    ),
                    h.span(t('dialogs.pluginMain', 'Main part (main.js): allow it to run with the program’s rights')),
                  ),
            ]),
          row(BROWSER, t('dialogs.brauzer', 'Browser'), !leaving && isOn(s, plugins, BROWSER)),
        ),
    );
  },
});

export const PluginsSection = PluginsView.pipe(Component.provide(BrowserDisable.layer));
