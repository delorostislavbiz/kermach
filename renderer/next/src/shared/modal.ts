// The frame of every dialog (docs/renderer-inventory.md S8), from renderer/dialogs.js `modal`: the dimmed page, the title,
// the cross. A dialog is its own component that fills the slots; what the frame tells is its `onEmit`:
//   Modal(h, { props: { title, width: 400, kind: 'rn', enter: true }, slots: { body: [...] },
//              onEmit: { Cancelled: () => Msg.Left(), Entered: () => Msg.Agreed() } })
// - The first focus: `.attr('data-focus', '')` on an element of the body, else the dialog itself.
// - The buttons stand in the body, `h.div.class('btns')`: `.cancel`, and `.ok` or `.danger`, with the testids.
import { Schema } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Lang, translator } from './i18n.ts';
import { iconView } from './icons.ts';
import { Surface, backdrop } from './surface.ts';
import { TESTID } from './testids.ts';

const ModalMessage = UiSchema.TaggedEnum({ Left: {}, Agreed: {} });
/** `Cancelled`: Esc, the cross, or another menu or dialog took its place. `Entered`: Enter, when `enter` is set. */
export const ModalEvents = UiSchema.TaggedEnum({ Cancelled: {}, Entered: {} });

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
    const { title, width, kind, color, enter = false, scroll, cross } = h.props;
    const { t } = translator(h.reads.lang);
    return backdrop(h, 'dlg-back')
      .attr('data-testid', TESTID.dialogRoot)
      .onMount(
        Surface({ enter }).pipe(Mount.map((say) => (say === 'enter' ? ModalMessage.Agreed() : ModalMessage.Left()))),
      )
      .children(
        h.div
          .class('dlg', kind)
          // The width is a variable, so that the theme's width of a kind of dialog wins.
          .attrs({ tabindex: '-1', style: `--w:${width}px${color ? `;--c:${color}` : ''}` })
          .children(
            h.div.class('dlg-title').children(
              h.slots.pic,
              h.div.class('t').children(title),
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
      );
  },
});
