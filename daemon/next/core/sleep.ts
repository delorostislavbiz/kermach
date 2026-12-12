// Pure core (plan 03 S7, step 5.5): the sleep of a Claude tab (t1751) — whether it is time, what on the screen is in
// the way, what to do when the tree does not die in time, what a tab that fell asleep shows. Ported from `maySleep`,
// `sleepBlock`, `fallAsleep`, `sleepStuck`, `fellAsleep` of the class Session (gone since plan 03 S7.9) (Russian comments and ticket numbers
// kept). No clock, no timers, no process, no screen: the times come in as numbers, the bottom of the screen as rows of
// text asked for only when every cheaper condition has passed, and what has to be done comes out as one ordered list
// of actions. Tests: test/unit/core/sleep.test.mts; through the daemon — test/domain (time-rules, tab, daemon).
import { broadcast, dropTimer, feed, killTree, logLine, output, startTimer, wakeUp, type Command } from './commands.ts';
import { BG_TASKS, LIMIT_LINE, SLEEP_EXIT_MS } from './state-rules.ts';
import { tabInfo, warmOn, type TabView } from './tab-info.ts';
import { acting, closing, heldOf, move, type Life } from './life.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The timers that belong to the process of a tab: they go with it (design note §7a [D]). */
export const PTY_TIMERS = ['busy-timer', 'jolt', 'jolt-back', 'warm-enter'] as const;

/** What the rules of sleep read in a tab. */
export interface SleepTab extends TabView {
  readonly sid: string;
  readonly agent: string;
  /** The tab has a recipe of waking up; `wakeNote` is the line shown on the screen of an asleep tab. */
  readonly canWake: boolean;
  readonly wakeNote: string;
  readonly ptyExited: boolean;
  /** The last real turn, input or wake-up, ms. */
  readonly humanAt: number;
  /** The limit of the cache warm has passed. */
  readonly warmOver: boolean;
  readonly warmMaxMs: number;
  /** Why the last warm was skipped (said once). */
  readonly warmSkip: string;
  /** Text typed into the input field without Enter. */
  readonly draft: boolean;
  /** Why the tab was not put to sleep last time (said once). */
  readonly sleepSkip: string;
  /** The generation of the process, and the generation the sleep was started for. */
  readonly gen: number;
  readonly sleepGen: number;
}

export interface SleepStep {
  readonly patch: {
    life?: Life;
    sleepGen?: number;
    sleepSkip?: string;
    warmSkip?: string;
    busyTimer?: null;
  };
  readonly actions: readonly Command[];
}

const NONE: SleepStep = { patch: {}, actions: [] };

/**
 * What on the screen prevents sleep: the background-tasks bar in the bottom rows, or the limit line. '' — nothing.
 * `lines` are the non-empty rows at the bottom of the screen (from the last 40 rows of the buffer), trimmed at both edges.
 */
export function sleepBlockOf(lines: readonly string[]): string {
  const bg = BG_TASKS.exec(lines.slice(-6).join('\n'));
  if (bg) return `на экране фоновые задачи («${bg[0]}»)`;
  if (lines.slice(-15).some((l) => LIMIT_LINE.test(l.replace(/^[^A-Za-z]+/, ''))))
    return 'на экране строка лимита подписки';
  return '';
}

/**
 * Whether it is time to put a tab to sleep (t1751, a daemon timer). Only a Claude tab that can be woken (has a wake recipe) and has a conversation number,
 * with "done" for longer than the threshold — counted from the latest of "done", the last input and the last wake-up; with no typed text, no background
 * tasks and no limit line on the screen. `block` reads the bottom of the screen — it is asked last.
 */
export function maySleep(t: SleepTab, sleepMin: number, now: number, block: () => string): SleepStep {
  if (
    !(sleepMin > 0) ||
    t.life._tag !== 'running' ||
    !t.canWake ||
    t.agent !== 'claude' ||
    t.state !== 'done' ||
    t.ptyExited
  )
    return NONE;
  const meta = t.desc.meta || {};
  if (!UUID.test(String(meta.claudeSessionId || ''))) return NONE;
  if (now - t.humanAt < sleepMin * 60000) return NONE;
  // Warm-up is on (t1826): do not put to sleep until its limit has run out.
  const warm = warmOn(t.desc);
  if (warm && !t.warmOver) return NONE;
  const patch: SleepStep['patch'] = {};
  const actions: Command[] = [];
  if (warm && t.warmSkip !== 'предел') {
    patch.warmSkip = 'предел';
    actions.push(logLine(`терминал ${t.sid}: прогрев — вышел предел ${t.warmMaxMs / 3600000} ч, больше не грею`));
  }
  const why = t.draft ? 'в поле набран текст без Enter' : block();
  if (why) {
    if (t.sleepSkip !== why) {
      patch.sleepSkip = why;
      actions.push(logLine(`терминал ${t.sid}: «готово» дольше ${sleepMin} мин, но не усыпляю — ${why}`));
    }
    return { patch, actions };
  }
  // Put to sleep: kill the tree of claude. The pty exit comes as its own signal — fellAsleep handles it.
  patch.sleepSkip = '';
  const fall = move(t, { _tag: 'Fall' });
  patch.life = fall.life;
  patch.sleepGen = t.gen;
  actions.push(
    ...fall.actions,
    logLine(
      `терминал ${t.sid}: «готово» дольше ${sleepMin} мин — усыпляю claude: дерево pid ${t.pid}, разговор ${meta.claudeSessionId}`,
    ),
    startTimer('sleep-stuck', SLEEP_EXIT_MS),
    killTree('усыпление'),
  );
  return { patch, actions };
}

/** The exit of the tree that was being put to sleep did not come within SLEEP_EXIT_MS. */
export function sleepStuck(t: SleepTab): SleepStep {
  if (t.gen !== t.sleepGen || acting(t.life)._tag !== 'falling') return NONE;
  if (t.ptyExited) {
    // D-004 (docs/answers-03-s6.md §2): a tab that was closed meanwhile does not become asleep — a closed tab that
    // sleeps stays in the list and input would start claude again. It ends.
    if (closing(t.life))
      return {
        patch: {},
        actions: [
          logLine(
            `терминал ${t.sid}: закрыта при усыплении, claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — вкладка закрыта`,
          ),
          { _tag: 'Exit', code: 0, lost: true },
        ],
      };
    const fell = fellAsleep(t, -1);
    return {
      patch: fell.patch,
      actions: [
        logLine(`терминал ${t.sid}: claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — считаю уснувшим`),
        ...fell.actions,
      ],
    };
  }
  const q = heldOf(t.life);
  const awake = move(t, { _tag: 'SleepCancelled' });
  return {
    patch: { life: awake.life },
    actions: [
      ...awake.actions,
      logLine(`терминал ${t.sid}: claude не вышел за ${SLEEP_EXIT_MS} мс — сон отменён, вкладка работает как была`),
      ...(q && q.length ? [feed(q.join(''))] : []),
    ],
  };
}

/**
 * The tree has exited: the tab is asleep. Turn off the mouse and focus modes, and send the "asleep" line to the screen copy and to the windows. Held
 * input wakes the tab at once.
 */
export function fellAsleep(t: SleepTab, code: number): SleepStep {
  const slept = move(t, { _tag: 'Slept' });
  const q = heldOf(t.life);
  return {
    patch: { busyTimer: null, life: slept.life },
    actions: [
      ...slept.actions,
      dropTimer('sleep-stuck'),
      // The process is gone: the timers that belong to it go with it (design note §7a [D]).
      ...PTY_TIMERS.map(dropTimer),
      logLine(`терминал ${t.sid}: claude уснул (код ${code}), экран оставлен, разбудит ввод`),
      // Reset the scroll region (DECSTBM) of Claude, or the line would land inside its frame; put the cursor on the last row.
      output(
        `\x1b[?1004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?6l\x1b[r\x1b[${t.rows};1H\x1b[0m\r\n\x1b[2m[${t.wakeNote}]\x1b[0m`,
      ),
      broadcast({ ev: 'updated', session: tabInfo({ ...t, life: slept.life }) }),
      ...(q && q.length ? [wakeUp()] : []),
    ],
  };
}
