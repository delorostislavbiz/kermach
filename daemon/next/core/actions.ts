// What a rule of a tab asks to be done, as data (plan 03 S7, design note §4). A pure rule returns the new values of the
// fields it owns and ONE ordered list of actions; the tab runs the list in that order. One list, not a field per kind
// of action: the order "log line, then the event for the windows, then the write to the process" is part of the
// behaviour, and the trace snapshots of the domain tests check it. The list grows with the groups of rules that become
// pure; when all of them are, these actions become the Commands of the design note.
export type TabAction =
  | { readonly _tag: 'Log'; readonly line: string }
  /** An event for every ready client. */
  | { readonly _tag: 'Broadcast'; readonly msg: object }
  /** Save the descriptions of the tabs (the one who runs the list skips it while the daemon is stopping). */
  | { readonly _tag: 'Persist' }
  /** Look at the turn line of Codex again in `ms` (one look per window: a later one already set is enough). */
  | { readonly _tag: 'LookBusy'; readonly ms: number }
  /** Start (or start again) a named timer of the tab; when it is due the tab gets `TimerFired`. */
  | { readonly _tag: 'StartTimer'; readonly name: string; readonly ms: number; readonly every?: true }
  | { readonly _tag: 'DropTimer'; readonly name: string }
  /** Kill the tree of the process of the tab; `what` names the reason in the log line of a failure. */
  | { readonly _tag: 'KillTree'; readonly what: string }
  /** Text of the daemon itself into the copy of the screen and to the subscribers, as if the program printed it. */
  | { readonly _tag: 'Output'; readonly data: string }
  /** Input for the process, with everything the tab notes about input. */
  | { readonly _tag: 'Feed'; readonly data: string }
  /** Bytes straight to the process, past everything the tab notes about input: not the input of a human. */
  | { readonly _tag: 'WritePty'; readonly data: string }
  /**
   * The size of the process. It may refuse (it has exited, and the exit has not come yet): `log` — say so in the
   * log, `ignore` — nothing, `stop` — the rest of the list is not run.
   */
  | {
      readonly _tag: 'ResizePty';
      readonly cols: number;
      readonly rows: number;
      readonly onFail: 'log' | 'ignore' | 'stop';
    }
  /** The size of the copy of the screen, with the cursor kept in its place. */
  | { readonly _tag: 'ResizeScreen'; readonly cols: number; readonly rows: number }
  /** Wake the asleep tab (the rules of waking are their own group). */
  | { readonly _tag: 'WakeUp' }
  /**
   * Start claude of an asleep tab again with these arguments. The one action with an outcome: whoever runs it gives
   * the outcome to `wakeSpawned` or `wakeFailed` of core/wake.ts.
   */
  | { readonly _tag: 'SpawnWake'; readonly args: readonly string[] };

export const logLine = (line: string): TabAction => ({ _tag: 'Log', line });
export const broadcast = (msg: object): TabAction => ({ _tag: 'Broadcast', msg });
export const persist = (): TabAction => ({ _tag: 'Persist' });
export const lookBusy = (ms: number): TabAction => ({ _tag: 'LookBusy', ms });
export const startTimer = (name: string, ms: number, every = false): TabAction => ({
  _tag: 'StartTimer',
  name,
  ms,
  ...(every ? { every: true as const } : {}),
});
export const dropTimer = (name: string): TabAction => ({ _tag: 'DropTimer', name });
export const killTree = (what: string): TabAction => ({ _tag: 'KillTree', what });
export const output = (data: string): TabAction => ({ _tag: 'Output', data });
export const feed = (data: string): TabAction => ({ _tag: 'Feed', data });
export const writePty = (data: string): TabAction => ({ _tag: 'WritePty', data });
export const resizePty = (cols: number, rows: number, onFail: 'log' | 'ignore' | 'stop'): TabAction => ({
  _tag: 'ResizePty',
  cols,
  rows,
  onFail,
});
export const resizeScreen = (cols: number, rows: number): TabAction => ({ _tag: 'ResizeScreen', cols, rows });
export const wakeUp = (): TabAction => ({ _tag: 'WakeUp' });
export const spawnWake = (args: readonly string[]): TabAction => ({ _tag: 'SpawnWake', args });
