// The close of a tab (docs/renderer-inventory.md P18), from renderer/project-page.js `closeTab` and `liveAgent`: a live
// Claude, Codex, credits or plugin agent asks first; the "Error" tab only leaves the page; any other is closed by
// `term:close` at once. The steps are in tab-act.ts.
// - The sid stays in the page's `closing` from the call until its answer: a list on its way does not bring the tab back,
//   the end of its program writes no "exited" in it, and its output is dropped (`TermQuiet`; project-page.js:1113-1115,
//   :2225, :2325, :2333). A refusal of main takes it out again and writes the words in the tab.
// - A page tab (request 16) has its own close; a plugin may refuse it.
import type { Translator } from '../shared/i18n.ts';

/** An agent by kind: a live one asks before it is closed. */
export const agentKind = (kind: string): boolean =>
  kind === 'claude' || kind === 'codex' || kind === 'credits' || kind.startsWith('agent:');

/** What the question before the close says, or null for a tab that closes without one. */
export const closeQuestion = (
  t: Translator['t'],
  tab: { readonly kind: string; readonly title: string; readonly alive: boolean },
) =>
  tab.alive && agentKind(tab.kind)
    ? {
        title: t('page.zakrytTerminal', 'Close terminal'),
        text: t('page.zakrytEscheRabotaetI', 'Close “{title}”? {v2} is still running and will stop.', {
          title: tab.title,
          v2: tab.kind === 'claude' ? 'Claude' : tab.kind === 'codex' ? 'Codex' : tab.title,
        }),
        note:
          tab.kind === 'claude'
            ? t('page.razgovorOstanetsyaVIstorii', 'The conversation stays in Claude Code history (claude --resume).')
            : '',
        ok: t('common.close', 'Close'),
        danger: true,
      }
    : null;

/** The "Error" tab exists only on the page: it is not closed in main. */
export const onlyHere = (sid: string): boolean => sid.startsWith('-');

/** Whether the close of `tab` asks first. */
export const asks = (tab: { readonly kind: string; readonly alive: boolean }): boolean =>
  tab.alive && agentKind(tab.kind);
