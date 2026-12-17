// What a terminal asks of the system (docs/renderer-inventory.md X5–X7, X9): the clipboard, the path of a dropped file, the
// opening of a link, the picture of a tab (X11), a line of the journal. Plain calls, as the keys of the TermStream (term-stream.ts): they are made from
// the events of the browser.
import { Context, Effect, Layer } from 'effect';
import type { KermachBridge } from '../../../../contract/bridge.ts';
import { Bridge } from './bridge.ts';

export type SystemShape = Pick<
  KermachBridge,
  'clipRead' | 'clipWrite' | 'filePath' | 'log' | 'openLink' | 'linkHas' | 'linkProject' | 'linkTerminal'
> & {
  /** The picture "[Image #n]" of a tab: `{ url }`, `{ missing: true }`, or `{ error }` (term:image). */
  readonly image: KermachBridge['term']['image'];
};

export class System extends Context.Service<System, SystemShape>()('kermach/System') {
  static readonly layer = Layer.effect(
    System,
    Effect.map(
      Bridge,
      ({ clipRead, clipWrite, filePath, log, openLink, linkHas, linkProject, linkTerminal, term }): SystemShape => ({
        clipRead,
        clipWrite,
        filePath,
        log,
        openLink,
        linkHas,
        linkProject,
        linkTerminal,
        image: term.image,
      }),
    ),
  );
}
