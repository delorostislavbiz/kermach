// Domain (plan 7.3): one terminal — a pty, a copy of its screen, its description and the state of the agent in it.
// PORTED from the Session class of daemon/daemon.js (Russian comments and ticket numbers kept): description fields,
// spawn options and arguments, pidReady, the DA1 answer, read (text and ansi), input, attach with a snapshot and held
// output, resize with the cursor kept, the title and autoTitle, agent states by hook, title, OSC 9, input and the Codex
// turn line, `runs`, redraw of a scrolled alternate screen (t1464), the tab log (meta.logPath), tree kill, group kill
// outside Windows, sleep and wake of a Claude tab (t1751), cache warm (t1826), releasePty (t1752), the Codex rollout
// fallback (t777).
/* eslint-disable no-control-regex */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import platform from '../../platform.js';
import ownRoot from '../../own-root.js';
import { tabEnv } from '../core/tab-env.ts';
import { ptyArgs } from '../core/pty-args.ts';
import { makeKeepCursor, type KeepCursor } from '../core/keep-cursor.ts';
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
  BUSY_OFF_MS,
  BUSY_ON_MS,
  BUSY_QUIET_MS,
  CLAUDE_IDLE,
  CLAUDE_WORK,
  CODEX_ASK,
  CODEX_ASK_TITLE,
  CODEX_BUSY,
  CODEX_BUSY_START,
  CODEX_BUSY_TAIL,
  CODEX_STOPPED,
  CODEX_STOPPED_ROWS,
  CODEX_WORK,
  DA1_MS,
  DA1_QUERIES,
  DA1_REPLY,
  JOLT_CALM_MS,
  JOLT_QUIET_MS,
  JOLT_STEP_MS,
  LOUD_WORK_MS,
  SETTLE_MS,
  TITLE_FRAME,
  TITLE_ICON,
  TITLE_RULES,
} from '../core/state-rules.ts';
import type { LogFn } from '../infra/Log.ts';

// Сколько строк прокрутки хранит копия экрана — как в daemon.js.
const SCROLLBACK = 5000;
// Дерево процессов терминала гасит taskkill (t127). Полный путь: PATH у демона бывает урезан.
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
const TREE_KILL_MS = 5000;
// Вне Windows: сколько ждать выхода группы процессов вкладки после SIGHUP, потом SIGKILL (t222-Б).
const GROUP_KILL_MS = 2000;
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

/**
 * node-pty 1.2 на Windows держит у вышедшего терминала поток-рабочий вывода и сокет ввода (t1752): по одному на каждый
 * закрытый терминал, пока жив демон. Закрываем сами, когда терминал вышел.
 */
function releasePty(p: any, sid: string, log: LogFn): void {
  const agent = p && p._agent;
  if (!agent) return;
  const conout = agent._conoutSocketWorker;
  try {
    if (conout && typeof conout.dispose === 'function') conout.dispose();
  } catch (e) {
    log(`терминал ${sid}: поток вывода node-pty не закрыт — ${(e as Error)?.message || e}`);
  }
  const input = agent._inSocket;
  try {
    if (input && !input.destroyed) input.destroy();
  } catch (e) {
    log(`терминал ${sid}: сокет ввода node-pty не закрыт — ${(e as Error)?.message || e}`);
  }
}

export interface Native {
  readonly pty: any;
  readonly Terminal: any;
  readonly Unicode11Addon: any;
  readonly SerializeAddon: any;
}
/** Кому терминал отвечает и шлёт вывод: соединение клиента, как его видит домен. */
export interface Peer {
  readonly send: (msg: unknown) => void;
  readonly reply: (id: unknown, extra?: object) => void;
  readonly fail: (id: unknown, error: string) => void;
}
export interface SessionDeps {
  readonly native: Native;
  readonly log: LogFn;
  readonly hookToken: string;
  readonly hookPort: () => string;
  readonly onExit: (s: Session, code: number) => void;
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

export class Session {
  readonly sid = crypto.randomUUID();
  readonly desc: Record<string, any>;
  cols: number;
  rows: number;
  readonly term: any;
  private readonly serializer: any;
  private readonly keep: KeepCursor;
  /** Подписчики на вывод. held — придержанный вывод, пока готовится снимок; null — вывод идёт сразу. */
  readonly subs = new Map<Peer, { held: string[] | null; attachId: number }>();
  // pty, pidReady и окно запуска меняются при пробуждении (spawnPty).
  pty: any;
  pidReady: Promise<void> = Promise.resolve();
  spawnFrom = 0;
  spawnTo = 0;
  // Сон (t1751). wake — рецепт пробуждения от окна, только в памяти (env в sessions.json не пишется).
  // sleep: '' — не спит, 'going' — дерево гасится, 'asleep' — спит. wakeQ — придержанный ввод, пока claude не поднялся.
  private readonly wake: WakeRecipe | null;
  sleep: '' | 'going' | 'asleep' = '';
  private wakeQ: string[] | null = null;
  private sleepTimer: NodeJS.Timeout | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  // Последний настоящий ввод (мс). draft — набран текст без Enter: claude --resume его не вернёт.
  private inputAt = Date.now();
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
  readonly cmdSecrets = new Set<string>();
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
  private busyTimer: NodeJS.Timeout | null = null;
  private busyDue = 0;
  /** Когда сменился номер разговора Claude (мс). */
  claudeIdAt = 0;
  /** Искали ли номер разговора Codex в журналах (codexRollout, t777): один раз на вкладку. */
  private codexLooked = false;
  /** Когда в вкладку последний раз ввели Enter (мс): с него идёт ход, журнал своего Codex пишется после (t1057). */
  enterAt = 0;
  // Незаказанная прокрутка альтернативного экрана (t1464).
  private joltTimer: NodeJS.Timeout | null = null;
  private joltCalm = 0;
  // На вопрос DA1 при запуске отвечает answerDa1.
  private da1Tail = '';
  private da1Until = 0;

  constructor(
    o: any,
    private readonly deps: SessionDeps,
  ) {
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
    const { native, log } = deps;
    // Копия экрана. reflowCursorLine — как у окна (t448).
    this.term = new native.Terminal({
      cols,
      rows,
      scrollback: SCROLLBACK,
      allowProposedApi: true,
      reflowCursorLine: true,
    });
    this.serializer = new native.SerializeAddon();
    this.term.loadAddon(this.serializer);
    this.term.loadAddon(new native.Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    this.term.onTitleChange((t: string) => this.onTitle(t));
    this.keep = makeKeepCursor(log);
    this.term.parser.registerOscHandler(9, (d: string) => this.onOsc9(d));
    // onScroll xterm срабатывает и при смене буфера, поэтому — сама прокрутка буфера.
    const bs = this.term._core._bufferService;
    const scroll = bs.scroll.bind(bs);
    bs.scroll = (a: any, b: any) => {
      scroll(a, b);
      this.onAltScroll();
    };

    this.wake = wakeRecipe(o.wake);
    this.spawnPty(o.file, ptyArgs(this.desc.args, process.platform), o.env);
  }

  /**
   * Запустить процесс терминала: при создании и при пробуждении (t1751). Обработчики привязаны к своему pty:
   * поздний выход прежнего не трогает новый.
   */
  private spawnPty(file: string, args: string | string[], env: Record<string, string> | undefined): void {
    const { native, log } = this.deps;
    this.da1Tail = '';
    this.da1Until = Date.now() + DA1_MS;
    // По окну spawnFrom..spawnTo terminate сверит, что номер свой (t141). Конец окна — время, когда номер стал виден (t909).
    this.spawnFrom = Date.now();
    const p = native.pty.spawn(file, args, {
      name: 'xterm-256color',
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
      useConptyDll: true,
    });
    this.pty = p;
    this.spawnTo = Date.now();
    this.pidReady = ownRoot.whenPid(p).then(({ at }: { at: number }) => {
      if (this.pty === p) this.spawnTo = at;
    });
    p.onData((d: string) => {
      if (this.pty === p) this.onData(d);
    });
    p.onExit(({ exitCode }: { exitCode: number }) => {
      releasePty(p, this.sid, log);
      if (this.pty !== p) return;
      // Усыпляемый claude вышел (t1751): вкладка, копия экрана и подписки остаются.
      if (this.sleep === 'going' && !this.killed) return this.fellAsleep(exitCode);
      this.deps.onExit(this, exitCode);
    });
    // Запись в pty асинхронная: ввод в процесс, который как раз выходит, даёт «write EAGAIN» на сокете ввода node-pty (t116).
    const input = p._agent?.inSocket;
    if (input) input.on('error', (e: any) => log(`терминал ${this.sid}: ввод не дошёл (${e.code || e.message})`));
  }

  /** Вид вкладки-агента: claude, codex, credits, имя из agent:<имя>; '' — обычный терминал. */
  get agent(): string {
    const k = String((this.desc.meta && this.desc.meta.kind) || '');
    // Claude на кредитах (t1357): метки от хуков claude -p и от обёртки; разбор заголовка и темы — только у 'claude'.
    if (k === 'claude' || k === 'codex' || k === 'credits') return k;
    return k.startsWith('agent:') ? k.slice(6) : '';
  }

  /** Чьё состояние показывает вкладка: агент вкладки или агент, запущенный руками. */
  get stateAgent(): string {
    return this.agent || this.runs;
  }

  info(): Record<string, any> {
    return {
      ...this.desc,
      // Спящая вкладка (t1751): процесса нет — номер 0, asleep: true. Состояние остаётся «готово».
      pid: this.sleep === 'asleep' ? 0 : this.pty.pid,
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
      ...(this.sleep ? { asleep: true } : {}),
      ...(this.warmLast && this.warmOn() ? { warmLast: { ...this.warmLast } } : {}),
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
    if (d.includes('\r')) this.enterAt = Date.now();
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
    this.inputAt = Date.now();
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
    this.inputAt = Date.now();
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
    return (this.desc.meta || {}).warm === '1';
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
    setTimeout(() => {
      if (this.pty === p && !this.ptyExited) p.write('\r');
    }, 300);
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
    this.sleepTimer = setTimeout(() => this.sleepStuck(p), SLEEP_EXIT_MS);
    this.killTree().catch((e) => log(`терминал ${this.sid}: усыпление — taskkill упал: ${(e && e.stack) || e}`));
  }

  /** Выход усыпляемого дерева не пришёл за SLEEP_EXIT_MS. */
  private sleepStuck(p: any): void {
    const { log } = this.deps;
    this.sleepTimer = null;
    if (this.pty !== p || this.sleep !== 'going') return;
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
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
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
    this.wokeAt = Date.now();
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
    const p = this.pty;
    void this.pidReady.then(() => {
      if (this.pty !== p) return;
      log(`терминал ${this.sid}: claude поднялся, pid ${p.pid || 'не появился'}`);
      this.deps.broadcast({ ev: 'updated', session: this.info() });
    });
    const t0 = Date.now();
    this.wakeTimer = setInterval(() => {
      const now = Date.now();
      const status = this.statusAt > t0 && now - this.statusAt >= WAKE_STATUS_MS;
      const quiet = this.outAt > t0 && now - this.outAt >= WAKE_QUIET_MS;
      if (!status && !quiet && now - t0 < WAKE_MAX_MS && !this.ptyExited && this.pty === p) return;
      if (this.wakeTimer) clearInterval(this.wakeTimer);
      this.wakeTimer = null;
      log(
        `терминал ${this.sid}: claude готов к вводу через ${now - t0} мс (${status ? 'строка состояния' : quiet ? 'вывод затих' : 'потолок ожидания'})`,
      );
      this.drainWake(p);
    }, 250);
  }

  /** Отдать придержанный ввод проснувшемуся claude кусками: текст, Enter отдельно. Только Enter, Esc или Ctrl+C — разбудили, агенту не отдаём. */
  private drainWake(p: any): void {
    const first = (this.wakeQ || []).join('');
    if (/^[\r\x03\x04\x1b]*$/.test(first)) {
      this.wakeQ = null;
      return;
    }
    const step = (): void => {
      if (this.pty !== p || this.ptyExited || !this.wakeQ) {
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
      setTimeout(step, WAKE_ENTER_MS);
    };
    step();
  }

  /**
   * Окно узнало агента в простом терминале или его выход (t1858). Принимаются агенты, у которых по заголовку видны и
   * «работает», и конец хода: claude и каталог TITLE_RULES. Codex — нет: конец хода у него — OSC 9 и строка хода.
   * Смена — сброс в «состояния нет», как при смене вида (agentChanged).
   */
  setRuns(kind: unknown): string {
    const { log } = this.deps;
    const k = String(kind || '');
    const id = k.startsWith('agent:') ? k.slice(6) : k;
    const runs = this.agent ? '' : id === 'claude' || Object.hasOwn(TITLE_RULES, id) ? id : '';
    this.runsKind = k;
    if (runs === this.runs) return runs;
    log(
      `терминал ${this.sid}: агент во вкладке ${this.runs || 'нет'} → ${runs || 'нет'}${k && !runs ? ` (${k} не принят)` : ''}`,
    );
    this.runs = runs;
    this.settleUntil = 0;
    this.workingAt = 0;
    // Claude вышел посреди хода прогрева (t2029) — дальше в терминале оболочка, прятать нечего.
    this.warmTurn = null;
    if (this.state) {
      this.state = '';
      this.stateAt = new Date().toISOString();
      this.deps.broadcast({ ev: 'state', sid: this.sid, state: '', by: 'runs', at: this.stateAt });
    }
    return runs;
  }

  setState(state: string, by: string): void {
    // Хук и OSC 9 — событие самого агента: рассылаем, даже если состояние уже стоит. Иначе звук пропадает,
    // когда заголовок или ввод успели поставить его раньше (t129). «работает» не повторяем.
    // Codex сообщает конец хода и вопрос дважды: хуком (t1210) и OSC 9. Второе то же состояние от другого из них — не новое событие.
    const twice =
      this.agent === 'codex' &&
      state === this.state &&
      (this.stateBy === 'hook' || this.stateBy === 'osc9') &&
      this.stateBy !== by;
    const told = (by === 'hook' || by === 'osc9') && state !== 'working' && !twice;
    // Ход прогрева claude, запущенного руками (t2029): хуков нет, конец хода — «✳» в заголовке после спиннера (titleState).
    // Раньше проверки «то же состояние»: состояние на время прогрева остаётся «готово», и «✳» иначе не дошёл бы сюда.
    if (this.warmTurn && this.warmTurn.hand && by === 'title' && (state === 'working' || state === 'done')) {
      if (state === 'working') this.warmTurn.busy = true;
      else if (this.warmTurn.busy) {
        this.warmTurn = null;
        this.settleUntil = Date.now() + SETTLE_MS;
        this.deps.log(`терминал ${this.sid}: прогрев кеша — ход закончен (заголовок)`);
      }
      return;
    }
    if (!this.stateAgent || (state === this.state && !told)) return;
    // Ход прогрева (t1826): «работает» и конец хода прячем — окна, доска и звук его не видят, stateAt не двигается.
    // Любое другое (запрос разрешения, ошибка) — ход уже не прогрев: состояние как обычно.
    if (this.warmTurn) {
      if (state === 'working' || state === 'done') {
        if (state === 'done' && by === 'hook') {
          this.warmTurn = null;
          this.deps.log(`терминал ${this.sid}: прогрев кеша — ход закончен`);
        }
        return;
      }
      this.warmTurn = null;
    }
    // loud — звук и мигание по заголовку (t338): у агента без хуков заголовок — единственный голос.
    const now = Date.now();
    const loud =
      by === 'title' &&
      Object.hasOwn(TITLE_RULES, this.stateAgent) &&
      (state === 'waiting' || (state === 'done' && now - this.workingAt >= LOUD_WORK_MS));
    if (state === 'working') {
      this.workingAt = now;
      this.busySeen = false;
    }
    // Строку хода считать заново с нового состояния (t626).
    if (state !== this.state) {
      this.busyOn = 0;
      this.busyOff = 0;
    }
    this.deps.log(`терминал ${this.sid}: состояние ${this.state || 'нет'} → ${state} (${by})${loud ? ' звук' : ''}`);
    this.state = state;
    this.stateBy = by;
    this.stateAt = new Date(now).toISOString();
    if (state === 'done') this.unseen = true;
    else if (state === 'working') this.unseen = false;
    this.deps.broadcast({
      ev: 'state',
      sid: this.sid,
      state,
      by,
      at: this.stateAt,
      unseen: this.unseen,
      ...(loud ? { loud: true } : {}),
    });
  }

  /**
   * Состояние по заголовку. Claude: ◐◑ — работает; ✳ после «работает» — готов (ответ прервали — Stop может не прийти).
   * ✳ при «требует ответа» ничего не меняет: при вопросе «разрешить?» в заголовке тоже ✳ (t11).
   * Codex: «[ ! ] Action Required» — требует ответа, кадр спиннера — работает.
   * Другие агенты — по TITLE_RULES (t334). «Готов» — только после «работает», как у Claude.
   * «Ждёт» в «готов» переводит ответ человека (onInput), а не заголовок.
   */
  private titleState(t: string): void {
    const settled = Date.now() >= this.settleUntil;
    const a = this.stateAgent;
    if (a === 'claude') {
      // Ход прогрева claude, запущенного руками (t2029): состояние остаётся «готово», «✳» после его спиннера — конец хода.
      const warmBusy = !!(this.warmTurn && this.warmTurn.hand && this.warmTurn.busy);
      if (CLAUDE_WORK.test(t)) {
        if (settled) this.setState('working', 'title');
      } else if (CLAUDE_IDLE.test(t) && (this.state === 'working' || warmBusy)) this.setState('done', 'title');
    } else if (a === 'codex') {
      if (CODEX_ASK_TITLE.test(t)) this.setState('waiting', 'title');
      else if (CODEX_WORK.test(t) && settled && this.state !== 'waiting') this.setState('working', 'title');
    } else if (Object.hasOwn(TITLE_RULES, a)) {
      const r = TITLE_RULES[a]!;
      if (r.ask.test(t)) this.setState('waiting', 'title');
      else if (r.work.test(t)) {
        if (settled) this.setState('working', 'title');
      } else if (r.idle.test(t) && this.state === 'working') this.setState('done', 'title');
    }
  }

  /**
   * OSC 9 — уведомление Codex (проба t26). Виды ConEmu «код;параметры» — не уведомление: 9;4;… прогресс, 9;9;путь папка.
   * Конец хода — текст ответа: ответ «1572» — тоже конец хода (t580).
   */
  private onOsc9(d: string): boolean {
    if (this.agent !== 'codex' || /^\d{1,2};/.test(d)) return false;
    this.settleUntil = Date.now() + SETTLE_MS;
    this.setState(CODEX_ASK.test(d) ? 'waiting' : 'done', 'osc9');
    // Первый ход закончен, а номера нет — SessionStart не пришёл (t777): запасной поиск по журналам разговоров.
    if (!(this.desc.meta || {}).codexSessionId) this.codexRollout();
    return true;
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
    const due = Date.now() + ms;
    if (this.busyTimer) {
      if (this.busyDue <= due) return;
      clearTimeout(this.busyTimer);
    }
    // busyReset между таймером и колбэком стирает ссылку — тогда взгляд устарел (t637).
    const t = setTimeout(
      () =>
        this.term.write('', () => {
          if (this.busyTimer !== t) return;
          this.busyTimer = null;
          // Бросок в колбэке записи навсегда останавливает копию экрана вкладки (t633).
          try {
            if (this.deps.alive(this) && this.agent === 'codex') this.busyState();
          } catch (e) {
            this.deps.log(`терминал ${this.sid}: строка хода не разобрана: ${(e as Error)?.stack || e}`);
          }
        }),
      ms,
    );
    this.busyTimer = t;
    this.busyDue = due;
  }

  /** Забыть строку хода (t626): вид вкладки сменили с codex. */
  private busyReset(): void {
    if (this.busyTimer) clearTimeout(this.busyTimer);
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
    this.settleUntil = 0;
    this.workingAt = 0;
    if (!this.state) return;
    this.deps.log(
      `терминал ${this.sid}: вид ${was || 'нет'} → ${this.agent || 'нет'}, состояние ${this.state} → нет (kind)`,
    );
    this.state = '';
    this.stateAt = new Date().toISOString();
    this.deps.broadcast({ ev: 'state', sid: this.sid, state: '', by: 'kind', at: this.stateAt });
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
      const menu = this.menuShown();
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
    const now = Date.now();
    const on = this.busyLine();
    if (on) {
      this.busyOff = 0;
      this.busyOn ||= now;
    } else {
      this.busyOn = 0;
      this.busyOff ||= now;
    }
    let wait = -1;
    if (this.state === 'working') {
      if (on) this.busySeen = true;
      else if (this.busySeen) {
        const off = now - this.busyOff;
        const quiet = now - this.dataAt;
        if (this.busyStopped() || (off >= BUSY_OFF_MS && quiet >= BUSY_QUIET_MS)) this.setState('done', 'screen');
        else wait = Math.max(BUSY_OFF_MS - off, BUSY_QUIET_MS - quiet);
      }
    } else if ((this.state === 'done' || !this.state) && on) {
      if (now - this.busyOn >= BUSY_ON_MS && now >= this.settleUntil) {
        this.setState('working', 'screen');
        this.busySeen = true;
      } else wait = Math.max(BUSY_ON_MS - (now - this.busyOn), this.settleUntil - now);
    }
    // Вывода может больше не быть (ход прервали, строка стоит без перерисовки) — проверить ещё раз по часам.
    if (wait >= 0) this.lookBusy(Math.max(wait, 50));
  }

  /**
   * Ход прервали: надпись «■ Conversation interrupted …» (CODEX_STOPPED) доходит до ряда строки хода или ниже.
   * В узкой панели надпись переносится на несколько рядов и начинается выше. Конец надписи — последний непустой ряд подряд.
   */
  private busyStopped(): boolean {
    if (this.busyRow < 0) return false;
    const b = this.term.buffer.active;
    const text = (y: number): string => b.getLine(b.baseY + y)?.translateToString(true) || '';
    for (let y = this.term.rows - 1; y >= 0 && y >= this.busyRow - CODEX_STOPPED_ROWS; y--) {
      if (!CODEX_STOPPED.test(text(y))) continue;
      let end = y;
      while (end + 1 < this.term.rows && end - y < CODEX_STOPPED_ROWS && text(end + 1).trim()) end++;
      if (end >= this.busyRow) return true;
    }
    return false;
  }

  /**
   * Меню выбора Codex на экране (t1210): пункт под курсором «› 1. …», ещё пункт «2. …» и подсказка «enter confirm» или
   * «press enter». Смотрится только до разговора — вопросы в ходе ставят хук и OSC 9.
   */
  private menuShown(): boolean {
    const b = this.term.buffer.active;
    let cur = false;
    let other = false;
    let hint = false;
    for (let y = b.baseY; y < b.baseY + this.term.rows; y++) {
      const s: string = b.getLine(y)?.translateToString(true) || '';
      if (/^\s*›\s*\d+\.\s+\S/.test(s)) cur = true;
      else if (/^\s*\d+\.\s+\S/.test(s)) other = true;
      else if (/\benter\b.*\b(confirm|continue|select)|\bpress enter\b/i.test(s)) hint = true;
    }
    return cur && other && hint;
  }

  /** Есть ли на экране живая строка хода Codex: снизу вверх первая подходящая, с буквы в первой клетке, «esc» жирный, скобка тусклая. */
  private busyLine(): boolean {
    const b = this.term.buffer.active;
    const cell = b.getNullCell();
    for (let y = b.baseY + this.term.rows - 1; y >= b.baseY; y--) {
      const line = b.getLine(y);
      const s: string = line?.translateToString(true) || '';
      const m = CODEX_BUSY.exec(s);
      if (!line || !m || !CODEX_BUSY_START.test(s)) continue;
      // Обрезанный хвост — только у края панели и только начало «esc to interrupt)».
      if (m[2] !== CODEX_BUSY_TAIL && (s.length < this.term.cols || !CODEX_BUSY_TAIL.startsWith(m[3] ?? ''))) continue;
      // Позиция в строке — номер клетки, если левее нет широких знаков; иначе оформление не сверить.
      const x = m.index;
      const esc = x + (m[1] ?? '').length + 4;
      if (line.getCell(x, cell)?.getChars() !== '(' || !cell.isDim()) continue;
      if (line.getCell(esc, cell)?.getChars() !== 'e' || !cell.isBold()) continue;
      this.busyRow = y - b.baseY;
      return true;
    }
    return false;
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
    if (Date.now() > this.da1Until) {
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

  /**
   * Процесс в pty вышел. node-pty с conpty.dll знает код выхода сразу, а событие exit шлёт, когда дочитан вывод, — через
   * ~60 мс. Открытого признака нет — смотрим код выхода у агента node-pty.
   */
  get ptyExited(): boolean {
    const a = this.pty._agent;
    return !!a && a.exitCode !== undefined;
  }

  /** Вывод процесса: в копию экрана и подписчикам — сразу, мимо общей очереди сигналов: порядок кусков важнее. */
  private onData(d: string): void {
    if (this.da1Until) d = this.answerDa1(d);
    if (!d) return;
    this.outAt = Date.now();
    this.term.write(d);
    if (this.agent === 'codex') {
      this.dataAt = Date.now();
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
    let s: string = this.serializer.serialize();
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
  private onAltScroll(): void {
    const b = this.term._core.buffer;
    if (
      this.term.buffer.active.type !== 'alternate' ||
      !this.agent ||
      b.scrollTop !== 0 ||
      b.scrollBottom !== this.term.rows - 1
    )
      return;
    if (Date.now() < this.joltCalm) return;
    if (this.joltTimer) clearTimeout(this.joltTimer);
    this.joltTimer = setTimeout(() => this.jolt(), JOLT_QUIET_MS);
  }

  /** Ширина pty на столбец меньше и обратно: программа рисует кадр заново. Копия экрана и окна размер не меняют. */
  private jolt(): void {
    this.joltTimer = null;
    if (this.ptyExited || this.cols < 3) return;
    this.joltCalm = Date.now() + JOLT_STEP_MS + JOLT_CALM_MS;
    this.deps.log(`терминал ${this.sid}: альтернативный экран сдвинут не программой — перерисовка`);
    try {
      this.pty.resize(this.cols - 1, this.rows);
    } catch {
      return;
    }
    setTimeout(() => {
      this.joltCalm = Date.now() + JOLT_CALM_MS;
      if (!this.ptyExited) {
        try {
          this.pty.resize(this.cols, this.rows);
        } catch {
          // процесс уже вышел
        }
      }
    }, JOLT_STEP_MS);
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

  /** Погасить дерево процесса терминала. Номер свой? (t141, own-root.js). Чужой или процесса нет — только консоль. */
  killTree(): Promise<void> {
    const { log } = this.deps;
    const pid = this.pty.pid;
    const close = (): void => {
      try {
        this.pty.kill();
      } catch (e) {
        log(`терминал ${this.sid}: консоль не закрылась (${(e as Error)?.message || e})`);
      }
    };
    if (process.platform !== 'win32') return this.terminateGroup();
    if (!pid || this.ptyExited) {
      close();
      return Promise.resolve();
    }
    return ownRoot
      .check(pid, this.spawnFrom, this.spawnTo)
      .then(({ verdict, started }: { verdict: string; started?: number }) => {
        if (verdict === 'foreign' || verdict === 'absent') {
          log(
            `терминал ${this.sid}: номер ${pid} ${verdict === 'absent' ? 'уже свободен' : `занят чужим процессом (запущен ${started ? new Date(started).toISOString() : 'время не читается'})`} — дерево не гашу`,
          );
          return;
        }
        // PowerShell не ответил — гасим как раньше: иначе его сбой оставит живыми деревья Codex.
        if (verdict === 'unknown')
          log(`терминал ${this.sid}: не узнал, свой ли номер ${pid} (PowerShell не ответил), гашу дерево как раньше`);
        // Корень мог выйти, пока шла сверка: /T по вышедшему корню сирот не найдёт, а номер может достаться чужому (t98).
        if (this.ptyExited) return;
        return new Promise<void>((resolve) => {
          execFile(
            TASKKILL,
            ['/PID', String(pid), '/T', '/F'],
            { windowsHide: true, timeout: TREE_KILL_MS },
            (err: any) => {
              // Код не 0 бывает и по делу: процесс из дерева вышел сам, пока taskkill шёл. Текст taskkill — в кодировке консоли, не пишем.
              if (err) log(`терминал ${this.sid}: taskkill дерева ${pid} — код ${err.code}`);
              resolve();
            },
          );
        });
      })
      .then(close, (e: unknown) => {
        log(`терминал ${this.sid}: остановка дерева упала — ${(e as Error)?.stack || e}`);
        close();
      });
  }

  /**
   * Закрыть терминал вне Windows (t222-Б). node-pty запускает корень в своей сессии (forkpty → setsid): номер корня — номер
   * группы, и дети вкладки в ней же. SIGHUP всей группе — как закрытие окна терминала; кто не вышел за GROUP_KILL_MS — SIGKILL.
   * Группа уже пуста — kill бросает ESRCH, это не ошибка.
   */
  private terminateGroup(): Promise<void> {
    const pid = this.pty.pid;
    const group = (sig: NodeJS.Signals | 0): boolean => {
      try {
        process.kill(-pid, sig);
        return true;
      } catch {
        return false;
      }
    };
    if (pid && !this.ptyExited) group('SIGHUP');
    try {
      this.pty.kill();
    } catch {
      // консоль уже закрыта
    }
    if (!pid) return Promise.resolve();
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = (): void => {
        if (!group(0)) return resolve();
        if (Date.now() - t0 >= GROUP_KILL_MS) {
          this.deps.log(`терминал ${this.sid}: группа ${pid} не вышла по SIGHUP за ${GROUP_KILL_MS} мс — SIGKILL`);
          group('SIGKILL');
          return resolve();
        }
        setTimeout(tick, 100);
      };
      tick();
    });
  }

  /**
   * Терминал кончился: таймеры снять, копию экрана закрыть. Журнал вкладки (t1059): meta.logPath от плагина — буфер
   * экрана простым текстом в файл; вывод до выхода дочитывается пустой записью.
   */
  finish(): void {
    const { log } = this.deps;
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
    if (this.wakeTimer) {
      clearInterval(this.wakeTimer);
      this.wakeTimer = null;
    }
    this.wakeQ = null;
    if (this.busyTimer) clearTimeout(this.busyTimer);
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
