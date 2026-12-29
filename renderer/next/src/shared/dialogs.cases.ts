// The states of the menu and the dialogs as `Case`s (docs/renderer-design.md §8.3): the workbench shows each at
// /__workbench/<Component>/<key>. Fixtures only, no data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../adapter/fake.ts';
import { casePage } from '../workbench-theme.ts';
import { ColorIcon } from './color-icon.ts';
import { Confirm } from './confirm.ts';
import { Menu } from './menu.ts';
import { Rename } from './rename.ts';

export const MenuCases = Case.make(Menu, {
  all: {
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
/** It changes the settings when a person adds an icon, so it needs the services of a page. */
const layer = casePage(makeFake().layer);
export const ColorIconCases = Case.make(ColorIcon, {
  tab: { props: LOOK, layer },
  project: { props: { ...LOOK, image: '' }, layer },
  added: { props: { ...LOOK, color: '#123456', image: '', rename: true }, layer },
});
