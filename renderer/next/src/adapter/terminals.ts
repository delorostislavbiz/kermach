// The tabs of the project window (docs/renderer-design.md §1.5, docs/renderer-inventory.md P37, P38): the first list, the
// query of the list, the attach, and the first line of the journal.
// - `term:list` with `open` is a command, sent once in the life of the page: main starts again the tabs of the file that
//   have no live terminal, so a second one would start an agent the person has ended. The list without arguments is the
//   query; the EventHub asks it again after `term:changed` (its key, with the pause of 250 ms).
// - Both tell the TermStream what they found, so output of a tab that is gone does not wait in the page for good.
// - A tab is cut to the fields the page reads. The contract names only those the baselines show, and a tab without a live
//   terminal has no `pid`, so its own schema would not fit every answer.
import { Effect, Schema } from 'effect';
import { Command, Query, UiRpc } from 'effect/ui';
import type { Session } from '../../../../contract/shapes.ts';
import { Bridge } from './bridge.ts';
import { TerminalsClient, TerminalsUi } from './clients.ts';
import { AdapterError } from './errors.ts';
import { TermStream } from './term-stream.ts';

export const Tab = Schema.Struct({
  sid: Schema.String,
  /** False: there is no terminal, and `notice` says why. */
  alive: Schema.Boolean,
  /** In the background: it has no pane until it is shown. */
  hidden: Schema.Boolean,
  /** It waits for its start; the started one comes with another sid. */
  connecting: Schema.Boolean,
  /** It did not start. */
  failed: Schema.Boolean,
  notice: Schema.String,
});
export type Tab = typeof Tab.Type;

/** What main adds to a tab without a live terminal (main/terminals/tab-view.ts `pickSaved`, `pickConnecting`). */
type Saved = { readonly connecting?: boolean; readonly failed?: boolean; readonly notice?: string };
const tabOf = (s: typeof Session.Type & Saved): Tab => ({
  sid: s.sid,
  alive: s.alive,
  hidden: !!s.hidden,
  connecting: !!s.connecting,
  failed: !!s.failed,
  notice: s.notice ?? '',
});

/** Asks the list with what is in the context of the layer. */
const list = Effect.gen(function* () {
  const client = yield* TerminalsClient;
  const stream = yield* TermStream;
  return (open?: { readonly open: true; readonly cols: number; readonly rows: number }) =>
    Effect.gen(function* () {
      const settle = stream.listing();
      // Without arguments, as the legacy page asks; the type of the client wants the options.
      const { sessions } = yield* client('term:list', open as NonNullable<typeof open>);
      settle(sessions.map((s) => s.sid));
      return sessions.map(tabOf);
    });
});

/** The first list of the window, with the size its tabs will have. */
export class Revive extends Command.Service<Revive>()('kermach/Revive', {
  args: { cols: Schema.Finite, rows: Schema.Finite },
  success: Schema.Array(Tab),
  error: AdapterError,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      list,
      (ask) =>
        ({ cols, rows }) =>
          ask({ open: true, cols, rows }),
    ),
  );
}

export class TermList extends Query.Service<TermList>()('kermach/TermList', {
  success: Schema.Array(Tab),
  error: AdapterError,
  staleTime: 'Infinity',
  reactivityKeys: () => ['term:list'],
}) {
  static readonly layer = this.toLayer(Effect.map(list, (ask) => () => ask()));
}
/** Asks the list now. */
export class TermListAgain extends Command.Service<TermListAgain>()('kermach/TermListAgain', {}) {
  static readonly layer = this.toLayer(() => TermList.invalidate());
}

/** Main sends the screen of the tab and then its output. It drops what it sent the window of this tab before. */
export class TermAttach extends UiRpc.CommandService<TermAttach>()('kermach/TermAttach', {
  group: TerminalsUi,
  client: TerminalsClient,
  tag: 'term:attach',
}) {}

/** A line of the journal, in the language of the journal. */
export class Journal extends Command.Service<Journal>()('kermach/Journal', { args: { line: Schema.String } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Bridge,
      (bridge) =>
        ({ line }) =>
          Effect.sync(() => bridge.log(line)),
    ),
  );
}
