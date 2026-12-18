// "Context window" of a Claude tab (docs/renderer-inventory.md S12; t2081), from renderer/dialogs.js `ctxWin`:
// "Same as others", 400K, 1M and "Custom…" (100 to 1000 thousand tokens). The window of a claude that runs does not
// change, so the new one comes with the restart of the tab; the note under the choice says so.
//   model.ctx && CtxWin(h, { props: { name, value, run, now }, onEmit: { Closed: ({ answer }) => Msg.Chose({ answer }) } })
// `answer` is null for "Cancel"; else `value` is the number of tokens as a string, '' for the one of all, and `restart`
// is "Save and restart". Enter saves, as "Save".
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Lang, type Translator, translator } from './i18n.ts';
import { Modal } from './modal.ts';
import { TESTID } from './testids.ts';

/** Tokens in short: 400000 is "400K", 1000000 "1M" (project-page.js `ctxShort`). */
export const ctxShort = (t: Translator['t'], v: string | number): string => {
  const n = Number(v);
  return n >= 1000000 && n % 1000000 === 0
    ? t('page.ctxMln', '{n}M', { n: n / 1000000 })
    : t('page.ctxThousand', '{n}K', { n: Math.round(n / 1000) });
};

const PRESET = ['', '400000', '1000000'];
/** The value chosen: the tokens as a string, '' for the one of all, null when the own number is not a good one. */
export const ctxValue = (sel: string, own: string): string | null => {
  if (sel !== 'own') return sel;
  const k = own.trim();
  if (!/^[0-9]{3,4}$/.test(k) || Number(k) < 100 || Number(k) > 1000) return null;
  return String(Number(k) * 1000);
};

const Answer = Schema.NullOr(Schema.Struct({ value: Schema.String, restart: Schema.Boolean }));
const CtxMessage = UiSchema.TaggedEnum({
  Picked: { sel: Schema.String },
  Typed: { own: Schema.String },
  Agreed: { restart: Schema.Boolean },
  Left: {},
});
export const CtxWinEvents = UiSchema.TaggedEnum({ Closed: { answer: Answer } });

/** The field of an own number takes the focus when "Custom…" is chosen, as the legacy `input.focus()`. */
const FocusOwn = Mount.make('FocusOwn', { args: { on: Schema.Finite } }, (input: HTMLInputElement, first, changes) =>
  Effect.gen(function* () {
    let on = first.on;
    yield* changes.pipe(
      Stream.runForEach((next) =>
        Effect.sync(() => {
          if (next.on !== on && next.on > 0) input.focus();
          on = next.on;
        }),
      ),
    );
    return Component.noop;
  }),
);

export const CtxWin = Html.component({
  name: 'CtxWin',
  props: Schema.Struct({
    /** The name of the tab. */
    name: Schema.String,
    /** The window set for the tab, and the one its claude runs with ('' — as for all). */
    value: Schema.String,
    run: Schema.String,
    /** The window of all, in short, from Claude's settings; '' when it is not known. */
    now: Schema.String,
  }),
  /** `own`: the field of an own number; `chose`: how many times "Custom…" was pressed, for its focus. */
  model: Schema.Struct({ sel: Schema.String, own: Schema.String, chose: Schema.Finite }),
  message: CtxMessage,
  events: CtxWinEvents,
  reads: { lang: Lang },
}).make({
  init: ({ props }) =>
    PRESET.includes(props.value)
      ? { sel: props.value, own: '', chose: 0 }
      : { sel: 'own', own: String(Math.round(Number(props.value) / 1000)), chose: 0 },
  update: ($, message) =>
    CtxMessage.match(message, {
      Picked: ({ sel }) => $.evolve({ sel, chose: sel === 'own' ? $.model.chose + 1 : $.model.chose }),
      Typed: ({ own }) => $.evolve({ own }),
      Agreed: ({ restart }) => {
        const value = ctxValue($.model.sel, $.model.own);
        return value === null ? $.model : $.emit(CtxWinEvents.Closed({ answer: { value, restart } }));
      },
      Left: () => $.emit(CtxWinEvents.Closed({ answer: null })),
    }),
  view: (h, { sel, own, chose }) => {
    const { t } = translator(h.reads.lang);
    const { name, run, now } = h.props;
    const value = ctxValue(sel, own);
    const choice = (v: string, words: string) =>
      h.button
        .class(v === sel && 'on')
        .attr('data-v', v)
        .on('click', CtxMessage.Picked({ sel: v }))
        .children(words);
    // The window of a claude that runs does not change: the new one comes after the tab restarts (probe t2081).
    const note =
      value !== null && value !== run
        ? t('dialogs.ctxAfter', 'Becomes {n} after the tab restarts. The conversation continues from the same point.', {
            n: value ? ctxShort(t, value) : t('dialogs.ctxAllLow', 'same as others'),
          })
        : '';
    return Modal(h, {
      props: {
        title: t('dialogs.ctxTitle', 'Context window — {name}', { name }),
        width: 560,
        kind: 'ctx',
        enter: true,
      },
      onEmit: { Cancelled: () => CtxMessage.Left(), Entered: () => CtxMessage.Agreed({ restart: false }) },
      slots: {
        body: [
          h.div
            .class('msg')
            .children(
              h.div
                .class('muted')
                .children(
                  t(
                    'dialogs.ctxText',
                    'The point at which Claude compacts the conversation by itself. Set for this tab only.',
                  ),
                ),
            ),
          h.div
            .class('seg')
            .children(
              choice(
                '',
                now
                  ? t('dialogs.ctxAllNow', 'Same as others ({n})', { n: now })
                  : t('dialogs.ctxAll', 'Same as others'),
              ),
              choice('400000', ctxShort(t, '400000')),
              choice('1000000', ctxShort(t, '1000000')),
              choice('own', t('dialogs.ctxOwn', 'Custom…')),
            ),
          h.div
            .class('ctx-own')
            .attr('hidden', sel !== 'own' ? '' : undefined)
            .children(
              h.input
                .class('field', 'num')
                .attrs({
                  'data-testid': TESTID.dialogField,
                  type: 'number',
                  min: '100',
                  max: '1000',
                  step: '10',
                  spellcheck: 'false',
                })
                .value(own)
                .on('input', ({ value: typed }) => CtxMessage.Typed({ own: typed }))
                .onMount(FocusOwn({ on: chose })),
              h.span.class('muted').children(t('dialogs.ctxOwnHint', 'thousand tokens, 100 to 1000')),
            ),
          h.div
            .class('ctx-err')
            .children(
              value === null ? t('dialogs.ctxBad', 'Enter a whole number from 100 to 1000 (thousand tokens)') : '',
            ),
          h.div.class('ctx-note').children(note),
          h.div.class('btns').children(
            h.button
              .class('cancel')
              .attr('data-testid', TESTID.dialogCancel)
              .on('click', CtxMessage.Left())
              .children(t('common.cancel', 'Cancel')),
            h.button
              .class('bbtn', 'restart')
              .disabled(value === null)
              .on('click', CtxMessage.Agreed({ restart: true }))
              .children(t('dialogs.ctxRestart', 'Save and restart')),
            h.button
              .class('ok')
              .attr('data-testid', TESTID.dialogOk)
              .disabled(value === null)
              .on('click', CtxMessage.Agreed({ restart: false }))
              .children(t('common.save', 'Save')),
          ),
        ],
      },
    });
  },
});
