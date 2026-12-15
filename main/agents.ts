// Agents from the system (t183): the program finds the installed CLI agents by itself, using Orca's list, and offers to enable them in settings.
// The list and commands come from Orca (ref\orca-out\main\chunks\tui-agent-config-*.js, display names in tui-agent-display-names-*.js).
// Claude and Codex are built in: always enabled, with their own markers, sound and --resume (terminals.js). The others are off until enabled;
// an enabled one works as a plain terminal, with no markers or sound: the daemon treats only meta.kind 'claude', 'codex' and 'credits' (a Claude tab on API credits) as an agent (daemon/next/core/tab-info.ts, tabAgent).
// The search runs on every list request and on every tab start, not in a loop: if an agent was removed, the next request no longer sees it.
// Named Claude agents (t251) are a different thing: files ~/.claude/agents/*.md and <project>\.claude\agents\*.md. Such a tab is a regular Claude
// (kind 'claude', markers, sound, resume) with the flag --agent <name> (terminals.js). The list is read each time the "+" menu opens.
// agents:list and agents:named (group terminals, contract/ipc/terminals.ts): their IPC adapter is main/ipc/agents.ts.
import { serveAgents } from './ipc/agents.ts';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as alive from './dir-alive.ts';
import * as settings from './settings.ts';
import { findProgram, findProgramsAsync, notFound } from './find-program.ts';
import * as i18n from './i18n.ts';

/**
 * Known agents. cmd - program names in order (Kimi has a fallback name), args - what Orca adds at launch.
 * pics - understands an image given as a path in the input line: it receives the screenshot and the picked page element (t38, t39, t416).
 * prompt - how the agent takes the first message at launch (t576, promptInjectionMode in Orca's tui-agent-config): no field - as the last argument;
 * a string - a flag before the text; false - only by typing after start, the core does not pass it the task at launch. We do not put "--" before the text
 * (Orca does for grok, prime-agent): the core rejects a first message that begins with "-" (terminals.js checkExtra), and grok takes the text as an argument without it
 * (~\.grok\docs\user-guide\01-getting-started.md: grok "fix the failing auth test").

 * @type {Agent[]}
 */
type Agent = {
  id: string;
  title: string;
  cmd: string[];
  args: string[];
  builtin?: boolean;
  pics?: boolean;
  prompt?: string | false;
};
export const CATALOG: Agent[] = [
  { id: 'claude', title: 'Claude', cmd: ['claude'], args: [], builtin: true, pics: true },
  { id: 'codex', title: 'Codex', cmd: ['codex'], args: [], builtin: true, pics: true },
  { id: 'gemini', title: 'Gemini', cmd: ['gemini'], args: [], prompt: '--prompt-interactive' },
  { id: 'antigravity', title: 'Antigravity', cmd: ['agy'], args: [], prompt: '--prompt-interactive' },
  { id: 'amp', title: 'Amp', cmd: ['amp'], args: [], prompt: false },
  { id: 'opencode', title: 'OpenCode', cmd: ['opencode'], args: [], prompt: '--prompt' },
  { id: 'opencode2', title: 'OpenCode 2', cmd: ['opencode2'], args: ['--standalone'], prompt: '--prompt' },
  { id: 'mimo-code', title: 'MiMo Code', cmd: ['mimo'], args: [], prompt: '--prompt' },
  { id: 'cursor', title: 'Cursor', cmd: ['cursor-agent'], args: [] },
  { id: 'pi', title: 'Pi', cmd: ['pi'], args: [] },
  { id: 'omp', title: 'OMP', cmd: ['omp'], args: [] },
  { id: 'prime-agent', title: 'Prime Agent', cmd: ['prime-agent'], args: [] },
  { id: 'droid', title: 'Droid', cmd: ['droid'], args: [] },
  { id: 'command-code', title: 'Command Code', cmd: ['command-code'], args: ['--trust'] },
  { id: 'grok', title: 'Grok', cmd: ['grok'], args: [], pics: true },
  { id: 'copilot', title: 'GitHub Copilot', cmd: ['copilot'], args: [], prompt: '-i' },
  // In Orca, hermes builds the command itself (hermes-query); how it takes the task has not been checked.
  { id: 'hermes', title: 'Hermes', cmd: ['hermes'], args: ['--tui'], prompt: false },
  { id: 'devin', title: 'Devin', cmd: ['devin'], args: [], prompt: false },
  { id: 'kimi', title: 'Kimi', cmd: ['kimi', 'kimi-code'], args: [], prompt: false },
  { id: 'muse', title: 'Muse', cmd: ['muse'], args: ['--trust-workspace'], prompt: false },
  { id: 'zcode', title: 'ZCode', cmd: ['zcode'], args: [], prompt: false },
];
const BY_ID = new Map(CATALOG.map((a) => [a.id, a]));

/** A new agent's tab: the colour from the layout palette, the icon from icons.js. */
export const LOOK = { color: '#20A98C', icon: 'bot' };

/** An agent from the catalog, not the built-in ones: Claude and Codex have their own tab kinds. */
export const extra = (id: string) => {
  const a = BY_ID.get(id);
  return a && !a.builtin ? a : null;
};

/** Where the agent's program lives; null if it is not found under any name. */
function find(a: Agent) {
  for (const name of a.cmd) {
    const p = findProgram(name);
    if (p) return p;
  }
  return null;
}

/** Whether it is enabled: built-in ones always are, the others only if enabled in settings. */
const enabled = (a: Agent) => !!a.builtin || settings.agentOn(a.id);

/** The path of the found program for the row label (d355): for a .cmd it is the .cmd itself, not cmd.exe. */
const fileOf = (hit: { file: string; pre: string[] } | null | undefined) =>
  hit ? (hit.pre.length ? hit.pre[hit.pre.length - 1]! : hit.file) : '';

/** A list entry: list and listAsync return the same shape (t1875). */
const row = (a: Agent, hit: { file: string; pre: string[] } | null | undefined) => ({
  id: a.id,
  title: a.title,
  found: !!hit,
  file: fileOf(hit),
  enabled: enabled(a),
  builtin: !!a.builtin,
  pics: !!a.pics,
});

/** The list for settings, the "+" menu and the browser hints (pics, t438): the whole catalog, with whether each one is found now. */
export const list = (): {
  id: string;
  title: string;
  found: boolean;
  file: string;
  enabled: boolean;
  builtin: boolean;
  pics: boolean;
}[] => CATALOG.map((a) => row(a, find(a)));

/**
 * The same as list, but the search is asynchronous: the main process does not stall on 22 names x the PATH folders (t204, ~100 ms). There is no cache:
 * if an agent was removed, the next request no longer sees it. Only requests of one tick share a search (t1090): a request that arrives while a search
 * is already running does not take its result, since a file could have been removed after the search began; it waits for the next search, one for all the late ones.
 */
/** @type @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listOpen: Promise<Map<string, { file: string; pre: string[] } | null>> | null = null;
/** @type @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listRunning: Promise<Map<string, { file: string; pre: string[] } | null>> | null = null;
/** @type @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listNext: Promise<Map<string, { file: string; pre: string[] } | null>> | null = null;
/** A new search; other requests join it while the current tick runs. */
const startSearch = () => {
  const p = findProgramsAsync(CATALOG.flatMap((a) => a.cmd)).finally(() => {
    if (listRunning === p) listRunning = null;
  });
  listRunning = p;
  listOpen = p;
  setImmediate(() => {
    if (listOpen === p) listOpen = null;
  });
  return p;
};
/** The found programs, fresh for this request: the search started no earlier than the request arrived. */
const searchFresh = () => {
  if (listOpen) return listOpen;
  if (!listRunning) return startSearch();
  if (!listNext) {
    const after = listRunning.catch(() => null);
    listNext = after.then(() => {
      listNext = null;
      return startSearch();
    });
  }
  return listNext;
};
export const listAsync = async (): Promise<ReturnType<typeof list>> => {
  // "Enabled" is read at each request's own moment, so if it is switched on during a search, the list is already right.
  const found = await searchFresh();
  // file - the path of the found program (d355): the Agents section can show it as the row label.
  return CATALOG.map((a) => row(a, a.cmd.map((n) => found.get(n)).find(Boolean)));
};

/**
 * How to pass the first message to a catalog agent (t576): '' - as the last argument, a string - a flag before the text,
 * false - it does not take one at launch. An unknown id gives '' (launch checks the kind).
 */
export const promptFlag = (id: string): string | false => {
  const a = BY_ID.get(id);
  return a && a.prompt !== undefined ? a.prompt : '';
};

/**
 * How to start an agent's tab (not Claude, not Codex). If it is off or not found, the error is a string and the window shows it.
 */
export function launchOf(id: string): { file: string; args: string[] } | { error: string } {
  const a = extra(id);
  if (!a) return { error: `неизвестный агент: ${id}` };
  if (!enabled(a))
    return {
      error: i18n.t('agents.off', '{title} is turned off — turn it on in “Settings” → “Agents”.', { title: a.title }),
    };
  const p = find(a);
  if (!p)
    return { error: i18n.t('agents.notFound', '{title} not found: {why}.', { title: a.title, why: notFound(a.cmd) }) };
  return { file: p.file, args: [...p.pre, ...a.args] };
}

/** The name of a Claude agent that the core passes as a flag: no spaces or cmd special characters (a hand-made claude.cmd wrapper passes it through as it is). */
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** The name of a Claude Code plugin agent (t2028): "plugin:agent", both halves as in NAME_RE. A bare name will not do: the plugin's hook recognises its own session by the prefix. */
const PLUGIN_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** A valid name for --agent: a personal agent or a plugin agent (t2028). */
export const agentNameOk = (s: unknown) => typeof s === 'string' && (NAME_RE.test(s) || PLUGIN_NAME_RE.test(s));
/** The permission modes the core passes with the flag --permission-mode (brief t251). The others, bypassPermissions included, are not passed. */
const MODES = new Set(['default', 'acceptEdits', 'plan']);
/** The mark of a plugin's main agent (t2028, Rostislav's word of 17.11, "main ones only"): the header field kermach: main. Role subagents do not go into the menu. */
const MAIN_MARK = 'main';

/** The header fields of an agent file (between the --- lines): top-level "key: value". No header gives an empty result. */
function frontOf(text: string) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  /** @type @type {Record<string, string>} */
  const f: Record<string, string> = {};
  if (!m) return f;
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) f[kv[1]!] = kv[2]!.trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return f;
}

/**

 * plugin - the name of the Claude Code plugin the agent comes from (t2028); such an agent's name is "plugin:agent".
 */
type NamedAgent = { name: string; description: string; mode: string; source: 'user' | 'project'; plugin?: string };

/**
 * Agents from one folder: the name comes from the header (name), else from the file name. A file without a valid name is skipped.
 * plugin (t2028) is a plugin's agents folder: only main agents are taken (header field kermach: main), the name is "plugin:agent";
 * the mode from the file is not passed with --permission-mode: whether Claude Code applies the permissionMode field of plugin agents has not been checked,
 * and the flag could give a plugin agent more rights than Claude itself would.
 */
function readAgents(dir: string, source: 'user' | 'project', plugin?: string): NamedAgent[] {
  let files;
  try {
    files = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  /** @type @type {NamedAgent[]} */
  const out: NamedAgent[] = [];
  for (const d of files) {
    if (!d.isFile() || !/\.md$/i.test(d.name)) continue;
    let text = '';
    try {
      const file = path.join(dir, d.name);
      if (fs.statSync(file).size > 256 * 1024) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const f = frontOf(text);
    const name = f.name || d.name.replace(/\.md$/i, '');
    if (!NAME_RE.test(name)) continue;
    const description = String(f.description || '').slice(0, 300);
    if (!plugin) out.push({ name, description, mode: MODES.has(f.permissionMode!) ? f.permissionMode! : '', source });
    else if (f.kermach === MAIN_MARK) out.push({ name: `${plugin}:${name}`, description, mode: '', source, plugin });
  }
  return out;
}

/** A Claude Code settings JSON file, read only; missing, broken or larger than 4 MB gives null. */
function readJson(file: string): any {
  try {
    if (fs.statSync(file).size > 4 * 1024 * 1024) return null;
    const v = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Enabled plugins (t2028): enabledPlugins from ~/.claude/settings.json, overlaid by the project's .claude\settings.json and .claude\settings.local.json,
 * the way Claude Code itself merges settings. The key is "plugin@source", the value true means enabled.
 * @param projectPath the live project folder, or ''
 */
function enabledPlugins(home: string, projectPath: string) {
  /** @type @type {Record<string, boolean>} */
  const on: Record<string, boolean> = {};
  const files = [path.join(home, 'settings.json')];
  if (projectPath)
    files.push(
      path.join(projectPath, '.claude', 'settings.json'),
      path.join(projectPath, '.claude', 'settings.local.json'),
    );
  for (const f of files) {
    const s = readJson(f);
    const e = s && s.enabledPlugins;
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    for (const [k, v] of Object.entries(e)) on[k] = v === true;
  }
  return on;
}

/**
 * The folder of an installed plugin (t2028). A folder source (known_marketplaces.json, source.source 'directory') is read by Claude Code from disk
 * directly (`claude plugin list` prints "Read from: <folder>"): the source root plus the plugin's source field from .claude-plugin\marketplace.json.
 * All others use installPath from installed_plugins.json (a copy in ~/.claude/plugins/cache). A dead network folder gives '' (t1300).
 */
function pluginDir(plug: string, market: string, entry: any, markets: any) {
  const m = markets && Object.hasOwn(markets, market) ? markets[market] : null;
  const root = m && m.source && m.source.source === 'directory' ? String(m.installLocation || m.source.path || '') : '';
  if (root && alive.ok(root)) {
    const mj = readJson(path.join(root, '.claude-plugin', 'marketplace.json'));
    const e =
      mj && Array.isArray(mj.plugins)
        ? mj.plugins.find((/** @type @type {any} */ p: any) => p && p.name === plug)
        : null;
    if (e && typeof e.source === 'string') return path.resolve(root, e.source);
  }
  const dir = entry && typeof entry.installPath === 'string' ? entry.installPath : '';
  return dir && alive.ok(dir) ? dir : '';
}

/**
 * Main agents of the enabled Claude Code plugins (t2028): the files agents\*.md of the plugin folder with the header field kermach: main.
 * A plugin of scope user gives a system agent (source 'user'); scope project or local gives one only in its own project's window (projectPath), source 'project'.
 * The files ~/.claude/settings.json and plugins\installed_plugins.json are only read.
 * @param projectPath the live project folder, or ''
 */
function pluginMains(home: string, projectPath: string): NamedAgent[] {
  const inst = readJson(path.join(home, 'plugins', 'installed_plugins.json'));
  const plugins = inst && inst.plugins && typeof inst.plugins === 'object' ? inst.plugins : null;
  if (!plugins) return [];
  const on = enabledPlugins(home, projectPath);
  const markets = readJson(path.join(home, 'plugins', 'known_marketplaces.json'));
  const here = projectPath ? path.resolve(projectPath).toLowerCase() : '';
  /** @type @type {NamedAgent[]} */
  const out: NamedAgent[] = [];
  for (const [key, list] of Object.entries(plugins)) {
    const at = key.lastIndexOf('@');
    if (on[key] !== true || at <= 0 || !Array.isArray(list)) continue;
    const plug = key.slice(0, at);
    for (const e of list) {
      if (!e || typeof e !== 'object') continue;
      const user = e.scope === 'user';
      const mine =
        (e.scope === 'project' || e.scope === 'local') &&
        !!here &&
        typeof e.projectPath === 'string' &&
        path.resolve(e.projectPath).toLowerCase() === here;
      if (!user && !mine) continue;
      const dir = pluginDir(plug, key.slice(at + 1), e, markets);
      if (!dir) continue;
      // The --agent prefix is the name from the plugin manifest, as Claude Code shows it (claude plugin validate: "agents: plugin:agent").
      const man = readJson(path.join(dir, '.claude-plugin', 'plugin.json'));
      const name = man && typeof man.name === 'string' && NAME_RE.test(man.name) ? man.name : plug;
      if (!NAME_RE.test(name)) continue;
      out.push(...readAgents(path.join(dir, 'agents'), user ? 'user' : 'project', name));
    }
  }
  return out;
}

/**
 * Named Claude agents for a project (t251): ~/.claude/agents (CLAUDE_CONFIG_DIR, if set, t1193) and <project folder>\.claude\agents,
 * since t2028 also the main agents of the enabled Claude Code plugins (pluginMains). If one name is in both, the project's agent wins, as in Claude itself.
 * Order (t2028, Rostislav's word of 17.11): project agents first (source 'project'), then system agents, each part sorted by name.
 */
export function named(projectPath: string): NamedAgent[] {
  const home = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  // A dead network project: readdirSync would hold all windows for 21 s (t1300).
  const live = projectPath && alive.ok(projectPath) ? projectPath : '';
  /** @type @type {Map<string, NamedAgent>} */
  const sys: Map<string, NamedAgent> = new Map();
  /** @type @type {Map<string, NamedAgent>} */
  const proj: Map<string, NamedAgent> = new Map();
  for (const a of readAgents(path.join(home, 'agents'), 'user')) sys.set(a.name, a);
  for (const a of pluginMains(home, live)) (a.source === 'project' ? proj : sys).set(a.name, a);
  if (live) for (const a of readAgents(path.join(live, '.claude', 'agents'), 'project')) proj.set(a.name, a);
  for (const n of proj.keys()) sys.delete(n);
  const byName = (a: NamedAgent, b: NamedAgent) => a.name.localeCompare(b.name);
  return [...[...proj.values()].sort(byName), ...[...sys.values()].sort(byName)];
}

// An agent started by hand in a plain terminal (t406): "+ Terminal", then claude. The tab kind is set at launch and stays shell,
// so who is working in the terminal now is learned from the process table: the shell's descendants (pid from the daemon's list), by program name
// or by the path in the command line, matched against the cmd names of CATALOG. As in Orca (inspectProcess over the Windows process table), but simpler: no
// C++ module of our own, the table comes from PowerShell (Get-CimInstance; the table of stop-all and codex-limits now lives in proc-table.js, t1189). The window title (t334) will not do:
// the state daemon does not send titles for a terminal tab, Codex has no title-topic, and leaving the agent is not visible from the title.
// One PowerShell lives as long as there are requests: starting it costs 0.8-1.2 s, a request to a live one 0.2 s (spikes\t406-shell-agent\probe-worker.js).
// What is learned stays only in the main process's memory and is not written to the tabs file: after a restart the tab is a terminal until the agent is recognised again.
// The learned kind goes to the daemon with the runs command (t1858, terminals.js onRunning): the daemon sets the state from the title by it. The daemon remembers what it was sent (info().runsKind),
// the polling compares with that and sends again if they differ: the window was closed while the agent was exiting, or the daemon restarted.
// When to look: 0.7 s and 3 s after Enter, Ctrl+C or Ctrl+D in a terminal tab; when a window or the project list opens, no more often than every 15 s;
// every 10 s while an agent is recognised in some terminal, to catch its exit. No reason, no requests.
// If the table was not read, the retry is delayed by 10, 20, 40 s… (t420); once it is read, back to 10 s.

/** npm packages whose script is not named after the command: node …\@anthropic-ai\claude-code\cli.js. */
const PACKAGES = [
  [/[\\/]@anthropic-ai[\\/]claude-code[\\/]/i, 'claude'],
  [/[\\/]@google[\\/]gemini-cli[\\/]/i, 'gemini'],
] as [RegExp, string][];
/** The agent's tab kind: claude, codex or agent:<id>. */
export const kindOfAgent = (a: Agent) => (a.builtin ? a.id : `agent:${a.id}`);
/** Command to tab kind. */
const KIND_BY_CMD = new Map(
  CATALOG.flatMap((a) => a.cmd.map((c) => [c.toLowerCase(), kindOfAgent(a)] as [string, string])),
);
/** The tab kinds that receive the screenshot and the page element (pics, t416): claude, codex, agent:grok. */
const PICS = new Set(CATALOG.filter((a) => a.pics).map(kindOfAgent));
/** Whether an agent of this kind understands an image given by path. */
export const takesPics = (kind: string) => PICS.has(kind);
const EXT = /\.(exe|cmd|bat|ps1|js|mjs|cjs)$/i;
const SHELL_POLL_MS = 10000;
/** While the table cannot be read, the retry comes after 10, 20, 40 s… at least every 5 minutes (t420): each retry is a new PowerShell. Enter in a terminal looks at once. */
const SHELL_POLL_MAX_MS = 300000;
const SHELL_ALL_MS = 15000;
const WORKER_IDLE_MS = 60000;
const QUERY_MS = 10000;

/* */
type Proc = { pid: number; ppid: number; born: number; name: string; cmd: string };

/** Interpreters whose program is the script right after them: node …\codex\bin\codex.js. For cmd it is the command after /c. */
const RUNNERS = new Set(['node', 'bun', 'deno']);
/**
 * Interpreter flags whose value is a separate word: the script comes after the value (node --title codex worker.js). As in Orca (agent-command-line-entrypoint.js)
 * plus every "=..." flag from node --help (node 22, t436); otherwise the value, as in node -C codex worker.js, was taken for the script.
 */
const OPT_VALUE = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '--title',
  '-C',
  '--conditions',
  '--env-file',
  '--env-file-if-exists',
  '--allow-fs-read',
  '--allow-fs-write',
  '--build-snapshot-config',
  '--cpu-prof-dir',
  '--cpu-prof-interval',
  '--cpu-prof-name',
  '--diagnostic-dir',
  '--disable-proto',
  '--disable-warning',
  '--dns-result-order',
  '--experimental-default-type',
  '--experimental-sea-config',
  '--experimental-test-isolation',
  '--heap-prof-dir',
  '--heap-prof-interval',
  '--heap-prof-name',
  '--heapsnapshot-near-heap-limit',
  '--heapsnapshot-signal',
  '--icu-data-dir',
  '--input-type',
  '--inspect-publish-uid',
  '--localstorage-file',
  '--max-http-header-size',
  '--network-family-autoselection-attempt-timeout',
  '--openssl-config',
  '--redirect-warnings',
  '--report-dir',
  '--report-directory',
  '--report-filename',
  '--report-signal',
  '--secure-heap',
  '--secure-heap-min',
  '--snapshot-blob',
  '--test-concurrency',
  '--test-coverage-branches',
  '--test-coverage-exclude',
  '--test-coverage-functions',
  '--test-coverage-include',
  '--test-coverage-lines',
  '--test-name-pattern',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-shard',
  '--test-skip-pattern',
  '--test-timeout',
  '--tls-cipher-list',
  '--tls-keylog',
  '--trace-event-categories',
  '--trace-event-file-pattern',
  '--trace-require-module',
  '--unhandled-rejections',
  '--use-largepages',
  '--v8-pool-size',
  '--watch-path',
]);
/** Code in the command line itself (node -e …), a package.json task (node --run codex, t436) or a syntax check (node -c codex.js, t443): no script is running. */
const OPT_INLINE = new Set(['-e', '--eval', '-p', '--print', '-c', '--check', '--run']);
/** Several commands in a cmd line: &, &&, |, || outside quotes and not after ^ (t436). The line does not say which one is running now, so the descendants are checked. */
const chained = (s: string) => {
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') q = !q;
    else if (!q && c === '^') i++;
    else if (!q && (c === '&' || c === '|')) return true;
  }
  return false;
};
/** A variable in a cmd line (%TAIL%, !TAIL!): cmd expands it before parsing operators, so it may hold & or | (t444). The line does not say, so the descendants are checked. */
const hidden = (s: string) => /%[^%]+%|![^!]+!/.test(s);

/** The first word of a line: if quoted, up to the closing quote, else up to a space. */
const firstWord = (s: string) => (s.startsWith('"') ? s.slice(1).split('"')[0]! : s.split(/\s/)[0]!).trim();

/**
 * The agent kind of a process, or ''. We look only at the program itself: the name (claude.exe), the first word of the command line,
 * the command after cmd /c, and the script right after a known interpreter (node …\codex.js, node …\@anthropic-ai\claude-code\cli.js).
 * A file in the arguments of some other program is not an agent: "notepad C:\tools\codex.js", "less …\claude-code\README.md" (review t406, Codex).
 */
export function agentOfProcess(p: Proc) {
  const base = (/** @type @type {string} */ s: string) => path.basename(s).toLowerCase().replace(EXT, '');
  const byName = KIND_BY_CMD.get(base(p.name));
  if (byName) return byName;
  // Empty words come from cmd's doubled quotes: cmd /d /s /c ""…\claude.cmd" ".
  const words = (p.cmd.match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/"/g, '').trim()).filter(Boolean);
  if (!words.length) return '';
  const first = KIND_BY_CMD.get(base(words[0]!));
  if (first) return first;
  if (base(words[0]!) === 'cmd' || base(p.name) === 'cmd') {
    // The command is the rest of the line after /c (/k). If it starts with a quote, cmd strips the first and the last quote (t421):
    // ""C:\Program Files\npm\claude.cmd" " → "C:\Program Files\npm\claude.cmd". Without /s cmd sometimes keeps them, so we look at both forms.
    // With /s it always strips them (t436): the quoted form would give codex also for a foreign C:\Program.exe from cmd /s /c "C:\Program Files\codex.exe".
    const m = /(?:^|\s)\/([ck])(?=\s|")\s*(.*)$/i.exec(p.cmd);
    // cmd /k claude.exe: once claude exits, cmd stays as the shell (t444). The line itself is not an agent; a live claude is found by walking the descendants.
    if (m && m[1]!.toLowerCase() === 'k') return '';
    const rest = m ? m[2]!.trim() : '';
    const strip = m ? /(?:^|\s)\/s(?=\s|$)/i.test(p.cmd.slice(0, m.index)) : false;
    const bare = rest.slice(1).replace(/"([^"]*)$/, '$1');
    const forms = rest.startsWith('"') ? (strip ? [bare] : [bare, rest]) : [rest];
    // "claude.exe && timeout /t 999": claude exited, cmd lives on with timeout; the line itself is not an agent, a live claude is found by walking the descendants (agentUnder).
    for (const f of forms) {
      if (chained(f) || hidden(f)) continue;
      const k = KIND_BY_CMD.get(base(firstWord(f.trim())));
      if (k) return k;
    }
    return '';
  }
  if (!RUNNERS.has(base(words[0]!)) && !RUNNERS.has(base(p.name))) return '';
  // The script is the first word after the interpreter that is not a flag (--no-warnings), not a flag value (--title codex, t421) and not "run" (bun run, deno run).
  let script = '';
  for (let i = 1; i < words.length; i++) {
    const w = words[i]!;
    if (w === 'run' || w === '--') continue;
    if (!w.startsWith('-')) {
      script = w;
      break;
    }
    if (OPT_INLINE.has(w.split('=', 1)[0]!)) return '';
    if (OPT_VALUE.has(w)) i++;
  }
  if (!script) return '';
  const k = KIND_BY_CMD.get(base(script));
  if (k) return k;
  for (const [re, id] of PACKAGES) {
    const a = BY_ID.get(id);
    if (a && re.test(script)) return kindOfAgent(a);
  }
  return '';
}

/**
 * The agent nearest to the shell among its descendants (claude.exe is a child of powershell.exe; codex.cmd → cmd.exe → node.exe → codex.exe).
 * A descendant must be younger than its parent: Windows reuses pids, so a process whose long-dead parent had the shell's pid is not the shell's.
 */
function agentUnder(kids: Map<number, Proc[]>, root: Proc) {
  const seen = new Set([root.pid]);
  let level = [root];
  for (let depth = 0; depth < 6 && level.length; depth++) {
    /** @type @type {Proc[]} */
    const next: Proc[] = [];
    for (const parent of level) {
      for (const c of kids.get(parent.pid) || []) {
        if (seen.has(c.pid) || c.born < parent.born) continue;
        seen.add(c.pid);
        const k = agentOfProcess(c);
        if (k) return k;
        next.push(c);
      }
    }
    level = next;
  }
  return '';
}

/** @type @type {{ p: import('child_process').ChildProcess, buf: string, rows: string[], wait: ((rows: string[] | null) => void)[] } | null} */
let worker: {
  p: import('child_process').ChildProcess;
  buf: string;
  rows: string[];
  wait: ((rows: string[] | null) => void)[];
} | null = null;
/** @type @type {NodeJS.Timeout | null} */
let workerIdle: NodeJS.Timeout | null = null;
// The end-of-reply marker line: it is assembled inside PowerShell, so it does not appear whole in PowerShell's input, nor in other programs' command lines.
const MARK_A = `@@t406-${process.pid}`;
const MARK_B = `-${Date.now().toString(36)}`;
const PS_QUERY =
  'Get-CimInstance Win32_Process -Property Name,ParentProcessId,ProcessId,CreationDate,CommandLine | ForEach-Object { ' +
  '$t = 0; if ($_.CreationDate) { $t = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; ' +
  "\"$($_.ProcessId)|$($_.ParentProcessId)|$t|$($_.Name)|$($_.CommandLine -replace '[\\r\\n]', ' ')\" }; " +
  `'${MARK_A}' + '${MARK_B}'`;

function stopWorker() {
  if (workerIdle) {
    clearTimeout(workerIdle);
    workerIdle = null;
  }
  const w = worker;
  worker = null;
  if (!w) return;
  for (const f of w.wait.splice(0)) f(null);
  try {
    w.p.stdin && w.p.stdin.end();
  } catch {}
  try {
    w.p.kill();
  } catch {}
}

/** The table rows from the live PowerShell; no reply within QUERY_MS, or a crash, gives null. */
function psRows(): Promise<string[] | null> {
  if (!worker) {
    const exe = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', '-'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const w = { p, buf: '', rows: [] as string[], wait: [] as ((rows: string[] | null) => void)[] };
    worker = w;
    p.on('error', () => {
      if (worker === w) stopWorker();
    });
    p.on('exit', () => {
      if (worker === w) stopWorker();
    });
    p.stdin?.on('error', () => {});
    p.stdout?.setEncoding('utf8');
    p.stdout?.on('data', (/** @type @type {string} */ d: string) => {
      w.buf += d;
      const parts = w.buf.split(/\r?\n/);
      w.buf = parts.pop() || '';
      for (const line of parts) {
        if (line === MARK_A + MARK_B) {
          const f = w.wait.shift();
          const rows = w.rows;
          w.rows = [];
          if (f) f(rows);
        } else w.rows.push(line);
      }
    });
    p.stdin?.write('[Console]::OutputEncoding = [Text.Encoding]::UTF8\n');
  }
  const w = worker;
  if (workerIdle) clearTimeout(workerIdle);
  workerIdle = setTimeout(stopWorker, WORKER_IDLE_MS);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (worker === w) stopWorker();
      resolve(null);
    }, QUERY_MS);
    w.wait.push((rows) => {
      clearTimeout(timer);
      resolve(rows);
    });
    w.p.stdin?.write(PS_QUERY + '\n');
  });
}

/** The process table: on Windows through PowerShell, on macOS through ps. Null if it could not be read. */
async function processTable(): Promise<Proc[] | null> {
  if (process.platform === 'win32') {
    const rows = await psRows();
    if (!rows) return null;
    /** @type @type {Proc[]} */
    const out: Proc[] = [];
    for (const line of rows) {
      const m = /^(\d+)\|(\d+)\|(\d+)\|([^|]*)\|(.*)$/.exec(line);
      if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]), born: Number(m[3]), name: m[4]!, cmd: m[5]! });
    }
    return out.length ? out : null;
  }
  return new Promise((resolve) => {
    execFile('ps', ['-axo', 'pid=,ppid=,args='], { maxBuffer: 16 << 20, timeout: QUERY_MS }, (err, stdout) => {
      if (err) {
        resolve(null);
        return;
      }
      /** @type @type {Proc[]} */
      const out: Proc[] = [];
      for (const line of String(stdout).split('\n')) {
        const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
        if (m)
          out.push({ pid: Number(m[1]), ppid: Number(m[2]), born: 0, name: m[3]!.split(/\s+/)[0] || '', cmd: m[3]! });
      }
      resolve(out.length ? out : null);
    });
  });
}

/** Terminal id to the kind of agent recognised in it now. Terminal tabs only. */
const running = new Map();
/** @type @type {Set<(sids: string[]) => void>} */
const runningSubs: Set<(sids: string[]) => void> = new Set();
/** @type @type {{ sessions: () => Promise<any[]>, log: (m: string) => void } | null} */
let shellCtx: { sessions: () => Promise<any[]>; log: (m: string) => void } | null = null;
const wanted = new Set();
let wantAll = false;
let lastAll = 0;
/** @type @type {NodeJS.Timeout | null} */
let checkTimer: NodeJS.Timeout | null = null;
let checkAt = 0;
let checking = false;
let checkAgain = false;
/** The delay before the retry if the table fails to read again (t420): it doubles up to SHELL_POLL_MAX_MS; after a successful read it is SHELL_POLL_MS. */
let retryMs = SHELL_POLL_MS;
/** When the current retry is due (t435): an earlier failure, a paste or Enter does not move the series. 0 means no failure. */
let retryAt = 0;

/** If the table was read, the delay starts over; if not, set the retry time, and the next one is twice as long. */
function nextPoll(read: boolean) {
  if (read) {
    retryMs = SHELL_POLL_MS;
    retryAt = 0;
    return SHELL_POLL_MS;
  }
  const now = Date.now();
  // A timer fires on time or later; 50 ms allows for clock jitter.
  if (now < retryAt - 50) return retryAt - now;
  const ms = retryMs;
  retryMs = Math.min(retryMs * 2, SHELL_POLL_MAX_MS);
  retryAt = now + ms;
  return ms;
}

/** A terminal tab: the kind is not claude, not codex and not a catalog agent (like kindOf in terminals.js). */
export function isShell(s: any) {
  const k = String((s.meta && s.meta.kind) || '');
  return k !== 'claude' && k !== 'codex' && !(k.startsWith('agent:') && extra(k.slice(6)));
}

/** A check no later than ms from now. */
function scheduleCheck(ms: number) {
  const at = Date.now() + ms;
  if (checkTimer && checkAt <= at) return;
  if (checkTimer) clearTimeout(checkTimer);
  checkAt = at;
  checkTimer = setTimeout(() => {
    checkTimer = null;
    checkShells();
  }, ms);
}

/**
 * If the table was not read, we do not count an agent in these terminals: a stale "agent is there" is more dangerous (the screenshot would go into the shell).
 */
function forget(sids: string[], changed: string[]) {
  for (const sid of sids) {
    if (!running.has(sid)) continue;
    running.delete(sid);
    changed.push(sid);
    shellCtx?.log(`терминал ${sid}: таблица процессов не прочитана — агент во вкладке не считается`);
  }
}

/** What was recognised changed: notify the subscribers. */
function tell(changed: string[]) {
  if (changed.length)
    for (const cb of [...runningSubs]) {
      try {
        cb(changed);
      } catch (err) {
        shellCtx?.log(`агент в терминале: подписчик упал: ${err}`);
      }
    }
}

/**
 * The agent in terminal s right now, from a fresh process table, without waiting for the polling (before pasting a screenshot and a description).
 * If the table was not read, ''. What is recognised is updated along the way.
 */
export async function agentNow(s: { sid: string; pid?: number }): Promise<string> {
  return (await agentRead(s)) || '';
}

/**
 * The same, but a failure is visible (t1607): if the table was not read, the result is null, not "no agent". A row label built from '' would call the tab a human's.
 * have - an already read table (t1655): the row label reads it once for the whole check.
 */
export async function agentRead(s: { sid: string; pid?: number }, have?: Proc[]): Promise<string | null> {
  const rows = s.pid ? have || (await processTable().catch(() => null)) : null;
  let k = '';
  if (rows) {
    /** @type @type {Map<number, Proc[]>} */
    const kids: Map<number, Proc[]> = new Map();
    for (const r of rows) {
      const a = kids.get(r.ppid);
      if (a) a.push(r);
      else kids.set(r.ppid, [r]);
    }
    const root = rows.find((r) => r.pid === s.pid);
    k = root ? agentUnder(kids, root) : '';
  }
  const was = running.get(s.sid) || '';
  if (k !== was) {
    if (k) running.set(s.sid, k);
    else running.delete(s.sid);
    shellCtx?.log(
      `терминал ${s.sid}: агент во вкладке ${was || 'нет'} → ${k || 'нет'}${rows ? '' : ' (таблица процессов не прочитана)'}`,
    );
    tell([s.sid]);
  }
  // The table reads again, and after the failure the other terminals were forgotten: look at them at once, do not wait up to 5 minutes for a retry (t435).
  if (rows && wantAll) scheduleCheck(0);
  if (!rows) wantAll = true;
  // Without a pid the table was not read; that is not a failure, so the delay does not grow.
  const ms = s.pid ? nextPoll(!!rows) : retryMs;
  if (running.size || !rows) scheduleCheck(ms);
  return s.pid && !rows ? null : k;
}

/**
 * Which tab a kermach command was really started from (t1655): the row label does not trust the tab id from the client's environment.
 * From the command's process we walk up the parents to the tab's process. The client declares the pid, so the process must be a live kermach.js command:
 * the shell pid of another tab will not do. A parent younger than its child means another process has taken the pid, and the chain breaks.
 * A parent missing from the Windows table is how Git Bash breaks: an sh script replaces the bash copy, and sh.exe keeps the pid of the dead copy. Then msysTable names the parent.
 * @param pid the command's process
 * @returns sid '' - the command is not from a tab, trail - where the chain broke; null - the table was not read
 */
export async function callerTab(
  pid: string | number,
  tabs: { sid: string; pid?: number; alive?: boolean }[],
): Promise<{ sid: string; rows: Proc[]; trail?: string } | null> {
  const rows = await processTable().catch(() => null);
  if (!rows) return null;
  const by = new Map(rows.map((r) => [r.pid, r]));
  const of = new Map(tabs.filter((t) => t && t.pid && t.alive !== false).map((t) => [t.pid, t.sid]));
  let p = by.get(Number(pid));
  if (!p) return { sid: '', rows, trail: `процесса ${pid} нет в таблице` };
  // dist\bin\kermach.cjs since Migration 04 S9 (bin\lib\kermach.js before it; the wrappers in bin\ start the script).
  if (!/[\\/]kermach\.c?js(["\s]|$)/i.test(p.cmd)) return { sid: '', rows, trail: `${p.pid} ${p.name}: не kermach.js` };
  const trail = [];
  /** @type @type {{ byWin: Map<number, { cyg: number, ppid: number }>, byCyg: Map<number, number> } | null | undefined} */
  let ms: { byWin: Map<number, { cyg: number; ppid: number }>; byCyg: Map<number, number> } | null | undefined;
  /** @type @type {Proc | null} */
  let child: Proc | null = null;
  for (let depth = 0; p && depth < 64; depth++) {
    const sid = of.get(p.pid);
    if (sid) return { sid, rows };
    trail.push(`${p.pid} ${p.name}`);
    let up = by.get(p.ppid);
    if (!up && process.platform === 'win32') {
      if (ms === undefined) ms = await msysTable();
      // sh.exe replaced itself with an ordinary program (exec in the kermach wrapper): in Git's table its pid is given to that program, while sh.exe itself only waits for it in Windows.
      const me: { cyg: number; ppid: number } | undefined = ms
        ? ms.byWin.get(p.pid) || (child ? ms.byWin.get(child.pid) : undefined)
        : undefined;
      const win: number | undefined = me && ms ? ms.byCyg.get(me.ppid) : undefined;
      up = win ? by.get(win) : undefined;
      if (up) trail.push('через ps Git');
    }
    if (!up) {
      trail.push(`родителя ${p.ppid} нет в таблице`);
      break;
    }
    if (up === p || up.born > p.born) {
      trail.push(`родитель ${up.pid} моложе`);
      break;
    }
    child = p;
    p = up;
  }
  return { sid: '', rows, trail: trail.join(' < ') };
}

/**
 * The Git Bash process table (t1655): the pid in Git, its parent's pid in Git, and the pid in Windows. Each Git installation sees only its own processes.
 * We take ps.exe only from Git installation folders: a path from another process's command line must not be run, since the process writes it itself.
 * If Git is elsewhere, or ps is missing or did not answer, the result is null: the chain breaks and the label will be "[no tab]" (a UI string).
 */
function msysTable(): Promise<{
  byWin: Map<number, { cyg: number; ppid: number }>;
  byCyg: Map<number, number>;
} | null> {
  const roots = [
    process.env.ProgramW6432,
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
  ];
  const exe = roots
    .filter(Boolean)
    .map((r) => path.join(r as string, 'Git', 'usr', 'bin', 'ps.exe'))
    .find((f) => fs.existsSync(f));
  if (!exe) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(exe, ['-e'], { windowsHide: true, timeout: 3000, maxBuffer: 1 << 24 }, (e, out) => {
      if (e) return resolve(null);
      const byWin = new Map();
      const byCyg = new Map();
      // Columns PID PPID PGID WINPID; a state letter may precede PID. Further on comes the time, which has a different number of columns for old processes, so we do not parse it.
      for (const l of String(out).split(/\r?\n/)) {
        const m = /^[\sA-Z]*?(\d+)\s+(\d+)\s+\d+\s+(\d+)\s/.exec(l);
        if (!m) continue;
        byWin.set(Number(m[3]), { cyg: Number(m[1]), ppid: Number(m[2]) });
        byCyg.set(Number(m[1]), Number(m[3]));
      }
      resolve({ byWin, byCyg });
    });
  });
}

async function checkShells() {
  if (checking) {
    checkAgain = true;
    return;
  }
  checking = true;
  /** @type @type {string[]} */
  const changed: string[] = [];
  let failed = false;
  let read = false;
  try {
    const shells = shellCtx ? (await shellCtx.sessions()).filter((s) => s.pid && isShell(s)) : [];
    const alive = new Set(shells.map((s) => s.sid));
    for (const sid of [...running.keys()])
      if (!alive.has(sid)) {
        running.delete(sid);
        changed.push(sid);
      }
    const look = shells.filter((s) => wantAll || wanted.has(s.sid) || running.has(s.sid));
    wanted.clear();
    wantAll = false;
    // Nothing to look at, so the series of failures is interrupted: the next failure starts again from 10 s (t435).
    if (!look.length) {
      retryMs = SHELL_POLL_MS;
      retryAt = 0;
    }
    const rows = look.length ? await processTable() : null;
    if (rows) {
      read = true;
      /** @type @type {Map<number, Proc[]>} */
      const kids: Map<number, Proc[]> = new Map();
      for (const r of rows) {
        const a = kids.get(r.ppid);
        if (a) a.push(r);
        else kids.set(r.ppid, [r]);
      }
      const byPid = new Map(rows.map((r) => [r.pid, r]));
      for (const s of look) {
        const root = byPid.get(s.pid);
        const k = root ? agentUnder(kids, root) : '';
        const was = running.get(s.sid) || '';
        // The daemon knows something different (t1858): an old daemon does not send the runs field, so we do not compare with it.
        if (k === was) {
          if (typeof s.runsKind === 'string' && s.runsKind !== k) changed.push(s.sid);
          continue;
        }
        if (k) running.set(s.sid, k);
        else running.delete(s.sid);
        changed.push(s.sid);
        shellCtx?.log(`терминал ${s.sid}: агент во вкладке ${was || 'нет'} → ${k || 'нет'}`);
      }
    } else if (look.length) {
      forget(
        look.map((s) => s.sid),
        changed,
      );
      failed = true;
    }
  } catch (err) {
    // The channel to the daemon broke in the middle of the tab-list request (client.js rejects pending requests): the journal line that the connection to the daemon was lost
    // is already written by daemon-link.js; this is neither a polling failure nor a process-table failure (t650). Agents are forgotten the same way, until the link returns.
    if ((err as any)?.message === 'канал к демону закрыт')
      shellCtx?.log(
        'агент в терминале: канал к демону закрыт посреди опроса, агенты во вкладках забыты до новой связи',
      );
    else shellCtx?.log(`агент в терминале: таблица процессов не прочитана: ${err}`);
    forget([...running.keys()], changed);
    failed = true;
  }
  checking = false;
  tell(changed);
  // If it was not read, try all terminals again after a delay (t420): a forgotten agent returns when the table reads again.
  if (failed) wantAll = true;
  const ms = failed || read ? nextPoll(read) : SHELL_POLL_MS;
  if (checkAgain) {
    checkAgain = false;
    scheduleCheck(0);
  } else if (running.size || failed) scheduleCheck(ms);
}

/**
 * Start recognising agents in terminals. sessions is the daemon's list (with pid). Once per process.
 */
export function watchShells(c: {
  sessions: () => Promise<any[]>;
  log: (m: string) => void;
  /** The program's will-quit (Electron's app.on): the caller has Electron, this module does not. */
  onQuit: (fn: () => void) => void;
}) {
  if (shellCtx) return;
  shellCtx = c;
  c.onQuit(stopWorker);
}

/** Enter, Ctrl+C or Ctrl+D was pressed in a terminal: an agent may have started or exited. */
export function pokeShell(sid: string) {
  wanted.add(sid);
  scheduleCheck(700);
  setTimeout(() => {
    wanted.add(sid);
    scheduleCheck(0);
  }, 3000);
}

/** A window or the project list opened: look at all terminals, no more often than every SHELL_ALL_MS. */
export function pokeShells() {
  if (Date.now() - lastAll < SHELL_ALL_MS) return;
  lastAll = Date.now();
  wantAll = true;
  scheduleCheck(0);
}

/** The kind of agent recognised in terminal sid, or ''. */
export const runningIn = (sid: string) => running.get(sid) || '';

/** The recognised agent changed: cb receives the terminal ids. */
export function onRunning(cb: (sids: string[]) => void) {
  runningSubs.add(cb);
  return () => {
    runningSubs.delete(cb);
  };
}

let registered = false;

/** Once per process, after settings.register. */
export function register(c: { log: (m: string) => void }) {
  if (registered) return;
  registered = true;
  serveAgents(c, { listAsync, named });
}

/** An agent for a plugin: found and enabled, prompt says whether it takes a first message. */
const forPlugin = (all: ReturnType<typeof list>) =>
  all
    .filter((a) => a.found && a.enabled)
    .map((a) => ({ id: a.id, title: a.title, prompt: promptFlag(a.id) !== false }));

/**
 * A plugin's ctx.agents() (t1190, t1275): a promise of the list. then, catch, finally and await run asynchronously, without list().
 * The old synchronous use (ctx.agents().map(...), .length, [0]) gets the array from the old synchronous search
 * (130-180 ms of the main process, as before t1190) and one line in the plugin's journal with a hint about await, instead of a TypeError.
 */
export function pluginAgents(log: (text: string) => void) {
  const p = listAsync().then(forPlugin);
  /** @type @type {ReturnType<typeof forPlugin> | null} */
  let arr: ReturnType<typeof forPlugin> | null = null;
  const legacy = () => {
    if (!arr) {
      arr = forPlugin(list());
      log(
        'ctx.agents() вызван без await: список собран синхронно, главный процесс стоял. Пишите const list = await ctx.agents() (docs/для-агентов/плагин.md)',
      );
    }
    return arr;
  };
  return new Proxy(p, {
    get(t, k) {
      if (k === 'then' || k === 'catch' || k === 'finally') return t[k].bind(t);
      if (k === Symbol.toStringTag) return 'Promise';
      const a = legacy();
      const v = Reflect.get(a, k);
      return typeof v === 'function' ? v.bind(a) : v;
    },
    has: (t, k) => k === 'then' || k === 'catch' || k === 'finally' || Reflect.has(legacy(), k),
  });
}
