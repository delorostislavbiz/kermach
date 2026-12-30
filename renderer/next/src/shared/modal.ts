// The frame of every dialog (docs/renderer-inventory.md S8), on the kit of Effect: the dimmed page, the title, the cross. A
// dialog is its own component that fills the slots; what the frame tells is its `onEmit`:
//   Modal(h, { props: { title, width: 400, kind: 'rn', enter: true }, slots: { body: [...] },
//              onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.Agreed() } })
// - The first focus: `.attr('data-focus', '')` on an element of the body, else the dialog itself.
// - The buttons stand in the body, `h.div.class('btns')`: `.cancel`, and `.ok` or `.danger`, with the testids.
// - Of the kit: the role and the name, Tab that goes round inside, the page hidden from a screen reader, the focus that stays
//   when the page is pressed. Not of the kit: `Surface` (Esc, Enter, the first focus, one menu or dialog at a time, what
//   waits by `whenFree`), and `GiveBack`, which gives the focus back when the dialog has gone, whatever closed it.
// - `trap-focus` and not `modal: true`, so not the kit's `AlertDialog` either: that one takes the focus back from whatever
//   is outside it, a dialog that takes its place too, and the focus is then nowhere.
// - The title and the words stay elements of the program: the kit names a dialog by a heading or a paragraph alone, and those
//   come with a look of their own.
import { Effect, Schema } from 'effect';
import { Component, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Dialog } from 'effect/ui/kit';
import { GiveBack } from './give-back.ts';
import { Lang, translator } from './i18n.ts';
import { iconView } from './icons.ts';
import { Surface, keepsEvents } from './surface.ts';
import { TESTID } from './testids.ts';

const ModalMessage = UiSchema.TaggedEnum({ Left: {}, Agreed: {} });
/** `Cancelled`: Esc, the cross, or another menu or dialog took its place. `Entered`: Enter, when `enter` is set. */
export const ModalEvents = UiSchema.TaggedEnum({ Cancelled: {}, Entered: {} });

/**
 * Where the kit would move the focus by itself, and a dialog of the program does not (an element takes one mount alone):
 * - In the first frame, when it has not seen the focus come, as in a dialog that is there as the page starts: it goes to
 *   `autofocus`, or else to the first button. It is told of the one `Surface` has chosen.
 * - Tab with Ctrl, Alt or Meta is a key of the window or of the system, but the kit takes it for a plain Tab at its first and
 *   last element, and when nothing has the focus: Ctrl+Shift+Tab on "Cancel" would put the next Enter on the button that
 *   removes. The kit leaves alone a key that is already prevented. The document hears it, before the kit: when nothing has
 *   the focus, the key does not come to an element of the dialog.
 */
const KeepFocus = Mount.make('KeepFocus', {}, (node: HTMLElement) =>
  Effect.gen(function* () {
    (node.querySelector('[data-focus]') ?? node).setAttribute('autofocus', '');
    const doc = node.ownerDocument;
    const signal = yield* Effect.abortSignal;
    const key = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Tab' || !(ev.ctrlKey || ev.altKey || ev.metaKey)) return;
      const at = doc.activeElement;
      // A terminal that has taken the focus from the dialog keeps its keys.
      if (!at || at === doc.body || node.contains(at)) ev.preventDefault();
    };
    doc.addEventListener('keydown', key, { capture: true, signal });
    return Component.noop;
  }),
);

export const Modal = Html.component({
  name: 'Modal',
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
  message: ModalMessage,
  events: ModalEvents,
  reads: { lang: Lang },
  /** `pic`: a tile before the title. */
  slots: ['pic', 'body'],
}).make({
  init: () => null,
  update: ($, message) =>
    ModalMessage.match(message, {
      Left: () => $.emit(ModalEvents.Cancelled()),
      Agreed: () => $.emit(ModalEvents.Entered()),
    }),
  view: (h) => {
    const { title, width, kind, color, enter = false, scroll, cross, asks } = h.props;
    const { t } = translator(h.reads.lang);
    return Dialog(h, {
      props: { open: true, modal: 'trap-focus', disablePointerDismissal: true, finalFocus: false },
      // Esc is heard by `Surface` first, and the parent alone closes the dialog.
      onEmit: () => undefined,
      view: ({ portal, viewport, popup }) => {
        // The kit draws no portal for a closed dialog alone, and this one is open.
        const layer = portal(h.div.onMount(GiveBack())) ?? h.div;
        return layer.children(
          viewport(
            keepsEvents(h.div.class('dlg-back'))
              .attr('data-testid', TESTID.dialogRoot)
              .onMount(
                Surface({ enter }).pipe(
                  Mount.map((say) => (say === 'enter' ? ModalMessage.Agreed() : ModalMessage.Left())),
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
                .onMount(KeepFocus()),
            )
              .forward((node) => (asks ? node.attr('role', 'alertdialog') : node))
              .children(
                h.div.class('dlg-title').children(
                  h.slots.pic,
                  h.div.class('t').attr('id', h.id('title')).children(title),
                  h.div
                    .class('x')
                    .attr('title', t('common.close', 'Close'))
                    .on('click', ModalMessage.Left())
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
