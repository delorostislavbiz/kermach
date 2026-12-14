// The project windows' terminals: the Claude, Codex and Terminal tabs. The terminals themselves live in the daemon, and the window only shows them.
// A window connects to terminals by number (sid). Each window has its own "sid to disconnect" table; it is also used to pick the window
// for a terminal's output and for its exit. When a window closes, all its terminals are disconnected, and the terminals themselves keep working.
// The order of tabs and their description are in tabs\<project number>.json (main\tabs.js).
// A tab from the file without a live terminal (the computer was rebooted, or the daemon was stopped) is started again when the window opens:
// Claude gets claude --resume <conversation number>; if the conversation is not on disk, a new conversation with a line in the tab (t165).
// Codex gets codex resume <conversation number> (codexSessionId from SessionStart), and without a number, afresh; Terminal starts afresh in the project folder. A system agent (agent:<id>, t183) also starts afresh, without continuing a conversation;
// if it was turned off or removed from the system, the tab stays finished with a line saying why.
// Important: a project has one window (project-window.js), and this condition holds the whole scheme together. The daemon keeps one subscription per
// "client and terminal" pair (the subscribers of a terminal are kept by its screen, daemon/next/infra/Screen.ts and domain/TabShell.ts), and the main process is one client for the daemon.
// If two windows showed one terminal, the second connection would silently replace the first.
import { app, webContents } from 'electron';
// The channels of the group terminals (contract/ipc/terminals.ts) go through main's IPC adapter (Migration 04 S6).
import * as ipc from './ipc/adapter.ts';
import sender from './sender.js';
import os from 'node:os';
import fs from 'node:fs';
import * as alive from './dir-alive.ts';
import path from 'node:path';
import { TARGETS } from './paths.js';
import crypto from 'node:crypto';
import * as projects from './projects.js';
import * as projectWindow from './project-window.js';
import * as tabs from './tabs.ts';
import { findProgram, notFound } from './find-program.ts';
import * as agents from './agents.ts';
import * as claudeImages from './claude-images.ts';
// The tab's kind, name, colour and icon are shared with the notification (sound.js, t645).
import { KINDS, agentOf, lookOf, kindOf, shownTitle } from './tab-look.ts';
import * as i18n from './i18n.js';
import { withExtra, unwrap } from './cmd-shim.ts';
// The time limit for the daemon's answer to the plugin calls readTab, writeTab, terminals (t1999): if it hangs, the answer is { error }, not an endless wait.
import { ANSWER_MS } from '../daemon/client.js';
import { askCodexHook } from './codex-hook.ts';
// The environment of the kermach browser command (the old name terminalus, t381): the channel, the project signature and the command folder in PATH go into every new terminal of the project.
import * as browserCli from '../plugins/browser/cli.js';
import type { DaemonClient } from './daemon-wire.ts';

const serveTerminals = ipc.part('terminals');
/** A program variable: KERMACH_<name>, or if absent TERMINALUS_<name> from before t1307 (platform.envOf). */
const ENV = (n: string) => require('../daemon/platform').envOf(process.env, n);

/**
 * dataDir is the data folder (tabs\ is there); t0 is the program start time, for the journal lines "from launch N ms".
 * link is the daemon link from main\daemon-link.js: a new client after a break, and raising the daemon at a window's request. If absent, only daemon, without reconnection.

 */
type Ctx = {
  dataDir: string;
  log: (m: string) => void;
  daemon: Promise<DaemonClient>;
  t0?: number;
  link?: { onClient: (fn: (d: DaemonClient) => void) => void; ensure: () => Promise<DaemonClient> };
};

/**
 * The agent's state in a tab (t13): a code from the daemon to a word on screen. One for the tabs, the side panel and the Projects window.
 * Empty means there is no state: an ordinary terminal, or an agent before its first question.
 */
export const STATE_WORDS = {
  working: 'работает',
  waiting: 'требует ответа',
  done: 'готов',
  error: 'ошибка',
  exited: 'завершён',
} as const;
let ctx: Ctx | null = null;
let client: DaemonClient | null = null;
/** The window's webContents number to (sid to disconnect). */
const subs: Map<number, Map<string, () => void>> = new Map();
/**
 * Input typed while a window connects to a terminal (t446): "webContents number + sid" to { q: the keystrokes and pastes in order, n: how many attach calls wait for an answer }.
 * The window draws the tab before the daemon answers attach (t192), and without a queue term:write threw these keystrokes away. As in Orca (pty:write waits for claim):
 * if it connected, the queue goes to the terminal in order; if not, it is thrown away and does not reach another terminal.
 * A paste (term:paste) is { text, mode, done }: done(true|false) answers the window. len is the characters in q, over means the EARLY_MAX limit was already written to main.log,
 * busy means the queue is being sent (a paste waits for the agent check), and size is the last window size during the connection.
 * to is the daemon link of the last successful attach: the queue is written into it.
 */
const early: Map<
  string,
  {
    q: any[];
    n: number;
    len: number;
    over: boolean;
    busy: boolean;
    size: { cols: number; rows: number } | null;
    to: any;
  }
> = new Map();
/** How many characters accumulate before the connection: more is no longer hand typing; the excess is thrown away with a line in main.log. */
const EARLY_MAX = 1 << 20;
/**
 * Why a tab from the file was not started again: sid to the text for the window. Only in memory: the next window opening makes a new attempt.
 * The entry is removed together with the tab (term:close) or at a restart (revive), like exits (t117).
 */
const notices: Map<string, string> = new Map();
/**
 * The tabs where the previous Claude conversation was not found and a new one was started (t165): the new terminal's sid to a line for the tab.
 * The window receives the line before the screen snapshot on every connection: the daemon does not have it, otherwise it would vanish when the window is opened again.
 * Only in memory; it is removed with the tab (term:close) or at a new restart (revive).
 */
const fresh: Map<string, string> = new Map();
/** A restart by project: while it runs, the tab list waits for it, otherwise a new terminal would be appended to the file second. */
const reviving: Map<string, Promise<void>> = new Map();
/** The project's tabs that revive has not yet restarted (t192): the project id to the old sids. The window sees them as "connecting". */
const reviveLeft: Map<string, Set<string>> = new Map();
/**
 * The conversation numbers that are being started now (t787): the number to { title, project, sid } of the tab that starts it. The revive calls of two projects
 * run in parallel, and between the daemon's list (runningConversation) and create a second window passed the same check, giving two processes on one journal
 * (probe spikes	781-race, 8 of 10). The main process is one for all windows: the number is recorded synchronously, before the first await, and removed after create.
 */
const launching: Map<string, { title: string; project: string; sid: string }> = new Map();
/**
 * The windows where revive has already begun (t582): the first term:list with open. Before it, the window's tabs without a live terminal will still be restarted,
 * and a plugin sees them as waiting and not as closed. It is the window's webContents number and not the project: if the project window is opened again, it gets a new number and revive runs again.
 */
const reviveBegun: Set<number> = new Set();
/** Mark a window in reviveBegun; when the window is closed, the number is removed. */
const beginRevive = (wc: Electron.WebContents) => {
  if (reviveBegun.has(wc.id)) return;
  const id = wc.id;
  reviveBegun.add(id);
  wc.once('destroyed', () => reviveBegun.delete(id));
};
/**
 * The deadline for the first list (t592): the window's page crashed before term:list, so there will be no revive, and otherwise the tabs from the file "wait" for a plugin while the window is open.
 * The countdown starts from the plugin's first question without a begun revive; when the deadline passes, the window counts as begun, and the onState subscribers get an empty event.
 */
const FIRST_LIST_MS = Number(ENV('FIRST_LIST_MS')) || 30000;
/** The windows whose first-list deadline countdown is running. */
const firstListTimers: Set<number> = new Set();
/** Terminals started for a tab that was closed earlier (t192): they are killed and do not get into the tabs file. */
const abandoned = new Set();
/**
 * Exited with an error: sid to 'error' from the daemon's exit event. Only in memory: a tab from the file with no entry gets 'exited',
 * so 'exited' is not stored. The entry is removed with the tab: when it is closed (term:close) or restarted (revive),
 * otherwise the Map would grow with every exited terminal until the program restarts (t89).
 */
const exits: Map<string, string> = new Map();

/**
 * A program with a hint about Kermach and its commands (t389, t1277): the flags come right after the program, before the conversation number, and the args tail stays the same.
 * An npm .cmd goes around cmd.exe (cmd-shim.unwrap): text with spaces would not arrive whole through two cmd layers. If it is not an npm wrapper, no hint.
 */
function withHint(kind: string, p: { file: string; pre: string[] }) {
  const hint = browserCli.hintArgs(kind);
  if (!hint.length) return p;
  if (p.pre[0] !== '/d' || p.pre[1] !== '/c') return { file: p.file, pre: [...p.pre, ...hint] };
  const u = unwrap(p.pre[2]!);
  return u ? { file: u.file, pre: [...u.pre, ...p.pre.slice(3), ...hint] } : p;
}

/**
 * An npm wrapper for a program somewhere in PATH (t777): the first <name>.cmd that cmd-shim.unwrap understands. For the case where the first one
 * in PATH is the person's own wrapper. Windows; if none is found, null.
 */
function npmShim(name: string): { file: string; pre: string[] } | null {
  if (process.platform !== 'win32') return null;
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    const u = d ? unwrap(path.join(d, `${name}.cmd`)) : null;
    if (u) return u;
  }
  return null;
}

/**
 * Codex goes around the .cmd wrapper, which is how the hook flags reach it (t777). If it is not .cmd, as is; if the wrapper is not npm's and there is no npm one in PATH, null.
 * @param found findProgram('codex')
 */
function codexDirect(found: { file: string; pre: string[] }): { file: string; pre: string[] } | null {
  if (found.pre[0] !== '/d' || found.pre[1] !== '/c') return found;
  const u = unwrap(found.pre[2]!) || npmShim('codex');
  return u ? { file: u.file, pre: [...u.pre, ...found.pre.slice(3)] } : null;
}

/**
 * The flags the installed Codex knows (t1759): --no-daemon is not in all versions, and in an old one the tab crashes at once with
 * "error: unexpected argument '--no-daemon' found", code 2 (a colleague's report of 09.11). The core asks codex --help and codex resume --help
 * once per installation: the key is the version from the package.json of the npm package @openai/codex, or the path, size and time of the file codex.exe;
 * if Codex is updated, the key is different and the help is asked for again.
 * Help is asked only from a recognised installation: the checks' fake codex writes a record on every launch (d435), and an extra launch would confuse them.
 * If the installation is not recognised, or the help did not arrive within CODEX_HELP_MS, or does not look like Codex help, the flag is set as before.
 * The core itself gives Codex only --no-daemon, -c and the resume subcommand; --add-dir, -C, --cd and --worktree from OWN_FLAGS.codex are forbidden to a plugin, and the core does not set them.
 the flags from the help; null means there is no help
 */
type CodexHelp = { top: Set<string> | null; resume: Set<string> | null };
const CODEX_HELP_MS = Number(ENV('CODEX_HELP_MS')) || 8000;
/** The help by installation key is a promise: two windows and the tabs from the file do not each ask for it once. */
const codexHelps: Map<string, Promise<CodexHelp>> = new Map();
/** The ready help by the same key: launch is synchronous. */
const codexHelpDone: Map<string, CodexHelp> = new Map();

/**
 * The Codex installation key (t1759): '' means not recognised (an own wrapper, a check's fake), and then the help is not asked for.
 * @param p codexDirect(found)
 */
function codexInstall(p: { file: string; pre: string[] }): string {
  let real = p.file;
  try {
    real = fs.realpathSync(p.file);
  } catch {}
  const script = p.pre[0] && /\.[cm]?js$/i.test(p.pre[0]) ? p.pre[0] : /\.[cm]?js$/i.test(real) ? real : '';
  if (script) {
    // An npm installation: …\node_modules\@openai\codex\bin\codex.js, and the version is in the package's package.json.
    const pkg = path.join(path.dirname(path.dirname(script)), 'package.json');
    try {
      const j = JSON.parse(fs.readFileSync(pkg, 'utf8'));
      if (j && j.name === '@openai/codex' && typeof j.version === 'string') return `npm ${j.version} ${pkg}`;
    } catch {}
    return '';
  }
  if (p.pre.length || !/^codex(\.exe)?$/i.test(path.basename(real))) return '';
  try {
    const s = fs.statSync(real);
    return `exe ${real} ${s.size} ${s.mtimeMs}`;
  } catch {
    return '';
  }
}

/**
 * The flags from the Codex help (t1759): clap option lines ("  -c, --config <key=value>", "      --no-daemon"), the whole word.
 * If it is not Codex help (no "Usage:" and "codex"), or the code is not 0, or it did not fit the deadline, null; a hanging help process is killed as a tree.
 * @param sub the subcommand (['resume']) or []
 */
function codexHelpOf(p: { file: string; pre: string[] }, sub: string[]): Promise<Set<string> | null> {
  const { spawn, execFile } = require('child_process');
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    let c: import('child_process').ChildProcess;
    const end = (r: Set<string> | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      // The npm wrapper (node codex.js) starts codex.exe as a child: kill would remove only node, so we kill the tree by number.
      if (c && c.pid && process.platform === 'win32')
        execFile(
          path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
          ['/T', '/F', '/PID', String(c.pid)],
          { windowsHide: true },
          () => {},
        );
      else if (c) {
        try {
          c.kill('SIGKILL');
        } catch {}
      }
      end(null);
    }, CODEX_HELP_MS);
    try {
      c = spawn(p.file, [...p.pre, ...sub, '--help'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      end(null);
      return;
    }
    c.stdout &&
      c.stdout.on('data', (b: Buffer) => {
        if (out.length < 1 << 18) out += b.toString('utf8');
      });
    c.on('error', () => end(null));
    c.on('close', (code) => {
      if (code !== 0 || !/^Usage:/m.test(out) || !/\bcodex\b/i.test(out)) return end(null);
      const flags = new Set<string>();
      for (const line of out.split(/\r?\n/)) {
        if (!/^\s+-/.test(line)) continue;
        for (const w of line.trim().split(/[\s,=<[]+/)) {
          if (!w.startsWith('-')) break;
          flags.add(w);
        }
      }
      end(flags);
    });
  });
}

/**
 * The installed Codex's help (t1759), before the tab starts, next to codexHookArgs. If the installation is not recognised, null.
 */
function codexHelp(): Promise<CodexHelp | null> {
  const found = findProgram('codex');
  const p = found ? codexDirect(found) : null;
  const key = p ? codexInstall(p) : '';
  if (!p || !key) return Promise.resolve(null);
  let pr = codexHelps.get(key);
  if (!pr) {
    // codex resume --help did not answer, so for a resume the help of codex itself is used.
    pr = Promise.all([codexHelpOf(p, []), codexHelpOf(p, ['resume'])]).then(([top, resume]) => {
      const r = { top, resume: resume || top };
      // There is no help (it did not arrive within CODEX_HELP_MS, t1769): we do not remember an empty one, and the next launch asks again.
      if (r.top) codexHelpDone.set(key, r);
      else if (codexHelps.get(key) === pr) codexHelps.delete(key);
      const no = (s: Set<string> | null) => !!s && !s.has('--no-daemon');
      if (ctx && (no(r.top) || no(r.resume)))
        ctx.log(
          `Codex (${key.split(' ').slice(0, 2).join(' ')}) не знает флага --no-daemon${no(r.top) ? '' : ' у codex resume'}: вкладки без него`,
        );
      else if (ctx && !r.top)
        ctx.log(
          `справки Codex (${key.split(' ').slice(0, 2).join(' ')}) нет за ${CODEX_HELP_MS} мс: --no-daemon как раньше`,
        );
      else if (ctx)
        ctx.log(
          `Codex (${key.split(' ').slice(0, 2).join(' ')}) знает флаг --no-daemon${resume ? '' : ' (справки codex resume нет — по справке codex)'}: вкладки с ним`,
        );
      return r;
    });
    codexHelps.set(key, pr);
  }
  return pr;
}

/**
 * The --no-daemon flag for a launch (t1759): if there is no help or the flag is in it, it is set as before; if the help lacks the flag, it is not.
 * @param found findProgram('codex') @param resume codex resume
 */
function codexNoDaemon(found: { file: string; pre: string[] }, resume: boolean): string[] {
  const p = codexDirect(found);
  const h = p ? codexHelpDone.get(codexInstall(p)) : undefined;
  const flags = h ? (resume ? h.resume : h.top) : null;
  return !flags || flags.has('--no-daemon') ? ['--no-daemon'] : [];
}

/** The hook flags and the Codex help (t1759) together: the tab waits for the longer of the two. */
const codexPrep = (d: DaemonClient, cwd: string) => Promise.all([codexHookArgs(d, cwd), codexHelp()]).then(([a]) => a);

/** The result of the last Codex hook check by Codex itself (t797, codexHookCheck in daemon/next/infra/HookFiles.ts, started from daemon/next/Daemon.ts); null means not checked yet. */
let codexCheck: any = null;
/** A tab shows the hint "the Codex hook does not work" once per program launch. */
let codexHintShown = false;

/**
 * The Codex hook flags for a new tab (t797): the daemon asks Codex itself whether it trusts the hook, and with a different hash formula it takes the hash from Codex.
 * The first Codex tab waits for the answer (up to 5 s per question), and the next ones get the same result. An old daemon does not know the command, so the flags from hello are used as is.
 * @param cwd the tab folder @param again "Check again"
 */
async function codexHookArgs(d: DaemonClient, cwd: string, again?: boolean): Promise<string[]> {
  if (!d.codexHookArgs.length) return [];
  const found = findProgram('codex');
  const direct = found ? codexDirect(found) : null;
  if (!direct) return d.codexHookArgs;
  // D-020: at most ANSWER_MS (15 s) for the answer; a hung daemon no longer keeps the tab from opening.
  const r = await askCodexHook(d, { file: direct.file, pre: direct.pre, cwd, again: !!again });
  if ('check' in r) codexCheck = r.check;
  return r.args;
}

/** A hint for the Codex tab if the hook does not work: once per launch, into fresh (the line before the screen snapshot). */
function codexHintOnce(sid: string) {
  if (codexHintShown || !codexCheck || codexCheck.state !== 'off' || fresh.has(sid)) return;
  codexHintShown = true;
  fresh.set(sid, codexHint());
}

/** The line in a Codex tab when the hook does not work. */
const codexHint = (): string =>
  i18n.t('term.codexHookOff', 'Хук Codex не работает (версия {v}): после /clear вкладка продолжит прежний разговор', {
    v: (codexCheck && codexCheck.version) || '?',
  });

/**
 * Whether the mode without permission questions is forbidden in the Claude settings (t851): the key permissions.disableBypassPermissionsMode: "disable".
 * Claude with such a ban does not reject the flag but silently works in the ordinary mode (probe disabled, spikes\t851-bypass\probe-claude.txt),
 * so the core looks and states the reason. The files are as for Claude: the system's managed settings, ~/.claude, and the project's .claude. Read only.
 * @param dir the project folder @returns the file with the ban, or ''
 */
function bypassOff(dir: string): string {
  const managed =
    process.platform === 'win32'
      ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')
      : process.platform === 'darwin'
        ? '/Library/Application Support/ClaudeCode/managed-settings.json'
        : '/etc/claude-code/managed-settings.json';
  const files = [
    managed,
    path.join(claudeHome(), 'settings.json'),
    path.join(dir, '.claude', 'settings.json'),
    path.join(dir, '.claude', 'settings.local.json'),
  ];
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (j && j.permissions && j.permissions.disableBypassPermissionsMode === 'disable') return f;
    } catch {}
  }
  return '';
}
/** The line in a tab and the refusal text: the mode is forbidden by the Claude settings. */
const bypassOffText = (file: string) =>
  i18n.t(
    'term.bypassOff',
    'Режим «без вопросов о разрешениях» запрещён настройками Claude: {file} (permissions.disableBypassPermissionsMode)',
    { file },
  );

/**
 * The tab shell on Windows (t875): PowerShell 5.1 passes strings to other programs by $OutputEncoding, which is ASCII by default,
 * and Cyrillic in a pipe (`"text" | kermach roadmap notes -`, `Get-Content f | node …`) arrives as "?" characters. As in PowerShell 7: UTF-8 without a BOM.
 * We do not touch the console encoding: with 65001 Windows writes the messages of cmd, ipconfig and where in English (spikes\t875-psenc\draftA\screen.txt).
 * The command runs after the person's profile, and -NoExit leaves the shell open.
 */
const PS_ARGS = ['-NoLogo', '-NoExit', '-Command', '$OutputEncoding = [Text.UTF8Encoding]::new($false)'];

/**
 * How to launch a tab, all in one place.
 * @param kind claude, codex, shell or agent:<id>
 * @param resume the Claude or Codex conversation number to continue
 * @param hooksSettings the daemon's settings file: hooks pointing at its receiver, and the status line. Empty (an old daemon) means no --settings.
 * @param ag a named Claude agent (t251): --agent <name>, with the mode from the agent file as --permission-mode
 * @param codexHook the -c flags of the Codex SessionStart hook from the daemon (t777). Empty (an old daemon) means codex without a hook.
 * @param bypass Claude without permission questions (t851): --dangerously-skip-permissions, meta.bypass '1'
 * @param name the Claude tab name for other sessions (t1211, tabName): --name
 * @param win the Claude tab's own context window (t2081, ctxWinOk): --autocompact <number>, meta.ctxRun; empty means the threshold from the Claude settings
 */
function launch(
  kind: string,
  resume?: string,
  hooksSettings?: string,
  ag?: { name: string; mode: string } | null,
  codexHook?: string[],
  bypass?: boolean,
  name?: string,
  win?: string,
): { file: string; args: string[]; meta: Record<string, string>; env?: Record<string, string> } | { error: string } {
  if (kind === 'claude') {
    const found = findProgram('claude');
    if (!found)
      return { error: i18n.t('term.noClaude', 'Claude Code не найден: {why}.', { why: notFound(['claude']) }) };
    // The hint is also given with --resume: Claude records the instructions at the conversation's first request and then takes the recorded ones (--system-prompt-snapshot).
    const p = withHint(kind, found);
    // --settings extends ~/.claude/settings.json and does not replace it (probe t10): the user's hooks keep working.
    // The name for other sessions (ListAgents, SendMessage, t1211): without the flag Claude gives a faceless claude-1c.
    // The tab's own context window (t2081): claude takes it at every launch and the conversation does not remember it, so revive and waking pass the key again
    // (probe .kermach\proofs\t2081\real-claude-flag.txt). A number above the model's window is cut by claude itself to the model's window.
    const w = win && ctxWinOk(win) ? win : '';
    const pre = [
      ...p.pre,
      ...(hooksSettings ? ['--settings', hooksSettings] : []),
      ...(name ? ['--name', name] : []),
      ...(w ? ['--autocompact', w] : []),
    ];
    // The agent is passed also with --resume: without --agent a continued conversation loses the agent's model (probe t259, q4-summary.txt).
    // The agent file's permissionMode does not apply with --agent (t249), so a flag passes it; if there is no field in the file, there is no flag, and the user's mode applies.
    // Without permission questions (t851): only the core sets the flag, by a "+" menu item or a project setting and not by a plugin's arguments.
    // The flag is as in Orca; --permission-mode bypassPermissions behaves the same (spikes\t851-bypass\probe-claude.txt). The agent's mode is then not set: two permission flags would conflict.
    // A mode without an agent (t1904, the ask field): ag with an empty name gives only --permission-mode, and meta.agentMode without agent; revive and wakeOf repeat it.
    const agArgs = ag
      ? [...(ag.name ? ['--agent', ag.name] : []), ...(ag.mode && !bypass ? ['--permission-mode', ag.mode] : [])]
      : [];
    const agMeta = {
      ...(ag ? { ...(ag.name ? { agent: ag.name } : {}), ...(ag.mode ? { agentMode: ag.mode } : {}) } : {}),
      ...(bypass ? { bypass: '1' } : {}),
    };
    if (bypass) agArgs.push('--dangerously-skip-permissions');
    // The hook event finds the tab by the conversation number; with --resume Claude sends the same number.
    if (w) (agMeta as Record<string, string>).ctxRun = w;
    if (resume)
      return {
        file: p.file,
        args: [...pre, '--resume', resume, ...agArgs],
        meta: { kind, claudeSessionId: resume, ...agMeta },
      };
    // The conversation number: the conversation is later continued by it (claude --resume).
    const sessionId = crypto.randomUUID();
    return {
      file: p.file,
      args: [...pre, '--session-id', sessionId, ...agArgs],
      meta: { kind, claudeSessionId: sessionId, ...agMeta },
    };
  }
  if (kind === 'codex') {
    const found = findProgram('codex');
    if (!found) return { error: i18n.t('term.noCodex', 'Codex не найден: {why}.', { why: notFound(['codex']) }) };
    // Without the flag Codex raises a shared background server (app-server --managed-daemon), which outlives the tab.
    // It must not be killed: it is shared by all Codex instances. With --no-daemon the server lives inside the tab and closes with it (the t05 Codex server report file).
    // Codex notifications are OSC 9 in the tab's output, always, even when the window is in focus: the daemon learns "done" and "needs an answer" from them (t26).
    // The values pass through two cmd layers (codex.cmd), so no quotes and no spaces.
    const notify = [
      '-c',
      'tui.notifications=true',
      '-c',
      'tui.notification_method=osc9',
      '-c',
      'tui.notification_condition=always',
      // The "Update available" banner clutters the screen at every tab launch (t1381, d519); we do not touch ~/.codex/config.toml.
      '-c',
      'check_for_update_on_startup=false',
    ];
    // The SessionStart hook (t777): the daemon learns from it the conversation number of a fresh tab and the new number after /clear. The values hold quotes, spaces and <>,
    // so an npm .cmd is launched around cmd.exe (cmd-shim.unwrap), like Claude's hint. The first codex.cmd in PATH is an own wrapper (on the user's machine
    // ~/.local/bin/codex.cmd calls the npm one through call): then the npm wrapper is further along PATH. If there is none, no hook: the daemon finds the number from the journal (codexRollout).
    const direct = codexHook && codexHook.length ? codexDirect(found) : null;
    const p = direct || found;
    const hook = direct ? (codexHook as string[]) : [];
    // Continuation (t768): the resume subcommand comes first, its flags after it, and the number last; the plugin's own arguments and first message go after it
    // (codex resume [OPTIONS] [SESSION_ID] [PROMPT]). --no-daemon and -c come from the subcommand's own help (codex 0.162, probe spikes\t768-core).
    // --no-daemon only if the installed Codex knows it (t1759, codexNoDaemon): in an old version the tab crashed with code 2.
    if (resume)
      return {
        file: p.file,
        args: [...p.pre, 'resume', ...codexNoDaemon(found, true), ...notify, ...hook, resume],
        meta: { kind, codexSessionId: resume },
      };
    return { file: p.file, args: [...p.pre, ...codexNoDaemon(found, false), ...notify, ...hook], meta: { kind } };
  }
  // Claude Agent on API credits (t1357): in the terminal it is the daemon\credits-tab.js wrapper, which runs claude -p with the key through apiKeyHelper.
  // The program's own binary as node: under Electron without ELECTRON_RUN_AS_NODE the program window would open. The conversation number is as for Claude.
  if (kind === 'credits') {
    const ak = require('./api-key');
    if (!ak.info().has) return { error: i18n.t('term.noApiKey', 'Ключ API не задан: «Настройки» → «Кредиты API».') };
    const dataDir = ctx ? ctx.dataDir : '';
    const sessionId = resume || crypto.randomUUID();
    const args = [
      TARGETS.creditsTab,
      '--data',
      dataDir,
      '--session',
      sessionId,
      ...(resume ? ['--resume'] : []),
      ...(hooksSettings ? ['--hooks', hooksSettings] : []),
      ...(bypass ? ['--bypass'] : []),
    ];
    const meta = { kind, claudeSessionId: sessionId, ...(bypass ? { bypass: '1' } : {}) };
    // On Windows electron.exe is a windowed program: it has no pseudo-terminal console, the input ends at once, and the wrapper exits
    // (spikes\t1357-credits\probe-pty.txt). So the person's Node from PATH is used, as for the status line (daemon\platform.js, nodeCommand).
    if (process.platform === 'win32') {
      const node = findProgram('node');
      if (!node)
        return {
          error: i18n.t('term.noNode', 'Для вкладки на кредитах нужен Node.js: {why}.', { why: notFound(['node']) }),
        };
      return { file: node.file, args: [...node.pre, ...args], meta };
    }
    return { file: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1' }, meta };
  }
  // A system agent (t183) works as an ordinary terminal: the daemon counts only claude and codex as agents, and there are no marks or sound.
  if (kind.startsWith('agent:')) {
    const how = agents.launchOf(kind.slice(6));
    return 'error' in how ? how : { ...how, meta: { kind } };
  }
  // macOS (t222-B): the user's shell as a login shell: it reads .zprofile, and PATH is the same as in Terminal.
  if (process.platform === 'darwin') return { file: process.env.SHELL || '/bin/zsh', args: ['-l'], meta: { kind } };
  // As in Orca: terminalWindowsShell is powershell.exe.
  const ps = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  return { file: ps, args: [...PS_ARGS], meta: { kind } };
}

/**
 * The flags the core uses to run a tab itself (the conversation number, hooks, continuation): a plugin's own arguments do not set them (t253).
 * And the flags that take an agent out of the project folder (t278): --add-dir and --worktree (claude also has -w), and codex also has -C / --cd, like a cwd outside the project.
 * Claude's system instructions also belong to the core: they hold the hint about the kermach browser command (t389).
 * The mode without permission questions too (t851): the person chooses it in the "+" menu or in a project setting, and a plugin does not turn it on.
 */
const OWN_FLAGS: Record<string, string[]> = {
  claude: [
    '--settings',
    '--name',
    '-n',
    '--autocompact',
    '--session-id',
    '--resume',
    '-r',
    '--continue',
    '-c',
    '--fork-session',
    '--print',
    '-p',
    '--agent',
    '--permission-mode',
    '--add-dir',
    '-w',
    '--worktree',
    '--append-system-prompt',
    '--append-system-prompt-file',
    '--system-prompt',
    '--system-prompt-file',
    '--dangerously-skip-permissions',
    '--allow-dangerously-skip-permissions',
  ],
  codex: ['--no-daemon', '--add-dir', '-C', '--cd', '--worktree'],
};
/** A Claude tab's own context window (t2081): from 100 thousand to 1 million tokens. */
const CTX_MIN = 100000;
const CTX_MAX = 1000000;
/**
 * A tab's context window is a whole number of tokens in one notation, without "k" and leading zeros: claude accepts both "400k" and "200" (thousands),
 * but in the tabs file and in the launch key one value is written one way. Claude does not accept less than 100 thousand, and models have no window above 1 million.
 */
const ctxWinOk = (v: any) =>
  typeof v === 'string' && /^[1-9][0-9]{5,6}$/.test(v) && Number(v) >= CTX_MIN && Number(v) <= CTX_MAX;
/** A Roadmap card agent's tab (t2081: we do not touch its window): the plugin launches it with KERMACH_CARD in the environment (plugins\roadmap\main.js). */
const isCardExtra = (extra: any) => !!(extra && extra.env && String(extra.env.KERMACH_CARD || '').trim());
/** A conversation number is a uuid 8-4-4-4-12: v4 for Claude, v7 for Codex. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * "Continue" of a shared automation (t1937, d867): the only tab whose folder is outside the project. The key is the module's Symbol: it does not pass through IPC and JSON,
 * a plugin cannot obtain it, and only openAutoContinue sets it (and revive by the auto mark that checkExtra itself writes). The value is the run folder.
 */
const AUTO_DIR = Symbol('autoDir');
/**
 * "Open in terminal" from the link menu (t2188): a Terminal tab with the clicked folder, even outside the project. The key is the module's Symbol, like AUTO_DIR:
 * it does not pass through IPC and JSON, and only openLinkTerminal sets it (main.js calls it, the link:terminal channel) and revive by the link mark that checkExtra writes.
 */
const LINK_DIR = Symbol('linkDir');
/**
 * The folder of a tab from the link menu (t2188): only Terminal, without its own arguments, environment, MCP, agent and first message; a full path without "..", and the folder exists.
 */
function linkCwd(kind: string, o: any): { dir: string } | { error: string } {
  const dir = o[LINK_DIR];
  const no = (why: string) => ({
    error: i18n.t('term.linkDir', 'Папка {dir} — не открыть во вкладке «Терминал»: {why}', { dir: String(dir), why }),
  });
  if (kind !== 'shell') return no('только вкладка «Терминал»');
  if (typeof dir !== 'string' || !dir || dir.includes('\0') || !path.isAbsolute(dir) || o.cwd !== dir)
    return no('ждал полный путь');
  if (dir.split(/[\\/]+/).includes('..')) return no('путь с ..');
  if (['args', 'env', 'mcp', 'agent', 'prompt', 'resume'].some((k) => o[k] !== undefined && o[k] !== ''))
    return no('свои аргументы, окружение, MCP, агент и первое сообщение запрещены');
  try {
    if (!fs.statSync(dir).isDirectory()) return { error: i18n.t('term.noDir', 'нет папки {dir}', { dir }) };
  } catch {
    return { error: i18n.t('term.noDir', 'нет папки {dir}', { dir }) };
  }
  return { dir: path.resolve(dir) };
}
/** The automation runs folder in the program data: store.RUNS of the automations plugin (src\plugins\automations\store.js). */
const AUTO_RUNS = 'automation-runs';

/**
 * The folder of a shared automation's "Continue" tab (t1937): strictly inside <data>\automation-runs, with a check of the real paths (realpath);
 * a link or .. going outside gives a refusal. Only Claude, without its own arguments, environment, MCP, agent and first message.
 */
function autoCwd(kind: string, o: any): { dir: string } | { error: string } {
  const dir = o[AUTO_DIR];
  const no = (why: string) => ({
    error: i18n.t('term.autoDir', 'Папка {dir} — не папка прогона общей автоматизации: {why}', {
      dir: String(dir),
      why,
    }),
  });
  if (kind !== 'claude') return no('только вкладка Claude');
  if (!ctx || typeof dir !== 'string' || !dir || dir.includes('\0') || !path.isAbsolute(dir) || o.cwd !== dir)
    return no('ждал полный путь');
  if (dir.split(/[\\/]+/).includes('..')) return no('путь с ..');
  if (['args', 'env', 'mcp', 'agent', 'prompt'].some((k) => o[k] !== undefined && o[k] !== ''))
    return no('свои аргументы, окружение, MCP, агент и первое сообщение запрещены');
  let root = '';
  let real = '';
  try {
    root = fs.realpathSync.native(path.join(ctx.dataDir, AUTO_RUNS));
    real = fs.realpathSync.native(dir);
  } catch {
    return no('папки нет');
  }
  const rel = path.relative(root, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return no(`настоящий путь ${real} вне ${root}`);
  try {
    if (!fs.statSync(real).isDirectory()) return no('не папка');
  } catch {
    return no('папки нет');
  }
  return { dir: real };
}

/**
 * A plugin's own flags (t279): only from this list, with its own for each kind; a flag maps to a check of its value. Anything else is a refusal:
 * the permission flags (claude --dangerously-skip-permissions, codex -c, -s, -a, -p, --dangerously-bypass-approvals-and-sandbox) cannot be closed one by one with bans.
 * Plugins send a model (the t279 allow report file) and an effort (t536, the Roadmap plugin). System agents (agent:<id>, t576) get only the model and effort of those whose flags
 * are known from Orca (index.js, the object zNn): grok -m and --reasoning-effort (the values are from models_cache.json of grok 1.0.50; they do not go into the command, since grokConfig
 * moves them into GROK_CONFIG), gemini -m, antigravity --model
 * and --effort, cursor and omp --model. The others have no flags of their own: each has its own permission flags.
 * A model is an alias or a full name, with [1m] possible for Claude: without spaces, quotes and a leading "-".
 * An effort has only the known values, with flags as in Orca: claude --effort (the values from claude --help); codex -c model_reasoning_effort=… (the values from the server's answer
 * (spikes\t536-effort\minimal-400.txt)): the client knows minimal and ultra, but the server answers 400.
 * codex -c is a general settings flag and also changes permissions (-c sandbox_mode=…): only the key model_reasoning_effort in one word is allowed, and -c=… and -cX are refused.
 * The light start of a card agent (t1322): null means a flag without a value (claude --strict-mcp-config, --disable-slash-commands), and "=value" on it is refused.
 * --disallowedTools allows only Agent (subagents are forbidden to a card agent). --mcp-config is not in the list: the core itself writes the servers file from the mcp field (mcpConfig).
 * --tools (t1750) is a comma-separated list of the card agent's built-in tools: it only narrows claude's default set and grants no permissions.
 */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,63}$/;
const ALLOW_FLAGS: Record<string, Record<string, RegExp | null>> = {
  claude: {
    '--model': MODEL_RE,
    '--effort': /^(low|medium|high|xhigh|max)$/,
    '--strict-mcp-config': null,
    '--disable-slash-commands': null,
    '--disallowedTools': /^Agent$/,
    '--tools': /^[A-Za-z]{1,40}(,[A-Za-z]{1,40}){0,39}$/,
  },
  // A tab on credits (t1478): the model, the effort and the ban on card subagents go to the daemon\credits-tab.js wrapper, which passes them to claude -p.
  // The card's model takes precedence over the model from "API credits". The light-start and mcp flags do not: the wrapper does not know them.
  credits: { '--model': MODEL_RE, '--effort': /^(low|medium|high|xhigh|max)$/, '--disallowedTools': /^Agent$/ },
  codex: { '--model': MODEL_RE, '-m': MODEL_RE, '-c': /^model_reasoning_effort=(none|low|medium|high|xhigh|max)$/ },
  'agent:grok': {
    '--model': MODEL_RE,
    '-m': MODEL_RE,
    '--reasoning-effort': /^(low|medium|high|xhigh)$/,
    '--resume': UUID_RE,
  },
  'agent:gemini': { '--model': MODEL_RE, '-m': MODEL_RE },
  'agent:antigravity': { '--model': MODEL_RE, '--effort': /^(low|medium|high)$/, '--conversation': UUID_RE },
  'agent:cursor': { '--model': MODEL_RE },
  'agent:omp': { '--model': MODEL_RE },
};
/**
 * The claude list flags (`<tools...>`): in the form "--flag value" claude takes all following words into the list, the first message too:
 * "Input must be provided" (t1322, spikes\t1322-light\variadic-space.txt). So only "--flag=value" is used.
 */
const LIST_FLAGS = ['--disallowedTools', '--tools'];

/**
 * The first argument that is not in the allowed list (t279) gives the refusal text; if all is well, empty. It walks left to right: a flag takes the next word
 * or "=value" for a long flag. A word with no flag before it is a refusal: the first message goes in the prompt field as the last argument,
 * otherwise it would become the value of a flag without a value (--model at the end of args).
 */
function notAllowed(kind: string, args: string[]) {
  const allow = ALLOW_FLAGS[kind] || {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const f = eq > 0 ? a.slice(0, eq) : a;
    if (!Object.prototype.hasOwnProperty.call(allow, f)) {
      return a.startsWith('-')
        ? `аргумент ${a} не из списка разрешённых для ${kind}`
        : `аргумент ${a} — не флаг: первое сообщение передаётся полем prompt`;
    }
    const re = allow[f];
    if (re === null) {
      if (eq > 0) return `у аргумента ${f} значения нет`;
      continue;
    }
    if (eq < 0 && LIST_FLAGS.includes(f))
      return `аргумент ${f} — только в виде ${f}=значение: иначе claude возьмёт в список и первое сообщение`;
    const v = eq > 0 ? a.slice(eq + 1) : args[++i];
    if (v === undefined) return `у аргумента ${f} нет значения`;
    if (!re!.test(v)) return `значение «${v}» не подходит аргументу ${f}`;
  }
  return '';
}

/** An MCP server name in the Claude settings. */
const MCP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/**
 * The MCP servers file for --mcp-config (t1322): only servers with these names, with definitions from the Claude settings as claude sees them in the project folder:
 * the local ones (projects[folder].mcpServers in .claude.json) rank above the project's .mcp.json, which ranks above the shared ones (mcpServers in .claude.json).
 * The file is in the program data folder (definitions may hold keys), and its name comes from the project and the list: revive rewrites the same file with fresh definitions.
 * The plugin does not pass a file path: with any file, --mcp-config would connect any server, that is, run any command.
 */
function mcpConfig(names: string[], project: string): { file: string } | { error: string } {
  if (!ctx) return { error: i18n.t('term.notReady', 'терминалы ещё не готовы') };
  const read = (f: string) => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      return null;
    }
  };
  const home = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : os.homedir();
  const user = read(path.join(home, '.claude.json')) || {};
  const key = path.resolve(project).toLowerCase();
  const local = Object.entries(user.projects || {}).find(([k]) => path.resolve(k).toLowerCase() === key);
  const layers = [
    local && local[1] && (local[1] as any).mcpServers,
    (read(path.join(project, '.mcp.json')) || {}).mcpServers,
    user.mcpServers,
  ];
  const out: Record<string, any> = {};
  for (const n of names) {
    const def = layers
      .map((l) => (l && typeof l === 'object' && Object.hasOwn(l, n) ? l[n] : null))
      .find((d) => d && typeof d === 'object');
    if (!def) return { error: `MCP-сервера «${n}» нет в настройках Claude: ни в .claude.json, ни в .mcp.json проекта` };
    out[n] = def;
  }
  const dir = path.join(ctx.dataDir, 'mcp');
  const file = path.join(
    dir,
    `${crypto
      .createHash('sha1')
      .update(`${key}\n${names.join('\n')}`)
      .digest('hex')
      .slice(0, 16)}.json`,
  );
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ mcpServers: out }, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  } catch (e) {
    return { error: `файл MCP-серверов не записан: ${(e as any).message || e}` };
  }
  return { file };
}
/**
 * The MCP server files of live terminals (t1342): sid to file. Definitions may hold keys, so the file is deleted when the
 * last terminal using it has exited (an identical list in one project is one file). revive writes the file again from the settings.
 */
const mcpFiles: Map<string, string> = new Map();
const mcpFileOf = (mcpArgs: string[]): string =>
  ((mcpArgs || []).find((a) => a.startsWith('--mcp-config=')) || '').slice('--mcp-config='.length);
/** Deletes the file if no terminal holds it. */
function mcpDrop(file: string) {
  if (!file || [...mcpFiles.values()].includes(file)) return;
  try {
    fs.rmSync(file, { force: true });
  } catch (e) {
    if (ctx) ctx.log(`файл MCP-серверов ${file} не удалён: ${(e as any).message || e}`);
  }
}
/** A terminal exited: its MCP servers file is no longer needed. */
function mcpRelease(sid: string) {
  const file = mcpFiles.get(sid);
  if (!file) return;
  mcpFiles.delete(sid);
  mcpDrop(file);
}
let mcpSeq = 0;
/**
 * A file holder for the launch period (t1353): checkExtra has already written the file, but there is no terminal yet. Without a holder the exit of a neighbour
 * with the same list would delete the file, and claude would start without MCP. The key does not look like a sid; mcpRelease removes it:
 * after mcpFiles.set(s.sid) the file stays, and without a terminal it is deleted. @returns the key or ''
 */
function mcpHold(file: string): string {
  if (!file) return '';
  const key = `запуск:${++mcpSeq}`;
  mcpFiles.set(key, file);
  return key;
}
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
// The plugins' own variables with KERMACH_* names that predate t1307: the Roadmap plugin passes KERMACH_CARD and KERMACH_BOARD to the card agent (t1043).
// The other KERMACH_* and TERMINALUS_* variables are the program's, and a plugin cannot substitute them.
const PLUGIN_ENV = /^KERMACH_(CARD|BOARD|CODEMAP)$/;

/**
 * Grok (t576): it remembers the -m and --reasoning-effort flags in ~\.grok\config.toml as its own defaults (run real1, 13.10),
 * so the model and effort go as a GROK_CONFIG overlay (~\.grok\docs\user-guide\05-configuration.md: models in the allowed list), and there are no flags in the command except --resume <number> (t1118, History).
 * The values have already passed ALLOW_FLAGS. If GROK_CONFIG already exists (the plugin's env or the program's environment), models are merged into its JSON; if it is not a JSON object, a refusal.
 * The tab's record (extra) keeps the flags and not the ready JSON (t589): the merge happens at every launch, and revive takes the program's GROK_CONFIG as of that moment.
 */
function grokConfig(x: {
  args?: string[];
  env?: Record<string, string>;
}): { env: Record<string, string> } | { error: string } {
  const models: Record<string, string> = {};
  const args = x.args || [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const f = eq > 0 ? a.slice(0, eq) : a;
    const v = eq > 0 ? a.slice(eq + 1) : args[++i];
    if (f === '--resume') continue; // t1118: the conversation number goes into the command and not into GROK_CONFIG
    models[f === '--reasoning-effort' ? 'default_reasoning_effort' : 'default'] = v!;
  }
  // t1194: there are no models (a tab from History has only --resume), so we do not write GROK_CONFIG: a stub {"models":{}} could replace the models from Grok's config.toml
  if (!Object.keys(models).length) return { env: { ...x.env } };
  // `??` takes the plugin's GROK_CONFIG even if empty: env: { GROK_CONFIG: '' } means "empty means remove", and then the program's GROK_CONFIG is ignored (t591).
  // The name is case-insensitive (t1211): grok_config from a plugin on Windows is the same variable, and the daemon will replace the program's GROK_CONFIG with it.
  const own = x.env ? Object.keys(x.env).find((k) => k.toUpperCase() === 'GROK_CONFIG') : undefined;
  const was = (x.env && own !== undefined ? x.env[own] : undefined) ?? process.env.GROK_CONFIG ?? '';
  let cfg: any = {};
  if (was.trim()) {
    try {
      cfg = JSON.parse(was);
    } catch {
      cfg = null;
    }
    if (
      !cfg ||
      typeof cfg !== 'object' ||
      Array.isArray(cfg) ||
      (cfg.models !== undefined && (!cfg.models || typeof cfg.models !== 'object' || Array.isArray(cfg.models)))
    ) {
      return {
        error:
          'GROK_CONFIG в окружении — не JSON-объект: модель и усилие Grok добавить в него нельзя, уберите переменную или исправьте её',
      };
    }
  }
  const json = JSON.stringify({ ...cfg, models: { ...cfg.models, ...models } });
  if (json.length > 4096) return { error: 'GROK_CONFIG вместе с моделью и усилием длиннее 4096 знаков' };
  const env = { ...x.env };
  if (own !== undefined) delete env[own];
  return { env: { ...env, GROK_CONFIG: json } };
}

/**
 * A tab from a plugin (t253): its own arguments, folder, environment, name and first message. The check belongs to the core: the kind only from KINDS
 * and the catalogue agents, and the program is the one launch found; there is no arbitrary command. An error is a string.
 * x is what revive will repeat (the extra field in the tab record); the first message and the name apply only at creation.
 *
 * agent is a named Claude agent (t251): only for the claude kind, with the agent file in ~/.claude/agents or in the project folder; the mode comes from the file.
 * resume is the Claude or Codex conversation number to continue (t768); it does not go into x: after a restart Claude continues by the number from the tab record (claudeSessionId).
 * mcp are the Claude MCP server names (t1322, mcpConfig); their flags are mcpArgs, and x holds only the names.
 */
function checkExtra(
  kind: string,
  o: any,
  p: { path: string },
):
  | {
      x: {
        args?: string[];
        cwd?: string;
        env?: Record<string, string>;
        mcp?: string[];
        auto?: boolean;
        link?: boolean;
      } | null;
      prompt: string;
      title: string;
      ag: { name: string; mode: string } | null;
      resume: string;
      agentSkipped: string;
      mcpArgs: string[];
      ask?: boolean;
    }
  | { error: string } {
  if (o === undefined || o === null)
    return { x: null, prompt: '', title: '', ag: null, resume: '', agentSkipped: '', mcpArgs: [] };
  if (typeof o !== 'object' || Array.isArray(o)) return { error: 'параметры вкладки: ждал объект' };
  // Without permission questions (t851) is only the person's choice: term:create takes the menu field before checkExtra, and here it comes only from a plugin.
  if (o.bypass !== undefined || o.human !== undefined)
    return {
      error: i18n.t(
        'term.bypassHuman',
        'Режим «без вопросов о разрешениях» включает только человек: пункт меню «+» или настройка проекта',
      ),
    };
  const x: {
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    mcp?: string[];
    auto?: boolean;
    link?: boolean;
  } = {};
  if (o.args !== undefined) {
    if (
      !Array.isArray(o.args) ||
      o.args.length > 32 ||
      o.args.some((a: any) => typeof a !== 'string' || a.length > 4096 || a.includes('\0'))
    )
      return { error: 'args: до 32 строк, каждая до 4096 знаков' };
    if (kind === 'shell' && o.args.length)
      return { error: 'у вкладки «Терминал» своих аргументов нет: произвольную команду ядро не запускает' };
    const own = OWN_FLAGS[kind] || [];
    // A short flag is caught even when glued to its value: codex understands -CX as --cd X (t278), and claude understands -rX as --resume X.
    const bad = o.args.find((a: string) =>
      own.some((f) => a === f || a.startsWith(`${f}=`) || (/^-[^-]$/.test(f) && a.startsWith(f))),
    );
    if (bad) return { error: `аргумент ${bad} ставит ядро само` };
    const wrong = notAllowed(kind, o.args);
    if (wrong) return { error: wrong };
    // An argument like "a b" (quoted, with a space) is passed by the daemon as a ready Windows command line (ptyArgs, t1216): it arrives as one argument.
    if (o.args.length) x.args = o.args.slice();
  }
  // MCP servers by name (t1322): the core writes the file and sets --strict-mcp-config --mcp-config=<file>; the names go in x, and revive writes the file again.
  let mcpArgs: string[] = [];
  if (o.mcp !== undefined) {
    if (kind !== 'claude') return { error: 'mcp — только у вкладки Claude' };
    if (
      !Array.isArray(o.mcp) ||
      !o.mcp.length ||
      o.mcp.length > 16 ||
      o.mcp.some((n: any) => typeof n !== 'string' || !MCP_NAME.test(n))
    ) {
      return { error: 'mcp: от 1 до 16 имён MCP-серверов из букв, цифр и знаков . _ -' };
    }
    const names = [...new Set(o.mcp as string[])];
    const m = mcpConfig(names, p.path);
    if ('error' in m) return m;
    x.mcp = names;
    mcpArgs = [
      ...((x.args || []).includes('--strict-mcp-config') ? [] : ['--strict-mcp-config']),
      `--mcp-config=${m.file}`,
    ];
  }
  if (o[AUTO_DIR] !== undefined) {
    const a = autoCwd(kind, o);
    if ('error' in a) return a;
    x.cwd = a.dir;
    x.auto = true;
  } else if (o[LINK_DIR] !== undefined) {
    const a = linkCwd(kind, o);
    if ('error' in a) return a;
    x.cwd = a.dir;
    x.link = true;
  } else if (o.cwd !== undefined && o.cwd !== '') {
    if (typeof o.cwd !== 'string') return { error: 'cwd: ждал строку' };
    const dir = path.resolve(p.path, o.cwd);
    const rel = path.relative(p.path, dir);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return { error: `папка ${o.cwd} вне папки проекта` };
    let isDir = false;
    // The project folder on a dead network path: statSync would hold the windows for 21 s (t1300).
    if (!alive.ok(p.path))
      return { error: i18n.t('term.dirDead', 'папка проекта не отвечает: {path}', { path: p.path }) };
    try {
      isDir = fs.statSync(dir).isDirectory();
    } catch {}
    if (!isDir) return { error: i18n.t('term.noDir', 'нет папки {dir}', { dir }) };
    if (rel) x.cwd = dir;
  }
  if (o.env !== undefined) {
    if (!o.env || typeof o.env !== 'object' || Array.isArray(o.env)) return { error: 'env: ждал объект' };
    const e = Object.entries(o.env);
    if (
      e.length > 32 ||
      e.some(
        ([k, v]) =>
          !ENV_KEY.test(k) ||
          (/^(KERMACH|TERMINALUS)_/i.test(k) && !PLUGIN_ENV.test(k)) ||
          typeof v !== 'string' ||
          v.length > 4096 ||
          v.includes('\0'),
      )
    ) {
      return {
        error:
          'env: до 32 переменных, имя из букв, цифр и _, не KERMACH_* (кроме CARD, BOARD, CODEMAP) и TERMINALUS_*, значение — строка до 4096 знаков',
      };
    }
    // t424: CLAUDE* and ANTHROPIC_* from a plugin would take a conversation away from ~/.claude/projects (CLAUDE_CONFIG_DIR) or override the subscription (ANTHROPIC_API_KEY).
    // The daemon removes such variables from its own environment (FOREIGN_ENV) but puts extra on top, hence the refusal here.
    // Windows does not distinguish name case (t1211): from GROK_CONFIG and grok_config the child would get either one.
    if (new Set(e.map(([k]) => k.toUpperCase())).size !== e.length)
      return { error: 'env: две переменные с одним именем в разном регистре' };
    const own = e.find(([k]) => /^(CLAUDE|ANTHROPIC_)/i.test(k));
    if (own)
      return {
        error: `env: ${own[0]} плагину задавать нельзя — CLAUDE* и ANTHROPIC_* меняют папку разговоров и вход Claude`,
      };
    if (e.length) x.env = Object.fromEntries(e) as Record<string, string>;
  }
  // Grok (t576): the model and effort go not by flags but by a GROK_CONFIG overlay (grokConfig). A refusal on a broken GROK_CONFIG happens here, before the daemon.
  if (kind === 'agent:grok' && x.args) {
    const g = grokConfig(x);
    if ('error' in g) return g;
  }
  let prompt = '';
  if (o.prompt !== undefined && o.prompt !== '') {
    if (kind !== 'claude' && kind !== 'codex' && !kind.startsWith('agent:'))
      return { error: 'первое сообщение — только у агентов: у «Терминала» его нет' };
    // A system agent (t576): whether it takes a task at launch is the catalogue's prompt field (agents.js); launchWith sets the flag before the text.
    if (agents.promptFlag(kind.slice(6)) === false) {
      return {
        error: i18n.t(
          'term.noPrompt',
          '{title} не берёт первое сообщение при запуске: задание вводят во вкладке после старта.',
          { title: agents.extra(kind.slice(6))?.title || kind },
        ),
      };
    }
    if (typeof o.prompt !== 'string' || o.prompt.length > 16000 || o.prompt.includes('\0'))
      return { error: 'prompt: строка до 16000 знаков' };
    if (o.prompt.startsWith('-'))
      return { error: 'первое сообщение не может начинаться с «-»: программа примет его за флаг' };
    prompt = o.prompt;
  }
  let title = '';
  if (o.title !== undefined && o.title !== '') {
    if (typeof o.title !== 'string' || !o.title.trim() || o.title.trim().length > 64)
      return { error: 'title: строка до 64 знаков' };
    title = o.title.trim();
  }
  // Continuing a conversation (t768): the number is a uuid, and the conversation exists on disk. A plugin does not pass --resume in args (OWN_FLAGS), only through this field.
  let resume = '';
  if (o.resume !== undefined && o.resume !== '') {
    if (kind !== 'claude' && kind !== 'codex') return { error: 'resume — только у вкладок Claude и Codex' };
    if (typeof o.resume !== 'string' || !UUID_RE.test(o.resume))
      return { error: 'resume: номер разговора вида xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' };
    if (!hasConversation(o.resume, kind, x.env)) {
      return {
        error: i18n.t('term.noConversation', 'разговора {agent} {id} нет в {dir}', {
          agent: kind === 'claude' ? 'Claude' : 'Codex',
          id: o.resume,
          dir: kind === 'claude' ? conversationsDir() : codexSessionsDir(x.env),
        }),
      };
    }
    resume = o.resume.toLowerCase();
  }
  let ag = null;
  let agentSkipped = '';
  if (o.agent !== undefined && o.agent !== '') {
    if (kind !== 'claude') return { error: 'agent — только у вкладки Claude' };
    // A Claude Code plugin's agent is "plugin:agent" (t2028), with both halves following the same rules.
    if (typeof o.agent !== 'string' || !agents.agentNameOk(o.agent))
      return { error: 'agent: имя из букв, цифр и знаков _ . - до 64 знаков, у агента плагина — плагин:агент' };
    const found = agents.named(p.path).find((a) => a.name === o.agent);
    // On continuation the agent name comes from the conversation journal, and the agent file could have been deleted: the conversation continues without --agent (a line in main.log).
    if (!found && resume) agentSkipped = o.agent;
    else if (!found)
      return {
        error: i18n.t('term.noAgent', 'агента Claude {name} нет ни в ~/.claude/agents, ни в .claude\\agents проекта', {
          name: o.agent,
        }),
      };
    else ag = { name: found.name, mode: found.mode };
  }
  // With confirmations (t1904, "Continue" of an automation run): --permission-mode default on top of the user's mode (defaultMode in ~/.claude/settings.json)
  // and the agent's mode; such a tab does not launch without permission questions (openTabHeld). It is only stricter than an ordinary tab, so the field is open to any call.
  let ask = false;
  if (o.ask !== undefined) {
    if (typeof o.ask !== 'boolean') return { error: 'ask: только true или false' };
    if (o.ask && kind !== 'claude') return { error: 'ask — только у вкладки Claude' };
    if (o.ask) {
      ask = true;
      ag = { name: ag ? ag.name : '', mode: 'default' };
    }
  }
  return { x: Object.keys(x).length ? x : null, prompt, title, ag, resume, agentSkipped, mcpArgs, ask };
}

/**
 * launch and a launch from a plugin: its own arguments and the first message go to the end, and .cmd goes around cmd.exe (cmd-shim.js). x goes in meta.extra:
 * the daemon keeps it with the terminal, entryOf writes it to the tabs file, and revive repeats it.
 *
 *
 * @param ag the Claude agent (t251)
 * @param codexHook the -c flags of the Codex SessionStart hook from the daemon (t777)
 * @param bypass without permission questions (t851, launch)
 * @param name the Claude tab name (t1211, launch)
 * @param mcpArgs the MCP servers file flags from checkExtra (t1322): after the plugin's arguments, before the first message
 * @param win the Claude tab's own context window (t2081, launch)
 * env is the tab's environment for the daemon: the plugin's env, with GROK_CONFIG for Grok (grokConfig); in meta.extra x goes as is.
 */
function launchWith(
  kind: string,
  resume: string | undefined,
  hooksSettings: string | undefined,
  x: {
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    mcp?: string[];
    auto?: boolean;
    link?: boolean;
  } | null,
  prompt: string,
  ag?: { name: string; mode: string } | null,
  codexHook?: string[],
  bypass?: boolean,
  name?: string,
  mcpArgs: string[] = [],
  win: string = '',
): { file: string; args: string[]; meta: Record<string, any>; env?: Record<string, string> } | { error: string } {
  const how = launch(kind, resume, hooksSettings, ag, codexHook, bypass, name, win);
  if ('error' in how || (!x && !prompt)) return how;
  let args = (x && x.args) || [];
  // The kind's own environment (credits, t1357: ELECTRON_RUN_AS_NODE) goes under the plugin's env.
  let env = x && x.env ? { ...('env' in how ? how.env : {}), ...x.env } : 'env' in how ? how.env : undefined;
  if (kind === 'agent:grok' && x && x.args) {
    const g = grokConfig(x);
    if ('error' in g) return g;
    env = g.env;
    // t1118: the model and effort went into GROK_CONFIG, and only --resume <number> stays in the command (History, Continue)
    const i = args.findIndex((a) => a === '--resume' || a.startsWith('--resume='));
    args = i < 0 ? [] : args[i]!.includes('=') ? [args[i]!] : args.slice(i, i + 2);
  }
  // A system agent (t576): the first message goes with its own flag before the text (agents.js, the prompt field). The core sets the flag after checking
  // the plugin's arguments (checkExtra); without a first message (revive) there is no flag. checkExtra rejected an agent that takes no task at launch.
  const pf = prompt && kind.startsWith('agent:') ? agents.promptFlag(kind.slice(6)) : '';
  // A one-word message would be taken by the program for a subcommand (t1211): claude update, codex resume. With a trailing space it is no longer a subcommand
  // name but text (spikes\t1211-env\subcmd.txt). After the agent's flag (pf) the word is the flag's value, and we do not touch it; /init is never a subcommand.
  const msg = prompt && !pf && !prompt.startsWith('/') && !/\s/.test(prompt) ? `${prompt} ` : prompt;
  // A Roadmap card on credits (t1553): the plugin gave KERMACH_CARD, so the wrapper gets the --card flag, and it runs claude -p in the permission mode
  // from the user's settings, like a card on a subscription. The core sets the flag after checkExtra: the plugin cannot pass it itself. revive repeats x, and the flag too.
  if (kind === 'credits' && x && x.env && String(x.env.KERMACH_CARD || '').trim()) args = [...args, '--card'];
  const w = withExtra(how, [...args, ...mcpArgs, ...(pf ? [pf] : [])], msg);
  if ('error' in w) return w;
  return { file: w.file, args: w.args, meta: x ? { ...how.meta, extra: x } : how.meta, env };
}

/**
 * The wake recipe of a Claude tab (t1751, the wake field of the create request): the daemon puts a tab in "done" to sleep for longer than the threshold and on input launches
 * this command in the same terminal, substituting the current conversation number for the one after --resume. The command is like revive's:
 * the same plugin arguments, MCP, agent and mode, without the first message. If it is not Claude on a subscription, there is no recipe, and such a tab is not put to sleep.
 * @param id the conversation number at launch @param d the daemon client @param ex the result of checkExtra
 * @param ag the Claude agent @param name tabName @param p the project
 * @param win the own context window (t2081): the woken tab starts with the same --autocompact
 */
function wakeOf(
  kind: string,
  id: string,
  d: any,
  ex: any,
  ag: any,
  bypass: boolean,
  name: string,
  p: { id: string; path: string },
  win: string = '',
): { file: string; args: string[]; env: any; note: string } | undefined {
  if (kind !== 'claude' || !id || !UUID_RE.test(id)) return undefined;
  const w = launchWith(kind, id, d.hooksSettings, ex.x, '', ag, [], bypass, name, ex.mcpArgs, win);
  if ('error' in w) return undefined;
  return {
    file: w.file,
    args: w.args,
    env: browserCli.envFor(p, w.env),
    note: i18n.t('term.sleepNote', 'спит — нажмите клавишу'),
  };
}

/**
 * The Claude Code settings folder is CLAUDE_CONFIG_DIR if set, otherwise ~\.claude. The daemon lets this variable through into a tab
 * (FOREIGN_ENV in daemon/next/core/tab-env.ts, t1193), so Claude in the tab writes to the same place the program looks at.
 */
function claudeHome() {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
}

/** The Claude Code conversations folder: projects inside the settings folder (claudeHome). */
const conversationsDir = () => path.join(claudeHome(), 'projects');

/**
 * The Codex conversations folder is CODEX_HOME\sessions, ~\.codex\sessions by default. The daemon does not remove CODEX_HOME from a terminal (FOREIGN_ENV in daemon/next/core/tab-env.ts),
 * so both the tab's environment from the plugin and the program's environment are checked.
 */
const codexSessionsDir = (env?: Record<string, string> | null) =>
  path.join((env && env.CODEX_HOME) || process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'sessions');

/**
 * Whether a conversation with such a number exists. For Claude it is a file <number>.jsonl in any subfolder of ~\.claude\projects: the subfolder name is not computed
 * (Claude builds it from the path by rules that are not ours), so the subfolders are simply walked.
 * Codex (t768) is sessions\YYYY\MM\DD\rollout-<time>-<number>.jsonl: three folder levels, matched by the tail of the file name, and the content is not read.
 * @param env the tab's environment (CODEX_HOME)
 */
function hasConversation(id: string, kind: 'claude' | 'codex' = 'claude', env?: Record<string, string> | null) {
  if (!UUID_RE.test(id)) return false;
  const subdirs = (d: string) => {
    try {
      return fs
        .readdirSync(d, { withFileTypes: true })
        .filter((x) => x.isDirectory())
        .map((x) => path.join(d, x.name));
    } catch {
      return [];
    }
  };
  if (kind === 'codex') {
    const tail = `-${id.toLowerCase()}.jsonl`;
    for (const day of subdirs(codexSessionsDir(env)).flatMap(subdirs).flatMap(subdirs)) {
      try {
        if (fs.readdirSync(day).some((f) => f.toLowerCase().endsWith(tail))) return true;
      } catch {}
    }
    return false;
  }
  return subdirs(conversationsDir()).some((d) => fs.existsSync(path.join(d, `${id}.jsonl`)));
}

/**
 * The conversation number of a grok and agy tab (t1194): the core does not know it, but "Continue" from History puts it into the tab's arguments
 * (--resume for grok, --conversation for agy; meta.extra.args). A tab without these arguments carries no number, and the plugin finds it by pid.
 */
export function resumeIdOf(meta: any) {
  if (!meta || (meta.kind !== 'agent:grok' && meta.kind !== 'agent:antigravity')) return '';
  const args = meta.extra && Array.isArray(meta.extra.args) ? meta.extra.args.map(String) : [];
  const i = args.findIndex((a: string) => a === '--resume' || a === '--conversation');
  if (i >= 0) return args[i + 1] || '';
  const eq = args.find((a: string) => /^--(resume|conversation)=/.test(a));
  return eq ? eq.slice(eq.indexOf('=') + 1) : '';
}

/** What the window receives about a terminal. state is a code from STATE_WORDS or ''; an old daemon does not know it and gives ''.
 * pics is the recipient of a snapshot and a page element: the agent understands a picture by its path (pics in the agents.js catalogue, t416). */
function pick(s: any) {
  const k = lookOf(kindOf(s));
  return {
    sid: s.sid,
    kind: kindOf(s),
    title: titleOf(s),
    color: s.color || k.color,
    icon: s.icon || k.icon,
    pid: s.pid,
    createdAt: s.createdAt,
    alive: true,
    state: String(s.state || ''),
    pics: agents.takesPics(kindOf(s)),
    // When the state last changed (ISO), the end of the last turn: the window counts from it how long the Claude cache is still alive (t2131, paintCache).
    stateAt: s.stateAt ? String(s.stateAt) : undefined,
    // The title given at opening (or by hand), without the Claude theme: revive carries it over while the sid changes, and a plugin recognises its tab by it (t568).
    ownTitle: String(s.title || ''),
    // The tab's conversation number (t768): the History plugin uses it to mark a conversation as "running in a tab". For Codex only on a continued tab:
    // a fresh Codex picks the number itself, and has no flag like --session-id.
    claudeSessionId: (s.meta && s.meta.claudeSessionId) || undefined,
    codexSessionId: (s.meta && s.meta.codexSessionId) || undefined,
    // grok and agy (t1194): the conversation number from the tab's arguments, which History uses to lead to the tab
    resumeId: resumeIdOf(s.meta) || undefined,
    // Without permission questions (t851): the window marks the tab with an icon.
    bypass: s.meta && s.meta.bypass === '1' ? true : undefined,
    // A hidden tab (t1059): the terminal lives, and the window does not draw it in the strip until a plugin says "show" (showFromPlugin).
    hidden: s.meta && s.meta.hidden ? true : undefined,
    // The Claude cache warm-up (t1795): the window draws an icon and a "turn off" menu item.
    warm: s.meta && s.meta.warm === '1' ? true : undefined,
    // The own context window (t2081): ctxWin is the set one, ctxRun is the one claude is running with now; if they differ, "will apply after a restart".
    // card means a Roadmap card's tab: its menu item is inactive. Only ctxWin goes to the tabs file (tabs.js FIELDS).
    ctxWin: s.meta && ctxWinOk(s.meta.ctxWin) ? String(s.meta.ctxWin) : undefined,
    ctxRun: s.meta && ctxWinOk(s.meta.ctxRun) ? String(s.meta.ctxRun) : undefined,
    card: s.meta && isCardExtra(s.meta.extra) ? true : undefined,
    // The last warm-up (t2046): sent or skipped, and why, as the ♨ icon and its hint. An old daemon does not send the field, and the icon is ordinary.
    warmLast:
      s.warmLast && (s.warmLast.how === 'sent' || s.warmLast.how === 'skip')
        ? { how: String(s.warmLast.how), why: String(s.warmLast.why || ''), at: Number(s.warmLast.at) || 0 }
        : undefined,
    // The last hook (t1133): the Roadmap plugin tells a permission request (PermissionRequest, tool and what being requested) from a question.
    hook:
      s.hook && s.hook.event
        ? { event: String(s.hook.event), tool: String(s.hook.tool || ''), what: String(s.hook.what || '') }
        : undefined,
    // A question as text at the end of the last answer (t1483, the daemon's askOf): the Roadmap plugin does not close such a tab (t1717). It does not go to the tabs file: entryOf.
    reply: s.reply && s.reply.ask ? { ask: String(s.reply.ask) } : undefined,
  };
}

/**
 * What the window receives about a live terminal: pick, and an agent started by hand in a plain terminal (t406, agents.runningIn) as runs,
 * its icon and colour instead of the terminal icon. An icon and colour chosen by hand stay. It does not go to the tabs file: entryOf does that.
 */
function pickLive(s: any) {
  const o = pick(s);
  const runs = o.kind === 'shell' ? agents.runningIn(s.sid) : '';
  if (!runs) return o;
  const k = lookOf(runs);
  return {
    ...o,
    runs,
    pics: agents.takesPics(runs),
    icon: o.icon === KINDS.shell.icon ? k.icon : o.icon,
    color: o.color === KINDS.shell.color ? k.color : o.color,
  };
}

/**
 * What the window receives about a tab from the file without a live terminal.
 * failed means revive could not start it (the reason is in notice): the window paints it "did not start" and not "finished" (t349).
 * @param dir the project folder
 */
function pickSaved(t: import('./tabs').TabEntry, dir: string) {
  // The project folder is for titleOf (t2005): the tabs file does not have it.
  const s = {
    ...t,
    project: dir,
    meta: {
      kind: t.kind,
      claudeSessionId: t.claudeSessionId,
      codexSessionId: t.codexSessionId,
      bypass: t.bypass,
      hidden: t.hidden,
      warm: t.warm,
      ctxWin: t.ctxWin,
    },
    pid: undefined,
  };
  return {
    ...pick(s),
    alive: false,
    failed: notices.has(t.sid),
    state: exits.get(t.sid) || 'exited',
    notice:
      notices.get(t.sid) ||
      i18n.t('term.notStarted', '{title} не запущен — откройте окно заново', { title: titleOf(s) }),
  };
}

/** The same while a tab waits its turn in revive: the window draws it at once and replaces it with a live one when term:changed arrives (t192). */
function pickConnecting(t: import('./tabs').TabEntry, dir: string) {
  return {
    ...pickSaved(t, dir),
    connecting: true,
    failed: false,
    state: '',
    notice: i18n.t('term.connecting', 'подключается…'),
  };
}

/**
 * A tabs file record from a daemon terminal. The name is its own, not the displayed one: otherwise the Claude theme would settle in the file as the name,
 * and step 12 would launch the tab with it as a hand-set name.
 */
const entryOf = (s: any) => ({
  ...pick(s),
  reply: undefined,
  title: s.title || lookOf(kindOf(s)).title,
  // The name for other sessions (t2005) is not a theme: it is not written to the tabs file, and one corrupted before t2005 leaves the file.
  autoTitle: isTabNameEcho(s.project, s.autoTitle) ? undefined : s.autoTitle,
  titleManual: s.titleManual ? '1' : undefined,
  claudeSessionId: s.meta && s.meta.claudeSessionId,
  codexSessionId: s.meta && s.meta.codexSessionId,
  extra: s.meta && s.meta.extra ? JSON.stringify(s.meta.extra) : undefined,
  agent: s.meta && s.meta.agent,
  agentMode: s.meta && s.meta.agentMode,
  bypass: s.meta && s.meta.bypass === '1' ? '1' : undefined,
  hidden: s.meta && s.meta.hidden ? '1' : undefined,
  warm: s.meta && s.meta.warm === '1' ? '1' : undefined,
  logPath: (s.meta && s.meta.logPath) || undefined,
  ctxWin: s.meta && ctxWinOk(s.meta.ctxWin) ? String(s.meta.ctxWin) : undefined,
  ctxRun: undefined,
  card: undefined,
});

/**
 * The Claude tab name for other sessions (t1211, claude --name): the project folder and the tab title, for example "MARKETING-Claude-2" (in Russian capitals).
 * Only letters, digits and _ . -, since the name also passes through cmd.exe (SAFE in cmd-shim.js).
 * @param dir the project folder @param title the tab title
 */
function tabName(dir: string, title: string) {
  const base = nameClean(path.basename(dir));
  return [base, bareOfProject(base, nameClean(title))].filter(Boolean).join('-').slice(0, 64);
}

/** A name for --name without spaces and without characters absent from SAFE in cmd-shim.js (tabName). */
const nameClean = (s: string) => s.replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_.-]/gu, '');

/**
 * A title without the project prefix (t2005): "Pinter-Pinter-Claude" becomes "Claude". Names corrupted before t2005 have the prefix repeated
 * many times and cut to 64 characters: from the tail "Pinter-Pin" a stub of the prefix is left, and it is removed too. The letter case does not matter:
 * a project folder on Windows can arrive in another spelling.
 * @param base the project folder after nameClean @param t the title after nameClean
 */
function bareOfProject(base: string, t: string) {
  if (!base) return t;
  const pre = `${base}-`.toLowerCase();
  let cut = false;
  while (t.toLowerCase().startsWith(pre)) {
    t = t.slice(pre.length);
    cut = true;
  }
  return cut && pre.startsWith(t.toLowerCase()) ? '' : t;
}

/**
 * Is the Claude theme actually the name for other sessions (t2005)? With --name Claude keeps "✳ <name>" in the title all the time, after an answer too
 * (spikes\t2005-tabname\real-title.txt), and the daemon takes it as the theme. Then revive added the project again: "Pinter-Pinter-…-Claude".
 * The name has no spaces (nameClean) and carries the project folder prefix.
 * @param dir the project folder @param t autoTitle
 */
function isTabNameEcho(dir: string, t?: string) {
  const base = nameClean(path.basename(dir || ''));
  return !!(base && t && /^[\p{L}\p{N}_.-]+$/u.test(t) && t.toLowerCase().startsWith(`${base}-`.toLowerCase()));
}

/**
 * The tab title for the window and messages: shownTitle, but the name for other sessions does not count as a theme (t2005), so the tab title is visible.
 * @param s a terminal or a tab from the file @param dir the project folder; s.project by default
 */
const titleOf = (s: any, dir: string = s && s.project) =>
  shownTitle(s && isTabNameEcho(dir, s.autoTitle) ? { ...s, autoTitle: '' } : s);

/**
 * The name of a new tab: "Claude", "Claude 2"…, the smallest one that neither the live terminals nor the tabs from the file have.
 * The file is needed for finished tabs: otherwise a new one would get a finished tab's name. A closed tab is removed from the file, so its name is free.
 * @param saved the names from the tabs file
 */
function freeTitle(base: string, live: any[], saved: string[]) {
  const taken = new Set([...live.map((s) => s.title), ...saved]);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** The project window that owns the terminal's folder. */
const windowOfSession = (s: any) => (s && s.project ? projectWindow.windowFor(projects.projectId(s.project)) : null);

/** The windows connected to the terminal. */
function* watchersOf(sid: string) {
  for (const [wcId, m] of subs) {
    if (!m.has(sid)) continue;
    const wc = webContents.fromId(wcId);
    if (wc && !wc.isDestroyed()) yield { wc, m };
  }
}

/**
 * A project's terminals at the daemon, by opening time. ms is the answer deadline (t1999, plugin calls); without it we wait as before.
 */
async function projectSessions(c: DaemonClient, id: string, ms?: number) {
  const all = (await c.request('list', {}, undefined, ms)).sessions;
  return all
    .filter((s: any) => s.project && projects.projectId(s.project) === id)
    .sort((a: any, b: any) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/**
 * A live terminal of any project in which a Claude or Codex conversation with this number is running (t768, t778), or undefined.
 * The daemon keeps only live terminals in list. @param d the daemon client
 */
async function runningConversation(d: any, id: string) {
  return (await d.request('list')).sessions.find(
    (s: any) => s.meta && (s.meta.claudeSessionId === id || s.meta.codexSessionId === id),
  );
}

/**
 * The project's tabs from the file without a live terminal are started again, one by one. A new terminal takes the old one's place in the file.
 * A Claude with no conversation on disk (no message was written in it, or Claude erased the old conversation) starts a new conversation
 * in the same tab, with the line "the previous conversation was not found, a new one started" in the tab (t165, the user's decision of 04.10, option B).
 * The previous number stays in main.log: if the conversation did exist, it can be continued by hand (claude --resume).
 */
async function revive(c: Ctx, d: DaemonClient, p: { id: string; path: string }, cols: number, rows: number) {
  const live = new Set((await projectSessions(d, p.id)).map((s: any) => s.sid));
  const dead = tabs.load(c.dataDir, p.id, c.log).tabs.filter((t) => !live.has(t.sid));
  const left = reviveLeft.get(p.id) || new Set();
  for (const t of dead) {
    // Closed while waiting in the queue (t192): term:close removed it from left, so the terminal is not started.
    if (!left.has(t.sid)) continue;
    /** The number held by this tab in launching (t787). */
    let held: { title: string; project: string; sid: string } | null = null;
    let heldId = '';
    /** The MCP servers file written for this tab (t1342): if the terminal did not take it, it is deleted in finally (the launch holder is released by the nested finally, t1353). */
    let mcpFile = '';
    try {
      const kind = kindOf({ meta: { kind: t.kind } });
      // A name for other sessions that came back as a theme (t2005) is not a title: otherwise tabName would add the project once more.
      const name = titleOf({ ...t, meta: { kind } }, p.path);
      // Claude on credits (t1357) has the same conversation number: the wrapper continues it with claude -p --resume.
      const cl = kind === 'claude' || kind === 'credits';
      if (cl && !t.claudeSessionId) {
        notices.set(
          t.sid,
          i18n.t('term.noConversationId', 'У вкладки «{name}» нет номера разговора — запустить её заново нельзя.', {
            name,
          }),
        );
        continue;
      }
      const noConv = cl && !hasConversation(t.claudeSessionId || '');
      // A launch from a plugin (t253) has the same arguments, folder and environment; the first message is not repeated.
      let saved = null;
      if (t.extra) {
        try {
          saved = JSON.parse(t.extra);
        } catch {}
      }
      if (saved && saved.cwd && alive.isNet(p.path)) await alive.state(p.path); // as in openTab (t1300)
      // A shared automation's "Continue" tab (t1937): only checkExtra writes the auto mark, and the folder is checked again by autoCwd.
      const ex = checkExtra(
        kind,
        saved
          ? {
              args: saved.args,
              cwd: saved.cwd,
              env: saved.env,
              mcp: saved.mcp,
              ...(saved.auto === true ? { [AUTO_DIR]: saved.cwd } : {}),
              ...(saved.link === true ? { [LINK_DIR]: saved.cwd } : {}),
            }
          : undefined,
        p,
      );
      if ('error' in ex) {
        notices.set(t.sid, i18n.t('term.reopenFail', 'Не запустить заново: {why}', { why: ex.error }));
        continue;
      }
      mcpFile = mcpFileOf(ex.mcpArgs);
      // The holder lasts until the end of the launch (t1353): it is below the waits, and a neighbouring terminal with the same file may exit.
      const hold = mcpHold(mcpFile);
      try {
        // A Codex continued by a plugin (t768) is the same conversation through codex resume; if the journal was deleted, it is a new conversation, as for Claude.
        const cxId = kind === 'codex' && t.codexSessionId && UUID_RE.test(t.codexSessionId) ? t.codexSessionId : '';
        const cxGone = !!cxId && !hasConversation(cxId, 'codex', ex.x && ex.x.env);
        const resumeId = cl ? (noConv ? undefined : t.claudeSessionId) : cxId && !cxGone ? cxId : undefined;
        // The Claude agent (t251) is the same one with the same mode as at opening: the agent file could have been changed or deleted, and the tab does not change because of it.
        // A tab with confirmations and no agent (t1904): agentMode without agent gives the same --permission-mode.
        const agName = t.agent && agents.agentNameOk(t.agent) ? t.agent : '';
        const agMode = t.agentMode && /^(default|acceptEdits|plan)$/.test(t.agentMode) ? t.agentMode : '';
        const ag = kind === 'claude' && (agName || agMode) ? { name: agName, mode: agMode } : null;
        // Without permission questions (t851): as the tab was opened and not by the project's current setting. A ban in the Claude settings gives an ordinary Claude and a line in the tab.
        const byOff = cl && t.bypass === '1' ? bypassOff(p.path) : '';
        const bypass = cl && t.bypass === '1' && !byOff;
        // The own context window (t2081) applies only to a Claude tab on a subscription and not to a card's tab.
        const win = kind === 'claude' && !isCardExtra(saved) && ctxWinOk(t.ctxWin) ? String(t.ctxWin) : '';
        const how = launchWith(
          kind,
          resumeId,
          d.hooksSettings,
          ex.x,
          '',
          ag,
          kind === 'codex' ? await codexPrep(d, (ex.x && ex.x.cwd) || p.path) : [],
          bypass,
          tabName(p.path, name),
          ex.mcpArgs,
          win,
        );
        if ('error' in how) {
          notices.set(t.sid, how.error);
          continue;
        }
        // The conversation is already running, in a neighbouring tab started by this same revive or in another project (t778): a second process would corrupt the journal.
        // A neighbouring window is starting the number right now (t787), and it is not yet in the daemon's list.
        if (resumeId) {
          let busy: any = launching.get(resumeId);
          if (!busy) {
            held = { title: name, project: p.path, sid: t.sid };
            heldId = resumeId;
            launching.set(resumeId, held);
            try {
              busy = await runningConversation(d, resumeId);
            } catch (err) {
              notices.set(
                t.sid,
                i18n.t('term.reopenFail', 'Не запустить заново: {why}', { why: (err as any).message || err }),
              );
              continue;
            }
          }
          if (busy) {
            notices.set(
              t.sid,
              i18n.t('term.reopenBusy', 'Не запустить заново: разговор уже идёт во вкладке «{title}» ({project})', {
                title: titleOf(busy),
                project: busy.project || i18n.t('term.noProject', 'без проекта'),
              }),
            );
            c.log(
              `вкладка ${name} в ${p.path} не запущена заново: разговор ${resumeId} уже идёт во вкладке «${titleOf(busy)}» (${busy.project || 'без проекта'}), терминал ${busy.sid}`,
            );
            continue;
          }
        }
        try {
          const s = (
            await d.request('create', {
              file: how.file,
              args: how.args,
              cwd: (ex.x && ex.x.cwd) || p.path,
              env: browserCli.envFor(p, how.env),
              cols,
              rows,
              project: p.path,
              // The theme belongs to the previous conversation: it is not carried over to the new one, and the tab is "Claude 2" again until Claude writes its own.
              title: t.title,
              color: t.color,
              icon: t.icon,
              autoTitle: noConv || cxGone || isTabNameEcho(p.path, t.autoTitle) ? '' : t.autoTitle,
              titleManual: t.titleManual === '1',
              // A hidden tab and its journal (t1059), as at opening.
              meta: {
                ...how.meta,
                ...(t.hidden === '1' ? { hidden: '1' } : {}),
                ...(t.warm === '1' ? { warm: '1' } : {}),
                ...(win ? { ctxWin: win } : {}),
                ...(t.logPath ? { logPath: t.logPath } : {}),
              },
              wake: wakeOf(
                kind,
                String(how.meta.claudeSessionId || ''),
                d,
                ex,
                ag,
                bypass,
                tabName(p.path, name),
                p,
                win,
              ),
            })
          ).session;
          // Closed while create was running: we kill the new terminal and do not write it to the tabs file.
          if (mcpFile) mcpFiles.set(s.sid, mcpFile);
          if (!left.has(t.sid)) {
            abandoned.add(s.sid);
            try {
              await d.request('kill', { sid: s.sid });
            } catch {}
            tabs.remove(c.dataDir, p.id, s.sid, c.log);
            exits.delete(s.sid);
            c.log(`вкладка ${name} в ${p.path} закрыта до запуска: терминал ${s.sid} остановлен`);
            continue;
          }
          tabs.replace(c.dataDir, p.id, t.sid, entryOf(s), c.log);
          notices.delete(t.sid);
          exits.delete(t.sid);
          fresh.delete(t.sid);
          if (byOff) {
            fresh.set(s.sid, bypassOffText(byOff));
            c.log(`вкладка ${name} в ${p.path}: без вопросов о разрешениях не включено — запрет в ${byOff}`);
          }
          if (noConv) {
            fresh.set(s.sid, i18n.t('term.newConversation', 'Прежний разговор не найден, начат новый'));
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}; прежний разговор ${t.claudeSessionId} не найден в ${conversationsDir()} — начат новый, claude --session-id ${how.meta.claudeSessionId}`,
            );
          } else if (cxGone) {
            fresh.set(s.sid, i18n.t('term.newConversation', 'Прежний разговор не найден, начат новый'));
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}; прежний разговор Codex ${cxId} не найден в ${codexSessionsDir(ex.x && ex.x.env)} — начат новый`,
            );
          } else
            c.log(
              `запустил заново ${name} в ${p.path}: терминал ${s.sid} вместо ${t.sid}, pid ${s.pid}${how.meta.claudeSessionId ? `, claude --resume ${how.meta.claudeSessionId}` : how.meta.codexSessionId ? `, codex resume ${how.meta.codexSessionId}` : ''}`,
            );
          if (kind === 'claude')
            c.log(
              `вкладка ${s.sid} в ${p.path}: окно контекста ${win ? `--autocompact ${win}` : 'как у всех (ключа --autocompact нет)'}`,
            );
          if (kind === 'codex') codexHintOnce(s.sid);
        } catch (err) {
          notices.set(
            t.sid,
            i18n.t('term.reviveFail', 'Не запустился заново: {err}', { err: (err as any).message || err }),
          );
          c.log(`вкладка ${name} в ${p.path} не запущена заново: ${err}`);
        }
      } finally {
        mcpRelease(hold);
      }
    } finally {
      mcpDrop(mcpFile);
      if (held && launching.get(heldId) === held) launching.delete(heldId);
      left.delete(t.sid);
      const w = projectWindow.windowFor(p.id);
      if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:changed');
    }
  }
}

/**
 * A new project tab: a terminal at the daemon, and a record in the tabs file; wc is the window that connects at once (term:create).
 * o are the parameters from a plugin (t253, checkExtra), { agent } from the Claude agent item of the "+" menu (t251), or nothing.
 *
 *
 * @param human the tab was opened by the person from a window (term:create, not a plugin); bypass is the "Claude without permission questions" item (t851)
 * @param follow a plugin with the program asks to follow the project setting (t852, followBypass)
 * @param more the meta fields from a plugin: hidden and logPath (t1059, openFromPlugin)
 */
async function openTab(
  p: { id: string; path: string; bypass?: boolean },
  kind: any,
  o: any,
  cols: number,
  rows: number,
  wc: import('electron').WebContents | null,
  human?: { bypass: boolean } | null,
  follow?: boolean,
  more?: Record<string, string>,
): Promise<{ session: any } | { error: string }> {
  const c = ctx as Ctx;
  if (!Object.prototype.hasOwnProperty.call(KINDS, kind) && !agentOf(kind))
    return { error: `неизвестный вид терминала: ${kind}` };
  // A network project with a cwd and no answer from the folder yet: checkExtra would refuse a live folder with "does not respond" (t1300).
  if (o && o.cwd && alive.isNet(p.path)) await alive.state(p.path);
  const ex0 = checkExtra(kind, o, p);
  if ('error' in ex0) return ex0;
  // The MCP servers file is held until the end of the launch (t1353): it is below the waits, and a neighbouring terminal with the same file may exit.
  const hold = mcpHold(mcpFileOf(ex0.mcpArgs));
  try {
    return await openTabHeld(c, p, kind, o, ex0, cols, rows, wc, human, follow, more);
  } finally {
    mcpRelease(hold);
  }
}

/**
 * The rest of openTab after checkExtra (t1353): the MCP servers file is held by mcpHold in openTab, and openTab releases it on any exit.
 * @param ex0 the result of checkExtra
 */
async function openTabHeld(
  c: Ctx,
  p: { id: string; path: string; bypass?: boolean },
  kind: any,
  o: any,
  ex0: any,
  cols: number,
  rows: number,
  wc: import('electron').WebContents | null,
  human?: { bypass: boolean } | null,
  follow?: boolean,
  more?: Record<string, string>,
): Promise<{ session: any } | { error: string }> {
  // Without permission questions (t851): the menu item or the project setting applies only to a Claude tab opened by a person. Plugin tabs have no mode,
  // except a plugin with the program that has followBypass (t852, the Roadmap card agents): it follows the project setting and does not turn the mode on itself.
  // A ban in the Claude settings: a menu item is refused, and a setting gives an ordinary Claude and a line in the tab.
  let bypass = false;
  let byOff = '';
  if (human && human.bypass && kind !== 'claude')
    return { error: i18n.t('term.bypassOnlyClaude', 'без вопросов о разрешениях — только у вкладки Claude') };
  // Claude on credits (t1357) follows the project setting like Claude: in -p there is nobody to ask "may I?".
  if (ex0.ask && human && human.bypass)
    return { error: 'вкладка с подтверждениями не может быть без вопросов о разрешениях' };
  if (
    !ex0.ask &&
    (kind === 'claude' || kind === 'credits') &&
    ((human && human.bypass) || ((human || follow) && p.bypass === true))
  ) {
    byOff = bypassOff(p.path);
    if (byOff && human && human.bypass) return { error: bypassOffText(byOff) };
    bypass = !byOff;
  }
  const ex = { ...ex0, bypass, byOff, more: more || {} };
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  const d = r.c;
  const k = lookOf(kind);
  // The conversation is already running in a tab of any project: a second process would corrupt its journal (the user's decision of 14.10, t767).
  // Or revive of another window is starting it now (t787): the number is held in launching until create.
  let held: { title: string; project: string; sid: string } | null = null;
  if (ex.resume) {
    let busy: any = launching.get(ex.resume);
    if (!busy) {
      held = { title: ex.title || k.title, project: p.path, sid: '' };
      launching.set(ex.resume, held);
      try {
        busy = await runningConversation(d, ex.resume);
      } catch (err) {
        launching.delete(ex.resume);
        return { error: String((err as any).message || err) };
      }
      if (busy) launching.delete(ex.resume);
    }
    if (busy)
      return {
        error: i18n.t(
          'term.resumeBusy',
          'разговор {id} уже идёт во вкладке «{title}» ({project}): два процесса испортили бы его журнал',
          { id: ex.resume, title: titleOf(busy), project: busy.project || i18n.t('term.noProject', 'без проекта') },
        ),
      };
  }
  try {
    return await openTabRun(c, d, p, kind, o, ex, k, cols, rows, wc);
  } finally {
    if (held && launching.get(ex.resume) === held) launching.delete(ex.resume);
  }
}

/**
 * The rest of openTab after the number check (t787): the launch, the tabs file, a line in main.log. The conversation number is held by launching and released by openTab.
 *
 * @param ex the result of checkExtra and the mode without permission questions (bypass, byOff, t851) @param k lookOf(kind)
 */
async function openTabRun(
  c: Ctx,
  d: DaemonClient,
  p: { id: string; path: string },
  kind: any,
  o: any,
  ex: any,
  k: any,
  cols: number,
  rows: number,
  wc: import('electron').WebContents | null,
) {
  // The title comes before the launch: from it and the project folder comes the Claude tab name for other sessions (tabName, t1211).
  let title;
  try {
    const live = await projectSessions(d, p.id);
    title = freeTitle(
      ex.title ||
        (ex.ag && ex.ag.name) ||
        (kind === 'shell'
          ? i18n.t('term.shell', 'Терминал')
          : kind === 'credits'
            ? i18n.t('term.credits', 'Claude Agent · кредиты')
            : k.title),
      live,
      tabs.titles(c.dataDir, p.id, c.log),
    );
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  const how = launchWith(
    kind,
    ex.resume || undefined,
    d.hooksSettings,
    ex.x,
    ex.prompt,
    ex.ag,
    kind === 'codex' ? await codexPrep(d, (ex.x && ex.x.cwd) || p.path) : [],
    ex.bypass,
    tabName(p.path, title),
    ex.mcpArgs,
  );
  if ('error' in how) return how;
  let s;
  try {
    // The folder is in the spelling from the project list: the window later finds its terminals by it.
    s = (
      await d.request('create', {
        file: how.file,
        args: how.args,
        cwd: (ex.x && ex.x.cwd) || p.path,
        env: browserCli.envFor(p, how.env),
        cols,
        rows,
        project: p.path,
        title,
        color: k.color,
        icon: k.icon,
        meta: { ...how.meta, ...ex.more },
        wake: wakeOf(kind, String(how.meta.claudeSessionId || ''), d, ex, ex.ag, ex.bypass, tabName(p.path, title), p),
      })
    ).session;
    if (mcpFileOf(ex.mcpArgs)) mcpFiles.set(s.sid, mcpFileOf(ex.mcpArgs));
    if (kind === 'codex') codexHintOnce(s.sid);
    if (ex.byOff) fresh.set(s.sid, bypassOffText(ex.byOff));
    if (wc) await attachTo(d, wc, s.sid, cols, rows);
  } catch (err) {
    return { error: String((err as any).message || err) };
  } // If create fails, openTab deletes the file without a terminal (the holder's mcpRelease)
  tabs.add(c.dataDir, p.id, entryOf(s), c.log);
  const since = c.t0 ? `; от запуска ${Date.now() - c.t0} мс` : '';
  const agLog = `${ex.ag ? `${ex.ag.name ? `, агент ${ex.ag.name}` : ', с подтверждениями'}${ex.ag.mode && !ex.bypass ? ` (--permission-mode ${ex.ag.mode})` : ''}` : ''}${ex.bypass ? ', без вопросов о разрешениях (--dangerously-skip-permissions)' : ''}${ex.byOff ? `, без вопросов о разрешениях не включено: запрет в ${ex.byOff}` : ''}`;
  const from =
    o && (ex.x || ex.prompt || ex.title || ex.resume)
      ? `, от плагина${ex.x ? ` ${JSON.stringify({ args: ex.x.args, cwd: ex.x.cwd, env: ex.x.env && Object.keys(ex.x.env) })}` : ''}${ex.prompt ? `, первое сообщение ${ex.prompt.length} знаков` : ''}`
      : '';
  const conv = !ex.resume
    ? how.meta.claudeSessionId
      ? `, разговор ${how.meta.claudeSessionId}`
      : ''
    : kind === 'claude' || kind === 'credits'
      ? `, claude --resume ${ex.resume}`
      : `, codex resume ${ex.resume}`;
  const hid = ex.more.hidden ? `, скрытая${ex.more.logPath ? `, журнал ${ex.more.logPath}` : ''}` : '';
  const skipped = ex.agentSkipped
    ? `, агента ${ex.agentSkipped} нет ни в ~/.claude/agents, ни в папке проекта — продолжен без --agent`
    : '';
  c.log(
    `открыл новый ${k.title} в ${p.path}: терминал ${s.sid}, pid ${s.pid}${conv}${agLog}${skipped}${hid}${from}${since}`,
  );
  return { session: pick(s) };
}

/**
 * A tab from a plugin's main part (t256, ctx.openTab): the project window picks it up by term:changed and shows it by term:show.
 * focus: false means term:show is not sent and the window's selected tab stays (t706: a Roadmap wave does not pull the person away from his tab).
 * followBypass: true means the Claude tab follows the project's "without permission questions" setting (t852, the Roadmap card agents); only for a plugin with the program.
 * hidden: true means a hidden tab (t1059): the terminal works as an ordinary one, and the window does not draw it or switch to it until showFromPlugin is called.
 * logPath is a file inside the project folder: the daemon writes the tab's screen there when the terminal exited or was closed.
 * mcp are the Claude MCP server names (t1322, card agents): only those, and the core writes the servers file (checkExtra, mcpConfig).
 * ask: true means a Claude tab with confirmations (t1904): --permission-mode default, and it does not launch without permission questions (checkExtra).
 * @param o { kind, args, cwd, env, title, prompt, focus, agent, resume, followBypass, hidden, logPath, mcp, ask }
 * @param from core is a plugin from src\plugins (plugin-bridge.js builtIn); task means the tab is opened by kermach agent open (openAgentTask, t1760)
 */
export async function openFromPlugin(
  p: { id: string; path: string; bypass?: boolean },
  o: any,
  from?: { core: boolean; task?: boolean },
) {
  if (!ctx) return { error: i18n.t('term.notReady', 'терминалы ещё не готовы') };
  if (!o || typeof o !== 'object') return { error: 'параметры вкладки: ждал объект' };
  const { kind, focus, followBypass, hidden, logPath, ...rest } = o;
  delete rest[AUTO_DIR]; // a folder outside the project is set only by openAutoContinue (t1937), not by a plugin's parameters
  delete rest[LINK_DIR]; // and by openLinkTerminal (t2188)
  if (followBypass !== undefined && !(from && from.core))
    return {
      error: i18n.t(
        'term.followCore',
        'Следовать настройке «без вопросов о разрешениях» могут только плагины при программе',
      ),
    };
  if (followBypass !== undefined && typeof followBypass !== 'boolean')
    return { error: 'followBypass: только true или false' };
  if (hidden !== undefined && typeof hidden !== 'boolean') return { error: 'hidden: только true или false' };
  const more: Record<string, string> = {};
  if (hidden) more.hidden = '1';
  if (from && from.task) more[TASK_MARK] = '1';
  if (logPath !== undefined && logPath !== '') {
    if (typeof logPath !== 'string' || logPath.includes('\0')) return { error: 'logPath: ждал строку' };
    const file = path.resolve(p.path, logPath);
    const rel = path.relative(p.path, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel))
      return { error: `logPath: файл ${logPath} вне папки проекта` };
    more.logPath = file;
  }
  const r = await openTab(p, kind, rest, 120, 30, null, null, followBypass === true, more);
  if ('session' in r && focus !== false && !hidden) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid: r.session.sid });
  }
  return r;
}

/**
 * "Continue" of a shared automation run (t1937, d867): a Claude tab in the project window p, but with the run folder dir (<data>\automation-runs\…),
 * always with confirmations (ask), never "without questions". It is called only by the automations plugin's main part directly (require), and is not exposed in the plugin bridge.
 */
export async function openAutoContinue(
  p: { id: string; path: string; bypass?: boolean },
  o: { dir: string; resume: string; title: string },
): Promise<{ session: any } | { error: string }> {
  if (!ctx) return { error: i18n.t('term.notReady', 'терминалы ещё не готовы') };
  return openTab(
    p,
    'claude',
    { resume: o.resume, title: o.title, ask: true, cwd: o.dir, [AUTO_DIR]: o.dir },
    120,
    30,
    null,
    null,
    false,
    {},
  );
}

/**
 * "Open in terminal" from the link menu (t2188): a Terminal tab in the project window p with the folder dir, even outside the project (the LINK_DIR mark, the linkCwd check).
 * It is called only by main.js (the link:terminal channel) after linkPath and the folder check; it is not exposed in the plugin bridge. The window picks the tab up and switches to it (term:show).
 */
export async function openLinkTerminal(
  p: { id: string; path: string; bypass?: boolean },
  dir: string,
  title: string,
): Promise<{ session: any } | { error: string }> {
  if (!ctx) return { error: i18n.t('term.notReady', 'терминалы ещё не готовы') };
  const r = await openTab(p, 'shell', { cwd: dir, title, [LINK_DIR]: dir }, 120, 30, null, null, false, {});
  if ('session' in r) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid: r.session.sid });
  }
  return r;
}

/**
 * A task file in the project folder (t1611): the board is not needed, and the agent reads a project file without a permission question.
 * The folders are made one by one, with a check: a link would take the write outside the project (like the Roadmap's ownDir, t556). The file may only be new (wx).
 */
function taskFile(project: string, text: string): { file: string; rel: string; first: string } {
  const dir = path.join(project, '.kermach', 'prompts');
  const root = fs.realpathSync(project);
  for (const d of [path.dirname(dir), dir]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d);
    const r = path.relative(root, fs.realpathSync(d));
    if (!r || r.startsWith('..') || path.isAbsolute(r))
      throw new Error(`папка ${path.relative(project, d)} ведёт за пределы проекта`);
  }
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), '# Kermach: длинные задания агентам — не для git.\n*\n', {
      flag: 'wx',
    });
  } catch (e) {
    if (!e || (e as any).code !== 'EEXIST') throw e;
  }
  const ref = `agent-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const file = path.join(dir, `${ref}.md`);
  // With a UTF-8 encoding mark (BOM, t1755): Codex on Windows reads the file with Get-Content in PowerShell 5.1, which without a BOM uses encoding 1251 and turns Cyrillic into garbage (like the handover digest, t1749).
  fs.writeFileSync(file, `\uFEFF${text}`, { flag: 'wx' });
  const rel = `.kermach/prompts/${ref}.md`;
  // Only letters, digits and spaces: the link also goes through a foreign .cmd wrapper.
  return {
    file,
    rel,
    first: `Задание целиком в файле ${rel} в папке проекта. Прочитай этот файл полностью и выполняй его как первое сообщение.`,
  };
}

/** The longest line we type into a tab as is (t1611); a longer one, or one of several lines, becomes a file and a link. */
const TYPED_MAX = 1000;
/** How long we wait for the tab screen to stop changing before typing after a start: ms and the number of identical snapshots in a row. The command answer deadline is 70 s. */
const TYPE_WAIT_MS = 20000;
const TYPE_QUIET = 4;
/**
 * A mark in the daemon's meta on a tab opened by kermach agent open (t1760): the next task for the same agent goes into it and not into a new tab.
 * The tabs of card agents, the main one and its companions do not carry it, so tasks do not go there; tabs from the "+" menu carry HAND_MARK and are taken too (t1769). If the daemon restarted, the tabs are new and there is no mark.
 */
const TASK_MARK = 'agentTask';
/** A mark in the meta of a tab opened by a person from a window (the "+" menu, the empty window's buttons; t1769): a task for the same agent goes into it too. */
const HAND_MARK = 'byHand';
/**
 * The overall deadline for typing into an open tab (t1760), counted from the call: the typing queue, the quiet screen of a young tab and the wait until it becomes free (a permission request,
 * a menu, text typed by the person). The command answer deadline is 70 s (kermach.js ask): later the client would say "did not answer" while the task was sent after all, and the agent would repeat it.
 */
const FREE_WAIT_MS = 40000;
/** A tab younger than this may still be starting: before typing we wait for the screen to go quiet, as when typing after a start (t1760). */
const YOUNG_MS = 60000;
/**
 * How long after Enter we wait for the line on the screen of a sleeping tab (t1773): the daemon raises claude --resume and gives the input when it is ready
 * (WAKE_* in daemon/next/core/state-rules.ts: it waits for a quiet screen of 3 s, with a ceiling of 30 s). The command answer deadline is 70 s, and FREE_WAIT_MS also takes part of it: we wait no longer than 25 s.
 */
const WAKE_SEEN_MS = 25000;
/** Typing into a tab goes in a queue (t1760): two tasks at once into one tab would mix the characters. sid to the end of the last typing. */
const typingIn: Map<string, Promise<any>> = new Map();
/** A selection menu row: the marker ">", "❯" or "›", followed by the item number (t1760, busyOf). */
const MENU_ROW = /^\s*[│|]?\s*[>❯›]\s*\d+\.\s/m;
/** The Ctrl+R history search line of Claude 2.1.x under the field frame (t2047, like the daemon's inputBox after t2031): "search prompts:" or "no matching prompt: word". */
const SEARCH_ROW = /^\s*(search prompts|no matching prompt):/;

/**
 * Whether the Ctrl+R history search is open (t2047): a row "❯" or ">" (t2152) between the frame lines, and below the lines is the search line.
 * The field is then empty or holds a found line (d1006), Enter would send the found old command, and the task text would go into the search
 * (.kermach\proofs\t2047\real-before\screen-3-search-start.txt, screen-4-search-closed-start.txt). We look for the line only under the field: in the conversation above it means nothing.
 * @param plain the screen text
 */
function searchOpen(plain: string) {
  const rows = plain
    .split(/\r?\n/)
    .slice(-40)
    .filter((r) => r.trim());
  for (let i = rows.length - 2; i >= 0; i--) {
    if (!/^\s*[❯>](\s|$)/.test(rows[i]!) || !/^\s*─{3,}/.test(rows[i - 1] || '')) continue;
    return /^\s*─{10,}/.test(rows[i + 1]!) && rows.slice(i + 2).some((r) => SEARCH_ROW.test(r));
  }
  return false;
}
/** The row where fieldOfAnsi starts the field: the marker ">", "❯" or "›", which may be preceded by the frame "│" (t2048, pickOpen). */
const MARK_ROW = /^\s*[│|]?\s*[>❯›](\s|$)/;
/**
 * Whether Claude has a selection open instead of the input field (t2048): /rewind, /model and others. Claude draws the field with "❯" at the start of the line, and a selection item with an indent: "  ❯ (current)".
 * The real claude 2.1.327 colours the chosen item, and fieldOfAnsi by colours returns '' (without this check the task would go into the selection)
 * (.kermach\proofs\t2047\real-before\screen-6-rewind-start.txt). We take the bottom row with the marker, the same one fieldOfAnsi counts as the field.
 * Only for Claude tabs: Grok's field is in a frame with an indent "  │ >".
 * @param plain the screen text
 */
function pickOpen(plain: string) {
  const rows = plain.split(/\r?\n/).slice(-60);
  for (let i = rows.length - 1; i >= 0; i--) if (MARK_ROW.test(rows[i]!)) return /^\s+[>❯›]/.test(rows[i]!);
  return false;
}
/** The tab selection queue for a project + agent pair (t1760, openAgentTask). */
const choosing: Map<string, Promise<any>> = new Map();

/**
 * A line for typing into a tab (t1611). Multi-line text would be sent in pieces, a "/" would be taken by the agent as its own command, and control characters as keys:
 * such text, and long text, goes as a link to a file.
 */
// eslint-disable-next-line no-control-regex
const lineOf = (text: string, write: () => { first: string }) =>
  text.length > TYPED_MAX || /[\x00-\x1f\x7f-\x9f]/.test(text) || text.startsWith('/') ? write().first : text;

/** The tab screen text, empty on an error. */
async function screenOf(projectId: string, sid: string) {
  const t = await readTab(projectId, sid, 'text').catch(() => null);
  return t && typeof t === 'object' && 'text' in t ? String(t.text) : '';
}

/** Wait until the tab screen stops changing (the agent is starting), no longer than TYPE_WAIT_MS (t1611) and not past until. */
async function quietOf(projectId: string, sid: string, until?: number) {
  let last = '',
    same = 0;
  for (const end = Math.min(Date.now() + TYPE_WAIT_MS, until || Infinity); same < TYPE_QUIET && Date.now() < end;) {
    await new Promise((ok) => setTimeout(ok, 500));
    const now = await screenOf(projectId, sid);
    same = now.trim() && now === last ? same + 1 : 0;
    last = now;
  }
}

/**
 * Whether the line reached the agent (t1854, d686): the start of the line is on the screen but not in the input field.
 * The input field runs from the last prompt line ("❯" for Claude Code, "›" for Codex, ">" for the others) to the bottom of the screen:
 * a sent message goes into the history above, and the field at the bottom becomes empty. If there is no prompt, the old rule applies: the line is on the screen.
 * @param screen the screen text @param want the start of the line without spaces
 */
function sentOn(screen: string, want: string) {
  const flat = (s: string) => s.replace(/\s+/g, '');
  if (!flat(screen).includes(want)) return false;
  const rows = screen.split('\n');
  let at = -1;
  for (let i = rows.length - 1; i >= 0; i--)
    if (/^\s*[❯›>](\s|$)/.test(rows[i]!)) {
      at = i;
      break;
    }
  if (at < 0) return true;
  return !flat(rows.slice(at).join('\n')).includes(want);
}

/** The pause between the line and Enter, ms (d666). @param n the line length */
const enterPause = (n: number) => Math.min(1500, 150 + Math.round(n * 1.5));

/**
 * The line and Enter separately (t1611), then a check that the line is visible on the screen.
 * unsure (t1999) means the daemon did not answer the line write in time: the line may have gone into the tab, and it must not be sent again.
 */
async function typeLine(
  projectId: string,
  sid: string,
  line: string,
): Promise<{ seen: boolean } | { error: string; unsure?: true }> {
  const slept = await asleepOf(projectId, sid);
  const w = await writeTab(projectId, sid, line);
  if (w && 'error' in w) return w;
  // The pause grows with the line length (d666, t1676): Codex parses a paste longer, and Enter after 150 ms on 440 characters was lost 3 times out of 3,
  // after 600 ms 0 out of 3 (spikes\t1676-edges\codex-esc.txt). 150 + 1.5 ms per character, no more than 1.5 s: 440 characters give 810 ms.
  await new Promise((ok) => setTimeout(ok, enterPause(line.length)));
  // t2156: Codex 0.172 under load draws a paste longer than the pause, and an Enter before that becomes a line break in the field (t2154, spikes\t2156-agent-enter).
  // We wait until the field shows the whole line (the Roadmap's enterStateOf, like typeTo), no longer than TYPE_DRAW_MS; when the limit passes, Enter as before, a single one.
  // A sleeping tab needs no wait: the daemon holds the line and Enter until claude is ready.
  if (!slept) await drawnOf(projectId, sid, line);
  await writeTab(projectId, sid, '\r');
  const want = line.slice(0, 40).replace(/\s+/g, '');
  const seen = async () => sentOn(await screenOf(projectId, sid), want);
  await new Promise((ok) => setTimeout(ok, 1500));
  if (!slept) return { seen: await seen() };
  // A sleeping tab (t1751, t1773): the daemon held the input, raises claude --resume and gives the line only when it is ready (seconds).
  // We wait for the process to appear and then for the line on the screen; no longer than WAKE_SEEN_MS, otherwise an honest "not visible".
  const end = Date.now() + WAKE_SEEN_MS;
  while (Date.now() < end && (await asleepOf(projectId, sid))) await new Promise((ok) => setTimeout(ok, 300));
  while (Date.now() < end) {
    if (await seen()) return { seen: true };
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return { seen: await seen() };
}

/** How long to wait for the typed line to appear in the input field, beyond the enterPause (t2156), ms. */
const TYPE_DRAW_MS = 10000;

/**
 * Wait until the tab's input field shows the line (t2156): the field state is the Roadmap's enterStateOf, as in typeTo.
 * clean means the line is in the field; none means the field is not visible (an unfamiliar agent); typed means there is foreign text in the field: nothing to wait for, Enter as before.
 * draw (not fully drawn) and other (the field does not yet hold the line) mean we wait, no longer than TYPE_DRAW_MS. The answer is the state in which we stopped waiting.
 */
async function drawnOf(projectId: string, sid: string, line: string) {
  let stateOf: (screen: string, text: string) => string;
  try {
    stateOf = require('../plugins/roadmap/main').enterStateOf;
  } catch {
    return 'none';
  }
  const end = Date.now() + TYPE_DRAW_MS;
  let st = 'none';
  for (;;) {
    const a = await readTab(projectId, sid, 'ansi').catch(() => null);
    const ansi = a && typeof a === 'object' && 'text' in a ? String(a.text) : '';
    st = ansi ? stateOf(ansi, line) : 'none';
    if ((st !== 'draw' && st !== 'other') || Date.now() >= end) break;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  if ((st === 'draw' || st === 'other') && ctx)
    ctx.log(`вкладка ${sid}: строка за ${TYPE_DRAW_MS / 1000} с не появилась в поле ввода (${st}) — Enter как раньше`);
  return st;
}

/** Whether the tab is asleep (t1751: there is no process, asleep in the daemon's list). If there is no link or tab, false. */
async function asleepOf(projectId: string, sid: string) {
  const r = await daemon();
  if (!r.c) return false;
  try {
    const s = (await projectSessions(r.c, projectId)).find((x: any) => x.sid === sid);
    return !!(s && s.asleep);
  } catch {
    return false;
  }
}

/** The agent's input field from a screen with colours, parsed by the Roadmap (fieldOfAnsi, also used by limits/continue.js): the field text, '' for empty, null if the field is not visible. */
function fieldOf(ansi: string) {
  try {
    return require('../plugins/roadmap/main').fieldOfAnsi(ansi);
  } catch {
    return null;
  }
}

/**
 * Why a task cannot be typed into an open agent tab right now (t1760): Enter would answer a permission request or choose an item of a question,
 * and the line would merge with text typed by the person. '' means it can. A request is seen by the waiting state (the Claude and Codex hooks); for other agents, only by typed text.
 */
async function busyOf(projectId: string, sid: string): Promise<string> {
  const r = await daemon();
  if (!r.c) return r.error || 'нет связи с демоном';
  let s;
  try {
    s = (await projectSessions(r.c, projectId)).find((x: any) => x.sid === sid);
  } catch (err) {
    return String((err as any).message || err);
  }
  if (!s) return 'gone';
  if (s.state === 'waiting') return 'агент ждёт ответа на запрос разрешения или на вопрос';
  const a = await readTab(projectId, sid, 'ansi').catch(() => null);
  const f = a && typeof a === 'object' && 'text' in a ? fieldOf(String(a.text)) : null;
  const plain = await screenOf(projectId, sid);
  // The Ctrl+R search (t2047): by parsing the field is empty, and without this line the task would go into the search while Enter would send the found old command.
  if (searchOpen(plain)) return 'открыт поиск по истории (Ctrl+R)';
  // A selection without a field in Claude (t2048): by colours /rewind reads as an empty field, and /model as the text "Moremodels" from the row "▸ More models".
  if (kindOf(s) === 'claude' && pickOpen(plain)) return 'на экране меню выбора';
  if (f) return `в поле ввода набран текст («${f.slice(0, 40)}»)`;
  // A menu with numbers "❯ 1. Yes" (a question about trusting the folder at launch, a question without a hook): fieldOfAnsi returns null for it, as for an unfamiliar screen, so we tell them apart by rows.
  // Only when there is no field: if the field is recognised, the bottom row with the marker is the field, and "> 1. …" above it is an old message of the conversation.
  if (f === null && MENU_ROW.test(plain.split(/\r?\n/).slice(-25).join('\n'))) return 'на экране меню выбора';
  // The field is empty by colours, but there is none in plain text: a menu without numbers (like fieldIsEmpty in limits/continue.js): Enter would choose an item.
  if (f === '' && fieldOf(plain) === null) return 'на экране меню выбора';
  return '';
}

/**
 * A live tab of the same agent opened by kermach agent open (t1760, TASK_MARK) or by a person through "+" (t1769, HAND_MARK): not the one that called (from), and not hidden. If there are several, the newest.
 */
async function taskTabOf(p: { id: string }, kind: string, from: string): Promise<any> {
  const live = (await taskTabs(p.id, from)).filter((s) => kindOf(s) === kind);
  return live.length ? live[live.length - 1] : null;
}

/** The live kermach agent open tabs in the project (TASK_MARK), except from and the hidden ones, by opening time. If there is no daemon link, empty. */
async function taskTabs(projectId: string, from: string): Promise<any[]> {
  const r = await daemon();
  if (!r.c) return [];
  try {
    return (await projectSessions(r.c, projectId)).filter(
      (s: any) =>
        s.meta && (s.meta[TASK_MARK] === '1' || s.meta[HAND_MARK] === '1') && !s.meta.hidden && s.sid !== from,
    );
  } catch {
    return [];
  }
}

/** For kermach agent list (t1760): the agent kind to the number of its newest kermach agent open tab. The agent sees whom a task will reach in an already open tab. */
export async function taskTabsOf(projectId: string, from: string) {
  const out: Record<string, string> = {};
  for (const s of await taskTabs(projectId, from)) out[kindOf(s)] = String(s.sid);
  return out;
}

/**
 * A task into an already open agent tab (t1760): wait until it is free, type the line and Enter. Typing into one tab goes in a queue.
 * The answer gone means the tab was closed while we waited: then a new one is opened.
 * @param s the daemon session
 */
async function taskToTab(
  p: { id: string; path: string },
  s: any,
  text: string,
  write: () => { rel: string; first: string; file: string },
): Promise<
  { session: any; how: string; seen: boolean; reused: true } | { error: string; code?: number } | { gone: true }
> {
  const sid = String(s.sid);
  const end = Date.now() + FREE_WAIT_MS;
  const prev = typingIn.get(sid) || Promise.resolve();
  const run = prev.then(async () => {
    // The time number could not be parsed, so we count the tab as young: an extra wait for a quiet screen is better than typing into an agent that is starting.
    if (!(Date.now() - Date.parse(s.createdAt) >= YOUNG_MS)) await quietOf(p.id, sid, end);
    let why = await busyOf(p.id, sid);
    while (why && why !== 'gone' && Date.now() < end) {
      await new Promise((ok) => setTimeout(ok, 1000));
      why = await busyOf(p.id, sid);
    }
    if (why === 'gone') return { gone: true as true };
    const title = titleOf(s);
    if (why)
      return {
        error: `вкладка ${sid} «${title}» занята: ${why}. Ждал ${FREE_WAIT_MS / 1000} с, задание не отправлено. Повторите позже или откройте новую вкладку: --new`,
        code: 5,
      };
    let tf: { rel: string; first: string; file: string } | null = null;
    const line = lineOf(text, () => {
      tf = write();
      return tf;
    });
    const y = await typeLine(p.id, sid, line);
    if ('error' in y) {
      // t1999: whether the line arrived is unknown, so we leave the task file: the agent may have already received a link to it.
      if (y.unsure)
        return {
          error: `задание во вкладку ${sid} «${title}», может быть, ушло: ${y.error}. Посмотрите вкладку, прежде чем слать его заново`,
        };
      if (tf) {
        try {
          fs.unlinkSync((tf as any).file);
        } catch {}
      }
      return { error: `задание во вкладку ${sid} «${title}» не ушло: ${y.error}` };
    }
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid });
    (ctx as Ctx).log(
      `kermach agent open: задание в уже открытую вкладку ${sid} (${kindOf(s)}), ${text.length} знаков${tf ? `, файлом ${(tf as any).rel}` : ''}`,
    );
    return {
      session: pick(s),
      how: `введено в уже открытую вкладку${tf ? ` (файлом ${(tf as any).rel})` : ''}`,
      seen: y.seen,
      reused: true as true,
    };
  });
  const tail = run.catch(() => {});
  typingIn.set(sid, tail);
  tail.then(() => {
    if (typingIn.get(sid) === tail) typingIn.delete(sid);
  });
  return run;
}

/**
 * An agent tab with a task (kermach agent open, t1611). Plugins do not take part: it works even with the Roadmap plugin turned off.
 * The permissions are as for a tab from the "+" menu: Claude follows the project setting and has no keys of its own.
 * If the agent takes a task at launch and the text fits, it is an argument; if longer than the limit or starting with "-", a file and a link; a foreign .cmd wrapper (cmd-unsafe) and prompt: false mean typing into the tab after the start.
 * t1760, only for kermach agent open (o.cli): the tab gets a mark (TASK_MARK); if this agent already has a marked tab open, the task is typed into it;
 * fresh (--new) always opens a new one. from is the tab that called: we do not write into ourselves. Without o.cli it is always a new tab without a mark, as before t1760.
 * @param id the catalogue agent
 */
export async function openAgentTask(
  p: { id: string; path: string; bypass?: boolean },
  id: string,
  text: string,
  o?: { cli?: boolean; fresh?: boolean; from?: string },
): Promise<{ session: any; how: string; seen?: boolean; reused?: boolean } | { error: string; code?: number }> {
  const entry = agents.CATALOG.find((a) => a.id === id);
  if (!entry) return { error: `агента ${id} нет в каталоге` };
  const kind = agents.kindOfAgent(entry);
  // Only kermach agent open (o.cli) takes the mark and the reuse of a tab. "Hand over the conversation" (history) and agents in copies (git/multi) wait for a new tab, and for them everything is as before.
  const cli = !!(o && o.cli);
  const reuse = cli && !(o && o.fresh);
  const base = { kind, ...(kind === 'claude' ? { followBypass: true } : {}) };
  const open = (more?: any) => openFromPlugin(p, { ...base, ...more }, { core: true, task: cli });
  let tf: { file: string; rel: string; first: string } | null = null;
  const write = () => {
    tf = tf || taskFile(p.path, text);
    return tf;
  };
  const fileHow = () => `файлом ${(tf as any).rel}`;
  let late = kind.startsWith('agent:') && agents.promptFlag(id) === false;
  // The choice "into an open tab or a new one" goes in a queue per project + agent pair (t1760): two tasks in a row without a pause would otherwise both find no tab and open two.
  // We release the queue as soon as a tab is chosen or opened and its typing has entered typingIn: the next task will find it and stand behind this typing.
  const key = `${p.id}|${kind}`;
  let free: () => void = (): void => {};
  if (reuse) {
    const prev = choosing.get(key) || Promise.resolve();
    const mine = new Promise((ok) => {
      free = () => ok(undefined);
    });
    const chain = prev.then(() => mine);
    choosing.set(key, chain);
    chain.then(() => {
      if (choosing.get(key) === chain) choosing.delete(key);
    });
    await prev;
  }
  let r;
  try {
    if (reuse) {
      const s = await taskTabOf(p, kind, String((o && o.from) || ''));
      if (s) {
        const sending = taskToTab(p, s, text, write);
        free();
        const sent = await sending;
        if (!('gone' in sent)) return sent;
        tf = null;
      }
    }
    if (!late) {
      r =
        text.length > 16000 || text.startsWith('-')
          ? await open({ prompt: write().first })
          : await open({ prompt: text });
      if (r && (r as any).code === 'cmd-unsafe' && !tf) r = await open({ prompt: write().first });
      if (r && (r as any).code === 'cmd-unsafe') late = true;
    }
    if (!late) {
      free();
      if (!r || 'error' in r) {
        if (tf) {
          try {
            fs.unlinkSync((tf as any).file);
          } catch {}
        }
        return r || { error: 'нет ответа' };
      }
      return { session: r.session, how: tf ? fileHow() : 'первым сообщением при запуске' };
    }
    const line = lineOf(text, write);
    r = await open();
    if (!r || 'error' in r) {
      if (tf) {
        try {
          fs.unlinkSync((tf as any).file);
        } catch {}
      }
      return r || { error: 'нет ответа' };
    }
    const sid = r.session.sid;
    // While we wait for a quiet screen, a second task for the same agent will find this tab by its mark: it will stand in the typing queue behind this one.
    const job = (async () => {
      await quietOf(p.id, sid);
      return typeLine(p.id, sid, line);
    })();
    const tail = job.catch(() => {});
    typingIn.set(sid, tail);
    tail.then(() => {
      if (typingIn.get(sid) === tail) typingIn.delete(sid);
    });
    free();
    const y = await job;
    if ('error' in y) {
      if (y.unsure)
        return {
          error: `вкладка ${sid} открыта, задание в неё, может быть, ушло: ${y.error}. Посмотрите вкладку, прежде чем слать его заново`,
        };
      return {
        error: `вкладка ${sid} открыта, но задание в неё не ушло: ${y.error}. Закройте её и откройте заново или напишите агенту задание сами`,
      };
    }
    return { session: r.session, how: `введено во вкладку после старта${tf ? ` (${fileHow()})` : ''}`, seen: y.seen };
  } catch (e) {
    return { error: `задание не записано в файл: ${(e as any).message || e}` };
  } finally {
    free();
  }
}

/**
 * Show a project's hidden tab (t1059, ctx.showTab): the daemon removes meta.hidden, and the window draws it by updated, term:changed
 * with the full screen history (a snapshot at attach). focus: false means the window does not switch to it.
 */
export async function showFromPlugin(
  p: { id: string; path: string },
  sid: string,
  o?: { focus?: boolean },
): Promise<{ ok: true } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
    if (!s) return { error: `у проекта нет терминала ${sid}` };
    if (s.meta && s.meta.hidden) await r.c.request('update', { sid, meta: { hidden: null } });
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  // The tabs file: without the mark, otherwise revive after a reboot would hide it again.
  const c = ctx as Ctx;
  const t = tabs.load(c.dataDir, p.id, c.log).tabs.find((x) => x.sid === sid);
  if (t && t.hidden) tabs.replace(c.dataDir, p.id, sid, { ...t, hidden: undefined }, c.log);
  c.log(`показал скрытую вкладку ${sid} в ${p.path}`);
  if (!o || o.focus !== false) {
    const w = projectWindow.windowFor(p.id);
    if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:show', { sid });
  }
  return { ok: true };
}

/**
 * Hide a shown project tab again (d307, ctx.hideTab, the "Hide in background" item of the tab menu): the daemon sets meta.hidden,
 * the tabs file gets hidden, and the window removes it from the strip by term:hide and unsubscribes from the output. The terminal keeps working, and "in background: N" shows it.
 */
export async function hideFromPlugin(
  p: { id: string; path: string },
  sid: string,
): Promise<{ ok: true } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
    if (!s) return { error: `у проекта нет терминала ${sid}` };
    if (!(s.meta && s.meta.hidden)) await r.c.request('update', { sid, meta: { hidden: true } });
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
  const c = ctx as Ctx;
  const t = tabs.load(c.dataDir, p.id, c.log).tabs.find((x) => x.sid === sid);
  if (t && !t.hidden) tabs.replace(c.dataDir, p.id, sid, { ...t, hidden: '1' }, c.log);
  // The window does not write output to a hidden tab, so we remove the subscription, otherwise it would pile up in a window without a tab. Showing means a new attach with a snapshot.
  const w = projectWindow.windowFor(p.id);
  if (w && !w.isDestroyed()) {
    const m = subs.get(w.webContents.id);
    const off = m && m.get(sid);
    if (m) m.delete(sid);
    try {
      off && off();
    } catch {}
    ipc.emit(w.webContents, 'term:hide', { sid });
  }
  c.log(`спрятал вкладку ${sid} в ${p.path}`);
  return { ok: true };
}

/** Disconnect a window from all its terminals. */
function detachAll(wcId: number) {
  const m = subs.get(wcId);
  if (!m) return;
  for (const off of m.values()) {
    try {
      off();
    } catch {}
  }
  subs.delete(wcId);
  for (const [k, h] of [...early]) {
    if (!k.startsWith(`${wcId} `)) continue;
    early.delete(k);
    for (const d of h.q) if (typeof d !== 'string') d.done(false);
  }
}

/** The window's keystrokes go to the terminal. */
function writeIn(c: DaemonClient, sid: string, data: any) {
  c.send('write', { sid, data });
  // Enter, Ctrl+C, Ctrl+D: an agent could have started or exited in the terminal (t406). If it is not a terminal, agents skips it itself.
  if (typeof data === 'string' && /[\r\x03\x04]/.test(data)) agents.pokeShell(sid);
}

/**
 * Connect a window to a terminal; the output goes to the window as the term:data { sid, data } event.
 */
async function attachTo(c: DaemonClient, wc: import('electron').WebContents, sid: string, cols: number, rows: number) {
  let m = subs.get(wc.id);
  if (!m) {
    m = new Map();
    subs.set(wc.id, m);
    const wcId = wc.id;
    wc.once('destroyed', () => detachAll(wcId));
  }
  // The same window connects to the same terminal again (the page was reloaded): the old disconnection comes first.
  // The daemon keeps one subscription per link: a detach after the new attach would remove the new one too, so the order stays the same.
  // While the daemon answers, a stub stands in place of the subscription (t471): the paste and keystrokes of the previous attach get through instead of "not connected".
  const old = m.get(sid);
  if (old) {
    try {
      old();
    } catch {}
  }
  const wait = () => {};
  m.set(sid, wait);
  // The line "a new conversation started" (t165) comes before the screen snapshot, so it is above Claude's output. Its colour is like the window's messages (terminal.js, notice).
  const line = fresh.get(sid);
  if (line) ipc.emit(wc, 'term:data', { sid, data: `\x1b[38;2;141;145;165m[${line}]\x1b[0m\r\n` });
  let sub;
  try {
    sub = await c.attach(sid, { cols, rows }, (data) => {
      if (!wc.isDestroyed()) ipc.emit(wc, 'term:data', { sid, data });
    });
  } catch (err) {
    if (m.get(sid) === wait) m.delete(sid);
    throw err;
  }
  if (wc.isDestroyed()) {
    sub.detach();
    throw new Error('окно закрыто');
  }
  m.set(sid, sub.detach);
}

/**
 * The reason from daemon.log for the line "the daemon did not start" (t1456): the last "crashed: …" line in the journal tail (not older than 5 minutes), whole
 * (daemon/next/main.ts, startFail and the uncaughtException handler), and the journal path. With no words: the line goes into {err} of the translation term.daemonFail.
 */
function daemonCause() {
  const file = path.join(require('../daemon/protocol').DATA_DIR, 'logs', 'daemon.log');
  let why = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const st = fs.fstatSync(fd);
      const size = Date.now() - st.mtimeMs < 5 * 60000 ? st.size : 0;
      const buf = Buffer.alloc(Math.min(size, 8192));
      fs.readSync(fd, buf, 0, buf.length, size - buf.length);
      // The last "crashed:" in the tail and not the last line: more could have been appended to the journal after it (t1459). The whole line,
      // since in "the node-pty module did not load - …" the module name stands before the dash.
      const lines = buf.toString('utf8').trim().split('\n');
      for (let i = lines.length - 1; i >= 0 && !why; i--) {
        const at = lines[i]!.indexOf('] упал: ');
        if (at >= 0) why = lines[i]!.slice(at + 8);
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {}
  return `${why ? ` — ${why.trim()}` : ''}\n${file}`;
}

/**
 * The daemon for a call from a window: an error is a string, and the window will show it.
 * After a link break a request to the old client would never get an answer, hence the client check.
 * If there is no link, the window asks for the daemon again (link.ensure): find a live one or raise a new one (t125).
 */
async function daemon(): Promise<{ c: DaemonClient; error?: undefined } | { error: string; c?: undefined }> {
  if (client) return { c: client };
  const c = ctx as Ctx;
  try {
    await c.daemon.catch((err) => {
      if (!c.link) throw err;
    });
    if (!client && c.link) await c.link.ensure();
  } catch (err) {
    return {
      error: i18n.t('term.daemonFail', 'Демон терминалов не запустился: {err}', { err: `${err}${daemonCause()}` }),
    };
  }
  return client
    ? { c: client }
    : { error: i18n.t('term.daemonLost', 'связь с демоном терминалов потеряна — перезапустите окно') };
}

/**
 * The whole output of a project terminal (t256, ctx.readTab of a plugin's main part): the daemon's read command.
 * Only this project's terminal: a plugin of one project does not read the tabs of another.
 * If the daemon did not answer within ANSWER_MS, { error } (t1999): a read has no consequences, and the plugin will ask again.
 */
export async function readTab(
  projectId: string,
  sid: string,
  format?: 'text' | 'ansi',
): Promise<{ text: string } | { error: string }> {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    if (!(await projectSessions(r.c, projectId, ANSWER_MS)).some((x: any) => x.sid === sid))
      return { error: `у проекта нет терминала ${sid}` };
    const res = await r.c.request('read', { sid, format: format === 'ansi' ? 'ansi' : 'text' }, undefined, ANSWER_MS);
    return { text: String(res.text || '') };
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
}

/**
 * Write exactly these bytes into a project tab (t276, ctx.writeTab of a plugin's main part): the daemon's write command. Enter is '\r' in data.
 * Only a live terminal of this project, like readTab. A write into an agent's tab is input on the person's behalf.
 * The daemon's answer deadline (t1999): if it did not answer list, the write was not sent. If it did not answer write, it is unknown whether it arrived: the bytes may have gone into the tab.
 * Then { error, unsure: true }, and the write does not repeat itself, otherwise the agent would get the line twice.
 */
export async function writeTab(
  projectId: string,
  sid: string,
  data: any,
): Promise<{ ok: true } | { error: string; unsure?: true }> {
  if (typeof data !== 'string' || !data || data.length > 65536) return { error: 'data: строка от 1 до 65536 знаков' };
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    if (!(await projectSessions(r.c, projectId, ANSWER_MS)).some((x: any) => x.sid === sid))
      return { error: `у проекта нет терминала ${sid}` };
  } catch (err) {
    const e = err as any;
    return {
      error:
        e && e.code === 'timeout' ? `${e.message} — запись во вкладку не отправлена` : String((e && e.message) || err),
    };
  }
  try {
    await r.c.request('write', { sid, data }, undefined, ANSWER_MS);
    return { ok: true };
  } catch (err) {
    const e = err as any;
    if (e && e.code === 'timeout')
      return { error: `${e.message} — неизвестно, дошла ли запись во вкладку; сама она не повторяется`, unsure: true };
    return { error: String((e && e.message) || err) };
  }
}

/**
 * A project's live tabs for a plugin's main part (t276, ctx.terminals): the same as the window receives about a terminal (pick).
 * waiting (t582) means the old sids of tabs that revive will still restart: if revive is running, it is its queue; if the window has not yet asked for the list, the tabs from the file without a live terminal;
 * otherwise empty. A failed start leaves the queue (revive, finally), and the tab is closed for the plugin.
 * If the daemon did not answer within ANSWER_MS, { error } (t1999): the Roadmap reconciliation does not stall, and the next call will ask again.
 */
export async function projectTabs(projectId: string) {
  const r = await daemon();
  if (!r.c) return { error: r.error || 'нет связи с демоном' };
  try {
    const live = await projectSessions(r.c, projectId, ANSWER_MS);
    const left = reviveLeft.get(projectId);
    const w = projectWindow.windowFor(projectId);
    let waiting = left ? [...left] : [];
    if (!left && w && !w.isDestroyed() && !reviveBegun.has(w.webContents.id)) {
      const c = ctx as Ctx;
      const sids = new Set(live.map((s: any) => s.sid));
      waiting = tabs
        .load(c.dataDir, projectId, c.log)
        .tabs.filter((t) => !sids.has(t.sid))
        .map((t) => t.sid);
      if (waiting.length) armFirstList(w.webContents, projectId);
    }
    return { tabs: live.map(pick), waiting };
  } catch (err) {
    return { error: String((err as any).message || err) };
  }
}

/** The subscriptions to a state change (t276, ctx.onState): the project number and the handler. */
const stateSubs: Set<{ projectId: string; cb: (m: any) => void }> = new Set();

/** The countdown of the window's first-list deadline (t592), one per window. */
function armFirstList(wc: Electron.WebContents, projectId: string) {
  const id = wc.id;
  if (firstListTimers.has(id)) return;
  firstListTimers.add(id);
  const t = setTimeout(() => {
    firstListTimers.delete(id);
    if (wc.isDestroyed() || reviveBegun.has(id)) return;
    beginRevive(wc);
    if (ctx)
      ctx.log(
        `окно проекта ${projectId} не попросило список вкладок за ${FIRST_LIST_MS} мс — вкладки без терминала для плагинов закрыты`,
      );
    // A plugin reconciles statuses by onState: without an event the card would hang "in progress" until the next state change.
    const ev = { sid: '', state: '', by: 'first-list', at: Date.now() };
    for (const sub of [...stateSubs]) {
      if (sub.projectId !== projectId) continue;
      try {
        sub.cb(ev);
      } catch (e) {
        if (ctx) ctx.log(`срок первого списка: ошибка у подписчика: ${e instanceof Error ? e.stack : e}`);
      }
    }
  }, FIRST_LIST_MS);
  wc.once('destroyed', () => {
    clearTimeout(t);
    firstListTimers.delete(id);
  });
}
/** Subscribe to a state change of a project's tabs; the answer is the unsubscribe. */
export function onState(projectId: string, cb: (m: { sid: string; state: string; by: string; at: number }) => void) {
  const sub = { projectId, cb };
  stateSubs.add(sub);
  return () => {
    stateSubs.delete(sub);
  };
}

/** The handlers, once per process. */
export function register(c: Ctx) {
  if (ctx) return;
  ctx = c;
  const log = c.log;
  const since = () => (c.t0 ? `; от запуска ${Date.now() - c.t0} мс` : '');

  // The event handlers go per client: the first one and the new one after a link break (t125).
  const wire = (d: DaemonClient) => {
    const again = !!lost;
    client = d;
    // The window's tabs are updated by the daemon's events: a new terminal, a name or colour change, an exit.
    const changed = (m: any) => {
      const w = windowOfSession(m.session);
      if (w) ipc.emit(w.webContents, 'term:changed');
    };
    d.on('created', changed);
    d.on('updated', changed);
    // The hidden tabs (t1059) by number come from created/updated and one list at connection: the state event without a window watching
    // does not need a list request every time (t1085).
    const hiddenS: Map<string, any> = new Map();
    const noteHidden = (s: any) => {
      if (!s || !s.sid) return;
      if (s.meta && s.meta.hidden) hiddenS.set(s.sid, s);
      else hiddenS.delete(s.sid);
    };
    d.on('created', (m: any) => noteHidden(m.session));
    d.on('updated', (m: any) => noteHidden(m.session));
    d.request('list').then(
      (r: any) => {
        for (const s of r.sessions || []) if (!hiddenS.has(s.sid)) noteHidden(s);
      },
      () => {},
    );
    // The sleep threshold of Claude tabs from Settings (t1771) goes to every new client: after a restart the daemon knows only the default.
    sendSleep(d);
    // The agent changed the conversation (/clear) or Codex sent its first number (SessionStart, t777), and the daemon sent a new meta.claudeSessionId
    // or meta.codexSessionId. It goes to the tabs file at once, even without a window: otherwise after a machine reboot the tab would start
    // with the old conversation, and a Codex whose window was closed before SessionStart would start with a new one (t793).
    d.on('updated', (m: any) => {
      const s = m.session;
      const kind = s && kindOf(s);
      if (kind !== 'claude' && kind !== 'codex') return;
      const field = kind === 'claude' ? 'claudeSessionId' : 'codexSessionId';
      const id = s.meta && s.meta[field];
      if (!id || !s.project) return;
      const pid = projects.projectId(s.project);
      const t = tabs.load(c.dataDir, pid, log).tabs.find((x) => x.sid === s.sid);
      if (!t || (t as any)[field] === id) return;
      tabs.patch(c.dataDir, pid, s.sid, { [field]: id } as any, log);
      log(
        `вкладка ${s.sid} в ${s.project}: разговор ${kind === 'claude' ? 'Claude' : 'Codex'} ${(t as any)[field] || 'нет'} → ${id}`,
      );
    });
    // The agent's state changed, so the window rereads the list, as on a name change. The Projects window does not listen to this event yet (t31).
    d.on('state', (m: any) => {
      const ws = [...watchersOf(m.sid)];
      for (const { wc } of ws) ipc.emit(wc, 'term:changed');
      // The window does not look at a hidden tab (t1059), but the "in background" list shows its state (t1061): for the project window too.
      const hs = ws.length ? null : hiddenS.get(m.sid);
      const w = hs ? windowOfSession(hs) : null;
      if (w) ipc.emit(w.webContents, 'term:changed');
      // The plugin subscribers (t276): the terminal's project comes from the daemon's list, and the event has only the number. One request per event, not per subscriber.
      if (!stateSubs.size) return;
      d.request('list').then(
        (r: any) => {
          const s = (r.sessions || []).find((x: any) => x.sid === m.sid);
          if (!s || !s.project) return;
          const pid = projects.projectId(s.project);
          const ev = { sid: m.sid, state: String(m.state || ''), by: String(m.by || ''), at: m.at };
          for (const sub of [...stateSubs]) {
            if (sub.projectId !== pid) continue;
            try {
              sub.cb(ev);
            } catch (e) {
              log(`состояние ${m.sid}: ошибка у подписчика: ${e instanceof Error ? e.stack : e}`);
            }
          }
        },
        () => {},
      );
    });
    d.on('exit', (m: any) => {
      // An old daemon does not send state in exit, so the tab is simply finished.
      if (m.state === 'error') exits.set(m.sid, 'error');
      else exits.delete(m.sid);
      // The window does not look at a hidden tab (t1059), and without this "in background: N" would count it even after the exit (t1724), like state above.
      const hs = hiddenS.get(m.sid);
      hiddenS.delete(m.sid);
      const hw = hs && ![...watchersOf(m.sid)].length ? windowOfSession(hs) : null;
      if (hw) ipc.emit(hw.webContents, 'term:changed');
      mcpRelease(m.sid);
      for (const { wc, m: table } of [...watchersOf(m.sid)]) {
        const off = table.get(m.sid);
        table.delete(m.sid);
        try {
          off && off();
        } catch {}
        ipc.emit(wc, 'term:exit', { sid: m.sid, code: m.code, state: m.state === 'error' ? 'error' : 'exited' });
        ipc.emit(wc, 'term:changed');
      }
    });
    d.on('close', () => {
      if (client !== d) return;
      client = null;
      lost = true;
      subs.clear();
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:lost');
    });
    // The link returned: the open project windows reread the tab list.
    if (again)
      for (const wc of webContents.getAllWebContents())
        if (!wc.isDestroyed() && projectWindow.projectOf(wc)) ipc.emit(wc, 'term:changed');
  };
  // An agent started by hand in a terminal (t406): if it was recognised or lost, the windows of these tabs reread the list.
  agents.watchShells({
    sessions: async () => (client ? (await client.request('list')).sessions : []),
    log,
    onQuit: (fn: () => void) => app.on('will-quit', fn),
  });
  agents.onRunning((sids) => {
    const seen = new Set();
    for (const sid of sids)
      for (const { wc } of [...watchersOf(sid)])
        if (!seen.has(wc.id)) {
          seen.add(wc.id);
          ipc.emit(wc, 'term:changed');
        }
    // To the daemon, who was started by hand (t1858, d399): it uses it to set the state from the title. An old daemon does not know the command, so one journal line.
    const d = client;
    if (!d || runsRefused === d) return;
    for (const sid of sids) {
      const kind = agents.runningIn(sid);
      d.request('runs', { sid, runs: kind }).catch((err: any) => {
        const msg = String((err && err.message) || err);
        // The tab closed between the poll and the request: this is not a daemon refusal.
        if (/нет терминала/.test(msg) || runsRefused === d) return;
        runsRefused = d;
        log(
          `агент в терминале демону не передан: ${msg} — состояние у такой вкладки появится после перезапуска демона`,
        );
      });
    }
  });
  /** The daemon client that refused the runs command (t1858): an old daemon, so we send no more. */
  let runsRefused: any = null;
  /** The link has already broken once: the next client is new. */
  let lost = false;
  if (c.link) c.link.onClient(wire);
  else c.daemon.then(wire, () => {});
  /** The sleep threshold the daemon has already accepted (t1771): a change of other settings sends no request. */
  let sleepSent = -1;
  /** The daemon client that refused the sleep command (t1836): an old daemon, so we send it no more requests, and Settings says "after a restart". */
  let sleepRefused: any = null;
  /** The sleep threshold from Settings goes to the daemon with a sleep request. An old daemon does not know the command, so one journal line, and the tabs work with its threshold. */
  function sendSleep(d: any) {
    if (sleepRefused === d) return;
    const min = require('./settings').get().sleepMin;
    d.request('sleep', { min }).then(
      (r: any) => {
        sleepSent = min;
        if (sleepRefused !== d) sleepRefused = null;
        if (r && r.env)
          log(
            `порог сна вкладок Claude: в «Настройках» ${min} мин, а у демона переменная KERMACH_SLEEP_MIN — действует ${r.min} мин`,
          );
      },
      (err: any) => {
        if (sleepRefused === d) return;
        sleepRefused = d;
        log(
          `порог сна вкладок Claude демону не передан: ${(err && err.message) || err} — заработает после перезапуска демона`,
        );
      },
    );
  }
  require('./settings').onChange((s: any) => {
    if (client && s.sleepMin !== sleepSent) sendSleep(client);
  });
  // Settings, General (t1836): whether the daemon accepted the sleep threshold. refused means the current daemon does not know the command.
  serveTerminals('term:sleepState', (e) => {
    if (!sender.allowed(e, 'term:sleepState')) return sender.refused();
    return { refused: !!client && sleepRefused === client };
  });

  // The window's tab list. open is the first call at window opening: tabs without a live terminal are started again.
  // Only at opening: otherwise a Claude that was exited in an open window would be started again at once.
  serveTerminals('term:list', async (e, o) => {
    if (!sender.allowed(e, 'term:list')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The window's first list failed and the window does not repeat it (project-page.js, first.error): there will be no revive in this window, and the tabs are closed for plugins (t582).
    const r = await daemon();
    if (!r.c) {
      if (o && o.open) beginRevive(e.sender);
      return r;
    }
    try {
      let job = reviving.get(p.id);
      if (!job && o && o.open) {
        // The "waiting to start" list comes before the answer to the window, so that the very first list already shows them as "connecting".
        const liveNow = new Set((await projectSessions(r.c, p.id)).map((x: any) => x.sid));
        reviveLeft.set(
          p.id,
          new Set(
            tabs
              .load(c.dataDir, p.id, log)
              .tabs.filter((t) => !liveNow.has(t.sid))
              .map((t) => t.sid),
          ),
        );
        job = revive(c, r.c, p, Number(o.cols) || 80, Number(o.rows) || 24)
          .catch((err) => {
            log(`запуск вкладок заново в ${p.path}: ${err}`);
          })
          .finally(() => {
            reviving.delete(p.id);
            reviveLeft.delete(p.id);
          });
        reviving.set(p.id, job);
      }
      // In the same tick as the reviveLeft queue: projectTabs does not see a gap "the window began, there is no queue" (t582).
      if (o && o.open) beginRevive(e.sender);
      // We do not wait (t192): the window receives the list at once, tabs without a terminal show "connecting"; each started one sends term:changed.
      const live = (await projectSessions(r.c, p.id)).filter((x: any) => !abandoned.has(x.sid));
      const bySid = new Map(live.map((s: any) => [s.sid, s]));
      // The order comes from the tabs file; the file appends terminals that are not in it to the end. The finished ones come with data from the file.
      const order = tabs.arrange(c.dataDir, p.id, live.map(entryOf), log);
      const saved = new Map(tabs.load(c.dataDir, p.id, log).tabs.map((t) => [t.sid, t]));
      const left = reviveLeft.get(p.id);
      const savedPick = (sid: string) => {
        const t = saved.get(sid) as import('./tabs').TabEntry;
        return left && left.has(sid) ? pickConnecting(t, p.path) : pickSaved(t, p.path);
      };
      agents.pokeShells();
      return { sessions: order.map((x) => (x.live ? pickLive(bySid.get(x.sid)) : savedPick(x.sid))) };
    } catch (err) {
      if (o && o.open) beginRevive(e.sender);
      return { error: String(err) };
    }
  });

  // A new tab: a terminal at the daemon and an immediate connection of the window to it. opts come from a plugin (host.openTab, t253) or { agent } of a Claude agent item.
  // The "+" menu and the empty window's buttons add human: true, and the item "Claude without permission questions" adds bypass: true too (t851); host.openTab does not let these fields through.
  // The code of the page's plugins runs in the same window (sender.js), so there is no full boundary here: even now it can write a command into a terminal (term:write).
  serveTerminals('term:create', async (e, { kind, cols, rows, opts }) => {
    if (!sender.allowed(e, 'term:create')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const plain = !!opts && typeof opts === 'object' && !Array.isArray(opts);
    const { human, bypass, ...rest } = plain ? opts : ({} as any);
    return openTab(
      p,
      kind,
      plain ? (Object.keys(rest).length ? rest : undefined) : opts,
      cols,
      rows,
      e.sender,
      human === true ? { bypass: bypass === true } : null,
      false,
      human === true ? { [HAND_MARK]: '1' } : undefined,
    );
  });

  /** The window's queue to a terminal (t446): it exists while attach waits for an answer or the accumulated input is still being sent. */
  const queueOf = (wcId: number, sid: string) => early.get(`${wcId} ${sid}`) || null;

  /** Put into the queue before the connection; beyond EARLY_MAX it is not put, with one line in main.log. */
  function pushEarly(h: any, sid: string, item: any, size: number) {
    if (h.len + size > EARLY_MAX) {
      if (!h.over) log(`ввод до подключения к терминалу ${sid}: больше ${EARLY_MAX} знаков, лишнее выброшено`);
      h.over = true;
      return false;
    }
    h.q.push(item);
    h.len += size;
    return true;
  }

  /**
   * Connected: the queue goes to the terminal in order. A paste checks the agent in its turn (await), and the keystrokes behind it wait, so the queue is not overtaken.
   * Then the last size. A new attach of the same window is still waiting (t210), and the queue and size remain for it.
   * It writes into the link of the last successful attach (h.to). If the link broke while a paste waited for the check (the Codex review), it does not write further:
   * an attach through the new link has already answered, so h.to is new and we write into it; if it is still waiting, the queue is its; if nobody waits, a drop, like typing without a subscription.
   */
  async function drain(key: string, h: any, wc: import('electron').WebContents, sid: string) {
    h.busy = true;
    let keys = 0,
      pastes = 0;
    while (h.q.length && early.get(key) === h && client === h.to) {
      const d = h.q.shift();
      h.len -= typeof d === 'string' ? d.length : String(d.text).length;
      if (typeof d === 'string') {
        writeIn(h.to, sid, d);
        keys++;
        continue;
      }
      // Only the pastes that reached the terminal go into the "handed over" line (t459): one that did not pass the agent check is not handed over.
      const sent = await pasteIn(wc, sid, d.text, d.mode).catch(() => false);
      if (sent) pastes++;
      d.done(sent);
    }
    h.busy = false;
    if (early.get(key) !== h) return;
    const size = !h.n && client === h.to && h.size && subs.get(wc.id)?.has(sid) ? h.size : null;
    if (keys || pastes || size)
      log(
        `ввод до подключения отдан терминалу ${sid}: нажатий ${keys}, вставок ${pastes}${size ? `, размер ${size.cols}×${size.rows}` : ''}`,
      );
    if (client !== h.to) {
      if (!h.n) dropEarly(key, h, sid, 'связь с демоном оборвалась, пока ввод уходил');
      return;
    }
    if (h.n) return;
    early.delete(key);
    if (size) h.to.send('resize', { sid, cols: size.cols, rows: size.rows });
    h.size = null;
  }

  /** Not connected: the queue and size go nowhere, and the pastes get false. */
  function dropEarly(key: string, h: any, sid: string, why: string) {
    if (early.get(key) === h) early.delete(key);
    const q = h.q,
      len = h.len;
    h.q = [];
    h.len = 0;
    h.size = null;
    for (const d of q) if (typeof d !== 'string') d.done(false);
    if (q.length) log(`ввод до подключения к терминалу ${sid} выброшен, знаков: ${len} — ${why}`);
  }

  // First all control characters are struck out (ESC, CR, C1): the page could have closed the brackets and "pressed" Enter.
  // A plain terminal (t406, an edit after Codex): the agent is checked against a fresh process table at the moment of the paste, and if it exited while the snapshot was being fixed,
  // we do not write; and the line breaks become spaces: PowerShell executes lines from inside the paste brackets, and Enter must be pressed by the person.
  /** A paste from a page into a connected terminal. */
  async function pasteIn(wc: import('electron').WebContents, sid: string, text: any, mode: any) {
    if (!client) return false;
    let s = null;
    try {
      s = ((await client.request('list')).sessions || []).find((x: any) => x.sid === sid);
    } catch {}
    if (!s || s.alive === false) return false;
    const shell = agents.isShell(s);
    if (shell) {
      const k = await agents.agentNow(s);
      if (!agents.takesPics(k)) {
        log(`вставка в терминал ${sid} не сделана: агента в нём уже нет`);
        return false;
      }
    } else if (!agents.takesPics(kindOf(s))) return false;
    const clean = String(text).replace(
      mode === 'path' ? /[\x00-\x1f\x7f-\x9f]/g : /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
      '',
    );
    const body = shell ? clean.replace(/[\t\n]/g, ' ') : clean.replace(/\n/g, '\r');
    if (!client || !subs.get(wc.id)?.has(sid)) return false;
    client.send('write', { sid, data: `\x1b[200~${body}\x1b[201~` });
    return true;
  }

  // The connection to a project's live terminal happens at window opening and for terminals opened not from this window.
  serveTerminals('term:attach', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:attach')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The typing queue is set before the first await: keystrokes come right after the attach request (t446).
    const wcId = e.sender.id;
    const key = `${wcId} ${sid}`;
    const h = early.get(key) || { q: [], n: 0, len: 0, over: false, busy: false, size: null, to: null };
    h.n++;
    early.set(key, h);
    /**
     * The attach answer came: the queue goes to the terminal (to) or nowhere with a reason. A new attach of the same window is still waiting (t210), and the queue is its.
     * If the last one failed but an earlier attach had already connected the window and its subscription is alive (t446b), the queue goes to that one and not nowhere.
     */
    const release = (to: any, why: string) => {
      if (early.get(key) !== h) return;
      if (--h.n > 0 && !to) return;
      if (to) {
        h.to = to;
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      if (h.to && client === h.to && subs.get(wcId)?.has(sid)) {
        if (!h.busy) drain(key, h, e.sender, sid);
        return;
      }
      dropEarly(key, h, sid, why);
    };
    const r = await daemon();
    if (!r.c) {
      release(null, r.error);
      return r;
    }
    try {
      const s = (await projectSessions(r.c, p.id)).find((x: any) => x.sid === sid);
      if (!s) {
        release(null, `у проекта нет терминала ${sid}`);
        return { error: `у проекта нет терминала ${sid}` };
      }
      await attachTo(r.c, e.sender, sid, cols, rows);
      log(
        `подключился к живому ${lookOf(kindOf(s)).title} в ${p.path}: терминал ${sid}, pid ${s.pid}${s.meta && s.meta.claudeSessionId ? `, разговор ${s.meta.claudeSessionId}` : ''}${since()}`,
      );
      // No IPC call gets in between the daemon's answer and this line (the continuation of await is a microtask): the queue goes out before new keystrokes.
      release(client === r.c ? r.c : null, 'связь с демоном сменилась');
      return { ok: true };
    } catch (err) {
      const msg = String((err as any).message || err);
      release(null, msg);
      return { error: msg };
    }
  });

  /** A project's live terminal at the daemon; null if there is no daemon or the terminal finished. */
  async function liveOf(r: any, id: string, sid: string) {
    if (!r.c) return null;
    try {
      return (await projectSessions(r.c, id)).find((x: any) => x.sid === sid) || null;
    } catch {
      return null;
    }
  }

  // "Colour and icon", "Rename". For a live terminal the daemon is the main source: otherwise at the next window opening
  // the tabs file would be rewritten with the old name from the daemon (tabs.arrange). For a finished one, only the file.
  serveTerminals('term:update', async (e, { sid, fields }) => {
    if (!sender.allowed(e, 'term:update')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const f = projects.checkLook(fields, ['title', 'color', 'icon']);
    if (!f.fields) return f;
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      try {
        await (r.c as any).request('update', { sid, ...f.fields });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
    }
    // The daemon sets the manual-name flag itself (titleManual in daemon/next/core/line.ts); for a finished tab, here.
    const inFile = tabs.patch(
      c.dataDir,
      p.id,
      sid,
      'title' in f.fields ? { ...f.fields, titleManual: '1' } : f.fields,
      log,
    );
    if (!live && !inFile) return { error: `у проекта нет вкладки ${sid}` };
    log(`вкладка ${sid} в ${p.path}${live ? '' : ' (завершённая)'}: ${JSON.stringify(f.fields)}`);
    return { ok: true, fields: f.fields };
  });

  // The window opened the tab on screen (t1470): the daemon clears its "not looked at" mark. There is no answer, as the window does not wait; if there is no daemon or tab, nothing.
  serveTerminals('term:seen', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:seen') || !projectWindow.projectOf(e.sender)) return;
    const r = await daemon();
    if (r.c) (r.c as any).request('seen', { sid: String(sid || '') }).catch(() => {});
  });

  // "Show" in the "in background" list (t1061): a window's hidden tab goes the same way as a plugin's ctx.showTab.
  serveTerminals('term:unhide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:unhide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return showFromPlugin(p, String(sid || ''));
  });
  // "Hide in background" in the tab menu (d307): back to the "in background" list.
  serveTerminals('term:hide', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:hide')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    return hideFromPlugin(p, String(sid || ''));
  });
  // "Cache warm-up" in the Claude tab menu (t1795): the daemon sets or removes meta.warm, and the tabs file gets warm so that revive turns it on again.
  serveTerminals('term:warm', async (e, { sid, on }) => {
    if (!sender.allowed(e, 'term:warm')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    // t2029: also for a terminal with a claude started by hand (runs from the daemon). It can always be turned off: claude could have already exited.
    if (on && (!live.meta || (live.meta.kind !== 'claude' && live.runs !== 'claude')))
      return { error: 'прогрев кеша — только у вкладки Claude или терминала, где запущен claude' };
    try {
      await (r.c as any).request('update', { sid: id, meta: { warm: on ? '1' : null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, warm: on ? '1' : undefined }, log);
    log(`вкладка ${id} в ${p.path}: прогрев кеша ${on ? 'включён' : 'выключен'}`);
    return { ok: true };
  });

  /**
   * The Claude tab's own for the context window (t2081): a live one, Claude on a subscription, not a Roadmap card's tab.
   * @param r the daemon() answer
   */
  async function ctxTab(r: any, p: { id: string }, id: string): Promise<{ live: any } | { error: string }> {
    const live = await liveOf(r, p.id, id);
    if (!live) return { error: `у проекта нет живого терминала ${id}` };
    if (!live.meta || live.meta.kind !== 'claude')
      return { error: i18n.t('term.ctxOnlyClaude', 'окно контекста — только у вкладки Claude') };
    if (isCardExtra(live.meta.extra))
      return { error: i18n.t('term.ctxCard', 'у вкладки карты окно контекста задаёт «Роадмап»') };
    return { live };
  }
  // "Context window…" in the Claude tab menu (t2081): value is the number of tokens as a string (100 thousand to 1 million) or '' meaning "as for everyone".
  // The daemon keeps meta.ctxWin and the tabs file keeps ctxWin; claude gets the key at the tab's next launch (revive, "Restart now").
  serveTerminals('term:ctxWin', async (e, { sid, value }) => {
    if (!sender.allowed(e, 'term:ctxWin')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const v = value === '' ? '' : String(value);
    if (v && !ctxWinOk(v))
      return {
        error: i18n.t('term.ctxBad', 'окно контекста — целое число от {min} до {max} токенов', {
          min: CTX_MIN,
          max: CTX_MAX,
        }),
      };
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    try {
      await (r.c as any).request('update', { sid: id, meta: { ctxWin: v || null } });
    } catch (err) {
      return { error: String((err as any).message || err) };
    }
    const t = tabs.load(c.dataDir, p.id, log).tabs.find((x) => x.sid === id);
    if (t) tabs.replace(c.dataDir, p.id, id, { ...t, ctxWin: v || undefined }, log);
    const run = tab.live.meta && ctxWinOk(tab.live.meta.ctxRun) ? String(tab.live.meta.ctxRun) : '';
    log(
      `вкладка ${id} в ${p.path}: окно контекста ${v || 'как у всех'}${v === run ? '' : ', подействует после перезапуска вкладки'}`,
    );
    return { ok: true, ctxWin: v, ctxRun: run };
  });
  // The shared window from the Claude settings (t2081, "As for everyone (now N)"): autoCompactWindow in settings.json of the settings folder. Read only.
  serveTerminals('term:ctxDefault', (e) => {
    if (!sender.allowed(e, 'term:ctxDefault')) return sender.refused();
    try {
      const v = JSON.parse(fs.readFileSync(path.join(claudeHome(), 'settings.json'), 'utf8')).autoCompactWindow;
      return { value: typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' ? v : '' };
    } catch {
      return { value: '' };
    }
  });
  // "Restart now" (t2081): the Claude tab is closed and started again by the same path as at window opening (revive),
  // with the same conversation, name, place in the strip and the new context window. The terminal number changes, as for any restarted tab.
  serveTerminals('term:restart', async (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:restart')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    const id = String(sid || '');
    const r = await daemon();
    const tab = await ctxTab(r, p, id);
    if ('error' in tab) return tab;
    if (reviving.get(p.id))
      return { error: i18n.t('term.restartBusy', 'вкладки окна ещё запускаются — повторите через минуту') };
    if (!tabs.load(c.dataDir, p.id, log).tabs.some((x) => x.sid === id))
      return { error: `вкладки ${id} нет в файле вкладок` };
    const cl = r.c as any;
    // The queue goes before the terminal stops: the window's list at once gives the tab as "connecting" (pickConnecting) and not "finished",
    // and the window will replace it with the new tab in the same place (project-page.js, t192). reviving holds a second restart and the window opening.
    let release: (v?: any) => void = (): void => {};
    const job = new Promise<void>((res) => {
      release = res;
    });
    reviving.set(p.id, job);
    reviveLeft.set(p.id, new Set([id]));
    try {
      try {
        await cl.request('kill', { sid: id });
      } catch (err) {
        return { error: String((err as any).message || err) };
      }
      // The daemon keeps only live terminals in list: we wait until the terminal exits, otherwise revive would see the conversation as busy.
      for (let i = 0; i < 75 && (await projectSessions(cl, p.id)).some((x: any) => x.sid === id); i++)
        await new Promise((res) => setTimeout(res, 200));
      if ((await projectSessions(cl, p.id)).some((x: any) => x.sid === id))
        return { error: `терминал ${id} не вышел за 15 с` };
      log(`вкладка ${id} в ${p.path}: перезапуск по просьбе человека (окно контекста)`);
      await revive(c, cl, p, Number(cols) || 80, Number(rows) || 24).catch((err) => {
        log(`перезапуск вкладки ${id} в ${p.path}: ${err}`);
      });
      return notices.has(id) ? { error: notices.get(id) } : { ok: true };
    } finally {
      if (reviving.get(p.id) === job) reviving.delete(p.id);
      reviveLeft.delete(p.id);
      release();
      const w = projectWindow.windowFor(p.id);
      if (w && !w.isDestroyed()) ipc.emit(w.webContents, 'term:changed');
    }
  });

  // Tab order by mouse (t211): the window sends the terminal numbers in the new order, and the tabs file rearranges them.
  // The "Codex hook" line in Settings (t797): the Projects window too, and the window may have no project.
  serveTerminals('codexHook:status', (e) => (sender.allowed(e, 'codexHook:status') ? codexCheck : sender.refused()));
  serveTerminals('codexHook:recheck', async (e) => {
    if (!sender.allowed(e, 'codexHook:recheck')) return sender.refused();
    const r = await daemon();
    if (!r.c) return { error: r.error || 'нет связи с демоном' };
    if (!r.c.codexHookArgs.length) return { error: i18n.t('term.codexHookNone', 'демон запущен без хука Codex') };
    const found = findProgram('codex');
    if (!found || !codexDirect(found))
      return {
        error: i18n.t(
          'term.codexHookNoProgram',
          'Codex не найден или запускается своей обёрткой .cmd — хук не передаётся',
        ),
      };
    await codexHookArgs(r.c, os.homedir(), true);
    log(
      `хук Codex проверен снова из «Настроек»: ${codexCheck ? `${codexCheck.state}${codexCheck.why ? ` (${codexCheck.why})` : ''}` : 'итога нет'}`,
    );
    return codexCheck;
  });
  serveTerminals('term:reorder', (e, { sids }) => {
    if (!sender.allowed(e, 'term:reorder')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    if (!Array.isArray(sids) || sids.length > 500 || sids.some((x) => typeof x !== 'string'))
      return { error: 'порядок вкладок: ждал список номеров' };
    const changed = tabs.reorder(c.dataDir, p.id, sids, log);
    if (changed) log(`порядок вкладок в ${p.path}: ${sids.length}`);
    return { ok: true, changed };
  });

  // "Close terminal": a live one is stopped first and then removed from the tabs file.
  // The answer comes only after the exit: otherwise the tab list could see the terminal alive and append it to the file again.
  // The daemon removes a terminal from its list before it broadcasts the exit (daemon/next/Daemon.ts, the exit handler).
  serveTerminals('term:close', async (e, { sid }) => {
    if (!sender.allowed(e, 'term:close')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p) return { error: 'окно без проекта' };
    // The tab is still "connecting" (t192): we remove it from the launch queue before anything else.
    const waiting = reviveLeft.get(p.id);
    if (waiting) waiting.delete(sid);
    const r = await daemon();
    const live = await liveOf(r, p.id, sid);
    if (live) {
      const d = r.c as DaemonClient;
      let on: (m: any) => void = (): void => {};
      let timer: NodeJS.Timeout | undefined;
      const gone = new Promise((resolve) => {
        on = (m) => {
          if (m.sid === sid) resolve(true);
        };
        timer = setTimeout(() => resolve(false), 5000);
        d.on('exit', on);
      });
      try {
        await d.request('kill', { sid });
        if (!(await gone)) return { error: i18n.t('term.stopSlow', 'терминал не остановился за 5 секунд') };
      } catch (err) {
        return { error: String((err as any).message || err) };
      } finally {
        clearTimeout(timer);
        d.off('exit', on);
      }
    }
    tabs.remove(c.dataDir, p.id, sid, log);
    exits.delete(sid);
    notices.delete(sid);
    fresh.delete(sid);
    log(
      `закрыл вкладку ${sid} в ${p.path}${live ? `: остановил ${lookOf(kindOf(live)).title}, pid ${live.pid}${live.meta && live.meta.claudeSessionId ? `, разговор ${live.meta.claudeSessionId}` : ''}` : ' (завершённая)'}`,
    );
    return { ok: true };
  });

  // Keys and size go only to the terminals the window is connected to.
  // The window is still connecting to this terminal or giving out what accumulated (t446): the keystroke stands in the queue behind the previous ones.
  ipc.serveRaw('term:write', (e, { sid, data }) => {
    if (!sender.allowed(e, 'term:write')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      if (typeof data === 'string') pushEarly(h, sid, data, data.length);
      return;
    }
    if (client && subs.get(e.sender.id)?.has(sid)) writeIn(client, sid, data);
  });
  // A snapshot (t38) and an element description (t39) from a page go into the terminal of an agent that understands a picture by its path (pics in the catalogue, t416),
  // inside the paste brackets, and Enter is not pressed. During a connection (t446) they go into the same queue as keystrokes: the agent check and the write each in their turn.
  serveTerminals('term:paste', async (e, { sid, text, mode }) => {
    if (!sender.allowed(e, 'term:paste')) return false;
    const h = queueOf(e.sender.id, sid);
    if (h)
      return new Promise((done) => {
        if (!pushEarly(h, sid, { text, mode, done }, String(text).length)) done(false);
      });
    if (!client || !subs.get(e.sender.id)?.has(sid)) return false;
    return pasteIn(e.sender, sid, text, mode);
  });
  // The picture "[Image #N]" from a Claude tab's conversation (t1148): the conversation number is at the daemon, and the window knows only the sid.
  // If it is not Claude, there is no daemon, or there is no number, { missing: true }, and the window writes "picture not found".
  serveTerminals('term:image', async (e, { sid, n }) => {
    if (!sender.allowed(e, 'term:image')) return sender.refused();
    const p = projectWindow.projectOf(e.sender);
    if (!p || typeof sid !== 'string') return { missing: true };
    const s = await liveOf(await daemon(), p.id, sid);
    const id = s && s.meta && s.meta.claudeSessionId;
    return id ? claudeImages.imageOf(id, Number(n)) : { missing: true };
  });
  // The size during a connection (t446): only the last one accumulates, and it goes after the typing queue.
  ipc.serveRaw('term:resize', (e, { sid, cols, rows }) => {
    if (!sender.allowed(e, 'term:resize')) return;
    const h = queueOf(e.sender.id, sid);
    if (h) {
      h.size = { cols, rows };
      return;
    }
    if (client && subs.get(e.sender.id)?.has(sid)) client.send('resize', { sid, cols, rows });
  });
}

/** For internal use, for check t89: how many entries are in exits. */
export const exitsSize = () => exits.size;
/** For internal use, for check t117: how many entries are in notices. */
export const noticesSize = () => notices.size;

export { KINDS };
