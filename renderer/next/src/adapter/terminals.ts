// The tabs of the project window (docs/renderer-design.md §1.5, docs/renderer-inventory.md P37, P38): the first list, the
// query of the list, the attach, and the first line of the journal.
// - `term:list` with `open` is a command, sent once in the life of the page: main starts again the tabs of the file that
//   have no live terminal, so a second one would start an agent the person has ended. The list without arguments is the
//   query; the EventHub asks it again after `term:changed` (its key, with the pause of 250 ms). The query waits while a
//   `term:create` is out, as the legacy page (`creating`): main writes a new tab into the project's file after it is
//   attached, and a list asked before that would append it by itself.
// - Both tell the TermStream what they found, so output of a tab that is gone does not wait in the page for good.
// - A tab is cut to the fields the page reads, so a change of the others draws nothing again.
import { Effect, Schema } from 'effect';
import { Command, Query, UiRpc } from 'effect/ui';
import type { KermachBridge } from '../../../../contract/bridge.ts';
import type { Session } from '../../../../contract/shapes.ts';
import { Bridge } from './bridge.ts';
import { TerminalsClient, TerminalsUi } from './clients.ts';
import { pending, whenSettled } from './call.ts';
import { AdapterError } from './errors.ts';
import { TermStream } from './term-stream.ts';

/** The last warm-up: `sent` or `skip`, the code of the reason, when (ms). */
export const WarmLast = Schema.Struct({ how: Schema.String, why: Schema.String, at: Schema.Finite });
export const Tab = Schema.Struct({
  sid: Schema.String,
  kind: Schema.String,
  title: Schema.String,
  /** The colour of the tab, as main gives it; '' none. */
  color: Schema.String,
  /** The agent started by hand in a plain terminal (t406), '' none. */
  runs: Schema.String,
  /** The name of its icon. */
  icon: Schema.String,
  /** Claude without permission questions (t851); the cache warm-up is on (t1795), and how the last one went (t2046). */
  bypass: Schema.Boolean,
  warm: Schema.Boolean,
  warmLast: Schema.NullOr(WarmLast),
  /** The window of the context of its Claude ('' — as for all) and the one it runs with now (t2081); a tab of a card. */
  ctxWin: Schema.String,
  ctxRun: Schema.String,
  card: Schema.Boolean,
  /** The code of the state, '' none. */
  state: Schema.String,
  /** When the last turn of its agent ended (ISO), for the cache countdown of the bottom line (P12, t2131); absent: none. */
  stateAt: Schema.optional(Schema.String),
  /** False: there is no terminal, and `notice` says why. */
  alive: Schema.Boolean,
  /** In the background: it has no pane until it is shown. */
  hidden: Schema.Boolean,
  /** It waits for its start; the started one comes with another sid. */
  connecting: Schema.Boolean,
  /** It did not start. */
  failed: Schema.Boolean,
  notice: Schema.String,
  /** The reason in short, where main gives one beside `notice`. */
  why: Schema.optional(Schema.String),
  /** Its agent understands images (main's `pics`): the browser sends a snapshot to it (t1474); absent: no. */
  pics: Schema.optional(Schema.Boolean),
  /** For the rule "who needs the person" (main/tab-need.ts); absent: no. */
  unseen: Schema.optional(Schema.Boolean),
  hushed: Schema.optional(Schema.Boolean),
  asks: Schema.optional(Schema.Boolean),
  /** For its row: the tool a waiting agent asks permission for, the name of a system agent, a look of its own. */
  perm: Schema.optional(Schema.String),
  agentName: Schema.optional(Schema.String),
  ownLook: Schema.optional(Schema.Boolean),
  /** The conversations of the tab's agents, as the plugins' hosts give them (`host.terminals()`); absent: none. */
  claudeSessionId: Schema.optional(Schema.String),
  codexSessionId: Schema.optional(Schema.String),
});
export type Tab = typeof Tab.Type;

/** The conversation ids a session has; none is no key, so the tabs without them stay as they were. */
export const conversations = (s: {
  readonly claudeSessionId?: string | undefined;
  readonly codexSessionId?: string | undefined;
}): { claudeSessionId?: string; codexSessionId?: string } => ({
  ...(s.claudeSessionId ? { claudeSessionId: s.claudeSessionId } : {}),
  ...(s.codexSessionId ? { codexSessionId: s.codexSessionId } : {}),
});

/** What the row of a tab reads beside the state (main/tab-need.ts, project/tab-words.ts); each only when it is so. */
const rowFacts = (
  s: typeof Session.Type,
): { unseen?: true; hushed?: true; asks?: true; perm?: string; agentName?: string; ownLook?: true } => ({
  ...(s.unseen ? { unseen: true } : {}),
  ...(s.hushed ? { hushed: true } : {}),
  ...(s.reply?.ask ? { asks: true } : {}),
  ...(s.state === 'waiting' && s.hook?.event === 'PermissionRequest' && s.hook.tool ? { perm: s.hook.tool } : {}),
  ...(s.agentName ? { agentName: s.agentName } : {}),
  ...(s.ownLook ? { ownLook: true } : {}),
});

export const tabOf = (s: typeof Session.Type): Tab => ({
  sid: s.sid,
  kind: s.kind,
  title: s.title,
  color: s.color,
  runs: s.runs ?? '',
  icon: s.icon,
  bypass: !!s.bypass,
  warm: !!s.warm,
  warmLast: s.warmLast ? { how: s.warmLast.how, why: s.warmLast.why, at: s.warmLast.at } : null,
  ctxWin: String(s.ctxWin ?? ''),
  ctxRun: String(s.ctxRun ?? ''),
  card: !!s.card,
  state: s.state || '',
  ...(s.stateAt ? { stateAt: s.stateAt } : {}),
  alive: s.alive,
  hidden: !!s.hidden,
  connecting: !!s.connecting,
  failed: !!s.failed,
  notice: s.notice ?? '',
  ...(s.why ? { why: s.why } : {}),
  ...(s.pics ? { pics: true } : {}),
  ...rowFacts(s),
  ...conversations(s),
});

/** Ends when no `term:create` is out. */
const noneMade = (bridge: KermachBridge): Effect.Effect<void> =>
  Effect.suspend(() =>
    pending(bridge, 'term:create')
      ? Effect.callback<void>((resume) => whenSettled(bridge, 'term:create', () => resume(Effect.void))).pipe(
          Effect.andThen(noneMade(bridge)),
        )
      : Effect.void,
  );

/** Asks the list with what is in the context of the layer. */
const list = Effect.gen(function* () {
  const client = yield* TerminalsClient;
  const stream = yield* TermStream;
  const bridge = yield* Bridge;
  return (open?: { readonly open: true; readonly cols: number; readonly rows: number }) =>
    Effect.gen(function* () {
      if (!open) yield* noneMade(bridge);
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

// The commands of the project window on its tabs (docs/renderer-inventory.md P17–P35). None has `invalidates`: main tells
// the window of a change of its tabs with `term:changed` (from the daemon's `updated`, `state` and `exit`,
// main/terminals/handlers.ts), and the EventHub asks the list again (as for `prefs:set`, §3.2). `term:ctxDefault` and
// `agents:named` are reads made when a dialog or a menu opens: commands, asked anew each time, as in 1.3.0.
const terminals = { group: TerminalsUi, client: TerminalsClient } as const;

/** A new tab of a kind, with the size its pane has. `opts` goes to the launch as it is; main cleans it. */
export class TermCreate extends UiRpc.CommandService<TermCreate>()('kermach/TermCreate', {
  ...terminals,
  tag: 'term:create',
}) {}
/** Ends the tab: its terminal, and its line in the file. */
export class TermClose extends UiRpc.CommandService<TermClose>()('kermach/TermClose', {
  ...terminals,
  tag: 'term:close',
}) {}
/** The order of the tabs; `changed` is false when it was that already. */
export class TermReorder extends UiRpc.CommandService<TermReorder>()('kermach/TermReorder', {
  ...terminals,
  tag: 'term:reorder',
}) {}
/** Puts the tab in the background: it keeps its terminal, the window has no pane for it. */
export class TermHide extends UiRpc.CommandService<TermHide>()('kermach/TermHide', {
  ...terminals,
  tag: 'term:hide',
}) {}
/** Brings a tab back from the background. */
export class TermUnhide extends UiRpc.CommandService<TermUnhide>()('kermach/TermUnhide', {
  ...terminals,
  tag: 'term:unhide',
}) {}
/** Changes fields of the tab (its title, colour, icon): main answers with the fields it took. */
export class TermUpdate extends UiRpc.CommandService<TermUpdate>()('kermach/TermUpdate', {
  ...terminals,
  tag: 'term:update',
}) {}
/** The person has looked at the tab: its "new" mark goes. Sent without an answer. */
export class TermSeen extends UiRpc.CommandService<TermSeen>()('kermach/TermSeen', {
  ...terminals,
  tag: 'term:seen',
}) {}
/** Keeps the agent of the tab awake, or lets it sleep again. */
export class TermWarm extends UiRpc.CommandService<TermWarm>()('kermach/TermWarm', {
  ...terminals,
  tag: 'term:warm',
}) {}
/** The window of the context of the tab's Claude ('' — as for all); the answer has the one the running tab started with. */
export class TermCtxWin extends UiRpc.CommandService<TermCtxWin>()('kermach/TermCtxWin', {
  ...terminals,
  tag: 'term:ctxWin',
}) {}
/** The window of the context in Claude's own settings, '' when there is none. Asked each time the dialog opens. */
export class TermCtxDefault extends UiRpc.CommandService<TermCtxDefault>()('kermach/TermCtxDefault', {
  ...terminals,
  tag: 'term:ctxDefault',
}) {}
/** Starts the tab's program again, with the size its pane has. */
export class TermRestart extends UiRpc.CommandService<TermRestart>()('kermach/TermRestart', {
  ...terminals,
  tag: 'term:restart',
}) {}
/** The person's named agents, for the plus menu: asked each time it opens, as in 1.3.0. */
export class AgentsNamed extends UiRpc.CommandService<AgentsNamed>()('kermach/AgentsNamed', {
  ...terminals,
  tag: 'agents:named',
}) {}
