// Who needs the person: the one rule for a tab (plan 1.5.0 §4.3, point 2). Main counts by it for the Projects window and
// for "Projects" at the left, the Dashboard takes its lanes from it (plugins/dashboard/collect.js, the build of this
// file), and the pages take the file itself. So it imports nothing and asks nothing of the system.

/** What the rule needs to know of a tab. Whoever does not know a fact leaves it out: then it is not so. */
export interface TabFacts {
  /** The code of the state: working, waiting, done, error, exited, or '' for none. */
  readonly state: string;
  /** The program did not start. */
  readonly failed?: boolean | undefined;
  /** The question of the tab is with the main session (t2125, main/sound.ts isHushed). */
  readonly hushed?: boolean | undefined;
  /** The turn ended, and the person has not opened the tab since (t1470). */
  readonly unseen?: boolean | undefined;
  /** The last answer ended with a question in its text (t1483, the daemon's askOf). */
  readonly asks?: boolean | undefined;
}

/** `you`: needs the person; `work`: works, or its question is with the main session; `quiet`: all the rest. */
export type Need = 'you' | 'work' | 'quiet';

/**
 * An answer that ended with a question, until the person has opened the tab. Agents often end with a polite question, and
 * those must not stay on top for good.
 */
export const asksNow = (t: TabFacts): boolean => t.state === 'done' && !!t.asks && !!t.unseen;

export const needOf = (t: TabFacts): Need => {
  // An agent that stopped or did not start goes on by nobody but the person, whoever its question was for.
  if (t.failed || t.state === 'error') return 'you';
  if (t.state === 'waiting' || asksNow(t)) return t.hushed ? 'work' : 'you';
  return t.state === 'working' ? 'work' : 'quiet';
};

/**
 * The state a count by states puts the tab under, so that the counts say the same as the rule: what needs the person is
 * `waiting` or `error`, a question that is with the main session is `working`. Everything else is its own state.
 */
export const countedState = (t: TabFacts): string => {
  const need = needOf(t);
  if (need === 'you') return t.failed || t.state === 'error' ? 'error' : 'waiting';
  return need === 'work' ? 'working' : t.state;
};

/** The facts of a live session of the daemon; `hushed` is main's own knowledge. */
export const factsOf = (
  s: { state?: string | null; unseen?: unknown; reply?: { ask?: unknown } | null },
  hushed: boolean,
): TabFacts => ({ state: String(s.state || ''), hushed, unseen: !!s.unseen, asks: !!s.reply?.ask });
