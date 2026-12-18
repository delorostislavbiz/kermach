// The plugins of the project window (docs/renderer-inventory.md P31–P35; docs/renderer-design.md §6): the list main has,
// one command of a plugin's main part, and the events that part sends.
// - `plugins:list` is the command of the window "Settings" (settings.ts), named here too: the project window asks it once,
//   when it loads the plugins' tags.
// - `plugin:call` answers what the plugin answers: the contract does not type it (contract/ipc/plugins.ts). An object with
//   an `error` text is a failure under the plugin command's name, its other fields (`mainOff`) the error's detail; main's
//   refusal alone is `Denied`. Anything else is the value, as it came. Never retried: a plugin command may change things.
// - The events are a stream of the EventHub per plugin and event (events.ts `plugin`); `pluginEvents` names it here.
import { Effect, Schema, type Stream } from 'effect';
import { Command } from 'effect/ui';
import { PluginsClient } from './clients.ts';
import { AdapterError, Denied, IpcError } from './errors.ts';
import { EventHub } from './events.ts';
import { REFUSED } from './lift.ts';

export { PluginsList } from './settings.ts';

/** A plugin's answer: its `{ error }` on the error channel, anything else as the value. */
export const pluginAnswer = (cmd: string, answer: unknown): Effect.Effect<unknown, AdapterError> => {
  if (typeof answer !== 'object' || answer === null) return Effect.succeed(answer);
  const { error, ...rest } = answer as { error?: unknown } & Record<string, unknown>;
  if (typeof error !== 'string') return Effect.succeed(answer);
  if (error === REFUSED && !Object.keys(rest).length) return Effect.fail(new Denied({ channel: cmd }));
  return Effect.fail(
    new IpcError({
      channel: cmd,
      reason: 'answer',
      message: error,
      ...(Object.keys(rest).length ? { detail: rest } : {}),
    }),
  );
};

/** One command of a plugin's main part: `host.call(cmd, ...args)` of a plugin is this with its own id. */
export class PluginCall extends Command.Service<PluginCall>()('kermach/PluginCall', {
  args: { id: Schema.String, cmd: Schema.String, args: Schema.Array(Schema.Unknown) },
  success: Schema.Unknown,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      PluginsClient,
      (client) =>
        ({ id, cmd, args }) =>
          client('plugin:call', [id, cmd, args]).pipe(Effect.flatMap((answer) => pluginAnswer(cmd, answer))),
    ),
  );
}

/** What a plugin's main part sends under one event name (`ctx.send(event, payload)`), for as long as the stream runs. */
export const pluginEvents = (id: string, event: string): Effect.Effect<Stream.Stream<unknown>, never, EventHub> =>
  Effect.map(EventHub, (hub) => hub.plugin(id, event));
