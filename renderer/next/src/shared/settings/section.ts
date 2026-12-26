// What every section of "Settings" has in common (dialog.ts says how a section is made): its props, the plugins as the
// window knows them, and the few styles the legacy window writes on the element itself.
import { Schema } from 'effect';
import type { UiRpc, View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import type { AnswerOf } from '../../../../../contract/bridge.ts';
import type { AdapterError } from '../../adapter/errors.ts';
import type { LiftedSuccess } from '../../adapter/lift.ts';
import { errorText } from '../error-text.ts';
import type { SettingsValue } from '../settings.ts';

/** A plugin in the window (main/plugins.ts `list`). */
export const Plugin = Schema.Struct({
  id: Schema.String,
  /** The name of its plugin.json, for a plugin the dictionary does not know. */
  name: Schema.String,
  /** Whether it is on while the settings say nothing of it (t220). */
  on: Schema.Boolean,
  /** The person's own plugin, not one of the program (t855), and whether it has a main part (t1384). */
  own: Schema.Boolean,
  main: Schema.Boolean,
  /** The languages it brings: the code and the name in that language (t184). */
  langs: Schema.Record(Schema.String, Schema.String),
});
export type Plugin = typeof Plugin.Type;
export const Scheme = Schema.Struct({ id: Schema.String, name: Schema.String });
export type Scheme = typeof Scheme.Type;

/** What the window gives each section. The settings themselves a section reads by itself (`Settings`). */
export const SectionProps = Schema.Struct({
  /** Whether the section is the chosen one. All of them are there while the window is open. */
  shown: Schema.Boolean,
  /** null until main answers. */
  plugins: Schema.NullOr(Schema.Array(Plugin)),
  /** The colour schemes of the "Themes" plugin. */
  schemes: Schema.Array(Scheme),
  /** How many times Enter was pressed in the window: it takes the font of the terminal as it is typed. */
  enters: Schema.Finite,
  /** How many of the two lists, the plugins and the agents, main has answered: "General" asks for the sleep at each. */
  came: Schema.Finite,
});
export type SectionProps = typeof SectionProps.Type;

export const pluginsOf = (list: LiftedSuccess<AnswerOf<'plugins:list'>>): readonly Plugin[] =>
  list.map((p) => ({
    id: p.id,
    name: p.name,
    on: p.defaultOn !== false,
    // Main sends these two beside the fields of the contract.
    own: 'own' in p && p.own === true,
    main: 'hasMain' in p && p.hasMain === true,
    langs: p.langs ?? {},
  }));
/** Whether a plugin is on: what the settings say, else its own default. "Browser" is not in the list and is on. */
export const isOn = (settings: SettingsValue, plugins: readonly Plugin[] | null, id: string): boolean => {
  const said = settings.plugins[id];
  return typeof said === 'boolean' ? said : (plugins?.find((p) => p.id === id)?.on ?? true);
};

/** The root element of a section. */
export const pane = <M, R = never>(h: Html.H<M>, id: string, shown: boolean, ...cards: View.Children<M, R>) =>
  h.div
    .class('set-pane')
    .attrs({ 'data-p': id, hidden: shown ? undefined : '' })
    .children(...cards);

/**
 * What a field says when it loses the focus. When the whole window is left (Alt+Tab) the browser sends `blur` too, but the
 * field stays the active element of the page: the cursor is still in it, and nothing is said (dialogs.js asks
 * `document.activeElement`). When the cursor goes to another place, no field is active during `blur`.
 */
export const onLeave =
  <M>(message: M) =>
  (): M | undefined => {
    const doc = globalThis.document;
    const at = doc?.activeElement;
    return at && at !== doc.body ? undefined : message;
  };

/** The look of a list to choose from: the style sheets have none for it. */
export const SELECT =
  'flex:1;min-width:0;height:26px;padding:0 6px;border-radius:var(--corner, 6px);border:1px solid var(--line, rgba(141,145,165,.14));background:var(--hover);color:var(--text);font:inherit;outline:0';

/**
 * What a failed call says: the text of main's `{ error }` or of its refusal; null when the call never reached main (the
 * invoke was rejected), which the legacy window leaves unsaid where it has no `catch`.
 */
export const saidOf = (e: AdapterError | UiRpc.UiRpcError): string | null =>
  e._tag === 'IpcError' && e.reason === 'rejected' ? null : errorText(e);
/** The same for a place where the legacy window catches the rejection and shows what the browser says of it. */
export const whyOf = (e: AdapterError | UiRpc.UiRpcError): string =>
  errorText(e) || (e._tag === 'IpcError' ? e.message.replace(/^Error: /, '') : '');
