// Domain (plan 7.3): one terminal — a pty, a copy of its screen, its description and the state of the agent in it.
// PORTED from the Session class of daemon/daemon.js (Russian comments and ticket numbers kept): description fields,
// spawn options and arguments, pidReady, the DA1 answer, read (text and ansi), input, attach with a snapshot and held
// output, resize with the cursor kept, the title and autoTitle, agent states by hook, title, OSC 9, input and the Codex
// turn line, `runs`, redraw of a scrolled alternate screen (t1464), the tab log (meta.logPath), tree kill, group kill
// outside Windows, sleep and wake of a Claude tab (t1751), cache warm (t1826), the Codex rollout
// fallback (t777).
/* eslint-disable no-control-regex */
import crypto from 'node:crypto';
import { tabAgent, tabInfo, warmOn, type TabView } from '../core/tab-info.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import platform from '../../platform.js';
import { tabEnv } from '../core/tab-env.ts';
import { ptyArgs } from '../core/pty-args.ts';
import { busyLineRow, busyStep, busyStopped, menuShown, type BusyScreen } from '../core/codex-busy.ts';
import { makeKeepCursor, type KeepCursor } from '../core/keep-cursor.ts';
import type { PtyApi, PtyHandle } from '../infra/Pty.ts';
import type { ScreenApi, ScreensApi } from '../infra/Screen.ts';
import { boxWhy, bufferRows, inputBox } from '../core/input-box.ts';
import {
  BG_TASKS,
  LIMIT_LINE,
  NOT_INPUT,
  SLEEP_EXIT_MS,
  WAKE_ENTER_MS,
  WAKE_MAX_MS,
  WAKE_QUIET_MS,
  WAKE_STATUS_MS,
  WARM_MISS_LOG,
  WARM_TEXT,
  WARM_TURN_MS,
  BUSY_LOOK_MS,
  CODEX_ASK,
  DA1_MS,
  DA1_QUERIES,
  DA1_REPLY,
  JOLT_CALM_MS,
  JOLT_QUIET_MS,
  JOLT_STEP_MS,
  SETTLE_MS,
  TITLE_FRAME,
  TITLE_ICON,
  TITLE_RULES,
} from '../core/state-rules.ts';
import type { LogFn } from '../infra/Log.ts';
import { kindChanged, runsChanged, setState as nextState, titleSignal, type AgentModel } from '../core/agent-state.ts';
import type { TabAction } from '../core/actions.ts';
import { hookStep } from '../core/hook-step.ts';
import type { ProcessTreeApi } from '../infra/ProcessTree.ts';
import type { TabTimers } from './TabRuntime.ts';

// Сколько строк прокрутки хранит копия экрана — как в daemon.js.
const SCROLLBACK = 5000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Версия Claude — из хвоста журнала разговора: столько байт читаем с конца (t2046).
const TRANSCRIPT_TAIL = 64 * 1024;

/** Версия Claude из журнала разговора: последнее поле version в хвосте файла; '' — не узнал. */
function transcriptVersion(file: string): string {
  if (typeof file !== 'string' || !file.endsWith('.jsonl')) return '';
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, TRANSCRIPT_TAIL);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    const all = [...buf.toString('utf8').matchAll(/"version"\s*:\s*"(\d+\.\d+\.\d+[^"]*)"/g)];
    return all.length ? (all[all.length - 1]![1] ?? '') : '';
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // уже закрыт
      }
    }
  }
}

/** Рецепт пробуждения от окна (t1751): программа и аргументы с --resume. Нет --resume — рецепта нет. */
export interface WakeRecipe {
  readonly file: string;
  readonly args: string[];
  readonly env: Record<string, string> | undefined;
  readonly note: string;
}
function wakeRecipe(w: any): WakeRecipe | null {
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

/** Кому терминал отвечает и шлёт вывод: соединение клиента, как его видит домен. */
export interface Peer {
  readonly send: (msg: unknown) => void;
  readonly reply: (id: unknown, extra?: object) => void;
  readonly fail: (id: unknown, error: string) => void;
}
/**
 * What can happen to a tab not by a command of a client, as data (plan 03 S7, design note §3). A signal waits in the
 * inbox of the daemon and is applied by `Session.apply`, in the order it came. A signal of the terminal process
 * carries the generation of the process it belongs to: the tab starts a new process when it wakes up, and what
 * the old one still sends is nobody's.
 */
export type TabSignal =
  | { readonly _tag: 'PtyOutput'; readonly gen: number; readonly data: string }
  | { readonly _tag: 'PtyPid'; readonly gen: number; readonly at: number }
  | { readonly _tag: 'PtyExited'; readonly gen: number; readonly code: number }
  | { readonly _tag: 'Woke'; readonly gen: number }
  | { readonly _tag: 'TitleChanged'; readonly title: string }
  | { readonly _tag: 'Osc9'; readonly data: string }
  | { readonly _tag: 'AltScrolled' }
  /** A named timer of the tab is due. `token` names the start of the timer: a replaced or cancelled start does nothing. */
  | { readonly _tag: 'TimerFired'; readonly name: string; readonly token: number }
  /** The screen has parsed everything written before the look at the turn line of Codex that `seq` names. */
  | { readonly _tag: 'BusyLooked'; readonly seq: number };

/** The name of a signal in the log line of a failed signal and in tests. */
export const signalName = (sig: TabSignal): string => {
  switch (sig._tag) {
    case 'PtyOutput':
      return 'output';
    case 'PtyPid':
      return 'pid';
    case 'PtyExited':
      return 'exit';
    case 'Woke':
      return 'woke';
    case 'TitleChanged':
      return 'title';
    case 'Osc9':
      return 'osc9';
    case 'AltScrolled':
      return 'scroll';
    case 'TimerFired':
      return sig.name;
    case 'BusyLooked':
      return 'busy-look';
  }
};

export interface SessionDeps {
  /** Процесс терминала (infra/Pty.ts) и копия экрана (infra/Screen.ts). */
  readonly pty: PtyApi;
  readonly screens: ScreensApi;
  readonly log: LogFn;
  /** Гашение дерева процессов терминала (infra/ProcessTree.ts). */
  readonly tree: ProcessTreeApi;
  readonly hookToken: string;
  readonly hookPort: () => string;
  readonly onExit: (s: Session, code: number) => void;
  /**
   * The time of the daemon (plan 03 S5): every rule of the tab reads it here. Two things stay on the system clock,
   * because they are compared with times the system gives: the window of the process start and the dates of files.
   */
  readonly now: () => number;
  /**
   * Очередь сигналов демона (plan 7.3, one inbox): всё, что меняет вкладку не из команды клиента, — вывод и выход
   * процесса, заголовок, OSC 9, прокрутка, срок таймера, готовый номер процесса — приходит сюда и применяется тем же
   * потоком, что и команды, в порядке прихода. `what` — имя сигнала для журнала и тестов.
   */
  readonly post: (s: Session, sig: TabSignal) => void;
  /**
   * The named timers of this tab (plan 03 S4): they belong to the lifetime of the tab (domain/TabRuntime.ts) and end
   * with it. A due timer is applied by the dispatcher, like every other signal of the tab.
   */
  readonly timers: TabTimers;
  /**
   * What must end with the tab (plan 03 S4): the release runs when the lifetime of the tab is closed. The tab
   * registers its terminal process under `pty`; a new process replaces the old registration.
   */
  readonly onClose: (name: string, release: () => void | Promise<void>) => void;
  /** Событие всем готовым клиентам. */
  readonly broadcast: (msg: unknown) => void;
  readonly saveSessions: () => void;
  readonly shuttingDown: () => boolean;
  /** Терминал ещё в списке демона. */
  readonly alive: (s: Session) => boolean;
  /** Порог сна вкладок Claude в минутах (t1751): 0 — не усыплять. Меняется командой sleep. */
  readonly sleepMin: () => number;
  /** Прогрев кеша (t1826): пауза между прогревами и предел от последнего настоящего хода, мс. */
  readonly warmMs: number;
  readonly warmMaxMs: number;
  /** Все терминалы демона — чтобы не взять номер разговора, занятый другой живой вкладкой. */
  readonly all: () => Iterable<Session>;
  /** Ошибка запуска терминала словами для человека. */
  readonly spawnError: (msg: string) => string;
}
let attachSeq = 0;

/** Timers that belong to the current terminal process, not to the tab: they stop when the process is replaced. */
const PTY_TIMERS = ['busy-timer', 'jolt', 'jolt-back', 'warm-enter'] as const;

export class Session {
  readonly sid = crypto.randomUUID();
  readonly desc: Record<string, any>;
  cols: number;
  rows: number;
  private readonly screen: ScreenApi;
  readonly term: any;
  private readonly keep: KeepCursor;
  /** Подписчики на вывод. held — придержанный вывод, пока готовится снимок; null — вывод идёт сразу. */
  readonly subs = new Map<Peer, { held: string[] | null; attachId: number }>();
  // pty, pidReady и окно запуска меняются при пробуждении (spawnPty).
  pty!: PtyHandle;
  pidReady: Promise<void> = Promise.resolve();
  spawnFrom = 0;
  spawnTo = 0;
  // Сон (t1751). wake — рецепт пробуждения от окна, только в памяти (env в sessions.json не пишется).
  // sleep: '' — не спит, 'going' — дерево гасится, 'asleep' — спит. wakeQ — придержанный ввод, пока claude не поднялся.
  private readonly wake: WakeRecipe | null;
  sleep: '' | 'going' | 'asleep' = '';
  private wakeQ: string[] | null = null;
  // Последний настоящий ввод (мс). draft — набран текст без Enter: claude --resume его не вернёт.
  private inputAt = 0;
  private draft = false;
  private wokeAt = 0;
  // Последний вывод и последняя строка состояния (мс) — по ним видно, что проснувшийся claude готов к вводу.
  private outAt = 0;
  statusAt = 0;
  /** Почему вкладку не усыпили в прошлый раз — в журнал один раз на причину. */
  private sleepSkip = '';
  // Прогрев (t1826): warmAt — когда слали последний (мс); warmTurn — идёт ход прогрева; warmSkip — причина пропуска для журнала.
  // hand — claude запущен руками (t2029): конец хода по заголовку; busy — спиннер этого хода уже был.
  private warmAt = 0;
  warmTurn: { at: number; hand?: boolean; busy?: boolean } | null = null;
  private warmSkip = '';
  /** Что окно показывает у значка ♨ (t2046). Не в desc — в sessions.json не пишется. */
  private warmLast: { how: 'sent' | 'skip'; why: string; at: number } | null = null;
  private warmMiss = 0;
  /** Журнал разговора из хуков — по нему узнаётся версия Claude. */
  transcript = '';
  /** Номер корня виден: только после этого терминал есть в list. */
  ready = false;
  /** Терминал закрыли командой kill — выход с любым кодом не ошибка. */
  killed = false;
  // Не в desc — в sessions.json не пишутся: после перезапуска демона они уже неправда.
  /** Последнее событие хука. */
  hook: Record<string, any> | null = null;
  /** Последняя команда агенту и начало его ответа (t1469), секреты скрыты. */
  prompt: { text: string; at: string } | null = null;
  reply: { text: string; at: string; ask?: string } | null = null;
  /** Значения, скрытые в командах вкладки (t1853). */
  cmdSecrets: ReadonlySet<string> = new Set<string>();
  /** «Не смотрел» (t1470). */
  unseen = false;
  /** Состояние агента (t13): 'working' | 'waiting' | 'done' | 'error' | ''. */
  state = '';
  /** Чем поставлено состояние (by): повтор того же от хука и OSC 9 Codex рассылается один раз (t1210). */
  stateBy = '';
  stateAt = '';
  /** Агент, запущенный руками в простом терминале (t1858): его узнаёт окно и сообщает командой runs. */
  runs = '';
  /** Что прислало окно, как есть. */
  runsKind = '';
  /** Меню Codex до разговора («Hooks need review», t1210) стоит на экране. */
  private menu = false;
  /** До этого времени спиннер в заголовке не значит «работает» (SETTLE_MS). */
  settleUntil = 0;
  /** Когда началось «работает» (мс) — для звука «готов» у агентов без хуков (LOUD_WORK_MS). */
  private workingAt = 0;
  // Строка хода Codex (CODEX_BUSY, t609): с какого времени видна и с какого её нет (мс, 0 — не так), видели ли её в этом «работает».
  private busyOn = 0;
  private busyOff = 0;
  private busySeen = false;
  /** Ряд экрана, где строку хода видели последний раз (-1 — не видели после сброса или смены размера). */
  private busyRow = -1;
  /** Когда был последний вывод (мс). */
  private dataAt = 0;
  /** A look at the busy line is on its way: from the start of the timer `busy-timer` until the look is applied. */
  /** The look at the turn line that is planned: its number; null — none, or it was reset. */
  private busyTimer: number | null = null;
  /** The number of the last planned look. */
  private busyStarted = 0;
  private busyDue = 0;
  /** Когда сменился номер разговора Claude (мс). */
  claudeIdAt = 0;
  /** Искали ли номер разговора Codex в журналах (codexRollout, t777): один раз на вкладку. */
  private codexLooked = false;
  /** Когда в вкладку последний раз ввели Enter (мс): с него идёт ход, журнал своего Codex пишется после (t1057). */
  enterAt = 0;
  // Незаказанная прокрутка альтернативного экрана (t1464).
  private joltCalm = 0;
  // На вопрос DA1 при запуске отвечает answerDa1.
  /** What the timers of the tab need when they are due: the process the timer was started for, the start of a wake-up. */
  private warmEnterGen = 0;
  private sleepGen = 0;
  private wakeGen = 0;
  private wakeT0 = 0;
  private wakeInputGen = 0;
  /** The generation of the terminal process: 1 for the first one, the next number at every wake-up. */
  private gen = 0;
  /** Who waits for the number of the process of a generation (`pidReady`). */
  private readonly pidWaits = new Map<number, () => void>();
  private da1Tail = '';
  private da1Until = 0;

  constructor(
    o: any,
    private readonly deps: SessionDeps,
  ) {
    this.inputAt = deps.now();
    const cols = Number(o.cols) || 120;
    const rows = Number(o.rows) || 30;
    const cwd = o.cwd || platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() });
    if (!o.file) throw new Error('не указана программа (file)');
    this.cols = cols;
    this.rows = rows;
    // Описание вкладки: переживает перезапуск окна, пишется в sessions.json.
    this.desc = {
      sid: this.sid,
      project: o.project || '',
      title: o.title || '',
      color: o.color || '',
      icon: o.icon || '',
      cwd,
      file: o.file,
      args: Array.isArray(o.args) ? o.args : [],
      meta: o.meta || {},
      createdAt: new Date().toISOString(),
      autoTitle: String(o.autoTitle || ''),
      titleManual: !!o.titleManual,
    };
    const { log } = deps;
    // Копия экрана: infra/Screen.ts.
    this.screen = deps.screens.make({
      cols,
      rows,
      scrollback: SCROLLBACK,
      // Колбэки xterm идут из разбора вывода: состояние вкладки они не меняют, а ставят сигнал.
      onTitle: (title) => this.deps.post(this, { _tag: 'TitleChanged', title }),
      onOsc9: (d) => {
        // Ответ xterm нужен сразу: наша ли это последовательность, решает вид вкладки на момент разбора.
        if (!this.ownsOsc9(d)) return false;
        this.deps.post(this, { _tag: 'Osc9', data: d });
        return true;
      },
      onScroll: () => {
        // Буфер читается сейчас: к применению сигнала экран уже другой.
        if (this.altScrolled()) this.deps.post(this, { _tag: 'AltScrolled' });
      },
    });
    this.term = this.screen.term;
    this.keep = makeKeepCursor(log);

    this.wake = wakeRecipe(o.wake);
    this.spawnPty(o.file, ptyArgs(this.desc.args, process.platform), o.env);
  }

  /**
   * Запустить процесс терминала: при создании и при пробуждении (t1751). Обработчики привязаны к своему pty:
   * поздний выход прежнего не трогает новый.
   */
  private spawnPty(file: string, args: string | string[], env: Record<string, string> | undefined): void {
    this.da1Tail = '';
    this.da1Until = this.deps.now() + DA1_MS;
    // По окну spawnFrom..spawnTo terminate сверит, что номер свой (t141). Конец окна — время, когда номер стал виден (pidReady).
    this.spawnFrom = Date.now();
    const gen = ++this.gen;
    const p = this.deps.pty.spawn({
      file,
      args,
      cols: this.cols,
      rows: this.rows,
      cwd: this.desc.cwd,
      env: tabEnv({
        env: process.env,
        extra: env,
        platform: process.platform,
        hookToken: this.deps.hookToken,
        tabKey: this.sid,
        hookPort: this.deps.hookPort(),
      }),
      sid: this.sid,
    });
    this.pty = p;
    this.spawnTo = Date.now();
    // The process belongs to the lifetime of the tab: a tab that is closed while its process still runs takes the
    // tree with it. In the ordinary order (the process exits, then the tab is closed) there is nothing left to do.
    this.deps.onClose('pty', () => {
      if (this.pty !== p || this.ptyExited) return;
      return this.killTree();
    });
    // Свой ли ещё этот pty, сверяется, когда сигнал применяется, а не когда пришёл: между ними вкладку могли разбудить.
    this.pidReady = p.pidReady.then(
      ({ at }) =>
        new Promise<void>((resolve) => {
          this.pidWaits.set(gen, resolve);
          this.deps.post(this, { _tag: 'PtyPid', gen, at });
        }),
    );
    p.onData((data: string) => this.deps.post(this, { _tag: 'PtyOutput', gen, data }));
    // Остатки node-pty у вышедшего терминала закрывает infra/Pty.ts (t1752) — до этого обработчика.
    p.onExit((code) => this.deps.post(this, { _tag: 'PtyExited', gen, code }));
  }

  /**
   * Apply a signal of this tab: called by the dispatcher of the daemon, in the order the signals came. Whether a
   * signal of the terminal process still belongs to the process of the tab is checked here, when it is applied, not
   * when it came: between the two the tab may have started another process.
   */
  apply(sig: TabSignal): void {
    switch (sig._tag) {
      case 'PtyPid': {
        if (sig.gen === this.gen) this.spawnTo = sig.at;
        // The wait for the number ends for the process it was started for, the current one or not.
        const done = this.pidWaits.get(sig.gen);
        this.pidWaits.delete(sig.gen);
        return done?.();
      }
      case 'PtyOutput':
        if (sig.gen === this.gen) this.onData(sig.data);
        return;
      case 'PtyExited':
        if (sig.gen !== this.gen) return;
        // Усыпляемый claude вышел (t1751): вкладка, копия экрана и подписки остаются.
        if (this.sleep === 'going' && !this.killed) return this.fellAsleep(sig.code);
        return this.deps.onExit(this, sig.code);
      case 'Woke':
        if (sig.gen !== this.gen) return;
        this.deps.log(`терминал ${this.sid}: claude поднялся, pid ${this.pty.pid || 'не появился'}`);
        return this.deps.broadcast({ ev: 'updated', session: this.info() });
      case 'TitleChanged':
        return this.onTitle(sig.title);
      case 'Osc9':
        return this.onOsc9(sig.data);
      case 'AltScrolled':
        return this.onAltScroll();
      case 'TimerFired':
        // Whether this start of the timer still counts is asked when the signal is applied: the timer may have been
        // cancelled or started again while the signal waited. A one-shot timer leaves the list before its handler,
        // so the handler can start it again.
        if (this.deps.timers.take(sig.name, sig.token)) this.onTimer(sig.name);
        return;
      case 'BusyLooked':
        // busyReset между таймером и взглядом стирает номер — тогда взгляд устарел (t637).
        if (this.busyTimer !== sig.seq) return;
        this.busyTimer = null;
        try {
          if (this.deps.alive(this) && this.agent === 'codex') this.busyState();
        } catch (e) {
          this.deps.log(`терминал ${this.sid}: строка хода не разобрана: ${(e as Error)?.stack || e}`);
        }
        return;
    }
  }

  /** Таймер: через ms (every — каждые ms) в очередь встаёт сигнал. Снятый таймер не срабатывает, даже если его сигнал уже в очереди. */
  private later(what: string, ms: number, every = false): void {
    this.deps.timers.start(what, ms, every);
  }

  /** A timer of the tab is due and its start still counts. What the handlers need is in the fields of the tab. */
  private onTimer(name: string): void {
    switch (name) {
      case 'warm-enter':
        if (this.gen === this.warmEnterGen && !this.ptyExited) this.pty.write('\r');
        return;
      case 'sleep-stuck':
        return this.sleepStuck();
      case 'wake-look':
        return this.wakeLook();
      case 'wake-input':
        return this.wakeStep();
      case 'busy-timer': {
        // Экран читается после пустой записи: к этому моменту весь вывод до неё разобран. Колбэк только ставит сигнал.
        const seq = this.busyStarted;
        this.term.write('', () => this.deps.post(this, { _tag: 'BusyLooked', seq }));
        return;
      }
      case 'jolt':
        return this.jolt();
      case 'jolt-back':
        return this.joltBack();
    }
  }

  private drop(what: string): void {
    this.deps.timers.cancel(what);
  }

  /** Вид вкладки-агента: claude, codex, credits, имя из agent:<имя>; '' — обычный терминал. */
  get agent(): string {
    return tabAgent(this.desc);
  }

  /** Чьё состояние показывает вкладка: агент вкладки или агент, запущенный руками. */
  get stateAgent(): string {
    return this.agent || this.runs;
  }

  info(): Record<string, any> {
    return tabInfo(this.view());
  }

  /**
   * A hook event of this tab (domain/hooks.ts chose the tab): the rules are core/hook-step.ts, here the fields are
   * changed and the list of actions is run. `reply` — the tail of the transcript, if it had to be read.
   */
  onHook(source: string, e: unknown, reply?: string): void {
    const step = hookStep(
      {
        ...this.view(),
        ...this.model(),
        hook: this.hook,
        statusAt: this.statusAt,
        claudeIdAt: this.claudeIdAt,
        transcript: this.transcript,
        cmdSecrets: this.cmdSecrets,
      },
      source,
      e,
      // Two clocks on purpose: the time of the turn, and the system clock for `claudeIdAt`.
      { now: this.deps.now(), wall: Date.now() },
      reply,
    );
    if (step.meta) this.desc.meta = step.meta;
    Object.assign(this, step.patch);
    this.run(step.actions);
  }

  /** The tab as the windows see it (the input of `tabInfo`). */
  private view(): TabView {
    return {
      desc: this.desc,
      sleep: this.sleep,
      pid: this.pty.pid,
      cols: this.cols,
      rows: this.rows,
      attached: this.subs.size,
      hook: this.hook,
      state: this.state,
      stateAt: this.stateAt,
      prompt: this.prompt,
      reply: this.reply,
      unseen: this.unseen,
      runs: this.runs,
      runsKind: this.runsKind,
      warmLast: this.warmLast,
    };
  }

  /** Ввод из окна или от плагина (write). Спящей вкладке и пока claude поднимается — придержать; иначе — в процесс. */
  input(d: string): void {
    if (this.sleep || this.wakeQ) return this.hold(d);
    this.feed(d);
  }

  /** Ввод — в процесс, с отметками состояния и времени. */
  private feed(d: string): void {
    this.onInput(d);
    if (d.includes('\r')) this.enterAt = this.deps.now();
    this.noteInput(d);
    this.pty.write(d);
  }

  /**
   * Отметить настоящий ввод (t1751): время и набранный без Enter текст. Фокус, мышь и ответы терминала — не ввод.
   * draft снимают Enter и Ctrl+C (Claude очищает поле); стёртый Backspace текст draft не снимает — вкладка тогда просто не уснёт.
   */
  private noteInput(d: string): void {
    const real = d.replace(NOT_INPUT, '');
    if (!real) return;
    this.inputAt = this.deps.now();
    // Человек отправил своё (Enter) или прервал (Ctrl+C) во время прогрева (t1826) — дальше обычный ход, не прячем.
    // Буквы без Enter ход прогрева не снимают: иначе его «ок» ушёл бы окнам как ответ со звуком; набранное держит draft.
    if (this.warmTurn && /[\r\x03]/.test(real)) this.warmTurn = null;
    if (/[\r\x03]/.test(real)) this.draft = false;
    const tail = real.split(/[\r\x03]/).pop() || '';
    if (/[^\x00-\x1f\x7f]/.test(tail.replace(/\x1b\[[\d;?]*[A-Za-z~]|\x1bO[A-Za-z]|\x1b./g, ''))) this.draft = true;
  }

  /** Придержать ввод спящей или просыпающейся вкладки; спящую — будить. Фокус и мышь не будят. */
  private hold(d: string): void {
    const real = d.replace(NOT_INPUT, '');
    if (!real) return;
    (this.wakeQ || (this.wakeQ = [])).push(real);
    this.inputAt = this.deps.now();
    if (this.sleep === 'asleep') this.wakeUp();
  }

  /**
   * Пора ли усыпить (t1751, таймер демона). Только Claude по подписке с рецептом и номером разговора, «готово» дольше порога
   * от позднего из «готово», последнего ввода и пробуждения; без набранного текста, фоновых задач и строки лимита на экране.
   */
  maySleep(now: number): void {
    const { log } = this.deps;
    const sleepMin = this.deps.sleepMin();
    if (
      !(sleepMin > 0) ||
      this.sleep ||
      this.wakeQ ||
      !this.ready ||
      !this.wake ||
      this.agent !== 'claude' ||
      this.state !== 'done' ||
      this.killed ||
      this.ptyExited
    )
      return;
    if (!UUID.test(String((this.desc.meta || {}).claudeSessionId || ''))) return;
    if (now - this.humanAt() < sleepMin * 60000) return;
    // Прогрев включён (t1826): не усыпляем, пока не вышел его предел.
    if (this.warmOn() && !this.warmOver(now)) return;
    if (this.warmOn() && this.warmSkip !== 'предел') {
      this.warmSkip = 'предел';
      log(`терминал ${this.sid}: прогрев — вышел предел ${this.deps.warmMaxMs / 3600000} ч, больше не грею`);
    }
    const why = this.draft ? 'в поле набран текст без Enter' : this.sleepBlock();
    if (why) {
      if (this.sleepSkip !== why) {
        this.sleepSkip = why;
        log(`терминал ${this.sid}: «готово» дольше ${sleepMin} мин, но не усыпляю — ${why}`);
      }
      return;
    }
    this.sleepSkip = '';
    this.fallAsleep(sleepMin);
  }

  /** Последний настоящий ход, ввод или пробуждение (мс). Ход прогрева stateAt не двигает. */
  private humanAt(): number {
    return Math.max(Date.parse(this.stateAt) || 0, this.inputAt, this.wokeAt);
  }

  /** Прогрев кеша включён у вкладки (t1826). */
  private warmOn(): boolean {
    return warmOn(this.desc);
  }

  /** Вышел ли предел прогрева. */
  private warmOver(now: number): boolean {
    return this.deps.warmMaxMs > 0 && now - this.humanAt() >= this.deps.warmMaxMs;
  }

  /**
   * Чей claude греть (t2029): 'tab' — вкладка Claude (хуки, номер разговора); 'hand' — claude, запущенный руками в простом
   * терминале (runs, t1858). У второго нет хуков и номера разговора: состояние и конец хода прогрева — только по заголовку.
   */
  private warmBy(): 'tab' | 'hand' | '' {
    if (this.agent === 'claude') return 'tab';
    return !this.agent && this.runs === 'claude' ? 'hand' : '';
  }

  /**
   * Пора ли греть (t1826, таймер демона). Только Claude в «готово», не спит, без набранного текста, меню, фоновых задач и строки лимита.
   * Вкладка Claude — с номером разговора. И вкладка Claude, и Claude, запущенный руками (t2029), — только когда внизу экрана
   * пустое поле ввода (inputBox): вопросы «разрешить?» без хуков не видны, по заголовку они тоже «готово», и Enter прогрева выбрал бы пункт.
   * У вкладки Claude (t2039) стрелка вверх и Ctrl+R не ставят draft, а /model и /rewind открывают выбор без хуков: без поля текст
   * прогрева уходил вместе с прошлой командой, в поиск или Enter-ом в выбор.
   * Пауза — warmMs от позднего из настоящего хода, ввода и прошлого прогрева.
   */
  mayWarm(now: number): void {
    const { log, warmMs, warmMaxMs } = this.deps;
    if (this.warmTurn && now - this.warmTurn.at >= WARM_TURN_MS) {
      log(`терминал ${this.sid}: ход прогрева идёт дольше ${WARM_TURN_MS / 1000} с — больше не прячу его`);
      this.warmTurn = null;
    }
    const by = this.warmBy();
    // Отметка у значка (t2046): прогрев выключен — снять; пропуск, после которого человек работал, — уже неправда.
    if (this.warmLast && (!this.warmOn() || (this.warmLast.how === 'skip' && this.humanAt() > this.warmLast.at)))
      this.showWarm(null, now);
    if (
      !this.warmOn() ||
      this.warmTurn ||
      this.sleep ||
      this.wakeQ ||
      !this.ready ||
      !by ||
      this.state !== 'done' ||
      this.menu ||
      this.killed ||
      this.ptyExited
    ) {
      // Срок прогрева вышел, а Claude всё ещё отвечает или ждёт ответа на вопрос (t2046) — только отметка.
      if (
        this.warmOn() &&
        by &&
        !this.warmTurn &&
        !this.sleep &&
        !this.wakeQ &&
        this.ready &&
        !this.killed &&
        !this.ptyExited &&
        (this.state === 'working' || this.state === 'waiting') &&
        now - Math.max(this.humanAt(), this.warmAt) >= warmMs
      )
        this.showWarm('skip', now, this.state === 'working' ? 'answer' : 'ask');
      return;
    }
    if (by === 'tab' && !UUID.test(String((this.desc.meta || {}).claudeSessionId || ''))) return;
    if (now - Math.max(this.humanAt(), this.warmAt) < warmMs) return;
    if (this.warmOver(now)) {
      if (this.warmSkip !== 'предел') {
        this.warmSkip = 'предел';
        log(`терминал ${this.sid}: прогрев — вышел предел ${warmMaxMs / 3600000} ч, больше не грею`);
      }
      this.showWarm('skip', now, 'over');
      return;
    }
    const block = this.draft ? '' : this.sleepBlock();
    const rows = bufferRows(this.term.buffer.active);
    const why = this.draft
      ? 'в поле набран текст без Enter'
      : block || (!inputBox(rows) ? 'внизу экрана нет пустого поля ввода Claude (вопрос, меню или оболочка)' : '');
    if (why) {
      if (this.warmSkip !== why) {
        this.warmSkip = why;
        log(`терминал ${this.sid}: прогрев пропущен — ${why}`);
      }
      const code = this.draft
        ? 'draft'
        : block
          ? block.startsWith('на экране фоновые')
            ? 'tasks'
            : 'limit'
          : boxWhy(rows);
      this.showWarm('skip', now, code);
      this.missBox(code);
      return;
    }
    this.warmMiss = 0;
    this.warmSkip = '';
    this.warmAt = now;
    this.showWarm('sent', now);
    this.warmTurn = { at: now, hand: by === 'hand', busy: false };
    log(
      `терминал ${this.sid}: прогрев кеша, ${by === 'hand' ? 'claude запущен руками в терминале' : `разговор ${(this.desc.meta || {}).claudeSessionId}`}`,
    );
    // Строка и Enter отдельно, как typeLine: Claude принимает строку целиком. Мимо feed — это не ввод человека.
    const p = this.pty;
    p.write(WARM_TEXT);
    this.warmEnterGen = this.gen;
    this.later('warm-enter', 300);
  }

  /** Что на экране мешает сну: плашка фоновых задач в нижних рядах или строка лимита. '' — ничего. */
  private sleepBlock(): string {
    const b = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = Math.max(0, b.length - 40); i < b.length; i++) {
      const s = (b.getLine(i)?.translateToString(true) ?? '').trim();
      if (s) lines.push(s);
    }
    const bg = BG_TASKS.exec(lines.slice(-6).join('\n'));
    if (bg) return `на экране фоновые задачи («${bg[0]}»)`;
    if (lines.slice(-15).some((l) => LIMIT_LINE.test(l.replace(/^[^A-Za-z]+/, ''))))
      return 'на экране строка лимита подписки';
    return '';
  }

  /**
   * Поле ввода не найдено несколько проверок подряд (t2046) — одна строка в журнал с версией Claude: правило inputBox, может быть,
   * не знает, как поле рисует эта версия. Другой исход обнуляет счёт.
   */
  private missBox(code: string): void {
    if (code !== 'none') {
      this.warmMiss = 0;
      return;
    }
    if (++this.warmMiss !== WARM_MISS_LOG) return;
    const v = this.claudeVersion();
    this.deps.log(
      `терминал ${this.sid}: прогрев — поле ввода Claude не найдено ${WARM_MISS_LOG} раза подряд; Claude ${v || '(версия неизвестна)'} — если поле на экране есть, правило inputBox не знает, как его рисует эта версия`,
    );
  }

  /** Версия Claude (t2046): поле version в хвосте журнала разговора, иначе шапка «Claude Code v…» на экране; '' — не узнал. */
  private claudeVersion(): string {
    const v = transcriptVersion(this.transcript);
    if (v) return v;
    const b = this.term.buffer.active;
    for (let i = b.length - 1; i >= 0; i--) {
      const m = /Claude Code v?(\d+\.\d+\.\d+\S*)/.exec(b.getLine(i)?.translateToString(true) ?? '');
      if (m) return m[1] ?? '';
    }
    return '';
  }

  /** Отметка у значка ♨ (t2046): окнам — updated, только когда она поменялась. Повтор того же пропуска время не двигает. */
  private showWarm(how: 'sent' | 'skip' | null, now: number, why = ''): void {
    const was = this.warmLast;
    if (!how) {
      if (!was) return;
      this.warmLast = null;
    } else {
      if (how === 'skip' && was && was.how === 'skip' && was.why === why) return;
      this.warmLast = { how, why, at: now };
    }
    this.deps.broadcast({ ev: 'updated', session: this.info() });
  }

  /** Усыпить: погасить дерево claude. Выход pty придёт в обработчик выхода — там fellAsleep. */
  private fallAsleep(sleepMin: number): void {
    const { log } = this.deps;
    const p = this.pty;
    this.sleep = 'going';
    log(
      `терминал ${this.sid}: «готово» дольше ${sleepMin} мин — усыпляю claude: дерево pid ${p.pid}, разговор ${(this.desc.meta || {}).claudeSessionId}`,
    );
    this.sleepGen = this.gen;
    this.later('sleep-stuck', SLEEP_EXIT_MS);
    this.killTree().catch((e) => log(`терминал ${this.sid}: усыпление — taskkill упал: ${(e && e.stack) || e}`));
  }

  /** Выход усыпляемого дерева не пришёл за SLEEP_EXIT_MS. */
  private sleepStuck(): void {
    const { log } = this.deps;
    if (this.gen !== this.sleepGen || this.sleep !== 'going') return;
    if (this.ptyExited) {
      log(`терминал ${this.sid}: claude вышел, а события выхода нет ${SLEEP_EXIT_MS} мс — считаю уснувшим`);
      return this.fellAsleep(-1);
    }
    log(`терминал ${this.sid}: claude не вышел за ${SLEEP_EXIT_MS} мс — сон отменён, вкладка работает как была`);
    this.sleep = '';
    const q = this.wakeQ;
    this.wakeQ = null;
    if (q && q.length) this.feed(q.join(''));
  }

  /** Дерево вышло: вкладка спит. Режимы мыши и фокуса снять, строку «спит» — в копию экрана и окнам. */
  private fellAsleep(code: number): void {
    this.drop('sleep-stuck');
    // The process is gone: the timers that belong to it go with it (design note §7a [D]).
    for (const name of PTY_TIMERS) this.drop(name);
    this.busyTimer = null;
    this.sleep = 'asleep';
    this.deps.log(`терминал ${this.sid}: claude уснул (код ${code}), экран оставлен, разбудит ввод`);
    // Область прокрутки (DECSTBM) Claude — сбросить, иначе строка встанет внутрь его рамки; курсор — в нижний ряд.
    this.output(
      `\x1b[?1004l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?6l\x1b[r\x1b[${this.rows};1H\x1b[0m\r\n\x1b[2m[${this.wake ? this.wake.note : ''}]\x1b[0m`,
    );
    this.deps.broadcast({ ev: 'updated', session: this.info() });
    if (this.wakeQ && this.wakeQ.length) this.wakeUp();
  }

  /** Свой вывод в копию экрана и подписчикам — как вывод программы. */
  private output(d: string): void {
    this.term.write(d);
    for (const [peer, sub] of this.subs) {
      if (sub.held) sub.held.push(d);
      else peer.send({ ev: 'data', sid: this.sid, data: d });
    }
  }

  /** Разбудить: в том же терминале claude --resume с нынешним номером разговора (после /clear он другой). Ввод — когда claude готов. */
  private wakeUp(): void {
    const { log } = this.deps;
    if (this.sleep !== 'asleep' || !this.wake) return;
    const id = String((this.desc.meta || {}).claudeSessionId || '');
    const args = [...this.wake.args];
    const i = args.indexOf('--resume');
    if (i >= 0 && UUID.test(id)) args[i + 1] = id;
    this.sleep = '';
    this.wokeAt = this.deps.now();
    log(`терминал ${this.sid}: ввод — бужу claude --resume ${i >= 0 ? args[i + 1] : '?'}`);
    // Новая консоль считает экран пустым и рисует с верхнего угла: прежний экран — в историю прокрутки, курсор — наверх.
    this.output(`${'\r\n'.repeat(this.rows)}\x1b[H`);
    try {
      this.spawnPty(this.wake.file, ptyArgs(args, process.platform), this.wake.env);
    } catch (e) {
      const msg = this.deps.spawnError(String((e as Error)?.message || e));
      log(`терминал ${this.sid}: claude не поднялся: ${msg}`);
      this.sleep = 'asleep';
      this.wakeQ = null;
      this.output(`\r\n\x1b[31m[${msg}]\x1b[0m`);
      return;
    }
    const gen = this.gen;
    void this.pidReady.then(() => this.deps.post(this, { _tag: 'Woke', gen }));
    this.wakeGen = gen;
    this.wakeT0 = this.deps.now();
    this.later('wake-look', 250, true);
  }

  /** A look at the claude that is waking up (every 250 ms): is it ready for the held input. */
  private wakeLook(): void {
    const { log } = this.deps;
    const t0 = this.wakeT0;
    const now = this.deps.now();
    const status = this.statusAt > t0 && now - this.statusAt >= WAKE_STATUS_MS;
    const quiet = this.outAt > t0 && now - this.outAt >= WAKE_QUIET_MS;
    if (!status && !quiet && now - t0 < WAKE_MAX_MS && !this.ptyExited && this.gen === this.wakeGen) return;
    this.drop('wake-look');
    log(
      `терминал ${this.sid}: claude готов к вводу через ${now - t0} мс (${status ? 'строка состояния' : quiet ? 'вывод затих' : 'потолок ожидания'})`,
    );
    this.drainWake();
  }

  /** Отдать придержанный ввод проснувшемуся claude кусками: текст, Enter отдельно. Только Enter, Esc или Ctrl+C — разбудили, агенту не отдаём. */
  private drainWake(): void {
    const first = (this.wakeQ || []).join('');
    if (/^[\r\x03\x04\x1b]*$/.test(first)) {
      this.wakeQ = null;
      return;
    }
    // The pieces belong to the process this wake-up was for: a later process does not get them.
    this.wakeInputGen = this.wakeGen;
    this.wakeStep();
  }

  /** One piece of the held input goes to the process; the next one WAKE_ENTER_MS later (the timer `wake-input`). */
  private wakeStep(): void {
    if (this.gen !== this.wakeInputGen || this.ptyExited || !this.wakeQ) {
      this.wakeQ = null;
      return;
    }
    const all = this.wakeQ.join('');
    if (!all) {
      this.wakeQ = null;
      return;
    }
    const d = (/^[^\r]+|^\r/.exec(all) || [all])[0]!;
    this.wakeQ = [all.slice(d.length)];
    this.feed(d);
    this.later('wake-input', WAKE_ENTER_MS);
  }

  /**
   * Окно узнало агента в простом терминале или его выход (t1858). Принимаются агенты, у которых по заголовку видны и
   * «работает», и конец хода: claude и каталог TITLE_RULES. Codex — нет: конец хода у него — OSC 9 и строка хода.
   * Смена — сброс в «состояния нет», как при смене вида (agentChanged).
   */
  setRuns(kind: unknown): string {
    const step = runsChanged(
      { sid: this.sid, agent: this.agent, state: this.state, runs: this.runs },
      kind,
      this.deps.now(),
    );
    Object.assign(this, step.patch);
    this.run(step.actions);
    return step.runs;
  }

  /** Do what a rule asked, in the order it asked. */
  private run(actions: readonly TabAction[]): void {
    for (const a of actions) {
      if (a._tag === 'Log') this.deps.log(a.line);
      else if (a._tag === 'Broadcast') this.deps.broadcast(a.msg);
      else if (!this.deps.shuttingDown()) this.deps.saveSessions();
    }
  }

  /** Сменить состояние агента: правила — в core/agent-state.ts, здесь только применить итог. */
  setState(state: string, by: string): void {
    const step = nextState(this.model(), state, by, this.deps.now());
    Object.assign(this, step.patch);
    this.run(step.actions);
  }

  /** То из вкладки, что читают правила состояний. */
  private model(): AgentModel {
    return {
      sid: this.sid,
      agent: this.agent,
      stateAgent: this.stateAgent,
      state: this.state,
      stateBy: this.stateBy,
      stateAt: this.stateAt,
      unseen: this.unseen,
      workingAt: this.workingAt,
      busySeen: this.busySeen,
      busyOn: this.busyOn,
      busyOff: this.busyOff,
      settleUntil: this.settleUntil,
      warmTurn: this.warmTurn,
    };
  }

  /** Состояние по заголовку: правила — в core/agent-state.ts (titleSignal). */
  private titleState(t: string): void {
    const sig = titleSignal(this.model(), t, this.deps.now());
    if (sig) this.setState(sig, 'title');
  }

  /**
   * OSC 9 — уведомление Codex (проба t26). Виды ConEmu «код;параметры» — не уведомление: 9;4;… прогресс, 9;9;путь папка.
   * Конец хода — текст ответа: ответ «1572» — тоже конец хода (t580).
   */
  private ownsOsc9(d: string): boolean {
    return this.agent === 'codex' && !/^\d{1,2};/.test(d);
  }

  private onOsc9(d: string): void {
    this.settleUntil = this.deps.now() + SETTLE_MS;
    this.setState(CODEX_ASK.test(d) ? 'waiting' : 'done', 'osc9');
    // Первый ход закончен, а номера нет — SessionStart не пришёл (t777): запасной поиск по журналам разговоров.
    if (!(this.desc.meta || {}).codexSessionId) this.codexRollout();
  }

  /**
   * Запасной путь (t777): первый ответ Codex закончился, а SessionStart не пришёл (хука нет: старый демон у окна, codex через cmd
   * без npm, другая формула хэша в новой версии Codex, hooks выключены). Номер — из журнала разговора: rollout-*.jsonl за сегодня
   * и вчера, первая строка session_meta с папкой вкладки и временем не раньше её запуска, номер не занят другой живой вкладкой.
   * Подходящих несколько (две вкладки в одной папке) — номер не ставится: чужой номер хуже, чем никакого. Один раз на вкладку.
   * Журнал должен меняться во время хода вкладки (t1057): mtime не раньше последнего Enter (иначе — начала «работает», иначе —
   * запуска вкладки). Так Codex из другой программы в той же папке, давно закончивший ход, не принимается за свой.
   */
  private codexRollout(): void {
    const { log } = this.deps;
    const meta = this.desc.meta || {};
    if (this.codexLooked || meta.kind !== 'codex' || meta.codexSessionId) return;
    this.codexLooked = true;
    const since = Date.parse(this.desc.createdAt) - 2000;
    const turnFrom = Math.max(since, (this.enterAt || this.workingAt || 0) - 2000);
    const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
    const same = (a: string, b: string): boolean =>
      process.platform === 'win32'
        ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
        : path.resolve(a) === path.resolve(b);
    const taken = new Set([...this.deps.all()].map((x) => x.desc.meta && x.desc.meta.codexSessionId).filter(Boolean));
    const found: string[] = [];
    for (const back of [0, 1]) {
      const d = new Date(Date.now() - back * 86400000);
      const day = path.join(
        root,
        String(d.getFullYear()),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
      );
      let names: string[] = [];
      try {
        names = fs.readdirSync(day).filter((f) => /^rollout-.*\.jsonl$/.test(f));
      } catch {
        continue;
      }
      for (const f of names) {
        const file = path.join(day, f);
        try {
          if (fs.statSync(file).mtimeMs < turnFrom) continue;
          // Первая строка — session_meta, около 20 КБ (инструкции модели); читается только начало файла.
          const fd = fs.openSync(file, 'r');
          const b = Buffer.alloc(256 * 1024);
          const n = fs.readSync(fd, b, 0, b.length, 0);
          fs.closeSync(fd);
          const m = JSON.parse(b.subarray(0, n).toString('utf8').split('\n')[0] ?? '');
          const p = m && m.type === 'session_meta' && m.payload;
          if (
            p &&
            UUID.test(String(p.id)) &&
            !taken.has(p.id) &&
            Date.parse(p.timestamp) >= since &&
            same(String(p.cwd || ''), this.desc.cwd)
          )
            found.push(p.id);
        } catch {
          // журнал не читается или первая строка не JSON — не наш
        }
      }
    }
    if (found.length === 1) {
      const sessionId = found[0]!;
      log(
        `вкладка ${this.sid}: разговор Codex ${meta.codexSessionId || 'нет'} → ${sessionId} (SessionStart не пришёл после первого ответа — номер из журнала разговора)`,
      );
      this.desc.meta = { ...meta, codexSessionId: sessionId };
      if (!this.deps.shuttingDown()) this.deps.saveSessions();
      this.deps.broadcast({ ev: 'updated', session: this.info() });
    } else
      log(
        `вкладка ${this.sid}: SessionStart от Codex не пришёл после первого ответа; журналов разговора в ${this.desc.cwd} с её запуска: ${found.length} — номер не ставлю`,
      );
  }

  /**
   * Ввод от клиента при «требует ответа». После ответа на вопрос событий нет (отказ Esc — проба t11), поэтому снимает ввод.
   * Ответ — Enter, Esc, Ctrl+C или одна клавиша (цифра варианта); стрелки, фокус окна и мышь — не ответ.
   * Claude — готов. Codex — Esc и Ctrl+C: готов, остальное: работает (конец работы покажет OSC 9).
   */
  private onInput(d: string): void {
    // Ответ на меню до разговора — не начало хода: состояние снимет уход меню с экрана (busyState).
    if (this.state !== 'waiting' || this.menu || !(d.includes('\r') || /^[\x1b\x030-9a-zA-Z]$/.test(d))) return;
    // Ответ человека сильнее позднего кадра: спиннер сразу после быстрого «разрешить» — уже работа.
    this.settleUntil = 0;
    this.setState(this.agent === 'codex' && d !== '\x1b' && d !== '\x03' ? 'working' : 'done', 'input');
  }

  /**
   * Посмотреть строку хода Codex через ms (t609). Одна проверка на окно ms: вывод идёт кусками десятки раз в секунду.
   * Экран читается в колбэке пустой записи — к этому моменту весь вывод до него разобран.
   */
  private lookBusy(ms: number): void {
    // Стоящий таймер позже нужного — заменить (t634).
    const due = this.deps.now() + ms;
    if (this.busyTimer) {
      if (this.busyDue <= due) return;
      this.drop('busy-timer');
    }
    // busyReset между таймером и колбэком стирает ссылку — тогда взгляд устарел (t637).
    // Колбэк пустой записи только ставит сигнал: состояние меняет поток очереди, экран к этому времени разобран не меньше.
    const t = ++this.busyStarted;
    this.later('busy-timer', ms);
    this.busyTimer = t;
    this.busyDue = due;
  }

  /** Забыть строку хода (t626): вид вкладки сменили с codex. */
  private busyReset(): void {
    this.drop('busy-timer');
    this.busyTimer = null;
    this.busyOn = 0;
    this.busyOff = 0;
    this.busySeen = false;
    this.busyRow = -1;
  }

  /**
   * Вид вкладки сменили командой update (t628): состояние прежнего агента — не о новом, у оболочки состояния нет вовсе.
   * Сброс в «состояния нет». Событие state уходит, чтобы окно и плагины перечитали список.
   */
  agentChanged(was: string): void {
    if (was === 'codex') this.busyReset();
    const step = kindChanged({ sid: this.sid, agent: this.agent, state: this.state }, was, this.deps.now());
    Object.assign(this, step.patch);
    this.run(step.actions);
  }

  /**
   * Состояние Codex по строке хода (CODEX_BUSY). «Готов» → «работает»: строка видна BUSY_ON_MS.
   * «Работает» → «готов»: строки нет BUSY_OFF_MS и вывода нет BUSY_QUIET_MS, а в этом «работает» её видели —
   * ход прервали (Esc, Ctrl+C), OSC 9 тогда нет. На месте строки «■ Conversation interrupted» — сразу (t648).
   * «Состояния нет» → «работает» — так же, как из «готов» (t628, t637). «Ждёт» строка не меняет: при вопросе её нет.
   */
  private busyState(): void {
    // Меню до разговора (t1210, d254): вкладка без состояния, а Codex ждёт выбора. Ушло меню — снова без состояния.
    if (!this.state || this.menu) {
      const menu = menuShown(this.busyScreen());
      if (menu && !this.state) {
        this.menu = true;
        this.setState('waiting', 'menu');
        return;
      }
      if (!menu && this.menu) {
        this.menu = false;
        if (this.state === 'waiting') this.setState('', 'menu');
      }
    }
    const screen = this.busyScreen();
    const row = busyLineRow(screen);
    if (row >= 0) this.busyRow = row;
    const step = busyStep({
      state: this.state,
      on: row >= 0,
      now: this.deps.now(),
      busyOn: this.busyOn,
      busyOff: this.busyOff,
      busySeen: this.busySeen,
      dataAt: this.dataAt,
      settleUntil: this.settleUntil,
      stopped: () => busyStopped(screen, this.busyRow),
    });
    this.busyOn = step.busyOn;
    this.busyOff = step.busyOff;
    this.busySeen = step.seen;
    if (step.set) this.setState(step.set, 'screen');
    if (step.set === 'working') this.busySeen = true;
    if (step.wait >= 0) this.lookBusy(step.wait);
  }

  /** Видимый экран для чистого разбора (core/codex-busy.ts): ряд 0 — верхний. */
  private busyScreen(): BusyScreen {
    const b = this.term.buffer.active;
    const cell = b.getNullCell();
    return {
      rows: this.term.rows,
      cols: this.term.cols,
      text: (y) => b.getLine(b.baseY + y)?.translateToString(true) || '',
      cell: (y, x) => {
        const c = b.getLine(b.baseY + y)?.getCell(x, cell);
        return c ? { chars: c.getChars(), dim: !!c.isDim(), bold: !!c.isBold() } : null;
      },
    };
  }

  /**
   * Заголовок от программы (OSC 0 или 2). Claude пишет «<значок> <тема>»: ✳ ждёт, ◐◑ работает.
   * Берётся только заголовок со значком, и без значка: так отсеиваются имя программы и путь, которые ставят ConPTY и cmd.exe,
   * и пустой заголовок при выходе. Значок меняется раз в секунду — updated уходит, только когда тема стала другой.
   */
  private onTitle(t: string): void {
    this.titleState(String(t).trim());
    // Заголовок Codex и других агентов каталога — только для состояния (t86, t334).
    if (this.agent && this.agent !== 'claude') return;
    // Кадр спиннера-брайля где угодно в заголовке — кадр анимации, а не тема (t333).
    if (TITLE_FRAME.test(t)) return;
    const m = TITLE_ICON.exec(String(t).trim());
    if (!m || m[1] === this.desc.autoTitle) return;
    this.desc.autoTitle = m[1];
    if (!this.deps.shuttingDown()) this.deps.saveSessions();
    this.deps.broadcast({ ev: 'updated', session: this.info() });
  }

  /**
   * Консоль при запуске спрашивает терминал «кто ты» (DA1) и до 3 с не пускает вывод программы, пока нет ответа.
   * Окна в этот момент может и не быть — отвечает демон. Вопрос из вывода вырезается: иначе окно ответит второй раз.
   * Только первый вопрос — его задаёт консоль; следующие задают программы, им отвечает окно.
   */
  private answerDa1(d: string): string {
    const t = this.da1Tail + d;
    this.da1Tail = '';
    if (this.deps.now() > this.da1Until) {
      this.da1Until = 0;
      return t;
    }
    for (let i = t.indexOf('\x1b'); i !== -1; i = t.indexOf('\x1b', i + 1)) {
      const q = DA1_QUERIES.find((x) => t.startsWith(x, i));
      if (q) {
        this.da1Until = 0;
        try {
          this.pty.write(DA1_REPLY);
        } catch {
          // процесс уже вышел
        }
        return t.slice(0, i) + t.slice(i + q.length);
      }
      // Вопрос разрезан между кусками вывода — начало придержать до следующего куска.
      const rest = t.slice(i);
      if (DA1_QUERIES.some((x) => x.length > rest.length && x.startsWith(rest))) {
        this.da1Tail = rest;
        return t.slice(0, i);
      }
    }
    return t;
  }

  /** Процесс в pty вышел: код выхода известен раньше события exit (infra/Pty.ts). */
  get ptyExited(): boolean {
    return this.pty.exited;
  }

  /** Вывод процесса: в копию экрана и подписчикам. Применяется потоком очереди, в порядке прихода кусков. */
  private onData(d: string): void {
    if (this.da1Until) d = this.answerDa1(d);
    if (!d) return;
    this.outAt = this.deps.now();
    this.term.write(d);
    if (this.agent === 'codex') {
      this.dataAt = this.deps.now();
      this.lookBusy(BUSY_LOOK_MS);
    }
    for (const [peer, sub] of this.subs) {
      if (sub.held) sub.held.push(d);
      else peer.send({ ev: 'data', sid: this.sid, data: d });
    }
  }

  /**
   * Подписать клиента: снимок экрана, следом — всё, что пришло после снимка.
   * Копия экрана разбирает вывод не сразу, поэтому снимок снимается в колбэке пустой записи:
   * к этому моменту разобран ровно весь вывод, пришедший до подписки, а более поздний придержан в held.
   */
  attach(peer: Peer, reqId: unknown): void {
    const attachId = ++attachSeq;
    this.subs.set(peer, { held: [], attachId });
    // Два прохода очереди (t465): attach с новым размером зовёт resize, keepCursor ставит курсор записью ESC в своём колбэке,
    // и эта запись встаёт в очередь после первого прохода. Придержанное до первого прохода разберётся до второго — оно уже в снимке.
    this.term.write('', () => {
      const first = this.subs.get(peer);
      if (first && first.attachId === attachId) first.held = [];
      this.term.write('', () => this.sendSnapshot(peer, reqId, attachId));
    });
  }

  /** Снимок для attach — вторым проходом очереди. */
  private sendSnapshot(peer: Peer, reqId: unknown, attachId: number): void {
    const sub = this.subs.get(peer);
    if (!sub || sub.attachId !== attachId) return peer.fail(reqId, 'подписка отменена');
    let replied = false;
    // Бросок здесь остановил бы копию экрана вкладки навсегда (t633): ошибку в журнал, клиенту — отказ.
    try {
      const snapshot = this.snapshot();
      peer.reply(reqId, { sid: this.sid, snapshot, cols: this.cols, rows: this.rows });
      replied = true;
      for (const d of sub.held || []) peer.send({ ev: 'data', sid: this.sid, data: d });
    } catch (e) {
      this.deps.log(`терминал ${this.sid}: снимок для подписки не отправлен: ${(e as Error)?.stack || e}`);
      if (!replied) {
        this.subs.delete(peer);
        try {
          peer.fail(reqId, 'снимок не снят');
        } catch {
          // соединение уже закрыто
        }
      }
    }
    sub.held = null;
  }

  /**
   * Снимок экрана с цветами. addon-serialize не сохраняет область прокрутки (DECSTBM) и сохранённый курсор (ESC 7): Claude Code
   * с областью прокрутки после повторного открытия окна прокручивал весь экран, рамка поля ввода уезжала в текст (t1230).
   * Дописываем их сами, курсор — обратно на место: DECSTBM уводит его в начало.
   */
  snapshot(): string {
    let s: string = this.screen.serialize();
    const core = this.term._core;
    const b = core.buffer;
    const origin = !!core.coreService.decPrivateModes.origin;
    const region = b.scrollTop !== 0 || b.scrollBottom !== this.term.rows - 1;
    const saved = b.savedX !== 0 || b.savedY !== 0;
    if (!region && !saved) return s;
    // Позиции ниже — от верха экрана: на время добавки режим origin выключен.
    if (origin) s += '\x1b[?6l';
    if (saved) s += `\x1b[${b.savedY + 1};${b.savedX + 1}H\x1b7`;
    if (region) s += `\x1b[${b.scrollTop + 1};${b.scrollBottom + 1}r`;
    // Включение origin тоже уводит курсор — в начало области, и строки дальше считаются от её верха.
    if (origin) s += `\x1b[?6h\x1b[${b.y - b.scrollTop + 1};${b.x + 1}H`;
    else s += `\x1b[${b.y + 1};${b.x + 1}H`;
    return s;
  }

  /** Буфер прокрутился. Альтернативный экран целиком, вкладка агента — перерисовать (t1464). Область прокрутки (DECSTBM) — прокрутка программы. */
  private altScrolled(): boolean {
    const b = this.term._core.buffer;
    return !(
      this.term.buffer.active.type !== 'alternate' ||
      !this.agent ||
      b.scrollTop !== 0 ||
      b.scrollBottom !== this.term.rows - 1
    );
  }

  private onAltScroll(): void {
    if (this.deps.now() < this.joltCalm) return;
    this.later('jolt', JOLT_QUIET_MS);
  }

  /** Ширина pty на столбец меньше и обратно: программа рисует кадр заново. Копия экрана и окна размер не меняют. */
  private jolt(): void {
    if (this.ptyExited || this.cols < 3) return;
    this.joltCalm = this.deps.now() + JOLT_STEP_MS + JOLT_CALM_MS;
    this.deps.log(`терминал ${this.sid}: альтернативный экран сдвинут не программой — перерисовка`);
    try {
      this.pty.resize(this.cols - 1, this.rows);
    } catch {
      return;
    }
    this.later('jolt-back', JOLT_STEP_MS);
  }

  /** The second half of the redraw: the width of the process goes back. */
  private joltBack(): void {
    this.joltCalm = this.deps.now() + JOLT_CALM_MS;
    if (!this.ptyExited) {
      try {
        this.pty.resize(this.cols, this.rows);
      } catch {
        // процесс уже вышел
      }
    }
  }

  resize(cols: number, rows: number): void {
    cols = Math.max(2, Math.floor(cols));
    rows = Math.max(2, Math.floor(rows));
    if (!cols || !rows || (cols === this.cols && rows === this.rows)) return;
    const { log } = this.deps;
    // Смена размера — в журнал (d370): по нему видно, менялась ли высота или ширина в момент порчи экрана (t1154).
    log(`терминал ${this.sid}: размер ${this.cols}x${this.rows} → ${cols}x${rows}`);
    this.cols = cols;
    this.rows = rows;
    // Ряды сдвинулись: прежнее «interrupted» может встать ниже старого ряда строки хода (t648).
    this.busyRow = -1;
    // Процесс уже вышел, а exit ещё не пришёл — resize у pty бросает ошибку, и attach обрывался без снимка (t88).
    if (!this.ptyExited) {
      try {
        this.pty.resize(cols, rows);
      } catch (e) {
        log(`терминал ${this.sid}: resize не прошёл: ${(e as Error)?.message || e}`);
      }
    }
    this.keep.keepCursor(
      this.term,
      () => this.term.resize(cols, rows),
      () => ({ cols, rows }),
    );
  }

  /** Вывод терминала целиком: 'text' — простой текст, 'ansi' — с цветами (как снимок). После разбора уже пришедшего вывода. */
  read(format?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      this.term.write('', () => {
        // Бросок здесь остановил бы копию экрана вкладки навсегда (t633) — ошибку в журнал, клиенту отказ.
        try {
          if (format === 'ansi') return resolve(this.snapshot());
          resolve(this.screenLines().join('\n'));
        } catch (e) {
          this.deps.log(`терминал ${this.sid}: вывод не прочитан: ${(e as Error)?.stack || e}`);
          reject(e);
        }
      });
    });
  }

  private screenLines(): string[] {
    const b = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines;
  }

  terminate(): Promise<void> {
    this.killed = true;
    return this.killTree();
  }

  /** Погасить дерево процесса терминала и закрыть консоль: ветки — в infra/ProcessTree.ts. */
  killTree(): Promise<void> {
    return this.deps.tree.kill({
      sid: this.sid,
      pid: this.pty.pid,
      from: this.spawnFrom,
      to: this.spawnTo,
      exited: () => this.ptyExited,
      close: () => this.pty.kill(),
    });
  }

  /**
   * Терминал кончился: таймеры снять, копию экрана закрыть. Журнал вкладки (t1059): meta.logPath от плагина — буфер
   * экрана простым текстом в файл; вывод до выхода дочитывается пустой записью.
   */
  finish(): void {
    const { log } = this.deps;
    // The timers end with the lifetime of the tab (TabRuntime): nothing to stop by hand here.
    this.busyTimer = null;
    this.wakeQ = null;
    const logPath = (this.desc.meta || {}).logPath;
    if (typeof logPath === 'string' && path.isAbsolute(logPath)) {
      this.term.write('', () => {
        try {
          const lines = this.screenLines();
          fs.mkdirSync(path.dirname(logPath), { recursive: true });
          fs.writeFileSync(logPath, lines.join('\n') + '\n');
          log(`терминал ${this.sid}: экран записан в ${logPath} (${lines.length} строк)`);
        } catch (e) {
          log(`терминал ${this.sid}: экран не записан в ${logPath}: ${(e as Error)?.message || e}`);
        }
        this.term.dispose();
      });
    } else this.term.dispose();
  }
}
