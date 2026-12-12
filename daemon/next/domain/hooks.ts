// Domain (plan 7.3): a hook event goes to its tab. Ported from `onHook` of daemon/daemon.js; Russian comments and
// ticket numbers kept. Here only the choice of the tab; what the event does to the tab is the pure
// core/hook-step.ts, in `update` (core/update.ts). The Codex rollout fallback (t777) is core/codex-rollout.ts.
import { isHookBodyError, readHookBody } from '../core/hook-body.ts';
import { lastReply } from '../core/hook-talk.ts';
import type { LogFn } from '../infra/Log.ts';
import type { TabFilesApi } from '../infra/TabFiles.ts';
import type { TabHandle } from './Tab.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface HookCtx {
  readonly sessions: ReadonlyMap<string, TabHandle>;
  readonly log: LogFn;
  readonly files: Pick<TabFilesApi, 'transcriptTail'>;
}

/**
 * A hook event goes to its tab.
 * The key of the tab outweighs session_id: it comes from the environment of the process and does not change, while Claude changes session_id on /clear.
 * If there is a key but no such tab, the event is dropped: a process of a closed tab must not light up someone else's tab.
 * If there is no key (Claude did not substitute the variable), the tab is found by session_id, as before the keys.
 */
export function onHook(ctx: HookCtx, source: string, raw: unknown, tabKey: string): void {
  const { log } = ctx;
  // The edge (plan 03 S8): the body is read once, here, by its Schema (core/hook-body.ts).
  const e = readHookBody(raw);
  if (isHookBodyError(e)) return log(`приёмник: ${source} — тело хука не объект (null), отброшено`);
  const event = String(e.hook_event_name || '');
  const sessionId = String(e.session_id || '');
  const bySession = sessionId
    ? [...ctx.sessions.values()].find((x) => x.tab.desc.meta && x.tab.desc.meta.claudeSessionId === sessionId)
    : undefined;
  let s = bySession;
  // Not a terminal number (for example the literal "$KERMACH_TAB_KEY" when Claude did not substitute the variable) — treat it as no key.
  if (UUID.test(tabKey)) {
    s = ctx.sessions.get(tabKey);
    if (!s)
      return log(
        `приёмник: ${source} ${event} от вкладки ${tabKey}, которой нет, — отброшено; session_id ${sessionId || 'нет'}`,
      );
    if (bySession && bySession !== s)
      log(
        `приёмник: ${source} ${event} — session_id ${sessionId} у вкладки ${bySession.sid}, ключ у ${s.sid}; верю ключу`,
      );
  }
  if (!s) return log(`приёмник: ${source} ${event} без вкладки, session_id ${sessionId || 'нет'}`);
  // The tail of the transcript is read here: the rules of the tab are pure (core/hook-step.ts).
  const reply =
    event === 'Stop' && !e.last_assistant_message ? lastReply(ctx.files.transcriptTail(e.transcript_path)) : undefined;
  s.send({ _tag: 'Hook', source, e, reply });
}
