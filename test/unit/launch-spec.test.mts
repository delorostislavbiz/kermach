// The launch spec of a tab (main/terminals/launch-spec.ts, docs/main-design.md §2.3, Migration 04 part B): given fake
// ports, the exact command line, meta and environment of each kind (claude, codex, credits, shell, grok, agy) and the
// plugin's parameters (args, mcp, cwd, env, prompt, resume, agent, the folders outside the project). The spec reads
// nothing of the machine itself: the last block checks its file for it.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { ruT } from './ru-texts.mts';
import {
  AUTO_DIR,
  COPY_DIR,
  LINK_DIR,
  launchSpec,
  type Found,
  type LaunchPorts,
} from '../../main/terminals/launch-spec.ts';

const ID = '0f6a3e0e-1d2b-4c5d-8e9f-0a1b2c3d4e5f';
const ID2 = '7c1e2d3f-4a5b-4c6d-9e8f-1a2b3c4d5e6f';
const PROJECT = path.resolve('/work/proj');
const DATA = path.resolve('/data');
const HOME = path.resolve('/home/u');
const CLAUDE: Found = { file: 'C:/bin/claude.exe', pre: [] };
const HINT = ['--append-system-prompt', 'kermach hint'];
const CODEX_CMD: Found = { file: 'cmd.exe', pre: ['/d', '/c', 'C:/npm/codex.cmd'] };
const CODEX_JS: Found = { file: 'C:/node/node.exe', pre: ['C:/npm/node_modules/@openai/codex/bin/codex.js'] };
const NOTIFY = [
  '-c',
  'tui.notifications=true',
  '-c',
  'tui.notification_method=osc9',
  '-c',
  'tui.notification_condition=always',
  '-c',
  'check_for_update_on_startup=false',
];

/** What the fake machine holds; each test changes what it needs. */
type Machine = {
  programs: Record<string, Found>;
  files: Record<string, string>;
  dirs: Set<string>;
  copies: Set<string>;
  real: Record<string, string>;
  env: Record<string, string>;
  platform: string;
  uuids: string[];
  conversations: Set<string>;
  agents: { name: string; mode: string }[];
  apiKey: boolean;
  dataDir: string | null;
  noDaemon: boolean;
  alive: boolean;
  written: { dir: string; file: string; text: string }[];
};

function machine(o: Partial<Machine> = {}): Machine {
  return {
    programs: { claude: CLAUDE, codex: CODEX_CMD, node: { file: 'C:/node/node.exe', pre: [] } },
    files: {},
    dirs: new Set([PROJECT]),
    copies: new Set(),
    real: {},
    env: { SystemRoot: 'C:\\Windows' },
    platform: 'win32',
    uuids: [ID],
    conversations: new Set(),
    agents: [],
    apiKey: true,
    dataDir: DATA,
    noDaemon: true,
    alive: true,
    written: [],
    ...o,
  };
}

/** Fake ports over a fake machine: no file, process or environment of this computer is read. */
function ports(m: Machine): LaunchPorts {
  return {
    findProgram: (n) => m.programs[n] || null,
    notFound: (names) => `нет ${names.join(', ')} в PATH`,
    readText: (f) => {
      if (!(f in m.files)) throw new Error(`ENOENT ${f}`);
      return m.files[f]!;
    },
    isDir: (p) => (m.dirs.has(p) ? true : p in m.files ? false : null),
    realpath: (p) => {
      if (p in m.real) return m.real[p]!;
      if (m.dirs.has(p)) return p;
      throw new Error(`ENOENT ${p}`);
    },
    writeAtomic: (dir, file, text) => {
      m.written.push({ dir, file, text });
    },
    dirAlive: () => m.alive,
    copyAt: (project, dir) => (project === PROJECT && m.copies.has(String(dir)) ? String(dir) : null),
    randomUUID: () => {
      const u = m.uuids.shift();
      if (!u) throw new Error('no uuid left');
      return u;
    },
    env: (n) => m.env[n],
    platform: () => m.platform,
    execPath: () => 'C:/Kermach/Kermach.exe',
    homedir: () => HOME,
    withHint: (kind, found) => (kind === 'claude' ? { file: found.file, pre: [...found.pre, ...HINT] } : found),
    codexDirect: (found) => (found === CODEX_CMD ? CODEX_JS : found),
    codexNoDaemon: () => (m.noDaemon ? ['--no-daemon'] : []),
    withExtra: (how, extra, prompt) => ({ file: how.file, args: [...how.args, ...extra, ...(prompt ? [prompt] : [])] }),
    claudeHome: () => path.join(HOME, '.claude'),
    hasConversation: (id, kind) => m.conversations.has(`${kind} ${id.toLowerCase()}`),
    conversationsDir: () => path.join(HOME, '.claude', 'projects'),
    codexSessionsDir: () => path.join(HOME, '.codex', 'sessions'),
    namedAgents: () => m.agents,
    agentNameOk: (s) => typeof s === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(s),
    agentLaunch: (id) =>
      id === 'grok'
        ? { file: 'C:/bin/grok.exe', args: [] }
        : id === 'antigravity'
          ? { file: 'C:/bin/agy.exe', args: ['--tui'] }
          : { error: `неизвестный агент: ${id}` },
    promptFlag: (id) => (id === 'antigravity' ? '-p' : id === 'grok' ? false : ''),
    agentTitle: (id) => (id === 'grok' ? 'Grok' : undefined),
    apiKeySet: () => m.apiKey,
    dataDir: () => m.dataDir,
    creditsTab: () => 'C:/Kermach/daemon/credits-tab.js',
    tabEnv: (p, env) => ({ ...env, KERMACH_PROJECT: p.id }),
    t: ruT,
  };
}

const spec = (m: Machine = machine()) => launchSpec(ports(m));

describe('the launch spec: Claude', () => {
  it('a new tab: the hint, the hooks, the name, a fresh conversation number', () => {
    expect(spec().launchWith('claude', undefined, 'H.json', null, '', null, [], false, 'proj · Claude')).toEqual({
      file: 'C:/bin/claude.exe',
      args: [...HINT, '--settings', 'H.json', '--name', 'proj · Claude', '--session-id', ID],
      meta: { kind: 'claude', claudeSessionId: ID },
    });
  });

  it('a continued tab with an agent, without permission questions and its own context window', () => {
    const ag = { name: 'reviewer', mode: 'plan' };
    expect(spec().launchWith('claude', ID2, 'H.json', null, '', ag, [], true, 'n', [], '400000')).toEqual({
      file: 'C:/bin/claude.exe',
      args: [
        ...HINT,
        '--settings',
        'H.json',
        '--name',
        'n',
        '--autocompact',
        '400000',
        '--resume',
        ID2,
        '--agent',
        'reviewer',
        '--dangerously-skip-permissions',
      ],
      meta: {
        kind: 'claude',
        claudeSessionId: ID2,
        agent: 'reviewer',
        agentMode: 'plan',
        bypass: '1',
        ctxRun: '400000',
      },
    });
  });

  it('a mode without an agent gives only --permission-mode; a bad context window is left out', () => {
    const r = spec().launchWith(
      'claude',
      undefined,
      '',
      null,
      '',
      { name: '', mode: 'default' },
      [],
      false,
      '',
      [],
      '99',
    );
    expect(r).toEqual({
      file: 'C:/bin/claude.exe',
      args: [...HINT, '--session-id', ID, '--permission-mode', 'default'],
      meta: { kind: 'claude', claudeSessionId: ID, agentMode: 'default' },
    });
  });

  it('no claude in PATH: the reason', () => {
    const m = machine({ programs: {} });
    expect(spec(m).launchWith('claude', undefined, '', null, '')).toEqual({
      error: 'Claude Code не найден: нет claude в PATH.',
    });
  });

  it('the plugin arguments, the MCP flags and a one-word first message (with a space, t1211) go last', () => {
    const r = spec().launchWith(
      'claude',
      undefined,
      '',
      { args: ['--model', 'haiku'], mcp: ['files'] },
      'hello',
      null,
      [],
      false,
      '',
      ['--strict-mcp-config', '--mcp-config=M.json'],
    );
    expect(r).toEqual({
      file: 'C:/bin/claude.exe',
      args: [...HINT, '--session-id', ID, '--model', 'haiku', '--strict-mcp-config', '--mcp-config=M.json', 'hello '],
      meta: { kind: 'claude', claudeSessionId: ID, extra: { args: ['--model', 'haiku'], mcp: ['files'] } },
      env: undefined,
    });
    const slash = spec().launchWith('claude', ID, '', null, '/init');
    expect('args' in slash && slash.args.at(-1)).toBe('/init');
  });
});

describe('the launch spec: Codex', () => {
  it('a new tab without the hook: the .cmd as found, --no-daemon, the notifications', () => {
    expect(spec().launchWith('codex', undefined, '', null, '', null, [])).toEqual({
      file: 'cmd.exe',
      args: ['/d', '/c', 'C:/npm/codex.cmd', '--no-daemon', ...NOTIFY],
      meta: { kind: 'codex' },
    });
  });

  it('a continued tab with the hook: unwrapped past cmd.exe, the resume subcommand first, the number last', () => {
    const hook = ['-c', 'hooks.SessionStart="node h.js"'];
    expect(spec().launchWith('codex', ID, '', null, '', null, hook)).toEqual({
      file: 'C:/node/node.exe',
      args: [...CODEX_JS.pre, 'resume', '--no-daemon', ...NOTIFY, ...hook, ID],
      meta: { kind: 'codex', codexSessionId: ID },
    });
  });

  it('an old Codex without --no-daemon (t1759)', () => {
    const r = spec(machine({ noDaemon: false })).launchWith('codex', undefined, '', null, '', null, []);
    expect('args' in r && r.args).toEqual(['/d', '/c', 'C:/npm/codex.cmd', ...NOTIFY]);
  });

  it('no codex: the reason', () => {
    expect(spec(machine({ programs: {} })).launchWith('codex', undefined, '', null, '')).toEqual({
      error: 'Codex не найден: нет codex в PATH.',
    });
  });
});

describe('the launch spec: credits, Terminal, system agents', () => {
  it('credits on Windows: the person’s Node runs the wrapper with the data folder and a fresh number', () => {
    expect(spec().launchWith('credits', undefined, 'H.json', null, '', null, [], true)).toEqual({
      file: 'C:/node/node.exe',
      args: ['C:/Kermach/daemon/credits-tab.js', '--data', DATA, '--session', ID, '--hooks', 'H.json', '--bypass'],
      meta: { kind: 'credits', claudeSessionId: ID, bypass: '1' },
    });
  });

  it('credits elsewhere: the program’s own binary as Node; a card adds --card, the plugin env goes over the kind’s', () => {
    const r = spec(machine({ platform: 'darwin' })).launchWith('credits', ID, '', { env: { KERMACH_CARD: 't1' } }, '');
    expect(r).toEqual({
      file: 'C:/Kermach/Kermach.exe',
      args: ['C:/Kermach/daemon/credits-tab.js', '--data', DATA, '--session', ID, '--resume', '--card'],
      meta: { kind: 'credits', claudeSessionId: ID, extra: { env: { KERMACH_CARD: 't1' } } },
      env: { ELECTRON_RUN_AS_NODE: '1', KERMACH_CARD: 't1' },
    });
  });

  it('credits without a key, and without Node on Windows', () => {
    expect(spec(machine({ apiKey: false })).launchWith('credits', undefined, '', null, '')).toEqual({
      error: 'Ключ API не задан: «Настройки» → «Кредиты API».',
    });
    expect(spec(machine({ programs: {} })).launchWith('credits', undefined, '', null, '')).toEqual({
      error: 'Для вкладки на кредитах нужен Node.js: нет node в PATH.',
    });
  });

  it('Terminal: PowerShell 5.1 with UTF-8 on Windows, the login shell on macOS', () => {
    expect(spec().launchWith('shell', undefined, '', null, '')).toEqual({
      file: path.join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoLogo', '-NoExit', '-Command', '$OutputEncoding = [Text.UTF8Encoding]::new($false)'],
      meta: { kind: 'shell' },
    });
    const mac = machine({ platform: 'darwin', env: { SHELL: '/bin/bash' } });
    expect(spec(mac).launchWith('shell', undefined, '', null, '')).toEqual({
      file: '/bin/bash',
      args: ['-l'],
      meta: { kind: 'shell' },
    });
    expect(spec(machine({ platform: 'darwin', env: {} })).launchWith('shell', undefined, '', null, '')).toEqual({
      file: '/bin/zsh',
      args: ['-l'],
      meta: { kind: 'shell' },
    });
  });

  it('Grok: the model goes into GROK_CONFIG, only --resume stays in the command (t576, t1118)', () => {
    const s = spec();
    const ex = s.checkExtra('agent:grok', { args: ['--model', 'grok-4', '--resume', ID] }, { path: PROJECT });
    expect(ex).toEqual({
      x: { args: ['--model', 'grok-4', '--resume', ID] },
      prompt: '',
      title: '',
      ag: null,
      resume: '',
      agentSkipped: '',
      mcpArgs: [],
      ask: false,
    });
    if ('error' in ex) throw new Error(ex.error);
    expect(s.launchWith('agent:grok', undefined, '', ex.x, '')).toEqual({
      file: 'C:/bin/grok.exe',
      args: ['--resume', ID],
      meta: { kind: 'agent:grok', extra: { args: ['--model', 'grok-4', '--resume', ID] } },
      env: { GROK_CONFIG: '{"models":{"default":"grok-4"}}' },
    });
  });

  it('Grok: the program’s GROK_CONFIG is merged; one that is not a JSON object is refused before the daemon', () => {
    const m = machine({ env: { GROK_CONFIG: '{"theme":"dark","models":{"fast":"x"}}' } });
    const r = spec(m).launchWith('agent:grok', undefined, '', { args: ['--reasoning-effort', 'high'] }, '');
    expect('env' in r && r.env).toEqual({
      GROK_CONFIG: '{"theme":"dark","models":{"fast":"x","default_reasoning_effort":"high"}}',
    });
    expect('args' in r && r.args).toEqual([]);
    const bad = machine({ env: { GROK_CONFIG: '[1]' } });
    const ex = spec(bad).checkExtra('agent:grok', { args: ['--model', 'grok-4'] }, { path: PROJECT });
    expect(ex).toEqual({
      error:
        'GROK_CONFIG в окружении — не JSON-объект: модель и усилие Grok добавить в него нельзя, уберите переменную или исправьте её',
    });
  });

  it('Grok takes no first message at launch', () => {
    expect(spec().checkExtra('agent:grok', { prompt: 'do it' }, { path: PROJECT })).toEqual({
      error: 'Grok не берёт первое сообщение при запуске: задание вводят во вкладке после старта.',
    });
  });

  it('Antigravity (agy): its own model and conversation flags, the first message after its own flag', () => {
    const s = spec();
    const o = { args: ['--model', 'gemini-3', '--conversation', ID], prompt: 'fix the test' };
    const ex = s.checkExtra('agent:antigravity', o, { path: PROJECT });
    if ('error' in ex) throw new Error(ex.error);
    expect(ex.prompt).toBe('fix the test');
    expect(s.launchWith('agent:antigravity', undefined, '', ex.x, ex.prompt)).toEqual({
      file: 'C:/bin/agy.exe',
      args: ['--tui', '--model', 'gemini-3', '--conversation', ID, '-p', 'fix the test'],
      meta: { kind: 'agent:antigravity', extra: { args: ['--model', 'gemini-3', '--conversation', ID] } },
      env: undefined,
    });
    expect(s.checkExtra('agent:antigravity', { args: ['--yolo'] }, { path: PROJECT })).toEqual({
      error: 'аргумент --yolo не из списка разрешённых для agent:antigravity',
    });
  });

  it('an unknown system agent: the catalogue’s refusal', () => {
    expect(spec().launchWith('agent:nope', undefined, '', null, '')).toEqual({ error: 'неизвестный агент: nope' });
  });
});

describe('the launch spec: the plugin’s parameters (checkExtra)', () => {
  const s = spec();
  const p = { path: PROJECT };
  const none = { x: null, prompt: '', title: '', ag: null, resume: '', agentSkipped: '', mcpArgs: [] };

  it('nothing: no extra; not an object: a refusal; the bypass mode only from the person', () => {
    expect(s.checkExtra('claude', undefined, p)).toEqual(none);
    expect(s.checkExtra('claude', [], p)).toEqual({ error: 'параметры вкладки: ждал объект' });
    expect(s.checkExtra('claude', { bypass: true }, p)).toEqual({
      error: 'Режим «без вопросов о разрешениях» включает только человек: пункт меню «+» или настройка проекта',
    });
  });

  it('the arguments: the core’s own flags, flags off the list, list flags without =, words without a flag', () => {
    expect(s.checkExtra('claude', { args: ['--dangerously-skip-permissions'] }, p)).toEqual({
      error: 'аргумент --dangerously-skip-permissions ставит ядро само',
    });
    expect(s.checkExtra('codex', { args: ['-Cfoo'] }, p)).toEqual({ error: 'аргумент -Cfoo ставит ядро само' });
    expect(s.checkExtra('claude', { args: ['--foo'] }, p)).toEqual({
      error: 'аргумент --foo не из списка разрешённых для claude',
    });
    expect(s.checkExtra('claude', { args: ['--tools', 'Read'] }, p)).toEqual({
      error: 'аргумент --tools — только в виде --tools=значение: иначе claude возьмёт в список и первое сообщение',
    });
    expect(s.checkExtra('claude', { args: ['hello'] }, p)).toEqual({
      error: 'аргумент hello — не флаг: первое сообщение передаётся полем prompt',
    });
    expect(s.checkExtra('shell', { args: ['-x'] }, p)).toEqual({
      error: 'у вкладки «Терминал» своих аргументов нет: произвольную команду ядро не запускает',
    });
    const ok = s.checkExtra('codex', { args: ['-m', 'gpt-5', '-c', 'model_reasoning_effort=high'] }, p);
    expect('x' in ok && ok.x).toEqual({ args: ['-m', 'gpt-5', '-c', 'model_reasoning_effort=high'] });
  });

  it('MCP servers by name: the file in the data folder from the Claude settings, its flags', () => {
    const m = machine({
      files: {
        [path.join(HOME, '.claude.json')]: JSON.stringify({
          mcpServers: { files: { command: 'shared' } },
          projects: { [PROJECT]: { mcpServers: { files: { command: 'local' } } } },
        }),
      },
    });
    const ex = spec(m).checkExtra('claude', { mcp: ['files', 'files'], args: ['--strict-mcp-config'] }, p);
    const dir = path.join(DATA, 'mcp');
    expect(m.written).toHaveLength(1);
    const w = m.written[0]!;
    expect(w.dir).toBe(dir);
    expect(path.dirname(w.file)).toBe(dir);
    expect(path.basename(w.file)).toMatch(/^[0-9a-f]{16}\.json$/);
    expect(JSON.parse(w.text)).toEqual({ mcpServers: { files: { command: 'local' } } });
    expect(ex).toEqual({
      x: { args: ['--strict-mcp-config'], mcp: ['files'] },
      prompt: '',
      title: '',
      ag: null,
      resume: '',
      agentSkipped: '',
      mcpArgs: [`--mcp-config=${w.file}`],
      ask: false,
    });
    // The same project and list give the same file (revive writes it again).
    spec(m).checkExtra('claude', { mcp: ['files'] }, p);
    expect(m.written[1]!.file).toBe(w.file);
    expect(spec(m).checkExtra('claude', { mcp: ['other'] }, p)).toEqual({
      error: 'MCP-сервера «other» нет в настройках Claude: ни в .claude.json, ни в .mcp.json проекта',
    });
    expect(spec(machine({ dataDir: null })).checkExtra('claude', { mcp: ['files'] }, p)).toEqual({
      error: 'терминалы ещё не готовы',
    });
    expect(s.checkExtra('codex', { mcp: ['files'] }, p)).toEqual({ error: 'mcp — только у вкладки Claude' });
  });

  it('the folder inside the project: it exists, the project folder answers', () => {
    const sub = path.join(PROJECT, 'sub');
    const m = machine({ dirs: new Set([PROJECT, sub]) });
    const ok = spec(m).checkExtra('claude', { cwd: 'sub' }, p);
    expect('x' in ok && ok.x).toEqual({ cwd: sub });
    expect(spec(m).checkExtra('claude', { cwd: 'none' }, p)).toEqual({
      error: `нет папки ${path.join(PROJECT, 'none')}`,
    });
    expect(spec(m).checkExtra('claude', { cwd: '..' }, p)).toEqual({ error: 'папка .. вне папки проекта' });
    expect(spec(machine({ alive: false })).checkExtra('claude', { cwd: 'sub' }, p)).toEqual({
      error: `папка проекта не отвечает: ${PROJECT}`,
    });
  });

  it('the environment: the plugin’s own names, not CLAUDE* and not two names in different case', () => {
    const ok = s.checkExtra('claude', { env: { KERMACH_CARD: 't1', FOO: 'x' } }, p);
    expect('x' in ok && ok.x).toEqual({ env: { KERMACH_CARD: 't1', FOO: 'x' } });
    expect(s.checkExtra('claude', { env: { CLAUDE_CONFIG_DIR: 'x' } }, p)).toEqual({
      error:
        'env: CLAUDE_CONFIG_DIR плагину задавать нельзя — CLAUDE* и ANTHROPIC_* меняют папку разговоров и вход Claude',
    });
    expect(s.checkExtra('claude', { env: { a: '1', A: '2' } }, p)).toEqual({
      error: 'env: две переменные с одним именем в разном регистре',
    });
  });

  it('the first message, the title, the conversation to continue, the Claude agent, the ask mode', () => {
    const m = machine({ conversations: new Set([`claude ${ID}`]), agents: [{ name: 'rev', mode: 'acceptEdits' }] });
    const r = spec(m).checkExtra(
      'claude',
      { prompt: 'go', title: '  Card  ', resume: ID.toUpperCase(), agent: 'rev' },
      p,
    );
    expect(r).toEqual({
      x: null,
      prompt: 'go',
      title: 'Card',
      ag: { name: 'rev', mode: 'acceptEdits' },
      resume: ID,
      agentSkipped: '',
      mcpArgs: [],
      ask: false,
    });
    expect(spec(m).checkExtra('claude', { resume: ID2 }, p)).toEqual({
      error: `разговора Claude ${ID2} нет в ${path.join(HOME, '.claude', 'projects')}`,
    });
    // The agent file is gone but the conversation continues: without --agent, with its name for the journal.
    const gone = spec(m).checkExtra('claude', { resume: ID, agent: 'old' }, p);
    expect('ag' in gone && [gone.ag, gone.agentSkipped]).toEqual([null, 'old']);
    expect(spec(m).checkExtra('claude', { agent: 'old' }, p)).toEqual({
      error: 'агента Claude old нет ни в ~/.claude/agents, ни в .claude\\agents проекта',
    });
    const ask = spec(m).checkExtra('claude', { ask: true, agent: 'rev' }, p);
    expect('ag' in ask && [ask.ag, ask.ask]).toEqual([{ name: 'rev', mode: 'default' }, true]);
    expect(s.checkExtra('shell', { prompt: 'x' }, p)).toEqual({
      error: 'первое сообщение — только у агентов: у «Терминала» его нет',
    });
    expect(s.checkExtra('claude', { prompt: '-x' }, p)).toEqual({
      error: 'первое сообщение не может начинаться с «-»: программа примет его за флаг',
    });
  });

  it('“Continue” of a shared automation (AUTO_DIR): only inside the runs folder, by the real path', () => {
    const runs = path.join(DATA, 'automation-runs');
    const run = path.join(runs, 'r1');
    const m = machine({ dirs: new Set([PROJECT, runs, run]) });
    expect(spec(m).checkExtra('claude', { cwd: run, [AUTO_DIR]: run }, p)).toEqual({
      ...none,
      x: { cwd: run, auto: true },
      ask: false,
    });
    const out = path.resolve('/elsewhere');
    const link = path.join(runs, 'link');
    const m2 = machine({ dirs: new Set([PROJECT, runs, out]), real: { [link]: out } });
    expect(spec(m2).checkExtra('claude', { cwd: link, [AUTO_DIR]: link }, p)).toEqual({
      error: `Папка ${link} — не папка прогона общей автоматизации: настоящий путь ${out} вне ${runs}`,
    });
    expect(spec(m).checkExtra('shell', { cwd: run, [AUTO_DIR]: run }, p)).toEqual({
      error: `Папка ${run} — не папка прогона общей автоматизации: только вкладка Claude`,
    });
  });

  it('“Open in terminal” (LINK_DIR): only Terminal, a full path that exists, even outside the project', () => {
    const dir = path.resolve('/other/folder');
    const m = machine({ dirs: new Set([PROJECT, dir]) });
    expect(spec(m).checkExtra('shell', { cwd: dir, [LINK_DIR]: dir }, p)).toEqual({
      ...none,
      x: { cwd: dir, link: true },
      ask: false,
    });
    expect(spec(m).checkExtra('claude', { cwd: dir, [LINK_DIR]: dir }, p)).toEqual({
      error: `Папка ${dir} — не открыть во вкладке «Терминал»: только вкладка «Терминал»`,
    });
    const gone = path.resolve('/gone');
    expect(spec(m).checkExtra('shell', { cwd: gone, [LINK_DIR]: gone }, p)).toEqual({ error: `нет папки ${gone}` });
  });

  it('the agent of a card in a copy (COPY_DIR): with its model, environment and first message', () => {
    const dir = path.resolve('/copies/t1');
    const s = spec(machine({ dirs: new Set([PROJECT, dir]), copies: new Set([dir]) }));
    const env = { KERMACH_CARD: 't1', KERMACH_BOARD: path.join(PROJECT, '.kermach', 'roadmap') };
    const o = { cwd: dir, [COPY_DIR]: dir, env, args: ['--model', 'sonnet'], prompt: 'do it' };
    expect(s.checkExtra('claude', o, p)).toEqual({
      ...none,
      x: { args: ['--model', 'sonnet'], cwd: dir, copy: true, env },
      prompt: 'do it',
      ask: false,
    });
    const notCopy = (d: unknown) => ({ error: `папка ${String(d)} — не копия этого проекта` });
    const other = path.resolve('/copies/t2');
    expect(s.checkExtra('claude', { ...o, cwd: other, [COPY_DIR]: other }, p)).toEqual(notCopy(other));
    expect(s.checkExtra('claude', { ...o, cwd: other }, p)).toEqual(notCopy(dir));
    // The mark without a folder must not open a tab in the project folder.
    expect(s.checkExtra('claude', { ...o, cwd: undefined, [COPY_DIR]: undefined }, p)).toEqual(notCopy(undefined));
    const notCard = { error: 'в копии проекта открывается только вкладка агента карты, с доской этого проекта' };
    for (const [kind, bad] of [
      ['shell', { ...o, args: undefined, prompt: undefined }],
      ['claude', { ...o, env: undefined }],
      ['claude', { ...o, env: { KERMACH_CARD: 't1' } }],
      ['claude', { ...o, env: { ...env, KERMACH_BOARD: dir } }],
      ['claude', { ...o, env: { ...env, KERMACH_CARD: ' ' } }],
    ] as const)
      expect(s.checkExtra(kind, bad, p)).toEqual(notCard);
  });
});

describe('the launch spec: waking a sleeping tab, the bypass ban', () => {
  it('wakeOf: the Claude command as for revive, with the tab environment; none for other kinds', () => {
    const ex = { x: null, mcpArgs: [] };
    expect(
      spec().wakeOf('claude', ID, { hooksSettings: 'H.json' }, ex, null, false, 'n', { id: 'p1', path: PROJECT }),
    ).toEqual({
      file: 'C:/bin/claude.exe',
      args: [...HINT, '--settings', 'H.json', '--name', 'n', '--resume', ID],
      env: { KERMACH_PROJECT: 'p1' },
      note: 'спит — нажмите клавишу',
    });
    expect(spec().wakeOf('codex', ID, {}, ex, null, false, '', { id: 'p1', path: PROJECT })).toBeUndefined();
    expect(spec().wakeOf('claude', 'not-a-uuid', {}, ex, null, false, '', { id: 'p1', path: PROJECT })).toBeUndefined();
  });

  it('bypassOff: the first settings file with the ban, the managed one under ProgramFiles', () => {
    const ban = JSON.stringify({ permissions: { disableBypassPermissionsMode: 'disable' } });
    const local = path.join(PROJECT, '.claude', 'settings.local.json');
    expect(spec(machine({ files: { [local]: ban } })).bypassOff(PROJECT)).toBe(local);
    const managed = path.join('D:\\PF', 'ClaudeCode', 'managed-settings.json');
    const m = machine({ env: { ProgramFiles: 'D:\\PF' }, files: { [managed]: ban, [local]: ban } });
    expect(spec(m).bypassOff(PROJECT)).toBe(managed);
    expect(spec(machine({ files: { [local]: '{broken' } })).bypassOff(PROJECT)).toBe('');
    expect(spec().bypassOffText('F')).toBe(
      'Режим «без вопросов о разрешениях» запрещён настройками Claude: F (permissions.disableBypassPermissionsMode)',
    );
  });
});

describe('the launch spec is pure', () => {
  const file = path.join(import.meta.dirname, '..', '..', 'main', 'terminals', 'launch-spec.ts');
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('imports only node:path, createHash of node:crypto and the conversation number rule', () => {
    const from = [...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    expect(from.sort((a, b) => String(a).localeCompare(String(b)))).toEqual([
      './conversations.ts',
      'node:crypto',
      'node:path',
    ]);
    expect(code).toMatch(/import \{ createHash \} from 'node:crypto'/);
  });

  it('reads no file, no environment, no clock and no random number by itself', () => {
    for (const bad of [
      /\bprocess\./,
      /\brequire\(/,
      /\bimport\(/,
      /\bfs\./,
      /\bos\./,
      /\bcrypto\./,
      /\bDate\.now\(/,
      /\bMath\.random\(/,
      /\bstate\./,
      /\bi18n\./,
    ])
      expect(code, String(bad)).not.toMatch(bad);
  });
});
