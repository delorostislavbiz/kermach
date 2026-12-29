// The tabs in the background (docs/renderer-inventory.md P23, the menu row N5), from renderer/project-page.js `paintBg`
// (:1937-1980): the button "in background: N" after "Layout" and its list with "show" for each tab.
// - The button is hidden while no tab is in the background. Its class `ask` says one of them waits for a reply or stopped;
//   `open`, that its list is open. It stands right after #layoutBtn; the list is the last element of the page, as the
//   legacy `document.body.append(bgList)`, and is placed under the button.
// - A row of the list: the name, the word of the state (waiting, stopped) and "show". "show" closes the list and sends
//   `term:unhide`; main answers with `term:show` and the list, and the tab comes back at its place in the order. A refusal
//   is a line of the journal, as the legacy one.
// - A press of the mouse outside the list and its button closes the list; so does the last tab coming back.
// The group "In background" of the list on the left is tab-list.ts; its click sends the same (`unhide`). Whether the list
// is open is the model of the root (frame.ts). "Hide to background" is the menu of a tab (tab-menu.ts, tab-act.ts).
// What the CLI sees of them is cli.ts.
import { type Cause, Effect, Queue, Schema, Stream } from 'effect';
import { Command, Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { needOf } from '../../../../main/tab-need.ts';
import { TermUnhide } from '../adapter/terminals.ts';
import { errorText } from '../shared/error-text.ts';
import type { Translator } from '../shared/i18n.ts';
import { TESTID } from '../shared/testids.ts';
import type { Bg } from './tabs.ts';

/** The word of the state of a tab in the background, '' none (project-page.js `bgWord`). */
export const bgWord = ({ t }: Translator, state: string): string =>
  state === 'waiting'
    ? t('page.bgWaiting', 'waiting for reply')
    : state === 'error'
      ? t('page.bgError', 'stopped')
      : '';

const textOf = (error: Parameters<typeof errorText>[0]): string => errorText(error) || error.message || String(error);

/** `term:unhide` for a tab: '' when main showed it, else the words of its refusal. */
export const unhide = <M>(sid: string, then: (text: string) => M) =>
  TermUnhide.make({ sid }).pipe(
    Command.match({
      onSuccess: () => then(''),
      onFailure: (error) => then(textOf(error)),
    }),
  );

/** The journal line of a refusal: `from` says which "show" it was, with the legacy words of each (:1973, :2190). */
export const unhideRefused = (sid: string, from: 'list' | 'group', text: string): string =>
  `вкладка ${sid} из «${from === 'list' ? 'в фоне' : 'В фоне'}» не показана: ${text}`;

/**
 * The place of the list under its button, as the legacy `paintBg`, when it opens and when its rows change; and what closes
 * it: a press of the mouse outside the two, or no tab left in the background while it is open. It tells 'close'.
 */
export const BgOutside = Mount.makeStream(
  'BgOutside',
  { args: { open: Schema.Boolean, n: Schema.Finite } },
  (list: HTMLElement, first, changes) =>
    Stream.callback<'close'>((queue: Queue.Queue<'close', Cause.Done>) =>
      Effect.gen(function* () {
        const signal = yield* Effect.abortSignal;
        const doc = list.ownerDocument;
        const button = (): HTMLElement | null => doc.getElementById('bgBtn');
        const place = (): void => {
          const from = button();
          if (!from) return;
          const r = from.getBoundingClientRect();
          list.style.top = `${Math.round(r.bottom + 4)}px`;
          list.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - list.offsetWidth - 8)))}px`;
        };
        let { open } = first;
        doc.addEventListener(
          'mousedown',
          (ev) => {
            const target = ev.target as Node;
            if (!open || list.contains(target) || button()?.contains(target)) return;
            Queue.offerUnsafe(queue, 'close');
          },
          { capture: true, signal },
        );
        const seen = (args: { readonly open: boolean; readonly n: number }): void => {
          ({ open } = args);
          if (open && !args.n) Queue.offerUnsafe(queue, 'close');
          else if (open) place();
        };
        seen(first);
        yield* changes.pipe(
          Stream.runForEach((args) => Effect.sync(() => seen(args))),
          Effect.forkScoped,
        );
      }),
    ),
);

export type BgProps = {
  readonly tr: Translator;
  /** The live tabs in the background, in the order of the list of main. */
  readonly rows: readonly Bg[];
  /** The list is open. */
  readonly open: boolean;
};

/** #bgBtn, after #layoutBtn. */
export const bgButton = <M>(h: Html.H<M>, { tr, rows, open, press }: BgProps & { readonly press: M }) => {
  const { t } = tr;
  return h.div
    .id('bgBtn')
    .attr('data-testid', TESTID.projectBg)
    .class(rows.some((x) => needOf(x) === 'you') && 'ask', open && rows.length > 0 && 'open')
    .attr('title', t('page.bgTitle', 'Hidden tabs: agents working in the background'))
    .attrs(rows.length ? {} : { hidden: '' })
    .on('click', press)
    .children(t('page.bgCount', 'in background: {n}', { n: rows.length }));
};

/** #bgList, the last element of the page. */
export const bgList = <M>(
  h: Html.H<M>,
  { tr, rows, open, show, close }: BgProps & { readonly show: (sid: string) => M; readonly close: M },
) => {
  const shown = open && rows.length > 0;
  return h.div
    .id('bgList')
    .attrs(shown ? {} : { hidden: '' })
    .onMount(BgOutside({ open, n: rows.length }).pipe(Mount.map(() => close)))
    .children(
      ...(shown
        ? rows.map((x) => {
            const word = bgWord(tr, x.state);
            return h.div
              .key(x.sid)
              .class('item')
              .children(
                h.span.class('n').children(x.title),
                ...(word ? [h.span.class('st').children(word)] : []),
                h.button
                  .attrs({ 'data-sid': x.sid, 'data-testid': TESTID.projectBgItem })
                  .on('click', show(x.sid))
                  .children(tr.t('page.bgShow', 'show')),
              );
          })
        : []),
    );
};
