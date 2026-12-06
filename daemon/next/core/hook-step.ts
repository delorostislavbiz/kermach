// Pure core (plan 03 S7, step 5.3): what a hook event does to the tab it belongs to. Ported from `onHook` and `newId`
// of domain/hooks.ts (Russian comments and ticket numbers kept). No clock, no log, no sockets, no files: the two times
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
// Notification с этими типами — «ждёт ответа».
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
 * Событие хука во вкладке, которой оно принадлежит.
 * `reply` — хвост журнала разговора, если его пришлось читать (Stop без last_assistant_message); читает вызывающий.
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
  // SessionStart Codex (t777) — только номер разговора: состояние вкладки не меняет.
  if (source === 'codex') {
    if (meta.kind !== 'codex') return done();
    if (event === 'SessionStart') {
      if (UUID.test(sessionId) && meta.codexSessionId !== sessionId)
        newId('codexSessionId', sessionId, `SessionStart ${String(e.source || '')}`.trim());
      return done();
    }
    // Чужой номер во время хода — вложенный codex с ключом вкладки (t1210).
    if (meta.codexSessionId && sessionId && meta.codexSessionId !== sessionId && t.state === 'working') {
      actions.push(
        logLine(
          `приёмник: codex ${event} — чужой номер разговора ${sessionId}, у вкладки ${t.sid} ${meta.codexSessionId}, состояние working; отброшено`,
        ),
      );
      return done();
    }
  }
  // Строка состояния — не событие: она обновляется много раз за ответ. Ни s.hook, ни рассылки hook, если номер не
  // сменился.
  if (event === STATUS_EVENT) {
    // Проснувшийся claude нарисовал поле (t1751): по строке состояния ему отдаётся придержанный ввод.
    if (source === 'claude') put({ statusAt: at.now });
    // Запущена раньше прошлой смены номера — это строка прежнего разговора, пришедшая с опозданием.
    const startedAt = Number(e.startedAt) || 0;
    if (
      source !== 'claude' ||
      meta.kind !== 'claude' ||
      !UUID.test(sessionId) ||
      meta.claudeSessionId === sessionId ||
      startedAt < t.claudeIdAt
    )
      return done();
    // Вложенный claude вкладки зовёт строку состояния с тем же ключом (t1067): другой номер во время ответа — чужой.
    if (meta.claudeSessionId && t.state === 'working') return done();
    const had = !!meta.claudeSessionId;
    newId('claudeSessionId', sessionId, 'строка состояния');
    // Номер сменился (/clear) — Claude ждёт вопроса, прежнее состояние уже неправда.
    if (had) {
      put({ settleUntil: at.now + SETTLE_MS });
      state('done', 'clear');
    }
    return done();
  }
  // Ключ вкладки наследуют все её процессы (t1056): другой номер во время ответа или с agent_id — чужое событие.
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
  // Журнал разговора — по нему узнаётся версия Claude (t2046).
  if (source === 'claude' && typeof e.transcript_path === 'string') put({ transcript: e.transcript_path });
  // Ход прогрева (t1826): команда и ответ «ок» — не разговор человека. hook, prompt, reply не трогаем и не рассылаем.
  // Stop снимает warmTurn в setState.
  if (t.warmTurn && (event === 'UserPromptSubmit' || event === 'Stop')) {
    // Поздний кадр спиннера после Stop (t1841, d813): без settleUntil он вернул бы «работает» по заголовку.
    if (event === 'Stop') {
      put({ settleUntil: at.now + SETTLE_MS });
      state('done', 'hook');
    }
    return done();
  }
  // Notification «permission_prompt» приходит через ~6 с после PermissionRequest (t1483): что просят (tool, what) остаётся.
  const same = event === 'Notification' && t.state === 'waiting' && t.hook && t.hook.event === 'PermissionRequest';
  // Команда вкладки (t1853): человека — prompt, агента — команда в запросе разрешения. Скрытое в ней запоминается.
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
  // Память раньше permOf (t1898): токен из этой же команды или прошлой просьбы скрыт.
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
