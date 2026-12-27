// "Rename" on the kit of Effect: the same props, message and markup as shared/rename.ts. No page uses it yet.
//   model.renaming && KitRename(h, { props: { value }, onEmit: { Closed: ({ name }) => Msg.Renamed({ name }) } })
// `name` is the new name, trimmed, or null: cancelled, or the same as it was.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Lang, translator } from '../i18n.ts';
import { OwnIcons, gridOf, iconView, safeColor } from '../icons.ts';
import { RenameEvents } from '../rename.ts';
import { TESTID } from '../testids.ts';
import { KitModal } from './modal.ts';

const KitRenameMessage = UiSchema.TaggedEnum({ Typed: { value: Schema.String }, Agreed: {}, Left: {} });

export const KitRename = Html.component({
  name: 'KitRename',
  props: Schema.Struct({
    value: Schema.String,
    /** "Rename" without it. */
    title: Schema.optionalKey(Schema.String),
    /** The longest name, 60 without it. */
    max: Schema.optionalKey(Schema.Finite),
    /** An icon and its colour make the tile before the title. */
    icon: Schema.optionalKey(Schema.String),
    color: Schema.optionalKey(Schema.String),
  }),
  /** `typed`: something was typed. The button is off for an empty name only after that, as it was: "New group" starts with none. */
  model: Schema.Struct({ value: Schema.String, typed: Schema.Boolean }),
  message: KitRenameMessage,
  events: RenameEvents,
  reads: { lang: Lang, own: OwnIcons },
}).make({
  init: ({ props }) => ({ value: props.value, typed: false }),
  update: ($, message) =>
    KitRenameMessage.match(message, {
      Typed: ({ value }) => ({ value, typed: true }),
      Left: () => $.emit(RenameEvents.Closed({ name: null })),
      Agreed: () => {
        const name = $.model.value.trim();
        // An empty name is not taken.
        if (!name) return $.model;
        return $.emit(RenameEvents.Closed({ name: name === $.props.value ? null : name }));
      },
    }),
  view: (h, model) => {
    const { title, max, icon } = h.props;
    const { t } = translator(h.reads.lang);
    const color = safeColor(h.props.color);
    const known = icon !== undefined && gridOf(h.reads.own).includes(icon) ? icon : null;
    const name = title || t('common.rename', 'Rename');
    return KitModal(h, {
      props: {
        title: name,
        width: 400,
        kind: 'rn',
        enter: true,
        ...(icon ? { color } : {}),
      },
      onEmit: { Cancelled: () => KitRenameMessage.Left(), Entered: () => KitRenameMessage.Agreed() },
      slots: {
        pic: known && h.span.class('pic').children(iconView(h, h.reads.own, known, { color, size: 18 })),
        body: [
          h.input
            .class('field')
            .attrs({
              'data-testid': TESTID.dialogField,
              'data-focus': '',
              'aria-label': name,
              spellcheck: 'false',
              maxlength: String(max || 60),
            })
            .value(model.value)
            .on('input', ({ value }) => KitRenameMessage.Typed({ value })),
          h.div.class('rn-hint').children(t('dialogs.enterSohranitEsc', 'Enter — save, Esc — cancel')),
          h.div.class('btns').children(
            h.button
              .class('cancel')
              .attr('data-testid', TESTID.dialogCancel)
              .on('click', KitRenameMessage.Left())
              .children(t('common.cancel', 'Cancel')),
            h.button
              .class('ok')
              .attr('data-testid', TESTID.dialogOk)
              .disabled(model.typed && !model.value.trim())
              .on('click', KitRenameMessage.Agreed())
              .children(t('common.done', 'Done')),
          ),
        ],
      },
    });
  },
});
