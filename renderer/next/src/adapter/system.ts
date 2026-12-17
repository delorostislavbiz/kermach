// What a terminal asks of the system (docs/renderer-inventory.md X5–X7, X9): the clipboard, the path of a dropped file, the
// opening of a link, a line of the journal. Plain calls, as the keys of the TermStream (term-stream.ts): they are made from
// the events of the browser.
import { Context, Effect, Layer } from 'effect';
import type { KermachBridge } from '../../../../contract/bridge.ts';
import { Bridge } from './bridge.ts';

export type SystemShape = Pick<
  KermachBridge,
  'clipRead' | 'clipWrite' | 'filePath' | 'log' | 'openLink' | 'linkHas' | 'linkProject' | 'linkTerminal'
>;

export class System extends Context.Service<System, SystemShape>()('kermach/System') {
  static readonly layer = Layer.effect(
    System,
    Effect.map(
      Bridge,
      ({ clipRead, clipWrite, filePath, log, openLink, linkHas, linkProject, linkTerminal }): SystemShape => ({
        clipRead,
        clipWrite,
        filePath,
        log,
        openLink,
        linkHas,
        linkProject,
        linkTerminal,
      }),
    ),
  );
}
