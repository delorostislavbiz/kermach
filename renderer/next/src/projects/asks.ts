// When the projects window asks the plugins again (docs/renderer-inventory.md W16, W17), by the rules of
// renderer/projects-page.js: main's parts of History and Tasks read files of all projects, so they are not asked on
// every event.
import { Cause, Effect, Queue, Stream } from 'effect';
import type { PluginsClient } from '../adapter/clients.ts';
import { EventHub } from '../adapter/events.ts';
import { historyWaits } from '../adapter/summaries.ts';

/** How many conversations wait for the person, by project. */
export type Waiting = Readonly<Record<string, number>>;
/** The pause before "waiting for you" is asked again. */
export const WAITS_MS = 1500;
/** How often the counter of "Tasks" is asked in a window that is seen. */
export const TASKS_MS = 30_000;

/**
 * "Waiting for you": at once, then after the events, one call at a time and each after a pause that does not begin anew.
 * The first event of a pause says how: a change of the projects makes the plugin look again (`true`), a change of its
 * journals or of the settings takes what it has. A plugin that is off or fails has nobody waiting. Only a new answer is
 * given on.
 */
export const waiting = (pause = WAITS_MS): Stream.Stream<Waiting, never, EventHub | PluginsClient> =>
  Stream.callback<Waiting, never, EventHub | PluginsClient>((out) =>
    Effect.gen(function* () {
      const hub = yield* EventHub;
      const signals = yield* Queue.unbounded<boolean>();
      const listen = (events: Stream.Stream<unknown>, fresh: boolean) =>
        events.pipe(
          Stream.runForEach(() => Queue.offer(signals, fresh)),
          Effect.forkScoped,
        );
      yield* listen(yield* hub.events('projects:changed'), true);
      yield* listen(yield* hub.events('settings:changed'), false);
      yield* listen(hub.plugin('history', 'changed'), false);
      let shown = '{}';
      let fresh = false;
      while (true) {
        const answer = yield* historyWaits(fresh).pipe(Effect.orElseSucceed(() => null));
        const counts = answer && 'counts' in answer ? answer.counts : {};
        const now = JSON.stringify(counts);
        if (now !== shown) yield* Queue.offer(out, counts);
        shown = now;
        fresh = yield* Queue.take(signals);
        yield* Effect.sleep(pause);
        yield* Queue.clear(signals);
      }
    }),
  );

type Page = { readonly win: EventTarget; readonly doc: { readonly hidden: boolean } };
/** Which counters of the header to ask again. */
export type Again = { readonly tasks: boolean; readonly automations: boolean };

/** "Tasks": the window comes to the front, and every 30 s while it is seen. */
const tasks = (page: () => Page, every: number) =>
  Stream.callback<Again>((queue: Queue.Queue<Again, Cause.Done>) =>
    Effect.gen(function* () {
      const { win, doc } = page();
      const signal = yield* Effect.abortSignal;
      const ask = (): void => void Queue.offerUnsafe(queue, { tasks: true, automations: false });
      win.addEventListener('focus', ask, { signal });
      const timer = setInterval(() => {
        if (!doc.hidden) ask();
      }, every);
      yield* Effect.addFinalizer(() => Effect.sync(() => clearInterval(timer)));
    }),
  );

/** A signal each time the counters of the header have to be asked again; both after a change of the settings. */
export const countersAgain = (
  page: () => Page = () => ({ win: window, doc: document }),
  every = TASKS_MS,
): Stream.Stream<Again, never, EventHub> =>
  Stream.unwrap(
    Effect.map(EventHub, (hub) =>
      Stream.mergeAll(
        [
          tasks(page, every),
          hub.stream('settings:changed').pipe(Stream.map(() => ({ tasks: true, automations: true }))),
          hub.plugin('automations', 'changed').pipe(Stream.map(() => ({ tasks: false, automations: true }))),
        ],
        { concurrency: 'unbounded' },
      ),
    ),
  );
