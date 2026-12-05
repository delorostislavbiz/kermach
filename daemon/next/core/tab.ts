// A tab as data (plan 03 S7.6): everything the rules of a tab read and change, in one immutable record. A rule
// returns a patch; the owner of the tab makes a new record from it. What cannot be data — the process, the copy of
// the screen, the subscribers, the timers — is not here.
import type { TabDesc } from './tab-info.ts';
import { STARTING, type Life } from './life.ts';

/** Рецепт пробуждения от окна (t1751): программа и аргументы с --resume. Нет --resume — рецепта нет. */
export interface WakeRecipe {
  readonly file: string;
  readonly args: string[];
  readonly env: Record<string, string> | undefined;
  readonly note: string;
}

export interface Tab {
  readonly sid: string;
  /** Описание вкладки: переживает перезапуск окна, пишется в sessions.json. */
  readonly desc: TabDesc;
  readonly cols: number;
  readonly rows: number;
  /** По окну spawnFrom..spawnTo terminate сверит, что номер свой (t141). */
  readonly spawnFrom: number;
  readonly spawnTo: number;
  // Сон (t1751). wake — рецепт пробуждения от окна, только в памяти (env в sessions.json не пишется).
  // sleep: '' — не спит, 'going' — дерево гасится, 'asleep' — спит. wakeQ — придержанный ввод, пока claude не поднялся.
  readonly wake: WakeRecipe | null;
  /** Стадия жизни вкладки: запуск, работа, сон, пробуждение, закрытие, конец — и придержанный ввод (core/life.ts). */
  readonly life: Life;
  // Последний настоящий ввод (мс). draft — набран текст без Enter: claude --resume его не вернёт.
  readonly inputAt: number;
  readonly draft: boolean;
  readonly wokeAt: number;
  // Последний вывод и последняя строка состояния (мс) — по ним видно, что проснувшийся claude готов к вводу.
  readonly outAt: number;
  readonly statusAt: number;
  /** Почему вкладку не усыпили в прошлый раз — в журнал один раз на причину. */
  readonly sleepSkip: string;
  // Прогрев (t1826): warmAt — когда слали последний (мс); warmTurn — идёт ход прогрева; warmSkip — причина пропуска для журнала.
  // hand — claude запущен руками (t2029): конец хода по заголовку; busy — спиннер этого хода уже был.
  readonly warmAt: number;
  readonly warmTurn: { at: number; hand?: boolean; busy?: boolean } | null;
  readonly warmSkip: string;
  /** Что окно показывает у значка ♨ (t2046). Не в desc — в sessions.json не пишется. */
  readonly warmLast: { how: 'sent' | 'skip'; why: string; at: number } | null;
  readonly warmMiss: number;
  /** Журнал разговора из хуков — по нему узнаётся версия Claude. */
  readonly transcript: string;
  // Не в desc — в sessions.json не пишутся: после перезапуска демона они уже неправда.
  /** Последнее событие хука. */
  readonly hook: Record<string, any> | null;
  /** Последняя команда агенту и начало его ответа (t1469), секреты скрыты. */
  readonly prompt: { text: string; at: string } | null;
  readonly reply: { text: string; at: string; ask?: string } | null;
  /** Значения, скрытые в командах вкладки (t1853). */
  readonly cmdSecrets: ReadonlySet<string>;
  /** «Не смотрел» (t1470). */
  readonly unseen: boolean;
  /** Состояние агента (t13): 'working' | 'waiting' | 'done' | 'error' | ''. */
  readonly state: string;
  /** Чем поставлено состояние (by): повтор того же от хука и OSC 9 Codex рассылается один раз (t1210). */
  readonly stateBy: string;
  readonly stateAt: string;
  /** Агент, запущенный руками в простом терминале (t1858): его узнаёт окно и сообщает командой runs. */
  readonly runs: string;
  /** Что прислало окно, как есть. */
  readonly runsKind: string;
  /** Меню Codex до разговора («Hooks need review», t1210) стоит на экране. */
  readonly menu: boolean;
  /** До этого времени спиннер в заголовке не значит «работает» (SETTLE_MS). */
  readonly settleUntil: number;
  /** Когда началось «работает» (мс) — для звука «готов» у агентов без хуков (LOUD_WORK_MS). */
  readonly workingAt: number;
  // Строка хода Codex (CODEX_BUSY, t609): с какого времени видна и с какого её нет (мс, 0 — не так), видели ли её в этом «работает».
  readonly busyOn: number;
  readonly busyOff: number;
  readonly busySeen: boolean;
  /** Ряд экрана, где строку хода видели последний раз (-1 — не видели после сброса или смены размера). */
  readonly busyRow: number;
  /** Когда был последний вывод (мс). */
  readonly dataAt: number;
  /** The look at the turn line that is planned: its number; null — none, or it was reset. */
  readonly busyTimer: number | null;
  /** The number of the last planned look. */
  readonly busyStarted: number;
  readonly busyDue: number;
  /** Когда сменился номер разговора Claude (мс). */
  readonly claudeIdAt: number;
  /** Искали ли номер разговора Codex в журналах (codexRollout, t777): один раз на вкладку. */
  readonly codexLooked: boolean;
  /** Когда в вкладку последний раз ввели Enter (мс): с него идёт ход, журнал своего Codex пишется после (t1057). */
  readonly enterAt: number;
  // Незаказанная прокрутка альтернативного экрана (t1464).
  readonly joltCalm: number;
  /** What the timers of the tab need when they are due: the process the timer was started for, the start of a wake-up. */
  readonly warmEnterGen: number;
  readonly sleepGen: number;
  readonly wakeGen: number;
  readonly wakeT0: number;
  readonly wakeInputGen: number;
  /** The generation of the terminal process: 1 for the first one, the next number at every wake-up. */
  readonly gen: number;
  // На вопрос DA1 при запуске отвечает da1Step.
  readonly da1Tail: string;
  readonly da1Until: number;
}

/** What a new tab is given; the rest starts empty. */
export type NewTab = Pick<Tab, 'sid' | 'desc' | 'cols' | 'rows' | 'wake' | 'inputAt'>;

const NO_SECRETS: ReadonlySet<string> = new Set<string>();

/** A tab that has just been asked for: no process yet, nothing known about the agent. */
export const newTab = (o: NewTab): Tab => ({
  sid: o.sid,
  desc: o.desc,
  cols: o.cols,
  rows: o.rows,
  spawnFrom: 0,
  spawnTo: 0,
  wake: o.wake,
  life: STARTING,
  inputAt: o.inputAt,
  draft: false,
  wokeAt: 0,
  outAt: 0,
  statusAt: 0,
  sleepSkip: '',
  warmAt: 0,
  warmTurn: null,
  warmSkip: '',
  warmLast: null,
  warmMiss: 0,
  transcript: '',
  hook: null,
  prompt: null,
  reply: null,
  cmdSecrets: NO_SECRETS,
  unseen: false,
  state: '',
  stateBy: '',
  stateAt: '',
  runs: '',
  runsKind: '',
  menu: false,
  settleUntil: 0,
  workingAt: 0,
  busyOn: 0,
  busyOff: 0,
  busySeen: false,
  busyRow: -1,
  dataAt: 0,
  busyTimer: null,
  busyStarted: 0,
  busyDue: 0,
  claudeIdAt: 0,
  codexLooked: false,
  enterAt: 0,
  joltCalm: 0,
  warmEnterGen: 0,
  sleepGen: 0,
  wakeGen: 0,
  wakeT0: 0,
  wakeInputGen: 0,
  gen: 0,
  da1Tail: '',
  da1Until: 0,
});

/** Рецепт пробуждения от окна (t1751): программа и аргументы с --resume. Нет --resume — рецепта нет. */
export function wakeRecipe(w: any): WakeRecipe | null {
  if (
    !w ||
    typeof w !== 'object' ||
    typeof w.file !== 'string' ||
    !w.file ||
    !Array.isArray(w.args) ||
    !w.args.includes('--resume')
  )
    return null;
  const env = w.env && typeof w.env === 'object' ? (w.env as Record<string, string>) : undefined;
  return {
    file: w.file,
    args: w.args.map(String),
    env,
    note: String(w.note || 'спит — нажмите клавишу').slice(0, 200),
  };
}
