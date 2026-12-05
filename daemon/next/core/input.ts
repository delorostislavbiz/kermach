// Pure core (plan 03 S7, step 5.9): input that goes to the process of a tab — what it means for the state of the agent
// (an answer to a question), the marks of time, the text typed without Enter, the warm turn. Ported from `feed`,
// `onInput`, `noteInput` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers kept). No clock, no process.
// Tests: test/unit/core/input.test.mts; through the daemon — test/domain/tab.test.mts, test/domain/warm.test.mts.
/* eslint-disable no-control-regex */
import { writePty, type Command } from './commands.ts';
import { setState, type AgentModel } from './agent-state.ts';
import { NOT_INPUT } from './state-rules.ts';

/** What the rules of input read in a tab. */
export interface InputTab extends AgentModel {
  /** The menu of an agent is on the screen. */
  readonly menu: boolean;
}

export interface InputStep {
  readonly patch: { -readonly [K in keyof AgentModel]?: AgentModel[K] } & {
    /** When Enter was last sent, ms. */
    enterAt?: number;
    /** When the last real input came, ms. */
    inputAt?: number;
    /** Text is typed into the input field without Enter. */
    draft?: boolean;
  };
  readonly actions: readonly Command[];
}

/** Ввод — в процесс, с отметками состояния и времени. */
export function feedStep(tab: InputTab, d: string, now: number): InputStep {
  let t = tab;
  const patch: InputStep['patch'] = {};
  const actions: Command[] = [];
  // Ввод от клиента при «требует ответа». После ответа на вопрос событий нет (отказ Esc — проба t11), поэтому состояние
  // снимает сам ввод. Ответ — Enter, Esc, Ctrl+C или одна клавиша (цифра варианта); стрелки, фокус окна и мышь — не
  // ответ. Claude — готов. Codex — Esc и Ctrl+C: готов, остальное: работает (конец работы покажет OSC 9).
  // Ответ на меню до разговора — не начало хода: состояние снимет уход меню с экрана (busyState).
  if (t.state === 'waiting' && !t.menu && (d.includes('\r') || /^[\x1b\x030-9a-zA-Z]$/.test(d))) {
    // Ответ человека сильнее позднего кадра: спиннер сразу после быстрого «разрешить» — уже работа.
    t = { ...t, settleUntil: 0 };
    patch.settleUntil = 0;
    const step = setState(t, t.agent === 'codex' && d !== '\x1b' && d !== '\x03' ? 'working' : 'done', 'input', now);
    t = { ...t, ...step.patch };
    Object.assign(patch, step.patch);
    actions.push(...step.actions);
  }
  if (d.includes('\r')) patch.enterAt = now;
  // Отметить настоящий ввод (t1751): время и набранный без Enter текст. Фокус, мышь и ответы терминала — не ввод.
  // draft снимают Enter и Ctrl+C (Claude очищает поле); стёртый Backspace текст draft не снимает — вкладка тогда
  // просто не уснёт и не прогреется, пока человек не нажмёт Enter.
  const real = d.replace(NOT_INPUT, '');
  if (real) {
    patch.inputAt = now;
    // Человек отправил своё (Enter) или прервал (Ctrl+C) во время прогрева (t1826) — дальше обычный ход, не прячем.
    // Буквы без Enter ход прогрева не снимают: иначе его «ок» ушёл бы окнам как ответ со звуком.
    if (t.warmTurn && /[\r\x03]/.test(real)) patch.warmTurn = null;
    if (/[\r\x03]/.test(real)) patch.draft = false;
    const tail = real.split(/[\r\x03]/).pop() || '';
    if (/[^\x00-\x1f\x7f]/.test(tail.replace(/\x1b\[[\d;?]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b./g, ''))) patch.draft = true;
  }
  actions.push(writePty(d));
  return { patch, actions };
}
