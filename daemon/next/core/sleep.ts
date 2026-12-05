// Pure core (plan 03 S7, step 5.5): the sleep of a Claude tab (t1751) — whether it is time, what on the screen is in
// the way, what to do when the tree does not die in time, what a tab that fell asleep shows. Ported from `maySleep`,
// `sleepBlock`, `fallAsleep`, `sleepStuck`, `fellAsleep` of domain/Session.ts (Russian comments and ticket numbers
// kept). No clock, no timers, no process, no screen: the times come in as numbers, the bottom of the screen as rows of
// text asked for only when every cheaper condition has passed, and what has to be done comes out as one ordered list
// of actions. Tests: test/unit/core/sleep.test.mts; through the daemon — test/domain (time-rules, tab, daemon).
import {
  broadcast,
  dropTimer,
  feed,
  killTree,
  logLine,
  output,
  startTimer,
  wakeUp,
  type TabAction,
} from './actions.ts';
import { BG_TASKS, LIMIT_LINE, SLEEP_EXIT_MS } from './state-rules.ts';
import { tabInfo, warmOn, type TabView } from './tab-info.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The timers that belong to the process of a tab: they go with it (design note §7a [D]). */
export const PTY_TIMERS = ['busy-timer', 'jolt', 'jolt-back', 'warm-enter'] as const;

/** What the rules of sleep read in a tab. */
export interface SleepTab extends TabView {
  readonly sid: string;
  readonly agent: string;
  /** The process has started (its number is known). */
  readonly ready: boolean;
  /** The tab has a recipe of waking up; `wakeNote` is the line shown on the screen of an asleep tab. */
  readonly canWake: boolean;
  readonly wakeNote: string;
  /** Input held for the tab while it sleeps or wakes; null — nothing is held. */
  readonly wakeQ: readonly string[] | null;
  readonly killed: boolean;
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
    sleep?: '' | 'going' | 'asleep';
    sleepGen?: number;
    sleepSkip?: string;
    warmSkip?: string;
    wakeQ?: null;
    busyTimer?: null;
  };
  readonly actions: readonly TabAction[];
}

const NONE: SleepStep = { patch: {}, actions: [] };

/**
 * Что на экране мешает сну: плашка фоновых задач в нижних рядах или строка лимита. '' — ничего.
 * `lines` — непустые ряды низа экрана (до 40 последних рядов буфера), без пробелов по краям.
 */
export function sleepBlockOf(lines: readonly string[]): string {
  const bg = BG_TASKS.exec(lines.slice(-6).join('\n'));
  if (bg) return `на экране фоновые задачи («${bg[0]}»)`;
  if (lines.slice(-15).some((l) => LIMIT_LINE.test(l.replace(/^[^A-Za-z]+/, ''))))
    return 'на экране строка лимита подписки';
  return '';
}

/**
 * Пора ли усыпить (t1751, таймер демона). Только Claude по подписке с рецептом и номером разговора, «готово» дольше
 * порога — от позднего из «готово», последнего ввода и пробуждения; без набранного текста, фоновых задач и строки
 * лимита на экране. `block` читает низ экрана — спрашивается последним.
 */
export function maySleep(t: SleepTab, sleepMin: number, now: number, block: () => string): SleepStep {
  if (
    !(sleepMin > 0) ||
    t.sleep ||
    t.wakeQ ||
    !t.ready ||
    !t.canWake ||
    t.agent !== 'claude' ||
    t.state !== 'done' ||
    t.killed ||
    t.ptyExited
  )
    return NONE;
  const meta = t.desc.meta || {};
  if (!UUID.test(String(meta.claudeSessionId || ''))) return NONE;
  if (now - t.humanAt < sleepMin * 60000) return NONE;
  // Прогрев включён (t1826): не усыпляем, пока не вышел его предел.
  const warm = warmOn(t.desc);
  if (warm && !t.warmOver) return NONE;
  const patch: SleepStep['patch'] = {};
  const actions: TabAction[] = [];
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
  // Усыпить: погасить дерево claude. Выход pty придёт своим сигналом — там fellAsleep.
  patch.sleepSkip = '';
  patch.sleep = 'going';
  patch.sleepGen = t.gen;
  actions.push(
    logLine(
      `терминал ${t.sid}: «готово» дольше ${sleepMin} мин — усыпляю claude: дерево pid ${t.pid}, разговор ${meta.claudeSessionId}`,
    ),
    startTimer('sleep-stuck', SLEEP_EXIT_MS),
    killTree('усыпление'),
  );
  return { patch, actions };
}

/** Выход усыпляемого дерева не пришёл за SLEEP_EXIT_MS. */
export function sleepStuck(t: SleepTab): SleepStep {
  if (t.gen !== t.sleepGen || t.sleep !== 'going') return NONE;
  if (t.ptyExited) {
    const fell = fellAsleep(t, -1);
    return {
      patch: fell.patch,
      actions: [
        logLine(`терминал ${t.sid}: claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — считаю уснувшим`),
        ...fell.actions,
      ],
    };
  }
  const q = t.wakeQ;
  return {
    patch: { sleep: '', wakeQ: null },
    actions: [
      logLine(`терминал ${t.sid}: claude не вышел за ${SLEEP_EXIT_MS} мс — сон отменён, вкладка работает как была`),
      ...(q && q.length ? [feed(q.join(''))] : []),
    ],
  };
}

/**
 * Дерево вышло: вкладка спит. Режимы мыши и фокуса снять, строку «спит» — в копию экрана и окнам. Придержанный ввод
 * будит сразу.
 */
export function fellAsleep(t: SleepTab, code: number): SleepStep {
  return {
    patch: { busyTimer: null, sleep: 'asleep' },
    actions: [
      dropTimer('sleep-stuck'),
      // The process is gone: the timers that belong to it go with it (design note §7a [D]).
      ...PTY_TIMERS.map(dropTimer),
      logLine(`терминал ${t.sid}: claude уснул (код ${code}), экран оставлен, разбудит ввод`),
      // Область прокрутки (DECSTBM) Claude — сбросить, иначе строка встанет внутрь его рамки; курсор — в последний ряд.
      output(
        `\x1b[?1004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?6l\x1b[r\x1b[${t.rows};1H\x1b[0m\r\n\x1b[2m[${t.wakeNote}]\x1b[0m`,
      ),
      broadcast({ ev: 'updated', session: tabInfo({ ...t, sleep: 'asleep' }) }),
      ...(t.wakeQ && t.wakeQ.length ? [wakeUp()] : []),
    ],
  };
}
