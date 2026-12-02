// Domain (plan 7.3): a hook event goes to its tab. Ported from `onHook`, `setState`, `newClaudeId`, `newCodexId` of
// daemon/daemon.js; Russian comments and ticket numbers kept.
// NOT PORTED YET (each needs a part of the daemon that is not here): the status line as a wake signal for sleep (t1751),
// the warm turn (t1826, t2029), states by the window title and OSC 9 (so `twice` and `loud` of setState), the Codex
// rollout fallback (t777), the transcript path for the Claude version (t2046).
import { CMD_SECRETS_MAX, cmdSecretValues, permOf, talkOf } from '../core/hook-talk.ts';
import type { LogFn } from '../infra/Log.ts';
import type { Session } from './Session.ts';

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
// Сколько после хука не верить заголовку (поздний кадр спиннера).
const SETTLE_MS = 1500;

export interface HookCtx {
  readonly sessions: ReadonlyMap<string, Session>;
  readonly log: LogFn;
  readonly broadcast: (msg: unknown) => void;
  readonly saveSessions: () => void;
  readonly shuttingDown: () => boolean;
}

/** Состояние вкладки от хука. Хук — событие самого агента: рассылаем, даже если состояние уже стоит; «работает» не повторяем. */
export function setState(ctx: HookCtx, s: Session, state: string, by: string): void {
  const told = by === 'hook' && state !== 'working';
  if (!s.agent || (state === s.state && !told)) return;
  const now = Date.now();
  ctx.log(`терминал ${s.sid}: состояние ${s.state || 'нет'} → ${state} (${by})`);
  s.state = state;
  s.stateBy = by;
  s.stateAt = new Date(now).toISOString();
  if (state === 'done') s.unseen = true;
  else if (state === 'working') s.unseen = false;
  ctx.broadcast({ ev: 'state', sid: s.sid, state, by, at: s.stateAt, unseen: s.unseen });
}

function newId(
  ctx: HookCtx,
  s: Session,
  key: 'claudeSessionId' | 'codexSessionId',
  sessionId: string,
  why: string,
): void {
  const meta = s.desc.meta || {};
  ctx.log(
    `вкладка ${s.sid}: разговор ${key === 'claudeSessionId' ? 'Claude' : 'Codex'} ${meta[key] || 'нет'} → ${sessionId} (${why})`,
  );
  s.desc.meta = { ...meta, [key]: sessionId };
  if (key === 'claudeSessionId') s.claudeIdAt = Date.now();
  if (!ctx.shuttingDown()) ctx.saveSessions();
  ctx.broadcast({ ev: 'updated', session: s.info() });
}

/**
 * Событие хука — к его вкладке.
 * Ключ вкладки главнее session_id: он из окружения процесса и не меняется, а session_id Claude меняет на /clear.
 * Ключ есть, а вкладки нет — событие отбрасывается: процесс закрытой вкладки не должен зажигать чужую.
 * Ключа нет (Claude не подставил переменную) — вкладка по session_id, как до ключей.
 */
export function onHook(ctx: HookCtx, source: string, e: any, tabKey: string): void {
  const { log } = ctx;
  const event = String(e.hook_event_name || '');
  const sessionId = String(e.session_id || '');
  const bySession = sessionId
    ? [...ctx.sessions.values()].find((x) => x.desc.meta && x.desc.meta.claudeSessionId === sessionId)
    : undefined;
  let s = bySession;
  // Не номер терминала (например, «$KERMACH_TAB_KEY», если Claude переменную не подставил) — как без ключа.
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
  const meta = s.desc.meta || {};
  // SessionStart Codex (t777) — только номер разговора: состояние вкладки не меняет.
  if (source === 'codex') {
    if (meta.kind !== 'codex') return;
    if (event === 'SessionStart') {
      if (UUID.test(sessionId) && meta.codexSessionId !== sessionId)
        newId(ctx, s, 'codexSessionId', sessionId, `SessionStart ${String(e.source || '')}`.trim());
      return;
    }
    // Чужой номер во время хода — вложенный codex с ключом вкладки (t1210).
    if (meta.codexSessionId && sessionId && meta.codexSessionId !== sessionId && s.state === 'working') {
      return log(
        `приёмник: codex ${event} — чужой номер разговора ${sessionId}, у вкладки ${s.sid} ${meta.codexSessionId}, состояние working; отброшено`,
      );
    }
  }
  // Строка состояния — не событие: она обновляется много раз за ответ. Ни s.hook, ни рассылки hook, если номер тот же.
  if (event === STATUS_EVENT) {
    // Запущена раньше прошлой смены номера — это строка прежнего разговора, пришедшая с опозданием.
    const startedAt = Number(e.startedAt) || 0;
    if (
      source !== 'claude' ||
      meta.kind !== 'claude' ||
      !UUID.test(sessionId) ||
      meta.claudeSessionId === sessionId ||
      startedAt < s.claudeIdAt
    )
      return;
    // Вложенный claude вкладки зовёт строку состояния с тем же ключом (t1067): другой номер во время ответа — чужой.
    if (meta.claudeSessionId && s.state === 'working') return;
    const had = !!meta.claudeSessionId;
    newId(ctx, s, 'claudeSessionId', sessionId, 'строка состояния');
    // Номер сменился (/clear) — Claude ждёт вопроса, прежнее состояние уже неправда.
    if (had) {
      s.settleUntil = Date.now() + SETTLE_MS;
      setState(ctx, s, 'done', 'clear');
    }
    return;
  }
  // Ключ вкладки наследуют все её процессы (t1056): другой номер во время ответа или с agent_id — чужое событие целиком.
  if (
    source === 'claude' &&
    meta.kind === 'claude' &&
    meta.claudeSessionId &&
    sessionId &&
    meta.claudeSessionId !== sessionId &&
    (s.state === 'working' || e.agent_id)
  ) {
    return log(
      `приёмник: claude ${event} — чужой номер разговора ${sessionId}${e.agent_id ? ` (agent_id ${e.agent_id})` : ''}, у вкладки ${s.sid} ${meta.claudeSessionId}, состояние ${s.state || 'нет'}; отброшено`,
    );
  }
  if (source === 'claude' && meta.kind === 'claude' && UUID.test(sessionId) && meta.claudeSessionId !== sessionId)
    newId(ctx, s, 'claudeSessionId', sessionId, event);
  // Notification «permission_prompt» приходит через ~6 с после PermissionRequest (t1483): что просят (tool, what) остаётся.
  const same = event === 'Notification' && s.state === 'waiting' && s.hook && s.hook.event === 'PermissionRequest';
  // Команда вкладки (t1853): человека — prompt, агента — команда в запросе разрешения. Скрытое в ней запоминается для ответа.
  const cmd =
    event === 'UserPromptSubmit'
      ? e.prompt
      : event === 'PermissionRequest' && e.tool_input && typeof e.tool_input === 'object'
        ? e.tool_input.command
        : null;
  if (typeof cmd === 'string')
    for (const v of cmdSecretValues(cmd)) {
      s.cmdSecrets.delete(v);
      s.cmdSecrets.add(v);
      if (s.cmdSecrets.size > CMD_SECRETS_MAX) s.cmdSecrets.delete(s.cmdSecrets.values().next().value as string);
    }
  // Память раньше permOf (t1898): токен из этой же команды или прошлой просьбы скрыт.
  const hook = same
    ? (s.hook as Record<string, any>)
    : { event, at: new Date().toISOString(), sessionId, source, ...permOf(event, e, s.cmdSecrets) };
  s.hook = hook;
  const said = talkOf(event, e, s.cmdSecrets);
  if (said) s[said.key] = { text: said.text, at: hook.at, ...(said.ask ? { ask: said.ask } : {}) };
  ctx.broadcast({ ev: 'hook', sid: s.sid, hook, ...(said ? { [said.key]: s[said.key] } : {}) });
  const state =
    event === 'Notification'
      ? NOTIFY_WAIT.includes(String(e.notification_type || ''))
        ? 'waiting'
        : ''
      : HOOK_STATE[event];
  if (state) {
    s.settleUntil = state === 'working' ? 0 : Date.now() + SETTLE_MS;
    setState(ctx, s, state, 'hook');
  }
}
