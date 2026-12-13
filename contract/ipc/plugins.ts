// The group `plugins` (docs/main-design.md §1.1): 2 invoke, 1 send. Handlers: main/plugins.js (plugins:list),
// main/plugin-bridge.js (plugin:call). What a plugin answers through plugin:call is the plugin's, not main's: it is
// not typed here (S5 moves the plugin-owned channels, §8; `contract/plugin.ts` comes with plugin interface v1).
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { orError } from '../errors.ts';
import { invoke0, invokeN, send1 } from '../op.ts';

export const plugins = RpcGroup.make(
  invoke0(
    'plugins:list',
    orError(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          url: Schema.String,
          enabled: Schema.Boolean,
          defaultOn: Schema.Boolean,
          langs: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
        }),
      ),
    ),
  ),
  // call(id, cmd, ...args) sends (id, cmd, args) (main/preload.cjs:129). The answer is the plugin's, or
  // `{ error }`, `{ error, mainOff: true }` (main/plugin-bridge.js:274).
  invokeN('plugin:call', [Schema.String, Schema.String, Schema.Array(Schema.Unknown)], Schema.Unknown),
  // The element a <webview> guest picked (plugins/browser/guest-preload.cjs), or null for Esc: a guest never reaches
  // plugin:call (§8.3). Served by plugins/browser/main.js until the adapter of S6; the description is checked there
  // (grab.sanitize, 64 KB at most), so the payload is not typed here.
  send1('browser:picked', Schema.Unknown, { access: 'guest' }),
);
