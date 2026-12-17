// The new projects page (docs/plan-migration-05.md S4): an empty frame. The projects window loads it from the scheme
// when the setting `pages` says `next` for it (docs/renderer-design.md §4).
import { BrowserHost } from 'effect/ui/html';
import { start } from './mount.ts';
import { ProjectsFrame } from './projects/frame.ts';

start('Projects', (root) => BrowserHost.mountEffect(ProjectsFrame, {}, root));
