// The group `app` (docs/main-design.md §1.1): 12 invoke, 2 send. Handlers: main/main.js (app:*, clip:*, link:*,
// term:log), main/update.js (update:*).
import { Schema } from 'effect';
import { RpcGroup } from 'effect/rpc';
import { ErrorAnswer, orError } from '../errors.ts';
import { invoke0, invokeN, opt, send1 } from '../op.ts';

/** A not-yet-typed success: the baselines hold only its refusal (S6 proper types it from the handler). */
const Untyped = Schema.Unknown;
const Ok = Schema.Struct({ ok: Schema.Boolean });

export const app = RpcGroup.make(
  invoke0('app:stop-all', orError(Schema.Boolean)),
  // '' or the kind an empty project window starts by itself (KERMACH_AUTOSTART, main/main.js:655).
  invoke0('app:autostart', orError(Schema.String)),
  invoke0('update:check', orError(Schema.Struct({ state: Schema.String, current: Schema.String }))),
  invoke0('update:download', orError(Untyped)),
  // `{}` when nothing was being downloaded.
  invoke0('update:cancel', orError(Schema.Struct({}))),
  invoke0('update:install', orError(Untyped)),
  invoke0('update:open', orError(Ok)),
  // `{}` when the clipboard holds neither text nor a picture (main/main.js:465).
  invoke0(
    'clip:read',
    orError(
      Schema.Struct({
        text: Schema.optionalKey(Schema.String),
        // A picture: saved to a file of its own, the path given (main/main.js:481).
        imagePath: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  invokeN(
    'link:has',
    [opt(Schema.String)],
    Schema.Union([
      Schema.Struct({
        has: Schema.Boolean,
        dir: Schema.optionalKey(Schema.Boolean),
        error: Schema.optionalKey(Schema.String),
      }),
      ErrorAnswer,
    ]),
  ),
  invokeN('link:open', [Schema.String, opt(Schema.String)], orError(Untyped)),
  invokeN('link:project', [Schema.String], orError(Untyped), { access: 'project' }),
  invokeN('link:terminal', [Schema.String], orError(Untyped), { access: 'project' }),
  send1('clip:write', Schema.String),
  // A journal line of the page (main/main.js:437).
  send1('term:log', Schema.String),
);
