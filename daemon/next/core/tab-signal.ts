// What can happen to a tab not by a command of a client, as data (plan 03 S7, design note §3).

/**
 * A signal waits in the inbox of the daemon and is applied in the order it came. A signal of the terminal process
 * carries the generation of the process it belongs to: the tab starts a new process when it wakes up, and what
 * the old one still sends is nobody's.
 */
export type TabSignal =
  | { readonly _tag: 'PtyOutput'; readonly gen: number; readonly data: string }
  | { readonly _tag: 'PtyPid'; readonly gen: number; readonly at: number }
  | { readonly _tag: 'PtyExited'; readonly gen: number; readonly code: number }
  | { readonly _tag: 'Woke'; readonly gen: number }
  | { readonly _tag: 'TitleChanged'; readonly title: string }
  | { readonly _tag: 'Osc9'; readonly data: string }
  | { readonly _tag: 'AltScrolled' }
  /** A named timer of the tab is due. `token` names the start of the timer: a replaced or cancelled start does nothing. */
  | { readonly _tag: 'TimerFired'; readonly name: string; readonly token: number }
  /** The screen has parsed everything written before the look at the turn line of Codex that `seq` names. */
  | { readonly _tag: 'BusyLooked'; readonly seq: number };

/** The name of a signal in the log line of a failed signal and in tests. */
export const signalName = (sig: TabSignal): string => {
  switch (sig._tag) {
    case 'PtyOutput':
      return 'output';
    case 'PtyPid':
      return 'pid';
    case 'PtyExited':
      return 'exit';
    case 'Woke':
      return 'woke';
    case 'TitleChanged':
      return 'title';
    case 'Osc9':
      return 'osc9';
    case 'AltScrolled':
      return 'scroll';
    case 'TimerFired':
      return sig.name;
    case 'BusyLooked':
      return 'busy-look';
  }
};
