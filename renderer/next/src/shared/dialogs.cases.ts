// The states of the menu and the dialogs as `Case`s (docs/renderer-design.md §8.3): the workbench shows each at
// /__workbench/<Component>/<key>. Fixtures only, no data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../adapter/fake.ts';
import { casePage } from '../workbench-theme.ts';
import { ColorIcon } from './color-icon.ts';
import { Confirm } from './confirm.ts';
import { Menu } from './menu.ts';
import { Rename } from './rename.ts';

/** All of them read the look of the page, and some the own icons; the dialog of the look changes the settings. */
const layer = casePage(makeFake().layer);

export const MenuCases = Case.make(Menu, {
  all: {
    layer,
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
  notes: {
    layer,
    props: {
      x: 40,
      y: 40,
      items: [
        { id: 'open', label: 'Open', note: 'What it does', lucide: 'bot' },
        { id: 'more', label: 'More', note: 'A menu beside it', items: [{ id: 'inner', label: 'Inner' }] },
        { id: 'risk', label: 'Risk', note: 'What to look out for', lucide: 'shield-off', warn: true },
      ],
    },
  },
});
export const RenameCases = Case.make(Rename, {
  plain: { layer, props: { value: 'One' } },
  icon: { layer, props: { value: 'One', icon: 'cpu', color: '#C87814', max: 30 } },
});
export const ConfirmCases = Case.make(Confirm, {
  danger: {
    layer,
    props: { title: 'Remove?', text: 'The terminal closes', note: 'Files stay', ok: 'Remove', danger: true },
  },
  plain: { layer, props: { title: 'Restart?', text: 'Restart now?', ok: 'Restart' } },
});
const LOOK = { name: 'One', sub: 'D:/one', color: '#C87814', icon: 'cpu' };
export const ColorIconCases = Case.make(ColorIcon, {
  tab: { props: LOOK, layer },
  project: { props: { ...LOOK, image: '' }, layer },
  added: { props: { ...LOOK, color: '#123456', image: '', rename: true }, layer },
});
