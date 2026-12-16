// "Settings", the section "Appearance" (docs/renderer-inventory.md S16): the theme (t723), the font of the windows, the font
// of the terminal (t181), the frame of a project (t484). From renderer/dialogs.js `themeList`, `frameRow`, `font`.
import { Schema } from 'effect';
import { Command, UiAtom, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Lang, msg, translator } from '../i18n.ts';
import { mediaAtom } from '../media.ts';
import { Settings, SettingsChange, ZOOMS, type SettingsPatch } from '../settings.ts';
import { TESTID, type TestId } from '../testids.ts';
import { SELECT, SectionProps, isOn, pane } from './section.ts';
import { themeItem, themePatch } from './theme.ts';

/** The font of the terminal, in points. */
export const FONT = { min: 10, max: 28, normal: 17 } as const;
/** The widths of the frame of a project. Any other one, 2 and 3 of the old settings too, counts as 6. */
const FRAMES = [4, 6, 8];
const SystemDark = UiAtom.share(mediaAtom('(prefers-color-scheme: dark)'), {
  name: 'SystemDark',
  schema: Schema.Boolean,
});

const KERMACH = [
  ['kermach:system', msg('dialogs.apSystem', 'Match system')],
  ['kermach:light', msg('dialogs.uiLight', 'Light')],
  ['kermach:dark', msg('dialogs.uiDark', 'Dark')],
  ['termius', msg('dialogs.uiTermius', 'Termius Dark')],
] as const;
const NAHORNIAK = [
  ['studio:light', msg('dialogs.uiStudioLight', 'Studio Light')],
  ['studio:dark', msg('dialogs.uiStudioDark', 'Studio Dark')],
  ['deck:light', msg('dialogs.uiDeckLight', 'Console Light')],
  ['deck:dark', msg('dialogs.uiDeckDark', 'Console Dark')],
] as const;
/** macOS only: in the list while it is the chosen one, else the list would show another theme. */
const GLASS = [
  ['glass:light', msg('dialogs.uiGlassLight', 'Glass Light')],
  ['glass:dark', msg('dialogs.uiGlassDark', 'Glass Dark')],
] as const;

const Msg = UiSchema.TaggedEnum({
  ChoseTheme: { item: Schema.String },
  Put: { patch: Schema.Record(Schema.String, Schema.Unknown) },
  /** The field of the font: what is typed; what is taken (Tab, the arrows, Enter in the window); the buttons − and +. */
  TypedFont: { text: Schema.String },
  TookFont: { text: Schema.String },
  Stepped: { by: Schema.Finite },
  PressedEnter: {},
  /** The settings changed, here or in another window. */
  Came: {},
  Done: {},
});
const done = { onSuccess: () => Msg.Done(), onFailure: () => Msg.Done() };

export const LookSection = Html.component({
  name: 'SettingsLook',
  props: SectionProps,
  /** `font`: the typed text, until the settings have it. */
  model: Schema.Struct({ font: Schema.NullOr(Schema.String) }),
  message: Msg,
  reads: { lang: Lang, dark: SystemDark, settings: { provider: Settings, onChange: () => Msg.Came() } },
}).make({
  init: () => ({ font: null }),
  onPropsChange: (props, previous) => (props.enters === previous.enters ? undefined : Msg.PressedEnter()),
  update: ($, message) => {
    const now = $.reads.settings;
    if (!now) return $.model;
    const put = (patch: SettingsPatch) => SettingsChange.make({ patch }).pipe(Command.match(done));
    const font = (value: number) => {
      const n = Math.round(value);
      if (!Number.isFinite(n)) return $.set({ font: null });
      const termFont = Math.min(FONT.max, Math.max(FONT.min, n));
      return $.set({ font: termFont === now.termFont ? null : String(termFont) }).run(put({ termFont }));
    };
    return Msg.match(message, {
      ChoseTheme: ({ item }) => $.run(put(themePatch(item))),
      Put: ({ patch }) => $.run(put(patch)),
      TypedFont: ({ text }) => ({ font: text === String(now.termFont) ? null : text }),
      TookFont: ({ text }) => font(Number(text)),
      Stepped: ({ by }) => font(now.termFont + by),
      PressedEnter: () => font(Number($.model.font ?? now.termFont)),
      Came: () => ($.model.font === String(now.termFont) ? { font: null } : $.model),
      Done: () => $.model,
    });
  },
  view: (h, model) => {
    const { shown, plugins, schemes } = h.props;
    const { lang, dark, settings: s } = h.reads;
    if (!s) return pane(h, 'look', shown);
    const { t, say, plugin } = translator(lang);
    const ids = schemes.map((x) => x.id);
    const theme = themeItem(s, ids, isOn(s, plugins, 'themes'), dark);
    const item = (id: string, name: string) => h.option.key(id).attr('value', id).children(name);
    const named = (list: typeof KERMACH | typeof NAHORNIAK | typeof GLASS) =>
      list.map(([id, name]) => item(id, say(name)));
    const frame = plugins?.find((p) => p.id === 'frame');
    const bag = s.pluginSettings['frame'] as { readonly width?: unknown } | undefined;
    const width = FRAMES.find((w) => w === Number(bag?.width)) ?? 6;
    /** One of the buttons in a row: the chosen one is marked. */
    const segment = (testid: TestId, id: number, on: boolean, text: string, patch: SettingsPatch) =>
      h.button
        .class(on && 'on')
        .attrs({ 'data-testid': testid, 'data-id': String(id) })
        .on('click', Msg.Put({ patch }))
        .children(text);
    return pane(
      h,
      'look',
      shown,
      h.div.class('sec', 'thm').children(
        h.div.class('stepper').children(
          h.span.class('cap', 'tmt').attr('style', 'flex:none;margin:0').children(t('dialogs.tema', 'Theme')),
          h.select
            .class('tms')
            .attrs({ 'data-testid': TESTID.settingsTheme, style: SELECT })
            .value(theme)
            .on('change', ({ value }) => Msg.ChoseTheme({ item: value }))
            .children(
              h.optgroup.attr('label', 'Kermach').children(...named(KERMACH)),
              schemes.length > 0 &&
                h.optgroup
                  .attr('label', t('dialogs.temaSchemes', 'Schemes'))
                  .children(...schemes.map((x) => item(`scheme:${x.id}`, x.name))),
              h.optgroup
                .attr('label', t('dialogs.temaNahorniak', 'Nahorniak themes'))
                .children(...named(NAHORNIAK), ...named(GLASS).filter((_, i) => GLASS[i]?.[0] === theme)),
            ),
        ),
      ),
      h.div
        .class('sec')
        .children(
          h.div.class('cap', 'zoom').children(t('dialogs.razmerShriftaOkon', 'Window font size')),
          h.div
            .class('seg')
            .children(...ZOOMS.map((z) => segment(TESTID.settingsZoom, z, z === s.uiZoom, `${z} %`, { uiZoom: z }))),
        ),
      h.div.class('sec').children(
        h.div.class('cap', 'font').children(t('dialogs.razmerShriftaTerminala', 'Terminal font size')),
        h.div.class('stepper').children(
          h.button
            .class('m')
            .attrs({ 'data-testid': TESTID.settingsFontLess, title: t('dialogs.menshe', 'Smaller') })
            .on('click', Msg.Stepped({ by: -1 }))
            .children('−'),
          h.input
            .class('num')
            .attrs({
              'data-testid': TESTID.settingsFont,
              type: 'number',
              min: String(FONT.min),
              max: String(FONT.max),
              step: '1',
            })
            .value(model.font ?? String(s.termFont))
            .on('input', ({ value }) => Msg.TypedFont({ text: value }))
            .on('change', ({ value }) => Msg.TookFont({ text: value })),
          h.button
            .class('p')
            .attrs({ 'data-testid': TESTID.settingsFontMore, title: t('dialogs.bolshe', 'Larger') })
            .on('click', Msg.Stepped({ by: 1 }))
            .children('+'),
          h.span.class('hint').children(t('dialogs.poUmolchaniyu', 'default {v}', { v: FONT.normal })),
        ),
      ),
      frame &&
        isOn(s, plugins, 'frame') &&
        h.div.class('frm').children(
          h.div.class('cap').children(plugin(frame.id, frame.name)),
          h.div
            .class('stepper')
            .attr('style', 'margin-left:22px')
            .children(
              h.span.attr('style', 'flex:none;width:72px').children(t('dialogs.tolshchinaRamki', 'Thickness')),
              h.div
                .class('seg')
                .attr('style', 'flex:1')
                .children(
                  ...FRAMES.map((w) =>
                    segment(TESTID.settingsFrame, w, w === width, `${w} px`, {
                      pluginSettings: { ...s.pluginSettings, frame: { ...bag, width: w } },
                    }),
                  ),
                ),
            ),
        ),
    );
  },
});
