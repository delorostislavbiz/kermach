// Domain (plan 7.3), first cut: one terminal — a pty, a copy of its screen and its description.
// PORTED from the Session class of daemon/daemon.js: description fields, spawn options, pidReady, read (text and ansi),
// input, attach with a snapshot and held output, resize with the cursor kept, tree kill through own-root + taskkill.
// NOT PORTED YET: titles and states by title/OSC 9/input, the DA1 answer, redraw of a scrolled alternate screen (t1464),
// sleep, warm, tab log (meta.logPath), releasePty (t1752: node-pty 1.2 keeps a worker per exited terminal),
// non-Windows group kill. The daemon answers `не перенесено: <cmd>` for the commands that need them.
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import platform from '../../platform.js';
import ownRoot from '../../own-root.js';
import { tabEnv } from '../core/tab-env.ts';
import { makeKeepCursor, type KeepCursor } from '../core/keep-cursor.ts';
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
let attachSeq = 0;
export interface SessionDeps {
  readonly native: Native;
  readonly log: LogFn;
  readonly hookToken: string;
  readonly hookPort: () => string;
  readonly onExit: (s: Session, code: number) => void;
}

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
  stateBy = '';
  stateAt = '';
  settleUntil = 0;
  claudeIdAt = 0;

  /** Вид вкладки-агента: claude, codex, credits, имя из agent:<имя>; '' — обычный терминал. */
  get agent(): string {
    const k = String((this.desc.meta && this.desc.meta.kind) || '');
    if (k === 'claude' || k === 'codex' || k === 'credits') return k;
    return k.startsWith('agent:') ? k.slice(6) : '';
  }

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
    this.keep = makeKeepCursor(log);

    this.spawnFrom = Date.now();
    const p = native.pty.spawn(o.file, this.desc.args, {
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
      runs: '',
    };
  }

  input(d: string): void {
    this.pty.write(d);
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
    if (!d) return;
    this.term.write(d);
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

  resize(cols: number, rows: number): void {
    cols = Math.max(2, Math.floor(cols));
    rows = Math.max(2, Math.floor(rows));
    if (!cols || !rows || (cols === this.cols && rows === this.rows)) return;
    const { log } = this.deps;
    // Смена размера — в журнал (d370): по нему видно, менялась ли высота или ширина в момент порчи экрана (t1154).
    log(`терминал ${this.sid}: размер ${this.cols}x${this.rows} → ${cols}x${rows}`);
    this.cols = cols;
    this.rows = rows;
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
          const b = this.term.buffer.active;
          const lines: string[] = [];
          for (let i = 0; i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? '');
          while (lines.length && !lines[lines.length - 1]) lines.pop();
          resolve(lines.join('\n'));
        } catch (e) {
          this.deps.log(`терминал ${this.sid}: вывод не прочитан: ${(e as Error)?.stack || e}`);
          reject(e);
        }
      });
    });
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

  dispose(): void {
    this.term.dispose();
  }
}
