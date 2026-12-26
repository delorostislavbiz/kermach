// The states of the dialogs on the kit as `Case`s: the workbench shows each at /__workbench/<Component>/<key>, beside
// those of the program (shared/dialogs.cases.ts). Fixtures only, no data of a person.
import { Case } from 'effect/ui/testing';
import { makeFake } from '../../adapter/fake.ts';
import { pageLayer } from '../../mount.ts';
import { KitConfirm } from './confirm.ts';
import { KitRename } from './rename.ts';

/** The language and the own icons are read from the page's registry. */
const layer = pageLayer(makeFake({}).layer);

export const KitRenameCases = Case.make(KitRename, {
  plain: { layer, props: { value: 'One' } },
  icon: { layer, props: { value: 'One', icon: 'cpu', color: '#C87814', max: 30 } },
});
export const KitConfirmCases = Case.make(KitConfirm, {
  danger: {
    layer,
    props: { title: 'Remove?', text: 'The terminal closes', note: 'Files stay', ok: 'Remove', danger: true },
  },
  plain: { layer, props: { title: 'Restart?', text: 'Restart now?', ok: 'Restart' } },
});
