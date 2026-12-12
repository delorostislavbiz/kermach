// Pure core (plan 03 S7, step 5.6): the wake-up of an asleep Claude tab (t1751) — input is held, claude is started
// again with --resume, the held input is given to it when it is ready, piece by piece. Ported from `hold`, `wakeUp`,
// `wakeLook`, `drainWake`, `wakeStep` and the signal `Woke` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers
// kept). No clock, no timers, no process.
// The start of the process is the one place where a rule cannot be "fields and one list": whether claude started
// decides what comes next. So it is two stages: `wakeStart` ends with the action `SpawnWake`; whoever runs it calls
// `wakeSpawned` or `wakeFailed` with the outcome.
// Tests: test/unit/core/wake.test.mts; through the daemon — test/domain (time-rules, tab, daemon).
/* eslint-disable no-control-regex */
import {
  broadcast,
  dropTimer,
  feed,
  logLine,
  output,
  spawnWake,
  startTimer,
  wakeUp,
  type Command,
} from './commands.ts';
import { NOT_INPUT, WAKE_ENTER_MS, WAKE_MAX_MS, WAKE_QUIET_MS, WAKE_STATUS_MS } from './state-rules.ts';
import { tabInfo, type TabView } from './tab-info.ts';
import { asleep, heldOf, move, type Life } from './life.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the rules of waking read in a tab. */
export interface WakeTab extends TabView {
  readonly sid: string;
  /** The arguments of the recipe of waking up; null — the tab has no recipe. */
  readonly wakeArgs: readonly string[] | null;
  /** The generation of the process now; the one the wake-up was started for; the one the held pieces belong to. */
  readonly gen: number;
  readonly wakeGen: number;
  readonly wakeInputGen: number;
  /** When the wake-up started. */
  readonly wakeT0: number;
  /** When Claude last drew its status line, and when the process last printed something. */
  readonly statusAt: number;
  readonly outAt: number;
  readonly ptyExited: boolean;
}

export interface WakeStep {
  readonly patch: {
    life?: Life;
    inputAt?: number;
    wokeAt?: number;
    wakeGen?: number;
    wakeT0?: number;
    wakeInputGen?: number;
  };
  readonly actions: readonly Command[];
}

const NONE: WakeStep = { patch: {}, actions: [] };

/** What is left of the held input: the stage of the tab goes on with it. */
const rest = (t: WakeTab, held: readonly string[] | null): WakeStep => {
  const m = move(t, { _tag: 'Rest', held });
  return { patch: { life: m.life }, actions: m.actions };
};

/** Hold the input of a tab that is asleep or waking up; wake one that is asleep. Focus and the mouse do not wake it. */
export function hold(t: WakeTab, d: string, now: number): WakeStep {
  const real = d.replace(NOT_INPUT, '');
  if (!real) return NONE;
  const held = move(t, { _tag: 'Hold', piece: real });
  return {
    patch: { life: held.life, inputAt: now },
    actions: [...held.actions, ...(asleep(t.life) ? [wakeUp()] : [])],
  };
}

/**
 * Wake up: run claude --resume in the same terminal with the current conversation number (after /clear it is another one). The start itself is
 * the action `SpawnWake`; its outcome is `wakeSpawned` or `wakeFailed`.
 */
export function wakeStart(t: WakeTab, now: number): WakeStep {
  if (!asleep(t.life) || !t.wakeArgs) return NONE;
  const id = String((t.desc.meta || {}).claudeSessionId || '');
  const args = [...t.wakeArgs];
  const i = args.indexOf('--resume');
  if (i >= 0 && UUID.test(id)) args[i + 1] = id;
  const waking = move(t, { _tag: 'Wake' });
  return {
    patch: { life: waking.life, wokeAt: now },
    actions: [
      ...waking.actions,
      logLine(`терминал ${t.sid}: ввод — бужу claude --resume ${i >= 0 ? args[i + 1] : '?'}`),
      // The new console takes the screen to be empty and draws from the top corner: push the former screen into the scrollback.
      output(`${'\r\n'.repeat(t.rows)}\x1b[H`),
      spawnWake(args),
    ],
  };
}

/** claude did not come up: the tab is asleep again, the held input is dropped, the reason is shown on the screen. */
export function wakeFailed(t: WakeTab, msg: string): WakeStep {
  const back = move(t, { _tag: 'WakeFailed' });
  return {
    patch: { life: back.life },
    actions: [
      ...back.actions,
      logLine(`терминал ${t.sid}: claude не поднялся: ${msg}`),
      output(`\r\n\x1b[31m[${msg}]\x1b[0m`),
    ],
  };
}

/** claude is started (the process of generation `gen`): every 250 ms look whether it is ready for the held input. */
export function wakeSpawned(gen: number, now: number): WakeStep {
  return { patch: { wakeGen: gen, wakeT0: now }, actions: [startTimer('wake-look', 250, true)] };
}

/** The claude that came up got a process number. */
export function woke(t: WakeTab): WakeStep {
  return {
    patch: {},
    actions: [
      logLine(`терминал ${t.sid}: claude поднялся, pid ${t.pid || 'не появился'}`),
      broadcast({ ev: 'updated', session: tabInfo(t) }),
    ],
  };
}

/**
 * A look at the claude that is waking up (every 250 ms): is it ready for the held input. Ready: its status line came
 * and stood WAKE_STATUS_MS, or its output went quiet for WAKE_QUIET_MS, or WAKE_MAX_MS passed, or the process is gone.
 */
export function wakeLook(t: WakeTab, now: number): WakeStep {
  const t0 = t.wakeT0;
  const status = t.statusAt > t0 && now - t.statusAt >= WAKE_STATUS_MS;
  const quiet = t.outAt > t0 && now - t.outAt >= WAKE_QUIET_MS;
  if (!status && !quiet && now - t0 < WAKE_MAX_MS && !t.ptyExited && t.gen === t.wakeGen) return NONE;
  const drained = drainWake(t);
  return {
    patch: drained.patch,
    actions: [
      dropTimer('wake-look'),
      logLine(
        `терминал ${t.sid}: claude готов к вводу через ${now - t0} мс (${status ? 'строка состояния' : quiet ? 'вывод затих' : 'потолок ожидания'})`,
      ),
      ...drained.actions,
    ],
  };
}

/**
 * Give the held input to the claude that woke up, in pieces: the text, then Enter separately. If it is only Enter, Esc, Ctrl+C or Ctrl+D, the keys
 * woke the tab and were not meant as typing: they are not given.
 */
function drainWake(t: WakeTab): WakeStep {
  const first = (heldOf(t.life) || []).join('');
  if (/^[\r\x03\x04\x1b]*$/.test(first)) return rest(t, null);
  // The pieces belong to the process this wake-up was for: a later process does not get them.
  const step = wakeStep({ ...t, wakeInputGen: t.wakeGen });
  return { patch: { wakeInputGen: t.wakeGen, ...step.patch }, actions: step.actions };
}

/** One piece of the held input goes to the process; the next one WAKE_ENTER_MS later (the timer `wake-input`). */
export function wakeStep(t: WakeTab): WakeStep {
  const q = heldOf(t.life);
  if (t.gen !== t.wakeInputGen || t.ptyExited || !q) return rest(t, null);
  const all = q.join('');
  if (!all) return rest(t, null);
  const d = (/^[^\r]+|^\r/.exec(all) || [all])[0]!;
  const left = rest(t, [all.slice(d.length)]);
  return { patch: left.patch, actions: [...left.actions, feed(d), startTimer('wake-input', WAKE_ENTER_MS)] };
}
