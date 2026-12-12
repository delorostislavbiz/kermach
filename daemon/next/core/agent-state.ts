// Pure core (plan 7.1): the reducer of the agent state of a tab. Ported from `setState` and `titleState` of the Session
// class in daemon/daemon.js (ticket numbers kept). No clock, no log, no sockets: the time comes in as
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
import { broadcast, logLine, type Command } from './commands.ts';

/** A cache warm-up turn (t1826): hand — claude was started by hand, no hooks (t2029); busy — the spinner of this turn has already been seen. */
export interface WarmTurn {
  readonly at: number;
  readonly hand?: boolean;
  readonly busy?: boolean;
}

/** The part of a tab that the state change reads and changes. */
export interface AgentModel {
  readonly sid: string;
  /** The agent of the tab now ('codex', 'claude', …). */
  readonly agent: string;
  /** The agent the state is computed for; '' — the tab has no states. */
  readonly stateAgent: string;
  readonly state: string;
  /** Who set the state: hook, osc9, title, input, busy, exit… */
  readonly stateBy: string;
  readonly stateAt: string;
  readonly unseen: boolean;
  /** When "working" began, ms. */
  readonly workingAt: number;
  readonly busySeen: boolean;
  readonly busyOn: number;
  readonly busyOff: number;
  /** Until this time the title does not set "working" (a redraw after the end of a turn). */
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
  /** The fields of the tab that change. */
  readonly patch: Partial<AgentModel>;
  /** The journal lines and the event for the windows, in one list, in the order they must run. */
  readonly actions: readonly Command[];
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

/** Change the state of the agent: what to change in the tab, what to write to the journal, what to tell the windows. */
export const setState = (m: AgentModel, state: string, by: string, now: number): StateStep =>
  toStep(decide(m, state, by, now));

/**
 * The window recognized an agent in a plain terminal, or its exit (t1858). Accepted are the agents whose title shows both
 * "working" and the end of a turn: claude and the TITLE_RULES catalogue. Codex is not: its end of a turn is OSC 9 and the turn line.
 * A change resets to "no state", as a change of kind does (kindChanged). `runs` — what was accepted.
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
      // Claude left in the middle of a warm-up turn (t2029) — the terminal now has a shell, nothing to hide.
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

/** The kind of the tab changed (update with meta.kind): the state of the previous agent goes to "none". `m.agent` is already the new kind. */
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
  // A hook and OSC 9 are an event of the agent itself: broadcast it even if the state is already set. Otherwise the sound is lost
  // when the title or the input managed to set the state earlier (t129). "working" is not repeated.
  // Codex reports the end of a turn and a question twice: by the hook (t1210) and by OSC 9. The same state from the other of the two is not a new event.
  const twice =
    m.agent === 'codex' && state === m.state && (m.stateBy === 'hook' || m.stateBy === 'osc9') && m.stateBy !== by;
  const told = (by === 'hook' || by === 'osc9') && state !== 'working' && !twice;
  // The warm-up turn of a claude started by hand (t2029): no hooks, the end of the turn is the "✳" in the title after the spinner (titleSignal).
  // This comes before the "same state" check: during the warm-up the state stays "done", and "✳" would not get here otherwise.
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
  // A warm-up turn (t1826): "working" and the end of the turn are hidden — the windows, the board and the sound do not see it, stateAt does not move.
  // Anything else (a permission request, an error) means the turn is no longer a warm-up: the state is set as usual.
  if (m.warmTurn) {
    if (state === 'working' || state === 'done') {
      if (state === 'done' && by === 'hook')
        return { patch: { warmTurn: null }, logs: [`терминал ${m.sid}: прогрев кеша — ход закончен`], event: null };
      return NONE;
    }
  }
  // loud — sound and blinking by the title (t338): for an agent without hooks the title is the only voice.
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
      // Count the turn line again from the new state (t626).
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
 * The state by the title; null — the title says nothing. Claude: ◐◑ — working; ✳ after "working" — done (the answer
 * was interrupted — Stop may not come). ✳ while "waiting for an answer" changes nothing: a "allow?" question has ✳ in the title too (t11).
 * Codex: "[ ! ] Action Required" — waiting for an answer, a spinner frame — working.
 * Other agents go by TITLE_RULES (t334). "Done" only comes after "working", as with Claude.
 * "Waiting" turns to "done" by the answer of the person (the input), not by the title.
 */
export function titleSignal(
  m: Pick<AgentModel, 'stateAgent' | 'state' | 'settleUntil' | 'warmTurn'>,
  t: string,
  now: number,
): 'working' | 'done' | 'waiting' | null {
  const settled = now >= m.settleUntil;
  const a = m.stateAgent;
  if (a === 'claude') {
    // The warm-up turn of a claude started by hand (t2029): the state stays "done", "✳" after its spinner is the end of the turn.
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
