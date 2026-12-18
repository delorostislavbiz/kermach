// The settings of the page (docs/renderer-inventory.md S13, t181; S14, the zoom of the window), from renderer/dialogs.js
// `watch`, `onSettings`, `change`, `zoomKeys`.
// The value is an atom, not a query (a departure from docs/renderer-design.md §1.2): `settings:changed` carries the whole
// object, so the legacy page never asks again after it, and a query would add a `settings:get` to every session. shell.ts
// reads the first value and puts in what the event brings.
import { Effect, Schema } from 'effect';
import { Atom, AtomRegistry } from 'effect/reactivity';
import { Command, UiAtom } from 'effect/ui';
import { Settings as SettingsSchema } from '../../../../contract/shapes.ts';
import { SettingsClient } from '../adapter/clients.ts';
import { AdapterError } from '../adapter/errors.ts';

const SettingsOrNull = Schema.NullOr(SettingsSchema);
export type SettingsValue = typeof SettingsSchema.Type;
/** What to change: any keys of settings.json; `plugins` and `agents` are merged, not replaced. */
export type SettingsPatch = Readonly<Record<string, unknown>>;

/** null until the first `settings:get` answers. */
export const settingsAtom = Atom.make<SettingsValue | null>(null).pipe(Atom.keepAlive);
/** The error of the first `settings:get`, null while there is none (the browser's legacy line, plugins/loader.ts). */
export const settingsFailAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive);
/** The first `settings:get` has answered, also with a refusal: what waits for the settings does not wait for good. */
export const settingsReadAtom = Atom.make(false).pipe(Atom.keepAlive);
export const SettingsRead = UiAtom.share(settingsReadAtom, { name: 'SettingsRead', schema: Schema.Boolean });
/** The key a component lists in `reads`; it draws again on every change. */
export const Settings = UiAtom.share(settingsAtom, { name: 'Settings', schema: SettingsOrNull });

const merged = (cur: SettingsValue, patch: SettingsPatch): SettingsValue => ({
  ...cur,
  ...patch,
  plugins: { ...cur.plugins, ...(patch['plugins'] as object | undefined) },
  agents: { ...cur.agents, ...(patch['agents'] as object | undefined) },
});

/**
 * Changes the settings: the page shows the new value at once, main cleans it, writes it and tells every window, this one
 * too. Nothing is sent before the settings are read (as 1.3.0).
 */
export const changeSettings = (patch: SettingsPatch) =>
  Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry;
    const client = yield* SettingsClient;
    const cur = registry.get(settingsAtom);
    if (!cur) return null;
    registry.set(settingsAtom, merged(cur, patch));
    return yield* client('settings:set', [patch]);
  });

/** The same as a command of a component: `$.run(SettingsChange.make({ patch }).pipe(Command.match({ … })))`. */
export class SettingsChange extends Command.Service<SettingsChange>()('kermach/SettingsChange', {
  args: { patch: Schema.Record(Schema.String, Schema.Unknown) },
  success: Schema.Unknown,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const context = yield* Effect.context<AtomRegistry.AtomRegistry | SettingsClient>();
      return ({ patch }) => changeSettings(patch).pipe(Effect.provideContext(context));
    }),
  );
}

/** The two folders of the settings (t1286). */
export const Folder = Schema.Literals(['projectsBase', 'inboxDir']);
export type Folder = typeof Folder.Type;
/**
 * Writes a folder; '' is the default one. Main checks the path: a wrong one fails with main's text, and the settings
 * stay. The answer is the whole settings, shown at once.
 */
export class FolderChange extends Command.Service<FolderChange>()('kermach/FolderChange', {
  args: { folder: Folder, path: Schema.String },
  success: Schema.Void,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const registry = yield* AtomRegistry.AtomRegistry;
      const client = yield* SettingsClient;
      return ({ folder, path }) =>
        client('settings:dir', [folder, path]).pipe(Effect.map((next) => registry.set(settingsAtom, next)));
    }),
  );
}

/** The steps of the window's zoom, per cent. */
export const ZOOMS: readonly number[] = [90, 100, 110, 125];
/**
 * What a zoom key (keys.ts `zoom`) changes outside a terminal: the next step of the window's zoom, 0 is back to 100 %.
 * A value that is no step counts as the first one.
 */
export const zoomPatch = (cur: SettingsValue, dir: 1 | -1 | 0): { readonly uiZoom: number } => {
  if (dir === 0) return { uiZoom: 100 };
  const i = Math.max(0, ZOOMS.indexOf(cur.uiZoom));
  return { uiZoom: ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + dir))] ?? 100 };
};

/** The font of the terminal, in points. */
export const FONT = { min: 10, max: 28, normal: 17 } as const;
/** What a zoom key changes in a terminal: its font by one, 0 is back to 17. */
export const termFontPatch = (cur: SettingsValue, dir: 1 | -1 | 0): { readonly termFont: number } => ({
  termFont: dir === 0 ? FONT.normal : Math.min(FONT.max, Math.max(FONT.min, cur.termFont + dir)),
});
