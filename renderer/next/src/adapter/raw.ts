// The plugin host's own view of the bridge (docs/renderer-design.md §6.1): the members of window.kermach that the
// capabilities, the host and the loader of the plugins call, with today's answers as they come. The lift of call.ts is
// for the page's own components; a plugin gets `{ ok: true }` or `{ error }` itself, as from the legacy page.
// - The subscriptions are the bridge's own `on…` members, one listener for each, as the legacy page gives them: their
//   answer is the real unsubscribe, and a plugin's activation drops it with its other subscriptions.
// - `term.create` is counted as a call that is out (call.ts), as the page's own: the list of the tabs waits for it.
import { Effect } from 'effect';
import type { KermachBridge } from '../../../../contract/bridge.ts';
import { Bridge } from './bridge.ts';
import { counted } from './call.ts';

/** The members the plugins reach. */
export type Raw = Pick<
  KermachBridge,
  'openLink' | 'linkHas' | 'clipWrite' | 'log' | 'settings' | 'projects' | 'project' | 'win' | 'agents' | 'plugin'
> & {
  readonly plugins: Pick<KermachBridge['plugins'], 'list'>;
  readonly term: Pick<KermachBridge['term'], 'create' | 'close' | 'paste'>;
};

/** The page's bridge, for the plugins. */
export const RawBridge: Effect.Effect<Raw, never, Bridge> = Effect.map(Bridge, (bridge): Raw => ({
  ...bridge,
  term: {
    create: (kind, cols, rows, opts) =>
      counted(bridge, 'term:create', () => bridge.term.create(kind, cols, rows, opts)),
    close: bridge.term.close,
    paste: bridge.term.paste,
  },
}));
