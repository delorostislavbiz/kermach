// The 17 main-owned event channels (docs/main-design.md §1.4): `webContents.send` pushes, not an Rpc and not
// `stream: true`. Control events have a Schema; `term:data` is a plain type (contract/data-plane.ts).
import { Schema } from 'effect';
import type { TermData } from './data-plane.ts';
import { Num, Prefs, Settings } from './shapes.ts';

/** A coarse "ask again" signal: no payload. */
const Void = Schema.Void;

export const events = {
  'settings:changed': Settings,
  'projects:changed': Void,
  'project:changed': Void,
  'projects:railChanged': Void,
  'win:blur': Void,
  'win:focus': Void,
  // Raw (§1.5): checked by no schema per chunk; the type is in data-plane.ts.
  'term:data': null,
  // The attach mark (Migration 05, D-047): main has dropped the window's old subscription to this tab. What came of the
  // tab before it is old; the snapshot that follows holds it all. Only to the windows on a new page.
  'term:attached': Schema.Struct({ sid: Schema.String }),
  'term:exit': Schema.Struct({
    sid: Schema.String,
    code: Schema.NullOr(Num),
    state: Schema.Literals(['error', 'exited']),
  }),
  'term:changed': Void,
  // Owned by main (main/daemon-link.js reconnects): the 05 adapter must not wrap it in a retrying stream (§1.4).
  'term:lost': Void,
  'term:show': Schema.Struct({ sid: Schema.String }),
  // Also an invoke name: entries are keyed by kind and name (§1.1).
  'term:hide': Schema.Struct({ sid: Schema.String }),
  'update:progress': Num,
  'tabIcons:changed': Schema.Array(Schema.Unknown),
  // The four preferences after a write (Migration 05, main/window-prefs.ts): only to the windows on a new page (D-036).
  'prefs:changed': Prefs,
  // A plugin's ctx.send(event, payload) (main/plugin-bridge.js:146): the payload is the plugin's.
  'plugin:event': Schema.Struct({ id: Schema.String, event: Schema.String, payload: Schema.Unknown }),
} as const;

export type EventName = keyof typeof events;

/**
 * The arguments of an event after its name, for main's `emit(wc, name, ...args)` (main/ipc/adapter.ts): none for a void
 * signal (sent with no argument, as before), `TermData` for the raw `term:data`, else the schema's type.
 */
export type EventArgs<N extends EventName> = N extends 'term:data'
  ? [TermData]
  : (typeof events)[N] extends Schema.Void
    ? []
    : [Schema.Schema.Type<Exclude<(typeof events)[N], null>>];
