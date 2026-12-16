// The first read of a new page and the one-time import of the preferences (docs/renderer-design.md §2.3, §3.3): the
// start of each entry before it mounts (renderer/next/src/mount.ts). Its own module so the unit test runs it on the
// fake bridge without a document (test/unit/renderer-entries.test.mts).
import { Effect } from 'effect';
import { Bridge } from './adapter/bridge.ts';
import { call } from './adapter/call.ts';
import { importPrefs } from './adapter/prefs-import.ts';

/** The two entries: renderer/next/src/project.ts and projects.ts. */
export type Page = 'Project' | 'Projects';

/** The first read and the import of `page`; `null` when the first read fails. */
// `storage` is for the unit test; left out, importPrefs reads the page's own (adapter/prefs-import.ts).
export const firstReadOf = (page: Page, storage?: Storage) =>
  Effect.gen(function* () {
    const bridge = yield* Bridge;
    const first = yield* call(bridge, 'settings:first', []);
    // A failed import keeps the first read's preferences; the next start tries again.
    const prefs = first.prefs
      ? yield* importPrefs(bridge, first.prefs, storage).pipe(Effect.orElseSucceed(() => first.prefs))
      : undefined;
    return { ...first, ...(prefs ? { prefs } : {}) };
  }).pipe(Effect.orElseSucceed(() => null));
