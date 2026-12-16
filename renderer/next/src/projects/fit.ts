// The header in one line (docs/renderer-inventory.md W17, t2153), in the looks Kermach and Termius Dark: what does not fit
// goes away one thing at a time, the rare ones first. The other looks keep the header of two lines.
import { Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

/** The sections that go into the menu "…", in this order. */
export const SECTIONS = ['autos', 'settings', 'navTasks', 'dash'] as const;
export const Section = Schema.Literals(SECTIONS);
export type Section = typeof Section.Type;
/** What goes away: the name of the program, "Projects" (the window is open anyway), then the sections. */
const STEPS = ['brand', 'navProjects', ...SECTIONS] as const;
export const Step = Schema.Literals(STEPS);
export type Step = typeof Step.Type;

/** The shortest beginning of `steps` with which the header fits; all of them when nothing is enough. */
export const foldOf = (steps: readonly Step[], fits: (away: readonly Step[]) => boolean): readonly Step[] => {
  for (let n = 0; n < steps.length; n++) if (fits(steps.slice(0, n))) return steps.slice(0, n);
  return steps;
};
/** The field of the search is this wide, or its hint "Ctrl K" is hidden: the text matters more (the style sheet gives it 160 at least). */
const HINT_ROOM = 240;
/** What the width left: what is away, and whether the search has no room for the hint of its key. */
export const Fitted = Schema.Struct({ away: Schema.Array(Step), narrow: Schema.Boolean });
export type Fitted = typeof Fitted.Type;
export const isSection = (step: Step): step is Section => step !== 'brand' && step !== 'navProjects';

/** Takes the steps on the elements themselves; the view writes the same classes when it hears of them. */
const apply = (tools: HTMLElement, away: readonly Step[]): void => {
  const has = (step: Step) => away.includes(step);
  tools.ownerDocument.body.classList.toggle('nobrand', has('brand'));
  for (const step of STEPS) if (step !== 'brand') tools.querySelector(`#${step}`)?.classList.toggle('away', has(step));
  const more = tools.querySelector<HTMLElement>('#navMore');
  if (!more) return;
  more.hidden = !away.some(isSection);
  // The dot of "Automations" goes to "…" with it and takes room, so it is measured too. 1.3.0 measures with the dot only when an
  // earlier measuring has left it there (D-045).
  more.classList.toggle('new', has('autos') && !!tools.querySelector('#autosN')?.classList.contains('new'));
};
/** Words have different lengths, so the header is measured with each step taken, in one go: nothing is drawn between. */
export const measure = (tools: HTMLElement, fold: boolean): Fitted => {
  const bar = tools.parentElement;
  bar?.classList.remove('nokbd');
  const there = (step: Step) => !tools.querySelector<HTMLElement>(`#${step}`)?.hidden;
  const steps = fold && bar ? STEPS.filter(there) : [];
  const away = foldOf(steps, (some) => {
    apply(tools, some);
    return !bar || bar.scrollWidth <= bar.clientWidth;
  });
  apply(tools, away);
  const search = bar?.querySelector('#search');
  const narrow = fold && !!search && search.clientWidth < HINT_ROOM;
  bar?.classList.toggle('nokbd', narrow);
  return { away, narrow };
};

/**
 * The work of `#barTools`: what is away, at first, when the words of the header change (`words`), and with each size of the
 * header. A timer, not a frame: a hidden window has no frames (d1052), and no news of its sizes either, so the window's
 * `resize` is heard too.
 */
export const Fit = Mount.makeStream(
  'Fit',
  { args: { fold: Schema.Boolean, words: Schema.String } },
  (tools: HTMLElement, first, changes) =>
    Stream.callback<Fitted>((queue: Queue.Queue<Fitted, Cause.Done>) =>
      Effect.gen(function* () {
        const signal = yield* Effect.abortSignal;
        let fold = first.fold;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const soon = (): void => {
          timer ??= setTimeout(() => {
            timer = undefined;
            Queue.offerUnsafe(queue, measure(tools, fold));
          }, 0);
        };
        const sizes = new ResizeObserver(soon);
        if (tools.parentElement) sizes.observe(tools.parentElement);
        window.addEventListener('resize', soon, { signal });
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            clearTimeout(timer);
            sizes.disconnect();
            tools.ownerDocument.body.classList.remove('nobrand');
          }),
        );
        soon();
        yield* changes.pipe(
          Stream.runForEach((args) =>
            Effect.sync(() => {
              fold = args.fold;
              soon();
            }),
          ),
          Effect.forkScoped,
        );
      }),
    ),
);
