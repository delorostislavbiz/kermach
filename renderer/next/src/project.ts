// The new project page (docs/plan-migration-05.md S4): an empty frame. The project window loads it from the scheme
// when the setting `pages` says `next` for it (docs/renderer-design.md §4).
import { start } from './mount.ts';

start('Project');
