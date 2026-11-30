// @ts-check
// Автоматизации (t252): главная часть — окно автоматизаций (одно на программу), каналы auto:*, задачи Планировщика, слежение за прогонами.
// Регистрирует ядро из «Проектов» (main\projects-window.js), как браузер registerSwitch: окно проекта и «Проекты» спрашивают сводку,
// окно открывается из обоих. Устройство — spikes\t252-auto\DESIGN.md п. 1, 3, 7.
// Каналы для окон программы (auto:summary, auto:open) проверяет sender.allowed. Окно автоматизаций лежит рядом с плагином, а не в renderer\ —
// его вызовы проверяет своя функция windowOf, как editorOf у окна правки снимка (РЕШЕНИЯ t201).
const { app, BrowserWindow, ipcMain, shell, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { fileURLToPath } = require('url');
const sender = require('../../main/sender');
const settings = require('../../main/settings');
const i18n = require('../../main/i18n');
const winIcon = require('../../main/win-icon');
const templates = require('./templates');
const store = require('./store');
const spend = require('./spend');
const schedule = require('./schedule');
const conditions = require('./conditions');
const { notifyDir, STOP_FILE, LIVE_FILE, jobName, killJob, BATCH_CAP, batchCap, batchEstimate, pricedModels } = require('./run');
/** Сколько ждать, что прогон сам выйдет после «Стоп» (t1903): дальше окно гасит его процесс деревом. */
const STOP_WAIT_MS = 15000;
const notify = require('../../main/notify');
const { execWorker } = require('../../main/exec-worker');

const PAGE = path.join(__dirname, 'window.html');
const PRELOAD = path.join(__dirname, 'preload.cjs');

/** @typedef {{ dataDir: string, log: (m: string) => void }} Ctx */
/** @type {Ctx | null} */
let ctx = null;
/** @type {BrowserWindow | null} */
let win = null;
/** Отбор, с которым окно открыли последний раз: '' — все, иначе папка проекта. */
let filter = '';

/** Проекты из списка программы: projects.json пишет окно «Проекты», здесь только чтение. @param {string} dataDir */
function projectsOf(dataDir) {
  try {
    const file = path.join(dataDir, 'projects.json');
    // Предел размера (t1684): файл в сотни МБ подвесил бы главный процесс — тогда список пустой.
    if (fs.statSync(file).size > 8 * 1024 * 1024) return [];
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d.projects) ? d.projects.map((/** @type {any} */ p) => ({ path: String(p.path), name: String(p.name || path.basename(p.path)), color: String(p.color || '') })) : [];
  } catch { return []; }
}

/**
 * Чем запускать прогон: собранная программа — Kermach.exe --automation id; разработка — electron.exe <главный файл> --automation id.
 * Тот же набор пишется в задачу Планировщика.
 */
function command() {
  const entry = process.argv[1] && !process.argv[1].startsWith('-') ? path.resolve(process.argv[1]) : '';
  return { exe: process.execPath, args: app.isPackaged || !entry ? [] : [entry] };
}

/**
 * schtasks — из потока запуска (main\exec-worker.js, t450): из главного процесса окна стояли всё время его работы.
 * Вызовы идут по очереди: сверка при открытии окна читает описания после ответа /Query, и её запись не ляжет поверх сохранения из окна.
 * @type {ReturnType<typeof execWorker> | null}
 */
let ex = null;
/** @type {Promise<unknown>} */
let queue = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function inQueue(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}
const run = /** @type {import('./schedule').Run} */ ((file, args, opts) => /** @type {ReturnType<typeof execWorker>} */ (ex).run(file, args, opts));

/**
 * Задача Планировщика по описанию. Ответ — текст ошибки или ''. Без повтора, только по событию (t1916) — задачи быть не должно:
 * повтор убрали у существующей — её задача удаляется, иначе Планировщик запускал бы прогоны дальше. @param {store.Item} item @returns {Promise<string>}
 */
async function schedulePut(item) {
  if (item.cfg && !item.cfg.repeat && store.hasEvents(item.cfg)) {
    if (!(await schedule.exists(item.id, run))) return '';
    const r = await schedule.drop(item.id, run);
    if (r.code !== 0) { log(`задача ${item.id} (без повтора, по событию) не удалена из Планировщика: код ${r.code}, ${r.out}`); return r.out || `schtasks: код ${r.code}`; }
    log(`задача ${item.id} удалена из Планировщика: повтора нет, запуск только по событию`);
    return '';
  }
  if (!item.cfg || !item.cfg.repeat) return 'нет повтора';
  const r = await schedule.put({ id: item.id, ...command(), repeat: item.cfg.repeat, catchUp: item.cfg.catchUp !== false, enabled: item.on }, run);
  if (r.code !== 0) { log(`задача ${item.id} не записана в Планировщик: код ${r.code}, ${r.out}`); return r.out || `schtasks: код ${r.code}`; }
  return '';
}

const log = (/** @type {string} */ m) => { if (ctx) ctx.log(`автоматизации: ${m}`); };

/** Всё по папке описания: окно называет автоматизацию папкой, номер у копии проекта может совпасть со своей. @param {string} dir */
function itemOf(dir) {
  const c = /** @type {Ctx} */ (ctx);
  return store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path)).find((i) => path.resolve(i.dir).toLowerCase() === path.resolve(String(dir)).toLowerCase()) || null;
}

/** Строка списка: описание и состояние; у чужой состояния нет — её прогоны (если были) принадлежат другой папке. @param {store.Item} i */
function row(i) {
  const c = /** @type {Ctx} */ (ctx);
  const st = i.foreign ? { running: null, last: null, unseen: false } : store.state(c.dataDir, i.id);
  const next = i.on && i.cfg && i.cfg.repeat ? store.nextRun(i.cfg.repeat, new Date()) : null;
  return { id: i.id, dir: i.dir, project: i.project, cfg: i.cfg, raw: i.raw, task: i.task, error: i.error, on: i.on, foreign: i.foreign,
    running: st.running, last: st.last, unseen: st.unseen, next: next ? next.toISOString() : '', script: scriptRow(i), perms: permsRow(i), agent: i.agent || '', batch: batchRow(i),
    // Выключилась сама после сбоев подряд (t2035): число и причина — до включения человеком.
    selfOff: i.foreign || i.on ? null : store.fails(c.dataDir, i.id).stopped || null };
}

/**
 * Скрипт в строке списка (t1911): вид, файл или команда, разрешён ли. Текст файла сюда не идёт — его даёт auto:script по кнопке.
 * code: ok — «да» есть; none — «да» не было; changed — файл изменился после «да»; bad — файл не прочитан. @param {store.Item} i
 */
function scriptRow(i) {
  if (!i.cfg || !i.cfg.script) return null;
  try {
    const s = store.scriptState(/** @type {Ctx} */ (ctx).dataDir, i);
    return s ? { code: s.code, kind: s.kind, runner: s.runner, path: s.path, command: s.kind === 'command' ? s.text : '', agent: !!(i.cfg.script.agent), error: s.error, at: s.at, net: s.net } : null;
  } catch (e) { return { code: 'bad', kind: '', runner: '', path: '', command: '', agent: false, error: e instanceof Error ? e.message : String(e), at: '', net: [] }; }
}

/** Сколько подходит файлов — не чаще раза в 15 с на пачку: auto:list зовут на каждое изменение, а маска обходит папки. @type {Map<string, { at: number, row: any }>} */
const batchRows = new Map();

/** Встроенный рецепт «Пачек» на языке lang; своих рецептов по расписанию нет. @param {string} proj @param {string} id @param {string} lang */
const recipeOf = (proj, id, lang) => (id ? require('../credits/main').recipes(proj, lang).find((/** @type {any} */ r) => r.id === id && !r.own) || null : null);

/**
 * Вид «пачка» в строке списка (t2139): имя рецепта, веб-поиск, сколько файлов сейчас подходит под маски. null — не пачка.
 * files: число; null — маски нет или не посчитать (error — почему). @param {store.Item} i
 */
function batchRow(i) {
  const cfg = /** @type {any} */ (i.cfg);
  if (!cfg || !cfg.batch) return null;
  const b = cfg.batch;
  const key = `${i.dir}|${settings.langNow()}|${JSON.stringify(b)}`;
  const was = batchRows.get(key);
  if (was && Date.now() - was.at < 15000) return was.row;
  /** @type {any} */
  const row = { recipeName: '', web: !!b.web, lines: Array.isArray(b.lines) ? b.lines.length : 0, files: null, error: '' };
  try {
    if (!i.project) row.error = i18n.t('auto.why.batchNoProject', 'у пачки нет папки проекта: файлы для запросов берутся из проекта');
    else if (!require('../../main/dir-alive').ok(i.project)) row.error = i18n.t('auto.bt.away', 'папка проекта сейчас недоступна');
    else {
      const rec = recipeOf(i.project, b.recipe, settings.langNow());
      if (rec) { row.recipeName = rec.name; if (b.web === undefined) row.web = !!rec.web; }
      if (Array.isArray(b.files) && b.files.length) row.files = require('../credits/batch').expand(i.project, b.files).length;
    }
  } catch (e) { row.error = e instanceof Error ? e.message : String(e); }
  if (batchRows.size > 200) batchRows.clear();
  batchRows.set(key, { at: Date.now(), row });
  return row;
}

/**
 * За что платит человек (t2139) — для экрана подтверждения: указание целиком, источник, оценка «обычно» и «в худшем случае», порог, лимит.
 * К серверу не обращается. Порог, вход и числа — run.batchEstimate, та же функция, что у прогона и kermach auto (t2141).
 * @param {store.Item} i
 */
function batchFull(i) {
  const c = /** @type {Ctx} */ (ctx);
  const cfg = /** @type {any} */ (i.cfg);
  const b = cfg.batch;
  const m = spend.month(c.dataDir);
  const limitSet = spend.limitSet(c.dataDir);
  /** @type {any} */
  const x = { files: Array.isArray(b.files) ? b.files : [], lines: Array.isArray(b.lines) ? b.lines : [], web: !!b.web, model: String(cfg.model || ''), instruction: '', recipeName: '',
    cap: BATCH_CAP, limitSet, limit: limitSet ? m.limit : null, busy: Math.round((m.spent + m.held) * 1e8) / 1e8, keySet: keySet(), once: cfg.repeat && cfg.repeat.kind === 'once', perMonth: cfg.repeat ? require('./cli').perMonth(cfg.repeat) : 0, pricedModels: pricedModels(), error: '' };
  try {
    if (!i.project) throw new Error(i18n.t('auto.why.batchNoProject', 'у пачки нет папки проекта: файлы для запросов берутся из проекта'));
    if (!require('../../main/dir-alive').ok(i.project)) throw new Error(i18n.t('auto.bt.away', 'папка проекта сейчас недоступна'));
    const batch = require('../credits/batch');
    const rec = recipeOf(i.project, b.recipe, 'ru'); // прогон отправляет русский текст рецепта
    const recHere = recipeOf(i.project, b.recipe, settings.langNow());
    x.recipeName = recHere ? recHere.name : '';
    x.instruction = String((typeof b.prompt === 'string' && b.prompt.trim()) || (rec && rec.instruction) || '').trim();
    if (b.web === undefined) x.web = !!(rec && rec.web);
    x.cap = batchCap(i.project);
    const est = batchEstimate(i.project, cfg, i18n.t);
    const input = est.input;
    x.instruction = input.instruction;
    x.web = input.web;
    const got = batch.collect(i.project, input);
    const inFiles = got.pieces.filter((/** @type {any} */ p) => p.file);
    Object.assign(x, { count: est.count, fileCount: inFiles.length, fileTotal: inFiles.length + (est.skipped || []).length, chars: got.pieces.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + p.text.length, 0), typical: est.typical, worst: est.worst, priced: est.priced,
      modelId: est.model, maxTokens: est.maxTokens, skipped: (est.skipped || []).slice(0, 20).map((/** @type {any} */ s) => ({ file: s.file, why: batch.skipWhy(s.why, i18n.t) })), skippedMore: Math.max(0, (est.skipped || []).length - 20), searchUsd: batch.SEARCH_USD });
  } catch (e) { x.error = e instanceof Error ? e.message : String(e); }
  return x;
}

/** Пачка без записанного человеком месячного лимита не включается (t2139): кнопка в окне заперта, здесь — отказ. @param {store.Item} i */
function batchNoLimit(i) {
  const cfg = /** @type {any} */ (i.cfg);
  return cfg && cfg.batch && !spend.limitSet(/** @type {Ctx} */ (ctx).dataDir) ? i18n.t('auto.bt.needLimit', 'Сначала запишите месячный лимит денег на API-ключе: без него пачка не включается') : '';
}

/**
 * Права в строке списка (t1912, п. 18): скиллы по имени и команды за пределами компьютера с состоянием «да». Текст скилла сюда не идёт —
 * его даёт auto:perm по кнопке. null — разрешать нечего. @param {store.Item} i
 */
function permsRow(i) {
  try {
    const p = store.permsState(/** @type {Ctx} */ (ctx).dataDir, i);
    return p ? { ok: p.ok, skills: p.skills.map((s) => ({ name: s.name, path: s.path, code: s.code, error: s.error, at: s.at })), external: p.external } : null;
  } catch (e) { return { ok: false, skills: [], external: [], error: e instanceof Error ? e.message : String(e) }; }
}

/**
 * Заготовка нового файла скрипта (t1911): что значат коды выхода. Только для файла в папке описания, которого ещё нет.
 * Комментарий и строка вывода — на языке программы (t1950). Перевод кладётся в строку в одинарных кавычках: кавычка и обратная косая
 * в нём экранируются по правилам языка скрипта, перевод строки в комментарии — пробел. '' — вид без заготовки.
 * @param {string} runner node, powershell или bash (store.SCRIPT_EXT)
 */
function scriptTemplate(runner) {
  const head = i18n.t('auto.tpl.head', 'Скрипт автоматизации Kermach. Код выхода: 0 — сообщать нечего, 1 — есть что сообщить (вывод уйдёт в итог), другой — сбой.').replace(/[\r\n]+/g, ' ');
  const ok = i18n.t('auto.tpl.ok', 'проверка прошла').replace(/[\r\n]+/g, ' ');
  if (runner === 'node') return `// ${head}\nconsole.log('${ok.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}');\nprocess.exit(0);\n`;
  if (runner === 'powershell') return `# ${head}\nWrite-Output '${ok.replace(/'/g, "''")}'\nexit 0\n`;
  if (runner === 'bash') return `# ${head}\necho '${ok.replace(/'/g, "'\\''")}'\nexit 0\n`;
  return '';
}

/** Модели codex, если его кэш моделей не прочитан (t1908: ~\.codex\models_cache.json codex 0.169.0, видимые — visibility list). */
const CODEX_FALLBACK = ['gpt-6-luna', 'gpt-5.6-terra', 'gpt-5.6-luna'];
/** Список агентов для формы — не чаще раза в 15 с: окно спрашивает auto:list на каждое изменение. @type {{ at: number, list: { id: string, title: string }[] } | null} */
let agentsCache = null;

/**
 * Агенты формы (t1908, ФУНКЦИИ-автоматизации.md п. 1): найденные в системе и включённые в «Настройках» (main\agents.js, как ctx.agents у плагинов),
 * и только те, чей запуск без человека и права проверены: claude и codex (store.AGENTS). Сбой поиска — пустой список, форма покажет сохранённого агента.
 */
async function agentsNow() {
  if (agentsCache && Date.now() - agentsCache.at < 15000) return agentsCache.list;
  /** @type {{ id: string, title: string }[]} */
  let list = [];
  try {
    const all = await require('../../main/agents').listAsync();
    list = all.filter((a) => a.found && a.enabled && store.AGENTS.includes(a.id)).map((a) => ({ id: a.id, title: a.title }));
  } catch (e) { log(`список агентов не получен: ${e instanceof Error ? e.message : e}`); }
  agentsCache = { at: Date.now(), list };
  return list;
}

/** Задан ли API-ключ «Кредитов» (t1909): только признак, ключ не читается. Сбой — false. */
function keySet() {
  try { const ak = require('../../main/api-key'); if (ctx) ak.init(ctx.dataDir); return !!ak.info().has; } catch (e) { log(`ключ API не проверен: ${e instanceof Error ? e.message : e}`); return false; }
}

/** Модели codex: видимые из его кэша моделей (сервер меняет список), нет кэша — CODEX_FALLBACK. Первым в форме стоит «как в настройках codex». */
function codexModels() {
  try {
    const home = process.env.CODEX_HOME || path.join(require('os').homedir(), '.codex');
    const file = path.join(home, 'models_cache.json');
    if (fs.statSync(file).size > 4 * 1024 * 1024) return CODEX_FALLBACK;
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = (Array.isArray(d.models) ? d.models : []).filter((/** @type {any} */ m) => m && m.visibility === 'list' && typeof m.slug === 'string' && store.CODEX_MODEL_RE.test(m.slug))
      .map((/** @type {any} */ m) => m.slug);
    return list.length ? list : CODEX_FALLBACK;
  } catch { return CODEX_FALLBACK; }
}

/**
 * Есть ли у проекта доска «Роадмапа» (t1917): только тогда окно показывает события доски. Папка — как board.DIR.
 * Мёртвый сетевой проект не опрашиваем (dir-alive, t1300). @param {string} p
 */
function hasBoard(p) {
  try { return require('../../main/dir-alive').ok(p) && fs.statSync(path.join(p, '.kermach', 'roadmap')).isDirectory(); } catch { return false; }
}

function listAll() {
  const c = /** @type {Ctx} */ (ctx);
  const projects = projectsOf(c.dataDir).map((p) => ({ ...p, board: hasBoard(p.path) }));
  // warn — реестр слишком большой (t527): окно говорит, почему проектные автоматизации стали «чужими».
  // trashed (t2109): что за последние 7 дней удалил агент командой kermach auto delete — окно пишет строку над списком, как вернуть.
  const mine = (/** @type {string} */ p) => !p || projects.some((x) => path.resolve(x.path).toLowerCase() === path.resolve(p).toLowerCase());
  let trashed = /** @type {store.TrashMeta[]} */ ([]);
  try { trashed = store.trashList(c.dataDir, null).filter((m) => m.by === 'agent' && Date.now() - Date.parse(m.at) < 7 * 86400000 && mine(m.project)); } catch (e) { log(`корзина не прочитана: ${e instanceof Error ? e.message : e}`); }
  return { projects, filter, items: store.list(c.dataDir, projects.map((p) => p.path)).map(row), warn: store.regWarn(c.dataDir), trashed };
}

/**
 * Число и точка для кнопки «Проектов» (project '') и строки окна проекта. Чужие не считаются.
 * foreign — в папке этого проекта есть не включённые здесь: общая без записи в реестре (t2033) тоже чужая, но к проекту не относится.
 * @param {string} project
 */
function summary(project) {
  const c = /** @type {Ctx} */ (ctx);
  const own = (/** @type {store.Item} */ i) => i.project.toLowerCase() === project.toLowerCase();
  const all = store.list(c.dataDir, project ? [project] : projectsOf(c.dataDir).map((p) => p.path))
    .filter((i) => !i.foreign && (!project || own(i)));
  return { n: all.length, unseen: all.some((i) => store.state(c.dataDir, i.id).unseen), foreign: project ? store.list(c.dataDir, [project]).some((i) => i.foreign && own(i)) : false };
}

/** Событие всем окнам программы: «Проекты», окна проектов, окно автоматизаций. Не чаще раза в 300 мс. */
let tick = /** @type {NodeJS.Timeout | null} */ (null);
function changed() {
  if (tick) return;
  tick = setTimeout(() => {
    tick = null;
    for (const w of webContents.getAllWebContents()) if (!w.isDestroyed() && w.getType() === 'window') w.send('auto:changed');
  }, 300);
}

/** Живые слежения по папкам; упавшее убирается и включается снова при открытии окна. @type {Map<string, { close: () => void }>} */
const watchers = new Map();

/** Как часто опрашивается папка автоматизаций проекта (.kermach\automations). */
const POLL_MS = 2000;

/**
 * Слежение за папкой автоматизаций проекта опросом, а не fs.watch (t535): на Windows fs.watch держит папку и все папки выше,
 * и проект нельзя переименовать, пока окно открыто (EPERM). Смотрим <dir>/<id>/* и <dir>/automation-runs/<id>/<время прогона>/*:
 * подпись «имя mtime размер»; изменилась — событие. Круги не накладываются: следующий ставится после конца предыдущего.
 * @param {string} dir @param {() => void} onChange
 */
function pollDir(dir, onChange) {
  let closed = false, sig = /** @type {string | null} */ (null), timer = /** @type {NodeJS.Timeout | null} */ (null);
  const names = async (/** @type {string} */ d) => { try { return await fs.promises.readdir(d, { withFileTypes: true }); } catch { return []; } };
  const lap = async () => {
    /** @type {string[]} */
    const out = [];
    const files = async (/** @type {string} */ d) => {
      for (const e of await names(d)) {
        const f = path.join(d, e.name);
        if (e.isFile()) { const s = await fs.promises.stat(f).catch(() => null); if (s) out.push(`${f} ${s.mtimeMs} ${s.size}`); }
        else if (e.isDirectory()) out.push(`${f}/`);
      }
    };
    for (const e of await names(dir)) {
      if (!e.isDirectory()) continue;
      if (e.name === store.RUNS) {
        // <id>/<время прогона>/итог.json; <id>/работа — копия проекта для прогона, её не смотрим (старое слежение стреляло на каждый её файл)
        for (const r of await names(path.join(dir, e.name))) {
          if (!r.isDirectory()) continue;
          for (const st of await names(path.join(dir, e.name, r.name))) if (st.isDirectory() && st.name !== 'работа') await files(path.join(dir, e.name, r.name, st.name));
        }
      }
      // Описания лежат в automations\<id>\ (store.projectRoot): смотрим их файлы, иначе прямую запись в задание.md окно не видит (t1973).
      else if (e.name === 'automations') {
        await files(path.join(dir, e.name));
        for (const a of await names(path.join(dir, e.name))) if (a.isDirectory()) await files(path.join(dir, e.name, a.name));
      }
      else await files(path.join(dir, e.name));
    }
    const now = out.sort().join('\n');
    if (sig !== null && now !== sig && !closed) onChange();
    sig = now;
  };
  const next = () => { if (!closed) timer = setTimeout(() => lap().catch(() => {}).then(next), POLL_MS); };
  lap().catch(() => {}).then(next);
  return { close() { closed = true; if (timer) clearTimeout(timer); } };
}

/**
 * Прогоны и описания меняет и процесс прогона, без программы: следим за папками данных. Папки нет — создаём, иначе watch бросит.
 * Проектные включённые на этом компьютере пишут прогоны в <проект>\.kermach\automations — следим за ней у каждого проекта из реестра;
 * её не создаём (в ней уже лежит описание). Новый проект в реестре — слежение с вызова watch() при сохранении и открытии окна.
 */
function watch() {
  const c = /** @type {Ctx} */ (ctx);
  const own = [path.join(c.dataDir, store.RUNS), store.commonRoot(c.dataDir)];
  const projects = Object.values(store.registry(c.dataDir)).map((r) => r.project).filter(Boolean).map((p) => store.home(p)); // home переносит старую .terminalus (t1305)
  for (const dir of [...own, ...new Set(projects)]) {
    if (watchers.has(dir)) continue;
    try {
      if (own.includes(dir)) fs.mkdirSync(dir, { recursive: true });
      else if (!fs.existsSync(dir)) continue;
      if (own.includes(dir)) {
        const w = fs.watch(dir, { recursive: true }, () => { changed(); toastsSoon(); });
        w.on('error', (e) => { log(`слежение за ${dir} остановлено: ${e.message}`); w.close(); watchers.delete(dir); });
        watchers.set(dir, w);
      } else watchers.set(dir, pollDir(dir, changed));
    } catch (e) { log(`слежение за ${dir} не включено: ${e instanceof Error ? e.message : e}`); }
  }
}

/** Запрос старше этого — прогон уже показал тост сам или упал: удаляется без показа (например, лежал с прошлого запуска программы). */
const TOAST_STALE_MS = 30000;

/**
 * Запросы тоста от прогонов (t1233, run.js handoff): взять файл — удалить его — и показать тост от имени программы.
 * Не удалился (ENOENT) — его уже забрал прогон и показывает через PowerShell. Решение «показывать ли» — здесь (настройка «уведомления»):
 * файл удаляется и при выключенной настройке, иначе прогон показал бы тост в обход неё. Щелчок — окно автоматизаций с отбором по проекту.
 */
function toasts() {
  const c = /** @type {Ctx} */ (ctx);
  const dir = notifyDir(c.dataDir);
  let names;
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { return; }
  for (const n of names) {
    const f = path.join(dir, n);
    let q = null;
    try { if (fs.statSync(f).size < 65536) q = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
    try { fs.unlinkSync(f); } catch { continue; }
    if (!q || typeof q.title !== 'string' || !(Date.now() - Number(q.at) < TOAST_STALE_MS)) { log(`запрос уведомления ${n} ${q ? 'устарел' : 'не прочитан'} — удалён без показа`); continue; }
    const project = String(q.project || '');
    notify.remind({ key: `auto:${q.id}`, title: q.title, body: String(q.text || ''), on: settings.get().notify !== false, click: () => open(project) }, log);
  }
}

/** События fs.watch идут пачкой на каждую запись прогона: запросы смотрим один раз на пачку. */
let toastTick = /** @type {NodeJS.Timeout | null} */ (null);
function toastsSoon() {
  if (toastTick) return;
  toastTick = setTimeout(() => { toastTick = null; try { toasts(); } catch (e) { log(`уведомление прогона: ${e instanceof Error ? e.message : e}`); } }, 50);
}

/**
 * Вызов из окна автоматизаций: живое окно, его главный кадр, адрес — ровно window.html. Иначе — строка в журнале и false.
 * @param {Electron.IpcMainEvent | Electron.IpcMainInvokeEvent} e @param {string} channel
 */
function fromWindow(e, channel) {
  const frame = e.senderFrame;
  const url = frame ? String(frame.url) : '';
  let file = '';
  try { file = fileURLToPath(new URL(url)); } catch {}
  if (win && !win.isDestroyed() && e.sender === win.webContents && frame === e.sender.mainFrame && file && path.relative(PAGE, file) === '') return true;
  log(`вызов ${channel} отклонён (не окно автоматизаций, ${e.sender.getType()} ${e.sender.id}): ${url.slice(0, 300)}`);
  return false;
}

/** Открыть окно или поднять открытое. project — отбор по папке проекта. @param {string} project */
function open(project) {
  filter = project || '';
  if (win && !win.isDestroyed()) {
    win.webContents.send('auto:filter', filter);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 760, minHeight: 480, show: false, frame: false, backgroundColor: settings.background(),
    title: i18n.t('auto.title', 'Kermach — Автоматизации'),
    ...winIcon.option('automations'),
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const w = win;
  // Свой значок и своя кнопка на панели задач (t2116).
  winIcon.dress(w, 'automations');
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (ev) => ev.preventDefault());
  w.once('ready-to-show', () => w.show());
  w.on('closed', () => { if (win === w) win = null; });
  w.webContents.setZoomFactor(settings.get().uiZoom / 100);
  w.loadFile(PAGE);
  setImmediate(() => { watch(); inQueue(syncTasks).catch((e) => log(`сверка с Планировщиком: ${e instanceof Error ? e.message : e}`)); });
}

/**
 * Сверить задачи Планировщика с описаниями одним /Query (Codex, п. 5): программу перенесли или обновили — у задачи старый путь к exe;
 * задачу удалили руками — прогонов нет. В обоих случаях задача пишется заново. Чужие и сломанные описания не трогаем.
 */
async function syncTasks() {
  const c = /** @type {Ctx} */ (ctx);
  const have = await schedule.tasks(run);
  if (!have) { log('Планировщик не ответил — задачи не сверены'); return; }
  const { exe, args } = command();
  let n = 0;
  for (const i of store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path))) {
    // Только по событию (t1916): задача от прежнего повтора осталась — удалить.
    if (!i.foreign && !i.error && i.cfg && !i.cfg.repeat && store.hasEvents(i.cfg) && have[i.id] !== undefined) { await schedulePut(i); n++; continue; }
    if (i.foreign || i.error || !i.cfg || !i.cfg.repeat) continue;
    const cur = have[i.id];
    if (cur !== undefined && schedule.sameCommand(cur, { id: i.id, exe, args })) continue;
    const bad = await schedulePut(i);
    log(`задача ${i.id}: ${cur === undefined ? 'нет в Планировщике' : `команда «${cur}» устарела`} — ${bad ? 'не записана' : 'записана заново'}`);
    n++;
  }
  if (n) changed();
}

/**
 * Задачи прежней папки Планировщика TERMINALUS — в Kermach (t1305). Сначала новая задача, старая удаляется только после неё:
 * сбой посередине оставит две задачи (вторая не запустится — IgnoreNew и замок прогона), но не ни одной.
 * Описание видно — задача пишется по нему, как при сохранении; не видно — копия старой (тот же триггер). Не вышло — старая остаётся до следующего запуска.
 */
async function moveTasks() {
  const c = /** @type {Ctx} */ (ctx);
  const old = await schedule.tasks(run, schedule.OLD_FOLDER);
  if (!old || !Object.keys(old).length) return;
  const have = (await schedule.tasks(run)) || {};
  const items = new Map(store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path))
    .filter((i) => !i.foreign && !i.error && i.cfg && i.cfg.repeat).map((i) => [i.id, i]));
  for (const id of Object.keys(old)) {
    const i = items.get(id);
    let bad = '';
    if (have[id] === undefined) {
      if (i) bad = await schedulePut(i);
      else { const r = await schedule.copyOld(id, run); bad = r.code === 0 ? '' : r.out || `schtasks: код ${r.code}`; }
    }
    if (bad) { log(`задача ${id} не перенесена в папку ${schedule.FOLDER}: ${bad}`); continue; }
    const r = await schedule.drop(id, run, schedule.OLD_FOLDER);
    log(`задача ${id} перенесена в папку ${schedule.FOLDER}${r.code === 0 ? '' : `, старая не удалена: ${r.out}`}`);
  }
}

/** Запустить прогон отдельным процессом, без окна; программа его не ждёт. @param {string} id */
function runNow(id) {
  const { exe, args } = command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(exe, [...args, '--automation', id], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`прогон ${id} не запущен: ${e.message}`));
  p.unref();
  log(`прогон ${id} запущен вручную, pid ${p.pid}`);
}

/** Как часто открытая программа смотрит пропуски, ждущие догона (t1907). */
const CATCH_MS = 60000;

/**
 * Догон пропущенных прогонов (t1907, п. 9): условия сняты — один прогон; пропуск старше следующего планового — без прогона.
 * Замки ждущих догона сначала сверяются в фоне (t2043): синхронный store.running в conditions.catchUp берёт готовый ответ и оболочку не ждёт.
 */
async function catchUpNow() {
  const c = /** @type {Ctx} */ (ctx);
  const items = store.list(c.dataDir, projectsOf(c.dataDir).map((p) => p.path));
  await Promise.all(items.filter((i) => !i.foreign && !i.error && i.cfg && i.on && conditions.pending(c.dataDir, i.id)).map((i) => store.lockStateAsync(c.dataDir, i.id)));
  const done = conditions.catchUp(c.dataDir, items, runNow);
  for (const d of done) if (d.did !== 'wait') log(`догон ${d.id}: ${d.did === 'run' ? 'условия сняты — один прогон' : 'пропуск старше следующего планового — не догоняю'} (${d.why})`);
  if (done.some((d) => d.did !== 'wait')) changed();
}

/** Описание из формы окна: только известные поля, остальное отсечёт store.check. @param {any} f */
function cfgOf(f) {
  /** @type {any} */
  // Агент (t1908): неизвестное значение пишется как есть — store.check откажет, а не подменит молча на claude.
  const agent = f.agent === undefined || f.agent === '' ? 'claude' : String(f.agent);
  const cfg = { name: String(f.name || '').trim(), agent, model: f.model, budget: Number(f.budget), repeat: f.repeat, catchUp: !!f.catchUp, notify: !!f.notify, internet: agent === 'codex' ? false : !!f.internet };
  // Только по событию (t1916): повтора нет — ключ не пишется.
  if (!f.repeat) delete cfg.repeat;
  // Запуск по событию (t1916, п. 6): события, «запускать после» и предел в час; ничего не выбрано — ключ не пишется. Значения проверит store.check.
  const ev = f.events && typeof f.events === 'object' ? f.events : {};
  const evOn = Array.isArray(ev.on) ? ev.on.map(String) : [];
  const evAfter = Array.isArray(ev.after) ? ev.after.map(String).filter(Boolean) : [];
  // Слежение за папкой (t1918, п. 8): папка, маска (пусто — ключа нет), «по одному» (нет — пачкой, ключа нет).
  const fo = ev.folder && typeof ev.folder === 'object' ? ev.folder : null;
  const folder = fo ? { path: String(fo.path || '').trim(), ...(String(fo.mask || '').trim() ? { mask: String(fo.mask).trim() } : {}), ...(fo.each === true ? { each: true } : {}) } : null;
  if (evOn.length || evAfter.length || folder) {
    cfg.events = { ...(evOn.length ? { on: evOn } : {}), ...(evAfter.length ? { after: evAfter } : {}), ...(folder ? { folder } : {}) };
    const per = Number(ev.perHour);
    if (ev.perHour !== undefined && ev.perHour !== '' && per !== store.PER_HOUR) cfg.events.perHour = per;
    // Часы ожидания ответа (t1917) — только когда выбрано «карта ждёт ответа» и не по умолчанию (2).
    const wh = Number(ev.waitHours);
    if (evOn.includes('card-waiting') && ev.waitHours !== undefined && ev.waitHours !== '' && wh !== store.WAIT_HOURS) cfg.events.waitHours = wh;
  }
  // Память между прогонами (t1905): 0–5, по умолчанию 1.
  const mem = Number(f.memory);
  cfg.memory = Number.isInteger(mem) && mem >= 0 && mem <= 5 ? mem : 1;
  // Telegram (t1906): с текстом итога (по умолчанию), только статус или не отправлять.
  cfg.telegram = ['text', 'status', 'off'].includes(f.telegram) ? f.telegram : 'text';
  // Оплата (t1909, п. 2): подписка по умолчанию; API-ключ «Кредитов» — только у claude, у codex всегда подписка.
  cfg.pay = f.pay === 'key' && agent !== 'codex' ? 'key' : 'sub';
  if (f.project) cfg.writeProject = !!f.writeProject;
  const cmds = Array.isArray(f.commands) ? f.commands.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  // У codex список команд не действует (команды идут в песочнице, run.js codexFlags) — не пишется.
  if (cmds.length && agent !== 'codex') cfg.commands = cmds;
  // Скиллы по имени (t1912, п. 18): только у claude; пустой список не пишется. Имена проверит store.check.
  const skills = Array.isArray(f.skills) ? f.skills.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  if (skills.length && agent !== 'codex') cfg.skills = skills;
  // Условия запуска (t1907): только включённые, ключ без условий не пишется.
  const cond = f.conditions && typeof f.conditions === 'object' ? conditions.NAMES.filter((k) => f.conditions[k] === true) : [];
  if (cond.length) cfg.conditions = Object.fromEntries(cond.map((k) => [k, true]));
  // Скрипт (t1911, п. 4): режим agent — без скрипта; script — только скрипт; both — скрипт, а при коде 1 агент. Файл или команда.
  if (f.mode === 'script' || f.mode === 'both') {
    const file = String(f.scriptFile || '').trim();
    const command = String(f.scriptCommand || '').trim();
    cfg.script = f.scriptKind === 'command' ? { command } : { file: file || 'run.js' };
    if (f.mode === 'both') cfg.script.agent = true;
  }
  // Встроенный браузер (t1922, п. 22): адреса страниц; пусто — ключа нет. Адреса проверит store.check.
  const pages = Array.isArray(f.browser) ? f.browser.map((/** @type {any} */ s) => String(s).trim()).filter(Boolean) : [];
  if (pages.length) cfg.browser = { pages };
  // Адреса сайтов для скрипта (t2102): поле есть в форме — ключ пишется и пустым (поле не пропадёт); адрес без схемы получает https://.
  // Мусор отсечёт store.check с понятным текстом.
  if (Array.isArray(f.sites)) cfg.sites = f.sites.map((/** @type {any} */ s) => store.normSite(s)).filter(Boolean);
  return cfg;
}

/**
 * Сохранение «Настроек» пачки (t2139): человек меняет название, расписание, уведомления и условия; что отправлять и чем платить — с диска.
 * cfgOf здесь не годится: он собирает описание агента и поле batch потерял бы. @param {any} f @param {any} was
 */
function batchCfgOf(f, was) {
  const full = cfgOf(f);
  const cfg = { ...was, name: full.name, repeat: f.repeat, catchUp: full.catchUp, notify: full.notify, telegram: full.telegram };
  if (full.conditions) cfg.conditions = full.conditions; else delete cfg.conditions;
  return cfg;
}

/**
 * «Войти на сайты» (t1922): отдельный процесс с хранилищем автоматизаций (chromium-auto), не окно программы — её хранилище другое.
 * Браузер занят прогоном — процесс выйдет с кодом 3 и строкой в журнале автоматизаций.
 * @param {string} project @param {string} url
 */
function loginNow(project, url) {
  const { exe, args } = command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  // Программа вышла — окно входа закрывается вместе с ней, вход записывается (t2104): иначе процесс входа держит перенос новой версии.
  env.KERMACH_LOGIN_OWNER = String(process.pid);
  const p = spawn(exe, [...args, '--automation', 'login', '--browser-login', project, url], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`окно входа не запущено: ${e.message}`));
  p.unref();
  log(`окно входа на сайты запущено, pid ${p.pid}`);
}

/** Обработчики — один раз на процесс. @param {Ctx} c */
function register(c) {
  if (ctx) return;
  ctx = c;
  ex = execWorker(log);
  // Сверка времени запуска прогона (t2043, d940) — без ожидания PowerShell главным потоком: ответ пришёл в фоне — окна перечитают список.
  store.mainProcess(changed);
  // Первый хэш описания записям, включённым до t1973: одобрена версия на диске сейчас (решение карты — store.adopt).
  try { const got = store.adopt(c.dataDir); if (got.length) log(`первый хэш описания (записи до t1973): ${got.join(', ')}`); } catch (e) { log(`первый хэш описания не записан: ${e instanceof Error ? e.message : e}`); }
  // Сетевая папка проекта ответила иначе (t1300): store.list пропускал её автоматизации — окнам «изменилось».
  require('../../main/dir-alive').onChange(() => changed());
  watch();
  toastsSoon(); // запросы, оставшиеся с прошлого запуска, — без показа
  inQueue(moveTasks).catch((e) => log(`перенос задач Планировщика: ${e instanceof Error ? e.message : e}`));
  // Пачки автоматизаций в пути (t2137): задача опроса могла пропасть или указывать на старую программу — записать заново.
  inQueue(() => require('./run').ensureBatchTask(c.dataDir, log, command(), run)).catch((e) => log(`задача опроса пачек: ${e instanceof Error ? e.message : e}`));
  setInterval(() => { catchUpNow().catch((e) => log(`догон: ${e instanceof Error ? e.message : e}`)); }, CATCH_MS).unref();
  ipcMain.handle('auto:summary', (e, project) => {
    if (!sender.allowed(e, 'auto:summary')) return sender.refused();
    // Плагин выключен в «Настройках» — кнопки «Проектов» нет; задачи Планировщика при этом остаются.
    return settings.pluginOn('automations', true) ? summary(String(project || '')) : { off: true };
  });
  ipcMain.handle('auto:open', (e, o) => {
    if (!sender.allowed(e, 'auto:open')) return sender.refused();
    open(String((o && o.project) || ''));
    return { ok: true };
  });

  // Окно автоматизаций: язык, тема, кнопки заголовка — свои каналы, общие settings:* и win:* его не пропускают.
  ipcMain.on('auto:look', (e) => { e.returnValue = fromWindow(e, 'auto:look') ? settings.look() : null; });
  ipcMain.on('auto:dict', (e) => { e.returnValue = fromWindow(e, 'auto:dict') ? i18n.dict() : null; });
  ipcMain.on('auto:win', (e, what) => {
    if (!fromWindow(e, 'auto:win') || !win) return;
    if (what === 'min') win.minimize();
    else if (what === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
    else if (what === 'close') win.close();
  });
  /** @param {string} ch @param {(...a: any[]) => any} fn */
  const handle = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
    if (!fromWindow(e, ch)) return { error: 'вызов не из окна автоматизаций' };
    try { return await fn(...a); } catch (err) { log(`${ch}: ${err instanceof Error ? err.message : err}`); return { error: err instanceof Error ? err.message : String(err) }; }
  });
  // Агенты и модели codex для формы (t1908): установленные агенты, модели codex, модель из настроек codex.
  // keySet (t1909): задан ли API-ключ в «Настройки» → «Кредиты API» — форма предупреждает у оплаты ключом. Сам ключ окну не уходит.
  // spend (t1910, п. 19): расход за месяц — на ключе по журналу «Кредитов», прогоны по подписке, лимит в месяц.
  handle('auto:list', async () => ({ ...listAll(), agents: await agentsNow(), codexModels: codexModels(), codexDefault: require('./run').codexConfigModel(), keySet: keySet(), spend: spend.month(c.dataDir) }));
  // Лимит денег в месяц на прогоны с ключом (t1910): число проверяет spend.setLimit, окно — только поле ввода.
  handle('auto:spend-limit', (v) => {
    const r = spend.setLimit(c.dataDir, typeof v === 'number' || typeof v === 'string' ? v : NaN);
    if (r.error) return r;
    log(`лимит в месяц на ключе: $${r.limit}`);
    changed();
    return { ok: true, spend: spend.month(c.dataDir) };
  });
  // Скрипт автоматизации (t1911): текст и хэш для экрана «Посмотреть и разрешить». Текст — не больше store.MAX_SIZE, окно выводит его через esc().
  handle('auto:script', (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const s = store.scriptState(c.dataDir, i);
    if (!s) return { error: i18n.t('auto.scr.none', 'у автоматизации нет скрипта') };
    return { kind: s.kind, runner: s.runner, path: s.path, outside: !!s.outside, text: s.text, hash: s.hash, code: s.code, error: s.error, at: s.at, net: s.net, agent: !!(i.cfg && i.cfg.script && i.cfg.script.agent), foreign: i.foreign };
  });
  // «Да, включить» (t1911): окно присылает хэш того, что человек видел; store.approveScript пересчитывает его и откажет, если файл успел измениться.
  // Модель этот канал не вызывает: он есть только у окна автоматизаций (fromWindow), а automation.json «да» не хранит.
  // net (t2034) — сетевые команды, показанные на красном экране; store ищет их в тексте сам и без них сетевому скрипту «да» не даёт.
  handle('auto:script-ok', (dir, hash, net) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const seen = Array.isArray(net) ? net.map(String) : [];
    store.approveScript(c.dataDir, i, String(hash || ''), seen);
    log(`${i.id}: скрипт разрешён человеком, хэш ${String(hash).slice(0, 12)}${seen.length ? `; красное «да» на сетевые команды: ${seen.join(', ')}` : ''}`);
    changed();
    return { ok: true };
  });
  // Права с «да» человека (t1912, п. 18): скилл — путь, текст и хэш для экрана «Посмотреть и разрешить»; команда — её точный текст и какая из пяти.
  handle('auto:perm', (dir, kind, name) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const p = store.permsState(c.dataDir, i);
    if (kind === 'skill') {
      const s = p && p.skills.find((x) => x.name === name);
      if (!s) return { error: i18n.t('auto.skill.notListed', 'скилла «{name}» нет в настройках автоматизации', { name: String(name) }) };
      return { kind: 'skill', name: s.name, path: s.path, text: s.text, hash: s.hash, code: s.code, error: s.error, at: s.at, foreign: i.foreign };
    }
    const x = p && p.external.find((y) => y.cmd === name);
    if (!x) return { error: i18n.t('auto.ext.notListed', 'команды «{cmd}» нет среди команд автоматизации, действующих за пределами компьютера', { cmd: String(name) }) };
    return { kind: 'ext', cmd: x.cmd, what: x.kind, code: x.code, at: x.at, foreign: i.foreign };
  });
  // «Да, разрешить» (t1912): скилл — по хэшу, который человек видел (store пересчитает и откажет, если файл успел измениться); команда — по точному тексту.
  // Как auto:script-ok: канал есть только у окна автоматизаций (fromWindow), модель его не вызывает, «да» лежит в реестре компьютера, не в automation.json.
  handle('auto:perm-ok', (dir, kind, name, hash) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    if (kind === 'skill') {
      store.approveSkill(c.dataDir, i, String(name || ''), String(hash || ''));
      log(`${i.id}: скилл «${name}» разрешён человеком, хэш ${String(hash).slice(0, 12)}`);
    } else {
      store.approveExternal(c.dataDir, i, String(name || ''));
      log(`${i.id}: команда за пределами компьютера разрешена человеком: ${name}`);
    }
    changed();
    return { ok: true };
  });
  handle('auto:runs', (dir) => {
    const i = itemOf(dir);
    return i && !i.foreign ? store.runs(c.dataDir, i.id) : [];
  });
  handle('auto:run', async (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !/^[\d_-]+$/.test(String(stamp))) return { error: 'нет прогона' };
    // Итог, ответ и файлы — с пределами размера (t527): итог.json в сотни МБ подвесил бы главный процесс.
    const { result, md, files, more } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    // Отметка не изменилась — окнам не сообщаем (t1903): иначе окно на экране прогона перечитывает его по auto:changed и ходит по кругу.
    if (store.markSeen(c.dataDir, i.id, String(stamp))) changed();
    // Правка в копии (t1920): ждёт ли копия решения — по git, а не по итогу: её могли влить и командой kermach copy.
    let copyState = '';
    if (result && result.copy && result.copy.files && i.project) {
      const f = await require('./copy').find(i.project, i.id, String(stamp));
      copyState = 'copy' in f ? 'pending' : 'gone' in f ? 'gone' : '';
    }
    return { result: { stamp, ...result }, md, files, more, work: store.workOf(c.dataDir, i.id), copyState };
  });
  // Невлитые копии автоматизации (t1920): список для её экрана, по git.
  handle('auto:copies', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !i.project) return { list: [] };
    return require('./copy').pendingList(i.project, i.id);
  });
  // «Посмотреть изменения», «Влить», «Выбросить» (t1920, п. 20): копию находит главный процесс по номеру и прогону, путь из окна не берётся.
  handle('auto:copy', async (dir, stamp, what) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !i.project || !/^[\d_-]+$/.test(String(stamp))) return { error: i18n.t('auto.err.noCopy', 'нет копии этого прогона') };
    const cp = require('./copy');
    const f = await cp.find(i.project, i.id, String(stamp));
    if ('error' in f) return { error: f.error };
    if (!f.copy) return { error: i18n.t('auto.err.copyGone', 'копии уже нет: её влили или выбросили') };
    const one = f.copy;
    if (what === 'diff') return cp.diff(i.project, one);
    if (what !== 'merge' && what !== 'drop') return { error: 'не то действие' };
    const r = what === 'merge' ? await cp.merge(i.project, one) : await cp.drop(i.project, one);
    log(`копия ${one.name}: ${what === 'merge' ? 'влить' : 'выбросить'} — ${'error' in r ? `отказ: ${r.error}` : 'готово'}`);
    changed();
    return r;
  });
  handle('auto:save', async (f) => {
    let item = f.dir ? itemOf(f.dir) : null;
    if (f.dir && !item) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const was = item ? /** @type {any} */ (item.cfg || item.raw) : null;
    const pack = !!(was && typeof was === 'object' && was.batch !== undefined);
    // Пачка и форма агента не смешиваются (t2139): описание сменило вид, пока форма была открыта, — отказ, а не потеря поля batch.
    if (pack !== !!f.batch) return { error: i18n.t('auto.rev.changedWhile', 'автоматизация изменилась, пока вы её смотрели — посмотрите ещё раз') };
    const cfg = pack ? batchCfgOf(f, was) : cfgOf(f);
    const task = pack && item ? item.task || '' : String(f.task || '');
    if (pack && item && f.on && !item.on) { const no = batchNoLimit(item); if (no) return { error: no }; }
    // Правка человеком (t1973): хэш одобренного описания обновляется, если файлы не правили мимо окна.
    if (item) store.update(item, cfg, task, i18n.t, c.dataDir);
    else { const id = store.create(c.dataDir, { project: f.project ? String(f.project) : '', cfg, task }); item = store.find(c.dataDir, id); }
    const saved = itemOf(/** @type {store.Item} */ (item).dir);
    if (!saved) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    item = saved;
    // Файл скрипта в папке описания ещё не создан (t1911) — заготовка с кодами выхода. Запустится он только после «да» человека.
    const sf = cfg.script && cfg.script.file;
    if (sf && !/[\\/]/.test(sf)) {
      const sp = store.scriptPath(item, sf);
      const tpl = scriptTemplate(/** @type {Record<string, string>} */ (store.SCRIPT_EXT)[path.extname(sp).toLowerCase()] || '');
      if (tpl && !fs.existsSync(sp)) try { fs.writeFileSync(sp, tpl); } catch (e) { log(`заготовка скрипта не записана: ${e instanceof Error ? e.message : e}`); }
    }
    // Правка агента (t1915) и мимо окна (t1973): включает только «Включить» на экране «было — стало» — сохранение формы оставляет её выключенной.
    // Пачка, которую здесь не подтверждали (t2141), — тоже: включает экран с ценой.
    const alien = pack && (item.foreign || item.agent === 'foreign');
    const held = (!!item.agent || alien) && !!f.on;
    // Номер занят своей (копия проекта) — setOn переносит папку под новый номер: искать по номеру, а не по старой папке.
    if (!held && !!f.on !== item.on) {
      const moved = store.find(c.dataDir, store.setOn(c.dataDir, item, !!f.on));
      // Папку убрали посреди сохранения: искать нечего.
      if (!moved) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
      item = moved;
    }
    item = /** @type {store.Item} */ (itemOf(item.dir) || item);
    // Пришедшая с папкой проекта и не включённая здесь: её задачи в Планировщике нет, а номер может быть у своей — schedulePut выключил бы ту (t472).
    const put = item.foreign ? '' : await inQueue(() => schedulePut(item));
    const warn = [put, held ? (alien ? i18n.t('auto.rev.needLookForeign', 'пачка пришла с папкой проекта — сначала посмотрите, что она отправит и сколько стоит') : item.agent === 'outside' ? i18n.t('auto.rev.needLookOutside', 'описание изменили мимо окна — сначала посмотрите «было — стало»') : i18n.t('auto.rev.needLook', 'автоматизацию изменил агент — сначала посмотрите «было — стало»')) : ''].filter(Boolean).join('; ');
    watch();
    changed();
    return { ok: true, dir: item.dir, warn };
  });
  // Правка агентом (t1915, п. 16): «было — стало» и «Посмотреть и включить». Хэш — того, что человек видел; агент поправил её ещё раз — отказ.
  /**
   * Скрипт — готовый скрипт встроенного шаблона (t2111)? Файл с тем же именем, что у шаблона, и побайтно тот же текст — имя шаблона на языке человека, иначе ''.
   * Сравнение здесь, в главном процессе: окно получает только итог. Байты читаются с диска заново и сверяются с текстом, который покажет экран.
   * @param {any} s ответ store.scriptState
   */
  function tplOf(s) {
    if (!s || s.kind !== 'file' || !s.path) return '';
    let buf;
    try { buf = fs.readFileSync(s.path); } catch { return ''; }
    if (buf.toString('utf8') !== s.text) return '';
    const name = path.basename(s.path).toLowerCase();
    const t = templates.ALL.find((x) => x.script && x.script.file.toLowerCase() === name && buf.equals(Buffer.from(x.script.text, 'utf8')));
    return t ? i18n.t(`auto.tmpl.${t.id}.name`, t.name) : '';
  }
  handle('auto:review', (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const rv = store.review(c.dataDir, i);
    if (!rv) return { error: i18n.t('auto.rev.none', 'агент эту автоматизацию не менял — смотреть нечего') };
    // Пересказ в четыре строки (t2110) — та же функция, что у kermach auto (cli.summaryLines): один источник текста.
    // Язык — i18n.t на каждый запрос: человек мог сменить язык, пока окно открыто.
    const cfg = i.cfg;
    const sum = cfg ? require('./cli').summaryLines(i18n.t, cfg, i.task || '', { project: i.project, on: false, id: i.id }) : [];
    // Платная (t2110): не скрипт без модели и не codex — цена за прогон и в месяц видна у кнопки.
    const paid = !!cfg && !(cfg.script && !cfg.script.agent) && cfg.agent !== 'codex';
    // Скрипт на момент показа (t2110): «Разрешить и включить» шлёт этот хэш в auto:script-ok — сменился файл, пока человек читал, — отказ.
    const s = cfg && cfg.script ? store.scriptState(c.dataDir, i) : null;
    const script = s ? { kind: s.kind, runner: s.runner, path: s.path, outside: !!s.outside, text: s.text, hash: s.hash, code: s.code, error: s.error, net: s.net, tpl: s.error ? '' : tplOf(s) } : null;
    // Пачка (t2139): за что человек платит — целиком, до «да».
    return { ...rv, sum, paid, script, batch: cfg && /** @type {any} */ (cfg).batch ? batchFull(i) : null };
  });
  handle('auto:review-ok', async (dir, hash) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    { const no = batchNoLimit(i); if (no) return { error: no }; }
    const nid = store.approveReview(c.dataDir, i, String(hash || ''));
    log(`${i.id}: правка агента просмотрена человеком и включена, хэш ${String(hash).slice(0, 12)}`);
    // Номер был занят своей (копия проекта, t2141) — папка переехала под новый.
    const moved = store.find(c.dataDir, nid);
    const now = (moved && itemOf(moved.dir)) || itemOf(i.dir) || i;
    const warn = await inQueue(() => schedulePut(now));
    watch();
    changed();
    return { ok: true, dir: now.dir, warn };
  });
  // Готовые шаблоны (t1913, п. 17): список на языке человека и создание одной кнопкой. Автоматизация из шаблона создаётся выключенной:
  // включает человек, когда посмотрел задание и права. Задачи в Планировщике у неё нет, пока её не включат (auto:toggle ставит её сам).
  // Все группы (t1914): шесть «для всех» и WordPress; группу выбирает переключатель на экране шаблонов.
  handle('auto:templates', () => templates.list(i18n.t, '*'));
  handle('auto:from-template', (id, project) => {
    const x = templates.byId(String(id || ''));
    if (!x) return { error: i18n.t('auto.tmpl.unknown', 'шаблон не найден') };
    const proj = project ? String(project) : '';
    if (x.project && !proj) return { error: i18n.t('auto.tmpl.needProject', 'этому шаблону нужна папка проекта: выберите проект') };
    if (proj && !projectsOf(c.dataDir).some((p) => path.resolve(p.path).toLowerCase() === path.resolve(proj).toLowerCase())) return { error: i18n.t('auto.tmpl.noProject', 'проект не найден в списке проектов') };
    const one = templates.list(i18n.t).find((t) => t.id === x.id);
    /** @type {any} */
    const cfg = JSON.parse(JSON.stringify(x.cfg));
    cfg.name = one ? one.name : x.name;
    // Повтор с датой отсчёта (каждые N часов, один раз) — от сегодняшнего дня.
    if (cfg.repeat && (cfg.repeat.kind === 'hours' || cfg.repeat.kind === 'once') && !cfg.repeat.date) { const d = new Date(); cfg.repeat.date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    const nid = store.create(c.dataDir, { project: proj, cfg, task: one ? one.task : x.task, on: false });
    const item = store.find(c.dataDir, nid);
    if (!item) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    if (x.script) { const sp = store.scriptPath(item, x.script.file); if (!fs.existsSync(sp)) fs.writeFileSync(sp, x.script.text); }
    watch();
    changed();
    return { ok: true, dir: item.dir };
  });
  handle('auto:toggle', async (dir, on) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    if (on) { const no = batchNoLimit(i); if (no) return { error: no }; }
    const id = store.setOn(c.dataDir, i, !!on);
    const now = store.find(c.dataDir, id);
    // Описание убрали между поиском и записью (t1202): без этой проверки окно получало бы TypeError про null.
    if (!now) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const warn = await inQueue(() => schedulePut(/** @type {store.Item} */ (itemOf(now.dir)) || now));
    watch();
    changed();
    return { ok: true, dir: now.dir, warn };
  });
  handle('auto:delete', async (dir) => {
    const i = itemOf(dir);
    if (!i) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    if (!i.foreign) {
      let r = await inQueue(() => schedule.drop(i.id, run));
      if (r.code !== 0) { const o = await inQueue(() => schedule.drop(i.id, run, schedule.OLD_FOLDER)); if (o.code === 0) r = o; } // не перенесённая ещё задача (t1305)
      if (r.code !== 0) log(`задача ${i.id} не удалена из Планировщика: код ${r.code}, ${r.out}`);
    }
    store.remove(c.dataDir, i);
    changed();
    return { ok: true };
  });
  handle('auto:login', (project, url) => {
    const b = require('./browser');
    const proj = String(project || '');
    if (proj && !projectsOf(c.dataDir).some((p) => path.resolve(p.path).toLowerCase() === path.resolve(proj).toLowerCase())) return { error: i18n.t('auto.err.loginProject', 'проект не найден в списке проектов') };
    if (!b.goodUrl(url)) return { error: i18n.t('auto.err.loginUrl', 'нужен полный адрес http:// или https:// без пробелов') };
    const h = b.holder(c.dataDir);
    if (h) return { error: i18n.t('auto.err.loginBusy', 'браузер автоматизаций сейчас занят ({what}) — попробуйте, когда он освободится', { what: String(h.what || '') }) };
    loginNow(proj, String(url));
    return { ok: true };
  });
  handle('auto:run-now', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    if (i.error) return { error: i.error };
    if (await store.runningAsync(c.dataDir, i.id)) return { error: 'прогон уже идёт' };
    runNow(i.id);
    return { ok: true };
  });
  // «Стоп» (t1903, п. 14): просьба прогону — файл stop в папке прогона; прогон гасит claude деревом и пишет «остановлен вами».
  // Прогон сам не вышел за STOP_WAIT_MS (повис) — гасим деревом его процесс и пишем итог за него.
  handle('auto:stop', async (dir) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    // Сверка номера без кэша (t1940, d636): прогон мог умереть, не сняв замок, а его номер Windows отдала другой программе.
    // PowerShell — в фоне (t2043): главный поток его не ждёт.
    const ls = await store.lockStateAsync(c.dataDir, i.id, true);
    const now = ls && ls.run;
    if (!ls || !now || !/^[\d_-]+$/.test(now.stamp)) return { error: 'прогон не идёт' };
    const out = path.join(store.runsOf(c.dataDir, i.id), now.stamp);
    // Прогон на ключе погашен окном (t1947, находка 2 ревью t1931): его резерв денег — строкой без цены в журнале «Кредитов», в лимит — по бюджету.
    // Прогон успел записать свою строку — резерва уже нет, settle ничего не пишет. Ответ — поле итога costEstimate или {}.
    const settleHold = (/** @type {string} */ kind) => {
      try {
        const e = spend.settle(c.dataDir, i.id, now.stamp, kind, 300);
        if (e === null) return {};
        log(`прогон ${i.id} ${now.stamp}: резерв $${e} записан в журнал расхода строкой без цены`);
        return { costEstimate: e };
      } catch (err) { log(`прогон ${i.id} ${now.stamp}: резерв денег не закрыт: ${err instanceof Error ? err.message : err}`); return {}; }
    };
    /** Номер не наш или не опознан: процесс не гасим, прогон умер — задание по имени гасим как раньше, итог «сбой» с причиной, замок снят. @param {'no'|'unknown'} st */
    const orphan = (st) => {
      const say = require('./lang').sayer(c.dataDir);
      const error = st === 'no'
        ? say('auto.why.pidReused', 'прогон оборвался, не сняв замок: его номер процесса {pid} теперь у другой программы — её не гашу', { pid: now.pid })
        : say('auto.why.pidUnknown', 'прогон считаю оборвавшимся: Windows не сказала, когда запущен процесс {pid}, — не гашу его, это может быть другая программа', { pid: now.pid });
      log(`прогон ${i.id} ${now.stamp}: «Стоп» — процесс ${now.pid} не опознан как прогон (${st}), не гашу; замок снят, итог «сбой»`);
      killJob(jobName(i.id, now.stamp), (why) => {
        if (why) log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why})`);
        const res = path.join(out, 'итог.json');
        try { fs.mkdirSync(out, { recursive: true }); } catch {}
        const est = settleHold('error');
        if (!fs.existsSync(res)) try { store.writeAtomic(res, JSON.stringify({ stamp: now.stamp, start: now.start, end: new Date().toISOString(), exit: 1, status: 'error', error, costUnknown: true, ...est }, null, 2)); } catch {}
        try { fs.unlinkSync(path.join(store.runsOf(c.dataDir, i.id), 'running.json')); } catch {}
        changed();
      });
    };
    if (ls.state !== 'yes') { orphan(ls.state); return { ok: true }; }
    fs.writeFileSync(path.join(out, STOP_FILE), new Date().toISOString());
    log(`прогон ${i.id} ${now.stamp}: «Стоп», pid ${now.pid}`);
    setTimeout(async () => {
      const still = await store.runningAsync(c.dataDir, i.id);
      if (!still || still.pid !== now.pid || still.stamp !== now.stamp) return;
      log(`прогон ${i.id} ${now.stamp} не вышел за ${STOP_WAIT_MS / 1000} с после «Стоп» — гашу деревом, pid ${now.pid}`);
      // Сначала задание процессов прогона (t1935, d873): в нём и внук с detached, чей родитель уже вышел, — taskkill /T его не видит.
      // Задания нет (прогон не смог его создать) — прежний путь: деревом по pid прогона.
      const written = () => {
        const res = path.join(out, 'итог.json');
        // Ответ, как у обычного «Стопа» (d874): сделанное по ходу и строка «остановлен вами».
        const ans = path.join(out, 'ответ.md');
        if (!fs.existsSync(ans)) try {
          let live = ''; try { live = fs.readFileSync(path.join(out, LIVE_FILE), 'utf8'); } catch {}
          fs.writeFileSync(ans, `${live}\n\n— ${require('./lang').sayer(c.dataDir)('auto.ans.cancelled', 'остановлен вами')}\n`);
        } catch (e) { log(`прогон ${i.id} ${now.stamp}: ответ.md не записан: ${e instanceof Error ? e.message : e}`); }
        const est = settleHold('interrupted');
        if (!fs.existsSync(res)) try { store.writeAtomic(res, JSON.stringify({ stamp: now.stamp, start: now.start, end: new Date().toISOString(), exit: 1, status: 'cancelled', costUnknown: true, ...est }, null, 2)); } catch {}
        try { fs.unlinkSync(path.join(store.runsOf(c.dataDir, i.id), 'running.json')); } catch {}
        changed();
      };
      killJob(jobName(i.id, now.stamp), async (why) => {
        if (!why) { log(`прогон ${i.id} ${now.stamp}: задание процессов погашено`); written(); return; }
        // Перед гашением по номеру — снова сверка без кэша (t1940): за 15 с прогон мог умереть и отдать номер.
        const again = await store.lockStateAsync(c.dataDir, i.id, true);
        if (!again || again.run.pid !== now.pid || again.run.stamp !== now.stamp) { log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why}), процесс уже вышел`); written(); return; }
        if (again.state !== 'yes') { log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why})`); orphan(again.state); return; }
        log(`прогон ${i.id} ${now.stamp}: задание процессов не погашено (${why}) — гашу деревом, pid ${now.pid}`);
        execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(now.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, written);
      });
    }, STOP_WAIT_MS);
    return { ok: true };
  });
  // «Продолжить» (t1904, ФУНКЦИИ-автоматизации.md п. 13): разговор прогона — вкладкой Claude в окне проекта, права обычной вкладки,
  // но всегда с подтверждениями (ask): в разговоре может быть текст с чужих сайтов с подброшенными командами.
  // Общая (t1937, d867): окно — проект, из которого открыли окно автоматизаций (filter), папка вкладки — рабочая папка прогона в данных программы
  // (openAutoContinue — единственное исключение checkExtra, сверка настоящего пути). Окно открыли из «Проектов» — проекта нет: отказ с подсказкой.
  handle('auto:continue', async (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign || !/^[\d_-]+$/.test(String(stamp))) return { error: 'нет прогона' };
    // Папка окна — через dir-alive (t1300): мёртвый сетевой путь не держит главный процесс. Проектная идёт как раньше, без этой проверки.
    const at = i.project || filter;
    if (!i.project && (!filter || !require('../../main/dir-alive').ok(filter))) return { error: i18n.t('auto.resumeNoWindow', 'Откройте «Автоматизации» из окна проекта: разговор общей автоматизации продолжится во вкладке этого окна') };
    if ((await store.runningAsync(c.dataDir, i.id))?.stamp === String(stamp)) return { error: 'прогон ещё идёт' };
    const { result } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    const session = result && typeof result.session === 'string' ? result.session : '';
    if (!session) return { error: 'у прогона нет разговора claude' };
    const projects = require('../../main/projects');
    const data = projects.load(c.dataDir, { log });
    const p = projects.remember(c.dataDir, data, at);
    /** @type {any} */
    const cc = c;
    if (typeof cc.openProject === 'function') cc.openProject(p); else require('../../main/project-window').open(cc, p);
    const title = `${String(i.cfg && i.cfg.name || i.id).slice(0, 40)} · ${String(stamp)}`.slice(0, 64); // номер прогона целиком (d877): 40 + 3 + 20 знаков влезают в 64
    const terms = require('../../main/terminals');
    const work = i.project ? '' : store.workOf(c.dataDir, i.id);
    const r = i.project ? await terms.openFromPlugin(p, { kind: 'claude', resume: session, ask: true, title, focus: false }, { core: true })
      : await terms.openAutoContinue(p, { dir: work, resume: session, title });
    if ('error' in r) { log(`«Продолжить» ${i.id} ${stamp}: ${r.error}`); return { error: r.error }; }
    require('../../main/project-window').showTab(p.id, r.session.sid);
    log(`«Продолжить» ${i.id} ${stamp}: разговор ${session} во вкладке ${r.session.sid} ${i.project ? `проекта ${p.path}` : `окна проекта ${p.path}, папка ${work}`}, с подтверждениями`);
    return { ok: true };
  });
  // «Новая» — одно поле (t2115, слова Ростислава 22.11: «окно создать новую автоматизацию это просто поле ввода промпта для модели»).
  // Текст человека уходит вкладке claude вместе с инструкцией kermach auto guide — тем же текстом, что печатает команда (cli.GUIDE и ключ auto.cli.guide).
  // Путь — как «Продолжить» (t1904, t1937): проектная — окно этого проекта; общая — окно проекта, из которого открыли «Автоматизации» (filter), иначе отказ строкой.
  // Вкладка — terminals.openAgentTask, как агенты копий (git/multi): длинное задание ляжет файлом .kermach\prompts\agent-*.md.
  handle('auto:compose', async (text, project) => {
    const words = String(text || '').trim();
    if (!words) return { error: i18n.t('auto.compose.empty', 'Напишите, что должна делать автоматизация и когда') };
    if (words.length > 4000) return { error: i18n.t('auto.compose.long', 'Слишком длинно: до 4000 знаков. Подробности агент спросит сам') };
    const want = String(project || '');
    const key = (/** @type {string} */ x) => path.resolve(x).toLowerCase();
    const hit = want ? projectsOf(c.dataDir).find((p) => key(p.path) === key(want)) : null;
    if (want && !hit) return { error: i18n.t('auto.compose.noProject', 'Этого проекта нет в списке программы') };
    const own = hit ? hit.path : '';
    const dirAlive = require('../../main/dir-alive');
    const at = own || filter;
    if (!own && (!filter || !dirAlive.ok(filter))) return { error: i18n.t('auto.compose.noWindow', 'Общую автоматизацию агент создаёт во вкладке окна проекта. Откройте «Автоматизации» из окна любого проекта или выберите проект в поле «Где работает»') };
    const say = store.sayOf(c.dataDir);
    const where = own
      ? i18n.t('auto.compose.taskProject', 'Автоматизация — для этого проекта: {path}.', { path: own })
      : i18n.t('auto.compose.taskShared', 'Автоматизация общая, не для проекта: создавай её с флагом --shared. Исключение — пачка (--batch): общей она не бывает, потому что читает файлы одного проекта. Если подходит пачка — не создавай её, объясни это человеку простыми словами и предложи выбрать проект.');
    const task = [
      i18n.t('auto.compose.taskHead', 'Человек просит создать автоматизацию Kermach. Его слова:'),
      `«${words}»`,
      '',
      where,
      i18n.t('auto.compose.taskHow', 'Работай по инструкции ниже — это текст команды kermach auto guide: задай человеку вопросы, перескажи, что создашь, и создай командой kermach auto new.'),
      i18n.t('auto.compose.taskSelf', 'Работу делай сам, субагентов не запускай: ни фоновых, ни обычных. Ход не кончай словом «жду»: закончи вопросом человеку или созданной автоматизацией.'),
      '',
      '---',
      say('auto.cli.guide', require('./cli').GUIDE),
    ].join('\n');
    const projects = require('../../main/projects');
    const data = projects.load(c.dataDir, { log });
    const p = projects.remember(c.dataDir, data, at);
    /** @type {any} */
    const cc = c;
    if (typeof cc.openProject === 'function') cc.openProject(p); else require('../../main/project-window').open(cc, p);
    const r = await require('../../main/terminals').openAgentTask(p, 'claude', task);
    if ('error' in r) { log(`«Создать с агентом»: ${r.error}`); return { error: r.error }; }
    require('../../main/project-window').showTab(p.id, r.session.sid);
    log(`«Создать с агентом»: задание ${task.length} знаков во вкладке ${r.session.sid} окна проекта ${p.path}${own ? '' : ', автоматизация общая'} (${r.how})`);
    return { ok: true, project: p.path };
  });
  // «Открыть итог» пачки (t2139): путь строит главный процесс по записи прогона; файл обязан лежать в .kermach\batch проекта (ссылка наружу — отказ).
  handle('auto:batch-open', async (dir, stamp) => {
    const i = itemOf(dir);
    const none = { error: i18n.t('auto.bt.noFile', 'Файла итога нет: папку пачки удалили или перенесли') };
    if (!i || i.foreign || !i.project || !/^[\d_-]+$/.test(String(stamp))) return none;
    if (!require('../../main/dir-alive').ok(i.project)) return none;
    const { result } = store.readRun(path.join(store.runsOf(c.dataDir, i.id), String(stamp)));
    const pack = result && result.batch && typeof result.batch.pack === 'string' ? result.batch.pack : '';
    if (!pack || /[\\/:]|^\.+$/.test(pack)) return none;
    const base = path.join(i.project, require('../credits/batch').DIR);
    const file = path.join(base, pack, 'итог.md');
    try {
      if (!fs.statSync(file).isFile()) return none;
      const rel = path.relative(fs.realpathSync(i.project), fs.realpathSync(file));
      if (path.isAbsolute(rel) || rel !== path.relative(i.project, file)) return none;
    } catch { return none; }
    const bad = await shell.openPath(file);
    // Нет программы для .md — открывается папка пачки.
    if (bad) await shell.openPath(path.dirname(file));
    return { ok: true, path: file };
  });
  handle('auto:folder', (dir, stamp) => {
    const i = itemOf(dir);
    if (!i || i.foreign) return { error: i18n.t('auto.err.noItem', 'описание не найдено') };
    const d = stamp && /^[\d_-]+$/.test(String(stamp)) ? path.join(store.runsOf(c.dataDir, i.id), String(stamp)) : store.workOf(c.dataDir, i.id);
    fs.mkdirSync(d, { recursive: true });
    shell.openPath(d);
    return { ok: true, path: d };
  });
}

/**
 * Выход программы (t475): остановить поток запуска schtasks — он гасит schtasks с потомками деревом, а выход ждёт этого через settle().
 * Зовёт will-quit в main\main.js до settle(): свой обработчик will-quit здесь встал бы после него, и его остановку никто бы не дождался.
 */
function stop() { if (ex) ex.stop(); require('./events').stop(); }

module.exports = { register, open, summary, command, stop };
