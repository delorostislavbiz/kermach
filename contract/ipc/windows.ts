// The group `windows` (docs/main-design.md §1.1): 1 invoke, 5 send, 2 sync. Handlers: main/projects-window.js
// (projects:window), main/project-window.js and main/projects-window.js (win:*), main/legacy-storage.js
// (storage:legacy*), plugins/browser/main.js (pluginWin:dict, until the adapter of S6 serves it). S5 adds pluginWin:dict for the
// snapshot editor (§8.3); pluginWin:look and pluginWin:win come with the plugins' own windows of automations, tasks and dashboard.
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { orError } from '../errors.ts';
import { invoke0, send0, send1, sync0 } from '../op.ts';
import { LangDict } from '../shapes.ts';

export const windows = RpcGroup.make(
  invoke0('projects:window', orError(Schema.Struct({ ok: Schema.Boolean }))),
  send0('win:min'),
  send0('win:max'),
  send0('win:close'),
  // A PNG data URL of the window's icon (main/project-window.js:62).
  send1('win:icon', Schema.String, { access: 'project' }),
  send0('storage:legacy-done'),
  // The carried-over localStorage of 1.0.x (main/legacy-storage.js:63): null when already carried over or refused;
  // read before any page code (§1.6).
  sync0('storage:legacy', Schema.NullOr(Schema.Record(Schema.String, Schema.String)), { refusal: null }),
  // The language dictionary of a plugin's own window, before its first paint (browser:edit-dict until S5): the snapshot editor
  // only so far. A refused sender gets null, and the editor's refusal line keeps the old name (plugins/browser/main.js).
  sync0('pluginWin:dict', LangDict, { access: 'editor', refusal: null }),
);
