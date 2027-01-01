// "Do you trust this folder?" (docs/divergence-register.md D-106), for the project window and the Projects window. It gives
// the answer to main itself and closes when main has taken it:
//   TrustDialog(h, { props: { trust }, onEmit: { Closed: ({ trust, yes }) => Msg.TrustClosed({ trust, yes }) } })
// - "Not now" has the focus first; Esc, the cross and another dialog in its place mean it too. "Trust" is off for the first
//   second of each question, also of one that takes the place of another, and takes only a press that has begun on it after
//   that (trust-press.ts).
// - When the folder is not what was shown, main writes nothing and gives the new question, and the dialog shows that one.
//   An answer that was not written, or a server that is silent now, is said in the dialog, which stays.
// - The folders are the text of an element, never markup, and all of it is there: main shows what is not seen in a name by its
//   code (main/shown-path.ts), a long one goes on in the next line, and every space keeps its place.
// - A window takes it from trust-lazy.ts, which loads it when the first question comes.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command, Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { TrustAnswer, TrustView } from '../adapter/trust.ts';
import { errorText } from './error-text.ts';
import { Lang, translator } from './i18n.ts';
import { Modal } from './modal.ts';
import { TESTID } from './testids.ts';
import { trustPress } from './trust-press.ts';
import { trustReason } from './trust-words.ts';

const Msg = UiSchema.TaggedEnum({
  Pressed: { yes: Schema.Boolean },
  Told: { yes: Schema.Boolean, trust: TrustView },
  Refused: { yes: Schema.Boolean, text: Schema.String },
});
/**
 * `trust`: the state main has told, null when it did not take a "Not now". `yes`: the person has answered "Trust", and the
 * folder is trusted.
 */
export const TrustEvents = UiSchema.TaggedEnum({
  Closed: { trust: Schema.NullOr(TrustView), yes: Schema.Boolean },
});

/** The kit does not tell a handler of `click` who has made it, so the button listens itself. */
const Trusted = Mount.makeStream('Trusted', {}, (node: HTMLButtonElement) =>
  Stream.callback<null>((queue: Queue.Queue<null, Cause.Done>) =>
    Effect.acquireRelease(
      Effect.sync(() => trustPress(node, () => void Queue.offerUnsafe(queue, null))),
      (off) => Effect.sync(off),
    ),
  ),
);

/**
 * "Not now" of a question in the place of another gets the focus as that of the first one, which `Surface` gives: the button that
 * had it has gone. In a microtask, as there.
 */
const FirstAgain = Mount.make('FirstAgain', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    queueMicrotask(() => {
      if (node.isConnected) node.focus({ focusVisible: true });
    });
    return Component.noop;
  }),
);

const folder = <M>(h: Html.H<M>, dir: string) => h.div.class('fpath').children(dir);

const TrustDialogNoDeps = Html.component({
  name: 'TrustDialog',
  props: Schema.Struct({ trust: TrustView }),
  model: Schema.Struct({
    trust: TrustView,
    /** The folder is another than the one shown before: nothing was written. */
    changed: Schema.Boolean,
    /** The answer is on its way. */
    busy: Schema.Boolean,
    error: Schema.String,
  }),
  message: Msg,
  events: TrustEvents,
  reads: { lang: Lang },
}).make({
  init: ($) => $.set({ trust: $.props.trust, changed: false, busy: false, error: '' }),
  update: {
    Pressed: ($, { yes }) =>
      $.model.busy
        ? $.model
        : $.evolve({ busy: true, error: '' }).run(
            TrustAnswer.make({ payload: [$.model.trust.ask ?? '', yes] }).pipe(
              Command.match({
                onSuccess: (trust) => Msg.Told({ yes, trust }),
                onFailure: (error) => Msg.Refused({ yes, text: errorText(error) || error.message || String(error) }),
              }),
            ),
          ),
    Told: ($, { yes, trust }) => {
      if (trust.st === 'yes' || (!yes && trust.st === 'no'))
        return $.emit(TrustEvents.Closed({ trust, yes: yes && trust.st === 'yes' }));
      if (trust.ask) return $.evolve({ trust, changed: true, busy: false });
      // Nothing can be answered now, so "Not now" just closes.
      return yes
        ? $.evolve({ busy: false, error: trustReason(translator($.reads.lang).t, trust) })
        : $.emit(TrustEvents.Closed({ trust, yes: false }));
    },
    Refused: ($, { yes, text }) =>
      yes ? $.evolve({ busy: false, error: text }) : $.emit(TrustEvents.Closed({ trust: null, yes: false })),
  },
  view: (h, { trust, changed, error }) => {
    const { t } = translator(h.reads.lang);
    const why = changed
      ? t(
          'trust.changed',
          'The folder is not the same as when it was shown, so nothing was written. Look at it once more.',
        )
      : trust.why === 'damaged'
        ? t('trust.damaged', 'The earlier answer about this folder cannot be read, so Kermach asks again.')
        : '';
    return Modal(h, {
      props: { title: t('trust.title', 'Do you trust this folder?'), width: 480, kind: 'q', asks: h.id('words') },
      onEmit: { Cancelled: () => Msg.Pressed({ yes: false }), Entered: () => Msg.Pressed({ yes: false }) },
      slots: {
        body: [
          h.div
            .class('msg')
            .attr('id', h.id('words'))
            .children(
              why ? h.div(why) : null,
              folder(h, trust.project),
              trust.top ? h.div(t('trust.top', 'Git takes its settings from the folder above:')) : null,
              trust.top ? folder(h, trust.top) : null,
              h.div(
                t(
                  'trust.text',
                  'Kermach can start git, check commands and agents in it. The settings in the folder itself can start other programs.',
                ),
              ),
              trust.auto
                ? h.div(
                    t(
                      'trust.auto',
                      'An automation may be working in this folder. After “Not now” it will not start here either.',
                    ),
                  )
                : null,
              h.div(t('trust.stranger', 'If the folder came from somebody you do not know, look at its files first.')),
              h.div
                .class('muted')
                .children(t('trust.own', "This is Kermach's own question. The agent may still ask its own.")),
              error ? h.div.class('bad').attr('role', 'alert').children(error) : null,
            ),
          // New buttons for each question: the second of "Trust" begins again, and a press on the old one is none on this.
          h.div
            .key(`buttons ${trust.ask ?? ''}`)
            .class('btns')
            .children(
              h.button
                .class('cancel')
                .attrs({ 'data-testid': TESTID.dialogCancel, 'data-focus': '' })
                .onMount(FirstAgain())
                .on('click', Msg.Pressed({ yes: false }))
                .children(t('trust.no', 'Not now')),
              h.button
                .class('ok', 'yes')
                .attr('data-testid', TESTID.dialogOk)
                .onMount(Trusted().pipe(Mount.map(() => Msg.Pressed({ yes: true }))))
                .children(t('trust.yes', 'Trust')),
            ),
        ],
      },
    });
  },
});

export const TrustDialog = TrustDialogNoDeps.pipe(Component.provide(TrustAnswer.layer));
