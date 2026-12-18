// The preferences of the project window that main keeps for the new pages (docs/renderer-inventory.md P3, P7, P10, P13),
// from renderer/project-page.js `sideOff`, `cfg` of the section "Projects", `grpOff` and renderer/right-resize.js: the left
// panel hidden for this project's folder, the settings of the section (rail.ts), the groups of the list folded, the width
// of the right panel (`rightWidth`). The legacy page keeps them in its `localStorage`
// (`kermach.sideOff:<folder>`, `kermach.rail`, `kermach.grpOff`, `kermach.rightWidth`); this page
// asks main (`prefs:get`, `prefs:set`, D-036) and hears `prefs:changed` when another window writes. Going back to the
// legacy page shows what its `localStorage` had before (docs/renderer-design.md §3.4).
import { Effect, Schema } from 'effect';
import { Command } from 'effect/ui';
import { AdapterError } from '../adapter/errors.ts';
import { ProjectsClient, SettingsClient } from '../adapter/clients.ts';
import { DEFAULT_RAIL, RailCfg, railOf } from './rail.ts';

/** The folded groups and the folders whose panel is hidden: a name or a folder, true. */
export const Flags = Schema.Record(Schema.String, Schema.Boolean);
export const WindowPrefs = Schema.Struct({
  sideOff: Flags,
  grpOff: Flags,
  /** The settings of the section "Projects" (P7, rail.ts). */
  rail: RailCfg,
  /** The width of the right panel the person chose (P10); missing: the default of the look. */
  rightWidth: Schema.optionalKey(Schema.Finite),
});
export type WindowPrefs = typeof WindowPrefs.Type;
export const NO_PREFS: WindowPrefs = { sideOff: {}, grpOff: {}, rail: DEFAULT_RAIL };

const flags = (x: unknown): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) if (v === true) out[k] = true;
  return out;
};
/** The two maps, the section and the width of main's answer or event; what is not an object is empty, or the default. */
export const prefsOf = (x: unknown): WindowPrefs => {
  const o = (x && typeof x === 'object' ? x : {}) as {
    sideOff?: unknown;
    grpOff?: unknown;
    rightWidth?: unknown;
    rail?: unknown;
  };
  const w = typeof o.rightWidth === 'number' && Number.isFinite(o.rightWidth) && o.rightWidth > 0 ? o.rightWidth : 0;
  return {
    sideOff: flags(o.sideOff),
    grpOff: flags(o.grpOff),
    rail: railOf(o.rail),
    ...(w ? { rightWidth: w } : {}),
  };
};

/** Whether the panel is hidden for this folder. */
export const sideHidden = (prefs: WindowPrefs, path: string): boolean => path !== '' && prefs.sideOff[path] === true;
/** The panel hidden or shown for this folder. */
export const withSide = (prefs: WindowPrefs, path: string, off: boolean): WindowPrefs => {
  const sideOff = { ...prefs.sideOff };
  if (off) sideOff[path] = true;
  else delete sideOff[path];
  return { ...prefs, sideOff };
};
/** A group folded, or open again. */
export const withGroup = (prefs: WindowPrefs, g: string): WindowPrefs => {
  const grpOff = { ...prefs.grpOff };
  if (grpOff[g]) delete grpOff[g];
  else grpOff[g] = true;
  return { ...prefs, grpOff };
};

/** The first read: the folder of the window's project and the preferences. */
export class PrefsRead extends Command.Service<PrefsRead>()('kermach/PrefsRead', {
  success: Schema.Struct({ path: Schema.String, prefs: WindowPrefs }),
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const settings = yield* SettingsClient;
      const projects = yield* ProjectsClient;
      return () =>
        Effect.gen(function* () {
          const p = yield* settings('prefs:get', [] as never);
          const info = yield* projects('project:info', [] as never).pipe(Effect.catchCause(() => Effect.succeed(null)));
          const path = (info as { path?: unknown } | null)?.path;
          return { path: typeof path === 'string' ? path : '', prefs: prefsOf(p) };
        });
    }),
  );
}

/** A change for main: `sideOff` of one folder (false takes it off), or `grpOff` or `rail` whole. */
export class PrefsWrite extends Command.Service<PrefsWrite>()('kermach/PrefsWrite', {
  args: { patch: Schema.Unknown },
  success: Schema.Void,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const settings = yield* SettingsClient;
      return ({ patch }) => settings('prefs:set', [patch as never]).pipe(Effect.asVoid);
    }),
  );
}

/** The class of `<html>` that the style sheets of the Kermach looks hide the panel by (ui-kermach-project.css). */
export class SideClass extends Command.Service<SideClass>()('kermach/SideClass', {
  args: { off: Schema.Boolean },
  success: Schema.Void,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ off }) => Effect.sync(() => void document.documentElement.classList.toggle('side-off', off))),
  );
}
