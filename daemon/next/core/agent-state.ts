// Pure core (plan 7.1): the reducer of the agent state of a tab. Ported from `setState` and `titleState` of the Session
// class in daemon/daemon.js (Russian comments and ticket numbers kept). No clock, no log, no sockets: the time comes in as
// `now`, what has to be logged and told to windows comes out as data. Unit tests: test/unit/core/agent-state.test.mts.
import {
  CLAUDE_IDLE,
  CLAUDE_WORK,
  CODEX_ASK_TITLE,
  CODEX_WORK,
  LOUD_WORK_MS,
  SETTLE_MS,
  TITLE_RULES,
} from './state-rules.ts';
import { broadcast, logLine, type TabAction } from './actions.ts';

/** Ход прогрева кеша (t1826): hand — claude запущен руками, хуков нет (t2029); busy — спиннер этого хода уже был. */
export interface WarmTurn {
  readonly at: number;
  readonly hand?: boolean;
  readonly busy?: boolean;
}

/** То из вкладки, что читает и меняет смена состояния. */
export interface AgentModel {
  readonly sid: string;
  /** Агент вкладки сейчас ('codex', 'claude', …). */
  readonly agent: string;
  /** Агент, по которому считается состояние; '' — состояний у вкладки нет. */
  readonly stateAgent: string;
  readonly state: string;
  /** Кто поставил состояние: hook, osc9, title, input, busy, exit… */
  readonly stateBy: string;
  readonly stateAt: string;
  readonly unseen: boolean;
  /** Когда началось «работает», мс. */
  readonly workingAt: number;
  readonly busySeen: boolean;
  readonly busyOn: number;
  readonly busyOff: number;
  /** До этого времени заголовок не ставит «работает» (перерисовка после конца хода). */
  readonly settleUntil: number;
  readonly warmTurn: WarmTurn | null;
}

export interface StateEvent {
  readonly ev: 'state';
  readonly sid: string;
  readonly state: string;
  readonly by: string;
  readonly at: string;
  readonly unseen: boolean;
  readonly loud?: true;
}

/** What a rule of the agent state decided: the fields of the tab that change, and what to do, in order. */
export interface StateStep {
  /** Поля вкладки, которые меняются. */
  readonly patch: Partial<AgentModel>;
  /** Строки журнала и событие окнам — одним списком, в том порядке, в каком их надо исполнить. */
  readonly actions: readonly TabAction[];
}

/** The log lines of a step, in order (for tests and for reading a step). */
export const stepLogs = (s: StateStep): string[] => s.actions.flatMap((a) => (a._tag === 'Log' ? [a.line] : []));
/** The event of a step for the windows; null — nothing for them. */
export const stepEvent = (s: StateStep): StateEvent | null => {
  const a = s.actions.find((x) => x._tag === 'Broadcast');
  return a && a._tag === 'Broadcast' ? (a.msg as StateEvent) : null;
};

/** The decision as the legacy code made it: log lines first, then the event. */
interface Decision {
  readonly patch: Partial<AgentModel>;
  readonly logs: readonly string[];
  readonly event: StateEvent | null;
}
const toStep = (d: Decision): StateStep => ({
  patch: d.patch,
  actions: [...d.logs.map(logLine), ...(d.event ? [broadcast(d.event)] : [])],
});

const NONE: Decision = { patch: {}, logs: [], event: null };

/** Сменить состояние агента: что поменять во вкладке, что записать в журнал, что сказать окнам. */
export const setState = (m: AgentModel, state: string, by: string, now: number): StateStep =>
  toStep(decide(m, state, by, now));

/**
 * Окно узнало агента в простом терминале или его выход (t1858). Принимаются агенты, у которых по заголовку видны и
 * «работает», и конец хода: claude и каталог TITLE_RULES. Codex — нет: конец хода у него — OSC 9 и строка хода.
 * Смена — сброс в «состояния нет», как при смене вида (kindChanged). `runs` — что принято.
 */
export function runsChanged(
  m: Pick<AgentModel, 'sid' | 'agent' | 'state'> & { readonly runs: string },
  kind: unknown,
  now: number,
): StateStep & { readonly runs: string; readonly patch: Partial<AgentModel> & { runs?: string; runsKind: string } } {
  const k = String(kind || '');
  const id = k.startsWith('agent:') ? k.slice(6) : k;
  const runs = m.agent ? '' : id === 'claude' || Object.hasOwn(TITLE_RULES, id) ? id : '';
  if (runs === m.runs) return { runs, patch: { runsKind: k }, actions: [] };
  const at = new Date(now).toISOString();
  return {
    runs,
    patch: {
      runsKind: k,
      runs,
      settleUntil: 0,
      workingAt: 0,
      // Claude вышел посреди хода прогрева (t2029) — дальше в терминале оболочка, прятать нечего.
      warmTurn: null,
      ...(m.state ? { state: '', stateAt: at } : {}),
    },
    actions: [
      logLine(
        `терминал ${m.sid}: агент во вкладке ${m.runs || 'нет'} → ${runs || 'нет'}${k && !runs ? ` (${k} не принят)` : ''}`,
      ),
      ...(m.state ? [broadcast({ ev: 'state', sid: m.sid, state: '', by: 'runs', at })] : []),
    ],
  };
}

/** Вид вкладки сменили (update с meta.kind): состояние прежнего агента — в «нет». `m.agent` — уже новый вид. */
export function kindChanged(m: Pick<AgentModel, 'sid' | 'agent' | 'state'>, was: string, now: number): StateStep {
  if (!m.state) return { patch: { settleUntil: 0, workingAt: 0 }, actions: [] };
  const at = new Date(now).toISOString();
  return {
    patch: { settleUntil: 0, workingAt: 0, state: '', stateAt: at },
    actions: [
      logLine(`терминал ${m.sid}: вид ${was || 'нет'} → ${m.agent || 'нет'}, состояние ${m.state} → нет (kind)`),
      broadcast({ ev: 'state', sid: m.sid, state: '', by: 'kind', at }),
    ],
  };
}

function decide(m: AgentModel, state: string, by: string, now: number): Decision {
  // Хук и OSC 9 — событие самого агента: рассылаем, даже если состояние уже стоит. Иначе звук пропадает,
  // когда заголовок или ввод успели поставить его раньше (t129). «работает» не повторяем.
  // Codex сообщает конец хода и вопрос дважды: хуком (t1210) и OSC 9. Второе то же состояние от другого из них — не новое событие.
  const twice =
    m.agent === 'codex' && state === m.state && (m.stateBy === 'hook' || m.stateBy === 'osc9') && m.stateBy !== by;
  const told = (by === 'hook' || by === 'osc9') && state !== 'working' && !twice;
  // Ход прогрева claude, запущенного руками (t2029): хуков нет, конец хода — «✳» в заголовке после спиннера (titleSignal).
  // Раньше проверки «то же состояние»: состояние на время прогрева остаётся «готово», и «✳» иначе не дошёл бы сюда.
  if (m.warmTurn && m.warmTurn.hand && by === 'title' && (state === 'working' || state === 'done')) {
    if (state === 'working') return { ...NONE, patch: { warmTurn: { ...m.warmTurn, busy: true } } };
    if (m.warmTurn.busy)
      return {
        patch: { warmTurn: null, settleUntil: now + SETTLE_MS },
        logs: [`терминал ${m.sid}: прогрев кеша — ход закончен (заголовок)`],
        event: null,
      };
    return NONE;
  }
  if (!m.stateAgent || (state === m.state && !told)) return NONE;
  // Ход прогрева (t1826): «работает» и конец хода прячем — окна, доска и звук его не видят, stateAt не двигается.
  // Любое другое (запрос разрешения, ошибка) — ход уже не прогрев: состояние как обычно.
  if (m.warmTurn) {
    if (state === 'working' || state === 'done') {
      if (state === 'done' && by === 'hook')
        return { patch: { warmTurn: null }, logs: [`терминал ${m.sid}: прогрев кеша — ход закончен`], event: null };
      return NONE;
    }
  }
  // loud — звук и мигание по заголовку (t338): у агента без хуков заголовок — единственный голос.
  const loud =
    by === 'title' &&
    Object.hasOwn(TITLE_RULES, m.stateAgent) &&
    (state === 'waiting' || (state === 'done' && now - m.workingAt >= LOUD_WORK_MS));
  const stateAt = new Date(now).toISOString();
  const unseen = state === 'done' ? true : state === 'working' ? false : m.unseen;
  return {
    patch: {
      ...(m.warmTurn ? { warmTurn: null } : {}),
      ...(state === 'working' ? { workingAt: now, busySeen: false } : {}),
      // Строку хода считать заново с нового состояния (t626).
      ...(state !== m.state ? { busyOn: 0, busyOff: 0 } : {}),
      state,
      stateBy: by,
      stateAt,
      unseen,
    },
    logs: [`терминал ${m.sid}: состояние ${m.state || 'нет'} → ${state} (${by})${loud ? ' звук' : ''}`],
    event: { ev: 'state', sid: m.sid, state, by, at: stateAt, unseen, ...(loud ? { loud: true as const } : {}) },
  };
}

/**
 * Состояние по заголовку; null — заголовок ничего не говорит. Claude: ◐◑ — работает; ✳ после «работает» — готов (ответ
 * прервали — Stop может не прийти). ✳ при «требует ответа» ничего не меняет: при вопросе «разрешить?» в заголовке тоже ✳ (t11).
 * Codex: «[ ! ] Action Required» — требует ответа, кадр спиннера — работает.
 * Другие агенты — по TITLE_RULES (t334). «Готов» — только после «работает», как у Claude.
 * «Ждёт» в «готов» переводит ответ человека (ввод), а не заголовок.
 */
export function titleSignal(
  m: Pick<AgentModel, 'stateAgent' | 'state' | 'settleUntil' | 'warmTurn'>,
  t: string,
  now: number,
): 'working' | 'done' | 'waiting' | null {
  const settled = now >= m.settleUntil;
  const a = m.stateAgent;
  if (a === 'claude') {
    // Ход прогрева claude, запущенного руками (t2029): состояние остаётся «готово», «✳» после его спиннера — конец хода.
    const warmBusy = !!(m.warmTurn && m.warmTurn.hand && m.warmTurn.busy);
    if (CLAUDE_WORK.test(t)) return settled ? 'working' : null;
    if (CLAUDE_IDLE.test(t) && (m.state === 'working' || warmBusy)) return 'done';
    return null;
  }
  if (a === 'codex') {
    if (CODEX_ASK_TITLE.test(t)) return 'waiting';
    if (CODEX_WORK.test(t) && settled && m.state !== 'waiting') return 'working';
    return null;
  }
  if (Object.hasOwn(TITLE_RULES, a)) {
    const r = TITLE_RULES[a]!;
    if (r.ask.test(t)) return 'waiting';
    if (r.work.test(t)) return settled ? 'working' : null;
    if (r.idle.test(t) && m.state === 'working') return 'done';
  }
  return null;
}
