// Pure core (plan 7.1): the state of a Codex tab read from its screen — the turn line "(12s • esc to interrupt)", the
// "■ Conversation interrupted" note and the menu before a conversation (t609, t648, t1210). Moved out of Session: no
// xterm, no clock, no timers here. The screen comes as rows of text and cells; time comes as numbers.
import {
  BUSY_OFF_MS,
  BUSY_ON_MS,
  BUSY_QUIET_MS,
  CODEX_BUSY,
  CODEX_BUSY_START,
  CODEX_BUSY_TAIL,
  CODEX_STOPPED,
  CODEX_STOPPED_ROWS,
} from './state-rules.ts';
import { dropTimer, lookBusy, startTimer, type Command } from './commands.ts';
import { setState, type AgentModel } from './agent-state.ts';

export interface BusyCell {
  readonly chars: string;
  readonly dim: boolean;
  readonly bold: boolean;
}

/** The visible screen: row 0 is the top one. A row that does not exist reads as '' and has no cells. */
export interface BusyScreen {
  readonly rows: number;
  readonly cols: number;
  /** Text of the row, trailing blanks cut. */
  readonly text: (y: number) => string;
  readonly cell: (y: number, x: number) => BusyCell | null;
}

/**
 * The row of the live turn line of Codex, or -1: the first fitting one from the bottom up, with a letter in the first cell,
 * "esc" in bold, the parenthesis dim.
 */
export function busyLineRow(screen: BusyScreen): number {
  for (let y = screen.rows - 1; y >= 0; y--) {
    const s = screen.text(y);
    const m = CODEX_BUSY.exec(s);
    if (!m || !CODEX_BUSY_START.test(s)) continue;
    // A cut tail is allowed only at the edge of the panel and only as the beginning of "esc to interrupt)".
    if (m[2] !== CODEX_BUSY_TAIL && (s.length < screen.cols || !CODEX_BUSY_TAIL.startsWith(m[3] ?? ''))) continue;
    // The position in the line is the number of the cell if there are no wide characters to the left; otherwise the styling cannot be checked.
    const x = m.index;
    const esc = x + (m[1] ?? '').length + 4;
    const paren = screen.cell(y, x);
    if (!paren || paren.chars !== '(' || !paren.dim) continue;
    const e = screen.cell(y, esc);
    if (!e || e.chars !== 'e' || !e.bold) continue;
    return y;
  }
  return -1;
}

/**
 * The turn was interrupted: the note "■ Conversation interrupted …" reaches the row of the turn line or lower. In a narrow panel the note
 * wraps over several rows and starts higher. The end of the note is the last non-empty row in a run.
 */
export function busyStopped(screen: BusyScreen, busyRow: number): boolean {
  if (busyRow < 0) return false;
  for (let y = screen.rows - 1; y >= 0 && y >= busyRow - CODEX_STOPPED_ROWS; y--) {
    if (!CODEX_STOPPED.test(screen.text(y))) continue;
    let end = y;
    while (end + 1 < screen.rows && end - y < CODEX_STOPPED_ROWS && screen.text(end + 1).trim()) end++;
    if (end >= busyRow) return true;
  }
  return false;
}

/**
 * The Codex choice menu is on the screen (t1210): an item under the cursor "› 1. …", another item "2. …" and the hint "enter confirm" or
 * "press enter".
 */
export function menuShown(screen: BusyScreen): boolean {
  let cur = false;
  let other = false;
  let hint = false;
  for (let y = 0; y < screen.rows; y++) {
    const s = screen.text(y);
    if (/^\s*›\s*\d+\.\s+\S/.test(s)) cur = true;
    else if (/^\s*\d+\.\s+\S/.test(s)) other = true;
    else if (/\benter\b.*\b(confirm|continue|select)|\bpress enter\b/i.test(s)) hint = true;
  }
  return cur && other && hint;
}

export interface BusyInput {
  /** The state of the tab now: '', 'working', 'done', 'waiting', … */
  readonly state: string;
  /** The turn line is visible on the screen. */
  readonly on: boolean;
  readonly now: number;
  /** Since when the line has been visible and since when it has been absent (ms, 0 — not so). */
  readonly busyOn: number;
  readonly busyOff: number;
  /** The line was already seen in this "working". */
  readonly busySeen: boolean;
  /** The time of the last output of the process. */
  readonly dataAt: number;
  /** Until this time a late frame does not change the state (the answer of the person, OSC 9). */
  readonly settleUntil: number;
  /** The "interrupted" note in place of the turn line. Asked only when the line is absent but was seen. */
  readonly stopped: () => boolean;
}

export interface BusyStep {
  readonly busyOn: number;
  readonly busyOff: number;
  /** The line was seen in "working" — record it before the state changes. */
  readonly seen: boolean;
  /** Change the state (the source is 'screen'), or '' — do not change. */
  readonly set: '' | 'working' | 'done';
  /** Look again in so many ms; -1 — no need. */
  readonly wait: number;
}

/**
 * The state of Codex by the turn line. "Done" or "no state" → "working": the line has been visible for BUSY_ON_MS and the quiet window
 * settleUntil has passed. "Working" → "done": the line has been absent for BUSY_OFF_MS and there has been no output for BUSY_QUIET_MS, and the line
 * was seen in this "working"; the "interrupted" note — at once. The line does not change "waiting".
 */
export function busyStep(i: BusyInput): BusyStep {
  const busyOn = i.on ? i.busyOn || i.now : 0;
  const busyOff = i.on ? 0 : i.busyOff || i.now;
  let seen = i.busySeen;
  let set: BusyStep['set'] = '';
  let wait = -1;
  if (i.state === 'working') {
    if (i.on) seen = true;
    else if (i.busySeen) {
      const off = i.now - busyOff;
      const quiet = i.now - i.dataAt;
      if (i.stopped() || (off >= BUSY_OFF_MS && quiet >= BUSY_QUIET_MS)) set = 'done';
      else wait = Math.max(BUSY_OFF_MS - off, BUSY_QUIET_MS - quiet);
    }
  } else if ((i.state === 'done' || !i.state) && i.on) {
    if (i.now - busyOn >= BUSY_ON_MS && i.now >= i.settleUntil) set = 'working';
    else wait = Math.max(BUSY_ON_MS - (i.now - busyOn), i.settleUntil - i.now);
  }
  // There may be no more output (the turn was interrupted, the line stands with no redraw) — check again by the clock.
  return { busyOn, busyOff, seen, set, wait: wait >= 0 ? Math.max(wait, 50) : -1 };
}

/** What a look at the screen of a Codex tab reads in the tab. */
export interface LookTab extends AgentModel {
  /** The menu before a conversation is on the screen (t1210). */
  readonly menu: boolean;
  /** The row where the turn line was last seen; -1 — never. */
  readonly busyRow: number;
  /** When the process last printed something. */
  readonly dataAt: number;
}

export interface LookStep {
  readonly patch: Partial<LookTab>;
  readonly actions: readonly Command[];
}

/**
 * The state of Codex by the screen: the menu before a conversation and the turn line (CODEX_BUSY). "Done" → "working": the line has been visible for BUSY_ON_MS.
 * "Working" → "done": the line has been absent for BUSY_OFF_MS and there has been no output for BUSY_QUIET_MS, and the line was seen in this "working" — this is how a
 * turn that was interrupted (Esc, Ctrl+C) ends, there is no OSC 9 then. "■ Conversation interrupted" in place of the line — at once (t648).
 * "No state" → "working" — the same as from "done" (t628, t637). The line does not change "waiting".
 * The screen is read here, in the same turn, and only as far as the rules ask: the rows of the menu first, the cells
 * of the turn line after them.
 */
export function busyLook(tab: LookTab, screen: BusyScreen, now: number): LookStep {
  let t = tab;
  const patch: Partial<LookTab> = {};
  const actions: Command[] = [];
  const put = (p: Partial<LookTab>): void => {
    t = { ...t, ...p };
    Object.assign(patch, p);
  };
  const state = (to: string, by: string): void => {
    const step = setState(t, to, by, now);
    put(step.patch);
    actions.push(...step.actions);
  };
  // The menu before a conversation (t1210, d254): the tab has no state, and Codex waits for a choice. When the menu is gone — no state again.
  if (!t.state || t.menu) {
    const menu = menuShown(screen);
    if (menu && !t.state) {
      put({ menu: true });
      state('waiting', 'menu');
      return { patch, actions };
    }
    if (!menu && t.menu) {
      put({ menu: false });
      if (t.state === 'waiting') state('', 'menu');
    }
  }
  const row = busyLineRow(screen);
  if (row >= 0) put({ busyRow: row });
  const step = busyStep({
    state: t.state,
    on: row >= 0,
    now,
    busyOn: t.busyOn,
    busyOff: t.busyOff,
    busySeen: t.busySeen,
    dataAt: t.dataAt,
    settleUntil: t.settleUntil,
    stopped: () => busyStopped(screen, t.busyRow),
  });
  put({ busyOn: step.busyOn, busyOff: step.busyOff, busySeen: step.seen });
  if (step.set) state(step.set, 'screen');
  if (step.set === 'working') put({ busySeen: true });
  if (step.wait >= 0) actions.push(lookBusy(step.wait));
  return { patch, actions };
}

/** The bookkeeping of the look at the turn line: the look that is due, when, and how many were started. */
export interface BusyLookState {
  /** The number of the look that is due; null — none. */
  readonly busyTimer: number | null;
  /** When that look is due, ms. */
  readonly busyDue: number;
  /** How many looks were started. */
  readonly busyStarted: number;
}

export interface BusyLookStep {
  readonly patch: { busyTimer?: number | null; busyDue?: number; busyStarted?: number };
  readonly actions: readonly Command[];
}

const NO_LOOK: BusyLookStep = { patch: {}, actions: [] };

/**
 * Look at the Codex turn line after ms (t609). One check per window of ms: the output comes in chunks dozens of times a second.
 * A standing timer that is later than needed is replaced (t634). busyReset between the timer and the look erases the number — then the look
 * is stale (t637).
 */
export function lookBusyStep(t: BusyLookState, ms: number, now: number): BusyLookStep {
  const due = now + ms;
  if (t.busyTimer && t.busyDue <= due) return NO_LOOK;
  const seq = t.busyStarted + 1;
  const start = startTimer('busy-timer', ms);
  return {
    patch: { busyStarted: seq, busyTimer: seq, busyDue: due },
    actions: t.busyTimer ? [dropTimer('busy-timer'), start] : [start],
  };
}

/** Forget the turn line (t626): the kind of the tab was changed away from codex. */
export const busyResetStep = (): {
  readonly patch: { busyTimer: null; busyOn: number; busyOff: number; busySeen: boolean; busyRow: number };
  readonly actions: readonly Command[];
} => ({
  patch: { busyTimer: null, busyOn: 0, busyOff: 0, busySeen: false, busyRow: -1 },
  actions: [dropTimer('busy-timer')],
});
