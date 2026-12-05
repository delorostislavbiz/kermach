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
import { dropTimer, lookBusy, startTimer, type TabAction } from './actions.ts';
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
 * Ряд живой строки хода Codex или -1: снизу вверх первая подходящая, с буквы в первой клетке, «esc» жирный, скобка
 * тусклая.
 */
export function busyLineRow(screen: BusyScreen): number {
  for (let y = screen.rows - 1; y >= 0; y--) {
    const s = screen.text(y);
    const m = CODEX_BUSY.exec(s);
    if (!m || !CODEX_BUSY_START.test(s)) continue;
    // Обрезанный хвост — только у края панели и только начало «esc to interrupt)».
    if (m[2] !== CODEX_BUSY_TAIL && (s.length < screen.cols || !CODEX_BUSY_TAIL.startsWith(m[3] ?? ''))) continue;
    // Позиция в строке — номер клетки, если левее нет широких знаков; иначе оформление не сверить.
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
 * Ход прервали: надпись «■ Conversation interrupted …» доходит до ряда строки хода или ниже. В узкой панели надпись
 * переносится на несколько рядов и начинается выше. Конец надписи — последний непустой ряд подряд.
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
 * Меню выбора Codex на экране (t1210): пункт под курсором «› 1. …», ещё пункт «2. …» и подсказка «enter confirm» или
 * «press enter».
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
  /** Состояние вкладки сейчас: '', 'working', 'done', 'waiting', … */
  readonly state: string;
  /** Строка хода видна на экране. */
  readonly on: boolean;
  readonly now: number;
  /** С какого времени строка видна и с какого её нет (мс, 0 — не так). */
  readonly busyOn: number;
  readonly busyOff: number;
  /** В этом «работает» строку уже видели. */
  readonly busySeen: boolean;
  /** Время последнего вывода процесса. */
  readonly dataAt: number;
  /** До этого времени поздний кадр не меняет состояние (ответ человека, OSC 9). */
  readonly settleUntil: number;
  /** Надпись «прервано» на месте строки хода. Спрашивается, только когда строки нет, а её видели. */
  readonly stopped: () => boolean;
}

export interface BusyStep {
  readonly busyOn: number;
  readonly busyOff: number;
  /** Строку видели в «работает» — записать до смены состояния. */
  readonly seen: boolean;
  /** Сменить состояние (источник — 'screen') или '' — не менять. */
  readonly set: '' | 'working' | 'done';
  /** Посмотреть ещё раз через столько мс; -1 — не надо. */
  readonly wait: number;
}

/**
 * Состояние Codex по строке хода. «Готов» или «состояния нет» → «работает»: строка видна BUSY_ON_MS и окно тишины
 * settleUntil прошло. «Работает» → «готов»: строки нет BUSY_OFF_MS и вывода нет BUSY_QUIET_MS, а в этом «работает» её
 * видели; надпись «прервано» — сразу. «Ждёт» строка не меняет.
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
  // Вывода может больше не быть (ход прервали, строка стоит без перерисовки) — проверить ещё раз по часам.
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
  readonly actions: readonly TabAction[];
}

/**
 * Состояние Codex по экрану: меню до разговора и строка хода (CODEX_BUSY). «Готов» → «работает»: строка видна BUSY_ON_MS.
 * «Работает» → «готов»: строки нет BUSY_OFF_MS и вывода нет BUSY_QUIET_MS, а в этом «работает» её видели — так кончается
 * ход, который прервали (Esc, Ctrl+C), OSC 9 тогда нет. На месте строки «■ Conversation interrupted» — сразу (t648).
 * «Состояния нет» → «работает» — так же, как из «готов» (t628, t637). «Ждёт» строка не меняет.
 * The screen is read here, in the same turn, and only as far as the rules ask: the rows of the menu first, the cells
 * of the turn line after them.
 */
export function busyLook(tab: LookTab, screen: BusyScreen, now: number): LookStep {
  let t = tab;
  const patch: Partial<LookTab> = {};
  const actions: TabAction[] = [];
  const put = (p: Partial<LookTab>): void => {
    t = { ...t, ...p };
    Object.assign(patch, p);
  };
  const state = (to: string, by: string): void => {
    const step = setState(t, to, by, now);
    put(step.patch);
    actions.push(...step.actions);
  };
  // Меню до разговора (t1210, d254): вкладка без состояния, а Codex ждёт выбора. Ушло меню — снова без состояния.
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
  readonly actions: readonly TabAction[];
}

const NO_LOOK: BusyLookStep = { patch: {}, actions: [] };

/**
 * Посмотреть строку хода Codex через ms (t609). Одна проверка на окно ms: вывод идёт кусками десятки раз в секунду.
 * Стоящий таймер позже нужного — заменить (t634). busyReset между таймером и взглядом стирает номер — тогда взгляд
 * устарел (t637).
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

/** Забыть строку хода (t626): вид вкладки сменили с codex. */
export const busyResetStep = (): {
  readonly patch: { busyTimer: null; busyOn: number; busyOff: number; busySeen: boolean; busyRow: number };
  readonly actions: readonly TabAction[];
} => ({
  patch: { busyTimer: null, busyOn: 0, busyOff: 0, busySeen: false, busyRow: -1 },
  actions: [dropTimer('busy-timer')],
});
