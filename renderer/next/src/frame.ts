// The frame of the two new pages in S4 (docs/plan-migration-05.md S4): an empty root, named by its page. The screens
// replace it in S5–S8. Its states are `Case`s in frame.cases.ts, shown by the workbench.
import { Schema } from 'effect';
import { Html } from 'effect/ui/html';
import { TESTID, type TestId } from './shared/testids.ts';

/** An empty root, named by its page. */
export const frame = (name: string, testid: TestId) =>
  Html.component({ name, model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) => h.div.attr('data-testid', testid),
  });

export const ProjectsFrame = frame('Projects', TESTID.projectsRoot);
export const ProjectFrame = frame('Project', TESTID.projectRoot);
