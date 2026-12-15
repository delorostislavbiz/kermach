// The one-time import of the four preferences from this page's localStorage (docs/renderer-design.md §3.3): at the
// page's start, when the first read says it is not done. Only after the t1409 carry-over (the mark `kermach.legacy` the
// preload writes): without it the import is put off to the next start, so a person coming from 1.0.x does not import
// empty values. Main decides: the first prefs:import writes the values and its mark; a second window gets
// `imported: false` and main's values. Nothing is removed from localStorage: the legacy page may still be used.
// One of the two files of renderer/next/ that may read localStorage (the other is shared/moved.ts, S2).
import { Effect } from 'effect';
import type { AnswerOf, KermachBridge, PayloadOf } from '../../../../contract/bridge.ts';
import { call } from './call.ts';
import type { Denied, IpcError } from './errors.ts';
import type { LiftedSuccess } from './lift.ts';

type Found = PayloadOf<'prefs:import'>[0];
type Prefs = LiftedSuccess<AnswerOf<'prefs:get'>>;
const SIDE = 'kermach.sideOff:';

/** What the page's storage holds of the four, as stored (main cleans them). */
export const readFound = (storage: Storage): Found => {
  const get = (k: string): string | null => storage.getItem(k);
  const sideOff: Record<string, string> = {};
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(SIDE)) sideOff[k.slice(SIDE.length)] = get(k) ?? '';
  }
  const rightWidth = get('kermach.rightWidth');
  const rail = get('kermach.rail');
  const railOff = get('kermach.railOff');
  const grpOff = get('kermach.grpOff');
  return {
    ...(rightWidth !== null ? { rightWidth } : {}),
    ...(Object.keys(sideOff).length ? { sideOff } : {}),
    ...(rail !== null ? { rail } : {}),
    ...(railOff !== null ? { railOff } : {}),
    ...(grpOff !== null ? { grpOff } : {}),
  };
};

/**
 * The import, when it is due: the preferences to use after it (main's), or `prefs` as given when it is done already
 * or put off. A failed import leaves `prefs` as given; the next start tries again.
 */
export const importPrefs = (
  bridge: KermachBridge,
  prefs: Prefs,
  storage: Storage | undefined = globalThis.localStorage,
): Effect.Effect<Prefs, Denied | IpcError> => {
  if (prefs.imported || !storage || storage.getItem('kermach.legacy') === null) return Effect.succeed(prefs);
  return call(bridge, 'prefs:import', [readFound(storage)]).pipe(Effect.map((r) => r.prefs));
};
