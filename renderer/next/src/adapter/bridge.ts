// The only reader of window.kermach in renderer/next/ (docs/plan-migration-05.md §2.3, docs/renderer-design.md §1.3,
// §1.7). Everything else asks the services of this folder. The bridge is typed from the contract (contract/bridge.ts),
// as the preload is. Tests and the workbench give a fake bridge instead (fake.ts).
import { Context, Layer } from 'effect';
import type { KermachBridge } from '../../../../contract/bridge.ts';

declare global {
  interface Window {
    readonly kermach: KermachBridge;
  }
}

/** The page's bridge: `window.kermach` in a window of the program, a fake in tests and the workbench. */
export class Bridge extends Context.Service<Bridge, KermachBridge>()('kermach/Bridge') {
  /** Reads window.kermach once. */
  static readonly layer = Layer.sync(Bridge, () => window.kermach);
}
