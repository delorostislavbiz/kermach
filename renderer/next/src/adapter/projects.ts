// The query and the commands of the projects (docs/renderer-design.md §1.3, §3.2), for the projects window of S5.
// - The list is a query with the Reactivity key `projects`, which the EventHub publishes on `projects:changed`
//   (events.ts). A command that changes the list has no `invalidates`: main sends the event to the writing window too.
// - `projects:collapse`, `projects:mode` and `projects:section` change the list's answer without that event. They name no
//   effect on the cache either: a command can write a whole entry or make it read again, and 1.3.0 does neither, it
//   applies the answer to what it shows. The window does the same (its Model holds the three).
// - The reads that a menu or a dialog makes when it opens (`canCopy`, `isCopy`, `canHistory`, `presets`, `orcaHas`) are
//   commands, not queries: the answer depends on files outside the app, so it is asked every time, as in 1.3.0.
// - The project window (S7) reads its own project and the rail of the open projects as queries, with the keys `project`
//   and `rail` that the EventHub publishes on `project:changed` and `projects:railChanged` (the project also with
//   `tabIcons`); neither has an argument (main
//   knows the window's project by the sender).
// `projects:window` is not here: it opens the projects window from a project window (the group `windows`, windows.ts).
import { Schema } from 'effect';
import { UiRpc } from 'effect/ui';
import { ProjectsClient, ProjectsUi } from './clients.ts';

const projects = { group: ProjectsUi, client: ProjectsClient } as const;

/** The groups, the projects, their counts, and how the list is shown; kept fresh by `projects:changed`. */
export class ProjectsList extends UiRpc.QueryService<ProjectsList>()('kermach/ProjectsList', {
  ...projects,
  tag: 'projects:list',
  staleTime: 'Infinity',
  reactivityKeys: () => ['projects'],
}) {}

/** The window's own project: its name, folder, look; `null` while main has none for this window. */
export class ProjectInfo extends UiRpc.QueryService<ProjectInfo>()('kermach/ProjectInfo', {
  ...projects,
  tag: 'project:info',
  staleTime: 'Infinity',
  // The project's icon may be one of the own ones (project-page.js:45).
  reactivityKeys: () => ['project', 'tabIcons'],
}) {}
/** The open and pinned projects for the rail of the project window; kept fresh by `projects:railChanged`. */
export class ProjectsRail extends UiRpc.QueryService<ProjectsRail>()('kermach/ProjectsRail', {
  ...projects,
  tag: 'projects:rail',
  staleTime: 'Infinity',
  reactivityKeys: () => ['rail'],
}) {}

// How the list is shown: the answer holds the new value, no event follows.
export class ProjectsCollapse extends UiRpc.CommandService<ProjectsCollapse>()('kermach/ProjectsCollapse', {
  ...projects,
  tag: 'projects:collapse',
}) {}
export class ProjectsMode extends UiRpc.CommandService<ProjectsMode>()('kermach/ProjectsMode', {
  ...projects,
  tag: 'projects:mode',
}) {}
export class ProjectsSection extends UiRpc.CommandService<ProjectsSection>()('kermach/ProjectsSection', {
  ...projects,
  tag: 'projects:section',
}) {}

// A project: open, add, create, change, remove.
export class ProjectOpen extends UiRpc.CommandService<ProjectOpen>()('kermach/ProjectOpen', {
  ...projects,
  tag: 'projects:open',
}) {}
/** The folder dialog: '' when cancelled. */
export class ProjectPick extends UiRpc.CommandService<ProjectPick>()('kermach/ProjectPick', {
  ...projects,
  tag: 'projects:pick',
}) {}
export class ProjectAdd extends UiRpc.CommandService<ProjectAdd>()('kermach/ProjectAdd', {
  ...projects,
  tag: 'projects:add',
}) {}
export class ProjectPresets extends UiRpc.CommandService<ProjectPresets>()('kermach/ProjectPresets', {
  ...projects,
  tag: 'projects:presets',
}) {}
export class ProjectCreate extends UiRpc.CommandService<ProjectCreate>()('kermach/ProjectCreate', {
  ...projects,
  tag: 'projects:create',
}) {}
/** What `projects:update` changes (main/projects.ts checkLook); `image: ''` removes the picture. */
export const ProjectLook = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  icon: Schema.optionalKey(Schema.String),
  image: Schema.optionalKey(Schema.String),
  pinned: Schema.optionalKey(Schema.Boolean),
  bypass: Schema.optionalKey(Schema.Boolean),
});
/** The contract leaves the look open (main checks it and answers the error), so its fields are named here. */
export class ProjectUpdate extends UiRpc.CommandService<ProjectUpdate>()('kermach/ProjectUpdate', {
  ...projects,
  tag: 'projects:update',
  args: { id: Schema.String, look: ProjectLook },
  request: ({ id, look }) => ({ payload: [id, look] as const }),
}) {}
export class ProjectRemove extends UiRpc.CommandService<ProjectRemove>()('kermach/ProjectRemove', {
  ...projects,
  tag: 'projects:remove',
}) {}
export class ProjectSetGroup extends UiRpc.CommandService<ProjectSetGroup>()('kermach/ProjectSetGroup', {
  ...projects,
  tag: 'projects:setGroup',
}) {}

// Orca's list.
export class OrcaHas extends UiRpc.CommandService<OrcaHas>()('kermach/OrcaHas', {
  ...projects,
  tag: 'projects:orcaHas',
}) {}
export class OrcaImport extends UiRpc.CommandService<OrcaImport>()('kermach/OrcaImport', {
  ...projects,
  tag: 'projects:orcaImport',
}) {}

// A copy of a project (a git worktree), and its change history.
export class ProjectCanCopy extends UiRpc.CommandService<ProjectCanCopy>()('kermach/ProjectCanCopy', {
  ...projects,
  tag: 'projects:canCopy',
}) {}
export class ProjectCopy extends UiRpc.CommandService<ProjectCopy>()('kermach/ProjectCopy', {
  ...projects,
  tag: 'projects:copy',
}) {}
export class ProjectIsCopy extends UiRpc.CommandService<ProjectIsCopy>()('kermach/ProjectIsCopy', {
  ...projects,
  tag: 'projects:isCopy',
}) {}
/** A copy with unsaved changes fails with `dirty` in the error's detail; the second argument is "delete anyway". */
export class ProjectRemoveCopy extends UiRpc.CommandService<ProjectRemoveCopy>()('kermach/ProjectRemoveCopy', {
  ...projects,
  tag: 'projects:removeCopy',
}) {}
export class ProjectCanHistory extends UiRpc.CommandService<ProjectCanHistory>()('kermach/ProjectCanHistory', {
  ...projects,
  tag: 'projects:canHistory',
}) {}
export class ProjectEnableHistory extends UiRpc.CommandService<ProjectEnableHistory>()('kermach/ProjectEnableHistory', {
  ...projects,
  tag: 'projects:enableHistory',
}) {}

// The groups.
export class GroupAdd extends UiRpc.CommandService<GroupAdd>()('kermach/GroupAdd', {
  ...projects,
  tag: 'projects:groupAdd',
}) {}
export class GroupRename extends UiRpc.CommandService<GroupRename>()('kermach/GroupRename', {
  ...projects,
  tag: 'projects:groupRename',
}) {}
export class GroupMove extends UiRpc.CommandService<GroupMove>()('kermach/GroupMove', {
  ...projects,
  tag: 'projects:groupMove',
}) {}
export class GroupPlace extends UiRpc.CommandService<GroupPlace>()('kermach/GroupPlace', {
  ...projects,
  tag: 'projects:groupPlace',
}) {}
export class GroupRemove extends UiRpc.CommandService<GroupRemove>()('kermach/GroupRemove', {
  ...projects,
  tag: 'projects:groupRemove',
}) {}
