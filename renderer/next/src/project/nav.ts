// The sections of the header of the project window (docs/renderer-inventory.md P8), from renderer/project-page.js
// `navItem` and `paintNav` (:1980-2010): "Projects", "Dashboard", "Tasks" and "Automations", "Settings".
// - "Tasks" and "Automations" are the rows of their plugins in #sideFoot (`#plugin-tasks`, `#plugin-automations`): the
//   section has the text of the row on one line, the dot of a new result after it (t252, t2113), and is not there when
//   the row is not there or is hidden (the plugin is off). A press on the section is a press on the row.
// - #sideFoot is a place of the plugins (plugins/places.ts): its mount hides it once, reads the two rows after each
//   change of it, and presses a row when the page asks. It reads them on a timer, not on a frame (t2113): a hidden or
//   minimised window has no frames, so the header would stay without a section until the window is shown.
// - The view draws the sections (project/header.ts); they are the page's, as on the legacy page.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

/** A section of a plugin: the text of its row, and whether the row has the dot of a new result. */
export const NavRow = Schema.Struct({ text: Schema.String, dot: Schema.Boolean });
export const NavRows = Schema.Struct({ tasks: Schema.NullOr(NavRow), automations: Schema.NullOr(NavRow) });
export type NavRows = typeof NavRows.Type;
export const NO_ROWS: NavRows = { tasks: null, automations: null };
/** The rows of the two sections, by the section. */
export const NAV_ROW = { tasks: 'plugin-tasks', automations: 'plugin-automations' } as const;

type RowDoc = {
  getElementById: (id: string) => {
    hidden: boolean;
    textContent: string | null;
    querySelector: (s: string) => unknown;
  } | null;
};
const rowOf = (doc: RowDoc, id: string) => {
  const r = doc.getElementById(id);
  return r && !r.hidden
    ? { text: (r.textContent ?? '').replace(/\s+/g, ' ').trim(), dot: !!r.querySelector('.dot') }
    : null;
};
/** The two sections as their rows give them now. */
export const navRows = (doc: RowDoc): NavRows => ({
  tasks: rowOf(doc, NAV_ROW.tasks),
  automations: rowOf(doc, NAV_ROW.automations),
});

const same = (a: NavRows, b: NavRows) => JSON.stringify(a) === JSON.stringify(b);

/** #sideFoot: tells the rows when they change, and presses the row of `press.id` each time `press.n` grows. */
export const SideRows = Mount.makeStream(
  'SideRows',
  { args: { press: Schema.Struct({ id: Schema.String, n: Schema.Finite }) } },
  (foot: HTMLElement, first, changes) =>
    Stream.callback<NavRows>((queue: Queue.Queue<NavRows, Cause.Done>) =>
      Effect.gen(function* () {
        const doc = foot.ownerDocument;
        foot.hidden = true;
        let told = NO_ROWS;
        let timer: ReturnType<typeof setTimeout> | 0 = 0;
        const read = () => {
          timer = 0;
          const now = navRows(doc as never);
          if (same(now, told)) return;
          told = now;
          Queue.offerUnsafe(queue, now);
        };
        const seen = new MutationObserver(() => {
          if (!timer) timer = setTimeout(read, 0);
        });
        seen.observe(foot, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['hidden'],
        });
        read();
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            seen.disconnect();
            if (timer) clearTimeout(timer);
          }),
        );
        let last = first.press;
        yield* changes.pipe(
          Stream.runForEach(({ press }) =>
            Effect.sync(() => {
              if (press.n === last.n) return;
              last = press;
              doc.getElementById(press.id)?.click();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
