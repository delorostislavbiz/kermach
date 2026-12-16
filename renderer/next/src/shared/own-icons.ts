// Adding and removing an icon of one's own (docs/renderer-inventory.md S9: t2117), from renderer/dialogs.js `colorIcon`.
// Main checks the file again, writes it and tells every window; the page takes main's list from the answer at once.
import { Effect, Schema } from 'effect';
import { AtomRegistry } from 'effect/reactivity';
import { Command } from 'effect/ui';
import { SettingsClient } from '../adapter/clients.ts';
import { msg, type Text } from './i18n.ts';
import { MAX_OWN_FILE, acceptOwn, ownAtom } from './icons.ts';

export const OwnIconReason = Schema.Literals(['big', 'empty', 'many', 'bad']);
export type OwnIconReason = typeof OwnIconReason.Type;
export class OwnIconError extends Schema.TaggedError<OwnIconError, { readonly brand: unique symbol }>()(
  'OwnIconError',
  { reason: OwnIconReason },
) {}
export const OWN_ICON_TEXT: Readonly<Record<OwnIconReason, Text>> = {
  big: msg(
    'dialogs.ownIconBig',
    "The file is larger than 20 KB, so it can't be used. Simplify the drawing or pick another file",
  ),
  empty: msg('dialogs.ownIconEmpty', 'The file has no shapes that can be shown'),
  many: msg('dialogs.ownIconMany', "You already have 60 custom icons — remove one you don't need"),
  bad: msg('dialogs.ownIconBad', 'This file cannot be read as svg'),
};
/** Main answers the reason as its error text; anything else (a refusal, a lost call) is "cannot be read". */
const reasonOf = (text: string): OwnIconReason => (Schema.is(OwnIconReason)(text) ? text : 'bad');

/** Sends the file to main; the answer is the id of the icon. */
export class OwnIconAdd extends Command.Service<OwnIconAdd>()('kermach/OwnIconAdd', {
  args: { file: Schema.instanceOf(File) },
  success: Schema.String,
  error: OwnIconError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* SettingsClient;
      const registry = yield* AtomRegistry.AtomRegistry;
      return ({ file }) =>
        Effect.gen(function* () {
          if (file.size > MAX_OWN_FILE) return yield* new OwnIconError({ reason: 'big' });
          const text = yield* Effect.tryPromise({
            try: () => file.text(),
            catch: () => new OwnIconError({ reason: 'bad' }),
          });
          const r = yield* client('tabIcons:add', [text, file.name]).pipe(
            Effect.mapError((e) => new OwnIconError({ reason: e._tag === 'IpcError' ? reasonOf(e.message) : 'bad' })),
          );
          // Main sends the id beside the list; the contract names only the list.
          const id = 'id' in r ? r.id : undefined;
          if (typeof id !== 'string' || !id) return yield* new OwnIconError({ reason: 'bad' });
          registry.set(ownAtom, acceptOwn(r.list));
          return id;
        });
    }),
  );
}

/** Removes an icon; the answer is the ids that are left. */
export class OwnIconRemove extends Command.Service<OwnIconRemove>()('kermach/OwnIconRemove', {
  args: { id: Schema.String },
  success: Schema.Array(Schema.String),
  error: OwnIconError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const client = yield* SettingsClient;
      const registry = yield* AtomRegistry.AtomRegistry;
      return ({ id }) =>
        client('tabIcons:remove', [id]).pipe(
          Effect.map(({ list }) => {
            const own = acceptOwn(list);
            registry.set(ownAtom, own);
            return Object.keys(own);
          }),
          Effect.mapError(() => new OwnIconError({ reason: 'bad' })),
        );
    }),
  );
}
