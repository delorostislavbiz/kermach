// The frame of a dialog on the kit of Effect: the same props, slots, messages and markup as shared/modal.ts. No page uses
// it yet.
//   KitModal(h, { props: { title, width: 400, kind: 'rn', enter: true }, slots: { body: [...] },
//                 onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.Agreed() } })
// - Kept from the dialogs of the program: `Surface` (Esc, Enter, the first focus by `data-focus`, one menu or dialog at a
//   time, what waits by `whenFree`), and a press beside the dialog that does nothing. The kit gives the role and the name,
//   Tab that goes round inside, the page hidden from a screen reader, and the focus that stays when the page is pressed.
// - `trap-focus` and not `modal: true`, so not the kit's `AlertDialog` either: that one takes the focus back from whatever
//   is outside it, a dialog of the program that takes its place too, and the focus is then nowhere.
// - The title and the words stay the elements of the program: the kit names a dialog by a heading or a paragraph alone, and
//   those come with a look of their own.
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Dialog } from 'effect/ui/kit';
import { Lang, translator } from '../i18n.ts';
import { iconView } from '../icons.ts';
import { ModalEvents } from '../modal.ts';
import { Surface } from '../surface.ts';
import { TESTID } from '../testids.ts';
import { GiveBack } from './give-back.ts';

const KitModalMessage = UiSchema.TaggedEnum({ Left: {}, Agreed: {} });

/** The kit moves the focus by itself in the first frame, to `autofocus` or else to the first button: it is told of the one `Surface` has chosen. */
const FirstFocus = Mount.make('FirstFocus', {}, (node: HTMLElement) =>
  Effect.sync(() => {
    (node.querySelector('[data-focus]') ?? node).setAttribute('autofocus', '');
    return Component.noop;
  }),
);

export const KitModal = Html.component({
  name: 'KitModal',
  props: Schema.Struct({
    title: Schema.String,
    /** In points. A theme may set its own by `kind`. */
    width: Schema.Finite,
    /** The classes of the dialog for the CSS: ci, rn, q, np, set. */
    kind: Schema.optionalKey(Schema.String),
    /** The colour `--c` of the dialog, #rrggbb. */
    color: Schema.optionalKey(Schema.String),
    /** Whether Enter outside a button agrees. */
    enter: Schema.optionalKey(Schema.Boolean),
    /** The body scrolls when the window is low. */
    scroll: Schema.optionalKey(Schema.Boolean),
    /** The colour of the cross when it is the one of the icons, as in "New project"; without it the cross is the thin one. */
    cross: Schema.optionalKey(Schema.String),
    /** The id of the words of a question: a screen reader says them at once, and the dialog is an alert. */
    asks: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Null,
  message: KitModalMessage,
  events: ModalEvents,
  reads: { lang: Lang },
  /** `pic`: a tile before the title. */
  slots: ['pic', 'body'],
}).make({
  init: () => null,
  update: ($, message) =>
    KitModalMessage.match(message, {
      Left: () => $.emit(ModalEvents.Cancelled()),
      Agreed: () => $.emit(ModalEvents.Entered()),
    }),
  view: (h) => {
    const { title, width, kind, color, enter = false, scroll, cross, asks } = h.props;
    const { t } = translator(h.reads.lang);
    const keep = (): undefined => undefined;
    return Dialog(h, {
      props: { open: true, modal: 'trap-focus', disablePointerDismissal: true, finalFocus: false },
      // Esc is heard by `Surface` first, and the parent alone closes the dialog.
      onEmit: () => undefined,
      view: ({ portal, viewport, popup }) => {
        // The kit draws no portal for a closed dialog alone, and this one is open.
        const layer = portal(h.div.onMount(GiveBack())) ?? h.div;
        return layer.children(
          viewport(
            h.div
              .class('dlg-back')
              .attr('data-testid', TESTID.dialogRoot)
              // As `backdrop` (surface.ts): what happens here is kept from the elements around.
              .on('click', keep)
              .on('dblclick', keep)
              .on('pointerdown', keep)
              .on('mousedown', keep)
              .on('contextmenu', keep)
              .on('keydown', keep)
              .onMount(
                Surface({ enter }).pipe(
                  Mount.map((say) => (say === 'enter' ? KitModalMessage.Agreed() : KitModalMessage.Left())),
                ),
              ),
          ).children(
            popup(
              h.div
                .class('dlg', kind)
                // The width is a variable, so that the theme's width of a kind of dialog wins.
                .attrs({
                  style: `--w:${width}px${color ? `;--c:${color}` : ''}`,
                  'aria-labelledby': h.id('title'),
                  'aria-describedby': asks,
                })
                .onMount(FirstFocus()),
            )
              .forward((node) => (asks ? node.attr('role', 'alertdialog') : node))
              .children(
                h.div.class('dlg-title').children(
                  h.slots.pic,
                  h.div.class('t').attr('id', h.id('title')).children(title),
                  h.div
                    .class('x')
                    .attr('title', t('common.close', 'Close'))
                    .on('click', KitModalMessage.Left())
                    .children(
                      cross
                        ? iconView(h, {}, 'close', { color: cross, size: 12 })
                        : h
                            .el('svg')
                            .attrs({ width: '10', height: '10', viewBox: '0 0 10 10' })
                            .children(
                              h.el('path').attrs({
                                d: 'M0 0l10 10M10 0L0 10',
                                stroke: 'currentColor',
                                'stroke-width': '1',
                              }),
                            ),
                    ),
                ),
                h.div.class('dlg-body', scroll && 'scroll').children(h.slots.body),
              ),
          ),
        );
      },
    });
  },
});
