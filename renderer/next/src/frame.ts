// The frame of the new project page in S4 (docs/plan-migration-05.md S4): an empty root, named by its page. Its screen
// replaces it in S6–S8, as projects/frame.ts did for the projects page in S5. Its state is a `Case` in frame.cases.ts.
import { Schema } from 'effect';
import { Html } from 'effect/ui/html';
import { TESTID } from './shared/testids.ts';

export { ProjectsFrame } from './projects/frame.ts';

export const ProjectFrame = Html.component({
  name: 'Project',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.div.attr('data-testid', TESTID.projectRoot),
});
