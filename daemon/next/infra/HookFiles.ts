// Infra (plan 7.2): the hooks settings file for `claude --settings` and the hook flags of Codex.
// Ported from daemon/daemon.js: nodeCommand, userCrossSessionInbound, writeHooksSettings, codexHookNode,
// makeCodexHookArgs, codexTrust, codexAsk, codexHookCheck. Russian comments and ticket numbers kept.
// The only change: the paths, the log and the folder of the helper scripts are parameters.
import crypto from 'node:crypto';
import { Context } from 'effect';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import protocol from '../../protocol.js';
import platform from '../../platform.js';
import type { LogFn } from './Log.ts';
import { orElse } from './safe.ts';

const { lineReader } = protocol;
// Секунды. Событий мало, тело маленькое.
const HOOK_TIMEOUT = 5;
const HOOK_EVENTS = ['UserPromptSubmit', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure'];
// Notification (t1380): «требует ответа» только по этим notification_type.
const NOTIFY_WAIT = ['elicitation_dialog', 'permission_prompt'];
// Хуки Codex (t777, t1210): обёртка шлёт событие на /hook/codex.
const CODEX_HOOK_EVENTS: Record<string, string> = {
  SessionStart: 'session_start',
  UserPromptSubmit: 'user_prompt_submit',
  PermissionRequest: 'permission_request',
  Stop: 'stop',
};
// Секунды; входит в хэш доверия хуку (codexHookArgs) — менять только вместе с ним.
const CODEX_HOOK_TIMEOUT = 10;
// Сколько ждать один ответ app-server, мс.
const CODEX_ASK_MS = 5000;
const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');

export interface CodexHookCheck {
  args: string[];
  state: 'ok' | 'fixed' | 'off';
  version: string;
  why: string;
  at: number;
}
type Asked = { version: string; hooks: any[] } | { error: string };

/** The service tag: the hook files of this daemon (plan 03 S3). */
export class HookFilesService extends Context.Service<HookFilesService, HookFiles>()('kermach/HookFiles') {}

export interface HookFiles {
  /** Файл настроек для claude --settings: путь или пусто, если записать не вышло. */
  writeHooksSettings: (port: number) => string;
  /** Флаги -c хука Codex (t777). */
  makeCodexHookArgs: () => string[];
  codexHookCheck: (args: string[], file: string, pre: string[], cwd: string, again: boolean) => Promise<CodexHookCheck>;
}

/** scripts — папка с claude-statusline.js и codex-hook.js (у прежнего демона — его же папка). */
export function makeHookFiles(o: {
  log: LogFn;
  dataDir: string;
  scripts: string;
  /** Stop the tree of a process by its number (Windows). The tests watch it; the daemon runs taskkill. */
  killTree?: (pid: number, done: (err: Error | null) => void) => void;
}): HookFiles {
  const { log } = o;
  const killTree =
    o.killTree ??
    ((pid: number, done: (err: Error | null) => void): void =>
      void execFile(TASKKILL, ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, done));
  const HOOKS_SETTINGS = path.join(o.dataDir, 'hooks-settings.json');
  const RATE_LIMITS_FILE = path.join(o.dataDir, 'claude-rate-limits.json');
  const STATUSLINE = path.join(o.scripts, 'claude-statusline.js');
  const CODEX_HOOK = path.join(o.scripts, 'codex-hook.js');
  // Итог проверки хука у самого Codex (t797): ключ — версия программы и строка хука.
  const CODEX_HOOK_FILE = path.join(o.dataDir, 'codex-hook.json');
  /** Строка command хука из codexHookArgs: по ней свой хук находится в ответе hooks/list (t797). */
  let codexHookCommand = '';

  /**
   * node для строки состояния: полный путь из PATH (у Claude может быть другой PATH), иначе просто node.
   * process.execPath не годится: демон идёт под electron.exe. t239: на Mac под Electron — свой бинарник программы как Node.
   */
  const nodeCommand = (): string =>
    platform.nodeCommand({
      platform: process.platform,
      pathEnv: process.env.PATH || '',
      execPath: process.execPath,
      electron: !!process.versions.electron,
    });

  /** crossSessionInbound из settings.json человека (t1273): папка CLAUDE_CONFIG_DIR или ~/.claude. Файл только читается. */
  const userCrossSessionInbound = (): unknown => {
    const file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')).crossSessionInbound;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        log(`не прочитал ${file}: ${e} — crossSessionInbound: accept`);
      return undefined;
    }
  };

  const writeHooksSettings = (port: number): string => {
    const hook = {
      type: 'http',
      url: `http://127.0.0.1:${port}/hook/claude`,
      timeout: HOOK_TIMEOUT,
      // Две переменные в заголовках Claude 2.1.289 подставляет обе (проба t67).
      headers: { 'X-Kermach-Token': '$KERMACH_HOOK_TOKEN', 'X-Kermach-Tab': '$KERMACH_TAB_KEY' },
      allowedEnvVars: ['KERMACH_HOOK_TOKEN', 'KERMACH_TAB_KEY'],
    };
    const hooks: Record<string, any[]> = {};
    for (const ev of HOOK_EVENTS)
      hooks[ev] = [
        ev === 'PermissionRequest'
          ? { matcher: '*', hooks: [hook] }
          : ev === 'Notification'
            ? { matcher: NOTIFY_WAIT.join('|'), hooks: [hook] }
            : { hooks: [hook] },
      ];
    const fwd = (p: string): string => platform.shellArg(process.platform, p);
    // Строка состояния: обёртка пишет лимиты в файл и показывает строку пользователя из ~/.claude/settings.json (t41).
    const statusLine = { type: 'command', command: `${nodeCommand()} ${fwd(STATUSLINE)} ${fwd(RATE_LIMITS_FILE)}` };
    try {
      const tmp = HOOKS_SETTINGS + '.tmp';
      // Сообщения других сессий (SendMessage) вкладка принимает сразу (t1211). Значение --settings главнее settings.json
      // человека, поэтому своё значение человека (ask, deny) не перебиваем (t1273); читается при старте демона.
      const own = userCrossSessionInbound();
      if (own !== undefined && own !== 'accept')
        log(`crossSessionInbound: ${JSON.stringify(own)} из settings.json человека — accept во вкладки не кладу`);
      const inbound = own === undefined || own === 'accept' ? { crossSessionInbound: 'accept' } : {};
      fs.writeFileSync(tmp, JSON.stringify({ hooks, statusLine, ...inbound }, null, 2));
      fs.renameSync(tmp, HOOKS_SETTINGS);
      return HOOKS_SETTINGS;
    } catch (e) {
      log(`не записал ${HOOKS_SETTINGS}: ${e} — Claude будет без хуков`);
      return '';
    }
  };

  /**
   * Начало команды хука Codex: node полным путём (t793). Codex 0.162 зовёт хук оболочкой сессии: по умолчанию PowerShell
   * «-Command <команда>», иначе «%COMSPEC% /C "<команда>"». Путь в кавычках в начале PowerShell считает строкой, а не командой.
   * Путь без пробелов и кавычек работает в обеих: путь с пробелом (C:\Program Files\nodejs) — коротким именем 8.3.
   * Коротких имён на томе нет — «& "путь"»: работает в PowerShell, в cmd хук не запустится. Пусто — node.exe в PATH нет.
   */
  const codexHookNode = (): string => {
    const node = nodeCommand();
    if (process.platform !== 'win32') return node;
    if (!node.startsWith('"')) return '';
    const full = node.slice(1, -1).replace(/\//g, '\\');
    if (!/\s/.test(full)) return full.replace(/\\/g, '/');
    let short = '';
    try {
      short = String(
        execFileSync(
          process.env.ComSpec || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'),
          [`/d /s /c "for %I in ("${full}") do @echo %~sI"`],
          // windowsVerbatimArguments есть у Node, но не в типах execFileSync.
          { windowsVerbatimArguments: true, windowsHide: true, encoding: 'utf8', timeout: 5000 } as any,
        ),
      ).trim();
    } catch (e) {
      log(`короткое имя ${full} не узнал: ${e}`);
    }
    if (short && !/\s/.test(short) && fs.existsSync(short)) return short.replace(/\\/g, '/');
    log(`у ${full} нет короткого имени 8.3 — хук Codex через «& "путь"», он сработает только в PowerShell`);
    return `& "${full.replace(/\\/g, '/')}"`;
  };

  /** Флаги доверия хукам — одна таблица: ключи и хэши — строки TOML в записи JSON. */
  const codexTrust = (trust: Array<{ key: string; hash: string }>): string[] => [
    '-c',
    `hooks.state={${trust.map((t) => `${JSON.stringify(t.key)}={trusted_hash=${JSON.stringify(t.hash)}}`).join(',')}}`,
  ];

  /**
   * Хук SessionStart Codex и доверие к нему — только флагами -c, ~/.codex не меняется (t777).
   * Хук из -c Codex запускает, только если в hooks.state есть его хэш. Ключ — слой флагов (SessionFlags):
   * «<session-flags>/config.toml» от корня диска, событие, номера группы и хука. Хэш — sha256 от JSON хука с отсортированными
   * ключами (codex 0.162). Новая формула в другой версии Codex — хук молча не запустится.
   * hooks.state — таблицей значением. Строки TOML — в записи JSON: те же кавычки и \", \\, \uXXXX.
   */
  const makeCodexHookArgs = (): string[] => {
    const node = codexHookNode();
    if (!node) {
      log('node.exe в PATH не найден — Codex будет без хуков, номер найдёт codexRollout');
      return [];
    }
    const command = `${node} ${platform.shellArg(process.platform, CODEX_HOOK)}`;
    const sorted = (v: any): any =>
      Array.isArray(v)
        ? v.map(sorted)
        : v && typeof v === 'object'
          ? Object.fromEntries(
              Object.keys(v)
                .sort()
                .map((k) => [k, sorted(v[k])]),
            )
          : v;
    const args: string[] = [];
    const trust: Array<{ key: string; hash: string }> = [];
    // Каждое событие — свой -c и свой ключ доверия; таблица hooks.state одна на все (t1210).
    for (const [ev, name] of Object.entries(CODEX_HOOK_EVENTS)) {
      const identity = {
        event_name: name,
        hooks: [{ type: 'command', command, timeout: CODEX_HOOK_TIMEOUT, async: false }],
      };
      trust.push({
        key: `${process.platform === 'win32' ? 'C:\\<session-flags>\\config.toml' : '/<session-flags>/config.toml'}:${name}:0:0`,
        hash: `sha256:${crypto
          .createHash('sha256')
          .update(JSON.stringify(sorted(identity)))
          .digest('hex')}`,
      });
      args.push(
        '-c',
        `hooks.${ev}=[{hooks=[{type="command",command=${JSON.stringify(command)},timeout=${CODEX_HOOK_TIMEOUT}}]}]`,
      );
    }
    codexHookCommand = command;
    return [...args, ...codexTrust(trust)];
  };

  /**
   * Спросить сам Codex о своём хуке (t797): codex app-server с флагами хука, initialize и hooks/list.
   * Процесс гасится деревом в любом исходе. ~/.codex только читается.
   */
  const codexAsk = (file: string, pre: string[], cwd: string, args: string[]): Promise<Asked> =>
    new Promise((resolve) => {
      let p: ChildProcess;
      try {
        p = spawn(file, [...pre, 'app-server', ...args], { cwd, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      } catch (e) {
        resolve({ error: `не запустился: ${e}` });
        return;
      }
      let done = false;
      const finish = (r: Asked): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (process.platform === 'win32' && p.pid) {
          // D-009: дерево гасится по номеру, только пока корень не вышел (как в ProcessTree, t98). Номер вышедшего
          // процесса система отдаёт другому, и taskkill /T /F погасил бы чужое дерево. Прежний демон гасит всегда.
          if (p.exitCode === null && p.signalCode === null)
            killTree(p.pid, (err) => {
              // Код не 0 бывает и по делу: app-server вышел сам раньше taskkill.
              if (err && p.exitCode === null)
                log(`codex app-server ${p.pid}: taskkill дерева — код ${(err as any).code}`);
            });
        } else {
          try {
            p.kill();
          } catch {
            // уже вышел
          }
        }
        resolve(r);
      };
      const timer = setTimeout(
        () => finish({ error: `app-server не ответил за ${CODEX_ASK_MS / 1000} с` }),
        CODEX_ASK_MS,
      );
      p.on('error', (e) => finish({ error: `не запустился: ${e.message}` }));
      p.on('exit', (code) => finish({ error: `app-server вышел с кодом ${code}` }));
      let version = '';
      const send = (m: unknown): void => {
        try {
          p.stdin?.write(JSON.stringify(m) + '\n');
        } catch {
          // канал закрыт
        }
      };
      p.stdin?.on('error', () => {});
      p.stdout?.setEncoding('utf8');
      p.stdout?.on(
        'data',
        lineReader((m: any) => {
          if (m.id === 1) {
            if (m.error) return finish({ error: `initialize: ${JSON.stringify(m.error).slice(0, 200)}` });
            // userAgent — «<клиент>/<версия Codex> (…)».
            version =
              (/\/(\d+\.\d+\.\d+\S*)/.exec(String((m.result && m.result.userAgent) || '')) || ['', ''])[1] ?? '';
            send({ method: 'initialized' });
            send({ method: 'hooks/list', id: 2, params: { cwds: [cwd] } });
          } else if (m.id === 2) {
            if (m.error) return finish({ error: `hooks/list: ${JSON.stringify(m.error).slice(0, 200)}` });
            const all: any[] = [];
            const walk = (v: any): void => {
              if (Array.isArray(v)) v.forEach(walk);
              else if (v && typeof v === 'object') {
                if (typeof v.key === 'string' && typeof v.currentHash === 'string') all.push(v);
                else Object.values(v).forEach(walk);
              }
            };
            walk(m.result);
            finish({
              version,
              hooks: all.filter((h) => h.command === codexHookCommand && /<session-flags>/.test(h.key)),
            });
          }
        }),
      );
      send({
        method: 'initialize',
        id: 1,
        params: { clientInfo: { name: 'kermach', title: 'Kermach', version: '1' } },
      });
    });

  /** Проверки по ключу — одна на запуск демона: вкладки Codex ждут одну и ту же. */
  const codexChecks = new Map<string, Promise<CodexHookCheck>>();

  /**
   * Флаги хука, которым Codex доверяет (t797). Хэш считает codexHookArgs по формуле Codex 0.162; другая версия могла её
   * сменить. Поэтому: спросить Codex; не trusted — взять его currentHash и спросить ещё раз. Не вышло — без хука (state off).
   * Итог ok, fixed и off с ответом Codex пишется в CODEX_HOOK_FILE по версии и строке хука; нет ответа — только в памяти.
   */
  const codexHookCheck = (
    codexHookArgs: string[],
    file: string,
    pre: string[],
    cwd: string,
    again: boolean,
  ): Promise<CodexHookCheck> => {
    /** Отметка программы: обновили Codex — другой ключ. */
    let stamp = '';
    for (const f of [pre[0], file]) {
      // нет файла — следующий
      const st = orElse(() => fs.statSync(f as string), null);
      if (!st) continue;
      stamp += `${f}:${st.size}:${st.mtimeMs};`;
      break;
    }
    const key = crypto
      .createHash('sha256')
      .update(JSON.stringify([codexHookArgs, file, pre, stamp]))
      .digest('hex')
      .slice(0, 16);
    if (again) codexChecks.delete(key);
    const was = codexChecks.get(key);
    if (was) return was;
    const run = (async (): Promise<CodexHookCheck> => {
      if (!again) {
        // файла нет или он не JSON — проверяем заново
        const last = orElse<CodexHookCheck | null>(() => {
          const saved = JSON.parse(fs.readFileSync(CODEX_HOOK_FILE, 'utf8'));
          if (saved && saved.key === key && saved.check && Array.isArray(saved.check.args)) {
            log(`хук Codex: итог прошлой проверки из ${CODEX_HOOK_FILE} — ${saved.check.state}`);
            return saved.check as CodexHookCheck;
          }
          return null;
        }, null);
        if (last) return last;
      }
      let r: CodexHookCheck;
      // Все ли наши хуки (по одному на событие CODEX_HOOK_EVENTS) есть и доверены; иначе — первый недоверенный.
      const want = Object.keys(CODEX_HOOK_EVENTS).length;
      const untrusted = (hooks: any[]): string =>
        hooks.length < want
          ? `хуков ${hooks.length} из ${want}`
          : (hooks.find((h) => h.trustStatus !== 'trusted') || { trustStatus: '' }).trustStatus;
      const first = await codexAsk(file, pre, cwd, codexHookArgs);
      if ('error' in first) r = { args: [], state: 'off', version: '', why: first.error, at: Date.now() };
      else if (!first.hooks.length)
        r = { args: [], state: 'off', version: first.version, why: 'наших хуков нет в hooks/list', at: Date.now() };
      else if (!untrusted(first.hooks))
        r = { args: codexHookArgs, state: 'ok', version: first.version, why: '', at: Date.now() };
      else {
        const before = untrusted(first.hooks);
        const args = [
          ...codexHookArgs.slice(0, -2),
          ...codexTrust(first.hooks.map((h) => ({ key: h.key, hash: h.currentHash }))),
        ];
        const second = await codexAsk(file, pre, cwd, args);
        if (!('error' in second) && second.hooks.length && !untrusted(second.hooks)) {
          r = { args, state: 'fixed', version: second.version, why: `было ${before}`, at: Date.now() };
          log(`Codex ${second.version || '?'} сменил формулу хэша хука: был ${before}, хэш взят у Codex`);
        } else {
          const why = 'error' in second ? second.error : `и с хэшем Codex — ${untrusted(second.hooks) || 'хуков нет'}`;
          r = { args: [], state: 'off', version: first.version, why: `${before}, ${why}`, at: Date.now() };
        }
      }
      log(
        `хук Codex${r.version ? ' ' + r.version : ''}: ${r.state === 'off' ? `не работает (${r.why}) — вкладки Codex без хука, номер найдёт codexRollout` : r.state === 'fixed' ? 'работает с хэшем от Codex' : 'работает'}`,
      );
      // Нет ответа Codex — не запоминать: в следующий запуск проверить снова.
      if (r.state !== 'off' || r.version) {
        try {
          fs.writeFileSync(CODEX_HOOK_FILE, JSON.stringify({ key, check: r }, null, 2));
        } catch (e) {
          log(`не записал ${CODEX_HOOK_FILE}: ${e}`);
        }
      }
      return r;
    })();
    codexChecks.set(key, run);
    return run;
  };

  return { writeHooksSettings, makeCodexHookArgs, codexHookCheck };
}
