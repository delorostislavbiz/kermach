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

/** The input goes to the process, with the marks of the state and of the time. */
export function feedStep(tab: InputTab, d: string, now: number): InputStep {
  let t = tab;
  const patch: InputStep['patch'] = {};
  const actions: Command[] = [];
  // Input from a client while the state is "waiting for an answer". No events come after an answer to a question (a refusal with Esc — probe t11), so the state
  // is cleared by the input itself. An answer is Enter, Esc, Ctrl+C or a single key (the digit of an option); arrows, window focus and the mouse are not an
  // answer. Claude goes to "done". Codex: Esc and Ctrl+C give "done", anything else gives "working" (the end of the work will be shown by OSC 9).
  // An answer to the menu before a conversation is not the start of a turn: the state is cleared when the menu leaves the screen (busyState).
  if (t.state === 'waiting' && !t.menu && (d.includes('\r') || /^[\x1b\x030-9a-zA-Z]$/.test(d))) {
    // The answer of the person outweighs a late frame: a spinner right after a quick "allow" is already work.
    t = { ...t, settleUntil: 0 };
    patch.settleUntil = 0;
    const step = setState(t, t.agent === 'codex' && d !== '\x1b' && d !== '\x03' ? 'working' : 'done', 'input', now);
    t = { ...t, ...step.patch };
    Object.assign(patch, step.patch);
    actions.push(...step.actions);
  }
  if (d.includes('\r')) patch.enterAt = now;
  // Mark real input (t1751): the time and the text typed without Enter. Focus, the mouse and the answers of the terminal are not input.
  // draft is cleared by Enter and Ctrl+C (Claude empties the box); text erased with Backspace does not clear draft — the tab
  // then just does not fall asleep and does not warm up until the person presses Enter.
  const real = d.replace(NOT_INPUT, '');
  if (real) {
    patch.inputAt = now;
    // The person sent their own (Enter) or interrupted (Ctrl+C) during a warm-up (t1826) — from here it is an ordinary turn, not hidden.
    // Letters without Enter do not end the warm-up turn: otherwise its "ok" would go to the windows as an answer with a sound.
    if (t.warmTurn && /[\r\x03]/.test(real)) patch.warmTurn = null;
    if (/[\r\x03]/.test(real)) patch.draft = false;
    const tail = real.split(/[\r\x03]/).pop() || '';
    if (/[^\x00-\x1f\x7f]/.test(tail.replace(/\x1b\[[\d;?]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b./g, ''))) patch.draft = true;
  }
  actions.push(writePty(d));
  return { patch, actions };
}
