// The launch spec of a tab (docs/main-design.md §2.3, Migration 04 part B): the command line, the meta and the
// environment of a tab from its kind, the plugin's parameters and the facts of the machine. Pure: everything it needs
// from the machine (the found programs, the files it reads and writes, the folder checks, a fresh UUID, the environment)
// comes in through the ports of LaunchPorts. The live ports are main/terminals/launch-live.ts, which also gives the
// bound functions the service calls; test/unit/launch-spec.test.mts gives fake ones.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { UUID_RE } from './conversations.ts';

/** A program to start: the file and the arguments before the tab's own (find-program.ts). */
export type Found = { file: string; pre: string[] };
/** A Claude agent the spec knows by name: its name and the permission mode from its file (agents.ts named). */
export type NamedAgentOf = { name: string; mode: string };

/** What the launch spec takes from the machine and from its neighbours. Each is read at the moment of the call. */
export interface LaunchPorts {
  // The machine.
  /** A program by name in PATH (find-program.ts findProgram), null if absent. */
  findProgram(name: string): Found | null;
  /** The reason text for a program that is not found (find-program.ts notFound). */
  notFound(names: string[]): string;
  /** The text of a file; throws if it cannot be read. */
  readText(file: string): string;
  /** Whether the path is a folder: true, false (it is something else), null (it cannot be read). */
  isDir(p: string): boolean | null;
  /** The real path (fs.realpathSync.native); throws if there is none. */
  realpath(p: string): string;
  /** Write the file through a temporary one beside it, making its folder; throws on failure. */
  writeAtomic(dir: string, file: string, text: string): void;
  /** Whether a project folder answers (dir-alive.ts ok): a dead network path would hold the windows. */
  dirAlive(p: string): boolean;
  /** The path of a copy of this project, in the spelling of the project; null if the folder is not one (worktree.ts copyAt). */
  copyAt(project: string, dir: unknown): string | null;
  /** A fresh conversation number. */
  randomUUID(): string;
  /** A variable of the program's environment (process.env). */
  env(name: string): string | undefined;
  /** process.platform. */
  platform(): string;
  /** process.execPath: the program's own binary. */
  execPath(): string;
  /** The person's home folder (os.homedir). */
  homedir(): string;
  // The neighbours.
  /** The Claude or Codex command with the hint about the kermach commands (codex-install.ts withHint). */
  withHint(kind: string, found: Found): Found;
  /** Codex without its npm .cmd wrapper (codex-install.ts codexDirect), null if it cannot be unwrapped. */
  codexDirect(found: Found): Found | null;
  /** ['--no-daemon'] if the installed Codex knows it (codex-install.ts codexNoDaemon). */
  codexNoDaemon(found: Found, resume: boolean): string[];
  /** The plugin's own arguments and the first message appended, past cmd.exe (cmd-shim.ts withExtra). */
  withExtra(
    how: { file: string; args: string[] },
    extra: string[],
    prompt?: string,
  ): { file: string; args: string[] } | { error: string; code?: string };
  /** The Claude settings folder (conversations.ts claudeHome). */
  claudeHome(): string;
  /** Whether the conversation is on disk (conversations.ts hasConversation). */
  hasConversation(id: string, kind: 'claude' | 'codex', env?: Record<string, string> | null): boolean;
  /** Where the Claude conversations are (conversations.ts conversationsDir). */
  conversationsDir(): string;
  /** Where the Codex conversations are (conversations.ts codexSessionsDir). */
  codexSessionsDir(env?: Record<string, string> | null): string;
  /** The named Claude agents of the project (agents.ts named). */
  namedAgents(projectPath: string): NamedAgentOf[];
  /** Whether a Claude agent name is well formed (agents.ts agentNameOk). */
  agentNameOk(name: unknown): boolean;
  /** How to start a system agent (agents.ts launchOf). */
  agentLaunch(id: string): { file: string; args: string[] } | { error: string };
  /** The flag before a system agent's first message; false if it takes none at launch (agents.ts promptFlag). */
  promptFlag(id: string): string | false;
  /** The title of a system agent of the catalogue (agents.ts extra), undefined if unknown. */
  agentTitle(id: string): string | undefined;
  /** Whether an API key is set (api-key.ts info().has). */
  apiKeySet(): boolean;
  /** The program's data folder, null while the terminals are not registered yet. */
  dataDir(): string | null;
  /** The path of daemon/credits-tab.js (paths TARGETS.creditsTab). */
  creditsTab(): string;
  /** The environment of a new project terminal (plugins/browser/cli.js envFor). */
  tabEnv(p: { id: string }, env: Record<string, string> | undefined): Record<string, string>;
  /** A text of the program in the person's language (i18n.ts t). */
  t(key: string, def: string, vars?: Record<string, unknown>): string;
}

/**
 * Whether the mode without permission questions is forbidden in the Claude settings (t851): the key permissions.disableBypassPermissionsMode: "disable".
 * Claude with such a ban does not reject the flag but silently works in the ordinary mode (probe disabled, spikes\t851-bypass\probe-claude.txt),
 * so the core looks and states the reason. The files are as for Claude: the system's managed settings, ~/.claude, and the project's .claude. Read only.
 * @param dir the project folder @returns the file with the ban, or ''
 */
function bypassOff(io: LaunchPorts, dir: string): string {
  const managed =
    io.platform() === 'win32'
      ? path.join(io.env('ProgramFiles') || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')
      : io.platform() === 'darwin'
        ? '/Library/Application Support/ClaudeCode/managed-settings.json'
        : '/etc/claude-code/managed-settings.json';
  const files = [
    managed,
    path.join(io.claudeHome(), 'settings.json'),
    path.join(dir, '.claude', 'settings.json'),
    path.join(dir, '.claude', 'settings.local.json'),
  ];
  for (const f of files) {
    try {
      const j = JSON.parse(io.readText(f));
      if (j && j.permissions && j.permissions.disableBypassPermissionsMode === 'disable') return f;
    } catch {}
  }
  return '';
}
/** The line in a tab and the refusal text: the mode is forbidden by the Claude settings. */
const bypassOffText = (io: LaunchPorts, file: string) =>
  io.t(
    'term.bypassOff',
    '“No permission prompts” mode is disabled by Claude settings: {file} (permissions.disableBypassPermissionsMode)',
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
  io: LaunchPorts,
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
    const found = io.findProgram('claude');
    if (!found)
      return { error: io.t('term.noClaude', 'Claude Code not found: {why}.', { why: io.notFound(['claude']) }) };
    // The hint is also given with --resume: Claude records the instructions at the conversation's first request and then takes the recorded ones (--system-prompt-snapshot).
    const p = io.withHint(kind, found);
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
    const sessionId = io.randomUUID();
    return {
      file: p.file,
      args: [...pre, '--session-id', sessionId, ...agArgs],
      meta: { kind, claudeSessionId: sessionId, ...agMeta },
    };
  }
  if (kind === 'codex') {
    const found = io.findProgram('codex');
    if (!found) return { error: io.t('term.noCodex', 'Codex not found: {why}.', { why: io.notFound(['codex']) }) };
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
    const direct = codexHook && codexHook.length ? io.codexDirect(found) : null;
    const p = direct || found;
    const hook = direct ? (codexHook as string[]) : [];
    // Continuation (t768): the resume subcommand comes first, its flags after it, and the number last; the plugin's own arguments and first message go after it
    // (codex resume [OPTIONS] [SESSION_ID] [PROMPT]). --no-daemon and -c come from the subcommand's own help (codex 0.162, probe spikes\t768-core).
    // --no-daemon only if the installed Codex knows it (t1759, codexNoDaemon): in an old version the tab crashed with code 2.
    if (resume)
      return {
        file: p.file,
        args: [...p.pre, 'resume', ...io.codexNoDaemon(found, true), ...notify, ...hook, resume],
        meta: { kind, codexSessionId: resume },
      };
    return { file: p.file, args: [...p.pre, ...io.codexNoDaemon(found, false), ...notify, ...hook], meta: { kind } };
  }
  // Claude Agent on API credits (t1357): in the terminal it is the daemon\credits-tab.js wrapper, which runs claude -p with the key through apiKeyHelper.
  // The program's own binary as node: under Electron without ELECTRON_RUN_AS_NODE the program window would open. The conversation number is as for Claude.
  if (kind === 'credits') {
    if (!io.apiKeySet()) return { error: io.t('term.noApiKey', 'No API key: Settings → API credits.') };
    const dataDir = io.dataDir() ?? '';
    const sessionId = resume || io.randomUUID();
    const args = [
      io.creditsTab(),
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
    if (io.platform() === 'win32') {
      const node = io.findProgram('node');
      if (!node)
        return {
          error: io.t('term.noNode', 'The API credits tab needs Node.js: {why}.', { why: io.notFound(['node']) }),
        };
      return { file: node.file, args: [...node.pre, ...args], meta };
    }
    return { file: io.execPath(), args, env: { ELECTRON_RUN_AS_NODE: '1' }, meta };
  }
  // A system agent (t183) works as an ordinary terminal: the daemon counts only claude and codex as agents, and there are no marks or sound.
  if (kind.startsWith('agent:')) {
    const how = io.agentLaunch(kind.slice(6));
    return 'error' in how ? how : { ...how, meta: { kind } };
  }
  // macOS (t222-B): the user's shell as a login shell: it reads .zprofile, and PATH is the same as in Terminal.
  if (io.platform() === 'darwin') return { file: io.env('SHELL') || '/bin/zsh', args: ['-l'], meta: { kind } };
  // As in Orca: terminalWindowsShell is powershell.exe.
  const ps = path.join(
    io.env('SystemRoot') || 'C:\\Windows',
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
export const CTX_MIN = 100000;
export const CTX_MAX = 1000000;
/**
 * A tab's context window is a whole number of tokens in one notation, without "k" and leading zeros: claude accepts both "400k" and "200" (thousands),
 * but in the tabs file and in the launch key one value is written one way. Claude does not accept less than 100 thousand, and models have no window above 1 million.
 */
export const ctxWinOk = (v: any) =>
  typeof v === 'string' && /^[1-9][0-9]{5,6}$/.test(v) && Number(v) >= CTX_MIN && Number(v) <= CTX_MAX;
/** A Roadmap card agent's tab (t2081: we do not touch its window): the plugin launches it with KERMACH_CARD in the environment (plugins\roadmap\main.js). */
export const isCardExtra = (extra: any) => !!(extra && extra.env && String(extra.env.KERMACH_CARD || '').trim());
/**
 * "Continue" of a shared automation (t1937, d867): the only tab whose folder is outside the project. The key is the module's Symbol: it does not pass through IPC and JSON,
 * a plugin cannot obtain it, and only openAutoContinue sets it (and revive by the auto mark that checkExtra itself writes). The value is the run folder.
 */
export const AUTO_DIR = Symbol('autoDir');
/**
 * "Open in terminal" from the link menu (t2188): a Terminal tab with the clicked folder, even outside the project. The key is the module's Symbol, like AUTO_DIR:
 * it does not pass through IPC and JSON, and only openLinkTerminal sets it (main.js calls it, the link:terminal channel) and revive by the link mark that checkExtra writes.
 */
export const LINK_DIR = Symbol('linkDir');
/**
 * The folder of a tab from the link menu (t2188): only Terminal, without its own arguments, environment, MCP, agent and first message; a full path without "..", and the folder exists.
 */
function linkCwd(io: LaunchPorts, kind: string, o: any): { dir: string } | { error: string } {
  const dir = o[LINK_DIR];
  const no = (why: string) => ({
    error: io.t('term.linkDir', 'Folder {dir} cannot be opened in a Terminal tab: {why}', { dir: String(dir), why }),
  });
  if (kind !== 'shell') return no('только вкладка «Терминал»');
  if (typeof dir !== 'string' || !dir || dir.includes('\0') || !path.isAbsolute(dir) || o.cwd !== dir)
    return no('ждал полный путь');
  if (dir.split(/[\\/]+/).includes('..')) return no('путь с ..');
  if (['args', 'env', 'mcp', 'agent', 'prompt', 'resume'].some((k) => o[k] !== undefined && o[k] !== ''))
    return no('свои аргументы, окружение, MCP, агент и первое сообщение запрещены');
  if (!io.isDir(dir)) return { error: io.t('term.noDir', 'no folder {dir}', { dir }) };
  return { dir: path.resolve(dir) };
}
/**
 * The agent of a card in a copy of the project: the folder is outside the project, but it is a copy of this very project. The key is the module's Symbol, like AUTO_DIR:
 * it does not pass through IPC and JSON, and only openCardInCopy sets it (and revive by the copy mark that checkExtra writes). Unlike the other two marks
 * the tab has its model, environment and first message, so the board in the environment is checked too: the commands of the agent write there.
 */
export const COPY_DIR = Symbol('copyDir');
/** The board folder of a project: KERMACH_BOARD of the agent of a card (plugins/roadmap/main.js). */
export const boardOf = (project: string) => path.join(project, '.kermach', 'roadmap');
/**
 * The folder of a tab in a copy: only the agent of a card, with the board of this project. git's records say whether the folder is a copy of it (copyAt);
 * they are asked again at every start, so a copy that is gone or was replaced is refused after a restart too.
 */
function copyCwd(io: LaunchPorts, kind: string, o: any, project: string): { dir: string } | { error: string } {
  const dir = o[COPY_DIR];
  const board = o.env && typeof o.env === 'object' ? o.env.KERMACH_BOARD : undefined;
  if (kind === 'shell' || !isCardExtra(o) || typeof board !== 'string' || path.relative(boardOf(project), board) !== '')
    return {
      error: io.t('term.copyCard', 'only a tab of a card agent with the board of this project opens in a project copy'),
    };
  if (!io.dirAlive(project))
    return { error: io.t('term.dirDead', 'the project folder does not respond: {path}', { path: project }) };
  const copy = o.cwd === dir ? io.copyAt(project, dir) : null;
  return copy
    ? { dir: copy }
    : { error: io.t('term.copyDir', 'folder {dir} is not a copy of this project', { dir: String(dir) }) };
}
/** The automation runs folder in the program data: store.RUNS of the automations plugin (src\plugins\automations\store.js). */
const AUTO_RUNS = 'automation-runs';
/**
 * The folder of a shared automation's "Continue" tab (t1937): strictly inside <data>\automation-runs, with a check of the real paths (realpath);
 * a link or .. going outside gives a refusal. Only Claude, without its own arguments, environment, MCP, agent and first message.
 */
function autoCwd(io: LaunchPorts, kind: string, o: any): { dir: string } | { error: string } {
  const dir = o[AUTO_DIR];
  const no = (why: string) => ({
    error: io.t('term.autoDir', 'Folder {dir} is not a shared automation run folder: {why}', {
      dir: String(dir),
      why,
    }),
  });
  if (kind !== 'claude') return no('только вкладка Claude');
  const data = io.dataDir();
  if (data === null || typeof dir !== 'string' || !dir || dir.includes('\0') || !path.isAbsolute(dir) || o.cwd !== dir)
    return no('ждал полный путь');
  if (dir.split(/[\\/]+/).includes('..')) return no('путь с ..');
  if (['args', 'env', 'mcp', 'agent', 'prompt'].some((k) => o[k] !== undefined && o[k] !== ''))
    return no('свои аргументы, окружение, MCP, агент и первое сообщение запрещены');
  let root = '';
  let real = '';
  try {
    root = io.realpath(path.join(data, AUTO_RUNS));
    real = io.realpath(dir);
  } catch {
    return no('папки нет');
  }
  const rel = path.relative(root, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return no(`настоящий путь ${real} вне ${root}`);
  const isDir = io.isDir(real);
  if (isDir === null) return no('папки нет');
  if (!isDir) return no('не папка');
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
function mcpConfig(io: LaunchPorts, names: string[], project: string): { file: string } | { error: string } {
  const data = io.dataDir();
  if (data === null) return { error: io.t('term.notReady', 'terminals are not ready yet') };
  const read = (f: string) => {
    try {
      return JSON.parse(io.readText(f));
    } catch {
      return null;
    }
  };
  const configDir = io.env('CLAUDE_CONFIG_DIR');
  const home = configDir ? path.resolve(configDir) : io.homedir();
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
  const dir = path.join(data, 'mcp');
  const file = path.join(
    dir,
    `${createHash('sha1')
      .update(`${key}\n${names.join('\n')}`)
      .digest('hex')
      .slice(0, 16)}.json`,
  );
  try {
    io.writeAtomic(dir, file, JSON.stringify({ mcpServers: out }, null, 2));
  } catch (e) {
    return { error: `файл MCP-серверов не записан: ${(e as any).message || e}` };
  }
  return { file };
}
export const mcpFileOf = (mcpArgs: string[]): string =>
  ((mcpArgs || []).find((a) => a.startsWith('--mcp-config=')) || '').slice('--mcp-config='.length);
// Who holds the file, and its deletion, are in main/terminals/mcp-files.ts (state and the disk, not the spec).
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
function grokConfig(
  io: LaunchPorts,
  x: {
    args?: string[];
    env?: Record<string, string>;
  },
): { env: Record<string, string> } | { error: string } {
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
  const was = (x.env && own !== undefined ? x.env[own] : undefined) ?? io.env('GROK_CONFIG') ?? '';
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
  io: LaunchPorts,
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
        copy?: boolean;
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
      error: io.t(
        'term.bypassHuman',
        'Only a person can turn on “no permission prompts” mode: the “+” menu item or the project setting',
      ),
    };
  const x: {
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    mcp?: string[];
    auto?: boolean;
    link?: boolean;
    copy?: boolean;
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
    const m = mcpConfig(io, names, p.path);
    if ('error' in m) return m;
    x.mcp = names;
    mcpArgs = [
      ...((x.args || []).includes('--strict-mcp-config') ? [] : ['--strict-mcp-config']),
      `--mcp-config=${m.file}`,
    ];
  }
  if (o[AUTO_DIR] !== undefined) {
    const a = autoCwd(io, kind, o);
    if ('error' in a) return a;
    x.cwd = a.dir;
    x.auto = true;
  } else if (o[LINK_DIR] !== undefined) {
    const a = linkCwd(io, kind, o);
    if ('error' in a) return a;
    x.cwd = a.dir;
    x.link = true;
  } else if (COPY_DIR in o) {
    // The mark without a folder is a refusal too, not a tab in the project folder.
    const a = copyCwd(io, kind, o, p.path);
    if ('error' in a) return a;
    x.cwd = a.dir;
    x.copy = true;
  } else if (o.cwd !== undefined && o.cwd !== '') {
    if (typeof o.cwd !== 'string') return { error: 'cwd: ждал строку' };
    const dir = path.resolve(p.path, o.cwd);
    const rel = path.relative(p.path, dir);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return { error: `папка ${o.cwd} вне папки проекта` };
    let isDir = false;
    // The project folder on a dead network path: statSync would hold the windows for 21 s (t1300).
    if (!io.dirAlive(p.path))
      return { error: io.t('term.dirDead', 'the project folder does not respond: {path}', { path: p.path }) };
    isDir = io.isDir(dir) === true;
    if (!isDir) return { error: io.t('term.noDir', 'no folder {dir}', { dir }) };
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
    const g = grokConfig(io, x);
    if ('error' in g) return g;
  }
  let prompt = '';
  if (o.prompt !== undefined && o.prompt !== '') {
    if (kind !== 'claude' && kind !== 'codex' && !kind.startsWith('agent:'))
      return { error: 'первое сообщение — только у агентов: у «Терминала» его нет' };
    // A system agent (t576): whether it takes a task at launch is the catalogue's prompt field (agents.js); launchWith sets the flag before the text.
    if (io.promptFlag(kind.slice(6)) === false) {
      return {
        error: io.t(
          'term.noPrompt',
          "{title} doesn't take a first message at launch: type the task in the tab after it starts.",
          { title: io.agentTitle(kind.slice(6)) || kind },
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
    if (!io.hasConversation(o.resume, kind, x.env)) {
      return {
        error: io.t('term.noConversation', 'no {agent} conversation {id} in {dir}', {
          agent: kind === 'claude' ? 'Claude' : 'Codex',
          id: o.resume,
          dir: kind === 'claude' ? io.conversationsDir() : io.codexSessionsDir(x.env),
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
    if (typeof o.agent !== 'string' || !io.agentNameOk(o.agent))
      return { error: 'agent: имя из букв, цифр и знаков _ . - до 64 знаков, у агента плагина — плагин:агент' };
    const found = io.namedAgents(p.path).find((a) => a.name === o.agent);
    // On continuation the agent name comes from the conversation journal, and the agent file could have been deleted: the conversation continues without --agent (a line in main.log).
    if (!found && resume) agentSkipped = o.agent;
    else if (!found)
      return {
        error: io.t(
          'term.noAgent',
          'Claude agent {name} is in neither ~/.claude/agents nor the project .claude\\agents',
          {
            name: o.agent,
          },
        ),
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
  io: LaunchPorts,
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
    copy?: boolean;
  } | null,
  prompt: string,
  ag?: { name: string; mode: string } | null,
  codexHook?: string[],
  bypass?: boolean,
  name?: string,
  mcpArgs: string[] = [],
  win: string = '',
): { file: string; args: string[]; meta: Record<string, any>; env?: Record<string, string> } | { error: string } {
  const how = launch(io, kind, resume, hooksSettings, ag, codexHook, bypass, name, win);
  if ('error' in how || (!x && !prompt)) return how;
  let args = (x && x.args) || [];
  // The kind's own environment (credits, t1357: ELECTRON_RUN_AS_NODE) goes under the plugin's env.
  let env = x && x.env ? { ...('env' in how ? how.env : {}), ...x.env } : 'env' in how ? how.env : undefined;
  if (kind === 'agent:grok' && x && x.args) {
    const g = grokConfig(io, x);
    if ('error' in g) return g;
    env = g.env;
    // t1118: the model and effort went into GROK_CONFIG, and only --resume <number> stays in the command (History, Continue)
    const i = args.findIndex((a) => a === '--resume' || a.startsWith('--resume='));
    args = i < 0 ? [] : args[i]!.includes('=') ? [args[i]!] : args.slice(i, i + 2);
  }
  // A system agent (t576): the first message goes with its own flag before the text (agents.js, the prompt field). The core sets the flag after checking
  // the plugin's arguments (checkExtra); without a first message (revive) there is no flag. checkExtra rejected an agent that takes no task at launch.
  const pf = prompt && kind.startsWith('agent:') ? io.promptFlag(kind.slice(6)) : '';
  // A one-word message would be taken by the program for a subcommand (t1211): claude update, codex resume. With a trailing space it is no longer a subcommand
  // name but text (spikes\t1211-env\subcmd.txt). After the agent's flag (pf) the word is the flag's value, and we do not touch it; /init is never a subcommand.
  const msg = prompt && !pf && !prompt.startsWith('/') && !/\s/.test(prompt) ? `${prompt} ` : prompt;
  // A Roadmap card on credits (t1553): the plugin gave KERMACH_CARD, so the wrapper gets the --card flag, and it runs claude -p in the permission mode
  // from the user's settings, like a card on a subscription. The core sets the flag after checkExtra: the plugin cannot pass it itself. revive repeats x, and the flag too.
  if (kind === 'credits' && x && x.env && String(x.env.KERMACH_CARD || '').trim()) args = [...args, '--card'];
  const w = io.withExtra(how, [...args, ...mcpArgs, ...(pf ? [pf] : [])], msg);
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
  io: LaunchPorts,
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
  const w = launchWith(io, kind, id, d.hooksSettings, ex.x, '', ag, [], bypass, name, ex.mcpArgs, win);
  if ('error' in w) return undefined;
  return {
    file: w.file,
    args: w.args,
    env: io.tabEnv(p, w.env),
    note: io.t('term.sleepNote', 'asleep — press a key'),
  };
}

/** The parameters of a spec function after its ports. */
type Rest<F> = F extends (io: LaunchPorts, ...rest: infer R) => unknown ? R : never;

/** The launch spec over these ports: the functions the service calls, each with the ports already given. */
export function launchSpec(io: LaunchPorts) {
  return {
    bypassOff: (...a: Rest<typeof bypassOff>) => bypassOff(io, ...a),
    bypassOffText: (...a: Rest<typeof bypassOffText>) => bypassOffText(io, ...a),
    checkExtra: (...a: Rest<typeof checkExtra>) => checkExtra(io, ...a),
    launchWith: (...a: Rest<typeof launchWith>) => launchWith(io, ...a),
    wakeOf: (...a: Rest<typeof wakeOf>) => wakeOf(io, ...a),
  };
}
export type LaunchSpec = ReturnType<typeof launchSpec>;
