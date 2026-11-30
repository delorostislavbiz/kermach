// @ts-check
// Автоматизации (t252): что где лежит. Без Electron — работает и в окне программы, и в прогоне из Планировщика (run.js), и в проверке под node.
// Устройство — spikes\t252-auto\DESIGN.md, п. 4, 6, 7.
//   Описание: общая — <данные>\automations\<id>\, проектная — <проект>\.kermach\automations\automations\<id>\; в папке automation.json и задание.md.
//   Реестр компьютера: <данные>\automations.json — { "<id>": { dir, project, on, seen } }. Включена на этом компьютере = запись с тем же dir.
//   Прогоны: общей — <данные>\automation-runs\<id>\, проектной — <проект>\.kermach\automations\automation-runs\<id>\ (решение пользователя 07.10:
//   «Глобальные в папке программы, проектные в папке проекта»; прогоны проектной идут в git вместе с проектом — так он выбрал).
//   Внутри — работа\ (постоянная рабочая папка агента), <время>\ (один прогон), running.json (идёт сейчас).
//   До t1305 проектная папка звалась <проект>\.terminalus — переезжает в .kermach\automations при первом обращении (home).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
// Жива ли папка без заморозки окон на мёртвом сетевом пути (t1300); вне программы — existsSync.
const dirAlive = (() => { try { return require('../../main/dir-alive'); } catch { return { ok: (/** @type {string} */ p) => fs.existsSync(p) }; } })();

/** Имя папки прогонов: в папке данных у общих, в .kermach\automations проекта у проектных. */
const RUNS = 'automation-runs';
/** Сколько прогонов хранить у одной автоматизации. */
const KEEP = 50;
/** Больше — automation.json и задание.md не читаем и не пишем: «слишком большой» (t524). Как у доски Роадмапа. */
const MAX_SIZE = 256 * 1024;
const ID_RE = /^a-[0-9a-f]{8}$/;
const MODELS = ['auto', 'haiku', 'sonnet', 'opus'];
/** Агенты прогона (t1908, ФУНКЦИИ-автоматизации.md п. 1): у каждого проверен запуск без человека и права. Нет ключа agent — claude, как до t1908. */
const AGENTS = ['claude', 'codex'];
/** Модель codex: auto — как в настройках codex, иначе имя модели. Список моделей меняется на сервере — проверяется вид имени, а не список. */
const CODEX_MODEL_RE = /^[A-Za-z0-9][\w.:-]{0,63}$/;
/** Оплата прогона (t1909, ФУНКЦИИ-автоматизации.md п. 2): sub — подписка агента (нет ключа pay — тоже подписка), key — API-ключ из «Кредитов» (только claude). */
const PAYS = ['sub', 'key'];
const KINDS = ['once', 'daily', 'weekdays', 'weekly', 'hours'];
const KEYS = ['name', 'agent', 'model', 'budget', 'repeat', 'catchUp', 'notify', 'writeProject', 'internet', 'commands', 'conditions', 'memory', 'telegram', 'pay', 'script', 'skills', 'events', 'browser', 'sites', 'batch'];
/**
 * Вид «пачка» (t2134, фаза f88): прогон по расписанию отправляет пачку запросов к Claude (плагин «Пачки», credits\batch.js) и сразу кончается.
 * Поле batch: prompt — указание для всех запросов, или recipe — встроенный рецепт «Пачек» (свои рецепты из .kermach\batch\recipes не берутся:
 * их файл «да» человека не покрывает); files — маски файлов проекта и/или lines — список строк; web — веб-поиск; maxTokens, effort — как у «Пачек».
 * Модель — cfg.model (haiku, sonnet, opus). Ни агента, ни скрипта, ни событий; оплата только ключом (pay: key); repeat обязателен.
 */
const BATCH_KEYS = ['prompt', 'recipe', 'files', 'lines', 'web', 'maxTokens', 'effort'];
const BATCH_RECIPES = ['summary', 'review', 'research', 'cards'];
const BATCH_MODELS = ['haiku', 'sonnet', 'opus'];
/** Ключи описания, которые у вида «пачка» не имеют смысла: их наличие — ошибка, а не тихое «не действует». */
const BATCH_NOT = ['agent', 'script', 'skills', 'commands', 'browser', 'writeProject', 'internet', 'sites', 'events'];
const BATCH_PROMPT_MAX = 20000;
const BATCH_FILES_MAX = 50;
const BATCH_LINES_MAX = 2000;
const BATCH_LINE_MAX = 4000;
const BATCH_TOKENS_MAX = 64000;
/**
 * Запуск по событию (t1916, ФУНКЦИИ-автоматизации.md п. 6): commit — коммит в git проекта, merge — слияние, tab-done — агент во вкладке закончил,
 * tab-waiting — агент во вкладке ждёт ответа. Цепочка «после другой автоматизации» — ключ after. Следит открытая программа (events.js).
 */
/**
 * События «Роадмапа» (t1917, ФУНКЦИИ-автоматизации.md п. 7): card-done — карта закрылась, phase-cards-done — все карты фазы готовы,
 * phase-accepted — фаза принята, card-waiting — карта ждёт ответа дольше waitHours часов, card-error — карта встала с ошибкой,
 * board-note — на доске новая заметка. Есть только у проекта с «Роадмапом»: окно показывает их, когда у проекта есть папка доски.
 */
const BOARD_EVENTS = ['card-done', 'phase-cards-done', 'phase-accepted', 'card-waiting', 'card-error', 'board-note'];
const EVENTS = ['commit', 'merge', 'tab-done', 'tab-waiting', ...BOARD_EVENTS];
const EVENT_KEYS = ['on', 'after', 'perHour', 'waitHours', 'folder'];
/**
 * Слежение за папкой (t1918, ФУНКЦИИ-автоматизации.md п. 8): events.folder = { path, mask, each }. path — полный путь папки (вложенные папки
 * не смотрятся), mask — маски имён через запятую или точку с запятой («*.pdf, *.docx»; пусто — все файлы), each: true — отдельный прогон
 * на каждый файл; нет ключа — пачкой: один прогон со списком всех новых файлов, когда они перестали появляться (events.js FOLDER_QUIET_MS).
 */
const FOLDER_KEYS = ['path', 'mask', 'each'];
const FOLDER_PATH_MAX = 260;
const FOLDER_MASK_MAX = 200;
/** Одна маска имени: без папок и знаков, которых не бывает в именах Windows; * и ? — как в проводнике. */
const MASK_PART_RE = /^[^\\/:"<>|\u0000-\u001f]{1,100}$/;
/** Запусков по событию в час, если в настройке не сказано иное (п. 6, защита 2). */
const PER_HOUR = 6;
/** Сколько часов карта ждёт ответа, прежде чем это событие (t1917, п. 7: по умолчанию 2). */
const WAIT_HOURS = 2;
/** Сколько автоматизаций можно назвать в «Запускать после». */
const AFTER_MAX = 10;
/** Скрипт вместо агента (t1911, ФУНКЦИИ-автоматизации.md п. 4): чем запускается файл по расширению. Команда — через cmd.exe (вне Windows — sh). */
const SCRIPT_EXT = { '.js': 'node', '.ps1': 'powershell', '.sh': 'bash' };
const SCRIPT_KEYS = ['file', 'command', 'agent'];
/** Имя скилла (t1912, п. 18): папка скилла, без косых и «..» — имя становится путём <skills>\<имя>\SKILL.md. */
const SKILL_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Сколько скиллов у одной автоматизации. */
const SKILLS_MAX = 10;
/**
 * Команды, которые могут действовать за пределами компьютера (t1912, п. 18; белый список — t1978): в окне красные,
 * прогон идёт только после отдельного «да» человека на каждую. Ответ '' — команда признана заведомо локальной, иначе — почему красная:
 * 'ssh', 'scp', 'curl', 'git push', 'npm publish' — прежние пять (t1912; первое слово без папки, .exe/.cmd/.bat и регистра,
 * у git и npm — подкоманда среди слов: git -C x push тоже push); 'wrapper' — обёртка-интерпретатор (sh -c, powershell -c, env, npx, node…) в любом слове;
 * 'address' — адрес сервера (\\сервер, //сервер, http:, user@host); 'other' — всё, что не в белом списке.
 * Без «да» идёт только: команда, первое слово которой — из LOCAL (после снятия кавычек, обратных кос, .exe и регистра; путь к программе — уже не она),
 * git с подкомандой чтения сразу после git (опция перед ней, git -c alias…, — красное), или точная команда из EXACT. Ошибка — только в сторону лишнего «да».
 * Копия — page.js (окно грузит файл тегом script и require не умеет): тело одно и то же до буквы, проба t1978 сверяет текст и ответы.
 * Цепочки и звёздочки check уже не пускает.
 * @param {string} cmd
 */
function externalOf(cmd) {
  const s = String(cmd || '').trim();
  if (!s) return '';
  const words = s.split(/\s+/).map((w) => w.replace(/^["']+|["']+$/g, ''));
  const prog = (words[0].split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
  if (prog === 'ssh' || prog === 'scp' || prog === 'curl') return prog;
  const rest = words.slice(1).map((w) => w.toLowerCase());
  if (prog === 'git' && rest.includes('push')) return 'git push';
  if (prog === 'npm' && (rest.includes('publish') || rest.includes('pub'))) return 'npm publish';
  // Белый список (t1978): заведомо локальные команды чтения, которые не запускают других программ и сами не ходят в сеть.
  const LOCAL = ['dir', 'ls', 'tree', 'cat', 'type', 'head', 'tail', 'wc', 'grep', 'findstr', 'diff', 'cmp', 'cut', 'uniq', 'stat', 'file', 'du', 'df',
    'pwd', 'date', 'echo', 'ver', 'whoami', 'hostname', 'uname', 'where', 'which', 'md5sum', 'sha256sum'];
  const GIT_READ = ['status', 'log', 'diff', 'show', 'blame', 'shortlog', 'describe', 'rev-parse', 'ls-files'];
  const EXACT = ['claude --version', 'codex --version', 'git --version'];
  const WRAPPERS = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh', 'wsl', 'env', 'npx', 'node', 'deno', 'bun',
    'python', 'python3', 'py', 'pythonw', 'perl', 'ruby', 'php', 'cscript', 'wscript', 'mshta', 'rundll32', 'start', 'call', 'xargs', 'busybox'];
  const bare = s.replace(/["']/g, '');
  const norm = (/** @type {string} */ w) => w.replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com)$/, '');
  const base = (/** @type {string} */ w) => (w.replace(/["']/g, '').split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
  if (bare.split(/[\s=,]+/).some((w) => WRAPPERS.includes(base(w)) || WRAPPERS.includes(norm(w)))) return 'wrapper';
  // Сетевой путь — две косые подряд в любом сочетании (\\, //, \/, /\) и префикс \??\ (\??\UNC\сервер): Windows и Git Bash считают их адресом.
  if (/[\\/]{2}|[\\/]\?\?[\\/]|@|\b(https?|s?ftps?|ssh|smb|file|git):/i.test(bare)) return 'address';
  // Перевод строки, управляющие знаки и запятая — красное: две команды в одной строке и склейка с соседним правом в --allowedTools.
  if (/[\u0000-\u001f\u007f\u0085\u2028\u2029,]/.test(s)) return 'other';
  if (EXACT.includes(bare.split(/\s+/).join(' ').toLowerCase())) return '';
  const first = norm(words[0]);
  if (LOCAL.includes(first)) return '';
  if (first === 'git' && words.length > 1 && GIT_READ.includes(norm(words[1]))) return '';
  return 'other';
}

/**
 * Красная ли команда у этой автоматизации (t2057, d930, t1981): externalOf и ещё git любой подкомандой, когда у прогона есть «Писать в папку проекта».
 * Агент с правом записи впишет в .git/config проекта core.fsmonitor, core.pager или diff.external — и git status, log, diff запустят любую программу.
 * Ответ 'git' — только по этой причине. Копия правила — page.js (extOf). @param {string} cmd @param {Config | null | undefined} cfg
 */
function externalFor(cmd, cfg) {
  const k = externalOf(cmd);
  if (k || !cfg || !cfg.writeProject) return k;
  const first = (String(cmd || '').trim().split(/\s+/)[0] || '').replace(/["'\\]/g, '').toLowerCase().replace(/\.(exe|com|cmd|bat)$/, '');
  return first === 'git' ? 'git' : '';
}

/**
 * Сетевые команды в тексте скрипта автоматизации (t2034) — единственное место списка. Скрипт, в тексте которого есть хотя бы одна,
 * может отправить данные наружу: он стоит до отдельного красного «да» (scriptRun — код net), обычного «да» на текст мало.
 * Только программы и команды PowerShell: обращения к сети из кода (fetch в .js, Net.WebClient) поиск по словам не ловит — их видно в тексте.
 */
const NET_CMDS = ['curl', 'wget', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'start-bitstransfer', 'bitsadmin', 'ssh', 'scp', 'sftp', 'ftp', 'rsync', 'telnet'];
const NET_RE = new RegExp(`(?<![\\w-])(${NET_CMDS.join('|')})(?:\\.exe)?(?![\\w-])`, 'gi');

/**
 * Какие сетевые команды из NET_CMDS есть в тексте скрипта (t2034), в порядке первого появления, строчными. Слово ищется целиком
 * (curly, my-curl, curl_x — не оно) и ещё раз после снятия знаков, которыми его прячут: обратной кавычки PowerShell (c`url),
 * ^ cmd (c^url), кавычек и обратной косой bash (c''url, c\url). Файл в UTF-16 (знак порядка байтов FF FE или FE FF) читается как UTF-16.
 * Ошибка — только в сторону лишнего красного «да». @param {string | Buffer | null} body
 */
function netOf(body) {
  if (!body) return [];
  let text = '';
  if (Buffer.isBuffer(body)) {
    if (body[0] === 0xff && body[1] === 0xfe) text = body.subarray(2).toString('utf16le');
    else if (body[0] === 0xfe && body[1] === 0xff) { const b = Buffer.from(body.subarray(2)); if (b.length % 2) b[b.length - 1] = 0; text = b.swap16().toString('utf16le'); }
    else text = body.toString('utf8');
  } else text = String(body);
  text = text.replace(/\0/g, '');
  /** @type {string[]} */
  const found = [];
  for (const t of [text, text.replace(/[`^"'\\]/g, '')]) for (const m of t.matchAll(NET_RE)) { const w = m[1].toLowerCase(); if (!found.includes(w)) found.push(w); }
  return found;
}

/**
 * @typedef {{ kind: string, date?: string, time: string, day?: number, hours?: number }} Repeat
 * kind: once — один раз (date), daily, weekdays — пн–пт, weekly — день day (0 — воскресенье), hours — каждые hours часов от date и time.
 * @typedef {{ name?: string, agent?: 'claude' | 'codex', model: string, budget: number, repeat?: Repeat, catchUp?: boolean, notify?: boolean, writeProject?: boolean, internet?: boolean, commands?: string[], conditions?: import('./conditions').Conditions, memory?: number, telegram?: 'text' | 'status' | 'off', pay?: 'sub' | 'key', script?: Script, skills?: string[], browser?: { pages: string[] }, sites?: string[], events?: { on?: string[], after?: string[], perHour?: number, waitHours?: number, folder?: Folder } }} Config
 * @typedef {{ path: string, mask?: string, each?: boolean }} Folder
 * agent — чем запускать прогон (t1908): claude или codex; нет ключа — claude. У codex budget хранится, но не действует: codex не останавливается по деньгам.
 * pay — чем платит прогон (t1909): sub — подписка, key — API-ключ «Кредитов» (расход — в их журнал); нет ключа — подписка.
 * memory — сколько прошлых итогов добавлять к заданию (t1905, п. 15): 0–5, нет ключа — 1.
 * script — скрипт вместо агента (t1911, п. 4): file — run.js, run.ps1 или run.sh (имя без папки — в папке описания; путь — от папки проекта или полный),
 * или command — готовая команда; agent: true — связка: агент запускается, только если скрипт вернул 1. Код выхода: 0 — тихо, 1 — есть что сообщить, другой — сбой.
 * @typedef {{ file?: string, command?: string, agent?: boolean }} Script
 * skills — скиллы по имени (t1912, п. 18): <папка claude>\skills\<имя>\SKILL.md или <проект>\.claude\skills\<имя>\SKILL.md; текст уходит в задание, только после «да» человека.
 * @typedef {{ dir: string, project: string, on: boolean, seen?: string, script?: { hash: string, at: string, net?: string }, skills?: Record<string, { hash: string, at: string }>, external?: { cmd: string, at: string }[], agent?: AgentMark, desc?: DescMark }} RegEntry
 * agent — автоматизацию создал или поправил агент командой kermach auto (t1915, п. 16): пока человек не посмотрит «было — стало»
 * и не нажмёт «Посмотреть и включить», она выключена и прогон отказывает. Лежит в реестре компьютера: из проекта агент её не снимет.
 * @typedef {{ kind: 'new' | 'edit', at: string, last: string, edits: number }} AgentMark
 * desc — описание, которое одобрил человек (t1973): хэш настроек и задания после «Включить», сохранения в окне или «Посмотреть и включить».
 * Снимок того же текста — <данные>\automation-approved\<id>\. Файлы в папке не совпали с хэшем — их правили мимо окна и команды kermach auto:
 * прогон отказывает, окно показывает «было — стало». Записи без desc (включены до t1973) получают его при первом открытии окна или первом прогоне (adopt).
 * @typedef {{ hash: string, at: string }} DescMark
 * skills — «да» человека на скилл (t1912): имя → хэш текста, который он видел; external — «да» на команды за пределами компьютера: точный текст команды и когда.
 * project — папка проекта или '' у общей; seen — время последнего просмотренного прогона.
 * script — «да» человека на скрипт (t1911): хэш того, что он видел; net — красное «да» сетевому скрипту (t2034): тот же хэш. Лежит в реестре компьютера, не в automation.json: описание проекта едет через git
 * и его может править агент — разрешить скрипт может только человек кнопкой в окне.
 * @typedef {{ id: string, dir: string, project: string, cfg: Config | null, raw: any, task: string, error: string, on: boolean, foreign: boolean, agent?: '' | 'new' | 'edit' | 'outside' | 'foreign' }} Item
 * agent — у своей записи реестра есть пометка агента (t1915) или файлы описания не совпали с одобренным хэшем — 'outside' (t1973): тогда on всегда false.
 * agent 'foreign' (t2141) — своя запись реестра у пачки без одобренного хэша: человек на этом компьютере её не подтверждал (lookOf).
 * foreign — в реестре этого компьютера её нет (или там другая папка): пришла с папкой проекта или общая положена файлами в папку данных мимо окна (t2033).
 * Такая выключена, прогон её не находит (find — null), задачи Планировщика у неё нет, пока человек не нажал «Включить».
 * raw — automation.json как прочитан, без проверки (null — не прочитан): окно показывает из него имя и поля описания с ошибкой (t377). Прогон и Планировщик берут только cfg.
 * @typedef {{ stamp: string, start: string, end: string, exit: number, status: string, cost?: number, agent?: string, model?: string, session?: string, thread?: string,
 *   denials?: number, files?: string[], error?: string, quiet?: boolean, costUnknown?: boolean, reasons?: string[], merged?: number, pay?: string, limit?: string, monthLimit?: { spent: number, limit: number }, boardNote?: string,
 *   copy?: { name: string, branch: string, path: string, files: number, list?: string[], error?: string }, paused?: string[] }} Result
 * copy — правка прогона в копии проекта (t1920, п. 20), paused — невлитые копии, из-за которых прогон на паузе.
 * skipped — пропущен по условию запуска (t1907): reasons — причины, merged — сколько пропусков слито в ждущий догон;
 * или кончился лимит подписки (t1909): limit — строка лимита из вывода агента, догона нет. pay — чем платил прогон (key — API-ключ).
 * status: done — готово, error — ошибка, budget — остановлен лимитом, refused — отказ до запуска claude, stopped — остановлен по времени, cancelled — остановлен вами («Стоп», t1903; costUnknown — цена не пришла).
 */

/**
 * Перевод текста ошибки (t1950): (ключ, русский текст, подстановки {имя}) → текст на языке человека.
 * @typedef {(key: string, ru: string, vars?: Record<string, any>) => string} Say
 */
/** Русский текст из кода — когда переводчика не дали. @type {Say} */
const RU = require('./lang').sayer('', '');
/**
 * Переводчик на языке папки данных (поле lang в settings.json, как у прогона — lang.js). Словарь читается при первом тексте ошибки:
 * list зовётся на каждое изменение в окне, а ошибки в описаниях редки. @param {string} dataDir @returns {Say}
 */
function sayOf(dataDir) {
  /** @type {Say | null} */
  let f = null;
  return (key, ru, vars) => (f || (f = require('./lang').sayer(dataDir)))(key, ru, vars);
}

/** Проверка automation.json. Возвращает текст ошибки или ''. Правила — пробы spikes\t252-auto\РАЗБОР.md, раздел 1. @param {any} cfg @param {Say} [say] язык ошибки (t1950) */
function check(cfg, say = RU) {
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return say('auto.chk.notObject', 'automation.json — не объект');
  const text = JSON.stringify(cfg);
  if (/add[-_]?dir/i.test(text)) return say('auto.chk.addDir', 'запрещено --add-dir: он пускает запись вне папки автоматизации (проба i)');
  if (/mcp__/i.test(text)) return say('auto.chk.mcp', 'MCP выключены: инструменты mcp__ в automation.json не принимаются');
  for (const k of Object.keys(cfg)) if (!KEYS.includes(k)) return say('auto.chk.unknownKey', 'неизвестный ключ «{k}»: допустимы {list}', { k, list: KEYS.join(', ') });
  if (cfg.batch !== undefined) return checkBatch(cfg, say);
  if (cfg.agent !== undefined && !AGENTS.includes(cfg.agent)) return say('auto.chk.agent', 'agent — один из {list}', { list: AGENTS.join(', ') });
  if (cfg.agent === 'codex') {
    if (typeof cfg.model !== 'string' || !(cfg.model === 'auto' || CODEX_MODEL_RE.test(cfg.model))) return say('auto.chk.codexModel', 'модель codex — auto (как в настройках codex) или имя модели, например gpt-6-luna');
  } else if (!MODELS.includes(cfg.model)) return say('auto.chk.model', 'модель — одна из {list}', { list: MODELS.join(', ') });
  if (cfg.pay !== undefined && !PAYS.includes(cfg.pay)) return say('auto.chk.pay', 'pay — sub (подписка) или key (API-ключ из «Кредитов»)');
  if (cfg.pay === 'key' && cfg.agent === 'codex') return say('auto.chk.keyCodex', 'API-ключ из «Кредитов» — только для claude: у codex оплата только подпиской (pay: sub)');
  if (typeof cfg.budget !== 'number' || !(cfg.budget > 0) || cfg.budget > 100) return say('auto.chk.budget', 'нет лимита денег: ключ budget, число больше 0 (доллары на прогон)');
  for (const k of ['catchUp', 'notify', 'writeProject', 'internet']) if (cfg[k] !== undefined && typeof cfg[k] !== 'boolean') return say('auto.chk.bool', '{k} — true или false', { k });
  if (cfg.memory !== undefined && !(Number.isInteger(cfg.memory) && cfg.memory >= 0 && cfg.memory <= 5)) return say('auto.chk.memory', 'memory — целое число от 0 до 5 (сколько прошлых итогов помнить)');
  if (cfg.telegram !== undefined && !['text', 'status', 'off'].includes(cfg.telegram)) return say('auto.chk.telegram', 'telegram — text (с текстом итога), status (только статус) или off (не отправлять)');
  if (cfg.name !== undefined && (typeof cfg.name !== 'string' || cfg.name.length > 200)) return say('auto.chk.name', 'name — строка до 200 знаков');
  if (cfg.repeat !== undefined) { const bad = checkRepeat(cfg.repeat, say); if (bad) return bad; }
  if (cfg.events !== undefined) { const bad = checkEvents(cfg.events, say); if (bad) return bad; } // запуск по событию (t1916)
  { const bad = require('./conditions').check(cfg.conditions); if (bad) return bad; } // условия запуска (t1907)
  if (cfg.script !== undefined) { const bad = checkScript(cfg.script, say); if (bad) return bad; } // скрипт вместо агента (t1911)
  if (cfg.browser !== undefined) { const bad = require('./browser').check(cfg.browser, say); if (bad) return bad; } // встроенный браузер (t1922)
  if (cfg.sites !== undefined) { const bad = checkSites(cfg.sites, say); if (bad) return bad; } // адреса сайтов для скрипта (t2102)
  if (cfg.skills !== undefined) { // скиллы по имени (t1912, п. 18)
    if (!Array.isArray(cfg.skills) || cfg.skills.length > SKILLS_MAX) return say('auto.chk.skills', 'skills — список имён скиллов, не больше {max}, например ["wp-backup"]', { max: SKILLS_MAX });
    for (const s of cfg.skills) if (typeof s !== 'string' || !SKILL_RE.test(s)) return say('auto.chk.skillName', 'имя скилла «{s}» — латинские буквы, цифры, «-» и «_», до 64 знаков: это имя папки скилла', { s: String(s) });
    if (new Set(cfg.skills.map((s) => s.toLowerCase())).size !== cfg.skills.length) return say('auto.chk.skillTwice', 'скилл назван в skills дважды');
    if (cfg.skills.length && cfg.agent === 'codex') return say('auto.chk.skillCodex', 'скиллы — только для claude: codex их не получает');
  }
  const cmds = cfg.commands === undefined ? [] : cfg.commands;
  if (!Array.isArray(cmds)) return say('auto.chk.commands', 'commands — список команд, например ["git status"]');
  for (const c of cmds) {
    if (typeof c !== 'string' || !c.trim()) return say('auto.chk.emptyCmd', 'пустая команда в commands');
    if (/^(write|edit)\b/i.test(c.trim())) return say('auto.chk.bareWrite', 'голое {c} не принимается: запись разрешена только в свою папку (проба j3)', { c: c.trim() });
    if (/^bash\b/i.test(c.trim()) || /[*;&|<>`$()]/.test(c)) return say('auto.chk.notNamed', 'команда «{c}» не поимённая: нужна одна команда без звёздочек и цепочек, например "git status"', { c });
  }
  return '';
}

/**
 * Описание вида «пачка» (t2134): общие ключи — как у остальных, плюс поле batch; агент, скрипт, события и права агента — ошибка.
 * Месячный лимит (обязателен) проверяет не эта функция, а create и writeDesc: ему нужна папка данных (spend.limitSet). @param {any} cfg @param {Say} say
 */
function checkBatch(cfg, say) {
  const b = cfg.batch;
  for (const k of BATCH_NOT) if (cfg[k] !== undefined) return say('auto.chk.batchNot', 'у вида «пачка» нет ключа «{k}»: пачка — это запросы к Claude без агента, скрипта и событий', { k });
  if (!b || typeof b !== 'object' || Array.isArray(b)) return say('auto.chk.batchObj', 'batch — объект: prompt или recipe, files и/или lines, web, maxTokens, effort');
  for (const k of Object.keys(b)) if (!BATCH_KEYS.includes(k)) return say('auto.chk.batchKey', 'неизвестный ключ batch.{k}: допустимы {list}', { k, list: BATCH_KEYS.join(', ') });
  if (cfg.pay !== 'key') return say('auto.chk.batchPay', 'пачка оплачивается только API-ключом из «Кредитов»: нужен pay: key');
  if (!BATCH_MODELS.includes(cfg.model)) return say('auto.chk.batchModel', 'модель пачки — одна из {list}', { list: BATCH_MODELS.join(', ') });
  if (!cfg.repeat) return say('auto.chk.batchRepeat', 'у пачки нужно расписание (repeat): одна пачка на один срок расписания');
  { const bad = checkRepeat(cfg.repeat, say); if (bad) return bad; }
  if (b.prompt !== undefined && (typeof b.prompt !== 'string' || b.prompt.length > BATCH_PROMPT_MAX)) return say('auto.chk.batchPrompt', 'batch.prompt — текст до {max} знаков', { max: BATCH_PROMPT_MAX });
  if (b.recipe !== undefined && !BATCH_RECIPES.includes(b.recipe)) return say('auto.chk.batchRecipe', 'batch.recipe — один из встроенных рецептов: {list}', { list: BATCH_RECIPES.join(', ') });
  if (!(typeof b.prompt === 'string' && b.prompt.trim()) && !b.recipe) return say('auto.chk.batchNoPrompt', 'у пачки нет указания: нужен batch.prompt или batch.recipe');
  const list = (/** @type {any} */ v, /** @type {number} */ max, /** @type {number} */ len) => v === undefined || (Array.isArray(v) && v.length <= max && v.every((x) => typeof x === 'string' && x.trim() && x.length <= len));
  if (!list(b.files, BATCH_FILES_MAX, FOLDER_MASK_MAX)) return say('auto.chk.batchFiles', 'batch.files — список масок файлов проекта, не больше {max}, например ["docs/*.md"]', { max: BATCH_FILES_MAX });
  if (!list(b.lines, BATCH_LINES_MAX, BATCH_LINE_MAX)) return say('auto.chk.batchLines', 'batch.lines — список строк, не больше {max}, каждая до {len} знаков', { max: BATCH_LINES_MAX, len: BATCH_LINE_MAX });
  if (!((b.files || []).length || (b.lines || []).length)) return say('auto.chk.batchNoSource', 'у пачки нет источника: нужен batch.files или batch.lines');
  for (const f of b.files || []) if (/^[\\/]|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/.test(f.trim())) return say('auto.chk.batchOutside', 'маска «{f}» ведёт вне папки проекта', { f });
  if (b.web !== undefined && typeof b.web !== 'boolean') return say('auto.chk.bool', '{k} — true или false', { k: 'batch.web' });
  if (b.maxTokens !== undefined && !(Number.isInteger(b.maxTokens) && b.maxTokens > 0 && b.maxTokens <= BATCH_TOKENS_MAX)) return say('auto.chk.batchTokens', 'batch.maxTokens — целое от 1 до {max}', { max: BATCH_TOKENS_MAX });
  if (b.effort !== undefined && !['low', 'medium', 'high'].includes(b.effort)) return say('auto.chk.batchEffort', 'batch.effort — low, medium или high');
  if (cfg.budget !== undefined && (typeof cfg.budget !== 'number' || !(cfg.budget > 0) || cfg.budget > 100)) return say('auto.chk.budget', 'нет лимита денег: ключ budget, число больше 0 (доллары на прогон)');
  for (const k of ['catchUp', 'notify']) if (cfg[k] !== undefined && typeof cfg[k] !== 'boolean') return say('auto.chk.bool', '{k} — true или false', { k });
  if (cfg.memory !== undefined && !(Number.isInteger(cfg.memory) && cfg.memory >= 0 && cfg.memory <= 5)) return say('auto.chk.memory', 'memory — целое число от 0 до 5 (сколько прошлых итогов помнить)');
  if (cfg.telegram !== undefined && !['text', 'status', 'off'].includes(cfg.telegram)) return say('auto.chk.telegram', 'telegram — text (с текстом итога), status (только статус) или off (не отправлять)');
  if (cfg.name !== undefined && (typeof cfg.name !== 'string' || cfg.name.length > 200)) return say('auto.chk.name', 'name — строка до 200 знаков');
  { const bad = require('./conditions').check(cfg.conditions); if (bad) return bad; }
  return '';
}

/**
 * Пачке нужен месячный лимит, заданный человеком (t2134): без него описание не пишется. dataDir пустой — проверить нечем, решает прогон.
 * @param {any} cfg @param {string} dataDir @param {Say} say
 */
function batchLimit(cfg, dataDir, say) {
  if (!cfg || cfg.batch === undefined || !dataDir) return '';
  return require('./spend').limitSet(dataDir) ? '' : say('auto.chk.batchLimit', 'у пачки нет месячного лимита денег: задайте «Лимит в месяц на API-ключе» в окне «Автоматизации» — без него пачка по расписанию не сохраняется');
}

/**
 * Ключ events (t1916): on — события из EVENTS, after — номера автоматизаций, после которых запускаться, perHour — запусков по событию в час (1–60).
 * waitHours (t1917) — через сколько часов ожидания ответа карта даёт событие card-waiting (1–168, нет ключа — WAIT_HOURS).
 * Хотя бы одно событие или одна автоматизация в after. Свой номер в after и круг цепочки ловит chainLoop: для них нужен реестр. @param {any} e @param {Say} [say]
 */
function checkEvents(e, say = RU) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return say('auto.chk.events', 'events — объект: { "on": ["commit"], "after": ["a-1234abcd"], "perHour": 6 }');
  for (const k of Object.keys(e)) if (!EVENT_KEYS.includes(k)) return say('auto.chk.eventsKey', 'events: неизвестный ключ «{k}»: допустимы {list}', { k, list: EVENT_KEYS.join(', ') });
  const on = e.on === undefined ? [] : e.on;
  if (!Array.isArray(on) || on.some((/** @type {any} */ x) => !EVENTS.includes(x)) || new Set(on).size !== on.length) return say('auto.chk.eventsOn', 'events.on — список без повторов из {list}', { list: EVENTS.join(', ') });
  const after = e.after === undefined ? [] : e.after;
  if (!Array.isArray(after) || after.length > AFTER_MAX || after.some((/** @type {any} */ x) => typeof x !== 'string' || !ID_RE.test(x)) || new Set(after).size !== after.length) return say('auto.chk.eventsAfter', 'events.after — номера автоматизаций вида a-1234abcd без повторов, не больше {max}', { max: AFTER_MAX });
  if (e.perHour !== undefined && !(Number.isInteger(e.perHour) && e.perHour >= 1 && e.perHour <= 60)) return say('auto.chk.perHour', 'events.perHour — сколько раз в час можно запускать по событию: целое число от 1 до 60');
  if (e.waitHours !== undefined && !(Number.isInteger(e.waitHours) && e.waitHours >= 1 && e.waitHours <= 168)) return say('auto.chk.waitHours', 'events.waitHours — сколько часов карта ждёт ответа до запуска: целое число от 1 до 168');
  if (e.folder !== undefined) { const bad = checkFolder(e.folder, say); if (bad) return bad; }
  if (!on.length && !after.length && e.folder === undefined) return say('auto.chk.eventsEmpty', 'events: не выбрано ни одного события');
  return '';
}

/** Маски имён из строки: «*.pdf, *.docx» → ['*.pdf', '*.docx']. Пустая строка — []. @param {any} mask */
const maskParts = (mask) => String(mask || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/**
 * Ключ events.folder (t1918): папка — полный путь, маска — маски имён через запятую, each — true или false. Текст ошибки или ''.
 * @param {any} f @param {Say} [say]
 */
function checkFolder(f, say = RU) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return say('auto.chk.folder', 'events.folder — объект: { "path": "D:\\\\Входящие", "mask": "*.pdf", "each": false }');
  for (const k of Object.keys(f)) if (!FOLDER_KEYS.includes(k)) return say('auto.chk.folderKey', 'events.folder: неизвестный ключ «{k}»: допустимы {list}', { k, list: FOLDER_KEYS.join(', ') });
  const p = f.path;
  if (typeof p !== 'string' || !p.trim() || p.length > FOLDER_PATH_MAX || /[\u0000-\u001f"<>|*?]/.test(p) || !path.isAbsolute(p)) return say('auto.chk.folderPath', 'events.folder.path — полный путь папки, например D:\\Входящие, не длиннее {max} знаков', { max: FOLDER_PATH_MAX });
  if (f.mask !== undefined && (typeof f.mask !== 'string' || f.mask.length > FOLDER_MASK_MAX || !maskParts(f.mask).every((x) => MASK_PART_RE.test(x)))) return say('auto.chk.folderMask', 'events.folder.mask — маски имён файлов через запятую, например *.pdf, *.docx; без папок, не длиннее {max} знаков', { max: FOLDER_MASK_MAX });
  if (f.each !== undefined && typeof f.each !== 'boolean') return say('auto.chk.folderEach', 'events.folder.each — true (прогон на каждый файл) или false (один прогон на пачку файлов)');
  return '';
}

/**
 * Подходит ли имя файла под маски (t1918): без масок — любое; * — любые знаки, ? — один знак; регистр не важен, как в Windows.
 * @param {string} name @param {any} mask
 */
function maskHit(name, mask) {
  const key = String(mask || '');
  let re = MASK_RES.get(key);
  if (re === undefined) {
    const parts = maskParts(key);
    // Одно выражение на строку масок: слежение зовёт maskHit на каждое имя папки каждые 5 с.
    re = parts.length ? new RegExp(`^(?:${parts.map((m) => m.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')).join('|')})$`) : null;
    if (MASK_RES.size > 200) MASK_RES.clear();
    MASK_RES.set(key, re);
  }
  return !re || re.test(String(name).toLowerCase());
}
/** Собранные выражения масок: строка масок → выражение (null — масок нет, подходит всё). @type {Map<string, RegExp | null>} */
const MASK_RES = new Map();

/** Есть ли у описания хоть одно событие запуска (t1916). @param {any} cfg */
const hasEvents = (cfg) => !!(cfg && cfg.events && ((Array.isArray(cfg.events.on) && cfg.events.on.length) || (Array.isArray(cfg.events.after) && cfg.events.after.length) || (cfg.events.folder && typeof cfg.events.folder === 'object')));

/**
 * Цепочка, замкнутая в круг (t1916, п. 6, защита 3): после «A» запускается «B», после «B» — снова «A». Граф — все свои автоматизации этого компьютера
 * (реестр и общая папка) с описанием на диске; у автоматизации id вместо её файла — cfg, который сейчас сохраняют. Ответ — текст отказа или ''.
 * Ребро X → Y: Y запускается после X (X есть в Y.events.after). Ищется путь от id обратно к id; свой номер в after — круг из одной.
 * @param {string} dataDir @param {string} id @param {any} cfg @param {Say} [say]
 */
function chainLoop(dataDir, id, cfg, say = RU) {
  if (!dataDir) return '';
  const afterOf = (/** @type {any} */ c) => (c && c.events && Array.isArray(c.events.after) ? c.events.after.filter((/** @type {any} */ x) => typeof x === 'string') : []);
  /** @type {Map<string, { name: string, after: string[] }>} */
  const g = new Map();
  /** @type {Map<string, string>} */
  const dirs = new Map();
  const reg = registry(dataDir);
  for (const k of Object.keys(reg)) if (ID_RE.test(k) && reg[k] && reg[k].dir) dirs.set(k, reg[k].dir);
  for (const d of idDirs(commonRoot(dataDir))) if (!dirs.has(path.basename(d))) dirs.set(path.basename(d), d);
  for (const [k, d] of dirs) {
    if (k === id) continue;
    try { const c = JSON.parse(readSmall(path.join(d, 'automation.json'))); g.set(k, { name: String((c && c.name) || k), after: afterOf(c) }); } catch { /* нет файла — связей нет */ }
  }
  g.set(id, { name: String((cfg && cfg.name) || id), after: afterOf(cfg) });
  /** Кто запускается после x. @param {string} x */
  const next = (x) => [...g.keys()].filter((y) => /** @type {any} */ (g.get(y)).after.includes(x));
  /** @type {string[] | null} */
  let loop = null;
  const seen = new Set();
  /** @param {string} x @param {string[]} way */
  const walk = (x, way) => {
    for (const y of next(x)) {
      if (loop) return;
      if (y === id) { loop = [...way, y]; return; }
      if (seen.has(y)) continue;
      seen.add(y);
      walk(y, [...way, y]);
    }
  };
  walk(id, [id]);
  if (!loop) return '';
  const names = /** @type {string[]} */ (loop).map((x) => `«${/** @type {any} */ (g.get(x)).name}»`).join(' → ');
  return say('auto.chk.chainLoop', 'цепочка замыкается в круг: {path}. Автоматизация запустила бы сама себя — уберите одну из связей «Запускать после»', { path: names });
}

/** Ключ script (t1911): ровно одно из file и command; agent — true или false. Текст ошибки или ''. @param {any} s @param {Say} [say] язык ошибки (t1950) */
function checkScript(s, say = RU) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return say('auto.chk.scriptObj', 'script — объект: { "file": "run.js" } или { "command": "…" }');
  for (const k of Object.keys(s)) if (!SCRIPT_KEYS.includes(k)) return say('auto.chk.scriptKey', 'script: неизвестный ключ «{k}»: допустимы {list}', { k, list: SCRIPT_KEYS.join(', ') });
  if ((s.file === undefined) === (s.command === undefined)) return say('auto.chk.scriptOne', 'script — либо file (файл скрипта), либо command (команда), одно из двух');
  if (s.file !== undefined) {
    if (typeof s.file !== 'string' || !s.file.trim() || s.file.length > 500 || /[\0\r\n]/.test(s.file)) return say('auto.chk.scriptFile', 'script.file — путь к файлу скрипта до 500 знаков');
    if (!Object.prototype.hasOwnProperty.call(SCRIPT_EXT, path.extname(s.file.trim()).toLowerCase())) return say('auto.chk.scriptExt', 'script.file — файл {list}', { list: Object.keys(SCRIPT_EXT).join(', ') });
  }
  if (s.command !== undefined && (typeof s.command !== 'string' || !s.command.trim() || s.command.length > 2000 || /[\0\r\n]/.test(s.command))) return say('auto.chk.scriptCmd', 'script.command — команда одной строкой до 2000 знаков');
  if (s.agent !== undefined && typeof s.agent !== 'boolean') return say('auto.chk.scriptAgent', 'script.agent — true или false');
  return '';
}

/** Сколько адресов в поле «Адреса сайтов» (t2102). */
const SITES_MAX = 50;

/**
 * Адрес сайта из поля «Адреса сайтов» (t2102): пробелы по краям снимаются, адрес без схемы получает https://.
 * Копия правила — page.js (siteOf): окно подсказывает сразу, решает checkSites. @param {any} s
 */
function normSite(s) {
  const x = String(s === undefined || s === null ? '' : s).trim();
  return !x || /^[a-z][a-z0-9+.-]*:\/\//i.test(x) ? x : `https://${x}`;
}

/** Годится ли адрес: http или https, имя сайта с точкой (или localhost, или [IPv6]), без пробелов и без логина в адресе. @param {any} s */
function siteOk(s) {
  if (typeof s !== 'string' || !s || s.length > 500 || /\s/.test(s)) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const h = u.hostname;
  return h === 'localhost' || h.startsWith('[') || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h);
}

/**
 * Ключ sites (t2102): адреса сайтов, которые получает скрипт автоматизации переменной KERMACH_SITES (по адресу на строку).
 * Пустой список допустим: прогон тогда не запускается и просит вписать адреса. Текст ошибки или ''. @param {any} v @param {Say} [say]
 */
function checkSites(v, say = RU) {
  if (!Array.isArray(v) || v.length > SITES_MAX) return say('auto.chk.sites', 'Адреса сайтов — список, не больше {max} адресов', { max: SITES_MAX });
  for (const s of v) if (!siteOk(s)) return say('auto.chk.siteBad', 'Адреса сайтов: «{s}» — не адрес сайта. Пишите по одному в строке, например https://example.com', { s: String(s).slice(0, 80) });
  return '';
}

/** @param {any} r @param {Say} [say] язык ошибки (t1950) */
function checkRepeat(r, say = RU) {
  if (!r || typeof r !== 'object' || !KINDS.includes(r.kind)) return say('auto.chk.repeatKind', 'повтор — один из {list}', { list: KINDS.join(', ') });
  if (typeof r.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) return say('auto.chk.repeatTime', 'время повтора — ЧЧ:ММ');
  if ((r.kind === 'once' || r.kind === 'hours') && !(typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date))) return say('auto.chk.repeatDate', 'у повтора нет даты ГГГГ-ММ-ДД');
  if (r.kind === 'weekly' && !(Number.isInteger(r.day) && r.day >= 0 && r.day <= 6)) return say('auto.chk.repeatDay', 'день недели — число 0–6');
  if (r.kind === 'hours' && !(Number.isInteger(r.hours) && r.hours >= 1 && r.hours <= 24)) return say('auto.chk.repeatHours', 'каждые N часов — N от 1 до 24');
  return '';
}

/** Ближайший запуск позже from по повтору; null — больше не будет (once в прошлом). Та же формула, что триггеры XML (schedule.js). @param {Repeat} r @param {Date} from */
function nextRun(r, from) {
  const [hh, mm] = r.time.split(':').map(Number);
  const at = (/** @type {Date} */ d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
  const ofDate = (/** @type {string} */ s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, 0, 0); };
  if (r.kind === 'once') { const t = ofDate(/** @type {string} */ (r.date)); return t > from ? t : null; }
  if (r.kind === 'hours') {
    const start = ofDate(/** @type {string} */ (r.date));
    if (start > from) return start;
    const step = /** @type {number} */ (r.hours) * 3600000;
    return new Date(start.getTime() + (Math.floor((from.getTime() - start.getTime()) / step) + 1) * step);
  }
  for (let i = 0; i < 8; i++) {
    const d = at(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
    if (d <= from) continue;
    const wd = d.getDay();
    if (r.kind === 'daily' || (r.kind === 'weekdays' && wd >= 1 && wd <= 5) || (r.kind === 'weekly' && wd === r.day)) return d;
  }
  return null;
}

/**
 * Последний срок по повтору не позже now; null — срока ещё не было (t2134: ключ «одна пачка на один срок»). Формула та же, что nextRun.
 * @param {Repeat} r @param {Date} now @returns {Date | null}
 */
function lastRun(r, now) {
  const [hh, mm] = r.time.split(':').map(Number);
  const ofDate = (/** @type {string} */ s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, 0, 0); };
  if (r.kind === 'once') { const t = ofDate(/** @type {string} */ (r.date)); return t <= now ? t : null; }
  if (r.kind === 'hours') {
    const start = ofDate(/** @type {string} */ (r.date));
    if (start > now) return null;
    const step = /** @type {number} */ (r.hours) * 3600000;
    return new Date(start.getTime() + Math.floor((now.getTime() - start.getTime()) / step) * step);
  }
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i, hh, mm, 0, 0);
    if (d > now) continue;
    const wd = d.getDay();
    if (r.kind === 'daily' || (r.kind === 'weekdays' && wd >= 1 && wd <= 5) || (r.kind === 'weekly' && wd === r.day)) return d;
  }
  return null;
}

const newId = () => `a-${crypto.randomBytes(4).toString('hex')}`;
const commonRoot = (/** @type {string} */ dataDir) => path.join(dataDir, 'automations');

/** Папка автоматизаций в проекте (t1305): своя подпапка .kermach, рядом с роадмапом и отчётами, не вперемешку. */
const HOME = ['.kermach', 'automations'];
/** Старое место — до t1305. */
const OLD_HOME = '.terminalus';
/** Проекты, где переезд в этом процессе уже сделан или не нужен. */
const moved = new Set();

/**
 * Папка автоматизаций проекта; старая .terminalus переезжает в неё одним переименованием. Прогон из старой папки держит в ней
 * открытые файлы — переименование на Windows не пройдёт, папка останется до следующего обращения; жив процесс из running.json — не пробуем вовсе.
 * Новая папка уже есть — переносим по одной то, чего в ней нет; опустевшая старая удаляется.
 * Переезд отложен или не вышел — ответ старая папка: описания и прогоны до переезда читаются и пишутся там, где лежат.
 * @param {string} project
 */
function home(project) {
  const dir = path.join(project, ...HOME);
  const key = path.resolve(project).toLowerCase();
  if (moved.has(key)) return dir;
  const old = path.join(project, OLD_HOME);
  if (!fs.existsSync(old)) { moved.add(key); return dir; }
  if (busy(old)) return old;
  try {
    if (!fs.existsSync(dir)) { fs.mkdirSync(path.dirname(dir), { recursive: true }); fs.renameSync(old, dir); }
    else {
      for (const sub of ['automations', RUNS]) {
        const from = path.join(old, sub);
        for (const n of fs.existsSync(from) ? fs.readdirSync(from) : []) {
          const to = path.join(dir, sub, n);
          if (!fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(path.join(from, n), to); }
        }
        try { fs.rmdirSync(from); } catch {}
      }
      fs.rmdirSync(old);
    }
    moved.add(key);
  } catch {}
  return fs.existsSync(old) ? old : dir;
}

/** Идёт ли прогон из папки: running.json с живым процессом у какой-нибудь автоматизации. @param {string} base */
function busy(base) {
  /** @type {string[]} */
  let ids = [];
  try { ids = fs.readdirSync(path.join(base, RUNS)); } catch { return false; }
  return ids.some((id) => {
    let r = null;
    try { r = readJson(path.join(base, RUNS, id, 'running.json')); } catch {}
    return !!(r && Number.isInteger(r.pid) && !(r.host && r.host !== os.hostname()) && alive(r.pid));
  });
}

/**
 * Путь из реестра со старым местом — в новое, если описание уже переехало (старого пути нет, новый есть); сам файл реестра поправится при следующей записи.
 * @param {RegEntry} r
 */
function fixDir(r) {
  if (!r || !r.project || typeof r.dir !== 'string') return r;
  const old = path.join(r.project, OLD_HOME) + path.sep;
  if (!r.dir.toLowerCase().startsWith(old.toLowerCase())) return r;
  const dir = path.join(r.project, ...HOME, r.dir.slice(old.length));
  return !fs.existsSync(r.dir) && fs.existsSync(dir) ? { ...r, dir } : r;
}

const projectRoot = (/** @type {string} */ project) => path.join(home(project), 'automations');

/**
 * Куда на деле ведёт путь в проекте, если за пределы проекта (ссылка или junction на .kermach и ниже, t523); '' — внутри.
 * Смотрит ближайшую существующую папку пути: её realpath раскрывает все ссылки выше, а новые папки mkdir создаст уже внутри неё.
 * Не прочитать путь — тоже «за пределами»: писать туда нельзя. @param {string} project @param {string} file
 */
function outside(project, file) {
  try {
    const base = fs.realpathSync(path.resolve(project));
    let d = path.resolve(file);
    while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
    const real = fs.realpathSync(d);
    const rel = path.relative(base, real);
    return rel.startsWith('..') || path.isAbsolute(rel) ? real : '';
  } catch (e) { return `${file} (${e instanceof Error ? e.message : e})`; }
}

/** Отказ, если путь в проекте ведёт за его пределы. @param {string} project @param {string} file */
function ownPath(project, file) {
  if (!fs.existsSync(project)) throw new Error(`нет папки проекта ${project}`);
  const real = outside(project, file);
  if (real) throw new Error(`папка .kermach ведёт за пределы проекта: ${real}`);
}

/**
 * Папка прогонов. Проект — из реестра этого компьютера. Нет записи или папки проекта (отказ «нет папки проекта») — папка данных:
 * не создавать папку пропавшего проекта. Папка прогонов в проекте ведёт за его пределы — тоже папка данных: туда ляжет отказ прогона (readItem), а не чужая папка.
 * @param {string} dataDir @param {string} id
 */
function runsOf(dataDir, id) {
  const p = (registry(dataDir)[id] || {}).project;
  const own = p && fs.existsSync(p) ? path.join(home(p), RUNS, id) : '';
  return own && !outside(p, own) ? own : path.join(dataDir, RUNS, id);
}
const workOf = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(runsOf(dataDir, id), 'работа');
const regFile = (/** @type {string} */ dataDir) => path.join(dataDir, 'automations.json');
const same = (/** @type {string} */ a, /** @type {string} */ b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Записать файл целиком: сначала рядом, потом переименовать — прогон и окно не прочитают половину. @param {string} file @param {string} text */
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  // t1675: нет места или файл занят — частично записанный .tmp не остаётся рядом с итогом и реестром.
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* не создан */ }
    throw e;
  }
}

/** Код ошибки «слишком большой» у readSmall. */
const TOO_BIG = 'TOO_BIG';

/**
 * JSON реестра или прогона (t527). Нет файла или битый — null. Больше MAX_SIZE — ошибка «слишком большой»: файл в сотни МБ подвесил бы главный процесс,
 * а что делать с таким файлом, решает вызывающий. @param {string} file
 */
function readJson(file) {
  let text;
  try { text = readSmall(file); } catch (e) { if (/** @type {any} */ (e).code === TOO_BIG) throw e; return null; }
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * Файл — символическая ссылка или ведёт не в свою папку (t1684): такой файл не читается, иначе окно покажет чужой файл
 * за пределами проекта. Папки-ссылки (junction) выше проверяют outside() и readRun. @param {string} file
 */
function linkOut(file) {
  if (fs.lstatSync(file).isSymbolicLink()) return true;
  const rel = path.relative(fs.realpathSync(path.dirname(file)), fs.realpathSync(file));
  return !rel || rel.includes(path.sep) || rel === '..' || path.isAbsolute(rel);
}

/** Файл описания текстом; больше MAX_SIZE — ошибка «слишком большой», файл в память не берётся. Ссылка — отказ (t1684). @param {string} file */
function readSmall(file) {
  if (linkOut(file)) throw new Error(`файл — ссылка, не читаю: ${file}`);
  const size = fs.statSync(file).size;
  if (size > MAX_SIZE) throw Object.assign(new Error(`слишком большой: ${size} байт, предел ${MAX_SIZE}`), { code: TOO_BIG });
  return fs.readFileSync(file, 'utf8');
}

/** Описание на запись: проверка и предел размера задания. Текст ошибки или ''. @param {Config} cfg @param {string} task @param {Say} [say] язык ошибки (t1950) */
function checkSave(cfg, task, say = RU) {
  const size = Buffer.byteLength(task);
  // Запуск по событию (t1916) — без повтора можно: тогда её запускают только события.
  return check(cfg, say) || (cfg.repeat || hasEvents(cfg) ? '' : say('auto.chk.noWhen', 'нет ни повтора, ни события запуска: автоматизация не запустится никогда'))
    || (size > MAX_SIZE ? say('auto.chk.taskBig', 'задание.md слишком большой: {size} байт, предел {max}', { size, max: MAX_SIZE }) : '');
}

/**
 * Реестр компьютера. Битый или нет файла — пустой. Слишком большой — тоже пустой: описания в папках читаются, но все — чужие и выключены (t2033),
 * а писать в такой реестр нельзя (regWritable) — записи остальных автоматизаций в нём не затираются. @param {string} dataDir @returns {Record<string, RegEntry>}
 */
function registry(dataDir) {
  let r = null;
  try { r = readJson(regFile(dataDir)); } catch {}
  if (!r || typeof r !== 'object' || Array.isArray(r)) return {};
  for (const id of Object.keys(r)) r[id] = fixDir(r[id]);
  return r;
}

/** Отказ, если реестр больше MAX_SIZE (t527): он прочитан пустым, и запись затёрла бы все его записи. Зовётся до первых изменений на диске. @param {string} dataDir */
function regWritable(dataDir) {
  let size = 0;
  try { size = fs.statSync(regFile(dataDir)).size; } catch { return; }
  if (size > MAX_SIZE) throw new Error(`реестр ${regFile(dataDir)} слишком большой: ${size} байт, предел ${MAX_SIZE} — автоматизации не меняю, пока его не уменьшить или не удалить`);
}

/** @param {string} dataDir @param {Record<string, RegEntry>} reg */
function saveRegistry(dataDir, reg) {
  regWritable(dataDir);
  const text = JSON.stringify(reg, null, 2);
  // Новый реестр больше предела не пишется (t1684): следующее чтение сочло бы его пустым, а запись — запретила.
  const size = Buffer.byteLength(text);
  if (size > MAX_SIZE) throw new Error(`реестр вышел бы ${size} байт, предел ${MAX_SIZE} — автоматизации не меняю`);
  writeAtomic(regFile(dataDir), text);
}

/** Описание из папки. @param {string} dir @param {string} project @param {Record<string, RegEntry>} reg @param {Say} [say] язык ошибки проверки (t1950) @returns {Item} */
function readItem(dir, project, reg, say = RU) {
  const id = path.basename(dir);
  let cfg = null;
  let error = '';
  let task = '';
  let cfgText = '';
  const away = project ? outside(project, dir) || outside(project, path.join(home(project), RUNS, id)) : '';
  if (away) error = `папка .kermach ведёт за пределы проекта: ${away}`;
  else {
    try { cfgText = readSmall(path.join(dir, 'automation.json')); cfg = JSON.parse(cfgText); error = check(cfg, say); } catch (e) { error = `automation.json не прочитан: ${e instanceof Error ? e.message : e}`; }
    try { task = readSmall(path.join(dir, 'задание.md')); } catch (e) {
      if (!error) error = /** @type {any} */ (e).code === 'ENOENT' ? 'нет задание.md' : `задание.md не прочитан: ${e instanceof Error ? e.message : e}`;
    }
  }
  const r = reg[id];
  const mine = !!r && same(r.dir, dir);
  // Мимо окна (t1973): одобренный хэш есть, а файлы на диске другие. Пометка агента важнее: её «было — стало» уже идёт с версии человека.
  const agent = !mine ? '' : agentOf(r) || (!away && driftOf(r, cfgText, task) ? 'outside' : !away && lookOf(r, cfgText) ? 'foreign' : '');
  return { id, dir, project, cfg: error ? null : cfg, raw: cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : null, task, error, on: mine && !!r.on && !agent, foreign: !mine, agent };
}

/** Файлы описания не совпали с одобренным хэшем (t1973). Хэша нет (запись до t1973, создана агентом) — сверять не с чем. @param {RegEntry | undefined | null} r @param {string} cfgText @param {string} task */
function driftOf(r, cfgText, task) {
  const d = r && r.desc;
  return !!d && typeof d === 'object' && typeof d.hash === 'string' && d.hash !== descHash(cfgText, task);
}

/**
 * Пачка, которую человек на этом компьютере не подтверждал (t2141, d1064): записи реестра нет (пришла с папкой проекта) или в ней нет
 * одобренного хэша. Пачка платит по ключу, поэтому её включает только экран с ценой (review → approveReview), а не переключатель.
 * Пометка агента — свой путь к тому же экрану. @param {RegEntry | undefined | null} r @param {string} cfgText automation.json
 */
function lookOf(r, cfgText) {
  if (r && (agentOf(r) || (r.desc && typeof r.desc === 'object' && typeof r.desc.hash === 'string'))) return false;
  try { const c = JSON.parse(cfgText); return !!c && typeof c === 'object' && c.batch !== undefined; } catch { return false; }
}

/** Пометка агента в записи реестра (t1915): 'new', 'edit' или ''. @param {RegEntry | undefined | null} r @returns {'' | 'new' | 'edit'} */
function agentOf(r) {
  const a = r && r.agent;
  return a && typeof a === 'object' && (a.kind === 'new' || a.kind === 'edit') ? a.kind : '';
}

/** Папки с номером автоматизации внутри root. @param {string} root */
function idDirs(root) {
  try { return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && ID_RE.test(d.name)).map((d) => path.join(root, d.name)); } catch { return []; }
}

/**
 * Все автоматизации: общие и из папок проектов. Общая своя, если её номер есть в реестре компьютера: путь не сверяется — папку данных могли перенести (t1304).
 * Общая без записи (положена файлами в папку данных мимо окна, d927; запись пропала из реестра) — чужая и выключена, как проектная (t2033).
 * @param {string} dataDir @param {string[]} projects @returns {Item[]}
 */
function list(dataDir, projects) {
  const live = projects.filter((p) => dirAlive.ok(p));
  for (const p of live) home(p); // переезд до чтения реестра: иначе запись со старым путём покажется чужой
  const reg = registry(dataDir);
  const say = sayOf(dataDir);
  const out = idDirs(commonRoot(dataDir)).map((d) => {
    const r = reg[path.basename(d)];
    const it = readItem(d, '', reg, say);
    const agent = agentOf(r) || (it.agent === 'outside' || it.agent === 'foreign' ? it.agent : '');
    return { ...it, foreign: !r, on: !!r && !!r.on && !agent, agent };
  });
  // Мёртвый сетевой проект: readdirSync держал бы все окна 21 с (t1300).
  for (const p of live) for (const d of idDirs(projectRoot(p))) out.push(readItem(d, p, reg, say));
  for (const it of out) DATA_OF.set(it, dataDir);
  return out;
}

/**
 * Отпечаток того, от чего зависит list() (t2095): реестр, живые проекты, папки описаний, время и размер их файлов.
 * Без realpath и чтения файлов: слежение (events.js) перечитывает список только при смене отпечатка — полное чтение 49 описаний
 * держало главный поток 110–130 мс каждые 10 с. Подмену папки ссылкой отпечаток может не заметить: прогон всё равно читает
 * описание заново (find) и отказывает выключенной и непрочитанной. @param {string} dataDir @param {string[]} projects
 */
function listStamp(dataDir, projects) {
  const st = (/** @type {string} */ f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } };
  const parts = [st(regFile(dataDir))];
  const dirs = (/** @type {string} */ root) => { for (const d of idDirs(root)) parts.push(`${d}|${st(path.join(d, 'automation.json'))}|${st(path.join(d, 'задание.md'))}`); };
  dirs(commonRoot(dataDir));
  for (const p of projects) {
    if (!dirAlive.ok(p)) { parts.push(`${p}|нет`); continue; }
    parts.push(p);
    dirs(projectRoot(p));
  }
  return parts.join('\n');
}

/** Описание по номеру из реестра: так его находит прогон. null — номера нет в реестре или папки описания нет. @param {string} dataDir @param {string} id */
function find(dataDir, id) {
  if (!ID_RE.test(id)) return null;
  // Общая без записи — null, как проектная (t2033, d927): папку в <данные>\automations мог положить агент мимо окна, человек её не видел.
  // Прогон отказывает «нет описания», пока человек не нажмёт «Включить» в окне (setOn пишет запись).
  const was = registry(dataDir)[id];
  if (was && was.project && fs.existsSync(was.project)) home(was.project); // переезд до чтения пути: путь из реестра переводится, только когда описание уже в новом месте
  const r = was ? registry(dataDir)[id] : null;
  if (!r || !fs.existsSync(r.dir)) return null;
  const it = readItem(r.dir, r.project || '', { [id]: r }, sayOf(dataDir));
  DATA_OF.set(it, dataDir);
  return it;
}

/**
 * Папка данных, из которой прочитано описание (t1973): store.update по ней запоминает хэш одобренного описания.
 * Окно и пробы зовут update с описанием из find или list — без нового параметра у всех вызовов. @type {WeakMap<object, string>}
 */
const DATA_OF = new WeakMap();

/** Новая автоматизация: папка, файлы, запись в реестре (включена; on: false — сразу выключена, как из шаблона t1913). @param {string} dataDir @param {{ project?: string, cfg: Config, task: string, on?: boolean, agent?: boolean }} o агент (t1915) — с пометкой «создал агент», всегда выключена @returns {string} номер */
function create(dataDir, o) {
  const bad = checkSave(o.cfg, o.task, sayOf(dataDir)) || batchLimit(o.cfg, dataDir, sayOf(dataDir));
  if (bad) throw new Error(bad);
  regWritable(dataDir);
  const id = newId();
  { const loop = chainLoop(dataDir, id, o.cfg, sayOf(dataDir)); if (loop) throw new Error(loop); } // круг цепочки (t1916)
  const dir = path.join(o.project ? projectRoot(o.project) : commonRoot(dataDir), id);
  // Папки проекта ещё нет — mkdir создаст её целиком, ссылок внутри неё быть не может.
  if (o.project && fs.existsSync(o.project)) { ownPath(o.project, dir); ownPath(o.project, path.join(home(o.project), RUNS, id)); }
  fs.mkdirSync(dir, { recursive: true });
  writeAtomic(path.join(dir, 'automation.json'), JSON.stringify(o.cfg, null, 2));
  writeAtomic(path.join(dir, 'задание.md'), o.task);
  const reg = registry(dataDir);
  const now = new Date().toISOString();
  // Создал человек (окно, шаблон) — описание одобрено сразу (t1973). Создал агент — хэша нет: его ставит «Посмотреть и включить».
  reg[id] = { dir, project: o.project || '', on: o.agent ? false : o.on !== false, ...(o.agent ? { agent: { kind: 'new', at: now, last: now, edits: 0 } } : { desc: approvedPut(dataDir, id, dir) }) };
  saveRegistry(dataDir, reg);
  return id;
}

/**
 * Поменять описание — правка человеком в окне. Хэш одобренного описания (t1973) обновляется, если до правки файлы совпадали с ним:
 * правка в окне прогон не останавливает. Были правлены мимо окна или есть пометка агента — хэш прежний, автоматизация ждёт «было — стало»:
 * сохранение формы её не «отмывает». Папка данных — dataDir или та, из которой описание прочитано (find, list).
 * @param {Item} item @param {Config} cfg @param {string} task @param {Say} [say] язык ошибки (t1950); без него — русский @param {string} [dataDir]
 */
function update(item, cfg, task, say = RU, dataDir = '') {
  const data = dataDir || DATA_OF.get(item) || '';
  const clean = !!data && cleanNow(data, item);
  writeDesc(item, cfg, task, say, data);
  if (clean) stampDesc(data, item);
}

/**
 * Записать файлы описания, без хэша (правка агентом t1915 и update). Папка данных известна — цепочка, замкнутая в круг, не пишется (t1916).
 * @param {Item} item @param {Config} cfg @param {string} task @param {Say} say @param {string} [dataDir]
 */
function writeDesc(item, cfg, task, say, dataDir = '') {
  const bad = checkSave(cfg, task, say) || chainLoop(dataDir || DATA_OF.get(item) || '', item.id, cfg, say) || batchLimit(cfg, dataDir || DATA_OF.get(item) || '', say);
  if (bad) throw new Error(bad);
  if (item.project) ownPath(item.project, item.dir);
  writeAtomic(path.join(item.dir, 'automation.json'), JSON.stringify(cfg, null, 2));
  writeAtomic(path.join(item.dir, 'задание.md'), task);
}

/**
 * Своя запись без пометки агента, файлы на диске совпадают с одобренным хэшем или хэша ещё нет (запись до t1973) — можно запомнить новый хэш.
 * Читается с диска заново: описание из окна могло устареть. @param {string} dataDir @param {Item} item
 */
function cleanNow(dataDir, item) {
  const r = registry(dataDir)[item.id];
  if (!r || !same(r.dir, item.dir) || agentOf(r)) return false;
  let now;
  try { now = descText(item.dir); } catch { return false; }
  return !driftOf(r, now.cfg, now.task) && !lookOf(r, now.cfg); // неподтверждённую пачку сохранение формы не одобряет (t2141)
}

/**
 * Включить на этом компьютере (пришедшую с папкой проекта — тоже). Номер занят другой папкой (копия проекта) — папка получает новый номер.
 * Пачку, которую человек здесь не подтверждал (t2141), включает только экран с ценой: seen — текст, который он видел (approveReview).
 * @param {string} dataDir @param {Item} item @param {boolean} on @param {{ cfg: string, task: string }} [seen] @returns {string} номер после включения
 */
function setOn(dataDir, item, on, seen) {
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  let { id, dir } = item;
  // Правка агента (t1915): включает только «Посмотреть и включить» на экране «было — стало» (approveReview), не переключатель.
  if (on && reg[id] && same(reg[id].dir, dir) && agentOf(reg[id])) throw new Error(sayOf(dataDir)('auto.rev.needLook', 'автоматизацию изменил агент — сначала посмотрите «было — стало»'));
  // Читается один раз: то, что проверено, то и одобряется. Папку могли подменить после показа списка.
  const text = seen || (on ? descText(dir) : undefined);
  if (on && !seen && text && lookOf(reg[id] && same(reg[id].dir, dir) ? reg[id] : null, text.cfg)) throw new Error(sayOf(dataDir)('auto.rev.needLookForeign', 'пачка пришла с папкой проекта — сначала посмотрите, что она отправит и сколько стоит'));
  // Мимо окна (t1973): так же — только «Включить» на экране «было — стало». Сверка с диском заново: описание из окна могло устареть.
  if (on && !seen && reg[id] && same(reg[id].dir, dir) && (item.agent === 'outside' || !cleanNow(dataDir, item))) throw new Error(sayOf(dataDir)('auto.rev.needLookOutside', 'описание изменили мимо окна — сначала посмотрите «было — стало»'));
  // Круг цепочки (t1916): описание с ним не включается, даже если файлы собрали мимо окна.
  if (on && item.cfg) { const loop = chainLoop(dataDir, id, item.cfg, sayOf(dataDir)); if (loop) throw new Error(loop); }
  if (reg[id] && !same(reg[id].dir, dir)) {
    id = newId();
    const moved = path.join(path.dirname(dir), id);
    fs.renameSync(dir, moved);
    dir = moved;
  }
  // «Включить» человеком (t1973) — описание одобрено: хэш и снимок. Здесь же первый хэш у записи без него и у пришедшей с папкой проекта.
  reg[id] = { ...(reg[id] || {}), dir, project: item.project, on, ...(on ? { desc: approvedPut(dataDir, id, dir, text) } : {}) };
  saveRegistry(dataDir, reg);
  // Включил человек (t2035): счёт сбоев подряд — заново, иначе первый же сбой снова выключил бы автоматизацию.
  if (on) failsReset(dataDir, id);
  return id;
}

/** Удалить: описание, прогоны, запись реестра. Пришедшую с папкой (не своя) — только описание в папке проекта. @param {string} dataDir @param {Item} item */
function remove(dataDir, item) {
  // Через junction rmSync стёр бы чужую папку за пределами проекта (t523). Папки проекта уже нет — удалять там нечего, запись реестра уберём.
  if (item.project && fs.existsSync(item.dir)) ownPath(item.project, item.dir);
  // Реестр не прочитать — запись и прогоны остались бы без описания; удаление отказывает целиком (t527).
  regWritable(dataDir);
  fs.rmSync(item.dir, { recursive: true, force: true });
  const reg = registry(dataDir);
  if (reg[item.id] && same(reg[item.id].dir, item.dir)) {
    // Путь прогонов — до удаления записи: проект проектной берётся из неё.
    const runs = runsOf(dataDir, item.id);
    delete reg[item.id];
    saveRegistry(dataDir, reg);
    fs.rmSync(runs, { recursive: true, force: true });
    fs.rmSync(reviewDir(dataDir, item.id), { recursive: true, force: true });
    fs.rmSync(approvedDir(dataDir, item.id), { recursive: true, force: true });
  }
}

/**
 * Корзина (t2109, слова Ростислава 21.11 «агент не только создавал автоматизации но и удалял их»): kermach auto delete не стирает, а переносит.
 * Описание и прогоны проектной — в <проект>\.kermach\automations\automation-trash\<id>\ (рядом с automations и automation-runs, не внутри:
 * их обходят idDirs, busy и переезд home); общей — в <данные>\automation-trash\<id>\. Запись реестра (пометка агента, хэш одобренного описания,
 * разрешения) и снимки «было» лежат всегда в папке данных: корзину проекта агент может править, а restore не должен стать обходом «включает только человек».
 * Через TRASH_DAYS дней очистка стирает корзину насовсем.
 */
const TRASH = 'automation-trash';
const TRASH_DAYS = 30;
const trashData = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, TRASH, id);
const trashProj = (/** @type {string} */ project, /** @type {string} */ id) => path.join(home(project), TRASH, id);
/** Куда лягут описание и прогоны в корзине. @param {string} dataDir @param {string} project @param {string} id */
const trashBox = (dataDir, project, id) => (project ? trashProj(project, id) : trashData(dataDir, id));

/**
 * @typedef {{ id: string, project: string, name: string, at: string, until: string, by: string, reg: RegEntry | null, runsIn: 'data' | 'project' | '' }} TrashMeta
 */

/** Перенести папку, если она есть; ответ — перенесена ли. @param {string} from @param {string} to */
function moveIf(from, to) {
  if (!fs.existsSync(from)) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return true;
}

/**
 * В корзину (t2109). Прогон идёт — отказ: его файлы открыты, перенос на Windows не пройдёт, а прогон писал бы в пропавшую папку.
 * Реестр не прочитать — отказ (t527); путь в проекте ведёт наружу — отказ (t523). Перенос не прошёл — уже перенесённое возвращается назад.
 * @param {string} dataDir @param {Item} item @param {string} [by] кто удалил: 'agent' или 'human' @returns {TrashMeta}
 */
function trash(dataDir, item, by = 'agent') {
  const say = sayOf(dataDir);
  regWritable(dataDir);
  if (running(dataDir, item.id)) throw new Error(say('auto.trash.running', 'у автоматизации {id} сейчас идёт прогон — удалить нельзя. Подождите, пока он закончится, или остановите его в окне «Автоматизации»', { id: item.id }));
  const reg = registry(dataDir);
  const own = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : null;
  const box = trashBox(dataDir, item.project, item.id);
  const meta = trashData(dataDir, item.id);
  if (fs.existsSync(meta) || fs.existsSync(box)) throw new Error(say('auto.trash.busy', 'в корзине уже лежит автоматизация с номером {id} — сначала верните её: kermach auto restore {id}', { id: item.id }));
  const runs = own ? runsOf(dataDir, item.id) : '';
  const runsIn = !runs ? '' : same(path.dirname(runs), path.join(dataDir, RUNS)) ? 'data' : 'project';
  if (item.project) {
    ownPath(item.project, item.dir);
    ownPath(item.project, box);
    if (runsIn === 'project') ownPath(item.project, runs);
  }
  const now = new Date();
  /** @type {TrashMeta} */
  const m = {
    id: item.id, project: item.project || '', name: (item.cfg && item.cfg.name) || (item.raw && typeof item.raw.name === 'string' ? item.raw.name : '') || item.id,
    at: now.toISOString(), until: new Date(now.getTime() + TRASH_DAYS * 86400000).toISOString(), by, reg: own ? { ...own, on: false } : null, runsIn,
  };
  /** @type {[string, string][]} */
  const done = [];
  const step = (/** @type {string} */ from, /** @type {string} */ to) => { if (moveIf(from, to)) done.push([from, to]); };
  try {
    fs.mkdirSync(meta, { recursive: true });
    writeAtomic(path.join(meta, 'meta.json'), JSON.stringify(m, null, 2));
    step(item.dir, path.join(box, 'desc'));
    if (runsIn) step(runs, path.join(runsIn === 'data' ? meta : box, 'runs'));
    if (own) { step(reviewDir(dataDir, item.id), path.join(meta, 'review')); step(approvedDir(dataDir, item.id), path.join(meta, 'approved')); }
    if (own) { delete reg[item.id]; saveRegistry(dataDir, reg); }
  } catch (e) {
    for (const [from, to] of done.reverse()) { try { fs.renameSync(to, from); } catch {} }
    try { fs.rmSync(meta, { recursive: true, force: true }); } catch {}
    if (item.project) { try { fs.rmdirSync(box); } catch {} }
    throw e;
  }
  return m;
}

/** Описание корзины из папки данных; битое — null. @param {string} dataDir @param {string} id @returns {TrashMeta | null} */
function trashMeta(dataDir, id) {
  let m = null;
  try { m = readJson(path.join(trashData(dataDir, id), 'meta.json')); } catch {}
  return m && typeof m === 'object' && m.id === id ? m : null;
}

/** Стереть корзину с истёкшим сроком (t2109). Корзина проекта стирается только внутри проекта (t523). Ответ — стёртые номера. @param {string} dataDir */
function trashPurge(dataDir) {
  /** @type {string[]} */
  const out = [];
  for (const d of idDirs(path.join(dataDir, TRASH))) {
    const id = path.basename(d);
    const m = trashMeta(dataDir, id);
    if (!m || !(Date.parse(m.until) < Date.now())) continue;
    try {
      if (m.project && fs.existsSync(m.project)) {
        const box = trashProj(m.project, id);
        ownPath(m.project, box);
        fs.rmSync(box, { recursive: true, force: true });
      }
      fs.rmSync(d, { recursive: true, force: true });
      out.push(id);
    } catch {}
  }
  return out;
}

/**
 * Корзина проекта (proj '' — общих): свежее сверху. Истёкшие сначала стираются. @param {string} dataDir @param {string | null} proj null — все
 * @returns {TrashMeta[]}
 */
function trashList(dataDir, proj) {
  trashPurge(dataDir);
  /** @type {TrashMeta[]} */
  const out = [];
  for (const d of idDirs(path.join(dataDir, TRASH))) {
    const m = trashMeta(dataDir, path.basename(d));
    if (!m) continue;
    if (proj !== null && (proj ? !m.project || !same(m.project, proj) : !!m.project)) continue;
    out.push(m);
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

/**
 * Вернуть из корзины (t2109) — выключенной: запись реестра та, что была (пометка агента, хэш одобренного описания), с on: false.
 * Куда возвращать — по номеру и проекту из папки данных, не из файлов корзины проекта. Файлы в корзине правили — хэш не совпадёт,
 * и включить можно только через «было — стало» (t1973). Номер уже занят — отказ.
 * @param {string} dataDir @param {string} id @returns {TrashMeta}
 */
function restore(dataDir, id) {
  const say = sayOf(dataDir);
  if (!ID_RE.test(id)) throw new Error(say('auto.trash.badId', 'нужен номер автоматизации вида a-1234abcd'));
  regWritable(dataDir);
  const m = trashMeta(dataDir, id);
  if (!m) throw new Error(say('auto.trash.none', 'в корзине нет автоматизации {id}. Что лежит в корзине — kermach auto list --deleted', { id }));
  if (m.project && !fs.existsSync(m.project)) throw new Error(`нет папки проекта ${m.project}`);
  const meta = trashData(dataDir, id);
  const box = trashBox(dataDir, m.project, id);
  const dir = path.join(m.project ? projectRoot(m.project) : commonRoot(dataDir), id);
  const reg = registry(dataDir);
  if (reg[id] || fs.existsSync(dir)) throw new Error(say('auto.trash.taken', 'номер {id} уже занят другой автоматизацией — вернуть нельзя', { id }));
  if (m.project) { ownPath(m.project, box); ownPath(m.project, dir); }
  if (!fs.existsSync(path.join(box, 'desc'))) throw new Error(say('auto.trash.lost', 'файлов автоматизации {id} в корзине нет — вернуть нечего', { id }));
  /** @type {[string, string][]} */
  const done = [];
  const step = (/** @type {string} */ from, /** @type {string} */ to) => { if (moveIf(from, to)) done.push([from, to]); };
  try {
    step(path.join(box, 'desc'), dir);
    if (m.reg) {
      reg[id] = { ...m.reg, dir, project: m.project, on: false };
      saveRegistry(dataDir, reg);
      const runs = runsOf(dataDir, id);
      if (m.project && !same(path.dirname(runs), path.join(dataDir, RUNS))) ownPath(m.project, runs);
      step(path.join(m.runsIn === 'data' ? meta : box, 'runs'), runs);
      step(path.join(meta, 'review'), reviewDir(dataDir, id));
      step(path.join(meta, 'approved'), approvedDir(dataDir, id));
    }
  } catch (e) {
    for (const [from, to] of done.reverse()) { try { fs.renameSync(to, from); } catch {} }
    try { const r = registry(dataDir); if (r[id] && same(r[id].dir, dir)) { delete r[id]; saveRegistry(dataDir, r); } } catch {}
    throw e;
  }
  try { fs.rmSync(meta, { recursive: true, force: true }); } catch {}
  if (m.project) { try { fs.rmSync(box, { recursive: true, force: true }); } catch {} }
  return m;
}

/** «Было» правки агента (t1915): <данные>\automation-review\<id>\ — версия, которую видел человек. Вне проекта: агент её не подменит. */
const REVIEW = 'automation-review';
const reviewDir = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, REVIEW, id);

/**
 * Хэш описания — для «Посмотреть и включить» и сверки перед прогоном (t1973): человек включает ровно то, что видел.
 * Концы строк приводятся к \n, как в «было — стало» окна: смена одних концов строк (git autocrlf) не правка. @param {string} cfgText @param {string} task
 */
const descHash = (cfgText, task) => {
  const n = (/** @type {string} */ s) => String(s).replace(/\r\n/g, '\n');
  return crypto.createHash('sha256').update('auto\0').update(n(cfgText)).update('\0').update(n(task)).digest('hex');
};

/** Одобренная человеком версия (t1973): <данные>\automation-approved\<id>\ — «было» для правки мимо окна. Вне проекта: из папки проекта её не подменить. */
const APPROVED = 'automation-approved';
const approvedDir = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(dataDir, APPROVED, id);

/** Тексты описания на диске; нет файла — ''. @param {string} dir */
function descText(dir) {
  return { cfg: textOr(path.join(dir, 'automation.json')), task: textOr(path.join(dir, 'задание.md')) };
}

/**
 * Снимок описания в одобренные и его хэш (t1973). Реестр не пишет: desc кладёт вызывающий в ту же запись реестра.
 * @param {string} dataDir @param {string} id @param {string} dir @param {{ cfg: string, task: string }} [text] что одобрено (по умолчанию — что на диске) @returns {DescMark}
 */
function approvedPut(dataDir, id, dir, text) {
  const t = text || descText(dir);
  const snap = approvedDir(dataDir, id);
  writeAtomic(path.join(snap, 'automation.json'), t.cfg);
  writeAtomic(path.join(snap, 'задание.md'), t.task);
  return { hash: descHash(t.cfg, t.task), at: new Date().toISOString() };
}

/** Запомнить одобренным то, что сейчас на диске (t1973). Реестр перечитывается прямо перед записью: его пишут и окно, и прогон. @param {string} dataDir @param {Item} item */
function stampDesc(dataDir, item) {
  regWritable(dataDir);
  const desc = approvedPut(dataDir, item.id, item.dir);
  const reg = registry(dataDir);
  const r = reg[item.id];
  if (!r || !same(r.dir, item.dir)) return;
  reg[item.id] = { ...r, desc };
  saveRegistry(dataDir, reg);
}

/**
 * Первый хэш записям, включённым до t1973 (у них desc нет). Решение карты t1973: такие автоматизации не встают —
 * одобренной считается версия на диске в момент первого открытия окна после обновления или первого прогона, что раньше.
 * Правку мимо окна, сделанную до этого момента, отличить не от чего. Чтение (list, find, команда kermach auto) реестр не пишет —
 * только окно при старте и прогон. Пропуск: пометка агента (хэш ставит «Посмотреть и включить»), ошибка описания, папка за пределами проекта, нет папки.
 * @param {string} dataDir @param {string} [only] номер — только эта запись @returns {string[]} номера, получившие хэш
 */
function adopt(dataDir, only) {
  const reg0 = registry(dataDir);
  /** @type {Record<string, DescMark>} */
  const got = {};
  for (const id of Object.keys(reg0)) {
    if (only && id !== only) continue;
    const r = reg0[id];
    if (!ID_RE.test(id) || !r || typeof r !== 'object' || typeof r.dir !== 'string' || r.desc || agentOf(r)) continue;
    if (r.project && (!dirAlive.ok(r.project) || !fs.existsSync(r.project))) continue;
    if (!fs.existsSync(r.dir)) continue;
    const it = readItem(r.dir, r.project || '', { [id]: r });
    // Пачка без хэша — не старая запись (пачки новее t1973): её одобряет только человек (t2141).
    if (it.error || !it.cfg || it.agent) continue;
    try { got[id] = approvedPut(dataDir, id, r.dir); } catch { /* снимок не записан — хэш в следующий раз */ }
  }
  const ids = Object.keys(got);
  if (!ids.length) return [];
  regWritable(dataDir);
  const reg = registry(dataDir);
  /** @type {string[]} */
  const done = [];
  for (const id of ids) {
    const r = reg[id];
    if (!r || r.desc || agentOf(r) || !same(r.dir, reg0[id].dir)) continue;
    reg[id] = { ...r, desc: got[id] };
    done.push(id);
  }
  if (done.length) saveRegistry(dataDir, reg);
  return done;
}

/** Текст файла описания или '' (нет файла). @param {string} file */
function textOr(file) {
  try { return readSmall(file); } catch (e) { if (/** @type {any} */ (e).code === 'ENOENT') return ''; throw e; }
}

/**
 * Правка агентом (t1915, п. 16): kermach auto edit. Автоматизация выключается, в реестре — пометка агента. «Было» пишется один раз —
 * при первой правке после «да» человека: вторая правка агента его не трогает, человек сравнивает со своей версией.
 * Номер занят другой папкой (копия проекта включена здесь же) — отказ: пометку ставить некуда.
 * @param {string} dataDir @param {Item} item @param {Config} cfg @param {string} task @returns {{ id: string, wasOn: boolean }}
 */
function agentEdit(dataDir, item, cfg, task) {
  const say = sayOf(dataDir);
  // Круг цепочки (t1916) — до пометки агента: отказ не должен выключать автоматизацию и ставить ей «правку агента».
  const bad = checkSave(cfg, task, say) || chainLoop(dataDir, item.id, cfg, say) || batchLimit(cfg, dataDir, say);
  if (bad) throw new Error(bad);
  if (!item.project) throw new Error(say('auto.cli.commonNo', 'общие автоматизации агент не меняет — только автоматизации своего проекта'));
  ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const cur = reg[item.id];
  if (cur && !same(cur.dir, item.dir)) throw new Error(say('auto.cli.idTaken', 'номер {id} на этом компьютере у другой папки — поправьте автоматизацию в окне «Автоматизации»', { id: item.id }));
  const now = new Date().toISOString();
  const was = cur && agentOf(cur) ? /** @type {AgentMark} */ (cur.agent) : null;
  if (!was) {
    // Снимок «было» — до изменения файлов; прежний снимок (после «да» человека он уже не нужен) заменяется целиком.
    // Есть одобренная версия (t1973) — «было» она: агент мог сначала записать файлы мимо команды, тогда на диске уже не версия человека.
    const snap = reviewDir(dataDir, item.id);
    const base = approvedText(dataDir, item.id, cur) || descText(item.dir);
    fs.rmSync(snap, { recursive: true, force: true });
    writeAtomic(path.join(snap, 'automation.json'), base.cfg);
    writeAtomic(path.join(snap, 'задание.md'), base.task);
  }
  const wasOn = !!(cur && cur.on);
  // Сначала реестр (выключена, пометка), потом файлы: сбой между ними оставит выключенную старую версию, а не включённую новую.
  reg[item.id] = { ...(cur || { dir: item.dir, project: item.project }), on: false, agent: was ? { ...was, last: now, edits: (was.edits || 0) + 1 } : { kind: 'edit', at: now, last: now, edits: 1 } };
  saveRegistry(dataDir, reg);
  writeDesc(item, cfg, task, say, dataDir);
  return { id: item.id, wasOn };
}

/** Одобренный снимок (t1973), если его хэш совпадает с хэшем в реестре; иначе null. @param {string} dataDir @param {string} id @param {RegEntry | undefined | null} r */
function approvedText(dataDir, id, r) {
  if (!r || !r.desc || typeof r.desc.hash !== 'string') return null;
  try {
    const t = descText(approvedDir(dataDir, id));
    return descHash(t.cfg, t.task) === r.desc.hash ? t : null;
  } catch { return null; }
}

/**
 * Что показать человеку (t1915): null — пометки агента нет. was — версия до агента (у созданной агентом — пустая), now — сейчас на диске,
 * hash — от now: его окно отдаёт обратно в approveReview.
 * @param {string} dataDir @param {Item} item
 */
function review(dataDir, item) {
  const r = ownEntry(dataDir, item);
  if (!r && item.error) return null;
  const now = descText(item.dir);
  const hash = descHash(now.cfg, now.task);
  // Пачка, которую здесь не подтверждали (t2141): тот же экран, «было» пустое.
  if (lookOf(r, now.cfg)) return { kind: /** @type {'new' | 'edit' | 'outside' | 'foreign'} */ ('foreign'), at: '', last: '', edits: 0, was: { cfg: '', task: '' }, now, hash };
  if (!r) return null;
  const kind = agentOf(r);
  // Мимо окна (t1973): «было» — одобренный снимок; at — когда человек его одобрил, last — когда файлы менялись последний раз.
  if (!kind) {
    if (!driftOf(r, now.cfg, now.task)) return null;
    const was = descText(approvedDir(dataDir, item.id));
    const mt = ['automation.json', 'задание.md'].map((n) => { try { return fs.statSync(path.join(item.dir, n)).mtimeMs; } catch { return 0; } });
    const last = Math.max(...mt) > 0 ? new Date(Math.max(...mt)).toISOString() : '';
    return { kind: /** @type {'new' | 'edit' | 'outside'} */ ('outside'), at: String((r.desc && r.desc.at) || ''), last, edits: 0, was, now, hash };
  }
  const a = /** @type {AgentMark} */ (r.agent);
  const was = kind === 'edit' ? descText(reviewDir(dataDir, item.id)) : { cfg: '', task: '' };
  return { kind: /** @type {'new' | 'edit' | 'outside'} */ (kind), at: String(a.at || ''), last: String(a.last || ''), edits: Number(a.edits) || 0, was, now, hash };
}

/**
 * «Посмотреть и включить» (t1915): пометка агента снимается, автоматизация включается. Хэш пересчитывается: агент поправил её, пока человек смотрел, — отказ.
 * @param {string} dataDir @param {Item} item @param {string} hash @returns {string} номер: у пришедшей с папкой (t2141) может быть новый, как у setOn
 */
function approveReview(dataDir, item, hash) {
  const say = sayOf(dataDir);
  const rv = review(dataDir, item);
  if (!rv) throw new Error(say('auto.rev.none', 'агент эту автоматизацию не менял — смотреть нечего'));
  // rv.now — то, что человек видел (хэш сверен ниже): оно и становится одобренной версией (t1973).
  if (rv.hash !== hash) throw new Error(say('auto.rev.changedWhile', 'автоматизация изменилась, пока вы её смотрели — посмотрите ещё раз'));
  if (item.error || !item.cfg) throw new Error(item.error || say('auto.why.unread', 'описание не прочитано'));
  if (rv.kind === 'foreign') return setOn(dataDir, item, true, rv.now); // t2141
  { const loop = chainLoop(dataDir, item.id, item.cfg, say); if (loop) throw new Error(loop); } // круг цепочки (t1916)
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const { agent, ...rest } = reg[item.id];
  reg[item.id] = { ...rest, on: true, desc: approvedPut(dataDir, item.id, item.dir, rv.now) };
  saveRegistry(dataDir, reg);
  failsReset(dataDir, item.id); // включил человек (t2035)
  fs.rmSync(reviewDir(dataDir, item.id), { recursive: true, force: true });
  return item.id;
}

/** Папки прогонов от новых к старым: имя — время ГГГГ-ММ-ДД_ЧЧММСС, такое имя сортируется как время. @param {string} dataDir @param {string} id */
function runDirs(dataDir, id) {
  try {
    return fs.readdirSync(runsOf(dataDir, id), { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?$/.test(d.name)).map((d) => d.name).sort().reverse();
  } catch { return []; }
}

/** Прогоны с итогами, новые первыми. Прогон без итог.json (прерван, идёт) — с status: '' . @param {string} dataDir @param {string} id @param {number} [max] @returns {Result[]} */
function runs(dataDir, id, max = KEEP) {
  const dir = runsOf(dataDir, id);
  return runDirs(dataDir, id).slice(0, max).map((stamp) => ({ ...readResult(path.join(dir, stamp)), stamp }));
}

/**
 * Итог прогона из его папки. Нет или битый — status '' («Прерван»). Больше MAX_SIZE (t527) — status error с причиной:
 * прогон остаётся в списке, а не «Прерван» — про сам прогон по такому файлу ничего не известно. @param {string} dir @returns {any}
 */
function readResult(dir) {
  try { return readJson(path.join(dir, 'итог.json')) || { status: '' }; } catch (e) {
    return { status: 'error', error: `итог.json не прочитан: ${e instanceof Error ? e.message : e}` };
  }
}

/** Ответ агента длиннее — в окне только начало с пометкой «обрезано» (t527). */
const ANSWER_MAX = 1024 * 1024;
/** Сколько путей из files итога проверять (stat) и показывать. */
const FILES_MAX = 200;

/** Начало текстового файла не длиннее max байт: { text, size }. Нет файла — пустой текст. @param {string} file @param {number} max */
function readHead(file, max) {
  let fd;
  try {
    if (linkOut(file)) return { text: '', size: 0 }; // ссылка — не читаю (t1684)
    fd = fs.openSync(file, 'r');
  } catch { return { text: '', size: 0 }; }
  try {
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, max));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.subarray(0, n).toString('utf8');
    // Обрезано посреди буквы UTF-8 — неполная последняя буква отбрасывается.
    return { text: n < size ? text.replace(/�+$/, '') : text, size };
  } catch { return { text: '', size: 0 }; } finally { fs.closeSync(fd); }
}

/**
 * Прогон для окна (auto:run): итог, ответ агента и файлы, которые он создал. Каждое чтение с пределом (t527): итог — readResult,
 * ответ — первые ANSWER_MAX байт и пометка «обрезано», файлы — первые FILES_MAX путей. @param {string} dir папка прогона
 */
function readRun(dir) {
  // Папка прогона — ссылка (junction) наружу: ничего из неё не читается (t1684).
  let away = true;
  try { const rel = path.relative(fs.realpathSync(path.dirname(dir)), fs.realpathSync(dir)); away = !rel || rel.includes(path.sep) || rel === '..' || path.isAbsolute(rel); } catch {}
  if (away) return { result: { status: 'error', error: `папка прогона — ссылка или её нет: ${dir}` }, md: '', files: [], more: 0 };
  const result = readResult(dir);
  // Прогон идёт (t1903): ответ.md ещё нет — показываем текст агента по ходу из ход.md.
  const a0 = readHead(path.join(dir, 'ответ.md'), ANSWER_MAX);
  const a = a0.size || fs.existsSync(path.join(dir, 'ответ.md')) ? a0 : readHead(path.join(dir, 'ход.md'), ANSWER_MAX);
  const md = a.size > ANSWER_MAX ? `${a.text}\n\n… обрезано: показано ${Math.round(ANSWER_MAX / 1024)} КБ из ${Math.round(a.size / 1024)} КБ, весь ответ — ответ.md в папке прогона` : a.text;
  const list = Array.isArray(result.files) ? result.files.filter((/** @type {any} */ f) => typeof f === 'string') : [];
  const files = list.slice(0, FILES_MAX).map((/** @type {string} */ f) => {
    // Сетевой путь не трогается (t1684): stat «\\server\share» уводит Windows к чужому серверу и держит главный процесс.
    let size = -1;
    if (!/^[\\/]{2}/.test(f)) try { size = fs.statSync(f).size; } catch {}
    return { path: f, size };
  });
  return { result, md, files, more: Math.max(0, list.length - FILES_MAX) };
}

/** Реестр больше MAX_SIZE — текст для окна (t527): он прочитан пустым, все автоматизации показаны «чужими» и выключены (t2033). '' — реестр в порядке. @param {string} dataDir */
function regWarn(dataDir) {
  // Реестр есть, но не читается как JSON (t2057, d992): registry() считает его пустым — все автоматизации чужие и выключены, человеку надо знать почему.
  let bad = '';
  try {
    const text = fs.readFileSync(regFile(dataDir), 'utf8');
    if (text.length <= MAX_SIZE) { const r = JSON.parse(text); if (!r || typeof r !== 'object' || Array.isArray(r)) bad = sayOf(dataDir)('auto.reg.notMap', 'в нём не список записей'); }
  } catch (e) { if (/** @type {any} */ (e).code !== 'ENOENT') bad = e instanceof Error ? e.message : String(e); }
  if (bad) return sayOf(dataDir)('auto.reg.unread', 'реестр {file} не прочитан ({msg}). Все автоматизации показаны выключенными, как не включённые на этом компьютере: включите нужные заново или верните файл из копии.', { file: regFile(dataDir), msg: bad });
  try { regWritable(dataDir); return ''; } catch (e) { return `${e instanceof Error ? e.message : e}. Все автоматизации показаны выключенными, как не включённые на этом компьютере.`; }
}

/** Процесс жив. EPERM — жив, но чужой. @param {number} pid */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/**
 * Идёт ли прогон: running.json этого компьютера и живой процесс. Процесса нет — прогон прерван, файл остался.
 * Чужой компьютер (файл пришёл с папкой проекта через git) — не идёт: тот же pid здесь может быть любым живым процессом.
 * @param {string} dataDir @param {string} id
 */
function running(dataDir, id) {
  const c = lockState(dataDir, id);
  return c && c.state !== 'no' ? c.run : null;
}

/** Допуск сверки времени запуска (d636): округление и сдвиг часов. */
const PID_SLACK = 5000;
/** Сверка «номер — время запуска» уже прошла: ключ pid|start. Пока процесс жив, его номер другому не достанется — повторно не сверяем. */
const verified = new Set();
/**
 * Номер у другого процесса (t2043): ключ pid|start, процесс с этим номером запущен позже замка. Ответ не меняется: процесс, запущенный
 * позже замка, и любой следующий с тем же номером прогоном с этим start не станут. Без кэша окно на каждое обновление звало бы оболочку снова.
 */
const foreign = new Set();
/**
 * Главный процесс программы (t2043, d940): сверка не ждёт оболочку — синхронный lockState() отвечает из кэша, а на промах — 'unknown'
 * и сверяет в фоне; по ответу зовёт этот колбэк (окно перечитает список). null — ждать можно: отдельный процесс прогона, команда kermach.
 * @type {(() => void) | null}
 */
let noWait = null;
/** Фоновые сверки: ключ pid|start → обещание ответа. Одинаковые запросы склеиваются — список с N замками не запускает N оболочек на каждое обновление. @type {Map<string, Promise<'yes'|'no'|'unknown'>>} */
const inflight = new Map();
/** Фоновая сверка не узнала время (ключ → когда): повтор не раньше UNKNOWN_RETRY_MS, иначе обновление окна по ответу снова запускало бы оболочку. @type {Map<string, number>} */
const unknownAt = new Map();
const UNKNOWN_RETRY_MS = 30000;

/** Команда, которая печатает время запуска процесса. @param {number} pid @returns {{ file: string, args: string[], timeout: number }} */
function startCmd(pid) {
  if (process.platform === 'win32') {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { file: ps, args: ['-NoProfile', '-NonInteractive', '-Command',
      `[DateTimeOffset]::new((Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`], timeout: 15000 };
  }
  return { file: 'ps', args: ['-o', 'etimes=', '-p', String(Number(pid))], timeout: 5000 };
}

/** Вывод команды startCmd → мс от 1970; 0 — не узнать. @param {boolean} good код 0 @param {any} out */
function startOf(good, out) {
  const s = String(out || '').trim();
  if (!good) return 0;
  if (process.platform === 'win32') { const t = Number(s); return t > 0 ? t : 0; }
  return /^\d+$/.test(s) ? Date.now() - Number(s) * 1000 : 0;
}

/**
 * Время запуска процесса, мс от 1970; 0 — узнать не удалось. Ждёт оболочку (PowerShell до 15 с) — только вне главного процесса программы
 * (прогон, команда kermach); главный зовёт procStartAsync (t2043). Подставной ответ для проб — KERMACH_PROCSTART_FAKE=0 («не узнать»).
 * @param {number} pid
 */
function procStart(pid) {
  if (process.env.KERMACH_PROCSTART_FAKE === '0') return 0;
  const { spawnSync } = require('child_process');
  try {
    const c = startCmd(pid);
    const r = spawnSync(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout });
    return startOf(r.status === 0, r.stdout);
  } catch { return 0; }
}

/** То же без ожидания главным потоком (t2043): оболочка через execFile. Не бросает: сбой — 0. @param {number} pid @returns {Promise<number>} */
function procStartAsync(pid) {
  if (process.env.KERMACH_PROCSTART_FAKE === '0') return Promise.resolve(0);
  const { execFile } = require('child_process');
  return new Promise((resolve) => {
    try {
      const c = startCmd(pid);
      execFile(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout }, (err, out) => resolve(startOf(!err, out)));
    } catch { resolve(0); }
  });
}

/** Ответ сверки по времени запуска s и кэши. @param {string} key @param {number} at start замка @param {number} s @returns {'yes'|'no'|'unknown'} */
function verdict(key, at, s) {
  if (!s) return 'unknown';
  if (s > at + PID_SLACK) { verified.delete(key); foreign.add(key); return 'no'; }
  verified.add(key);
  return 'yes';
}

/**
 * Замок без сверки: готовый ответ (done) или то, что надо сверить по времени запуска.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh]
 * @returns {{ done: LockState } | { run: { pid: number, start: string, stamp: string }, key: string, at: number }}
 */
function lockHead(dataDir, id, fresh) {
  // Слишком большой — как битый (t527): прогон не идёт, и замок прогона (run.js, lock) считает файл брошенным.
  let r = null;
  try { r = readJson(path.join(runsOf(dataDir, id), 'running.json')); } catch {}
  if (!r || !Number.isInteger(r.pid) || (r.host && r.host !== os.hostname()) || !alive(r.pid)) return { done: null };
  const run = { pid: r.pid, start: String(r.start || ''), stamp: String(r.stamp || '') };
  if (r.pid === process.pid) return { done: { run, state: 'yes' } };
  const key = `${r.pid}|${run.start}`;
  if (!fresh && verified.has(key)) return { done: { run, state: 'yes' } };
  if (!fresh && foreign.has(key)) return { done: { run, state: 'no' } };
  const at = Date.parse(run.start);
  if (!at) return { done: { run, state: 'no' } };
  return { run, key, at };
}

/** Сверка с кэшем через фоновую оболочку; одинаковые ключи склеиваются. @param {{ run: { pid: number }, key: string, at: number }} h */
function lookup(h) {
  let p = inflight.get(h.key);
  if (!p) {
    p = procStartAsync(h.run.pid).then((s) => {
      const st = verdict(h.key, h.at, s);
      if (st === 'unknown') unknownAt.set(h.key, Date.now()); else unknownAt.delete(h.key);
      return st;
    }).finally(() => inflight.delete(h.key));
    inflight.set(h.key, p);
  }
  return p;
}

/**
 * @typedef {{ run: { pid: number, start: string, stamp: string }, state: 'yes'|'no'|'unknown' } | null} LockState
 */

/**
 * Замок прогона со сверкой номера (t1940, d636): Windows раздаёт номера заново, и номер из замка умершего прогона бывает у чужой программы.
 * start в замке пишется прогоном после своего запуска, поэтому наш процесс запущен не позже start (+5 с); чужой — позже.
 * Ответ: null — замка нет, он чужого компьютера или процесс мёртв; иначе run и state: 'yes' — наш прогон; 'no' — номер у другого процесса;
 * 'unknown' — время запуска не узнать. Для running() 'unknown' — идёт (второй прогон рядом с живым — вторая оплата); «Стоп» гасит только 'yes'.
 * fresh — без кэша: для «Стопа». Кэш помнит пару pid|start, а не сам процесс: прогон мог умереть после сверки и отдать номер другому.
 * В главном процессе (noWait, t2043) оболочку не ждёт: промах кэша — 'unknown' сейчас и сверка в фоне; точный ответ — lockStateAsync.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh]
 * @returns {LockState}
 */
function lockState(dataDir, id, fresh) {
  const h = lockHead(dataDir, id, fresh);
  if ('done' in h) return h.done;
  if (noWait) {
    const u = unknownAt.get(h.key);
    if (!inflight.has(h.key) && !(u && Date.now() - u < UNKNOWN_RETRY_MS)) {
      lookup(h).then(() => { if (noWait) noWait(); }, () => {});
    }
    return { run: h.run, state: 'unknown' };
  }
  return { run: h.run, state: verdict(h.key, h.at, procStart(h.run.pid)) };
}

/**
 * lockState без ожидания главным потоком (t2043): оболочка в фоне, ответ обещанием. fresh — мимо кэша и мимо уже идущей сверки.
 * @param {string} dataDir @param {string} id @param {boolean} [fresh] @returns {Promise<LockState>}
 */
async function lockStateAsync(dataDir, id, fresh) {
  const h = lockHead(dataDir, id, fresh);
  if ('done' in h) return h.done;
  const state = fresh ? verdict(h.key, h.at, await procStartAsync(h.run.pid)) : await lookup(h);
  return { run: h.run, state };
}

/** running() без ожидания главным потоком (t2043). @param {string} dataDir @param {string} id */
async function runningAsync(dataDir, id) {
  const c = await lockStateAsync(dataDir, id);
  return c && c.state !== 'no' ? c.run : null;
}

/**
 * Включить режим главного процесса (t2043): синхронные running(), lockState(), state() больше не ждут оболочку.
 * onSettled — фоновая сверка закончилась (окну перечитать список). @param {() => void} onSettled
 */
function mainProcess(onSettled) { noWait = onSettled; }

/** Состояние для списка: идёт сейчас, последний прогон, есть непросмотренный. @param {string} dataDir @param {string} id */
function state(dataDir, id) {
  const now = running(dataDir, id);
  const last = runs(dataDir, id, 2).find((r) => !now || r.stamp !== now.stamp) || null;
  const seen = (registry(dataDir)[id] || {}).seen || '';
  const newest = runDirs(dataDir, id)[0] || '';
  return { running: now, last, unseen: !!newest && newest > seen && (!now || newest !== now.stamp) };
}

/** Отметить прогоны до stamp включительно просмотренными; ответ — изменилась ли отметка (t1903). @param {string} dataDir @param {string} id @param {string} stamp */
function markSeen(dataDir, id, stamp) {
  const reg = registry(dataDir);
  if (!reg[id] || (reg[id].seen || '') >= stamp) return false;
  reg[id].seen = stamp;
  saveRegistry(dataDir, reg);
  return true;
}

/**
 * Сбоев подряд, после которых автоматизация выключается сама (t2035): иначе сбой, который ничего не стоит (claude на ключе падает
 * до первого ответа — 0 $, t1970), повторяется по расписанию без конца, и человек получает только поток одинаковых уведомлений.
 */
const FAILS_STOP = 3;
/** Счётчик сбоев подряд (t2035) — в папке прогонов: каждый прогон — отдельный процесс. */
const FAILS_FILE = 'сбои-подряд.json';

/**
 * @typedef {{ n: number, stamp?: string, error?: string, stopped?: { at: string, n: number, stamp: string, error: string } }} Fails
 * Счётчик сбоев подряд; stopped — когда и почему автоматизация выключилась сама (до включения человеком).
 */

/** Счётчик сбоев подряд; файла нет или он битый — с нуля. @param {string} dataDir @param {string} id @returns {Fails} */
function fails(dataDir, id) {
  try {
    const f = readJson(path.join(runsOf(dataDir, id), FAILS_FILE));
    if (f && typeof f === 'object' && Number.isInteger(f.n) && f.n >= 0) return f;
  } catch {}
  return { n: 0 };
}

/**
 * Итог прогона в счётчик (t2035): ошибка (error) — плюс один, успех (done) — ноль; остальные итоги (пропуск, отказ до запуска,
 * «Стоп», остановка по времени и лимитом) счётчик не меняют. Ответ — счётчик после записи.
 * @param {string} dataDir @param {string} id @param {string} status @param {string} stamp @param {string} [error] @returns {Fails}
 */
function failCount(dataDir, id, status, stamp, error = '') {
  const was = fails(dataDir, id);
  if (status !== 'error' && status !== 'done') return was;
  // Успех после самовыключения (человек нажал «Запустить сейчас») — отметка о выключении больше не нужна.
  const now = status === 'error' ? { ...was, n: was.n + 1, stamp, error } : { n: 0 };
  writeAtomic(path.join(runsOf(dataDir, id), FAILS_FILE), JSON.stringify(now, null, 2));
  return now;
}

/**
 * Выключить после сбоев подряд (t2035): on: false в реестре, счётчик — с нуля, причина — в stopped. Задачу Планировщика выключает прогон.
 * Ответ — была ли включена: выключенную человеком не трогаем.
 * @param {string} dataDir @param {string} id @param {{ n: number, stamp: string, error: string }} why @returns {boolean}
 */
function autoStop(dataDir, id, why) {
  regWritable(dataDir);
  const reg = registry(dataDir);
  if (!reg[id] || !reg[id].on) return false;
  reg[id] = { ...reg[id], on: false };
  saveRegistry(dataDir, reg);
  writeAtomic(path.join(runsOf(dataDir, id), FAILS_FILE), JSON.stringify({ n: 0, stopped: { at: new Date().toISOString(), ...why } }, null, 2));
  return true;
}

/** Человек включил (t2035): сбои до включения не считаются. @param {string} dataDir @param {string} id */
function failsReset(dataDir, id) {
  try { fs.rmSync(path.join(runsOf(dataDir, id), FAILS_FILE), { force: true }); } catch {}
}

/** Удалить старые прогоны сверх keep; рабочую папку и running.json не трогает. @param {string} dataDir @param {string} id @param {number} [keep] */
function prune(dataDir, id, keep = KEEP) {
  for (const stamp of runDirs(dataDir, id).slice(keep)) fs.rmSync(path.join(runsOf(dataDir, id), stamp), { recursive: true, force: true });
}

/**
 * Где файл скрипта (t1911): имя без папки — в папке описания (run.js рядом с automation.json); полный путь — как есть;
 * путь с папками — от папки проекта (у общей — от папки описания). @param {Item} item @param {string} file
 */
function scriptPath(item, file) {
  const f = file.trim();
  if (!/[\\/]/.test(f)) return path.join(item.dir, f);
  if (path.isAbsolute(f)) return path.resolve(f);
  return path.resolve(item.project || item.dir, f);
}

/** Лежит ли файл внутри папки; на Windows без учёта регистра (t1948). @param {string} dir @param {string} file */
function scriptInside(dir, file) {
  if (!dir) return false;
  const norm = (/** @type {string} */ x) => (process.platform === 'win32' ? path.resolve(x).toLowerCase() : path.resolve(x));
  const rel = path.relative(norm(dir), norm(file));
  // «..папка» внутри проекта — внутри; наружу ведут только «..» и «..\…».
  return !!rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Скрипт автоматизации, его хэш и байты (t1911, t1948). Файл читается один раз: хэш и байты для запуска — из одного чтения.
 * @param {Item} item @param {Say} [say] язык ошибки (t1950): она уходит в окно, историю, ответ и Telegram
 */
function readScript(item, say = RU) {
  const s = item && item.cfg && item.cfg.script;
  if (!s) return null;
  // Связка «скрипт, потом агент» (t2057, d900): признак агента входит в хэш — включили агента после «да» на скрипт без агента — нужно новое «да».
  // Без агента хэш прежний: уже данные «да» на такие скрипты остаются в силе.
  const tail = s.agent === true ? '\0agent' : '';
  const sha = (/** @type {(string | Buffer)[]} */ ...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) h.update(p); if (tail) h.update(tail); return h.digest('hex'); };
  /** @type {Buffer | null} */
  const none = null;
  if (typeof s.command === 'string') {
    const text = s.command.trim();
    return { kind: /** @type {'file' | 'command'} */ ('command'), runner: 'cmd', path: '', text, hash: sha('command\0', text), error: '', outside: false, net: netOf(text), bytes: none };
  }
  const file = scriptPath(item, String(s.file || ''));
  const runner = /** @type {Record<string, string>} */ (SCRIPT_EXT)[path.extname(file).toLowerCase()] || '';
  // Вне проекта (t1948, решение по вопросу 1 ревью f75): такой путь разрешён, но экран «Да» говорит, что файл вне проекта.
  const outside = !scriptInside(item.project || '', file) && !scriptInside(item.dir, file);
  const base = { kind: /** @type {'file' | 'command'} */ ('file'), runner, path: file, text: '', hash: '', outside, net: /** @type {string[]} */ ([]), bytes: none };
  if (!fs.existsSync(file)) return { ...base, error: say('auto.scr.noFile', 'нет файла скрипта {file}', { file }) };
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { ...base, error: say('auto.scr.link', 'файл скрипта — ссылка, не запускаю: {file}', { file }) };
    const size = fs.statSync(file).size;
    if (size > MAX_SIZE) return { ...base, error: say('auto.scr.big', 'файл скрипта слишком большой: {size} байт, предел {max}', { size, max: MAX_SIZE }) };
    const buf = fs.readFileSync(file);
    if (buf.length > MAX_SIZE) return { ...base, error: say('auto.scr.big', 'файл скрипта слишком большой: {size} байт, предел {max}', { size: buf.length, max: MAX_SIZE }) };
    return { ...base, text: buf.toString('utf8'), hash: sha(`file\0${runner}\0${file.toLowerCase()}\0`, buf), error: '', net: netOf(buf), bytes: buf };
  } catch (e) { return { ...base, error: say('auto.scr.unread', 'файл скрипта не прочитан: {msg}', { msg: e instanceof Error ? e.message : String(e) }) }; }
}

/**
 * Скрипт автоматизации и его хэш (t1911). null — автоматизация без скрипта. error — файла нет, это ссылка или он больше MAX_SIZE.
 * Хэш — sha256 от вида запуска, полного пути и байтов файла (у команды — от её текста): сменили путь, файл или команду — «да» недействительно.
 * outside — файл вне папки проекта и папки описания (t1948). net — сетевые команды в тексте (t2034, netOf): есть — нужно красное «да».
 * @param {Item} item @param {Say} [say] язык ошибки (t1950)
 * @returns {{ kind: 'file' | 'command', runner: string, path: string, text: string, hash: string, error: string, outside: boolean, net: string[] } | null}
 */
function scriptOf(item, say = RU) {
  const r = readScript(item, say);
  if (!r) return null;
  const { bytes, ...sc } = r;
  return sc;
}

/**
 * Можно ли запускать скрипт (t1911): code ok — человек сказал «да» именно этому файлу; none — «да» ещё не было; changed — файл или команда
 * изменились после «да»; bad — файл не прочитан (error); net — «да» на этот текст есть, но обычное, а в тексте сетевые команды (t2034):
 * нужно отдельное красное «да» (записи до t2034 тоже). Пришедшая с папкой проекта — «да» нет: запись реестра с этим номером чужая.
 * @param {string} dataDir @param {Item} item
 */
function scriptState(dataDir, item) {
  const r = scriptRun(dataDir, item);
  if (!r) return null;
  const { bytes, ...st } = r;
  return st;
}

/**
 * То же, что scriptState, и байты, по которым посчитан хэш (t1948). Прогон запускает их копию, а не файл с диска:
 * файл, подменённый после сверки хэша, без нового «да» не выполняется. bytes есть только у файла с code ok.
 * @param {string} dataDir @param {Item} item
 */
function scriptRun(dataDir, item) {
  const sc = readScript(item, sayOf(dataDir));
  if (!sc) return null;
  const r = registry(dataDir)[item.id];
  const approved = r && same(r.dir, item.dir) && r.script && typeof r.script.hash === 'string' ? r.script.hash : '';
  // Красное «да» (t2034) — net в записи реестра: хэш того же текста, на который его дали. Обычное «да» сетевому скрипту — код net.
  const red = !sc.net.length || (!!r && !!r.script && r.script.net === approved);
  const code = sc.error ? 'bad' : !approved ? 'none' : approved !== sc.hash ? 'changed' : !red ? 'net' : 'ok';
  return { ...sc, bytes: code === 'ok' ? sc.bytes : null, code, approved, at: approved && r && r.script ? String(r.script.at || '') : '' };
}

/**
 * «Да» человека на скрипт (t1911): хэш, который он видел в окне, — в реестр компьютера. Главный процесс пересчитывает хэш:
 * файл поменялся, пока человек читал, — отказ, смотреть заново. Пришедшую с папкой проекта сначала включают на этом компьютере.
 * net (t2034) — сетевые команды, которые человек видел на красном экране. Главный процесс ищет их в тексте сам (netOf) и окну не верит:
 * в тексте есть сетевая команда, которой в net нет, — отказ; без net сетевому скрипту «да» не даётся. Красное «да» — script.net = хэш.
 * @param {string} dataDir @param {Item} item @param {string} hash @param {string[]} [net]
 */
function approveScript(dataDir, item, hash, net) {
  const say = sayOf(dataDir);
  if (item.foreign) throw new Error(say('auto.scr.foreign', 'автоматизация пришла с папкой проекта — сначала включите её на этом компьютере'));
  const sc = scriptOf(item, say);
  if (!sc) throw new Error(say('auto.scr.none', 'у автоматизации нет скрипта'));
  if (sc.error) throw new Error(sc.error);
  if (sc.hash !== hash) throw new Error(say('auto.scr.changedWhile', 'скрипт изменился, пока вы его смотрели — посмотрите ещё раз'));
  const seen = Array.isArray(net) ? net.map((w) => String(w).toLowerCase()) : [];
  if (sc.net.some((w) => !seen.includes(w))) throw new Error(say('auto.scr.netRed', 'в скрипте есть команды, которые ходят в сеть ({list}) — разрешите его на красном экране в окне «Автоматизации»', { list: sc.net.join(', ') }));
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const was = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : { dir: item.dir, project: item.project, on: item.on };
  reg[item.id] = { ...was, script: { hash, at: new Date().toISOString(), ...(sc.net.length ? { net: hash } : {}) } };
  saveRegistry(dataDir, reg);
}

/** Папка настроек claude: CLAUDE_CONFIG_DIR, иначе ~\.claude — там же claude ищет скиллы человека. */
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

/**
 * Где искать скилл (t1912, п. 18), в порядке claude: скиллы человека раньше скиллов проекта. Только эти две папки: имя скилла
 * проверено SKILL_RE, путь из него наружу не уходит. @param {Item} item @param {string} name
 */
function skillPlaces(item, name) {
  return [path.join(claudeHome(), 'skills', name, 'SKILL.md')].concat(item.project ? [path.join(item.project, '.claude', 'skills', name, 'SKILL.md')] : []);
}

/**
 * Скилл по имени: путь, текст, хэш и байты из одного чтения (как readScript). Модели уходит только SKILL.md: соседние файлы скилла
 * прогон не получает. Хэш — sha256 от полного пути и байтов: скилл поменялся или нашёлся в другой папке — «да» недействительно.
 * @param {Item} item @param {string} name @param {Say} [say]
 */
function readSkill(item, name, say = RU) {
  const places = skillPlaces(item, name);
  const file = places.find((f) => fs.existsSync(f)) || '';
  const base = { name, path: file, text: '', hash: '', bytes: /** @type {Buffer | null} */ (null) };
  if (!file) return { ...base, error: say('auto.skill.noFile', 'скилл «{name}» не найден: нет {list}', { name, list: places.join(', ') }) };
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return { ...base, error: say('auto.skill.link', 'SKILL.md скилла «{name}» — ссылка, не читаю: {file}', { name, file }) };
    const buf = fs.readFileSync(file);
    if (buf.length > MAX_SIZE) return { ...base, error: say('auto.skill.big', 'скилл «{name}» слишком большой: {size} байт, предел {max}', { name, size: buf.length, max: MAX_SIZE }) };
    const h = crypto.createHash('sha256').update(`skill\0${file.toLowerCase()}\0`).update(buf);
    // Соседние файлы папки скилла (t2057, d928): SKILL.md может велеть прочитать их, а у прогона есть Read. Любая их правка — новое «да».
    // Скилл из одного SKILL.md даёт прежний хэш: уже данные «да» на такие скиллы остаются в силе.
    const side = skillSide(path.dirname(file), say);
    if (side.error) return { ...base, error: say('auto.skill.unread', 'скилл «{name}» не прочитан: {msg}', { name, msg: side.error }) };
    for (const f of side.files) h.update(`\0side\0${f.rel.toLowerCase()}\0`).update(f.buf);
    return { ...base, text: buf.toString('utf8'), hash: h.digest('hex'), error: '', bytes: buf };
  } catch (e) { return { ...base, error: say('auto.skill.unread', 'скилл «{name}» не прочитан: {msg}', { name, msg: e instanceof Error ? e.message : String(e) }) }; }
}

/** Сколько соседних файлов скилла читается в хэш (t2057) и их общий предел байтов: больше — скилл не прочитан, «да» не дать. */
const SKILL_SIDE_MAX = 200;
const SKILL_SIDE_BYTES = 4 * MAX_SIZE;

/**
 * Соседние файлы папки скилла, кроме SKILL.md в её корне (t2057, d928), по порядку пути. Ссылка внутри папки — ошибка:
 * через неё агент подменил бы файл вне папки. @param {string} dir @param {Say} [say] @returns {{ files: { rel: string, buf: Buffer }[], error: string }}
 */
function skillSide(dir, say = RU) {
  /** @type {{ rel: string, buf: Buffer }[]} */
  const files = [];
  let bytes = 0;
  /** @param {string} rel @returns {string} */
  const walk = (rel) => {
    const ents = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (!rel && e.name.toLowerCase() === 'skill.md') continue;
      if (e.isSymbolicLink()) return say('auto.skill.sideLink', 'в папке скилла ссылка {file}', { file: r });
      if (e.isDirectory()) { const w = walk(r); if (w) return w; continue; }
      if (!e.isFile()) continue;
      if (files.length >= SKILL_SIDE_MAX) return say('auto.skill.sideMany', 'в папке скилла больше {max} файлов', { max: SKILL_SIDE_MAX });
      const buf = fs.readFileSync(path.join(dir, r));
      bytes += buf.length;
      if (bytes > SKILL_SIDE_BYTES) return say('auto.skill.sideBig', 'файлы папки скилла больше {max} байт', { max: SKILL_SIDE_BYTES });
      files.push({ rel: r, buf });
    }
    return '';
  };
  try { const error = walk(''); return { files: error ? [] : files, error }; } catch (e) { return { files: [], error: e instanceof Error ? e.message : String(e) }; }
}

/** Своя запись реестра автоматизации или null (пришедшая с папкой проекта — чужая). @param {string} dataDir @param {Item} item */
function ownEntry(dataDir, item) {
  const r = registry(dataDir)[item.id];
  return r && same(r.dir, item.dir) ? r : null;
}

/**
 * Права автоматизации, которым нужно «да» человека (t1912, п. 18): скиллы по имени и команды за пределами компьютера из commands.
 * У каждого code: ok — «да» есть; none — не было; changed — скилл изменился после «да»; bad — скилл не найден или не прочитан.
 * ok — всё разрешено. null — разрешать нечего. У codex — null: скиллов ему check не даёт, а список команд у него не действует (run.js codexFlags).
 * bytes у скилла — только при code ok: прогон кладёт в задание именно их.
 * @param {string} dataDir @param {Item} item
 */
function permsRun(dataDir, item) {
  const cfg = item && item.cfg;
  if (!cfg || cfg.agent === 'codex') return null;
  const names = Array.isArray(cfg.skills) ? cfg.skills : [];
  const cmds = (cfg.commands || []).map((c) => c.trim()).filter((c) => externalFor(c, cfg));
  if (!names.length && !cmds.length) return null;
  const say = sayOf(dataDir);
  const r = ownEntry(dataDir, item);
  const skills = names.map((n) => {
    const sk = readSkill(item, n, say);
    const a = r && r.skills && Object.prototype.hasOwnProperty.call(r.skills, n) && r.skills[n] && typeof r.skills[n].hash === 'string' ? r.skills[n] : null;
    const code = sk.error ? 'bad' : !a ? 'none' : a.hash !== sk.hash ? 'changed' : 'ok';
    return { ...sk, bytes: code === 'ok' ? sk.bytes : null, code, approved: a ? a.hash : '', at: a ? String(a.at || '') : '' };
  });
  const said = r && Array.isArray(r.external) ? r.external : [];
  const external = cmds.map((cmd) => {
    const a = said.find((/** @type {any} */ x) => x && x.cmd === cmd);
    return { cmd, kind: externalFor(cmd, cfg), code: a ? 'ok' : 'none', at: a ? String(a.at || '') : '' };
  });
  return { skills, external, ok: skills.every((s) => s.code === 'ok') && external.every((x) => x.code === 'ok') };
}

/**
 * Сетевая папка слежения (t2087): путь events.folder.path, который начинается с двух косых (\\сервер\папка, //сервер/папка, \\?\UNC, \??\UNC).
 * Взгляд на неё — обращение к чужому серверу (Windows отдаёт ему данные входа): слежение берёт её только после отдельного красного «да»,
 * как адрес в командах ('address'). «Да» — тот же список external реестра с точным текстом пути. Ответ — путь или ''. @param {Config | null | undefined} cfg
 */
function netFolderOf(cfg) {
  const f = cfg && cfg.events && cfg.events.folder;
  const p = f && typeof f.path === 'string' ? f.path.trim() : '';
  return p && /^[\\/]{2}/.test(p) ? p : '';
}

/**
 * Сетевая папка слежения и «да» на неё (t2087): null — папка не сетевая; иначе { cmd: путь, kind: 'address', code: ok | none, at }.
 * @param {string} dataDir @param {Item} item
 */
function netFolderState(dataDir, item) {
  const p = netFolderOf(item && item.cfg);
  if (!p) return null;
  const r = ownEntry(dataDir, item);
  const a = r && Array.isArray(r.external) ? r.external.find((/** @type {any} */ x) => x && x.cmd === p) : null;
  return { cmd: p, kind: 'address', code: a ? 'ok' : 'none', at: a ? String(a.at || '') : '' };
}

/**
 * То же, что permsRun, без байтов скиллов: для окна. Сетевая папка слежения (t2087) — ещё одна строка external со своим «да»;
 * в permsRun её нет: прогон папку не смотрит, слежение само спрашивает netFolderState. @param {string} dataDir @param {Item} item
 */
function permsState(dataDir, item) {
  const p = permsRun(dataDir, item);
  const nf = netFolderState(dataDir, item);
  if (!p && !nf) return null;
  const base = p ? { ...p, skills: p.skills.map(({ bytes, ...s }) => s) } : { skills: [], external: [], ok: true };
  return nf ? { ...base, external: [...base.external, nf], ok: base.ok && nf.code === 'ok' } : base;
}

/** Запись реестра для «да»: своя или новая с текущим состоянием. Пришедшую с папкой проекта сначала включают здесь. @param {string} dataDir @param {Item} item @param {Say} say */
function approveBase(dataDir, item, say) {
  if (item.foreign) throw new Error(say('auto.scr.foreign', 'автоматизация пришла с папкой проекта — сначала включите её на этом компьютере'));
  if (item.project) ownPath(item.project, item.dir);
  regWritable(dataDir);
  const reg = registry(dataDir);
  const was = reg[item.id] && same(reg[item.id].dir, item.dir) ? reg[item.id] : { dir: item.dir, project: item.project, on: item.on };
  return { reg, was };
}

/**
 * «Да» человека на скилл (t1912): хэш того, что он видел, — в реестр компьютера. Хэш пересчитывается: скилл поменялся, пока человек читал, — отказ.
 * @param {string} dataDir @param {Item} item @param {string} name @param {string} hash
 */
function approveSkill(dataDir, item, name, hash) {
  const say = sayOf(dataDir);
  const names = item.cfg && Array.isArray(item.cfg.skills) ? item.cfg.skills : [];
  if (!names.includes(name)) throw new Error(say('auto.skill.notListed', 'скилла «{name}» нет в настройках автоматизации', { name }));
  const sk = readSkill(item, name, say);
  if (sk.error) throw new Error(sk.error);
  if (sk.hash !== hash) throw new Error(say('auto.skill.changedWhile', 'скилл изменился, пока вы его смотрели — посмотрите ещё раз'));
  const { reg, was } = approveBase(dataDir, item, say);
  reg[item.id] = { ...was, skills: { ...(was.skills || {}), [name]: { hash, at: new Date().toISOString() } } };
  saveRegistry(dataDir, reg);
}

/**
 * «Да» человека на одну команду за пределами компьютера (t1912): точный текст команды — в реестр компьютера. Другой текст — новое «да».
 * @param {string} dataDir @param {Item} item @param {string} cmd
 */
function approveExternal(dataDir, item, cmd) {
  const say = sayOf(dataDir);
  const c = String(cmd || '').trim();
  const cmds = item.cfg && Array.isArray(item.cfg.commands) ? item.cfg.commands.map((x) => x.trim()) : [];
  const net = netFolderOf(item.cfg);
  if (!c || !((cmds.includes(c) && externalFor(c, item.cfg)) || (net && c === net))) throw new Error(say('auto.ext.notListed', 'команды «{cmd}» нет среди команд автоматизации, действующих за пределами компьютера', { cmd: c }));
  const { reg, was } = approveBase(dataDir, item, say);
  const list = (Array.isArray(was.external) ? was.external : []).filter((/** @type {any} */ x) => x && x.cmd !== c);
  reg[item.id] = { ...was, external: [...list, { cmd: c, at: new Date().toISOString() }] };
  saveRegistry(dataDir, reg);
}

module.exports = {
  externalOf, externalFor, SKILL_RE, SKILLS_MAX, skillPlaces, readSkill, permsRun, permsState, netFolderOf, netFolderState, approveSkill, approveExternal,
  sayOf, SCRIPT_EXT, checkScript, checkSites, normSite, siteOk, SITES_MAX, scriptPath, scriptOf, scriptState, scriptRun, approveScript, NET_CMDS, netOf,
  EVENTS, BOARD_EVENTS, PER_HOUR, WAIT_HOURS, AFTER_MAX, checkEvents, hasEvents, chainLoop, FOLDER_KEYS, checkFolder, maskParts, maskHit,
  RUNS, KEEP, MAX_SIZE, ID_RE, MODELS, AGENTS, PAYS, CODEX_MODEL_RE, KINDS, check, checkRepeat, nextRun, readJson, newId, commonRoot, projectRoot, home, OLD_HOME, runsOf, workOf, writeAtomic,
  REVIEW, agentEdit, review, approveReview, APPROVED, adopt, descHash,
  registry, saveRegistry, list, listStamp, find, create, update, setOn, remove, trash, restore, trashList, trashPurge, trashMeta, TRASH, TRASH_DAYS, runDirs, runs, readResult, readRun, regWarn, running, lockState, state, markSeen, prune,
  runningAsync, lockStateAsync, mainProcess,
  FAILS_STOP, FAILS_FILE, fails, failCount, autoStop, failsReset,
  BATCH_KEYS, BATCH_RECIPES, BATCH_MODELS, BATCH_NOT, checkBatch, batchLimit, lastRun,
};
