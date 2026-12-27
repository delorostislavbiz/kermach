// A list to choose from, on the kit of Effect, for the <select> of "Settings" (shared/settings/look.ts, general.ts,
// credits.ts). No page uses it yet.
//   KitSelect(h, { props: { value, items, kind: 'tms', testid }, onEmit: { Changed: ({ value }) => Msg.Chose({ value }) } })
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Select } from 'effect/ui/kit';
import { SELECT } from '../settings/section.ts';
import { sign } from '../sign.ts';
import { TESTID } from '../testids.ts';

const SelectOption = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optionalKey(Schema.Boolean),
});
type SelectOption = typeof SelectOption.Type;
/** An option, or a group of them under a label. */
export const SelectEntry = Schema.Union([
  SelectOption,
  Schema.Struct({ head: Schema.String, items: Schema.Array(SelectOption) }),
]);
export type SelectEntry = typeof SelectEntry.Type;

const KitSelectMessage = UiSchema.TaggedEnum({ Opened: {}, Left: {}, Chose: { value: Schema.String } });
export const KitSelectEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } });

export const KitSelect = Html.component({
  name: 'KitSelect',
  props: Schema.Struct({
    value: Schema.String,
    items: Schema.Array(SelectEntry),
    disabled: Schema.optionalKey(Schema.Boolean),
    /** What a screen reader calls it. */
    label: Schema.optionalKey(Schema.String),
    /** The classes of the button for the CSS: tms, amod. */
    kind: Schema.optionalKey(Schema.String),
    testid: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: KitSelectMessage,
  events: KitSelectEvents,
}).make({
  init: () => ({ open: false }),
  update: ($, message) =>
    KitSelectMessage.match(message, {
      Opened: () => ({ open: true }),
      Left: () => ({ open: false }),
      Chose: ({ value }) => $.emit(KitSelectEvents.Changed({ value })),
    }),
  view: (h, { open }) => {
    const { value, items, disabled, label, kind, testid } = h.props;
    return Select(h, {
      props: { open, value, disabled, items: items.flatMap((it) => ('head' in it ? it.items : [it])) },
      onEmit: {
        RequestedOpen: () => KitSelectMessage.Opened(),
        RequestedClose: () => KitSelectMessage.Left(),
        Picked: ({ value: picked }) => KitSelectMessage.Chose({ value: String(picked) }),
        Settled: () => undefined,
      },
      view: (part) => {
        const option = (it: SelectOption) =>
          part
            .item({ value: it.value, element: h.div.class('item', it.disabled && 'off') })
            .attrs({ 'data-testid': TESTID.menuItem, 'data-id': it.value })
            .children(h.span(it.label));
        return h.div.attr('style', 'display:contents').children(
          part
            .trigger(h.button.class(kind))
            .attrs({ 'data-testid': testid, style: SELECT, 'aria-label': label })
            .children(part.value(h.span), part.icon(h.span).children(sign(h, 'chevD', 10))),
          part
            .positioner(h.div)
            .children(
              part
                .popup(h.div.class('dlg-menu', 'pop'))
                .children(
                  ...items.map((it, i) =>
                    'head' in it
                      ? part
                          .group({ group: `${i}`, element: h.div.key(`-${i}`) })
                          .children(
                            part.groupLabel({ group: `${i}`, element: h.div.class('ghead') }).children(it.head),
                            ...it.items.map(option),
                          )
                      : option(it),
                  ),
                ),
            ),
        );
      },
    });
  },
});
