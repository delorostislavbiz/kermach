// The probe of the daemon (docs/answers-03-s6b.md §3, §5). The design rests on one writer: the records of the tabs,
// the map of them and the other cells of the daemon change only in a turn of the dispatcher. And a daemon that runs
// for days must not grow: every collection goes back to its size when a tab is over. Neither can be seen from
// outside, so the daemon tells a probe about its collections and its turns. In the shipped daemon the probe is this
// no-op: the collections are the plain ones and nothing is counted. The tests give another one
// (test/domain/harness.ts): a write outside a turn is a defect line in the journal, and the sizes can be read.
import { Context } from 'effect';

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
  enter: nothing,
  leave: nothing,
  write: nothing,
};

export class DaemonProbe extends Context.Service<DaemonProbe, DaemonProbeApi>()('kermach/DaemonProbe') {}
