// The contract of the main-owned channels (docs/main-design.md §1): six RpcGroups, the events and the raw data plane.
// Main serves it through main/ipc/adapter.ts (S6, #73), and the preload is typed from it (contract/bridge.ts, #74);
// proved against the recorded answers of 1.1.1 by test/unit/contract-baselines.test.mts and by the replay.
import { Context, Schema } from 'effect';
import type { Rpc } from 'effect/rpc';
import { Args, type ArgsForm, IpcKind, type Kind } from './annotations.ts';
import { app } from './ipc/app.ts';
import { plugins } from './ipc/plugins.ts';
import { projects } from './ipc/projects.ts';
import { settings } from './ipc/settings.ts';
import { terminals } from './ipc/terminals.ts';
import { windows } from './ipc/windows.ts';

export { events, type EventArgs, type EventName } from './events.ts';
export * from './annotations.ts';
export * from './errors.ts';

export const groups = { projects, terminals, settings, plugins, windows, app } as const;
export type GroupName = keyof typeof groups;

/** One operation as the contract has it, with what the adapter needs to call it. */
export interface Operation {
  readonly group: GroupName;
  readonly tag: string;
  readonly kind: Kind;
  readonly args: ArgsForm;
  readonly payload: Schema.Top;
  readonly success: Schema.Top;
}

const props = (rpc: unknown) =>
  rpc as Rpc.AnyWithProps & { readonly payloadSchema: Schema.Top; readonly successSchema: Schema.Top };

/** Every operation of every group, in group order. */
export const operations = (): ReadonlyArray<Operation> => {
  const out: Operation[] = [];
  for (const [group, g] of Object.entries(groups) as Array<[GroupName, (typeof groups)[GroupName]]>) {
    for (const rpc of g.requests.values()) {
      const r = props(rpc);
      out.push({
        group,
        tag: r._tag,
        kind: Context.get(r.annotations, IpcKind),
        args: Context.get(r.annotations, Args),
        payload: r.payloadSchema,
        success: r.successSchema,
      });
    }
  }
  return out;
};

/** Every channel name by kind (§1.8): what the channel-set test compares with main's registrations. */
export const channels = (): Record<Kind, ReadonlyArray<string>> => {
  const out: Record<Kind, string[]> = { invoke: [], send: [], sync: [] };
  for (const op of operations()) out[op.kind].push(op.tag);
  return out;
};

/**
 * The payload of a call from the arguments the page passed (§1.2): none — no value; one — the first argument;
 * positional — the arguments as a tuple.
 */
export const payloadOf = (op: Operation, args: ReadonlyArray<unknown>): unknown =>
  op.args === 'none' ? undefined : op.args === 'one' ? args[0] : args;
