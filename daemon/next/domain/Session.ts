// Domain (plan 7.3): one terminal — a pty, a copy of its screen, its description and the state of the agent in it.
// PORTED from the Session class of daemon/daemon.js (Russian comments and ticket numbers kept): description fields,
// spawn options and arguments, pidReady, the DA1 answer, read (text and ansi), input, attach with a snapshot and held
// output, resize with the cursor kept, the title and autoTitle, agent states by hook, title, OSC 9, input and the Codex
// turn line, `runs`, redraw of a scrolled alternate screen (t1464), the tab log (meta.logPath), tree kill, group kill
// outside Windows, sleep and wake of a Claude tab (t1751), cache warm (t1826), the Codex rollout
// fallback (t777).
/* eslint-disable no-control-regex */
import crypto from 'node:crypto';
import { tabAgent, tabInfo, warmOn, type TabDesc, type TabView } from '../core/tab-info.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import platform from '../../platform.js';
import { tabEnv } from '../core/tab-env.ts';
import { ptyArgs } from '../core/pty-args.ts';
import { busyLook, busyResetStep, lookBusyStep, type BusyScreen } from '../core/codex-busy.ts';
import { makeKeepCursor, type KeepCursor } from '../core/keep-cursor.ts';
import type { PtyApi, PtyHandle } from '../infra/Pty.ts';
import type { ScreenApi, ScreensApi } from '../infra/Screen.ts';
import { bufferRows } from '../core/input-box.ts';
import { BUSY_LOOK_MS, DA1_MS, DA1_REPLY } from '../core/state-rules.ts';
import type { LogFn } from '../infra/Log.ts';
import { kindChanged, runsChanged, setState as nextState, titleSignal, type AgentModel } from '../core/agent-state.ts';
import type { TabAction } from '../core/actions.ts';
import { hookStep } from '../core/hook-step.ts';
import { mayWarm } from '../core/warm.ts';
import { feedStep } from '../core/input.ts';
import { osc9Step, ownsOsc9, type RolloutMeta } from '../core/codex-rollout.ts';
import { altScrollStep, joltBackStep, joltStep, resizeStep, type SizeTab } from '../core/redraw.ts';
import { da1Step, topicStep } from '../core/title.ts';
import {
  hold,
  wakeFailed,
  wakeLook,
  wakeSpawned,
  wakeStart,
  wakeStep,
  woke,
  type WakeStep,
  type WakeTab,
} from '../core/wake.ts';
import { fellAsleep, maySleep, sleepBlockOf, sleepStuck, type SleepTab } from '../core/sleep.ts';
import type { ProcessTreeApi } from '../infra/ProcessTree.ts';
import type { TabTimers } from './TabRuntime.ts';
import { newTab, type Tab, type WakeRecipe } from '../core/tab.ts';

// Сколько строк прокрутки хранит копия экрана — как в daemon.js.
const SCROLLBACK = 5000;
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

export class Session {
  /**
   * The tab as data (core/tab.ts): everything the rules read and change. Never changed in place — a patch of a rule
   * makes a new record (`set`).
   */
  private record: Tab;
  private readonly screen: ScreenApi;
  readonly term: any;
  private readonly keep: KeepCursor;
  /** Подписчики на вывод. held — придержанный вывод, пока готовится снимок; null — вывод идёт сразу. */
  readonly subs = new Map<Peer, { held: string[] | null; attachId: number }>();
  // pty и pidReady меняются при пробуждении (spawnPty).
  pty!: PtyHandle;
  pidReady: Promise<void> = Promise.resolve();
  /** Who waits for the number of the process of a generation (`pidReady`). */
  private readonly pidWaits = new Map<number, () => void>();

  constructor(
    o: any,
    private readonly deps: SessionDeps,
  ) {
    const cols = Number(o.cols) || 120;
    const rows = Number(o.rows) || 30;
    const cwd = o.cwd || platform.defaultCwd({ platform: process.platform, env: process.env, home: os.homedir() });
    if (!o.file) throw new Error('не указана программа (file)');
    const sid = crypto.randomUUID();
    this.record = newTab({
      sid,
      // Описание вкладки: переживает перезапуск окна, пишется в sessions.json.
      desc: {
        sid,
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
      },
      cols,
      rows,
      wake: wakeRecipe(o.wake),
      inputAt: deps.now(),
    });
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
        if (!ownsOsc9(this.agent, d)) return false;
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

    this.spawnPty(o.file, ptyArgs(this.tab.desc.args, process.platform), o.env);
  }

  /**
   * Запустить процесс терминала: при создании и при пробуждении (t1751). Обработчики привязаны к своему pty:
   * поздний выход прежнего не трогает новый.
   */
  private spawnPty(file: string, args: string | string[], env: Record<string, string> | undefined): void {
    // По окну spawnFrom..spawnTo terminate сверит, что номер свой (t141). Конец окна — время, когда номер стал виден (pidReady).
    const gen = this.tab.gen + 1;
    this.set({ da1Tail: '', da1Until: this.deps.now() + DA1_MS, spawnFrom: Date.now(), gen });
    const p = this.deps.pty.spawn({
      file,
      args,
      cols: this.tab.cols,
      rows: this.tab.rows,
      cwd: this.tab.desc.cwd,
      env: tabEnv({
        env: process.env,
        extra: env,
        platform: process.platform,
        hookToken: this.deps.hookToken,
        tabKey: this.tab.sid,
        hookPort: this.deps.hookPort(),
      }),
      sid: this.tab.sid,
    });
    this.pty = p;
    this.set({ spawnTo: Date.now() });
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
        if (sig.gen === this.tab.gen) this.set({ spawnTo: sig.at });
        // The wait for the number ends for the process it was started for, the current one or not.
        const done = this.pidWaits.get(sig.gen);
        this.pidWaits.delete(sig.gen);
        return done?.();
      }
      case 'PtyOutput':
        if (sig.gen === this.tab.gen) this.onData(sig.data);
        return;
      case 'PtyExited':
        if (sig.gen !== this.tab.gen) return;
        // Усыпляемый claude вышел (t1751): вкладка, копия экрана и подписки остаются.
        if (this.tab.sleep === 'going' && !this.tab.killed) return this.fellAsleep(sig.code);
        return this.deps.onExit(this, sig.code);
      case 'Woke':
        if (sig.gen !== this.tab.gen) return;
        return this.wakeDo(woke(this.wakeTab()));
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
        if (this.tab.busyTimer !== sig.seq) return;
        this.set({ busyTimer: null });
        try {
          if (this.deps.alive(this) && this.agent === 'codex') this.busyState();
        } catch (e) {
          this.deps.log(`терминал ${this.tab.sid}: строка хода не разобрана: ${(e as Error)?.stack || e}`);
        }
        return;
    }
  }

  /** A patch of a rule: a new record, the old one is not touched. */
  private set(patch: Partial<Tab>): void {
    this.record = { ...this.record, ...patch };
  }

  /** The tab as it is now. A record that was read earlier does not change. */
  get tab(): Tab {
    return this.record;
  }

  /** Fields of the description: a new description, the keys keep their order (a new key goes last). */
  setDesc(fields: TabDesc): void {
    this.set({ desc: { ...this.tab.desc, ...fields } });
  }

  /** The number of the root process is known (true) or the wait for it failed (false): the tab is in `list` or not. */
  setReady(ready: boolean): void {
    this.set({ ready });
  }

  /** The window showed the tab: «не смотрел» is off. */
  setSeen(): void {
    this.set({ unseen: false });
  }

  /** The tab is closed by the command kill: an exit with any code is not an error. */
  setKilled(): void {
    this.set({ killed: true });
  }

  get sid(): string {
    return this.tab.sid;
  }
  get desc(): TabDesc {
    return this.tab.desc;
  }

  /** Таймер: через ms (every — каждые ms) в очередь встаёт сигнал. Снятый таймер не срабатывает, даже если его сигнал уже в очереди. */
  private later(what: string, ms: number, every = false): void {
    this.deps.timers.start(what, ms, every);
  }

  /** A timer of the tab is due and its start still counts. What the handlers need is in the fields of the tab. */
  private onTimer(name: string): void {
    switch (name) {
      case 'warm-enter':
        if (this.tab.gen === this.tab.warmEnterGen && !this.ptyExited) this.pty.write('\r');
        return;
      case 'sleep-stuck':
        return this.sleepStuck();
      case 'wake-look':
        return this.wakeLook();
      case 'wake-input':
        return this.wakeStep();
      case 'busy-timer': {
        // Экран читается после пустой записи: к этому моменту весь вывод до неё разобран. Колбэк только ставит сигнал.
        const seq = this.tab.busyStarted;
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
    return tabAgent(this.tab.desc);
  }

  /** Чьё состояние показывает вкладка: агент вкладки или агент, запущенный руками. */
  get stateAgent(): string {
    return this.agent || this.tab.runs;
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
        hook: this.tab.hook,
        statusAt: this.tab.statusAt,
        claudeIdAt: this.tab.claudeIdAt,
        transcript: this.tab.transcript,
        cmdSecrets: this.tab.cmdSecrets,
      },
      source,
      e,
      // Two clocks on purpose: the time of the turn, and the system clock for `claudeIdAt`.
      { now: this.deps.now(), wall: Date.now() },
      reply,
    );
    if (step.meta) this.setDesc({ meta: step.meta });
    this.set(step.patch);
    this.run(step.actions);
  }

  /** The tab as the windows see it (the input of `tabInfo`). */
  private view(): TabView {
    return {
      desc: this.tab.desc,
      sleep: this.tab.sleep,
      pid: this.pty.pid,
      cols: this.tab.cols,
      rows: this.tab.rows,
      attached: this.subs.size,
      hook: this.tab.hook,
      state: this.tab.state,
      stateAt: this.tab.stateAt,
      prompt: this.tab.prompt,
      reply: this.tab.reply,
      unseen: this.tab.unseen,
      runs: this.tab.runs,
      runsKind: this.tab.runsKind,
      warmLast: this.tab.warmLast,
    };
  }

  /** Ввод из окна или от плагина (write). Спящей вкладке и пока claude поднимается — придержать; иначе — в процесс. */
  input(d: string): void {
    if (this.tab.sleep || this.tab.wakeQ) return this.hold(d);
    this.feed(d);
  }

  /** Ввод — в процесс, с отметками состояния и времени. */
  private feed(d: string): void {
    const step = feedStep({ ...this.model(), menu: this.tab.menu }, d, this.deps.now());
    this.set(step.patch);
    this.run(step.actions);
  }

  /** Придержать ввод спящей или просыпающейся вкладки; спящую — будить. Фокус и мышь не будят. */
  private hold(d: string): void {
    this.wakeDo(hold(this.wakeTab(), d, this.deps.now()));
  }

  /** The tab as the rules of waking read it (core/wake.ts). */
  private wakeTab(): WakeTab {
    return {
      ...this.view(),
      sid: this.tab.sid,
      wakeArgs: this.tab.wake ? this.tab.wake.args : null,
      wakeQ: this.tab.wakeQ,
      gen: this.tab.gen,
      wakeGen: this.tab.wakeGen,
      wakeInputGen: this.tab.wakeInputGen,
      wakeT0: this.tab.wakeT0,
      statusAt: this.tab.statusAt,
      outAt: this.tab.outAt,
      ptyExited: this.ptyExited,
    };
  }

  /** Apply a step of the rules of waking: the fields, then the actions in their order. */
  private wakeDo(step: WakeStep): void {
    this.set(step.patch);
    this.run(step.actions);
  }

  /**
   * Пора ли усыпить (t1751, таймер демона). Только Claude по подписке с рецептом и номером разговора, «готово» дольше порога
   * от позднего из «готово», последнего ввода и пробуждения; без набранного текста, фоновых задач и строки лимита на экране.
   */
  maySleep(now: number): void {
    const step = maySleep(this.sleepTab(now), this.deps.sleepMin(), now, () => this.sleepBlock());
    this.set(step.patch);
    this.run(step.actions);
  }

  /** The tab as the rules of sleep read it (core/sleep.ts). */
  private sleepTab(now: number): SleepTab {
    return {
      ...this.view(),
      sid: this.tab.sid,
      agent: this.agent,
      ready: this.tab.ready,
      canWake: !!this.tab.wake,
      wakeNote: this.tab.wake ? this.tab.wake.note : '',
      wakeQ: this.tab.wakeQ,
      killed: this.tab.killed,
      ptyExited: this.ptyExited,
      humanAt: this.humanAt(),
      warmOver: this.warmOver(now),
      warmMaxMs: this.deps.warmMaxMs,
      warmSkip: this.tab.warmSkip,
      draft: this.tab.draft,
      sleepSkip: this.tab.sleepSkip,
      gen: this.tab.gen,
      sleepGen: this.tab.sleepGen,
    };
  }

  /** Последний настоящий ход, ввод или пробуждение (мс). Ход прогрева stateAt не двигает. */
  private humanAt(): number {
    return Math.max(Date.parse(this.tab.stateAt) || 0, this.tab.inputAt, this.tab.wokeAt);
  }

  /** Прогрев кеша включён у вкладки (t1826). */
  private warmOn(): boolean {
    return warmOn(this.tab.desc);
  }

  /** Вышел ли предел прогрева. */
  private warmOver(now: number): boolean {
    return this.deps.warmMaxMs > 0 && now - this.humanAt() >= this.deps.warmMaxMs;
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
    const step = mayWarm(
      {
        ...this.view(),
        warmLast: this.tab.warmLast,
        sid: this.tab.sid,
        agent: this.agent,
        ready: this.tab.ready,
        wakeQ: this.tab.wakeQ,
        killed: this.tab.killed,
        ptyExited: this.ptyExited,
        menu: this.tab.menu,
        draft: this.tab.draft,
        humanAt: this.humanAt(),
        warmAt: this.tab.warmAt,
        warmMs: this.deps.warmMs,
        warmMaxMs: this.deps.warmMaxMs,
        warmOver: this.warmOver(now),
        warmSkip: this.tab.warmSkip,
        warmMiss: this.tab.warmMiss,
        warmTurn: this.tab.warmTurn,
        gen: this.tab.gen,
      },
      now,
      {
        block: () => this.sleepBlock(),
        rows: () => bufferRows(this.term.buffer.active),
        version: () => this.claudeVersion(),
      },
    );
    this.set(step.patch);
    this.run(step.actions);
  }

  /** Что на экране мешает сну: плашка фоновых задач в нижних рядах или строка лимита. '' — ничего. */
  private sleepBlock(): string {
    const b = this.term.buffer.active;
    const lines: string[] = [];
    for (let i = Math.max(0, b.length - 40); i < b.length; i++) {
      const s = (b.getLine(i)?.translateToString(true) ?? '').trim();
      if (s) lines.push(s);
    }
    return sleepBlockOf(lines);
  }

  /** Версия Claude (t2046): поле version в хвосте журнала разговора, иначе шапка «Claude Code v…» на экране; '' — не узнал. */
  private claudeVersion(): string {
    const v = transcriptVersion(this.tab.transcript);
    if (v) return v;
    const b = this.term.buffer.active;
    for (let i = b.length - 1; i >= 0; i--) {
      const m = /Claude Code v?(\d+\.\d+\.\d+\S*)/.exec(b.getLine(i)?.translateToString(true) ?? '');
      if (m) return m[1] ?? '';
    }
    return '';
  }

  /** Выход усыпляемого дерева не пришёл за SLEEP_EXIT_MS: правило — core/sleep.ts. */
  private sleepStuck(): void {
    const step = sleepStuck(this.sleepTab(this.deps.now()));
    this.set(step.patch);
    this.run(step.actions);
  }

  /** Дерево вышло: вкладка спит. Правило — core/sleep.ts. */
  private fellAsleep(code: number): void {
    const step = fellAsleep(this.sleepTab(this.deps.now()), code);
    this.set(step.patch);
    this.run(step.actions);
  }

  /** Свой вывод в копию экрана и подписчикам — как вывод программы. */
  private output(d: string): void {
    this.term.write(d);
    for (const [peer, sub] of this.subs) {
      if (sub.held) sub.held.push(d);
      else peer.send({ ev: 'data', sid: this.tab.sid, data: d });
    }
  }

  /** Разбудить: в том же терминале claude --resume с нынешним номером разговора (после /clear он другой). Ввод — когда claude готов. */
  private wakeUp(): void {
    this.wakeDo(wakeStart(this.wakeTab(), this.deps.now()));
  }

  /**
   * Start claude of the asleep tab again (the action `SpawnWake`). Whether it started decides what comes next, so the
   * outcome goes back to the rules: `wakeFailed` or `wakeSpawned`.
   */
  private spawnWake(args: readonly string[]): void {
    if (!this.tab.wake) return;
    try {
      this.spawnPty(this.tab.wake.file, ptyArgs([...args], process.platform), this.tab.wake.env);
    } catch (e) {
      return this.wakeDo(wakeFailed(this.wakeTab(), this.deps.spawnError(String((e as Error)?.message || e))));
    }
    const gen = this.tab.gen;
    void this.pidReady.then(() => this.deps.post(this, { _tag: 'Woke', gen }));
    this.wakeDo(wakeSpawned(gen, this.deps.now()));
  }

  /** A look at the claude that is waking up (every 250 ms): is it ready for the held input. */
  private wakeLook(): void {
    this.wakeDo(wakeLook(this.wakeTab(), this.deps.now()));
  }

  /** One piece of the held input goes to the process; the next one WAKE_ENTER_MS later (the timer `wake-input`). */
  private wakeStep(): void {
    this.wakeDo(wakeStep(this.wakeTab()));
  }

  /**
   * Окно узнало агента в простом терминале или его выход (t1858). Принимаются агенты, у которых по заголовку видны и
   * «работает», и конец хода: claude и каталог TITLE_RULES. Codex — нет: конец хода у него — OSC 9 и строка хода.
   * Смена — сброс в «состояния нет», как при смене вида (agentChanged).
   */
  setRuns(kind: unknown): string {
    const step = runsChanged(
      { sid: this.tab.sid, agent: this.agent, state: this.tab.state, runs: this.tab.runs },
      kind,
      this.deps.now(),
    );
    this.set(step.patch);
    this.run(step.actions);
    return step.runs;
  }

  /** Do what a rule asked, in the order it asked. */
  private run(actions: readonly TabAction[]): void {
    for (const a of actions) {
      if (a._tag === 'Log') this.deps.log(a.line);
      else if (a._tag === 'Broadcast') this.deps.broadcast(a.msg);
      else if (a._tag === 'LookBusy') this.lookBusy(a.ms);
      else if (a._tag === 'StartTimer') this.later(a.name, a.ms, !!a.every);
      else if (a._tag === 'DropTimer') this.drop(a.name);
      else if (a._tag === 'KillTree') {
        const { what } = a;
        this.killTree().catch((e) =>
          this.deps.log(`терминал ${this.tab.sid}: ${what} — taskkill упал: ${(e && e.stack) || e}`),
        );
      } else if (a._tag === 'Output') this.output(a.data);
      else if (a._tag === 'Feed') this.feed(a.data);
      else if (a._tag === 'WritePty') this.pty.write(a.data);
      else if (a._tag === 'ResizePty') {
        try {
          this.pty.resize(a.cols, a.rows);
        } catch (e) {
          if (a.onFail === 'stop') return;
          if (a.onFail === 'log')
            this.deps.log(`терминал ${this.tab.sid}: resize не прошёл: ${(e as Error)?.message || e}`);
        }
      } else if (a._tag === 'ResizeScreen') {
        const { cols, rows } = a;
        this.keep.keepCursor(
          this.term,
          () => this.term.resize(cols, rows),
          () => ({ cols, rows }),
        );
      } else if (a._tag === 'WakeUp') this.wakeUp();
      else if (a._tag === 'SpawnWake') this.spawnWake(a.args);
      else if (!this.deps.shuttingDown()) this.deps.saveSessions();
    }
  }

  /** Сменить состояние агента: правила — в core/agent-state.ts, здесь только применить итог. */
  setState(state: string, by: string): void {
    const step = nextState(this.model(), state, by, this.deps.now());
    this.set(step.patch);
    this.run(step.actions);
  }

  /** То из вкладки, что читают правила состояний. */
  private model(): AgentModel {
    return {
      sid: this.tab.sid,
      agent: this.agent,
      stateAgent: this.stateAgent,
      state: this.tab.state,
      stateBy: this.tab.stateBy,
      stateAt: this.tab.stateAt,
      unseen: this.tab.unseen,
      workingAt: this.tab.workingAt,
      busySeen: this.tab.busySeen,
      busyOn: this.tab.busyOn,
      busyOff: this.tab.busyOff,
      settleUntil: this.tab.settleUntil,
      warmTurn: this.tab.warmTurn,
    };
  }

  /** Состояние по заголовку: правила — в core/agent-state.ts (titleSignal). */
  private titleState(t: string): void {
    const sig = titleSignal(this.model(), t, this.deps.now());
    if (sig) this.setState(sig, 'title');
  }

  /** OSC 9 Codex — конец хода или вопрос; номер разговора из журналов, если SessionStart не пришёл. Правила — core/codex-rollout.ts. */
  private onOsc9(d: string): void {
    const step = osc9Step(
      { ...this.model(), ...this.view(), codexLooked: this.tab.codexLooked, enterAt: this.tab.enterAt },
      d,
      this.deps.now(),
      {
        rollouts: (from) => this.readRollouts(from),
        taken: () =>
          new Set([...this.deps.all()].map((x) => x.tab.desc.meta && x.tab.desc.meta.codexSessionId).filter(Boolean)),
        same: (a, b) =>
          process.platform === 'win32'
            ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
            : path.resolve(a) === path.resolve(b),
      },
    );
    this.set(step.patch);
    if (step.meta) this.setDesc({ meta: step.meta });
    this.run(step.actions);
  }

  /**
   * Первые строки (session_meta) журналов разговоров Codex за сегодня и вчера, менявшихся не раньше from (t777, t1057).
   * Только чтение файлов: что из них подходит вкладке, решает правило.
   */
  private readRollouts(from: number): RolloutMeta[] {
    const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');
    const found: RolloutMeta[] = [];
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
          if (fs.statSync(file).mtimeMs < from) continue;
          // Первая строка — session_meta, около 20 КБ (инструкции модели); читается только начало файла.
          const fd = fs.openSync(file, 'r');
          const b = Buffer.alloc(256 * 1024);
          const n = fs.readSync(fd, b, 0, b.length, 0);
          fs.closeSync(fd);
          const m = JSON.parse(b.subarray(0, n).toString('utf8').split('\n')[0] ?? '');
          const p = m && m.type === 'session_meta' && m.payload;
          if (p) found.push(p);
        } catch {
          // журнал не читается или первая строка не JSON — не наш
        }
      }
    }
    return found;
  }

  /**
   * Посмотреть строку хода Codex через ms (t609). Одна проверка на окно ms: вывод идёт кусками десятки раз в секунду.
   * Экран читается в колбэке пустой записи — к этому моменту весь вывод до него разобран.
   */
  private lookBusy(ms: number): void {
    const step = lookBusyStep(
      { busyTimer: this.tab.busyTimer, busyDue: this.tab.busyDue, busyStarted: this.tab.busyStarted },
      ms,
      this.deps.now(),
    );
    this.set(step.patch);
    this.run(step.actions);
  }

  /** Забыть строку хода (t626): вид вкладки сменили с codex. */
  private busyReset(): void {
    const step = busyResetStep();
    this.set(step.patch);
    this.run(step.actions);
  }

  /**
   * Вид вкладки сменили командой update (t628): состояние прежнего агента — не о новом, у оболочки состояния нет вовсе.
   * Сброс в «состояния нет». Событие state уходит, чтобы окно и плагины перечитали список.
   */
  agentChanged(was: string): void {
    if (was === 'codex') this.busyReset();
    const step = kindChanged({ sid: this.tab.sid, agent: this.agent, state: this.tab.state }, was, this.deps.now());
    this.set(step.patch);
    this.run(step.actions);
  }

  /**
   * Состояние Codex по строке хода (CODEX_BUSY). «Готов» → «работает»: строка видна BUSY_ON_MS.
   * «Работает» → «готов»: строки нет BUSY_OFF_MS и вывода нет BUSY_QUIET_MS, а в этом «работает» её видели —
   * ход прервали (Esc, Ctrl+C), OSC 9 тогда нет. На месте строки «■ Conversation interrupted» — сразу (t648).
   * «Состояния нет» → «работает» — так же, как из «готов» (t628, t637). «Ждёт» строка не меняет: при вопросе её нет.
   */
  private busyState(): void {
    const step = busyLook(
      { ...this.model(), menu: this.tab.menu, busyRow: this.tab.busyRow, dataAt: this.tab.dataAt },
      this.busyScreen(),
      this.deps.now(),
    );
    this.set(step.patch);
    this.run(step.actions);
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
    const step = topicStep({ ...this.view(), agent: this.agent }, t);
    if (step.autoTitle !== undefined) this.setDesc({ autoTitle: step.autoTitle });
    this.run(step.actions);
  }

  /**
   * Консоль при запуске спрашивает терминал «кто ты» (DA1) и до 3 с не пускает вывод программы, пока нет ответа.
   * Окна в этот момент может и не быть — отвечает демон. Вопрос из вывода вырезается: иначе окно ответит второй раз.
   * Только первый вопрос — его задаёт консоль; следующие задают программы, им отвечает окно.
   */
  private answerDa1(d: string): string {
    const step = da1Step(this.tab.da1Tail, d, this.deps.now(), this.tab.da1Until);
    this.set({ da1Tail: step.tail, da1Until: step.until });
    if (step.reply) {
      try {
        this.pty.write(DA1_REPLY);
      } catch {
        // процесс уже вышел
      }
    }
    return step.out;
  }

  /** Процесс в pty вышел: код выхода известен раньше события exit (infra/Pty.ts). */
  get ptyExited(): boolean {
    return this.pty.exited;
  }

  /** Вывод процесса: в копию экрана и подписчикам. Применяется потоком очереди, в порядке прихода кусков. */
  private onData(d: string): void {
    if (this.tab.da1Until) d = this.answerDa1(d);
    if (!d) return;
    const codex = this.agent === 'codex';
    const now = this.deps.now();
    this.set(codex ? { outAt: now, dataAt: now } : { outAt: now });
    this.term.write(d);
    if (codex) this.lookBusy(BUSY_LOOK_MS);
    for (const [peer, sub] of this.subs) {
      if (sub.held) sub.held.push(d);
      else peer.send({ ev: 'data', sid: this.tab.sid, data: d });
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
      peer.reply(reqId, { sid: this.tab.sid, snapshot, cols: this.tab.cols, rows: this.tab.rows });
      replied = true;
      for (const d of sub.held || []) peer.send({ ev: 'data', sid: this.tab.sid, data: d });
    } catch (e) {
      this.deps.log(`терминал ${this.tab.sid}: снимок для подписки не отправлен: ${(e as Error)?.stack || e}`);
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
    this.run(altScrollStep(this.deps.now(), this.tab.joltCalm));
  }

  /** The tab as the rules of the size read it (core/redraw.ts). */
  private sizeTab(): SizeTab {
    return { sid: this.tab.sid, cols: this.tab.cols, rows: this.tab.rows, ptyExited: this.ptyExited };
  }

  /** Ширина pty на столбец меньше и обратно: программа рисует кадр заново. Правило — core/redraw.ts. */
  private jolt(): void {
    const step = joltStep(this.sizeTab(), this.deps.now());
    this.set(step.patch);
    this.run(step.actions);
  }

  /** The second half of the redraw: the width of the process goes back. */
  private joltBack(): void {
    const step = joltBackStep(this.sizeTab(), this.deps.now());
    this.set(step.patch);
    this.run(step.actions);
  }

  resize(cols: number, rows: number): void {
    const step = resizeStep(this.sizeTab(), cols, rows);
    this.set(step.patch);
    this.run(step.actions);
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
          this.deps.log(`терминал ${this.tab.sid}: вывод не прочитан: ${(e as Error)?.stack || e}`);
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
    this.set({ killed: true });
    return this.killTree();
  }

  /** Погасить дерево процесса терминала и закрыть консоль: ветки — в infra/ProcessTree.ts. */
  killTree(): Promise<void> {
    return this.deps.tree.kill({
      sid: this.tab.sid,
      pid: this.pty.pid,
      from: this.tab.spawnFrom,
      to: this.tab.spawnTo,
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
    this.set({ busyTimer: null, wakeQ: null });
    const logPath = (this.tab.desc.meta || {}).logPath;
    if (typeof logPath === 'string' && path.isAbsolute(logPath)) {
      this.term.write('', () => {
        try {
          const lines = this.screenLines();
          fs.mkdirSync(path.dirname(logPath), { recursive: true });
          fs.writeFileSync(logPath, lines.join('\n') + '\n');
          log(`терминал ${this.tab.sid}: экран записан в ${logPath} (${lines.length} строк)`);
        } catch (e) {
          log(`терминал ${this.tab.sid}: экран не записан в ${logPath}: ${(e as Error)?.message || e}`);
        }
        this.term.dispose();
      });
    } else this.term.dispose();
  }
}
