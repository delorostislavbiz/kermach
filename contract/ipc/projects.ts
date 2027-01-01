// The group `projects` (docs/main-design.md §1.1): 30 invoke, 2 send. Handlers: main/projects-window.js,
// main/project-window.js (project:info, projects:rail, projects:railOpen), main/layout.js (layout:*).
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { ErrorAnswer, orError } from '../errors.ts';
import { invoke0, invokeN, invoke1, opt, send1 } from '../op.ts';
import { Counts, Group, Num, Project, TrustView } from '../shapes.ts';

const Ok = Schema.Struct({ ok: Schema.Boolean });
const Id = Schema.String;

/** The project of a rail entry (main/project-window.js rail). */
const RailProject = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
  icon: Schema.String,
  // The project's own picture (projects.json `image`); the key is there with undefined when it has none (main/app.ts).
  image: Schema.optional(Schema.String),
  open: Schema.Boolean,
  openedAt: Schema.String,
  pinned: Schema.Boolean,
  place: Num,
  tabs: Num,
  waiting: Num,
  working: Num,
});

export const projects = RpcGroup.make(
  invoke0(
    'projects:list',
    orError(
      Schema.Struct({
        groups: Schema.Array(Group),
        projects: Schema.Array(Project),
        // Keyed by project id, from counts() (main/projects-window.ts): the tabs, the agents among them, the tabs by
        // kind ("term" for a plain terminal), by state code, and the tabs hidden in the background.
        counts: Counts,
        agents: Counts,
        kinds: Schema.Record(Schema.String, Counts),
        states: Schema.Record(Schema.String, Counts),
        bg: Counts,
        collapsed: Schema.Array(Schema.String),
        mode: Schema.String,
        section: Schema.String,
      }),
    ),
  ),
  invokeN(
    'projects:collapse',
    [Schema.Array(Schema.String), Schema.Boolean],
    orError(Schema.Struct({ ok: Schema.Boolean, collapsed: Schema.Array(Schema.String) })),
  ),
  invokeN('projects:mode', [Schema.String], orError(Schema.Struct({ ok: Schema.Boolean, mode: Schema.String }))),
  invokeN('projects:section', [Schema.String], orError(Schema.Struct({ ok: Schema.Boolean, section: Schema.String }))),
  // The folder dialog: '' when cancelled.
  invokeN('projects:pick', [opt(Schema.String)], orError(Schema.String)),
  invokeN('projects:add', [Schema.String], orError(Schema.Struct({ added: Schema.Boolean, project: Project }))),
  // D-015 (§1.3): a boolean channel answers `false` on refusal; 1.1.1 answered `{ error }`, which a page reads as true.
  invoke0('projects:orcaHas', orError(Schema.Boolean), { refusal: false }),
  // projects.importFromOrca (main/projects.js): how many projects were taken from Orca.
  invoke0('projects:orcaImport', orError(Schema.Struct({ count: Num }))),
  invokeN(
    'projects:update',
    [Id, Schema.Record(Schema.String, Schema.Unknown)],
    // `{ ok: true }`, or `{ error }` (projects.checkLook refused the look, no such project, bypass from another window).
    orError(Ok),
  ),
  invokeN('projects:remove', [Id], orError(Ok)),
  invokeN('projects:canCopy', [Id], orError(Schema.Boolean), { refusal: false }),
  invokeN(
    'projects:copy',
    [Id],
    orError(
      Schema.Struct({
        ok: Schema.Boolean,
        copied: Num,
        project: Project,
        // The settings files git sees in the new copy, in words; not there when git sees none.
        seen: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  invokeN('projects:isCopy', [Id], orError(Schema.Boolean), { refusal: false }),
  invokeN(
    'projects:removeCopy',
    [Id, Schema.Boolean],
    Schema.Union([
      Schema.Struct({ ok: Schema.Boolean, branch: Schema.String, branchDeleted: Schema.Boolean, stopped: Num }),
      // `dirty`: the changed files of the copy, from worktree.leftovers (main/projects-window.ts:397-400).
      Schema.Struct({ error: Schema.String, dirty: Schema.optionalKey(Schema.Array(Schema.String)) }),
    ]),
  ),
  // `{ git }` when the folder is not a git repository yet (main/projects-window.js:358).
  invokeN(
    'projects:canHistory',
    [Id],
    Schema.Union([Schema.Boolean, Schema.Struct({ git: Schema.Boolean }), ErrorAnswer]),
    { refusal: false },
  ),
  invokeN(
    'projects:enableHistory',
    [Id],
    orError(Schema.Struct({ ok: Schema.Boolean, files: Num, n: Num, own: Schema.Boolean })),
  ),
  invoke0(
    'projects:presets',
    orError(
      Schema.Struct({
        base: Schema.String,
        fromFile: Schema.Boolean,
        presets: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            /** What the window shows instead of `name`, which goes back to `projects:create`. */
            label: Schema.optionalKey(Schema.String),
            desc: Schema.String,
            color: Schema.String,
            icon: Schema.String,
            git: Schema.Boolean,
            files: Num,
          }),
        ),
      }),
    ),
  ),
  invoke1(
    'projects:create',
    Schema.Struct({ dir: Schema.String, name: Schema.String, git: Schema.Boolean, preset: Schema.String }),
    Schema.Union([
      Schema.Struct({ ok: Schema.Boolean, project: Project, made: Schema.Array(Schema.String), warn: Schema.String }),
      Schema.Struct({ error: Schema.String, field: Schema.optionalKey(Schema.String) }),
    ]),
  ),
  invokeN('projects:groupAdd', [Schema.String, opt(Id)], orError(Schema.Struct({ group: Group }))),
  invokeN('projects:groupRename', [Id, Schema.String], orError(Schema.Struct({ group: Group }))),
  invokeN('projects:groupMove', [Id, Num], orError(Ok)),
  invokeN('projects:groupPlace', [Id, Num], orError(Ok)),
  invokeN('projects:groupRemove', [Id], orError(Schema.Struct({ moved: Num }))),
  invokeN('projects:setGroup', [Id, Schema.NullOr(Id)], orError(Ok)),
  send1('projects:open', Id),
  invoke0(
    'projects:rail',
    // `{ projects: [] }` without `current` before the projects are loaded (main/app.ts:337).
    orError(Schema.Struct({ current: Schema.optionalKey(Schema.String), projects: Schema.Array(RailProject) })),
    { access: 'project' },
  ),
  send1('projects:railOpen', Id, { access: 'project' }),
  invoke0(
    'project:info',
    // null for a window that is not a project's (main/project-window.ts:71).
    orError(
      Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          path: Schema.String,
          color: Schema.String,
          icon: Schema.String,
          // As in a rail row: the key is there with undefined when the project has no picture.
          image: Schema.optional(Schema.String),
          // Its new Claude tabs start without permission prompts (t851); the key is there only then.
          bypass: Schema.optionalKey(Schema.Boolean),
        }),
      ),
    ),
    { access: 'project' },
  ),
  // Whether the folder is trusted (main/trust-ask.ts). A project window asks about its own project, the Projects window by the
  // id of a project of its list.
  invokeN('trust:look', [opt(Id)], orError(TrustView)),
  // The answer of the person to the question of this number: the state after it, or the new question when the folder is another by now.
  invokeN('trust:answer', [Schema.String, Schema.Boolean], orError(TrustView)),
  // The layout of the project window: null when none is saved (main/layout.js:47).
  invoke0('layout:get', Schema.Union([Schema.Null, Schema.Record(Schema.String, Schema.Unknown), ErrorAnswer]), {
    access: 'project',
  }),
  invokeN('layout:set', [Schema.Record(Schema.String, Schema.Unknown)], orError(Ok), { access: 'project' }),
);
