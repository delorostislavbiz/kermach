// Pure core (plan 03 S7, step 5.3): what a hook event does to the tab it belongs to. Ported from `onHook` and `newId`
// of domain/hooks.ts (ticket numbers kept). No clock, no log, no sockets, no files: the two times
// come in, the tail of the transcript is read by the caller, and what has to be done comes out as ONE ordered list of
// actions. `updated` carries the tab as it is in the MIDDLE of the event — the number of the conversation is new, the
// hook and the state are still the former ones — so the info of the tab is computed here, at that point, and the
// action holds the finished frame.
// Which tab an event belongs to is not a rule of a tab: it stays in domain/hooks.ts.
// Tests: test/domain/hooks.test.mts (through the whole daemon), test/unit/core/hook-step.test.mts.
import { broadcast, logLine, persist, type Command } from './commands.ts';
import { setState, type AgentModel } from './agent-state.ts';
import type { HookBody } from './hook-body.ts';
import { CMD_SECRETS_MAX, cmdSecretValues, permOf, talkOf } from './hook-talk.ts';
import { SETTLE_MS } from './state-rules.ts';
import { tabInfo, type TabView } from './tab-info.ts';
import type { Tab } from './tab.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A Notification of these types means "waiting for an answer".
const NOTIFY_WAIT = ['elicitation_dialog', 'permission_prompt'];
const HOOK_STATE: Record<string, string> = {
  UserPromptSubmit: 'working',
  PermissionRequest: 'waiting',
  Stop: 'done',
  StopFailure: 'error',
};
const STATUS_EVENT = 'StatusLine';

/** What the rules of hooks read in a tab: what the windows are told about it, the agent state, and four fields of their own. */
export interface HookTab extends TabView, AgentModel {
  readonly hook: Record<string, any> | null;
  /** When Claude last drew its status line, by the time of the daemon. */
  readonly statusAt: number;
  /** When the number of the Claude conversation was last changed, by the SYSTEM clock. */
  readonly claudeIdAt: number;
  /** The transcript of the conversation (the version of Claude is read from it). */
  readonly transcript: string;
  /** Values hidden in the commands of this tab (t1853), the oldest first. */
  readonly cmdSecrets: ReadonlySet<string>;
}

export interface HookTimes {
  /** The time of the turn of the dispatcher. */
  readonly now: number;
  /**
   * The system clock. Only `claudeIdAt` takes it: it is compared with the start time Claude itself reports in its
   * status line.
   */
  readonly wall: number;
}

export interface HookStep {
  /** The fields of the tab that change (never `desc`: see `meta`). */
  readonly patch: Partial<Omit<Tab, 'desc'>>;
  /** The new `meta` of the description of the tab; undefined — it does not change. */
  readonly meta: Record<string, any> | undefined;
  readonly actions: readonly Command[];
}

/**
 * A hook event in the tab it belongs to.
 * `reply` is the tail of the conversation log, if it had to be read (Stop without last_assistant_message); the caller reads it.
 */
export function hookStep(tab: HookTab, source: string, e: HookBody, at: HookTimes, reply?: string): HookStep {
  let t = tab;
  const patch: Record<string, unknown> = {};
  const actions: Command[] = [];
  const put = (p: Partial<HookTab>): void => {
    t = { ...t, ...p };
    Object.assign(patch, p);
  };
  const done = (): HookStep => {
    const { desc: _desc, ...rest } = patch;
    return { patch: rest, meta: t.desc === tab.desc ? undefined : t.desc.meta, actions };
  };
  const newId = (key: 'claudeSessionId' | 'codexSessionId', sessionId: string, why: string): void => {
    const was = t.desc.meta || {};
    actions.push(
      logLine(
        `вкладка ${t.sid}: разговор ${key === 'claudeSessionId' ? 'Claude' : 'Codex'} ${was[key] || 'нет'} → ${sessionId} (${why})`,
      ),
    );
    put({
      desc: { ...t.desc, meta: { ...was, [key]: sessionId } },
      // On the system clock: it is compared with the start time that Claude itself reports in its status line.
      ...(key === 'claudeSessionId' ? { claudeIdAt: at.wall } : {}),
    });
    actions.push(persist(), broadcast({ ev: 'updated', session: tabInfo(t) }));
  };
  const state = (to: string, by: string): void => {
    const step = setState(t, to, by, at.now);
    put(step.patch);
    actions.push(...step.actions);
  };

  const event = String(e.hook_event_name || '');
  const sessionId = String(e.session_id || '');
  const meta = t.desc.meta || {};
  // The Codex SessionStart (t777) carries only the conversation number: it does not change the state of the tab.
  if (source === 'codex') {
    if (meta.kind !== 'codex') return done();
    if (event === 'SessionStart') {
      if (UUID.test(sessionId) && meta.codexSessionId !== sessionId)
        newId('codexSessionId', sessionId, `SessionStart ${String(e.source || '')}`.trim());
      return done();
    }
    // A foreign number during a turn is a nested codex that holds the key of the tab (t1210).
    if (meta.codexSessionId && sessionId && meta.codexSessionId !== sessionId && t.state === 'working') {
      actions.push(
        logLine(
          `приёмник: codex ${event} — чужой номер разговора ${sessionId}, у вкладки ${t.sid} ${meta.codexSessionId}, состояние working; отброшено`,
        ),
      );
      return done();
    }
  }
  // The status line is not an event: it is redrawn many times per answer. No s.hook and no hook broadcast unless the number
  // changed.
  if (event === STATUS_EVENT) {
    // A claude that woke up has drawn its input box (t1751): the status line releases the input that was held back for it.
    if (source === 'claude') put({ statusAt: at.now });
    // Started before the last change of the number — this is a late status line of the previous conversation.
    const startedAt = Number(e.startedAt) || 0;
    if (
      source !== 'claude' ||
      meta.kind !== 'claude' ||
      !UUID.test(sessionId) ||
      meta.claudeSessionId === sessionId ||
      startedAt < t.claudeIdAt
    )
      return done();
    // A claude nested in the tab calls the status line with the same key (t1067): another number during an answer is foreign.
    if (meta.claudeSessionId && t.state === 'working') return done();
    const had = !!meta.claudeSessionId;
    newId('claudeSessionId', sessionId, 'строка состояния');
    // The number changed (/clear) — Claude waits for a question, the former state is no longer true.
    if (had) {
      put({ settleUntil: at.now + SETTLE_MS });
      state('done', 'clear');
    }
    return done();
  }
  // All processes of a tab inherit its key (t1056): another number during an answer, or an event with agent_id, is a foreign event.
  if (
    source === 'claude' &&
    meta.kind === 'claude' &&
    meta.claudeSessionId &&
    sessionId &&
    meta.claudeSessionId !== sessionId &&
    (t.state === 'working' || e.agent_id)
  ) {
    actions.push(
      logLine(
        `приёмник: claude ${event} — чужой номер разговора ${sessionId}${e.agent_id ? ` (agent_id ${e.agent_id})` : ''}, у вкладки ${t.sid} ${meta.claudeSessionId}, состояние ${t.state || 'нет'}; отброшено`,
      ),
    );
    return done();
  }
  if (source === 'claude' && meta.kind === 'claude' && UUID.test(sessionId) && meta.claudeSessionId !== sessionId)
    newId('claudeSessionId', sessionId, event);
  // The conversation log — the version of Claude is learned from it (t2046).
  if (source === 'claude' && typeof e.transcript_path === 'string') put({ transcript: e.transcript_path });
  // A warm-up turn (t1826): the command and the "ok" answer are not a conversation of the person. hook, prompt and reply are not touched or broadcast.
  // Stop clears warmTurn in setState.
  if (t.warmTurn && (event === 'UserPromptSubmit' || event === 'Stop')) {
    // A late spinner frame after Stop (t1841, d813): without settleUntil it would bring back "working" by the title.
    if (event === 'Stop') {
      put({ settleUntil: at.now + SETTLE_MS });
      state('done', 'hook');
    }
    return done();
  }
  // The Notification "permission_prompt" comes ~6 s after PermissionRequest (t1483): what is asked for (tool, what) stays.
  const same = event === 'Notification' && t.state === 'waiting' && t.hook && t.hook.event === 'PermissionRequest';
  // A command of the tab (t1853): of the person — the prompt, of the agent — the command in a permission request. What is hidden in it is remembered.
  const cmd =
    event === 'UserPromptSubmit'
      ? e.prompt
      : event === 'PermissionRequest' && e.tool_input && typeof e.tool_input === 'object'
        ? (e.tool_input as { command?: unknown }).command
        : null;
  // A copy: the set of the tab is not touched, the order "the oldest first" is kept by delete + add.
  const secrets = new Set(t.cmdSecrets);
  if (typeof cmd === 'string') {
    const values = cmdSecretValues(cmd);
    for (const v of values) {
      secrets.delete(v);
      secrets.add(v);
      if (secrets.size > CMD_SECRETS_MAX) secrets.delete(secrets.values().next().value as string);
    }
    if (values.length) put({ cmdSecrets: secrets });
  }
  // The memory is updated before permOf (t1898): a token from this same command or from an earlier request is hidden.
  const hook = same
    ? (t.hook as Record<string, any>)
    : { event, at: new Date(at.now).toISOString(), sessionId, source, ...permOf(event, e, secrets) };
  put({ hook });
  const said = talkOf(event, e, secrets, reply);
  const words = said ? { text: said.text, at: hook.at, ...(said.ask ? { ask: said.ask } : {}) } : null;
  if (said && words) put({ [said.key]: words });
  actions.push(broadcast({ ev: 'hook', sid: t.sid, hook, ...(said ? { [said.key]: words } : {}) }));
  const to =
    event === 'Notification'
      ? NOTIFY_WAIT.includes(String(e.notification_type || ''))
        ? 'waiting'
        : ''
      : HOOK_STATE[event];
  if (to) {
    put({ settleUntil: to === 'working' ? 0 : at.now + SETTLE_MS });
    state(to, 'hook');
  }
  return done();
}
