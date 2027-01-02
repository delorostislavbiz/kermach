// The tabs in the background (docs/renderer-inventory.md P23, the menu row N5). They stand in the list on the left
// (tab-list.ts), in "In background" or, when one needs the person, in "Waiting for you". A click on the row sends `term:unhide`;
// main answers with `term:show` and the list, and the tab comes back at its place in the order. A refusal is a line of the
// journal, as the legacy one. "Hide to background" is the menu of a tab (tab-menu.ts, tab-act.ts); what the CLI sees of
// them is cli.ts. The button "in background: N" with its list went with 1.5.0: no theme showed it.
import { Command } from 'effect/ui';
import { TermUnhide } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';

const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || error.message || String(error);

/** `term:unhide` for a tab: '' when main showed it, else the words of its refusal. */
export const unhide = <M>(sid: string, then: (text: string) => M) =>
  TermUnhide.make({ sid }).pipe(
    Command.match({
      onSuccess: () => then(''),
      onFailure: (error) => then(textOf(error)),
    }),
  );

/** The journal line of a refusal, with the legacy words (:2190). */
export const unhideRefused = (sid: string, text: string): string => `вкладка ${sid} из «В фоне» не показана: ${text}`;
