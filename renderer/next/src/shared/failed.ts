// A view that throws (#262, docs/answers-05-s7.md §4). Effect UI makes each component a failure boundary: a failed root
// draws nothing, a failed child is blank. The roots of the two new pages and the keyed children of the project page get
// a fallback instead: a short text of the dictionary in their place, and one line with the cause in the journal
// (`bridge.log`, main.log), so a report of a person carries it. The legacy page loses one render where this one loses
// the window; reads and answers are not guarded one by one.
import { Cause, Effect } from 'effect';
import { AtomRegistry, type AsyncResult } from 'effect/reactivity';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Bridge } from '../adapter/bridge.ts';
import { langAtom, translator, type Translator } from './i18n.ts';

/** The cause of a failure on one line of the journal, not longer than the line of an error of main. */
export const causeOf = (failure: AsyncResult.Failure<never, unknown>): string =>
  Cause.pretty(failure.cause)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' | ')
    .slice(0, 800);

/** The text in the place of a failed part of the window. */
export const partFailed = <M>(h: Html.H<M>, { t }: Translator) =>
  h.div
    .class('k-failed')
    .attr('role', 'alert')
    .children(t('page.partFailed', 'This part of the window could not be drawn; the cause is in the journal.'));

/**
 * The options of a child that make it a guarded part (Effect UI: each child is a failure boundary): its text in its
 * place, and `tell` with the cause for the journal line of the parent.
 */
export const guarded = <M>(h: Html.H<M>, tr: Translator, tell: (text: string) => M) => ({
  fallback: () => partFailed(h, tr),
  onFailure: (failure: AsyncResult.Failure<never, unknown>) => tell(causeOf(failure)),
});

/** What a root shows when it fails, as `BrowserHost.mountEffect` and `TestHost.mount` take it. */
export type PageFallback = (failure: AsyncResult.Failure<never, unknown>, h: Html.H<never>) => View.Content<never>;

/**
 * The fallback of the root of a page (`BrowserHost.mountEffect`, `MountOptions.fallback`): the text in the language of
 * the page, and the line in the journal once, however often the host draws it.
 */
export const pageFallback = (page: string): Effect.Effect<PageFallback, never, Bridge | AtomRegistry.AtomRegistry> =>
  Effect.gen(function* () {
    const bridge = yield* Bridge;
    const registry = yield* AtomRegistry.AtomRegistry;
    let said = false;
    return (failure: AsyncResult.Failure<never, unknown>, h: Html.H<never>) => {
      if (!said) {
        said = true;
        bridge.log(`страница ${page} не нарисована: ${causeOf(failure)}`);
      }
      const { t } = translator(registry.get(langAtom));
      return h.div
        .class('k-failed')
        .attr('role', 'alert')
        .children(
          t('page.failed', 'This window could not be drawn. Close it and open it again; the cause is in the journal.'),
        );
    };
  });
