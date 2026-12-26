// The frame of a dialog on the kit of Effect: the same props, slots, messages and markup as shared/modal.ts. No page uses
// it yet. A first version, wired as the menu on the kit is.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Dialog } from 'effect/ui/kit';
import { Lang, translator } from '../i18n.ts';
import { iconView } from '../icons.ts';
import { ModalEvents } from '../modal.ts';
import { backdrop } from '../surface.ts';
import { TESTID } from '../testids.ts';

const KitModalMessage = UiSchema.TaggedEnum({ Left: {} });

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
    }),
  view: (h) => {
    const { title, width, kind, color, scroll, cross } = h.props;
    const { t } = translator(h.reads.lang);
    return Dialog(h, {
      props: { open: true, topLayer: false, disablePointerDismissal: true },
      onEmit: (event) => (event._tag === 'RequestedClose' ? KitModalMessage.Left() : undefined),
      view: ({ portal, popup }) =>
        backdrop(h, 'dlg-back')
          .attr('data-testid', TESTID.dialogRoot)
          .children(
            portal(h.div)?.children(
              popup(
                h.div
                  .class('dlg', kind)
                  // The width is a variable, so that the theme's width of a kind of dialog wins.
                  .attr('style', `--w:${width}px${color ? `;--c:${color}` : ''}`),
              ).children(
                h.div.class('dlg-title').children(
                  h.slots.pic,
                  h.div.class('t').children(title),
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
          ),
    });
  },
});
