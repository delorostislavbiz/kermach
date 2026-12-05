// What the daemon tells its clients about a tab (plan 03 S7, design note §4: `info` becomes a pure function). The
// shape is the wire contract `SessionInfo` of core/protocol.ts; test/unit/core/tab-info.test.mts decodes every result
// against it. No clock, no I/O: the tab gives what it knows, this function says how it looks from outside.

import { asleep, sleepy, type Life } from './life.ts';

/** The description of a tab as sessions.json keeps it; the fields are open, as in the old daemon. */
export type TabDesc = Record<string, any>;

/** What `tabInfo` needs from a tab. */
export interface TabView {
  readonly desc: TabDesc;
  /** The stage of the life of the tab (core/life.ts). */
  readonly life: Life;
  /** The number of the terminal process the tab has now (the old one while the tab falls asleep). */
  readonly pid: number;
  readonly cols: number;
  readonly rows: number;
  /** How many clients are subscribed to the output. */
  readonly attached: number;
  readonly hook: object | null;
  readonly state: string;
  readonly stateAt: string;
  readonly prompt: object | null;
  readonly reply: object | null;
  readonly unseen: boolean;
  readonly runs: string;
  readonly runsKind: string;
  /** The mark of the last cache warm: when, and whether it was sent or why it was skipped. */
  readonly warmLast: object | null;
}

/** The kind of the agent tab: claude, codex, credits, a name from `agent:<name>`; '' — a plain terminal. */
export const tabAgent = (desc: TabDesc): string => {
  const k = String((desc.meta && desc.meta.kind) || '');
  // Claude on credits (t1357): marks from the hooks of `claude -p` and from the wrapper; the title and the topic are
  // parsed only for a plain claude.
  if (k === 'claude' || k === 'codex' || k === 'credits') return k;
  return k.startsWith('agent:') ? k.slice(6) : '';
};

/** The cache warm is switched on for the tab (t1826). */
export const warmOn = (desc: TabDesc): boolean => (desc.meta || {}).warm === '1';

export const tabInfo = (t: TabView): Record<string, any> => ({
  ...t.desc,
  // An asleep tab (t1751) has no process: the number is 0 and `asleep` is true. A tab that is falling asleep still
  // shows the number of the process being killed, and is already `asleep` for the windows.
  pid: asleep(t.life) ? 0 : t.pid,
  cols: t.cols,
  rows: t.rows,
  attached: t.attached,
  hook: t.hook,
  state: t.state,
  stateAt: t.stateAt,
  prompt: t.prompt,
  reply: t.reply,
  unseen: t.unseen,
  runs: t.runs,
  runsKind: t.runsKind,
  ...(sleepy(t.life) ? { asleep: true } : {}),
  // The mark of the warm is shown only while the warm is on: switched off, the tab shows nothing of it.
  ...(t.warmLast && warmOn(t.desc) ? { warmLast: { ...t.warmLast } } : {}),
});
