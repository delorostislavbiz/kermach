// The group `windows` (docs/main-design.md §1.1): 1 invoke, 6 send, 3 sync. Handlers: main/projects-window.js
// (projects:window), main/project-window.js and main/projects-window.js (win:*), main/legacy-storage.js
// (storage:legacy*), main/plugin-windows.js (pluginWin:*). S5 adds pluginWin:look, pluginWin:dict and pluginWin:win
// (§8.3): the window chrome of the plugins' own windows (automations, tasks, dashboard; the snapshot editor has the
// dictionary only), access pluginWindow — a plugin window main opened, or the editor.
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { orError } from '../errors.ts';
import { invoke0, send0, send1, sync0 } from '../op.ts';
import { LangDict, Look } from '../shapes.ts';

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
  // The look and the language dictionary of a plugin's own window, before its first paint (auto:look, tasks:look,
  // dashboard:look; auto:dict, tasks:dict, dashboard:dict, browser:edit-dict until S5). A refused sender gets null; the
  // refusal is the window's own check, with its line under the old name (main/plugin-windows.js).
  sync0('pluginWin:look', Schema.NullOr(Look), { access: 'pluginWindow', refusal: null }),
  sync0('pluginWin:dict', LangDict, { access: 'pluginWindow', refusal: null }),
  // The title buttons of a plugin's own window (auto:win, tasks:win, dashboard:win until S5).
  send1('pluginWin:win', Schema.Literals(['min', 'max', 'close']), { access: 'pluginWindow' }),
);
