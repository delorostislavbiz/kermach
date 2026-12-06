// The scheduler of the daemon (docs/answers-03-r27.md §1, ADR 0003): Effect's `MixedScheduler('sync')`. A fiber that
// is woken — the dispatcher by a signal put into the inbox, a wait by its Deferred — runs in a microtask, right after
// the callback that woke it, and not in a `setImmediate`, a turn of the event loop later. With the default scheduler
// a write to a socket that a signal causes was one turn late: the echo of a keystroke took 31–32 ms against 21–23 ms
// in legacy while tabs poured into a window (report §27.4).
//
// One value: `main.ts` gives it to the program, and the harness of the domain tests puts it under its TestClock, so
// the tests run the regime that ships.
import { Scheduler } from 'effect';

export const daemonScheduler: Scheduler.Scheduler = new Scheduler.MixedScheduler('sync');
