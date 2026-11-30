// @ts-check
// Агенты из системы (t183): программа сама находит установленных CLI-агентов по списку Орки и предлагает включить их в настройках.
// Список и команды — из Орки (ref\orca-out\main\chunks\tui-agent-config-*.js, видимые имена — tui-agent-display-names-*.js).
// Claude и Codex — встроенные: всегда включены, у них свои метки, звук и --resume (terminals.js). Остальные выключены, пока их не включили;
// включённый работает как обычный терминал — без меток и звука: демон считает агентом только meta.kind 'claude' и 'codex' (daemon.js, agent).
// Поиск — при каждом запросе списка и при запуске вкладки, не в цикле: агента удалили — следующий запрос его уже не видит.
// Именованные агенты Claude (t251) — другое: файлы ~/.claude/agents/*.md и <проект>\.claude\agents\*.md. Вкладка — обычный Claude
// (kind 'claude', метки, звук, продолжение) с флагом --agent <имя> (terminals.js). Список читается при каждом открытии меню «+».
const { ipcMain, app } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sender = require('./sender');
const alive = require('./dir-alive');
const settings = require('./settings');
const { findProgram, findProgramsAsync, notFound } = require('./find-program');
const i18n = require('./i18n');

/**
 * Известные агенты. cmd — имена программы по порядку (у Kimi запасное имя), args — что Орка добавляет при запуске.
 * pics — понимает картинку по пути в строке ввода: ему уходят снимок и выбранный элемент со страницы (t38, t39, t416).
 * prompt — как агент берёт первое сообщение при запуске (t576, promptInjectionMode в tui-agent-config Орки): нет поля — последним аргументом;
 * строка — флагом перед текстом; false — только вводом после старта, задание при запуске ядро ему не передаёт. «--» перед текстом
 * (у Орки — grok, prime-agent) не ставим: ядро не пускает первое сообщение с «-» (terminals.js checkExtra), а grok берёт текст аргументом и без него
 * (~\.grok\docs\user-guide\01-getting-started.md: grok "fix the failing auth test").
 * @typedef {{ id: string, title: string, cmd: string[], args: string[], builtin?: boolean, pics?: boolean, prompt?: string | false }} Agent
 * @type {Agent[]}
 */
const CATALOG = [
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
  // hermes у Орки собирает команду сам (hermes-query) — как он берёт задание, не проверено.
  { id: 'hermes', title: 'Hermes', cmd: ['hermes'], args: ['--tui'], prompt: false },
  { id: 'devin', title: 'Devin', cmd: ['devin'], args: [], prompt: false },
  { id: 'kimi', title: 'Kimi', cmd: ['kimi', 'kimi-code'], args: [], prompt: false },
  { id: 'muse', title: 'Muse', cmd: ['muse'], args: ['--trust-workspace'], prompt: false },
  { id: 'zcode', title: 'ZCode', cmd: ['zcode'], args: [], prompt: false },
];
const BY_ID = new Map(CATALOG.map((a) => [a.id, a]));

/** Вкладка нового агента: цвет из палитры макета, значок из icons.js. */
const LOOK = { color: '#20A98C', icon: 'bot' };

/** Агент из каталога, кроме встроенных: у Claude и Codex свои виды вкладок. @param {string} id */
const extra = (id) => { const a = BY_ID.get(id); return a && !a.builtin ? a : null; };

/** Где лежит программа агента; нет ни под одним именем — null. @param {Agent} a */
function find(a) {
  for (const name of a.cmd) {
    const p = findProgram(name);
    if (p) return p;
  }
  return null;
}

/** Включён ли: встроенные — всегда, остальные — только если включили в настройках. @param {Agent} a */
const enabled = (a) => !!a.builtin || settings.agentOn(a.id);

/** Путь к найденной программе для подписи строки (d355): у .cmd — сам .cmd, а не cmd.exe. @param {{ file: string, pre: string[] } | null | undefined} hit */
const fileOf = (hit) => (hit ? (hit.pre.length ? hit.pre[hit.pre.length - 1] : hit.file) : '');

/** Запись списка: list и listAsync отдают одну форму (t1875). @param {Agent} a @param {{ file: string, pre: string[] } | null | undefined} hit */
const row = (a, hit) => ({ id: a.id, title: a.title, found: !!hit, file: fileOf(hit), enabled: enabled(a), builtin: !!a.builtin, pics: !!a.pics });

/** Список для настроек, меню «+» и подсказок браузера (pics, t438): весь каталог, найден ли каждый сейчас. @returns {{ id: string, title: string, found: boolean, file: string, enabled: boolean, builtin: boolean, pics: boolean }[]} */
const list = () => CATALOG.map((a) => row(a, find(a)));

/**
 * То же, что list, но поиск идёт асинхронно: главный процесс не стоит на 22 именах × папках PATH (t204, ~100 мс). Кэша нет —
 * агента удалили, следующий запрос его уже не видит. Поиск делят только запросы одного тика (t1090): запрос, пришедший, когда поиск
 * уже идёт, не берёт его результат — файл могли удалить после начала поиска; он ждёт следующий поиск, один на всех поздних.
 */
/** @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listOpen = null;
/** @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listRunning = null;
/** @type {Promise<Map<string, { file: string, pre: string[] } | null>> | null} */
let listNext = null;
/** Новый поиск; пока идёт текущий тик, к нему присоединяются другие запросы. */
const startSearch = () => {
  const p = findProgramsAsync(CATALOG.flatMap((a) => a.cmd)).finally(() => { if (listRunning === p) listRunning = null; });
  listRunning = p;
  listOpen = p;
  setImmediate(() => { if (listOpen === p) listOpen = null; });
  return p;
};
/** Найденные программы: свежие для этого запроса — поиск начат не раньше, чем запрос пришёл. */
const searchFresh = () => {
  if (listOpen) return listOpen;
  if (!listRunning) return startSearch();
  if (!listNext) {
    const after = listRunning.catch(() => null);
    listNext = after.then(() => { listNext = null; return startSearch(); });
  }
  return listNext;
};
/** @returns {Promise<ReturnType<typeof list>>} */
const listAsync = async () => {
  // «Включён» читается у каждого запроса в свой момент — включили во время поиска, список уже верный.
  const found = await searchFresh();
  // file — путь к найденной программе (d355): раздел «Агенты» может показать его подписью строки.
  return CATALOG.map((a) => row(a, a.cmd.map((n) => found.get(n)).find(Boolean)));
};

/**
 * Как передать первое сообщение агенту из каталога (t576): '' — последним аргументом, строка — флаг перед текстом,
 * false — не берёт при запуске. Неизвестный id — '' (вид проверяет launch). @param {string} id @returns {string | false}
 */
const promptFlag = (id) => { const a = BY_ID.get(id); return a && a.prompt !== undefined ? a.prompt : ''; };

/**
 * Как запустить вкладку агента (не Claude и не Codex). Выключен или не найден — ошибка строкой, окно её покажет.
 * @param {string} id
 * @returns {{ file: string, args: string[] } | { error: string }}
 */
function launchOf(id) {
  const a = extra(id);
  if (!a) return { error: `неизвестный агент: ${id}` };
  if (!enabled(a)) return { error: i18n.t('agents.off', '{title} выключен — включите его в «Настройки» → «Агенты».', { title: a.title }) };
  const p = find(a);
  if (!p) return { error: i18n.t('agents.notFound', '{title} не найден: {why}.', { title: a.title, why: notFound(a.cmd) }) };
  return { file: p.file, args: [...p.pre, ...a.args] };
}

/** Имя агента Claude, которое ядро передаёт флагом: без пробелов и знаков cmd (ручная обёртка claude.cmd пропустит его как есть). */
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** Имя агента плагина Claude Code (t2028): «плагин:агент», обе половины — как NAME_RE. Голое имя не годится: по префиксу хук плагина узнаёт свою сессию. */
const PLUGIN_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
/** Годное имя для --agent: личный агент или агент плагина (t2028). @param {unknown} s */
const agentNameOk = (s) => typeof s === 'string' && (NAME_RE.test(s) || PLUGIN_NAME_RE.test(s));
/** Режимы разрешений, которые ядро передаёт флагом --permission-mode (бриф t251). Остальные, в том числе bypassPermissions, — не передаются. */
const MODES = new Set(['default', 'acceptEdits', 'plan']);
/** Признак главного агента плагина (t2028, слово Ростислава 17.11 «только главных»): поле шапки kermach: main. Роли-субагенты в меню не идут. */
const MAIN_MARK = 'main';

/** Поля шапки файла агента (между строками ---): «ключ: значение» верхнего уровня. Нет шапки — пусто. @param {string} text */
function frontOf(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  /** @type {Record<string, string>} */
  const f = {};
  if (!m) return f;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) f[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return f;
}

/**
 * @typedef {{ name: string, description: string, mode: string, source: 'user' | 'project', plugin?: string }} NamedAgent
 * plugin — имя плагина Claude Code, из которого агент (t2028); name у такого агента — «плагин:агент».
 */

/**
 * Агенты из одной папки: имя из шапки (name), иначе из имени файла. Файл без годного имени пропускается.
 * plugin (t2028) — папка agents плагина: берутся только главные агенты (поле шапки kermach: main), имя — «плагин:агент»;
 * режим из файла не передаётся флагом --permission-mode: применяет ли Claude Code поле permissionMode у агентов плагинов, не проверено,
 * а флаг мог бы дать агенту плагина больше прав, чем дал бы сам Claude.
 * @param {string} dir @param {'user' | 'project'} source @param {string} [plugin]
 * @returns {NamedAgent[]}
 */
function readAgents(dir, source, plugin) {
  let files;
  try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  /** @type {NamedAgent[]} */
  const out = [];
  for (const d of files) {
    if (!d.isFile() || !/\.md$/i.test(d.name)) continue;
    let text = '';
    try {
      const file = path.join(dir, d.name);
      if (fs.statSync(file).size > 256 * 1024) continue;
      text = fs.readFileSync(file, 'utf8');
    } catch { continue; }
    const f = frontOf(text);
    const name = f.name || d.name.replace(/\.md$/i, '');
    if (!NAME_RE.test(name)) continue;
    const description = String(f.description || '').slice(0, 300);
    if (!plugin) out.push({ name, description, mode: MODES.has(f.permissionMode) ? f.permissionMode : '', source });
    else if (f.kermach === MAIN_MARK) out.push({ name: `${plugin}:${name}`, description, mode: '', source, plugin });
  }
  return out;
}

/** JSON-файл настроек Claude Code — только чтение; нет, битый или больше 4 МБ — null. @param {string} file @returns {any} */
function readJson(file) {
  try {
    if (fs.statSync(file).size > 4 * 1024 * 1024) return null;
    const v = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

/**
 * Включённые плагины (t2028): enabledPlugins из ~/.claude/settings.json, поверх — .claude\settings.json и .claude\settings.local.json проекта,
 * как складывает настройки сам Claude Code. Ключ — «плагин@источник», значение true — включён.
 * @param {string} home @param {string} projectPath живая папка проекта или ''
 */
function enabledPlugins(home, projectPath) {
  /** @type {Record<string, boolean>} */
  const on = {};
  const files = [path.join(home, 'settings.json')];
  if (projectPath) files.push(path.join(projectPath, '.claude', 'settings.json'), path.join(projectPath, '.claude', 'settings.local.json'));
  for (const f of files) {
    const s = readJson(f);
    const e = s && s.enabledPlugins;
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    for (const [k, v] of Object.entries(e)) on[k] = v === true;
  }
  return on;
}

/**
 * Папка установленного плагина (t2028). Источник-папку (known_marketplaces.json, source.source 'directory') Claude Code читает с диска
 * напрямую — `claude plugin list` печатает «Read from: <папка>»: корень источника + поле source плагина из .claude-plugin\marketplace.json.
 * Остальные — installPath из installed_plugins.json (копия в ~/.claude/plugins/cache). Мёртвая сетевая папка — '' (t1300).
 * @param {string} plug @param {string} market @param {any} entry @param {any} markets
 */
function pluginDir(plug, market, entry, markets) {
  const m = markets && Object.hasOwn(markets, market) ? markets[market] : null;
  const root = m && m.source && m.source.source === 'directory' ? String(m.installLocation || m.source.path || '') : '';
  if (root && alive.ok(root)) {
    const mj = readJson(path.join(root, '.claude-plugin', 'marketplace.json'));
    const e = mj && Array.isArray(mj.plugins) ? mj.plugins.find((/** @type {any} */ p) => p && p.name === plug) : null;
    if (e && typeof e.source === 'string') return path.resolve(root, e.source);
  }
  const dir = entry && typeof entry.installPath === 'string' ? entry.installPath : '';
  return dir && alive.ok(dir) ? dir : '';
}

/**
 * Главные агенты включённых плагинов Claude Code (t2028): файлы agents\*.md папки плагина с полем шапки kermach: main.
 * Плагин scope user — агент системы (source 'user'); scope project или local — только в окне своего проекта (projectPath), source 'project'.
 * Файлы ~/.claude/settings.json и plugins\installed_plugins.json только читаются.
 * @param {string} home @param {string} projectPath живая папка проекта или ''
 * @returns {NamedAgent[]}
 */
function pluginMains(home, projectPath) {
  const inst = readJson(path.join(home, 'plugins', 'installed_plugins.json'));
  const plugins = inst && inst.plugins && typeof inst.plugins === 'object' ? inst.plugins : null;
  if (!plugins) return [];
  const on = enabledPlugins(home, projectPath);
  const markets = readJson(path.join(home, 'plugins', 'known_marketplaces.json'));
  const here = projectPath ? path.resolve(projectPath).toLowerCase() : '';
  /** @type {NamedAgent[]} */
  const out = [];
  for (const [key, list] of Object.entries(plugins)) {
    const at = key.lastIndexOf('@');
    if (on[key] !== true || at <= 0 || !Array.isArray(list)) continue;
    const plug = key.slice(0, at);
    for (const e of list) {
      if (!e || typeof e !== 'object') continue;
      const user = e.scope === 'user';
      const mine = (e.scope === 'project' || e.scope === 'local') && !!here && typeof e.projectPath === 'string' && path.resolve(e.projectPath).toLowerCase() === here;
      if (!user && !mine) continue;
      const dir = pluginDir(plug, key.slice(at + 1), e, markets);
      if (!dir) continue;
      // Префикс --agent — имя из манифеста плагина, как его показывает Claude Code (claude plugin validate: «agents: плагин:агент»).
      const man = readJson(path.join(dir, '.claude-plugin', 'plugin.json'));
      const name = man && typeof man.name === 'string' && NAME_RE.test(man.name) ? man.name : plug;
      if (!NAME_RE.test(name)) continue;
      out.push(...readAgents(path.join(dir, 'agents'), user ? 'user' : 'project', name));
    }
  }
  return out;
}

/**
 * Именованные агенты Claude для проекта (t251): ~/.claude/agents (CLAUDE_CONFIG_DIR, если задана, t1193) и <папка проекта>\.claude\agents,
 * с t2028 — и главные агенты включённых плагинов Claude Code (pluginMains). Одно имя в обеих — берётся агент проекта, как у самого Claude.
 * Порядок (t2028, слово Ростислава 17.11): сначала агенты проекта (source 'project'), потом агенты системы, в каждой части — по имени.
 * @param {string} projectPath
 * @returns {NamedAgent[]}
 */
function named(projectPath) {
  const home = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
  // Мёртвый сетевой проект: readdirSync держал бы все окна 21 с (t1300).
  const live = projectPath && alive.ok(projectPath) ? projectPath : '';
  /** @type {Map<string, NamedAgent>} */
  const sys = new Map();
  /** @type {Map<string, NamedAgent>} */
  const proj = new Map();
  for (const a of readAgents(path.join(home, 'agents'), 'user')) sys.set(a.name, a);
  for (const a of pluginMains(home, live)) (a.source === 'project' ? proj : sys).set(a.name, a);
  if (live) for (const a of readAgents(path.join(live, '.claude', 'agents'), 'project')) proj.set(a.name, a);
  for (const n of proj.keys()) sys.delete(n);
  /** @param {NamedAgent} a @param {NamedAgent} b */
  const byName = (a, b) => a.name.localeCompare(b.name);
  return [...[...proj.values()].sort(byName), ...[...sys.values()].sort(byName)];
}

// Агент, запущенный руками в простом терминале (t406): «+ Терминал», потом claude. Вид вкладки задаётся при запуске и остаётся shell,
// поэтому кто работает в терминале сейчас, узнаётся по таблице процессов: потомки оболочки (pid из списка демона) — имя программы
// или путь в командной строке по именам cmd из CATALOG. Как в Орке (inspectProcess по таблице процессов Windows), но проще: без своего
// модуля на C++, таблицу отдаёт PowerShell (Get-CimInstance; таблица stop-all и codex-limits — теперь в proc-table.js, t1189). Заголовок окна (t334) не годится: у вкладки-терминала
// демон состояния по заголовку не шлёт, у Codex заголовка-темы нет, а выход из агента по заголовку не виден.
// Один PowerShell живёт, пока есть запросы: запуск стоит 0,8–1,2 с, запрос в живом — 0,2 с (spikes\t406-shell-agent\probe-worker.js).
// Узнанное — только в памяти главного процесса, в файл вкладок не пишется: после перезапуска вкладка — терминал, пока агент не узнан снова.
// Демону узнанное уходит командой runs (t1858, terminals.js onRunning): по нему он ставит состояние по заголовку. Демон помнит присланное (info().runsKind) —
// опрос сверяет с ним и шлёт снова, если разошлось: окно закрыли, пока агент выходил, или демон перезапустился.
// Когда смотреть: через 0,7 и 3 с после Enter, Ctrl+C или Ctrl+D во вкладке-терминале; при открытии окна и списка проектов — не чаще раза в 15 с;
// раз в 10 с, пока в каком-то терминале узнан агент, — чтобы увидеть выход. Нет повода — нет запросов.
// Таблица не прочиталась — повтор с отступом 10, 20, 40 с… (t420); прочиталась — снова 10 с.

/** Пакеты npm, у которых скрипт назван не по команде: node …\@anthropic-ai\claude-code\cli.js. */
const PACKAGES = /** @type {[RegExp, string][]} */ ([[/[\\/]@anthropic-ai[\\/]claude-code[\\/]/i, 'claude'], [/[\\/]@google[\\/]gemini-cli[\\/]/i, 'gemini']]);
/** Вид вкладки агента: claude, codex или agent:<id>. @param {Agent} a */
const kindOfAgent = (a) => (a.builtin ? a.id : `agent:${a.id}`);
/** Команда → вид вкладки. */
const KIND_BY_CMD = new Map(CATALOG.flatMap((a) => a.cmd.map((c) => /** @type {[string, string]} */ ([c.toLowerCase(), kindOfAgent(a)]))));
/** Виды вкладок, которым уходят снимок и элемент со страницы (pics, t416): claude, codex, agent:grok. */
const PICS = new Set(CATALOG.filter((a) => a.pics).map(kindOfAgent));
/** Понимает ли агент этого вида картинку по пути. @param {string} kind */
const takesPics = (kind) => PICS.has(kind);
const EXT = /\.(exe|cmd|bat|ps1|js|mjs|cjs)$/i;
const SHELL_POLL_MS = 10000;
/** Таблица не читается — повтор через 10, 20, 40 с… не реже раза в 5 минут (t420): каждый повтор — новый PowerShell. Enter в терминале смотрит сразу. */
const SHELL_POLL_MAX_MS = 300000;
const SHELL_ALL_MS = 15000;
const WORKER_IDLE_MS = 60000;
const QUERY_MS = 10000;

/** @typedef {{ pid: number, ppid: number, born: number, name: string, cmd: string }} Proc */

/** Интерпретаторы, у которых программа — скрипт сразу после них: node …\codex\bin\codex.js. У cmd — команда после /c. */
const RUNNERS = new Set(['node', 'bun', 'deno']);
/**
 * Ключи интерпретатора со значением отдельным словом: скрипт — после значения (node --title codex worker.js). Как в Орке (agent-command-line-entrypoint.js)
 * плюс все ключи «=...» из node --help (node 22, t436): иначе значение — node -C codex worker.js — принималось за скрипт.
 */
const OPT_VALUE = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--title', '-C', '--conditions', '--env-file', '--env-file-if-exists',
  '--allow-fs-read', '--allow-fs-write', '--build-snapshot-config', '--cpu-prof-dir', '--cpu-prof-interval', '--cpu-prof-name', '--diagnostic-dir', '--disable-proto',
  '--disable-warning', '--dns-result-order', '--experimental-default-type', '--experimental-sea-config', '--experimental-test-isolation', '--heap-prof-dir',
  '--heap-prof-interval', '--heap-prof-name', '--heapsnapshot-near-heap-limit', '--heapsnapshot-signal', '--icu-data-dir', '--input-type', '--inspect-publish-uid',
  '--localstorage-file', '--max-http-header-size', '--network-family-autoselection-attempt-timeout', '--openssl-config', '--redirect-warnings', '--report-dir',
  '--report-directory', '--report-filename', '--report-signal', '--secure-heap', '--secure-heap-min', '--snapshot-blob', '--test-concurrency',
  '--test-coverage-branches', '--test-coverage-exclude', '--test-coverage-functions', '--test-coverage-include', '--test-coverage-lines', '--test-name-pattern',
  '--test-reporter', '--test-reporter-destination', '--test-shard', '--test-skip-pattern', '--test-timeout', '--tls-cipher-list', '--tls-keylog',
  '--trace-event-categories', '--trace-event-file-pattern', '--trace-require-module', '--unhandled-rejections', '--use-largepages', '--v8-pool-size', '--watch-path']);
/** Код в самой командной строке (node -e …), задача package.json (node --run codex, t436) или проверка синтаксиса (node -c codex.js, t443): скрипт не запущен. */
const OPT_INLINE = new Set(['-e', '--eval', '-p', '--print', '-c', '--check', '--run']);
/** Несколько команд в строке cmd: &, &&, |, || вне кавычек и не после ^ (t436). Какая идёт сейчас, строка не скажет — смотрят потомков. @param {string} s */
const chained = (s) => {
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') q = !q;
    else if (!q && c === '^') i++;
    else if (!q && (c === '&' || c === '|')) return true;
  }
  return false;
};
/** Переменная в строке cmd (%TAIL%, !TAIL!): cmd раскроет её до разбора операторов, внутри может быть & или | (t444). Строка не скажет — смотрят потомков. @param {string} s */
const hidden = (s) => /%[^%]+%|![^!]+!/.test(s);

/** Первое слово строки: в кавычках — до закрывающей кавычки, иначе до пробела. @param {string} s */
const firstWord = (s) => (s.startsWith('"') ? s.slice(1).split('"')[0] : s.split(/\s/)[0]).trim();

/**
 * Вид агента по процессу или ''. Смотрим только саму программу: имя (claude.exe), первое слово командной строки,
 * команду после cmd /c и скрипт сразу после известного интерпретатора (node …\codex.js, node …\@anthropic-ai\claude-code\cli.js).
 * Файл в аргументах чужой программы — не агент: «notepad C:\tools\codex.js», «less …\claude-code\README.md» (ревью t406, Codex).
 * @param {Proc} p
 */
function agentOfProcess(p) {
  const base = (/** @type {string} */ s) => path.basename(s).toLowerCase().replace(EXT, '');
  const byName = KIND_BY_CMD.get(base(p.name));
  if (byName) return byName;
  // Пустые слова — от двойных кавычек cmd: cmd /d /s /c ""…\claude.cmd" ".
  const words = (p.cmd.match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/"/g, '').trim()).filter(Boolean);
  if (!words.length) return '';
  const first = KIND_BY_CMD.get(base(words[0]));
  if (first) return first;
  if (base(words[0]) === 'cmd' || base(p.name) === 'cmd') {
    // Команда — остаток строки после /c (/k). Начинается с кавычки — cmd снимает первую и последнюю кавычку (t421):
    // ""C:\Program Files\npm\claude.cmd" " → "C:\Program Files\npm\claude.cmd". Без /s cmd иногда оставляет их — смотрим оба вида.
    // С /s снимает всегда (t436): вид с кавычками дал бы codex и для чужого C:\Program.exe из cmd /s /c "C:\Program Files\codex.exe".
    const m = /(?:^|\s)\/([ck])(?=\s|")\s*(.*)$/i.exec(p.cmd);
    // cmd /k claude.exe: claude вышел — cmd остаётся оболочкой (t444). Сама строка не агент; живой claude найдёт обход потомков.
    if (m && m[1].toLowerCase() === 'k') return '';
    const rest = m ? m[2].trim() : '';
    const strip = m ? /(?:^|\s)\/s(?=\s|$)/i.test(p.cmd.slice(0, m.index)) : false;
    const bare = rest.slice(1).replace(/"([^"]*)$/, '$1');
    const forms = rest.startsWith('"') ? (strip ? [bare] : [bare, rest]) : [rest];
    // «claude.exe && timeout /t 999»: claude вышел, cmd живёт с timeout — сама строка не агент; живой claude найдёт обход потомков (agentUnder).
    for (const f of forms) { if (chained(f) || hidden(f)) continue; const k = KIND_BY_CMD.get(base(firstWord(f.trim()))); if (k) return k; }
    return '';
  }
  if (!RUNNERS.has(base(words[0])) && !RUNNERS.has(base(p.name))) return '';
  // Скрипт — первое слово после интерпретатора, не ключ (--no-warnings), не значение ключа (--title codex, t421) и не «run» (bun run, deno run).
  let script = '';
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if (w === 'run' || w === '--') continue;
    if (!w.startsWith('-')) { script = w; break; }
    if (OPT_INLINE.has(w.split('=', 1)[0])) return '';
    if (OPT_VALUE.has(w)) i++;
  }
  if (!script) return '';
  const k = KIND_BY_CMD.get(base(script));
  if (k) return k;
  for (const [re, id] of PACKAGES) { const a = BY_ID.get(id); if (a && re.test(script)) return kindOfAgent(a); }
  return '';
}

/**
 * Ближайший к оболочке агент среди её потомков (claude.exe — сын powershell.exe; codex.cmd → cmd.exe → node.exe → codex.exe).
 * Потомок моложе родителя: Windows раздаёт номера заново, и процесс, чей давно умерший родитель имел номер оболочки, — не её.
 * @param {Map<number, Proc[]>} kids @param {Proc} root
 */
function agentUnder(kids, root) {
  const seen = new Set([root.pid]);
  let level = [root];
  for (let depth = 0; depth < 6 && level.length; depth++) {
    /** @type {Proc[]} */
    const next = [];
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

/** @type {{ p: import('child_process').ChildProcess, buf: string, rows: string[], wait: ((rows: string[] | null) => void)[] } | null} */
let worker = null;
/** @type {NodeJS.Timeout | null} */
let workerIdle = null;
// Строка конца ответа: склеивается в PowerShell, поэтому в его вводе её нет целиком — и в чужих командных строках тоже.
const MARK_A = `@@t406-${process.pid}`;
const MARK_B = `-${Date.now().toString(36)}`;
const PS_QUERY = "Get-CimInstance Win32_Process -Property Name,ParentProcessId,ProcessId,CreationDate,CommandLine | ForEach-Object { "
  + "$t = 0; if ($_.CreationDate) { $t = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() }; "
  + "\"$($_.ProcessId)|$($_.ParentProcessId)|$t|$($_.Name)|$($_.CommandLine -replace '[\\r\\n]', ' ')\" }; "
  + `'${MARK_A}' + '${MARK_B}'`;

function stopWorker() {
  if (workerIdle) { clearTimeout(workerIdle); workerIdle = null; }
  const w = worker;
  worker = null;
  if (!w) return;
  for (const f of w.wait.splice(0)) f(null);
  try { w.p.stdin && w.p.stdin.end(); } catch {}
  try { w.p.kill(); } catch {}
}

/** Строки таблицы от живого PowerShell; нет ответа за QUERY_MS или он упал — null. @returns {Promise<string[] | null>} */
function psRows() {
  if (!worker) {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const w = { p, buf: '', rows: /** @type {string[]} */ ([]), wait: /** @type {((rows: string[] | null) => void)[]} */ ([]) };
    worker = w;
    p.on('error', () => { if (worker === w) stopWorker(); });
    p.on('exit', () => { if (worker === w) stopWorker(); });
    p.stdin?.on('error', () => {});
    p.stdout?.setEncoding('utf8');
    p.stdout?.on('data', (/** @type {string} */ d) => {
      w.buf += d;
      const parts = w.buf.split(/\r?\n/);
      w.buf = parts.pop() || '';
      for (const line of parts) {
        if (line === MARK_A + MARK_B) { const f = w.wait.shift(); const rows = w.rows; w.rows = []; if (f) f(rows); } else w.rows.push(line);
      }
    });
    p.stdin?.write('[Console]::OutputEncoding = [Text.Encoding]::UTF8\n');
  }
  const w = worker;
  if (workerIdle) clearTimeout(workerIdle);
  workerIdle = setTimeout(stopWorker, WORKER_IDLE_MS);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { if (worker === w) stopWorker(); resolve(null); }, QUERY_MS);
    w.wait.push((rows) => { clearTimeout(timer); resolve(rows); });
    w.p.stdin?.write(PS_QUERY + '\n');
  });
}

/** Таблица процессов: Windows — через PowerShell, macOS — ps. Не прочиталась — null. @returns {Promise<Proc[] | null>} */
async function processTable() {
  if (process.platform === 'win32') {
    const rows = await psRows();
    if (!rows) return null;
    /** @type {Proc[]} */
    const out = [];
    for (const line of rows) {
      const m = /^(\d+)\|(\d+)\|(\d+)\|([^|]*)\|(.*)$/.exec(line);
      if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]), born: Number(m[3]), name: m[4], cmd: m[5] });
    }
    return out.length ? out : null;
  }
  return new Promise((resolve) => {
    execFile('ps', ['-axo', 'pid=,ppid=,args='], { maxBuffer: 16 << 20, timeout: QUERY_MS }, (err, stdout) => {
      if (err) { resolve(null); return; }
      /** @type {Proc[]} */
      const out = [];
      for (const line of String(stdout).split('\n')) {
        const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
        if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]), born: 0, name: (m[3].split(/\s+/)[0] || ''), cmd: m[3] });
      }
      resolve(out.length ? out : null);
    });
  });
}

/** Номер терминала → вид агента, узнанного в нём сейчас. Только вкладки-терминалы. */
const running = new Map();
/** @type {Set<(sids: string[]) => void>} */
const runningSubs = new Set();
/** @type {{ sessions: () => Promise<any[]>, log: (m: string) => void } | null} */
let shellCtx = null;
const wanted = new Set();
let wantAll = false;
let lastAll = 0;
/** @type {NodeJS.Timeout | null} */
let checkTimer = null;
let checkAt = 0;
let checking = false;
let checkAgain = false;
/** Через сколько повтор, если таблица снова не прочитается (t420): удваивается до SHELL_POLL_MAX_MS, прочиталась — SHELL_POLL_MS. */
let retryMs = SHELL_POLL_MS;
/** Когда срок нынешнего повтора (t435): неудача раньше — вставка, Enter — ряд не двигает. 0 — сбоя нет. */
let retryAt = 0;

/** Таблица прочиталась — отступ сначала; нет — срок повтора, следующий вдвое дольше. @param {boolean} read */
function nextPoll(read) {
  if (read) { retryMs = SHELL_POLL_MS; retryAt = 0; return SHELL_POLL_MS; }
  const now = Date.now();
  // Таймер срабатывает в срок или позже; 50 мс — на дрожание часов.
  if (now < retryAt - 50) return retryAt - now;
  const ms = retryMs;
  retryMs = Math.min(retryMs * 2, SHELL_POLL_MAX_MS);
  retryAt = now + ms;
  return ms;
}

/** Вкладка-терминал: вид не claude, не codex и не агент из каталога (как kindOf в terminals.js). @param {any} s */
function isShell(s) {
  const k = String((s.meta && s.meta.kind) || '');
  return k !== 'claude' && k !== 'codex' && !(k.startsWith('agent:') && extra(k.slice(6)));
}

/** Проверка не позже чем через ms. @param {number} ms */
function scheduleCheck(ms) {
  const at = Date.now() + ms;
  if (checkTimer && checkAt <= at) return;
  if (checkTimer) clearTimeout(checkTimer);
  checkAt = at;
  checkTimer = setTimeout(() => { checkTimer = null; checkShells(); }, ms);
}

/**
 * Таблица не прочиталась — агента в этих терминалах не считаем: устаревший «агент есть» опаснее (снимок ушёл бы в оболочку).
 * @param {string[]} sids @param {string[]} changed
 */
function forget(sids, changed) {
  for (const sid of sids) {
    if (!running.has(sid)) continue;
    running.delete(sid);
    changed.push(sid);
    shellCtx?.log(`терминал ${sid}: таблица процессов не прочитана — агент во вкладке не считается`);
  }
}

/** Узнанное сменилось — подписчикам. @param {string[]} changed */
function tell(changed) {
  if (changed.length) for (const cb of [...runningSubs]) { try { cb(changed); } catch (err) { shellCtx?.log(`агент в терминале: подписчик упал: ${err}`); } }
}

/**
 * Агент в терминале s прямо сейчас — по свежей таблице процессов, без ожидания опроса (перед вставкой снимка и описания).
 * Таблица не прочиталась — ''. Узнанное заодно обновляется. @param {{ sid: string, pid?: number }} s @returns {Promise<string>}
 */
async function agentNow(s) {
  return (await agentRead(s)) || '';
}

/**
 * То же, но сбой виден (t1607): таблица не прочиталась — null, а не «агента нет». Подпись строки по '' назвала бы вкладку человеком.
 * have — уже прочитанная таблица (t1655): подпись строки читает её один раз на всю проверку.
 * @param {{ sid: string, pid?: number }} s @param {Proc[]} [have] @returns {Promise<string | null>}
 */
async function agentRead(s, have) {
  const rows = s.pid ? (have || await processTable().catch(() => null)) : null;
  let k = '';
  if (rows) {
    /** @type {Map<number, Proc[]>} */
    const kids = new Map();
    for (const r of rows) { const a = kids.get(r.ppid); if (a) a.push(r); else kids.set(r.ppid, [r]); }
    const root = rows.find((r) => r.pid === s.pid);
    k = root ? agentUnder(kids, root) : '';
  }
  const was = running.get(s.sid) || '';
  if (k !== was) {
    if (k) running.set(s.sid, k); else running.delete(s.sid);
    shellCtx?.log(`терминал ${s.sid}: агент во вкладке ${was || 'нет'} → ${k || 'нет'}${rows ? '' : ' (таблица процессов не прочитана)'}`);
    tell([s.sid]);
  }
  // Таблица снова читается, а после сбоя остальные терминалы забыты — пересмотреть их сразу, не ждать повтора до 5 минут (t435).
  if (rows && wantAll) scheduleCheck(0);
  if (!rows) wantAll = true;
  // Без pid таблицу не читали — это не сбой, отступ не растёт.
  const ms = s.pid ? nextPoll(!!rows) : retryMs;
  if (running.size || !rows) scheduleCheck(ms);
  return s.pid && !rows ? null : k;
}

/**
 * Из какой вкладки на самом деле запущена команда kermach (t1655): подпись строки не верит номеру вкладки из окружения клиента.
 * От процесса команды идём вверх по родителям до процесса вкладки. Номер процесса объявляет клиент, поэтому процесс обязан быть живой командой kermach.js:
 * номер оболочки чужой вкладки не подойдёт. Родитель моложе потомка — номер уже занял другой процесс, цепочка обрывается.
 * Родителя нет в таблице Windows — так рвётся Git Bash: сценарий sh заменяет копию bash, и у sh.exe остаётся номер умершей копии. Тогда родителя называет msysTable.
 * @param {string | number} pid процесс команды @param {{ sid: string, pid?: number, alive?: boolean }[]} tabs
 * @returns {Promise<{ sid: string, rows: Proc[], trail?: string } | null>} sid '' — команда не из вкладки, trail — где оборвалась цепочка; null — таблица не прочиталась
 */
async function callerTab(pid, tabs) {
  const rows = await processTable().catch(() => null);
  if (!rows) return null;
  const by = new Map(rows.map((r) => [r.pid, r]));
  const of = new Map(tabs.filter((t) => t && t.pid && t.alive !== false).map((t) => [t.pid, t.sid]));
  let p = by.get(Number(pid));
  if (!p) return { sid: '', rows, trail: `процесса ${pid} нет в таблице` };
  if (!/[\\/]kermach\.js(["\s]|$)/i.test(p.cmd)) return { sid: '', rows, trail: `${p.pid} ${p.name}: не kermach.js` };
  const trail = [];
  /** @type {{ byWin: Map<number, { cyg: number, ppid: number }>, byCyg: Map<number, number> } | null | undefined} */
  let ms;
  /** @type {Proc | null} */
  let child = null;
  for (let depth = 0; p && depth < 64; depth++) {
    const sid = of.get(p.pid);
    if (sid) return { sid, rows };
    trail.push(`${p.pid} ${p.name}`);
    let up = by.get(p.ppid);
    if (!up && process.platform === 'win32') {
      if (ms === undefined) ms = await msysTable();
      // sh.exe заменил себя обычной программой (exec в обёртке kermach): в таблице Git его номер отдан ей, а сам он только ждёт её в Windows.
      const me = ms ? ms.byWin.get(p.pid) || (child ? ms.byWin.get(child.pid) : undefined) : undefined;
      const win = me && ms ? ms.byCyg.get(me.ppid) : undefined;
      up = win ? by.get(win) : undefined;
      if (up) trail.push('через ps Git');
    }
    if (!up) { trail.push(`родителя ${p.ppid} нет в таблице`); break; }
    if (up === p || up.born > p.born) { trail.push(`родитель ${up.pid} моложе`); break; }
    child = p;
    p = up;
  }
  return { sid: '', rows, trail: trail.join(' < ') };
}

/**
 * Таблица процессов Git Bash (t1655): номер в Git, номер его родителя в Git и номер в Windows. Каждая установка Git видит только свои процессы.
 * ps.exe берём только из папок установки Git: путь из командной строки чужого процесса запускать нельзя, её пишет сам процесс.
 * Git стоит в другом месте, ps нет или не ответил — null: цепочка оборвётся, подпись будет «[без вкладки]».
 * @returns {Promise<{ byWin: Map<number, { cyg: number, ppid: number }>, byCyg: Map<number, number> } | null>}
 */
function msysTable() {
  const roots = [process.env.ProgramW6432, process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')];
  const exe = roots.filter(Boolean).map((r) => path.join(/** @type {string} */ (r), 'Git', 'usr', 'bin', 'ps.exe')).find((f) => fs.existsSync(f));
  if (!exe) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(exe, ['-e'], { windowsHide: true, timeout: 3000, maxBuffer: 1 << 24 }, (e, out) => {
      if (e) return resolve(null);
      const byWin = new Map();
      const byCyg = new Map();
      // Столбцы PID PPID PGID WINPID; перед PID бывает буква состояния. Дальше время, в нём у старых процессов другое число столбцов: его не разбираем.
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
  if (checking) { checkAgain = true; return; }
  checking = true;
  /** @type {string[]} */
  const changed = [];
  let failed = false;
  let read = false;
  try {
    const shells = shellCtx ? (await shellCtx.sessions()).filter((s) => s.pid && isShell(s)) : [];
    const alive = new Set(shells.map((s) => s.sid));
    for (const sid of [...running.keys()]) if (!alive.has(sid)) { running.delete(sid); changed.push(sid); }
    const look = shells.filter((s) => wantAll || wanted.has(s.sid) || running.has(s.sid));
    wanted.clear();
    wantAll = false;
    // Смотреть нечего — серия неудач прервалась: следующий сбой снова с 10 с (t435).
    if (!look.length) { retryMs = SHELL_POLL_MS; retryAt = 0; }
    const rows = look.length ? await processTable() : null;
    if (rows) {
      read = true;
      /** @type {Map<number, Proc[]>} */
      const kids = new Map();
      for (const r of rows) { const a = kids.get(r.ppid); if (a) a.push(r); else kids.set(r.ppid, [r]); }
      const byPid = new Map(rows.map((r) => [r.pid, r]));
      for (const s of look) {
        const root = byPid.get(s.pid);
        const k = root ? agentUnder(kids, root) : '';
        const was = running.get(s.sid) || '';
        // Демон знает другое (t1858): старый демон поля runs не шлёт — с ним не сверяем.
        if (k === was) { if (typeof s.runsKind === 'string' && s.runsKind !== k) changed.push(s.sid); continue; }
        if (k) running.set(s.sid, k); else running.delete(s.sid);
        changed.push(s.sid);
        shellCtx?.log(`терминал ${s.sid}: агент во вкладке ${was || 'нет'} → ${k || 'нет'}`);
      }
    } else if (look.length) { forget(look.map((s) => s.sid), changed); failed = true; }
  } catch (err) {
    // Канал к демону оборвался посреди запроса списка вкладок (client.js отвергает ждущие запросы): строку «связь с демоном потеряна» уже пишет
    // daemon-link.js, это не сбой опроса и не таблица процессов (t650). Агенты забываются так же — до новой связи.
    if (/** @type {any} */ (err)?.message === 'канал к демону закрыт') shellCtx?.log('агент в терминале: канал к демону закрыт посреди опроса, агенты во вкладках забыты до новой связи');
    else shellCtx?.log(`агент в терминале: таблица процессов не прочитана: ${err}`);
    forget([...running.keys()], changed);
    failed = true;
  }
  checking = false;
  tell(changed);
  // Не прочиталась — ещё раз по всем терминалам, с отступом (t420): забытый агент вернётся, когда таблица снова прочитается.
  if (failed) wantAll = true;
  const ms = failed || read ? nextPoll(read) : SHELL_POLL_MS;
  if (checkAgain) { checkAgain = false; scheduleCheck(0); } else if (running.size || failed) scheduleCheck(ms);
}

/**
 * Начать узнавать агентов в терминалах. sessions — список демона (с pid). Один раз на процесс.
 * @param {{ sessions: () => Promise<any[]>, log: (m: string) => void }} c
 */
function watchShells(c) {
  if (shellCtx) return;
  shellCtx = c;
  app.on('will-quit', stopWorker);
}

/** В терминале нажали Enter, Ctrl+C или Ctrl+D — агент мог запуститься или выйти. @param {string} sid */
function pokeShell(sid) {
  wanted.add(sid);
  scheduleCheck(700);
  setTimeout(() => { wanted.add(sid); scheduleCheck(0); }, 3000);
}

/** Открылось окно или список проектов — посмотреть все терминалы, не чаще раза в SHELL_ALL_MS. */
function pokeShells() {
  if (Date.now() - lastAll < SHELL_ALL_MS) return;
  lastAll = Date.now();
  wantAll = true;
  scheduleCheck(0);
}

/** Вид агента, узнанного в терминале sid, или ''. @param {string} sid */
const runningIn = (sid) => running.get(sid) || '';

/** Узнанный агент сменился — cb получает номера терминалов. @param {(sids: string[]) => void} cb */
function onRunning(cb) {
  runningSubs.add(cb);
  return () => { runningSubs.delete(cb); };
}

let registered = false;

/** Один раз на процесс, после settings.register. @param {{ log: (m: string) => void }} c */
function register(c) {
  if (registered) return;
  registered = true;
  ipcMain.handle('agents:list', (e) => {
    if (!sender.allowed(e, 'agents:list')) return sender.refused();
    return listAsync().catch((err) => { c.log(`агенты: список не собран: ${err}`); return []; });
  });
  // Именованные агенты Claude проекта этого окна (t251): [{ name, description, mode, source }].
  ipcMain.handle('agents:named', (e) => {
    if (!sender.allowed(e, 'agents:named')) return sender.refused();
    const p = require('./project-window').projectOf(e.sender);
    if (!p) return [];
    try { return named(p.path); } catch (err) { c.log(`агенты Claude: список не собран: ${err}`); return []; }
  });
}

/** Агент для плагина: найден и включён, prompt — берёт ли первое сообщение. @param {ReturnType<typeof list>} all */
const forPlugin = (all) => all.filter((a) => a.found && a.enabled).map((a) => ({ id: a.id, title: a.title, prompt: promptFlag(a.id) !== false }));

/**
 * ctx.agents() плагина (t1190, t1275): обещание списка. then, catch, finally и await идут асинхронно, без list().
 * Прежний синхронный вызов — ctx.agents().map(...), .length, [0] — получает массив старым синхронным поиском
 * (130–180 мс главного процесса, как до t1190) и одну строку в журнал плагина с подсказкой про await, а не TypeError.
 * @param {(text: string) => void} log
 */
function pluginAgents(log) {
  const p = listAsync().then(forPlugin);
  /** @type {ReturnType<typeof forPlugin> | null} */
  let arr = null;
  const legacy = () => {
    if (!arr) {
      arr = forPlugin(list());
      log('ctx.agents() вызван без await: список собран синхронно, главный процесс стоял. Пишите const list = await ctx.agents() (docs/для-агентов/плагин.md)');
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

module.exports = { register, list, listAsync, pluginAgents, kindOfAgent, promptFlag, takesPics, launchOf, extra, named, LOOK, CATALOG, NAME_RE, agentNameOk, watchShells, agentRead, callerTab,pokeShell, pokeShells, runningIn, onRunning, agentNow, isShell, agentOfProcess };
