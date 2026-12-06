// The probe of the daemon (docs/answers-03-s6b.md §3, §5). The design rests on one writer: the records of the tabs,
// the map of them and the other cells of the daemon change only in a turn of the dispatcher. And a daemon that runs
// for days must not grow: every collection goes back to its size when a tab is over. Neither can be seen from
// outside, so the daemon tells a probe about its collections and its turns. In the shipped daemon the probe is this
// no-op: the collections are the plain ones and nothing is counted. The tests give another one
// (test/domain/harness.ts): a write outside a turn is a defect line in the journal, and the sizes can be read.
import fs from 'node:fs';
import { Context } from 'effect';
import { quiet } from './safe.ts';

export interface DaemonProbeApi {
  /** A map or a set the daemon owns, under a name. The probe may give back a watched one. */
  readonly map: <K, V>(name: string, m: Map<K, V>) => Map<K, V>;
  readonly set: <T>(name: string, s: Set<T>) => Set<T>;
  /** Something whose size is worth watching and that the daemon does not write itself (timers, waits, subscribers). */
  readonly size: (name: string, read: () => number) => void;
  /**
   * Something that must hold after every turn of the dispatcher (docs/answers-03-r23.md §2). `broken` names what
   * breaks it now; nothing — it holds.
   */
  readonly rule: (name: string, broken: () => readonly string[]) => void;
  /**
   * How many signals wait in the inbox when the dispatcher takes one (docs/answers-03-r26.md §3): a daemon that
   * keeps up has a short inbox.
   */
  readonly inbox: (waiting: number) => void;
  /** A turn of the dispatcher starts and ends. */
  readonly enter: () => void;
  readonly leave: () => void;
  /** A cell that is not a collection (a record of a tab that is over, the sleep limit, "stopping") is written. */
  readonly write: (what: string) => void;
}

const nothing = (): void => {};

export const noProbe: DaemonProbeApi = {
  map: (_name, m) => m,
  set: (_name, s) => s,
  size: nothing,
  rule: nothing,
  inbox: nothing,
  enter: nothing,
  leave: nothing,
  write: nothing,
};

/**
 * The probe of the golden scenarios: the largest length of the inbox so far, written to a file each time it grows.
 * The real daemon gets it only when KERMACH_INBOX_PEAK_FILE names the file (main.ts); nothing else is watched.
 */
export const inboxPeakProbe = (file: string): DaemonProbeApi => {
  let peak = -1;
  return {
    ...noProbe,
    inbox: (waiting) => {
      if (waiting <= peak) return;
      peak = waiting;
      quiet(() => fs.writeFileSync(file, String(peak)));
    },
  };
};

export class DaemonProbe extends Context.Service<DaemonProbe, DaemonProbeApi>()('kermach/DaemonProbe') {}
