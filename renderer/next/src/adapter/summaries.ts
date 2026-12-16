// What the projects window asks the plugins (docs/renderer-inventory.md W16, W17): "waiting for you" of History, the
// counters of Tasks and Automations, and the commands that open the three windows. All go through `plugin:call`, which
// the contract does not type (its answers are the plugins' own), so the shapes are named here, from the code of the
// plugins: plugins/history/app.js, plugins/tasks/app.js, plugins/automations/app.js, main/dashboard-window.ts.
// - `{ error }` fails with `IpcError` (the refusal with `Denied`), under the command's name; `{ off: true }` is a value:
//   the plugin is off in Settings, and the page hides its button.
// - No query has a Reactivity key or an interval: when to ask again is the window's rule (projects/asks.ts), and the window
//   runs the command that invalidates the query.
import { Effect, Layer, Schema } from 'effect';
import { Command, Query } from 'effect/ui';
import { orError } from '../../../../contract/errors.ts';
import { Counts, Num } from '../../../../contract/shapes.ts';
import { PluginsClient } from './clients.ts';
import { AdapterError, IpcError } from './errors.ts';
import { liftAnswer } from './lift.ts';

/** One command of a plugin's main part: its answer read by `success`, its `{ error }` as a failure. Never retried. */
const ask = <S extends Schema.Codec<unknown>>(
  client: PluginsClient['Service'],
  id: string,
  cmd: string,
  args: readonly unknown[],
  success: S,
): Effect.Effect<S['Type'], AdapterError> =>
  client('plugin:call', [id, cmd, args]).pipe(
    Effect.flatMap((answer) => liftAnswer(cmd, orError(success), answer)),
    Effect.flatMap((value) =>
      Schema.decodeUnknownEffect(success)(value).pipe(
        Effect.mapError((e) => new IpcError({ channel: cmd, reason: 'answer', message: String(e) })),
      ),
    ),
  );

const Off = Schema.Struct({ off: Schema.Literal(true) });
/** How many conversations of each project wait for the person. */
export const Waits = Schema.Union([Schema.Struct({ counts: Counts }), Off]);
/** How many tasks of all projects are for today or overdue. */
export const TasksSummary = Schema.Union([Schema.Struct({ n: Num }), Off]);
/** How many automations the person has, and whether a run is not opened yet; `foreign` is false over all projects. */
export const AutomationsSummary = Schema.Union([
  Schema.Struct({ n: Num, unseen: Schema.Boolean, foreign: Schema.Boolean }),
  Off,
]);
const Opened = Schema.Struct({ ok: Schema.Boolean });

/**
 * "Waiting for you" by project. `fresh`: the plugin forgets what it read and looks again, after the list of projects
 * changed. A call, not a query: the window asks it one at a time, with a pause between two (projects/asks.ts), and a query
 * cannot carry `fresh`.
 */
export const historyWaits = (fresh: boolean): Effect.Effect<typeof Waits.Type, AdapterError, PluginsClient> =>
  Effect.flatMap(PluginsClient, (client) => ask(client, 'history', 'history:waits', [fresh], Waits));

/** The counter of the "Tasks" button. */
export class TasksCount extends Query.Service<TasksCount>()('kermach/TasksCount', {
  success: TasksSummary,
  error: AdapterError,
  staleTime: 'Infinity',
}) {
  static readonly layer = this.toLayer(
    Effect.map(PluginsClient, (client) => () => ask(client, 'tasks', 'tasks:summary', [], TasksSummary)),
  );
}
/** The counter of the "Automations" button, over all projects. */
export class AutomationsCount extends Query.Service<AutomationsCount>()('kermach/AutomationsCount', {
  success: AutomationsSummary,
  error: AdapterError,
  staleTime: 'Infinity',
}) {
  static readonly layer = this.toLayer(
    Effect.map(PluginsClient, (client) => () => ask(client, 'automations', 'auto:summary', [''], AutomationsSummary)),
  );
}

/** Asks a counter again: the query's answer stays on the page until the new one is there. */
export class SummariesAgain extends Command.Service<SummariesAgain>()('kermach/SummariesAgain', {
  args: { tasks: Schema.Boolean, automations: Schema.Boolean },
}) {
  static readonly layer = this.toLayer(({ tasks, automations }) =>
    Effect.all(
      [tasks ? TasksCount.invalidate() : Effect.void, automations ? AutomationsCount.invalidate() : Effect.void],
      {
        discard: true,
      },
    ),
  );
}

/** The windows of the three buttons, opened without a project. */
export class TasksOpen extends Command.Service<TasksOpen>()('kermach/TasksOpen', {
  success: Opened,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(PluginsClient, (client) => () => ask(client, 'tasks', 'tasks:open', [], Opened)),
  );
}
export class AutomationsOpen extends Command.Service<AutomationsOpen>()('kermach/AutomationsOpen', {
  success: Opened,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(PluginsClient, (client) => () => ask(client, 'automations', 'auto:open', [{}], Opened)),
  );
}
export class DashboardOpen extends Command.Service<DashboardOpen>()('kermach/DashboardOpen', {
  success: Opened,
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(PluginsClient, (client) => () => ask(client, 'dashboard', 'dashboard:open', [], Opened)),
  );
}

/** The plugins' queries and commands of the projects window, over the page's clients. */
export const SummariesLayer = Layer.mergeAll(
  TasksCount.layer,
  AutomationsCount.layer,
  SummariesAgain.layer,
  TasksOpen.layer,
  AutomationsOpen.layer,
  DashboardOpen.layer,
);
