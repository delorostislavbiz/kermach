// The workbench entry (docs/plan-migration-05.md §2.10): served by `pnpm run workbench` only, never built for the app.
// The start of a new page over the fake bridge (adapter/fake.ts) and fixture data: it never reads window.kermach, a
// data folder or a secret. The `Case`s of each screen are at /__workbench/<Component>/<key> beside it.
import { BrowserHost } from 'effect/ui/html';
import { makeFake } from './adapter/fake.ts';
import { start } from './mount.ts';
import { ProjectsFrame } from './projects/frame.ts';

/** Fixture data: no user data. The projects page asks for no preferences (first-read.ts). */
const fake = makeFake({
  'settings:first': () => ({
    look: null,
    dict: null,
    schemes: [],
    version: '0.0.0-workbench',
    tabIcons: [],
    pages: { projects: 'next', project: 'next' },
  }),
});

start('Projects', (root, fallback) => BrowserHost.mountEffect(ProjectsFrame, {}, root, { fallback }), fake.layer);
