// "Settings", the section "Browser" (docs/renderer-inventory.md S19): the sizes of the views "Mobile" and "Tablet" of a site tab
// (t207), the person's own sizes (t1146): a name, a width and a height, "×", "Add", eight at most with the two. From
// renderer/dialogs.js `browserViews`. They are the browser plugin's own: written with `plugin.call('browser', 'browser:views-set')`.
// - The rows are there only while the plugin Browser is on; with it off the section says so (t188).
// - Main takes a number or not and answers with the views it has: the fields take the answer, so a number main refuses
//   comes back as the old one. A text that is typed stays until then, as it does in the legacy window.
// - A change of the list of own sizes is counted from the list that was sent, not from the last answer (t1226): two changes
//   in a row keep both.
// - A wrong own size (an empty name, a number that is none or outside 200–4000) is not sent: the field gets the old text and
//   is red for three seconds.
import { Effect, Layer, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { BrowserViews, BrowserViewsSet } from '../../adapter/settings.ts';
import { Lang, translator } from '../i18n.ts';
import { Settings } from '../settings.ts';
import { TESTID, type TestId } from '../testids.ts';
import { SectionProps, isOn, pane } from './section.ts';

/** How many sizes there are at most, "Mobile" and "Tablet" too. */
export const SIZES_MAX = 8;
/** The smallest and the largest size main takes. */
const FROM = 200;
const TO = 4000;
/** How long a wrong field stays red, in milliseconds. */
const BAD_MS = 3000;

const Size = Schema.Struct({ width: Schema.Finite, height: Schema.Finite });
const Custom = Schema.Struct({ id: Schema.String, name: Schema.String, width: Schema.Finite, height: Schema.Finite });
export type Custom = typeof Custom.Type;
const Sizes = Schema.Struct({ mobile: Size, tablet: Size });
/** The two built-in views, their order, the words and the sizes they have by default (spaces that do not break). */
const ROWS = [
  { k: 'mobile', def: '390 × 844' },
  { k: 'tablet', def: '820 × 1180' },
] as const;
type Kind = (typeof ROWS)[number]['k'];
type Dim = 'width' | 'height';

/** The views of an answer of main, or null for an answer that is none (the fields stay as they are). */
export const viewsOf = (answer: unknown): { sizes: typeof Sizes.Type; custom: readonly Custom[] } | null => {
  const v = answer as { mobile?: unknown; tablet?: unknown; custom?: unknown } | null;
  if (!v || !v.mobile || !v.tablet) return null;
  const size = (o: unknown) => {
    const s = o as { width?: unknown; height?: unknown };
    return { width: Number(s.width), height: Number(s.height) };
  };
  const custom = Array.isArray(v.custom)
    ? (v.custom as readonly Record<string, unknown>[]).map((c) => ({
        id: String(c['id']),
        name: String(c['name']),
        ...size(c),
      }))
    : [];
  return { sizes: { mobile: size(v.mobile), tablet: size(v.tablet) }, custom };
};
/** Whether a text is a size main takes. */
export const okNum = (text: string): boolean => /^\d+$/.test(text.trim()) && Number(text) >= FROM && Number(text) <= TO;

const Msg = UiSchema.TaggedEnum({
  /** The text of a field, as it is typed; the key is `mobile.width`, `<id>.name`, `<id>.height`… */
  Typed: { key: Schema.String, text: Schema.String },
  TookSize: { k: Schema.Literals(['mobile', 'tablet']), d: Schema.Literals(['width', 'height']), text: Schema.String },
  TookName: { id: Schema.String, text: Schema.String },
  TookDim: { id: Schema.String, d: Schema.Literals(['width', 'height']), text: Schema.String },
  Deleted: { id: Schema.String },
  Added: {},
  /** The plugin list came: the views are asked for. */
  Came: {},
  Answered: { answer: Schema.Unknown },
  /** A wrong field gets its old text; later it is not red any more. */
  Reverted: { key: Schema.String },
  Unbad: { key: Schema.String },
  Done: {},
});

/** A pause, then a message: the reversal of a wrong field, and the end of its red. */
class Pause extends Command.Service<Pause>()('kermach/BrowserPause', {
  args: { ms: Schema.Finite },
  success: Schema.Void,
  // Nothing here fails; the type is for Command.match, which asks for both ways.
  error: Schema.String,
}) {
  static readonly layer = this.toLayer(Effect.succeed(({ ms }) => (ms > 0 ? Effect.sleep(ms) : Effect.void)));
}

const askViews = () =>
  BrowserViews.make({}).pipe(
    Command.match({ onSuccess: (answer) => Msg.Answered({ answer }), onFailure: () => Msg.Done() }),
  );
const write = (patch: unknown) =>
  BrowserViewsSet.make({ patch }).pipe(
    Command.match({ onSuccess: (answer) => Msg.Answered({ answer }), onFailure: () => Msg.Done() }),
  );

const BrowserView = Html.component({
  name: 'SettingsBrowser',
  props: SectionProps,
  model: Schema.Struct({
    /** null until main answers. */
    sizes: Schema.NullOr(Sizes),
    /** The own sizes as they were sent last. */
    custom: Schema.Array(Custom),
    /** The texts that are typed, until main answers. */
    typed: Schema.Record(Schema.String, Schema.String),
    /** The red fields. */
    bad: Schema.Array(Schema.String),
    /** How many times the list of own sizes was drawn anew: the legacy window makes its rows again at every answer, so a focus in one is lost. */
    drawn: Schema.Finite,
  }),
  message: Msg,
  reads: { lang: Lang, settings: Settings },
}).make({
  init: ($) => {
    const model = { sizes: null, custom: [], typed: {}, bad: [], drawn: 0 };
    return $.props.plugins ? $.set(model).run(askViews()) : model;
  },
  onPropsChange: (props, previous) => (previous.plugins === null && props.plugins !== null ? Msg.Came() : undefined),
  update: ($, message) => {
    const { model } = $;
    const { custom } = model;
    const typed = (key: string, text: string) => ({ ...model.typed, [key]: text });
    /** Sends the list of own sizes; the fields keep their text until the answer. */
    const save = (next: readonly Custom[], key?: string, text?: string) =>
      $.evolve({ custom: next, typed: key === undefined ? model.typed : typed(key, text ?? '') }).run(
        write({ custom: next }),
      );
    /** A wrong field: it has its text for a moment, then the old one, and it is red. */
    const bad = (key: string, text: string) =>
      $.evolve({ typed: typed(key, text), bad: [...model.bad, key] }).run(
        Pause.make({ ms: 0 }).pipe(
          Command.match({ onSuccess: () => Msg.Reverted({ key }), onFailure: () => Msg.Done() }),
        ),
        Pause.make({ ms: BAD_MS }).pipe(
          Command.match({ onSuccess: () => Msg.Unbad({ key }), onFailure: () => Msg.Done() }),
        ),
      );
    const change = (id: string, patch: Partial<Custom>) => custom.map((c) => (c.id === id ? { ...c, ...patch } : c));
    return Msg.match(message, {
      Typed: ({ key, text }) => ({ ...model, typed: typed(key, text) }),
      TookSize: ({ k, d, text }) =>
        $.evolve({ typed: typed(`${k}.${d}`, text) }).run(write({ [k]: { [d]: Number(text) } })),
      TookName: ({ id, text }) => {
        const key = `${id}.name`;
        const name = text.trim();
        return name ? save(change(id, { name }), key, text) : bad(key, text);
      },
      TookDim: ({ id, d, text }) => {
        const key = `${id}.${d}`;
        return okNum(text) ? save(change(id, { [d]: Number(text) }), key, text) : bad(key, text);
      },
      Deleted: ({ id }) => save(custom.filter((c) => c.id !== id)),
      Added: () => {
        if (2 + custom.length >= SIZES_MAX) return model;
        const name = `${translator($.reads.lang).t('dialogs.razmer', 'Size')} ${custom.length + 1}`;
        return save([...custom, { id: Date.now().toString(36), name, width: 1024, height: 768 }]);
      },
      Came: () => $.run(askViews()),
      Answered: ({ answer }) => {
        const v = viewsOf(answer);
        return v ? { sizes: v.sizes, custom: v.custom, typed: {}, bad: [], drawn: model.drawn + 1 } : model;
      },
      Reverted: ({ key }) => ({
        ...model,
        typed: Object.fromEntries(Object.entries(model.typed).filter(([k]) => k !== key)),
      }),
      Unbad: ({ key }) => ({ ...model, bad: model.bad.filter((k) => k !== key) }),
      Done: () => model,
    });
  },
  view: (h, model) => {
    const { shown, plugins } = h.props;
    const { lang, settings: s } = h.reads;
    if (!s) return pane(h, 'brw', shown);
    const { t } = translator(lang);
    const off = !isOn(s, plugins, 'browser');
    const text = (key: string, was: string) => model.typed[key] ?? was;
    const red = (key: string) => model.bad.includes(key) && 'bad';
    const num = (
      testid: TestId,
      id: string,
      key: string,
      was: number | undefined,
      d: Dim,
      on: (text: string) => typeof Msg.Type,
    ) =>
      h.input
        .class(red(key))
        .attrs({
          'data-testid': testid,
          'data-id': id,
          'data-d': d,
          type: 'number',
          min: String(FROM),
          max: String(TO),
          step: '1',
          style: 'width:52px;padding:0 4px',
          title: d === 'width' ? t('dialogs.shirina', 'Width') : t('dialogs.vysota', 'Height'),
        })
        .value(text(key, was === undefined ? '' : String(was)))
        .on('input', ({ value }) => Msg.Typed({ key, text: value }))
        .on('change', ({ value }) => on(value));
    const label = (k: Kind) => (k === 'mobile' ? t('dialogs.mobilnyy', 'Mobile') : t('dialogs.planshet', 'Tablet'));
    const full = 2 + model.custom.length >= SIZES_MAX;
    return pane(
      h,
      'brw',
      shown,
      h.div
        .class('set-off')
        .attr('hidden', off ? undefined : '')
        .children(t('dialogs.brauzerOff', 'The browser is off — you can turn it on in “Plugins”.')),
      plugins &&
        h.div
          .class('sec', 'bvws')
          .attr('style', off ? 'margin-top:-10px;display:none' : 'margin-top:-10px')
          .children(
            h.div.class('cap').children(t('dialogs.bviews', 'View sizes')),
            ...ROWS.map(({ k, def }) =>
              h.div
                .key(k)
                .class('stepper', 'bvw')
                .attrs({ 'data-k': k, style: 'margin-left:22px' })
                .children(
                  h.span.attr('style', 'flex:none;width:72px').children(label(k)),
                  ...(['width', 'height'] as const).flatMap((d, i) => [
                    i === 1 && h.span.key('x').children('×'),
                    num(TESTID.settingsViewDim, k, `${k}.${d}`, model.sizes?.[k][d], d, (value) =>
                      Msg.TookSize({ k, d, text: value }),
                    ),
                  ]),
                  h.span
                    .class('hint')
                    .attr('style', 'min-width:0')
                    .children(t('dialogs.poUmolchaniyu', 'default {v}', { v: def })),
                ),
            ),
            h.div.children(
              ...model.custom.map((c) =>
                h.div
                  .key(`${model.drawn}:${c.id}`)
                  .class('stepper', 'bvwc')
                  .attrs({ 'data-id': c.id, style: 'margin-left:22px' })
                  .children(
                    h.input
                      .class('bvn', red(`${c.id}.name`))
                      .attrs({
                        'data-testid': TESTID.settingsViewName,
                        'data-id': c.id,
                        maxlength: '40',
                        style: 'flex:none;width:72px;padding:0 4px;text-align:left',
                        title: t('dialogs.imyaRazmera', 'Size name'),
                      })
                      .value(text(`${c.id}.name`, c.name))
                      .on('input', ({ value }) => Msg.Typed({ key: `${c.id}.name`, text: value }))
                      .on('change', ({ value }) => Msg.TookName({ id: c.id, text: value })),
                    num(TESTID.settingsViewDim, c.id, `${c.id}.width`, c.width, 'width', (value) =>
                      Msg.TookDim({ id: c.id, d: 'width', text: value }),
                    ),
                    h.span('×'),
                    num(TESTID.settingsViewDim, c.id, `${c.id}.height`, c.height, 'height', (value) =>
                      Msg.TookDim({ id: c.id, d: 'height', text: value }),
                    ),
                    h.button
                      .class('bvdel')
                      .attrs({
                        'data-testid': TESTID.settingsViewDelete,
                        'data-id': c.id,
                        style: 'flex:none',
                        title: t('dialogs.udalitRazmer', 'Delete size'),
                      })
                      .on('click', Msg.Deleted({ id: c.id }))
                      .children('×'),
                  ),
              ),
            ),
            h.div
              .class('btns', 'bvaddw')
              .attr('style', 'justify-content:flex-start;padding:0;margin:0 0 0 22px;border:0')
              .children(
                h.button
                  .class('bvadd')
                  .attrs({
                    'data-testid': TESTID.settingsViewAdd,
                    title: full
                      ? t('dialogs.razmerovMax', 'No more than {v} sizes: delete one to add a new one', {
                          v: String(SIZES_MAX),
                        })
                      : undefined,
                  })
                  .disabled(full)
                  .on('click', Msg.Added())
                  .children(t('dialogs.dobavitRazmer', '+ Add size')),
              ),
          ),
    );
  },
});

export const BrowserSection = BrowserView.pipe(
  Component.provide(Layer.mergeAll(BrowserViews.layer, BrowserViewsSet.layer, Pause.layer)),
);
