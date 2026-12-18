// The new project page (docs/plan-migration-05.md S6): the terminals of the tabs. The project window loads it from the scheme
// when the setting `pages` says `next` for it (docs/renderer-design.md §4).
import { BrowserHost } from 'effect/ui/html';
import { Terminal } from '@xterm/xterm';
import { ProjectFrame } from './frame.ts';
import { start } from './mount.ts';

// The class of the terminals is a name of the window, as on the legacy page: the measure of the terminal
// (scripts/perf-term-main.cjs) puts its marks on it at `dom-ready`. A static import is there by then, a lazy one is not.
Object.assign(window, { Terminal });

start('Project', (root, fallback) => BrowserHost.mountEffect(ProjectFrame, {}, root, { fallback }));
