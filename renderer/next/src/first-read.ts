// The first read of a new page and the one-time import of the preferences (docs/renderer-design.md §2.3, §3.3): the
// start of each entry before it mounts (renderer/next/src/mount.ts). Its own module so the unit test runs it on the
// fake bridge without a document (test/unit/renderer-entries.test.mts).
// Only the project page imports (docs/answers-05-s4.md §2, D-036): the four keys are the project window's alone, and the
// projects window flips first (plan S5). If the projects page imported, the mark would be set while the legacy project
// page goes on writing localStorage, and its changes until the project window flips would be lost.
import { Effect } from 'effect';
import type { PayloadOf } from '../../../contract/bridge.ts';
import { Bridge } from './adapter/bridge.ts';
import { call } from './adapter/call.ts';
import { importPrefs } from './adapter/prefs-import.ts';

/** The two entries: renderer/next/src/project.ts and projects.ts. */
export type Page = 'Project' | 'Projects';

type Ask = NonNullable<PayloadOf<'settings:first'>[0]>;
/** What each page asks of the first read: the projects page leaves the preferences out. */
const ASK: { readonly [P in Page]: Ask | undefined } = {
  Project: undefined,
  Projects: { parts: ['look', 'dict', 'schemes', 'version', 'tabIcons', 'pages'] },
};

/**
 * The first read of `page`, and on the project page the import; `null` when the first read fails. `storage` is for the
 * unit test; left out, importPrefs reads the page's own (adapter/prefs-import.ts).
 */
export const firstReadOf = (page: Page, storage?: Storage) =>
  Effect.gen(function* () {
    const bridge = yield* Bridge;
    const ask = ASK[page];
    const first = yield* call(bridge, 'settings:first', ask ? [ask] : []);
    if (page !== 'Project') {
      // Even if main gave them, the projects page does not hold the preferences.
      const { prefs: _left, ...rest } = first;
      return rest;
    }
    // A failed import keeps the first read's preferences; the next start tries again.
    const prefs = first.prefs
      ? yield* importPrefs(bridge, first.prefs, storage).pipe(Effect.orElseSucceed(() => first.prefs))
      : undefined;
    return { ...first, ...(prefs ? { prefs } : {}) };
  }).pipe(Effect.orElseSucceed(() => null));
