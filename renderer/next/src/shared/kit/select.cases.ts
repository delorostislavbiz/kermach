// The states of the list to choose from on the kit as `Case`s: the workbench shows each at /__workbench/KitSelectRow/<key>.
// Fixtures only, no data of a person.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Case } from 'effect/ui/testing';
import { makeFake } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { KitSelect, SelectEntry } from './select.ts';

const layer = pageLayer(makeFake({}).layer);
const items: readonly SelectEntry[] = [
  {
    head: 'Kermach',
    items: [
      { value: 'system', label: 'Match system' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
      { value: 'termius', label: 'Termius Dark' },
    ],
  },
  {
    head: 'Schemes',
    items: [
      { value: 'one', label: 'One' },
      { value: 'two', label: 'Two', disabled: true },
    ],
  },
];

const RowMessage = UiSchema.TaggedEnum({ Chose: { value: Schema.String } });
/** The list in a row, as in "Settings": its style fills a column, which the page of a case is. It keeps what is chosen. */
const KitSelectRow = Html.component({
  name: 'KitSelectRow',
  props: Schema.Struct({
    value: Schema.String,
    label: Schema.String,
    items: Schema.Array(SelectEntry),
    disabled: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({ value: Schema.String }),
  message: RowMessage,
}).make({
  init: ({ props }) => ({ value: props.value }),
  update: (_, message) => ({ value: message.value }),
  view: (h, { value }) =>
    h.div
      .attr('style', 'display:flex;width:320px;margin:24px')
      .children(KitSelect(h, { props: { ...h.props, value }, onEmit: { Changed: RowMessage.Chose } })),
});

export const KitSelectCases = Case.make(KitSelectRow, {
  groups: { layer, props: { value: 'termius', label: 'Theme', items } },
  disabled: { layer, props: { value: 'termius', label: 'Theme', items, disabled: true } },
  /** A value that is not in the list: nothing is written on the button. */
  unknown: { layer, props: { value: 'gone', label: 'Theme', items } },
});
