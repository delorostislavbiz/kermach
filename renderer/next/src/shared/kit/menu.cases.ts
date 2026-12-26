// The states of the menu on the kit as `Case`s: the workbench shows each at /__workbench/KitMenu/<key>. Fixtures only, no
// data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { KitMenu } from './menu.ts';

/** The look and the own icons are read from the page's registry. */
const layer = pageLayer(makeFake({}).layer);

export const KitMenuCases = Case.make(KitMenu, {
  all: {
    layer,
    props: {
      x: 40,
      y: 40,
      items: [
        { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
        { head: 'Group' },
        { id: 'off', label: 'Not now', icon: 'clock', disabled: true, title: 'Not in this look' },
        { id: 'more', label: 'More', sub: true },
        '-',
        { id: 'remove', label: 'Remove', icon: 'trash', danger: true },
      ],
    },
  },
  /** Long German words, at the lower right corner of any window. */
  long: {
    layer,
    props: {
      x: 100000,
      y: 100000,
      items: [
        {
          id: 'open',
          label: 'In einem neuen Fenster als eigenständiges Projekt öffnen',
          icon: 'folder',
          kbd: 'Strg+Umschalt+O',
        },
        { head: 'Zuletzt geöffnete Terminals im Hintergrund' },
        { id: 'keep', label: 'Terminal im Hintergrund weiterlaufen lassen', icon: 'clock', disabled: true },
        '-',
        { id: 'remove', label: 'Verknüpfung aus der Projektübersicht entfernen', icon: 'trash', danger: true },
      ],
    },
  },
});
