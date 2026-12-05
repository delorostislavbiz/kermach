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
  | { readonly _tag: 'Persist' };

export const logLine = (line: string): TabAction => ({ _tag: 'Log', line });
export const broadcast = (msg: object): TabAction => ({ _tag: 'Broadcast', msg });
export const persist = (): TabAction => ({ _tag: 'Persist' });
