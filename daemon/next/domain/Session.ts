// Domain (plan 7.3), first cut: one terminal — a pty, a copy of its screen and its description.
// PORTED from the Session class of daemon/daemon.js: description fields, spawn options, pidReady, read as text, input,
// tree kill through own-root + taskkill. NOT PORTED YET: attach/detach and snapshots, resize, titles and agent states,
// hooks, sleep, warm, tab log (meta.logPath), releasePty (t1752: node-pty 1.2 keeps a worker per exited terminal),
// non-Windows group kill. The daemon answers `не перенесено: <cmd>` for the commands that need them.
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import platform from '../../platform.js';
import ownRoot from '../../own-root.js';
import { tabEnv } from '../core/tab-env.ts';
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
}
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
  readonly cols: number;
  readonly rows: number;
  readonly term: any;
  readonly pty: any;
  readonly pidReady: Promise<void>;
  readonly spawnFrom: number;
  spawnTo: number;
  /** Номер корня виден: только после этого терминал есть в list. */
  ready = false;
  killed = false;
  ptyExited = false;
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
    this.term.loadAddon(new native.Unicode11Addon());
    this.term.unicode.activeVersion = '11';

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
    p.onData((d: string) => this.term.write(d));
    p.onExit(({ exitCode }: { exitCode: number }) => {
      this.ptyExited = true;
      deps.onExit(this, exitCode);
    });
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
      attached: 0,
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

  /** Текст экрана — после разбора уже пришедшего вывода. */
  read(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.term.write('', () => {
        // Бросок здесь остановил бы копию экрана вкладки навсегда (t633) — ошибку в журнал, клиенту отказ.
        try {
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
