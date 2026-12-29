// The states of the menu and the dialogs as `Case`s (docs/renderer-design.md §8.3): the workbench shows each at
// /__workbench/<Component>/<key>. Fixtures only, no data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../adapter/fake.ts';
import { pageLayer } from '../mount.ts';
import { ColorIcon } from './color-icon.ts';
import { Confirm } from './confirm.ts';
import { Menu } from './menu.ts';
import { Rename } from './rename.ts';

/** The menu reads the look and the own icons of the page. */
const page = pageLayer(makeFake().layer);

export const MenuCases = Case.make(Menu, {
  all: {
    layer: page,
    props: {
      x: 40,
      y: 40,
      items: [
        { id: 'open', label: 'Open', icon: 'folder', kbd: 'Enter' },
        { head: 'Group' },
        { id: 'off', label: 'Not now', icon: 'clock', disabled: true },
        '-',
        { id: 'remove', label: 'Remove', icon: 'trash', danger: true },
      ],
    },
  },
});
export const RenameCases = Case.make(Rename, {
  plain: { props: { value: 'One' } },
  icon: { props: { value: 'One', icon: 'cpu', color: '#C87814', max: 30 } },
});
export const ConfirmCases = Case.make(Confirm, {
  danger: {
    props: { title: 'Remove?', text: 'The terminal closes', note: 'Files stay', ok: 'Remove', danger: true },
  },
  plain: { props: { title: 'Restart?', text: 'Restart now?', ok: 'Restart' } },
});
const LOOK = { name: 'One', sub: 'D:/one', color: '#C87814', icon: 'cpu' };
export const ColorIconCases = Case.make(ColorIcon, {
  tab: { props: LOOK },
  project: { props: { ...LOOK, image: '' } },
  added: { props: { ...LOOK, color: '#123456', image: '', rename: true } },
});
