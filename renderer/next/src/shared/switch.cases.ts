// The states of the switch as `Case`s: the workbench shows each at /__workbench/SwitchRow/<key>.
// Fixtures only, no data of a person.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Case } from 'effect/ui/testing';
import { makeFake } from '../adapter/fake.ts';
import { pageLayer } from '../mount.ts';
import { Switch } from './switch.ts';

const layer = pageLayer(makeFake({}).layer);

const RowMessage = UiSchema.TaggedEnum({ Took: { on: Schema.Boolean } });
/** The switch before its words, as in "Settings". It keeps what is chosen. */
const SwitchRow = Html.component({
  name: 'SwitchRow',
  props: Schema.Struct({ on: Schema.Boolean }),
  model: Schema.Struct({ on: Schema.Boolean }),
  message: RowMessage,
}).make({
  init: ({ props }) => ({ on: props.on }),
  update: (_, { on }) => ({ on }),
  view: (h, { on }) =>
    h.label.attr('style', 'display:flex;align-items:center;gap:10px;margin:24px').children(
      Switch(h, {
        props: { on, kind: 'k-switch', attrs: {} },
        onEmit: { Changed: (event) => RowMessage.Took({ on: event.on }) },
      }),
      h.span('Sound when an agent finishes or waits for a reply'),
    ),
});

export const SwitchCases = Case.make(SwitchRow, {
  on: { layer, props: { on: true } },
  off: { layer, props: { on: false } },
});
