// The states of the switch on the kit as `Case`s: the workbench shows each at /__workbench/KitSwitchRow/<key>.
// Fixtures only, no data of a person.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Case } from 'effect/ui/testing';
import { KitSwitch } from './switch.ts';

const RowMessage = UiSchema.TaggedEnum({ Took: { checked: Schema.Boolean } });
/** The switch before its words, as in "Settings". It keeps what is chosen. */
const KitSwitchRow = Html.component({
  name: 'KitSwitchRow',
  props: Schema.Struct({ checked: Schema.Boolean, disabled: Schema.optionalKey(Schema.Boolean) }),
  model: Schema.Struct({ checked: Schema.Boolean }),
  message: RowMessage,
}).make({
  init: ({ props }) => ({ checked: props.checked }),
  update: (_, { checked }) => ({ checked }),
  view: (h, { checked }) =>
    h.label.attr('style', 'display:flex;align-items:center;gap:10px;margin:24px').children(
      KitSwitch(h, {
        props: { ...h.props, checked, kind: 'k-switch' },
        onEmit: { Changed: (event) => RowMessage.Took({ checked: event.checked }) },
      }),
      h.span('Sound when an agent finishes or waits for a reply'),
    ),
});

export const KitSwitchCases = Case.make(KitSwitchRow, {
  on: { props: { checked: true } },
  off: { props: { checked: false } },
  disabled: { props: { checked: true, disabled: true } },
});
