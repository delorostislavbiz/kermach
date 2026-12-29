// Infra (plan 7.2): the hooks settings file for `claude --settings` and the hook flags of Codex.
// Ported from daemon/daemon.js: nodeCommand, userCrossSessionInbound, writeHooksSettings, codexHookNode,
// makeCodexHookArgs, codexTrust, codexAsk, codexHookCheck. Ticket numbers kept.
// The only change: the paths, the log and the folder of the helper scripts are parameters.
import crypto from 'node:crypto';
import { Context } from 'effect';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import protocol from '../../protocol.js';
import * as platform from '../../src/platform.ts';
import type { LogFn } from './Log.ts';
import { renameWaiting, type RenameFs } from './Rename.ts';
import { orElse } from './safe.ts';

const { lineReader } = protocol;
// Seconds. There are few events and the body is small.
const HOOK_TIMEOUT = 5;
const HOOK_EVENTS = ['UserPromptSubmit', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure'];
// Notification (t1380): "waiting for an answer" only for these notification_type values.
const NOTIFY_WAIT = ['elicitation_dialog', 'permission_prompt'];
// The Codex hooks (t777, t1210): the wrapper sends the event to /hook/codex.
const CODEX_HOOK_EVENTS: Record<string, string> = {
  SessionStart: 'session_start',
  UserPromptSubmit: 'user_prompt_submit',
  PermissionRequest: 'permission_request',
  Stop: 'stop',
};
// Seconds; it is part of the hash that trusts the hook (codexHookArgs) — change it only together with the hash.
const CODEX_HOOK_TIMEOUT = 10;
// How long to wait for one answer of app-server, ms.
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
  /** The settings file for claude --settings: the path, or empty if it could not be written. */
  writeHooksSettings: (port: number) => string;
  /** The -c flags of the Codex hook (t777). */
  makeCodexHookArgs: () => string[];
  codexHookCheck: (args: string[], file: string, pre: string[], cwd: string, again: boolean) => Promise<CodexHookCheck>;
}

/** scripts — the folder with claude-statusline.js and codex-hook.js (for the previous daemon it is its own folder). */
export function makeHookFiles(o: {
  log: LogFn;
  dataDir: string;
  scripts: string;
  /** Stop the tree of a process by its number (Windows). The tests watch it; the daemon runs taskkill. */
  killTree?: (pid: number, done: (err: Error | null) => void) => void;
  /** The rename of the settings file; a test gives its own. */
  renameFs?: RenameFs;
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
  // The result of the hook check against Codex itself (t797): the key is the version of the program and the hook line.
  const CODEX_HOOK_FILE = path.join(o.dataDir, 'codex-hook.json');
  /** The command line of the hook from codexHookArgs: it is how our own hook is found in the hooks/list reply (t797). */
  let codexHookCommand = '';

  /**
   * node for the status line: the full path from PATH (Claude may have another PATH), otherwise just node.
   * process.execPath does not fit: the daemon runs under electron.exe. t239: on a Mac under Electron it is the own binary of the program, used as Node.
   */
  const nodeCommand = (): string =>
    platform.nodeCommand({
      platform: process.platform,
      pathEnv: process.env.PATH || '',
      execPath: process.execPath,
      electron: !!process.versions.electron,
    });

  /** crossSessionInbound from the settings.json of the person (t1273): the folder CLAUDE_CONFIG_DIR or ~/.claude. The file is only read. */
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
      // Claude 2.1.289 substitutes both variables in the headers (probe t67).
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
    // The status line: the wrapper writes the limits to a file and shows the line of the user from ~/.claude/settings.json (t41).
    const statusLine = { type: 'command', command: `${nodeCommand()} ${fwd(STATUSLINE)} ${fwd(RATE_LIMITS_FILE)}` };
    try {
      const tmp = HOOKS_SETTINGS + '.tmp';
      // The tab accepts the messages of other sessions (SendMessage) at once (t1211). The value in --settings outweighs the settings.json
      // of the person, so a value the person set (ask, deny) is not overridden (t1273); it is read when the daemon starts.
      const own = userCrossSessionInbound();
      if (own !== undefined && own !== 'accept')
        log(`crossSessionInbound: ${JSON.stringify(own)} из settings.json человека — accept во вкладки не кладу`);
      const inbound = own === undefined || own === 'accept' ? { crossSessionInbound: 'accept' } : {};
      fs.writeFileSync(tmp, JSON.stringify({ hooks, statusLine, ...inbound }, null, 2));
      // Written once, at the start: without it Claude has no hooks until the next daemon.
      renameWaiting(tmp, HOOKS_SETTINGS, o.renameFs);
      return HOOKS_SETTINGS;
    } catch (e) {
      log(`не записал ${HOOKS_SETTINGS}: ${e} — Claude будет без хуков`);
      return '';
    }
  };

  /**
   * The start of the Codex hook command: node by its full path (t793). Codex 0.162 calls the hook through the shell of the session: PowerShell by default,
   * "-Command <command>", otherwise "%COMSPEC% /C "<command>"". PowerShell reads a quoted path at the start as a string, not as a command.
   * A path with no spaces or quotes works in both; a path with a space (C:\Program Files\nodejs) is given by its short 8.3 name.
   * If the volume has no short names, it is `& "path"`: that works in PowerShell, and the hook will not start in cmd. Empty — there is no node.exe in PATH.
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
          // Node has windowsVerbatimArguments, but it is missing from the execFileSync types.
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

  /** The flags that trust the hooks are one table: the keys and hashes are TOML strings written as JSON. */
  const codexTrust = (trust: Array<{ key: string; hash: string }>): string[] => [
    '-c',
    `hooks.state={${trust.map((t) => `${JSON.stringify(t.key)}={trusted_hash=${JSON.stringify(t.hash)}}`).join(',')}}`,
  ];

  /**
   * The Codex SessionStart hook and the trust in it are set only with -c flags, ~/.codex is not changed (t777).
   * Codex runs a hook from -c only if hooks.state holds its hash. The key is the flag layer (SessionFlags):
   * "<session-flags>/config.toml" from the disk root, the event, the group number and the hook number. The hash is sha256 of the JSON of the hook with sorted
   * keys (codex 0.162). A new formula in another Codex version — the hook silently does not start.
   * hooks.state is given as a table value. TOML strings are written as JSON: the same quotes and \", \\, \uXXXX.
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
    // Each event has its own -c and its own trust key; the hooks.state table is one for all (t1210).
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
   * Ask Codex itself about its hook (t797): codex app-server with the hook flags, initialize and hooks/list.
   * The process tree is killed in any outcome. ~/.codex is only read.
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
          // D-009: the tree is killed by its number only while the root has not exited (as in ProcessTree, t98). The system gives the number of an exited
          // process to another one, and taskkill /T /F would kill a foreign tree. The previous daemon kills always.
          if (p.exitCode === null && p.signalCode === null)
            killTree(p.pid, (err) => {
              // A non-zero code can be legitimate: app-server exited by itself before taskkill.
              if (err && p.exitCode === null)
                log(`codex app-server ${p.pid}: taskkill дерева — код ${(err as any).code}`);
            });
        } else {
          try {
            p.kill();
          } catch {
            // already exited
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
          // the pipe is closed
        }
      };
      p.stdin?.on('error', () => {});
      p.stdout?.setEncoding('utf8');
      p.stdout?.on(
        'data',
        lineReader((m: any) => {
          if (m.id === 1) {
            if (m.error) return finish({ error: `initialize: ${JSON.stringify(m.error).slice(0, 200)}` });
            // userAgent looks like "<client>/<Codex version> (…)".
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

  /** The checks by key — one per daemon start: the Codex tabs wait for the same one. */
  const codexChecks = new Map<string, Promise<CodexHookCheck>>();

  /**
   * The hook flags that Codex trusts (t797). codexHookArgs computes the hash by the formula of Codex 0.162; another version may have
   * changed it. So: ask Codex; if it is not trusted, take its currentHash and ask once more. If that fails, there is no hook (state off).
   * The outcomes ok, fixed and off with an answer of Codex are written to CODEX_HOOK_FILE by version and hook line; with no answer — in memory only.
   */
  const codexHookCheck = (
    codexHookArgs: string[],
    file: string,
    pre: string[],
    cwd: string,
    again: boolean,
  ): Promise<CodexHookCheck> => {
    /** A stamp of the program: if Codex was updated, the key is another one. */
    let stamp = '';
    for (const f of [pre[0], file]) {
      // no such file — the next one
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
        // no file, or it is not JSON — check again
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
      // Whether all our hooks (one per event of CODEX_HOOK_EVENTS) are present and trusted; if not, the first untrusted one.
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
      // No answer from Codex — do not remember it: check again at the next start.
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
