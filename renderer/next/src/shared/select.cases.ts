// The states of the list to choose from as `Case`s: the workbench shows each at /__workbench/SelectRow/<key>.
// Fixtures only, no data of a person.
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Case } from 'effect/ui/testing';
import { makeFake } from '../adapter/fake.ts';
import { pageLayer } from '../mount.ts';
import { Select } from './select.ts';

const layer = pageLayer(makeFake({}).layer);
const items = [
  { value: '', label: 'Match system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'termius', label: 'Termius Dark' },
];

const RowMessage = UiSchema.TaggedEnum({ Chose: { value: Schema.String } });
/** The list in a row, as in "Settings": its style fills a row. It keeps what is chosen. */
const SelectRow = Html.component({
  name: 'SelectRow',
  props: Schema.Struct({ value: Schema.String }),
  model: Schema.Struct({ value: Schema.String }),
  message: RowMessage,
}).make({
  init: ({ props }) => ({ value: props.value }),
  update: (_, { value }) => ({ value }),
  view: (h, { value }) =>
    h.div.attr('style', 'display:flex;width:320px;margin:24px').children(
      Select(h, {
        props: { value, items, label: 'Theme', testid: 'list' },
        onEmit: { Changed: (event) => RowMessage.Chose({ value: event.value }) },
      }),
    ),
});

export const SelectCases = Case.make(SelectRow, {
  chosen: { layer, props: { value: 'termius' } },
  /** A value that is not in the list: nothing is written on the button. */
  unknown: { layer, props: { value: 'gone' } },
});
