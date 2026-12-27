// "Are you sure?" on the kit of Effect: the same props, message and markup as shared/confirm.ts. No page uses it yet.
//   model.asking && KitConfirm(h, { props: { title, text, ok, danger: true },
//                                   onEmit: { Closed: ({ yes }) => Msg.Answered({ yes }) } })
// "Cancel" has the focus first: Enter without a choice deletes nothing.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { ConfirmEvents } from '../confirm.ts';
import { Lang, translator } from '../i18n.ts';
import { TESTID } from '../testids.ts';
import { KitModal } from './modal.ts';

const KitConfirmMessage = UiSchema.TaggedEnum({ Agreed: {}, Left: {} });

export const KitConfirm = Html.component({
  name: 'KitConfirm',
  props: Schema.Struct({
    title: Schema.String,
    text: Schema.String,
    /** Smaller and grey, under the text; its line breaks stay. */
    note: Schema.optionalKey(Schema.String),
    /** The words of the button that agrees. */
    ok: Schema.String,
    /** That button is red. */
    danger: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Null,
  message: KitConfirmMessage,
  events: ConfirmEvents,
  reads: { lang: Lang },
}).make({
  init: () => null,
  update: ($, message) =>
    KitConfirmMessage.match(message, {
      Agreed: () => $.emit(ConfirmEvents.Closed({ yes: true })),
      Left: () => $.emit(ConfirmEvents.Closed({ yes: false })),
    }),
  view: (h) => {
    const { title, text, note, ok, danger } = h.props;
    const { t } = translator(h.reads.lang);
    return KitModal(h, {
      props: { title, width: 420, kind: 'q', asks: h.id('words') },
      onEmit: { Cancelled: () => KitConfirmMessage.Left(), Entered: () => KitConfirmMessage.Left() },
      slots: {
        body: [
          h.div
            .class('msg')
            .attr('id', h.id('words'))
            .children(h.div(text), note ? h.div.class('muted').children(note) : null),
          h.div.class('btns').children(
            h.button
              .class('cancel')
              .attrs({ 'data-testid': TESTID.dialogCancel, 'data-focus': '' })
              .on('click', KitConfirmMessage.Left())
              .children(t('common.cancel', 'Cancel')),
            h.button
              .class(danger ? 'danger' : 'ok', 'yes')
              .attr('data-testid', TESTID.dialogOk)
              .on('click', KitConfirmMessage.Agreed())
              .children(ok),
          ),
        ],
      },
    });
  },
});
