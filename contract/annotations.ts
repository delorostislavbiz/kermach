// The annotations of an operation (docs/main-design.md §1.2): what the adapter of S6 reads besides the schemas.
// Each one is a Context.Reference, so an operation without it has the default.
import { Context } from 'effect';

/** How the page calls the channel: `ipcRenderer.invoke`, `ipcRenderer.send` or `ipcRenderer.sendSync`. */
export type Kind = 'invoke' | 'send' | 'sync';
export const IpcKind = Context.Reference<Kind>('kermach/contract/IpcKind', { defaultValue: () => 'invoke' });

/**
 * Who may call it: `app` — a page of the program (main/sender.js allowed); `project` — and the project of the sender's
 * window is the one the call is about (it comes from the window, never from the payload); `subscribed` is the raw data
 * plane's (§1.5). From S5 (§8.3): `pluginWindow` — a plugin's own window that main opened, or the snapshot editor
 * (main/plugin-windows.js: each window's own check decides, fromWindow or editorOf); `editor` — the browser's snapshot
 * editor window alone (plugins/browser/main.js editorOf; its commands go behind plugin:call, so no entry of the contract
 * has it today); `guest` — a `<webview>` guest whose host is a project window and which the browser is waiting on
 * (browser:picked). Migration 05: `next` — one of the two new pages, dist/project.html or dist/projects.html from the
 * scheme (main/sender.ts allowedNext; D-036): a legacy page gets the refusal, as a foreign one.
 */
export type AccessRule = 'app' | 'project' | 'subscribed' | 'pluginWindow' | 'editor' | 'guest' | 'next';
export const Access = Context.Reference<AccessRule>('kermach/contract/Access', { defaultValue: () => 'app' });

/**
 * The exact value today's handler gives on a refused sender (§1.2): `{ error: 'вызов не из окна программы' }`
 * (main/sender.js refused), `false`, `null`, `[]`, or nothing (a send). `{ value }` so that `undefined` is a value too.
 */
export const Refusal = Context.Reference<{ readonly value: unknown }>('kermach/contract/Refusal', {
  defaultValue: () => ({ value: { error: 'вызов не из окна программы' } }),
});

/**
 * How the page passes the payload (§1.2): `none` — no argument (`Schema.Void`); `one` — one argument, the payload
 * itself; `positional` — several arguments, the payload is their `Schema.Tuple` and the adapter spreads it.
 */
export type ArgsForm = 'none' | 'one' | 'positional';
export const Args = Context.Reference<ArgsForm>('kermach/contract/Args', { defaultValue: () => 'none' });

/** A note for a reader of the contract (for example the two sync reads that become async in 05, §1.6). */
export const Note = Context.Reference<string>('kermach/contract/Note', { defaultValue: () => '' });
