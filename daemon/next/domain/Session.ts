// Domain (plan 7.3): one terminal — a pty, a copy of its screen, its description and the state of the agent in it.
// PORTED from the Session class of daemon/daemon.js (Russian comments and ticket numbers kept): description fields,
// spawn options and arguments, pidReady, the DA1 answer, read (text and ansi), input, attach with a snapshot and held
// output, resize with the cursor kept, the title and autoTitle, agent states by hook, title, OSC 9, input and the Codex
// turn line, `runs`, redraw of a scrolled alternate screen (t1464), the tab log (meta.logPath), tree kill.
// NOT PORTED YET: sleep and wake (so `noteInput`, `hold`), warm, the Codex rollout fallback (t777), releasePty (t1752:
// node-pty 1.2 keeps a worker per exited terminal), group kill outside Windows.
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
import {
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
  readonly pty: any;
  readonly pidReady: Promise<void>;
  readonly spawnFrom: number;
  spawnTo: number;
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
  /** Когда в вкладку последний раз ввели Enter (мс). */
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

    this.da1Until = Date.now() + DA1_MS;
    this.spawnFrom = Date.now();
    const p = native.pty.spawn(o.file, ptyArgs(this.desc.args, process.platform), {
      name: 'xterm-256color',
      cols,
      rows,
      cwd,
      env: tabEnv({
        env: process.env,
        extra: o.env,
        platform: process.platform,
        hookToken: deps.hookToken,
        tabKey: this.sid,
        hookPort: deps.hookPort(),
      }),
      useConptyDll: true,
    });
    this.pty = p;
    this.spawnTo = Date.now();
    this.pidReady = ownRoot.whenPid(p).then(({ at }: { at: number }) => {
      this.spawnTo = at;
    });
    p.onData((d: string) => this.onData(d));
    p.onExit(({ exitCode }: { exitCode: number }) => deps.onExit(this, exitCode));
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
    };
  }

  /** Ввод из окна или от плагина (write) — в процесс, с отметками состояния и времени. */
  input(d: string): void {
    this.onInput(d);
    if (d.includes('\r')) this.enterAt = Date.now();
    this.pty.write(d);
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
    if (!this.stateAgent || (state === this.state && !told)) return;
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
      if (CLAUDE_WORK.test(t)) {
        if (settled) this.setState('working', 'title');
      } else if (CLAUDE_IDLE.test(t) && this.state === 'working') this.setState('done', 'title');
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
    return true;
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
    if (process.platform !== 'win32' || !pid || this.ptyExited) {
      close();
      return Promise.resolve();
    }
    return ownRoot
      .check(pid, this.spawnFrom, this.spawnTo)
      .then(({ verdict }: { verdict: string }) => {
        if (verdict === 'foreign' || verdict === 'absent') {
          log(
            `терминал ${this.sid}: номер ${pid} ${verdict === 'absent' ? 'уже свободен' : 'занят чужим процессом'} — дерево не гашу`,
          );
          return;
        }
        return new Promise<void>((resolve) => {
          execFile(TASKKILL, ['/T', '/F', '/PID', String(pid)], { timeout: TREE_KILL_MS, windowsHide: true }, () =>
            resolve(),
          );
        });
      })
      .then(close, (e: unknown) => {
        log(`терминал ${this.sid}: остановка дерева упала — ${(e as Error)?.stack || e}`);
        close();
      });
  }

  /**
   * Терминал кончился: таймеры снять, копию экрана закрыть. Журнал вкладки (t1059): meta.logPath от плагина — буфер
   * экрана простым текстом в файл; вывод до выхода дочитывается пустой записью.
   */
  finish(): void {
    const { log } = this.deps;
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
