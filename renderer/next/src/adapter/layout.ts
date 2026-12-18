// The layout of the project window (docs/renderer-inventory.md P27–P30): how the panes are split and which tab is in
// each. Both are commands: the window reads the layout once when it opens and keeps it in its Model, and `layout:set`
// is not followed by an event (main keeps one layout per project, written only by its own window). `null`: none is saved.
import { UiRpc } from 'effect/ui';
import { ProjectsClient, ProjectsUi } from './clients.ts';

const projects = { group: ProjectsUi, client: ProjectsClient } as const;

export class LayoutGet extends UiRpc.CommandService<LayoutGet>()('kermach/LayoutGet', {
  ...projects,
  tag: 'layout:get',
}) {}
/** The layout as the window has it now, written whole. */
export class LayoutSet extends UiRpc.CommandService<LayoutSet>()('kermach/LayoutSet', {
  ...projects,
  tag: 'layout:set',
}) {}
