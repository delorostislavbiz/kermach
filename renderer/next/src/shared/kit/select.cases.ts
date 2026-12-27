// The states of the list to choose from on the kit as `Case`s: the workbench shows each at /__workbench/KitSelect/<key>.
// Fixtures only, no data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { KitSelect, type SelectEntry } from './select.ts';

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

export const KitSelectCases = Case.make(KitSelect, {
  groups: { layer, props: { value: 'termius', label: 'Theme', items } },
  disabled: { layer, props: { value: 'termius', label: 'Theme', items, disabled: true } },
  /** A value that is not in the list: nothing is written on the button. */
  unknown: { layer, props: { value: 'gone', label: 'Theme', items } },
});
