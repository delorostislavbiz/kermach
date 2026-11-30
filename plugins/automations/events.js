// @ts-check
// Запуск автоматизаций по событию (t1916, ФУНКЦИИ-автоматизации.md п. 6). Следит открытая программа (главный процесс): закрыта — событий нет.
// События: commit и merge — новая строка в .git/logs/HEAD проекта (файл читается как файл, git не запускается: он исполняет программы
// из .git/config проекта, карта t1981); tab-done и tab-waiting — событие демона { ev: 'state' } (как sound.js), проект вкладки — из list;
// after — у другой автоматизации появился итог.json прогона, который дошёл до конца (done, error, budget, stopped — по времени).
// Защиты от зацикливания (п. 6, решено 14.11):
// 1. Свои коммиты автоматизации — не событие: строка журнала с меткой kermach-auto (GIT_REFLOG_ACTION прогона, run.js) или со временем
//    внутри прогона любой автоматизации этого проекта или общей (плюс OWN_GRACE_MS после конца) не считается ни для одной автоматизации:
//    иначе коммит A запускал бы B, коммит B — снова A.
// 2. Не чаще perHour запусков по событию в час (по умолчанию 6) — файл events-hour.json в папке прогонов, переживает перезапуск программы.
// 3. Круг цепочки не сохраняется (store.chainLoop); если круг всё же собран мимо окна — след цепочки: автоматизация, уже бывшая в цепочке, не стартует.
// Запуск — тот же процесс прогона, что у кнопки и Планировщика (--automation id) плюс --event: все проверки прогона (выключена, правка агентом
// и мимо окна, скрипт, права, красные команды, месячный лимит) остаются в run.js.
// Первый круг слежения только запоминает: старые строки журнала и старые итоги ничего не запускают.
// События «Роадмапа» (t1917, п. 7) — только у проекта, где есть папка доски и её слушает хоть одна автоматизация (этого проекта или общая):
// card-done, phase-cards-done, phase-accepted, board-note — сравнение доски с прошлым чтением (board.watch, затем prime и read, как окно «Роадмапа»);
// card-waiting — карта в «ждёт ответа» дольше events.waitHours (с какого момента ждёт — файл board-wait.json, переживает перезапуск);
// card-error — новое положение «одна ошибка по кругу» (err:…) в мешке «Роадмапа» или вкладка запуска карты встала с ошибкой (хук StopFailure); одно событие на запуск карты.
// Защита 1 и для доски: правка карты, фазы или записи во время прогона автоматизации этого проекта или общей (по времени файла) — не событие.
// Итог прогона заметкой (t1919, run.js boardNote) — шапка agent: kermach-auto <номер> — не событие board-note и без времени файла.
// Слежение за папкой (t1918, п. 8) — событие folder у автоматизации с events.folder: файлы папки (без вложенных папок) под маской, новые или изменённые.
// Пачкой (по умолчанию): файлы перестали появляться и меняться FOLDER_QUIET_MS — один прогон со списком всех. По одному (each): прогон на файл,
// следующий — когда кончится предыдущий. Файл, открытый на запись (EBUSY), и недописанный (.crdownload, .part…) ждут. Прогон идёт или лимит
// в час исчерпан — файлы ждут в очереди, а не теряются. Свои записи: файл со временем внутри прогона автоматизации, которая может писать
// в эту папку (ownFile), — не событие. Список файлов — файлом в папке прогонов (--files), run.js отдаёт его в задание, итог.json и скрипту.
const fs = require('fs');
const path = require('path');
const store = require('./store');

/** Тишина после «закончил», прежде чем считать ход законченным: done приходит несколько раз (заголовок, хук Stop). */
const PAUSE_MS = 5000;
/** Как часто смотреть журналы git и итоги прогонов. */
const POLL_MS = 2000;
/** Коммит в течение этого времени после конца прогона — ещё прогона (запись журнала и конец процесса расходятся). */
const OWN_GRACE_MS = 10000;
/** Запуск отдан, а замка прогона ещё нет — столько считать, что прогон идёт: второе событие подряд не даёт второго процесса. */
const START_MS = 20000;
const HOUR_MS = 3600000;
/** Сколько нового журнала HEAD читать за раз: остальное — старые строки, их пропускаем. */
const READ_MAX = 256 * 1024;
/** Итоги, после которых цепочка идёт дальше: прогон дошёл до конца. Отказ, пропуск и «остановлен вами» — нет. */
const FINISHED = new Set(['done', 'error', 'budget', 'stopped']);
/** Откуда должно прийти состояние вкладки, чтобы считаться (как в sound.js): сам агент, а не догадка по заголовку. */
const LOUD_BY = new Set(['hook', 'osc9']);
const HOUR_FILE = 'events-hour.json';
const MARK = 'kermach-auto';
/** С какого момента карты ждут ответа и кого уже запустили (t1917): файл в папке общих автоматизаций. */
const WAIT_FILE = 'board-wait.json';
/** Как часто пересматривать, какие доски слушают автоматизации: список автоматизаций читает файлы. */
const LISTEN_MS = 10000;
/** Опрос папки доски: раз в секунду список файлов и 50 файлов по кругу (board.watch). Доска в 3000 карт — правка видна за минуту. */
const BOARD_POLL = { poll: 1000, slice: 50, delay: 500, maxWait: 2000, fast: 300 };
const BOARD_EVENTS = new Set(store.BOARD_EVENTS);
/** card-error по карте, чей запуск неизвестен, — не чаще раза в это время (errOnce). */
const ERR_SAME_MS = 30 * 60000;
/** Слежение за папкой (t1918, п. 8, решено 14.11): пачка уходит, когда файлы перестали появляться и меняться столько времени; по одному — файл не менялся столько. */
const FOLDER_QUIET_MS = 30000;
/** Как часто смотреть папки: список имён и подписи части файлов (lookFolder). */
const FOLDER_POLL_MS = 5000;
/** Больше имён в папке не смотрим: список и маска 10 000 имён — около 20 мс главного потока. */
const FOLDER_FILES_MAX = 10000;
/** Сколько stat и сколько пробных открытий за один взгляд на каждый вид работы: 200 — около 11 и 14 мс (замер t1918). */
const FOLDER_SLICE = 200;
/** Недописанные файлы браузеров и программ: такой файл ещё пишется, под ним появится настоящий — его и ждём. */
const PARTIAL_RE = /(\.(crdownload|part|partial|download|tmp|!ut)$)|(^~\$)|(^\.~lock\.)/i;

/**
 * Вид строки журнала HEAD: 'commit', 'merge' или '' (переход по веткам, сброс, перебазирование — не событие).
 * Метка прогона — 'own'. @param {string} msg сообщение после табуляции
 */
function kindOf(msg) {
  const m = String(msg || '').trim();
  if (m.startsWith(MARK)) return 'own';
  if (/^commit \(merge\)/.test(m) || /^merge\b/.test(m) || /^pull\b.*\b(merge|fast-forward)/i.test(m)) return 'merge';
  if (/^commit(:| \(initial\)| \(amend\))/.test(m)) return 'commit';
  return '';
}

/**
 * Строка журнала HEAD: «старый новый имя <почта> секунды пояс<TAB>сообщение». null — не строка журнала.
 * @param {string} line @returns {{ from: string, to: string, at: number, msg: string } | null}
 */
function parseLine(line) {
  const tab = line.indexOf('\t');
  const head = tab >= 0 ? line.slice(0, tab) : line;
  const m = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) .*> (\d+) [+-]\d{4}$/.exec(head);
  if (!m) return null;
  return { from: m[1], to: m[2], at: Number(m[3]) * 1000, msg: tab >= 0 ? line.slice(tab + 1) : '' };
}

/**
 * Файл журнала HEAD проекта. .git — папка или файл «gitdir: путь» (копия проекта, рабочее дерево). Нет — ''.
 * @param {string} project
 */
function headLog(project) {
  const dot = path.join(project, '.git');
  let st;
  try { st = fs.statSync(dot); } catch { return ''; }
  if (st.isDirectory()) return path.join(dot, 'logs', 'HEAD');
  try {
    if (st.size > 4096) return '';
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dot, 'utf8'));
    return m ? path.join(path.resolve(project, m[1]), 'logs', 'HEAD') : '';
  } catch { return ''; }
}

/** Проекты из списка программы (как app.js projectsOf). @param {string} dataDir @returns {string[]} */
function projectsOf(dataDir) {
  try {
    const file = path.join(dataDir, 'projects.json');
    if (fs.statSync(file).size > 8 * 1024 * 1024) return [];
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d.projects) ? d.projects.map((/** @type {any} */ p) => String(p.path)).filter(Boolean) : [];
  } catch { return []; }
}

const same = (/** @type {string} */ a, /** @type {string} */ b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Живой ли процесс. @param {number} pid */
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/** Замок прогона без сверки времени процесса (она стоит PowerShell): { start, stamp } или null. @param {string} dataDir @param {string} id */
function lockOf(dataDir, id) {
  try {
    const r = store.readJson(path.join(store.runsOf(dataDir, id), 'running.json'));
    return r && Number.isInteger(r.pid) && alive(r.pid) ? { start: Date.parse(String(r.start || '')) || 0, stamp: String(r.stamp || '') } : null;
  } catch { return null; }
}

/**
 * Лимит в час (защита 2): запуски по событию за последний час из файла в папке прогонов. Ответ — можно ли ещё один; можно — время записано.
 * @param {string} dataDir @param {string} id @param {number} perHour @param {number} now
 */
function takeHour(dataDir, id, perHour, now) {
  const file = path.join(store.runsOf(dataDir, id), HOUR_FILE);
  /** @type {number[]} */
  let at = [];
  try { const d = store.readJson(file); if (d && Array.isArray(d.at)) at = d.at.map((/** @type {any} */ x) => Date.parse(String(x))).filter((/** @type {number} */ t) => t > now - HOUR_MS && t <= now + 60000); } catch {}
  if (at.length >= perHour) return { ok: false, count: at.length };
  at.push(now);
  store.writeAtomic(file, JSON.stringify({ at: at.map((t) => new Date(t).toISOString()) }, null, 2));
  return { ok: true, count: at.length };
}

/**
 * Запуск прогона по событию: тот же процесс, что у кнопки «Запустить» (app.js command), плюс --event, --chain и --detail.
 * @param {string} id @param {import('./run').Trigger} tr @param {(m: string) => void} log
 */
function spawnRun(id, tr, log) {
  const { exe, args } = require('./app').command();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const extra = require('./run').eventArgs(tr);
  const p = require('child_process').spawn(exe, [...args, '--automation', id, ...extra], { detached: true, windowsHide: true, stdio: 'ignore', env });
  p.on('error', (e) => log(`прогон ${id} не запущен: ${e.message}`));
  p.unref();
  return p.pid;
}

/**
 * Окно событий: одно на процесс. c.launch, c.now, c.projects, c.pollMs, c.pauseMs, c.board, c.bag, c.boardPoll, c.folderQuietMs, c.folderPollMs — для проб.
 * @param {{ dataDir: string, log: (m: string) => void, launch?: (id: string, tr: import('./run').Trigger) => void, now?: () => number,
 *   projects?: () => string[], pollMs?: number, pauseMs?: number, pluginOn?: () => boolean, board?: any, bag?: () => any, boardPoll?: Record<string, number>,
 *   folderQuietMs?: number, folderPollMs?: number }} c
 */
function createHub(c) {
  const now = c.now || (() => Date.now());
  const board = c.board || require('../roadmap/board');
  /**
   * Мешок «Роадмапа» в настройках программы: вставшие карты (stalls) и запуски карт (runs). pluginSettingsOf, а не get():
   * get() копирует все настройки (мешок «Роадмапа» до 2 МБ), а здесь чтение на каждом круге слежения.
   */
  const bag = c.bag || (() => { try { return require('../../main/settings').pluginSettingsOf('roadmap') || {}; } catch { return {}; } });
  const projects = c.projects || (() => projectsOf(c.dataDir));
  const log = (/** @type {string} */ m) => c.log(`события автоматизаций: ${m}`);
  const launch = c.launch || ((/** @type {string} */ id, /** @type {import('./run').Trigger} */ tr) => { const pid = spawnRun(id, tr, log); log(`${id}: прогон по событию ${tr.kind} запущен, pid ${pid}`); });
  /** Журнал HEAD по проекту: файл и сколько байт уже прочитано. @type {Map<string, { file: string, size: number }>} */
  const heads = new Map();
  /** Последний учтённый прогон по автоматизации. @type {Map<string, string>} */
  const lasts = new Map();
  /** Когда отдан запуск по событию — до появления замка. @type {Map<string, number>} */
  const started = new Map();

  /** Свои автоматизации, которые слушают события. */
  // Полное чтение (realpath и файлы каждого описания) — только когда сменился дешёвый отпечаток (t2095): иначе круг слежения
  // раз в 10 с держал главный поток 110–130 мс на 49 описаниях. Объекты общие между вызовами — их не менять.
  let cache = { stamp: '', all: /** @type {import('./store').Item[]} */ ([]) };
  const items = () => {
    const ps = projects();
    const stamp = store.listStamp(c.dataDir, ps);
    if (stamp !== cache.stamp) cache = { stamp, all: store.list(c.dataDir, ps).filter((i) => !i.foreign && !i.error && i.cfg) };
    return cache.all;
  };

  /**
   * Время внутри прогона автоматизации этого проекта или общей (защита 1): чей прогон или ''. Для коммитов и правок доски.
   * early — допуск до начала прогона, мс: у строки журнала git время до секунды (2000), у файла доски — точное, и агент прогона
   * правит доску только после его начала (0, t1917): иначе правка человека за миг до старта чужого прогона терялась.
   * @param {string} project @param {number} at @param {import('./store').Item[]} all @param {number} [early]
   */
  const ownAt = (project, at, all, early = 2000) => {
    for (const i of all) {
      if (i.project && !same(i.project, project)) continue;
      const lk = lockOf(c.dataDir, i.id);
      if (lk && at >= lk.start - early) return `идёт прогон ${i.id}`;
      for (const r of store.runs(c.dataDir, i.id, 3)) {
        const a = Date.parse(String(r.start || ''));
        const b = Date.parse(String(r.end || ''));
        if (a && b && at >= a - early && at <= b + OWN_GRACE_MS) return `во время прогона ${i.id} ${r.stamp}`;
      }
    }
    return '';
  };

  /**
   * Коммит прогона (защита 1): метка в сообщении или время строки внутри прогона автоматизации этого проекта или общей.
   * @param {string} project @param {{ at: number, msg: string }} e @param {import('./store').Item[]} all
   */
  const ownCommit = (project, e, all) => (kindOf(e.msg) === 'own' ? 'метка kermach-auto' : ownAt(project, e.at, all));

  const nameOf = (/** @type {import('./store').Item} */ i) => `${i.id} «${(i.cfg && i.cfg.name) || i.id}»`;

  /**
   * Можно ли запустить автоматизацию по событию сейчас: включена, прогон не идёт, лимит в час не исчерпан (тогда время запуска записано).
   * Ответ: { ok, count, per } или { ok: false, why: off | busy | limit | error, text } — text для журнала.
   * @param {import('./store').Item} i @param {string} kind
   */
  const gate = (i, kind) => {
    const e = /** @type {any} */ (i.cfg).events || {};
    // Выключенная, правленная агентом или мимо окна — не запускаем (прогон отказал бы и сам: run.js).
    if (!i.on) return { ok: false, why: 'off', text: `${kind} — выключена${i.agent ? ` (${i.agent === 'outside' ? 'изменена мимо окна' : 'правка агента'})` : ''}, не запускаю`, count: 0, per: 0 };
    const t = now();
    const st = started.get(i.id) || 0;
    if (lockOf(c.dataDir, i.id) || t - st < START_MS) return { ok: false, why: 'busy', text: `${kind} — прогон уже идёт, событие пропущено`, count: 0, per: 0 };
    const per = Number.isInteger(e.perHour) ? e.perHour : store.PER_HOUR;
    let h;
    try { h = takeHour(c.dataDir, i.id, per, t); } catch (err) { return { ok: false, why: 'error', text: `счёт запусков в час не записан (${err instanceof Error ? err.message : err}) — не запускаю`, count: 0, per }; }
    if (!h.ok) return { ok: false, why: 'limit', text: `${kind} — уже ${h.count} запусков по событию за час, предел ${per}: не запускаю`, count: h.count, per };
    started.set(i.id, t);
    return { ok: true, why: '', text: '', count: h.count, per };
  };

  /**
   * Событие: кому оно и можно ли запускать. ev.project — проект события (git, вкладка); ev.from и ev.chain — у цепочки.
   * Ответ — что вышло у каждой подходящей автоматизации: why '' — запущена, иначе off | busy | limit | error | loop | launch.
   * opts.quiet(id, why) — true: отказ gate в журнал не писать (повтор того же отказа на следующем круге, pollWait).
   * @param {{ kind: string, project?: string, from?: string, chain?: string[], detail: string }} ev
   * @param {import('./store').Item[]} [all]
   * @param {{ quiet?: (id: string, why: string) => boolean }} [opts]
   * @returns {{ id: string, why: string }[]}
   */
  const dispatch = (ev, all = items(), opts = {}) => {
    /** @type {{ id: string, why: string }[]} */
    const res = [];
    const chain = ev.chain || [];
    for (const i of all) {
      const e = /** @type {any} */ (i.cfg).events;
      if (!e) continue;
      const hit = ev.kind === 'after'
        ? Array.isArray(e.after) && e.after.includes(ev.from)
        : Array.isArray(e.on) && e.on.includes(ev.kind) && (!i.project || same(i.project, ev.project || ''));
      if (!hit) continue;
      const name = nameOf(i);
      // Защита 3 во время работы: эта автоматизация уже была в цепочке — круг.
      if (i.on && ev.kind === 'after' && (chain.includes(i.id) || ev.from === i.id)) { log(`${name}: после ${ev.from} — уже была в цепочке ${chain.join(' → ')}, круг, не запускаю`); res.push({ id: i.id, why: 'loop' }); continue; }
      const g = gate(i, ev.kind);
      if (!g.ok) { if (!(opts.quiet && opts.quiet(i.id, g.why))) log(`${name}: ${g.text}`); res.push({ id: i.id, why: g.why }); continue; }
      log(`${name}: запуск по событию ${ev.kind}${ev.project ? ` в ${ev.project}` : ''}${ev.from ? ` после ${ev.from}` : ''} (${g.count}-й за час из ${g.per})`);
      try { launch(i.id, { kind: ev.kind, chain: ev.kind === 'after' ? [...chain, /** @type {string} */ (ev.from)] : [], detail: String(ev.detail || '').slice(0, 300) }); res.push({ id: i.id, why: '' }); }
      catch (err) { log(`${name}: прогон не запущен: ${err instanceof Error ? err.message : err}`); res.push({ id: i.id, why: 'launch' }); }
    }
    return res;
  };

  /** Новые строки журналов HEAD проектов. Первый взгляд на файл — только запомнить размер. */
  const pollGit = () => {
    /** @type {{ kind: string, project: string, detail: string, at: number, msg: string }[]} */
    const evs = [];
    const seen = new Set();
    for (const p of projects()) {
      const key = path.resolve(p).toLowerCase();
      seen.add(key);
      const file = headLog(p);
      let size = -1;
      try { size = file ? fs.statSync(file).size : -1; } catch {}
      const was = heads.get(key);
      if (!was || was.file !== file || size < 0) { heads.set(key, { file, size: Math.max(size, 0) }); continue; }
      if (size < was.size) { heads.set(key, { file, size }); continue; } // файл короче — переписан, запомнить заново
      if (size === was.size) continue;
      const from = Math.max(was.size, size - READ_MAX);
      const buf = Buffer.alloc(size - from);
      let fd = -1;
      try { fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, buf.length, from); } catch { continue; } finally { if (fd >= 0) try { fs.closeSync(fd); } catch {} }
      const text = buf.toString('utf8');
      // Строка дописана не до конца — до последнего перевода строки, остальное в следующий раз.
      const end = text.lastIndexOf('\n');
      if (end < 0) continue;
      heads.set(key, { file, size: from + Buffer.byteLength(text.slice(0, end + 1)) });
      for (const line of text.slice(0, end).split('\n')) {
        const e = parseLine(line.replace(/\r$/, ''));
        if (!e) continue;
        const k = kindOf(e.msg);
        if (k) evs.push({ kind: k, project: p, detail: e.msg.slice(0, 200), at: e.at, msg: e.msg });
      }
    }
    for (const k of [...heads.keys()]) if (!seen.has(k)) heads.delete(k);
    if (!evs.length) return;
    const all = items();
    for (const e of evs) {
      const own = ownCommit(e.project, e, all);
      if (own) { log(`${e.kind} в ${e.project} — коммит автоматизации (${own}), не событие: «${e.detail}»`); continue; }
      dispatch({ kind: e.kind, project: e.project, detail: e.detail }, all);
    }
  };

  /** Новые итоги прогонов: цепочка. Первый взгляд — запомнить последний прогон. */
  const pollChain = () => {
    const ids = new Set();
    const reg = store.registry(c.dataDir);
    for (const id of Object.keys(reg)) if (store.ID_RE.test(id)) ids.add(id);
    try { for (const d of fs.readdirSync(store.commonRoot(c.dataDir))) if (store.ID_RE.test(d)) ids.add(d); } catch {}
    /** @type {{ kind: string, from: string, chain: string[], detail: string }[]} */
    const evs = [];
    for (const id of ids) {
      const newest = store.runDirs(c.dataDir, id)[0] || '';
      if (!lasts.has(id)) { lasts.set(id, newest); continue; }
      if (!newest || newest === lasts.get(id)) continue;
      const res = store.readResult(path.join(store.runsOf(c.dataDir, id), newest));
      // Итога ещё нет — прогон идёт: ждать; замка нет — прогон оборвался, итога не будет.
      if (!res.status) { const lk = lockOf(c.dataDir, id); if (lk && lk.stamp === newest) continue; }
      lasts.set(id, newest);
      if (!FINISHED.has(res.status)) continue;
      const chain = res.trigger && Array.isArray(res.trigger.chain) ? res.trigger.chain.filter((/** @type {any} */ x) => typeof x === 'string' && store.ID_RE.test(x)) : [];
      evs.push({ kind: 'after', from: id, chain, detail: `${id} ${newest}: ${res.status}` });
    }
    if (!evs.length) return;
    const all = items();
    for (const e of evs) dispatch(e, all);
  };

  // ——— События «Роадмапа» (t1917) ———
  const active = c.pluginOn || (() => true);
  /** Ключ проекта, как в мешке «Роадмапа» (roadmap/main.js key). @param {string} p */
  const bagKey = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  /** События доски, которые слушает автоматизация. @param {import('./store').Item} i @returns {string[]} */
  const boardKinds = (i) => { const e = i.cfg && /** @type {any} */ (i.cfg).events; return e && Array.isArray(e.on) ? e.on.filter((/** @type {string} */ k) => BOARD_EVENTS.has(k)) : []; };
  /** Слушает ли автоматизация это событие доски этого проекта. @param {import('./store').Item} i @param {string} kind @param {string} project */
  const hears = (i, kind, project) => boardKinds(i).includes(kind) && (!i.project || same(i.project, project));
  /**
   * Доски под слежением: ключ проекта → состояние. snap — прошлое чтение (null — ещё не читали: первое чтение только запоминает).
   * @type {Map<string, { project: string, snap: any, busy: Promise<void> | null, again: boolean, closed: boolean, close: () => void }>}
   */
  const boards = new Map();
  /** Автоматизации, слушающие доску, — последний пересмотр listen() (для проверки срока ожидания; запуск берёт список заново). */
  let hearers = /** @type {import('./store').Item[]} */ ([]);
  let listenAt = 0;
  /** Вставшие с ошибкой карты, уже виденные: ключ проекта → «карта|положение|время». @type {Map<string, Set<string>>} */
  const errSeen = new Map();
  /**
   * Карты, по которым card-error уже отдан: ключ проекта → карта → запуск карты (started из мешка) и время. Одна поломка даёт два сигнала:
   * сначала «одна ошибка по кругу», пока вкладка работает, потом вкладка встаёт с ошибкой. Событие — одно на запуск карты;
   * запуск неизвестен (0) — одно за ERR_SAME_MS.
   * @type {Map<string, Map<string, { run: number, at: number }>>}
   */
  const errFired = new Map();
  /** Отдать card-error по карте id, если по этому её запуску ещё не отдавали. @param {string} k @param {string} id @param {number} run */
  const errOnce = (k, id, run) => {
    const m = errFired.get(k) || new Map();
    errFired.set(k, m);
    const was = m.get(id);
    const t = now();
    if (was && ((run && was.run === run) || (!run && t - was.at < ERR_SAME_MS))) return false;
    m.set(id, { run, at: t });
    return true;
  };
  /** С какого момента карта ждёт ответа и какие автоматизации по этому ожиданию уже запущены: ключ проекта → карта → запись. */
  const waitFile = path.join(store.commonRoot(c.dataDir), WAIT_FILE);
  /** @type {Record<string, Record<string, { since: number, fired: string[], title: string }>>} */
  let waits = {};
  try {
    const d = store.readJson(waitFile);
    if (d && typeof d === 'object') for (const [k, cards] of Object.entries(d)) {
      if (!cards || typeof cards !== 'object') continue;
      for (const [id, r] of Object.entries(/** @type {any} */ (cards))) {
        const since = Date.parse(String(r && r.since));
        if (/^t\d{1,6}$/.test(id) && since) (waits[k] = waits[k] || {})[id] = { since, fired: Array.isArray(r.fired) ? r.fired.filter((/** @type {any} */ x) => typeof x === 'string' && store.ID_RE.test(x)) : [], title: String(r.title || '').slice(0, 200) };
      }
    }
  } catch { waits = {}; }
  const saveWaits = () => {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [k, cards] of Object.entries(waits)) if (Object.keys(cards).length) out[k] = Object.fromEntries(Object.entries(cards).map(([id, r]) => [id, { since: new Date(r.since).toISOString(), fired: r.fired, title: r.title }]));
    try { store.writeAtomic(waitFile, JSON.stringify(out, null, 2)); } catch (e) { log(`ожидание ответа карт не записано: ${e instanceof Error ? e.message : e}`); }
  };

  /** Время правки файла — время события (как время строки журнала git): правка во время прогона — его. @param {string} f */
  const mtime = (f) => { try { return fs.statSync(f).mtimeMs; } catch { return now(); } };
  /** @param {any} d @param {string} f */
  const fileOf = (d, f) => (path.isAbsolute(f) ? f : path.join(d.root, f));
  const draft = (/** @type {any} */ t) => String((t.extra && t.extra.draft) || '').trim().toLowerCase() === 'да';

  /**
   * Сравнить новое чтение доски с прошлым и разослать события. Карта, фаза или запись, чей файл сейчас не читается (пишется), —
   * как в прошлый раз: иначе её закрытие после чтения показалось бы новой картой, а не сменой статуса.
   * @param {string} k @param {{ project: string, snap: any }} b @param {any} d прочитанная доска (board.read)
   */
  const diff = (k, b, d) => {
    if (!d.exists) return;
    const prev = b.snap;
    const bad = new Set(d.errors.map((/** @type {any} */ e) => e.file));
    /** @type {Map<string, { status: string, phase: string, draft: boolean, title: string, file: string }>} */
    const cards = new Map();
    if (prev) for (const [id, v] of prev.cards) if (bad.has(`${id}.md`)) cards.set(id, v);
    for (const t of d.cards) cards.set(t.id, { status: t.status, phase: t.phase, draft: draft(t), title: String(t.title || ''), file: fileOf(d, t.file) });
    /** Карты фазы без черновиков: фаза → карты. @type {Map<string, { status: string, file: string }[]>} */
    const byPhase = new Map();
    for (const t of cards.values()) if (t.phase && !t.draft) { const l = byPhase.get(t.phase); if (l) l.push(t); else byPhase.set(t.phase, [t]); }
    /** @type {Map<string, { status: string, all: boolean, title: string, file: string }>} */
    const phases = new Map();
    if (prev) for (const [id, v] of prev.phases) if (bad.has(`${id}.md`)) phases.set(id, v);
    for (const f of d.phases) {
      const list = byPhase.get(f.id) || [];
      phases.set(f.id, { status: f.status, all: list.length > 0 && list.every((t) => t.status === 'готово'), title: String(f.title || ''), file: fileOf(d, f.file) });
    }
    /** @type {Set<string>} */
    const notes = new Set(prev ? [...prev.notes].filter((id) => bad.has(`${id}.md`)) : []);
    for (const x of d.decisions) notes.add(x.id);
    b.snap = { cards, phases, notes };
    // Ожидание ответа: с первого взгляда на карту в «ждёт ответа»; вышла из него — забыть (новое ожидание — новый отсчёт и новый запуск).
    const w = waits[k] = waits[k] || {};
    let wch = false;
    for (const [id, t] of cards) if (t.status === 'ждёт ответа' && !t.draft && !w[id]) { w[id] = { since: now(), fired: [], title: t.title.slice(0, 200) }; wch = true; }
    for (const id of Object.keys(w)) { const t = cards.get(id); if (!t || t.status !== 'ждёт ответа' || t.draft) { delete w[id]; wch = true; } }
    if (wch) saveWaits();
    if (!prev) return; // первое чтение — только запомнить
    /** @type {{ kind: string, at: number, detail: string }[]} */
    const evs = [];
    for (const [id, t] of cards) {
      const was = prev.cards.get(id);
      if (was && was.status !== 'готово' && t.status === 'готово') evs.push({ kind: 'card-done', at: mtime(t.file), detail: `${id} ${t.title}` });
    }
    for (const [id, f] of phases) {
      const was = prev.phases.get(id);
      if (!was) continue;
      // Время события — последняя правка карт фазы: stat только здесь, при переходе, а не на каждом чтении доски.
      if (!was.all && f.all) evs.push({ kind: 'phase-cards-done', at: Math.max(0, ...(byPhase.get(id) || []).map((t) => mtime(t.file))), detail: `${id} ${f.title}` });
      if (was.status !== 'готова' && f.status === 'готова') evs.push({ kind: 'phase-accepted', at: mtime(f.file), detail: `${id} ${f.title}` });
    }
    for (const x of d.decisions) {
      if (prev.notes.has(x.id) || x.type !== 'заметка' || x.cancelled) continue;
      // Итог прогона заметкой (t1919, п. 11): шапка agent: kermach-auto <номер> — не событие ни для одной автоматизации, как коммит с меткой.
      // Время файла тут не помогает, если прогон оборвался до итог.json (сбой замка): метка ловит и этот случай.
      if (kindOf(String(x.agent || '')) === 'own') { log(`board-note в ${b.project} — итог прогона автоматизации (${String(x.agent).slice(0, 40)}), не событие: «${x.id} ${String(x.title || '').slice(0, 200)}»`); continue; }
      evs.push({ kind: 'board-note', at: mtime(fileOf(d, x.file)), detail: `${x.id} ${x.title}` });
    }
    if (!evs.length || !active()) return;
    const all = items();
    for (const e of evs) {
      // Защита 1: правку доски сделал прогон автоматизации (карта закрыта, заметка заведена) — не событие ни для одной автоматизации.
      const own = ownAt(b.project, e.at, all, 0);
      if (own) { log(`${e.kind} в ${b.project} — правка доски во время прогона (${own}), не событие: «${e.detail.slice(0, 200)}»`); continue; }
      dispatch({ kind: e.kind, project: b.project, detail: e.detail.slice(0, 200) }, all);
    }
  };

  /** Прочитать доску (прогрев, затем чтение по нему — как окно «Роадмапа») и сравнить. Чтение одно за раз; правка во время чтения — ещё круг. @param {string} k */
  const scan = (k) => {
    const b = boards.get(k);
    if (!b || b.closed) return Promise.resolve();
    if (b.busy) { b.again = true; return b.busy; }
    const run = (async () => {
      do {
        b.again = false;
        try { await board.prime(b.project, { fresh: true }); } catch { /* read() прочитает сам */ }
        if (b.closed) return;
        try { diff(k, b, board.read(b.project, { primed: true })); } catch (e) { log(`доска ${b.project}: ${e instanceof Error ? e.message : e}`); }
      } while (b.again && !b.closed);
    })().finally(() => { b.busy = null; });
    b.busy = run;
    return run;
  };

  /**
   * Какие доски слушать: проект из списка программы с папкой доски, у которого есть автоматизация с событием доски (своя или общая).
   * Новой доске — слежение и первое чтение (только запомнить); доске, которую больше никто не слушает, — снять.
   * @param {import('./store').Item[]} [all]
   */
  const listen = (all = items()) => {
    listenAt = Date.now();
    hearers = all.filter((i) => boardKinds(i).length);
    /** @type {Map<string, string>} */
    const want = new Map();
    if (hearers.length) for (const p of projects()) {
      if (!hearers.some((i) => !i.project || same(i.project, p))) continue;
      // Мёртвый сетевой проект не опрашиваем (dir-alive, t1300): stat по нему держит главный поток.
      try { if (!require('../../main/dir-alive').ok(p) || !fs.statSync(board.root(p)).isDirectory()) continue; } catch { continue; }
      want.set(bagKey(p), p);
    }
    for (const [k, b] of boards) if (!want.has(k)) { b.closed = true; b.close(); boards.delete(k); errSeen.delete(k); errFired.delete(k); }
    for (const [k, p] of want) {
      if (boards.has(k)) continue;
      const b = { project: p, snap: null, busy: /** @type {Promise<void> | null} */ (null), again: false, closed: false, close: () => {} };
      boards.set(k, b);
      const w = board.watch(p, () => { scan(k); }, { ...BOARD_POLL, ...(c.boardPoll || {}), log: (/** @type {string} */ s) => log(s) });
      b.close = () => w.close();
      scan(k);
    }
  };

  /** Карты, ждущие ответа дольше waitHours: по одному запуску на ожидание для каждой автоматизации. */
  const pollWait = () => {
    if (!boards.size) return;
    /** @param {import('./store').Item[]} list */
    const due = (list) => {
      /** @type {{ k: string, id: string, i: import('./store').Item, h: number }[]} */
      const out = [];
      for (const [k, b] of boards) for (const [id, r] of Object.entries(waits[k] || {})) for (const i of list) {
        if (!hears(i, 'card-waiting', b.project) || r.fired.includes(i.id)) continue;
        const e = /** @type {any} */ (i.cfg).events;
        const h = Number.isInteger(e.waitHours) ? e.waitHours : store.WAIT_HOURS;
        if (now() - r.since >= h * HOUR_MS) out.push({ k, id, i, h });
      }
      return out;
    };
    if (!due(hearers).length) return;
    // Срок вышел — список автоматизаций заново: выключенная минуту назад не запускается по старому списку.
    const list = due(items());
    // Карты одной автоматизации в одном проекте — один прогон со всеми (t2089): иначе вторую карту того же круга
    // отказ «прогон уже идёт» терял бы навсегда.
    /** @type {Map<string, { k: string, i: import('./store').Item, h: number, ids: string[] }>} */
    const groups = new Map();
    for (const x of list) {
      const g = groups.get(`${x.k}\n${x.i.id}`);
      if (g) g.ids.push(x.id); else groups.set(`${x.k}\n${x.i.id}`, { k: x.k, i: x.i, h: x.h, ids: [x.id] });
    }
    let ch = false;
    for (const [key, g] of groups) {
      const b = /** @type {any} */ (boards.get(g.k));
      const w = waits[g.k];
      const what = g.ids.map((id) => `${id} ${w[id].title}`).join('; ');
      const detail = g.ids.length > 1 ? `ждут ответа дольше ${g.h} ч: ${what}` : `${what} — ждёт ответа дольше ${g.h} ч`;
      const res = dispatch({ kind: 'card-waiting', project: b.project, detail }, [g.i], { quiet: (_id, why) => waitSkip.get(key) === why });
      const r = res.find((x) => x.id === g.i.id);
      // fired — только после запуска (t2089). Занята, предел в час, счёт не записан — повторить на следующем круге;
      // выключена или запуск упал — событие отдано, как раньше (иначе повтор каждый круг).
      if (r && (r.why === 'busy' || r.why === 'limit' || r.why === 'error')) { waitSkip.set(key, r.why); continue; }
      waitSkip.delete(key);
      for (const id of g.ids) w[id].fired.push(g.i.id);
      ch = true;
    }
    if (ch) saveWaits();
  };
  /** Последний отказ pollWait по паре «доска + автоматизация»: тот же отказ на следующем круге в журнал не пишем. @type {Map<string, string>} */
  const waitSkip = new Map();

  /** Новое положение «одна ошибка по кругу» в мешке «Роадмапа» (stallNote, err:…). Первый взгляд на проект — только запомнить. */
  const pollStalls = () => {
    if (!boards.size) return;
    const st = (bag() || {}).stalls || {};
    /** @type {{ kind: string, project: string, detail: string }[]} */
    const evs = [];
    for (const [k, b] of boards) {
      const mine = st[k] && typeof st[k] === 'object' ? st[k] : {};
      /** @type {Set<string>} */
      const ids = new Set();
      for (const [id, r] of Object.entries(mine)) if (r && typeof r.key === 'string' && r.key.startsWith('err:')) ids.add(`${id}|${r.key}|${r.at}`);
      const was = errSeen.get(k);
      errSeen.set(k, ids);
      if (!was) continue;
      for (const x of ids) {
        if (was.has(x)) continue;
        const id = x.split('|')[0];
        if (!errOnce(k, id, Number(mine[id].run) || 0)) { log(`${id} в ${b.project}: card-error по этому запуску карты уже был — не повторяю`); continue; }
        evs.push({ kind: 'card-error', project: b.project, detail: `${id}: ${String(mine[id].why || '').slice(0, 200)}` });
      }
    }
    if (!evs.length) return;
    const all = items();
    for (const e of evs) dispatch(e, all);
  };

  /** Карта вкладки sid из запусков «Роадмапа» проекта: '' — вкладка не запуск карты. @param {string} project @param {string} sid */
  const cardOfTab = (project, sid) => {
    const runs = (bag() || {}).runs || {};
    const mine = runs[bagKey(project)] || {};
    for (const [id, r] of Object.entries(mine)) if (r && /** @type {any} */ (r).sid === sid) return id;
    return '';
  };

  /**
   * Вкладка встала с ошибкой (хук StopFailure): вкладка — запуск карты «Роадмапа» — событие card-error, одно на запуск карты (errOnce).
   * Ответ — карта, по которой отдано событие, или ''. @param {string} project @param {string} sid
   */
  const tabError = (project, sid) => {
    const k = bagKey(project);
    const runs = ((bag() || {}).runs || {})[k] || {};
    const id = cardOfTab(project, sid);
    if (!id) return '';
    if (!errOnce(k, id, Number(runs[id] && runs[id].started) || 0)) { log(`${id} в ${project}: card-error по этому запуску карты уже был — не повторяю`); return ''; }
    tab({ kind: 'card-error', project, detail: `${id}: вкладка ${sid} встала с ошибкой` });
    return id;
  };

  /** Закрыть слежение за досками (выход программы, пробы). */
  const close = () => { for (const b of boards.values()) { b.closed = true; b.close(); } boards.clear(); for (const s of folders.values()) unwatch(s); folders.clear(); };

  // ——— Слежение за папкой (t1918, п. 8) ———
  const quietMs = c.folderQuietMs || FOLDER_QUIET_MS;
  const folderPollMs = c.folderPollMs === undefined ? FOLDER_POLL_MS : c.folderPollMs;
  /**
   * Папки под слежением: номер автоматизации → состояние. key — путь, маска и режим: изменились — смотреть заново (первый взгляд только запоминает).
   * seen — подпись каждого файла (размер и время правки; '' — имя известно с первого взгляда, подпись ещё не снята), pending — файлы,
   * изменившиеся с прошлого прогона: when — когда слежение увидело последнее изменение (часы now), t — время файла для защиты «свои записи»,
   * ok — проверен «не открыт на запись»; queue — готовые к прогону пути. watch — fs.watch папки: какие имена менялись (dirty), их stat — в первую
   * очередь; ring — с какого места снимать подписи остальных по кругу (запасной путь, если fs.watch нет или он что-то пропустил).
   * @typedef {{ key: string, dir: string, mask: string, each: boolean, seen: Map<string, string> | null, pending: Map<string, { sig: string, when: number, t: number, ok: boolean }>,
   *   last: number, queue: { file: string, t: number }[], said: string, retry: number, over: boolean, dead: boolean, watch: fs.FSWatcher | null, dirty: Set<string>, ring: number }} FolderState
   * @type {Map<string, FolderState>}
   */
  const folders = new Map();
  /** Слежение Windows за именами папки (ReadDirectoryChangesW): что менялось — stat в этот же взгляд. Не вышло — только круг. @param {FolderState} s */
  const watchDir = (s) => {
    try {
      const w = fs.watch(s.dir, { persistent: false }, (_ev, name) => { if (name) s.dirty.add(String(name)); });
      w.on('error', () => { try { w.close(); } catch {} if (s.watch === w) s.watch = null; });
      s.watch = w;
    } catch { s.watch = null; }
  };
  /** @param {FolderState} s */
  const unwatch = (s) => { if (s.watch) try { s.watch.close(); } catch {} s.watch = null; };
  let folderListAt = 0;
  let folderPollAt = 0;
  /** Папка child внутри папки parent или та же. @param {string} parent @param {string} child */
  const inside = (parent, child) => {
    const r = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  };

  /** Какие автоматизации слушают папку: состояние новой — завести (первый взгляд только запоминает), ушедшей или изменённой — забыть. */
  const watchFolders = (all = items()) => {
    folderListAt = Date.now();
    const want = new Set();
    for (const i of all) {
      const f = /** @type {any} */ (i.cfg).events && /** @type {any} */ (i.cfg).events.folder;
      if (!f || typeof f.path !== 'string') continue;
      // Неодобренное описание (t2087): создал или правил агент, изменено мимо окна — папку не смотрим до «да» человека. Выключенное человеком смотрим (t1918).
      if (i.agent) continue;
      // Сетевая папка — только после отдельного красного «да» (t2087): взгляд на \\сервер отдаёт серверу данные входа Windows.
      const nf = store.netFolderState(c.dataDir, i);
      if (nf && nf.code !== 'ok') continue;
      const each = f.each === true;
      const mask = typeof f.mask === 'string' ? f.mask : '';
      const key = `${path.resolve(f.path).toLowerCase()}\n${mask}\n${each}`;
      want.add(i.id);
      const was = folders.get(i.id);
      if (was && was.key === key) continue;
      if (was) { log(`${nameOf(i)}: папка, маска или режим изменились — смотрю папку ${f.path} заново`); unwatch(was); }
      folders.set(i.id, { key, dir: path.resolve(f.path), mask, each, seen: null, pending: new Map(), last: 0, queue: [], said: '', retry: 0, over: false, dead: false, watch: null, dirty: new Set(), ring: 0 });
    }
    for (const [id, s] of [...folders]) if (!want.has(id)) { unwatch(s); folders.delete(id); }
  };

  /**
   * Правка файла сделана прогоном (защита «свои записи не считаются»): время файла внутри прогона автоматизации, которая может писать в эту папку, —
   * сама эта автоматизация, автоматизация со скриптом (скрипт пишет куда угодно), с папкой работы или прогонов вокруг этой папки,
   * с правом «писать в проект», если папка внутри её проекта; любая автоматизация проекта — в папке его доски: итог прогона ложится туда заметкой (t1919).
   * Окна прогонов читаются один раз; ответ — проверка по времени файла: чей прогон или ''.
   * @param {string} id @param {string} dir @param {import('./store').Item[]} all @returns {(t: number) => string}
   */
  const ownFile = (id, dir, all) => {
    /** @type {{ a: number, b: number, who: string }[]} */
    const spans = [];
    /** Папка доски проекта или '' (путь не полный — board.root отказывает). @param {string} p */
    const boardDir = (p) => { try { return p ? board.root(p) : ''; } catch { return ''; } };
    for (const i of all) {
      const cfg = /** @type {any} */ (i.cfg);
      const bd = boardDir(i.project);
      const may = i.id === id || !!cfg.script || inside(store.workOf(c.dataDir, i.id), dir) || inside(store.runsOf(c.dataDir, i.id), dir) || (!!i.project && !!cfg.writeProject && inside(i.project, dir))
        || (!!bd && inside(bd, dir));
      if (!may) continue;
      const lk = lockOf(c.dataDir, i.id);
      if (lk) spans.push({ a: lk.start, b: Infinity, who: `идёт прогон ${i.id}` });
      for (const r of store.runs(c.dataDir, i.id, 3)) {
        const a = Date.parse(String(r.start || ''));
        const b = Date.parse(String(r.end || ''));
        if (a && b) spans.push({ a, b: b + OWN_GRACE_MS, who: `во время прогона ${i.id} ${r.stamp}` });
      }
    }
    return (t) => { const x = spans.find((s) => t >= s.a && t <= s.b); return x ? x.who : ''; };
  };

  /** Файл ещё открыт на запись другой программой: открыть его на запись нельзя (EBUSY). Открытие ничего в файле не меняет. @param {string} f */
  const writing = (f) => {
    let fd = -1;
    try { fd = fs.openSync(f, 'r+'); return false; } catch (e) { return /** @type {any} */ (e).code === 'EBUSY'; } finally { if (fd >= 0) try { fs.closeSync(fd); } catch {} }
  };

  /**
   * Один взгляд на папку: новые и изменённые файлы — в pending; тихие дольше quietMs и не занятые записью — в очередь прогона.
   * Главный поток: список имён — весь (5000 имён — около 10 мс), stat и пробное открытие — порциями по FOLDER_SLICE (около 55 и 70 мкс на файл,
   * замер t1918): новые имена, имена из fs.watch, ждущие и круг по остальным. Пачка тысяч новых файлов снимается за несколько взглядов.
   * @param {string} id @param {FolderState} s
   */
  const lookFolder = (id, s) => {
    // Мёртвый сетевой путь не трогаем (dir-alive, t1300): stat по нему держит главный поток.
    let ents;
    try {
      if (!require('../../main/dir-alive').ok(s.dir)) throw new Error('папка недоступна');
      ents = fs.readdirSync(s.dir, { withFileTypes: true });
    } catch (e) {
      if (!s.dead) log(`${id}: папка ${s.dir} не читается (${e instanceof Error ? e.message : e}) — жду, пока появится`);
      s.dead = true;
      return;
    }
    if (s.dead) log(`${id}: папка ${s.dir} снова читается`);
    s.dead = false;
    const names = ents.filter((d) => d.isFile() && !PARTIAL_RE.test(d.name) && store.maskHit(d.name, s.mask)).map((d) => d.name);
    if (names.length > FOLDER_FILES_MAX && !s.over) log(`${id}: в папке ${s.dir} файлов ${names.length} — смотрю первые ${FOLDER_FILES_MAX}`);
    s.over = names.length > FOLDER_FILES_MAX;
    const list = names.slice(0, FOLDER_FILES_MAX);
    // Первый взгляд — только запомнить имена; подписи снимет круг, изменением это не считается.
    if (!s.seen) { s.seen = new Map(list.map((n) => [n, ''])); s.dirty.clear(); watchDir(s); return; }
    if (!s.watch) watchDir(s);
    const present = new Set(list);
    for (const n of [...s.seen.keys()]) if (!present.has(n)) { s.seen.delete(n); s.pending.delete(n); } // удалён до прогона — не в список
    const dirty = new Set([...s.dirty].filter((n) => present.has(n)));
    s.dirty.clear();
    /** Чьи подписи снять в этот взгляд: новые имена (до FOLDER_SLICE, остальные — в следующий), из fs.watch, ждущие, круг по остальным. */
    const want = new Set();
    let fresh = 0;
    for (const n of list) if (!s.seen.has(n) && fresh < FOLDER_SLICE) { want.add(n); fresh++; }
    for (const n of dirty) want.add(n);
    let k = 0;
    for (const n of s.pending.keys()) { if (k++ >= FOLDER_SLICE) break; want.add(n); }
    for (let j = 0; j < Math.min(FOLDER_SLICE, list.length); j++) want.add(list[(s.ring + j) % list.length]);
    s.ring = list.length ? (s.ring + FOLDER_SLICE) % list.length : 0;
    const t = now();
    for (const n of want) {
      let st;
      try { st = fs.statSync(path.join(s.dir, n)); } catch { continue; } // удалён между списком и stat
      const sig = `${st.size}|${st.mtimeMs}`;
      const was = s.seen.get(n);
      s.seen.set(n, sig);
      if (was === sig) continue;
      // Имя с первого взгляда, подпись снята впервые — не изменение, если fs.watch о нём не сообщал.
      if (was === '' && !dirty.has(n)) continue;
      // Время для «свои записи»: создание, правка или смена записи о файле (ctime: переименование и перенос внутри диска) — что позже.
      // Переименованный прогоном файл сохраняет старые время правки и создания, а ctime сдвигается (проверено на NTFS, C: и D:, t1918).
      s.pending.set(n, { sig, when: t, t: Math.max(st.mtimeMs, st.birthtimeMs || 0, st.ctimeMs || 0), ok: false });
      s.last = t;
    }
    if (!s.pending.size) return;
    // Пачка — когда файлы перестали появляться и меняться quietMs; по одному — когда этот файл не менялся quietMs.
    const ready = [...s.pending].filter(([, p]) => t - (s.each ? p.when : s.last) >= quietMs);
    if (!ready.length) return;
    // Не открыт ли на запись — порцией за взгляд; занятый ждёт дальше (у пачки — вся пачка).
    let busy = false;
    let checked = 0;
    for (const [n, p] of ready) {
      if (p.ok) continue;
      if (checked++ >= FOLDER_SLICE) break;
      if (writing(path.join(s.dir, n))) { p.when = t; if (!s.each) s.last = t; busy = true; log(`${id}: ${n} ещё открыт на запись — жду`); } else p.ok = true;
    }
    const go = ready.filter(([, p]) => p.ok);
    if (!s.each && (busy || go.length < ready.length)) return; // пачка уходит целиком, когда проверены все её файлы
    if (!go.length) return;
    // Свои записи отсеиваются здесь, один раз на файл: список автоматизаций и окна их прогонов читаются один раз за взгляд.
    const all = items();
    const own = ownFile(id, s.dir, all);
    const it = all.find((x) => x.id === id);
    // Файл уже в очереди и снова изменился — встаёт в её конец (пути из одного readdir: сравнение строк, без resolve на каждую пару).
    const queued = new Set(s.queue.map((q) => q.file));
    for (const [n, p] of go) {
      s.pending.delete(n);
      const file = path.join(s.dir, n);
      if (queued.has(file)) s.queue = s.queue.filter((q) => q.file !== file);
      const who = own(p.t);
      if (who) { log(`${it ? nameOf(it) : id}: ${file} записан прогоном (${who}) — не событие`); continue; }
      s.queue.push({ file, t: p.t });
    }
  };

  /**
   * Запустить прогон по очереди папки: пачка — все файлы одним прогоном, по одному — первый файл. Прогон идёт или лимит в час — очередь ждёт
   * (файлы не теряются); выключена — очередь сбрасывается. Пока прогон идёт или лимит не отпустил (retry), список автоматизаций не читается.
   * @param {string} id @param {any} s
   */
  const fireFolder = (id, s) => {
    if (!s.queue.length) return;
    const t = now();
    if (t < s.retry || lockOf(c.dataDir, id) || t - (started.get(id) || 0) < START_MS) return;
    const all = items();
    const i = all.find((x) => x.id === id);
    if (!i) { unwatch(s); folders.delete(id); return; }
    const keep = s.queue;
    const g = gate(i, 'folder');
    if (!g.ok) {
      if (g.why === 'off') { log(`${nameOf(i)}: ${g.text}; файлов в очереди ${keep.length} — сбросил`); s.queue = []; s.said = ''; return; }
      // Лимит в час — следующая попытка через минуту, а не каждый круг.
      if (g.why === 'limit') s.retry = t + 60000;
      // Прогон идёт или лимит — ждать; строку в журнал — один раз на причину, а не каждый круг.
      const said = `${g.why}|${g.count}`;
      if (s.said !== said) log(`${nameOf(i)}: ${g.text}; файлов ждут в очереди ${keep.length}`);
      s.said = said;
      return;
    }
    s.said = '';
    const take = s.each ? keep.slice(0, 1) : keep;
    const list = take.map((q) => q.file);
    const runs = store.runsOf(c.dataDir, id);
    const lf = path.join(runs, `folder-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.json`);
    try {
      fs.mkdirSync(runs, { recursive: true });
      // Списки прошлых запусков, которые прогон не забрал (оборвался до чтения), — старше суток удалить.
      for (const f of fs.readdirSync(runs)) if (/^folder-.*\.json$/.test(f)) try { if (Date.now() - fs.statSync(path.join(runs, f)).mtimeMs > 86400000) fs.unlinkSync(path.join(runs, f)); } catch {}
      store.writeAtomic(lf, JSON.stringify({ folder: s.dir, files: list }, null, 1));
    } catch (e) { log(`${nameOf(i)}: список файлов не записан (${e instanceof Error ? e.message : e}) — прогона нет`); return; }
    s.queue = keep.slice(take.length);
    const detail = list.length === 1 ? `${path.basename(list[0])} в ${s.dir}` : `${list.length} файлов в ${s.dir}`;
    log(`${nameOf(i)}: запуск по событию folder — ${detail}${s.queue.length ? `, в очереди ещё ${s.queue.length}` : ''} (${g.count}-й за час из ${g.per})`);
    try { launch(i.id, { kind: 'folder', chain: [], detail: detail.slice(0, 300), list: lf }); }
    catch (err) { log(`${nameOf(i)}: прогон не запущен: ${err instanceof Error ? err.message : err}`); }
  };

  /** Круг по папкам: список слушающих — раз в LISTEN_MS, взгляд — раз в folderPollMs. */
  const pollFolders = () => {
    if (Date.now() - folderListAt >= LISTEN_MS) watchFolders();
    if (!folders.size || Date.now() - folderPollAt < folderPollMs) return;
    folderPollAt = Date.now();
    if (!active()) return;
    for (const [id, s] of [...folders]) {
      try { lookFolder(id, s); fireFolder(id, s); } catch (e) { log(`${id}: папка ${s.dir}: ${e instanceof Error ? e.message : e}`); }
    }
  };

  /** Один круг слежения: git, цепочка, доски «Роадмапа» и папки. Ошибка — строка в журнал, слежение идёт дальше. */
  const tick = () => {
    try { pollGit(); } catch (e) { log(`журналы git: ${e instanceof Error ? e.message : e}`); }
    try { pollChain(); } catch (e) { log(`итоги прогонов: ${e instanceof Error ? e.message : e}`); }
    // Список автоматизаций читает файлы: доски и папки пересматриваются по одному чтению.
    if (Date.now() - listenAt >= LISTEN_MS) {
      let all = /** @type {import('./store').Item[] | null} */ (null);
      try { all = items(); listen(all); } catch (e) { log(`доски «Роадмапа»: ${e instanceof Error ? e.message : e}`); }
      try { if (all) watchFolders(all); } catch (e) { log(`папки: ${e instanceof Error ? e.message : e}`); }
    }
    try { pollWait(); } catch (e) { log(`ожидание ответа карт: ${e instanceof Error ? e.message : e}`); }
    try { pollStalls(); } catch (e) { log(`вставшие карты: ${e instanceof Error ? e.message : e}`); }
    try { pollFolders(); } catch (e) { log(`папки: ${e instanceof Error ? e.message : e}`); }
  };

  /** Вкладка: ход закончен или ждёт ответа. @param {{ kind: string, project: string, detail: string }} ev */
  const tab = (ev) => { try { dispatch(ev); } catch (e) { log(`вкладка: ${e instanceof Error ? e.message : e}`); } };

  return { tick, tab, tabError, dispatch, ownCommit, ownAt, heads, lasts, listen, scan, boards, waits: () => waits, cardOfTab, close, folders, watchFolders, pollFolders, ownFile };
}

/** @type {ReturnType<typeof createHub> | null} */
let hub = null;
/** @type {ReturnType<typeof setInterval> | null} */
let timer = null;
/** Клиенты, к которым уже подключено. @type {WeakSet<object>} */
const attached = new WeakSet();

/**
 * Запустить слежение (один раз на процесс) и подключить события вкладок демона этого клиента. Звать на каждого нового клиента (t125).
 * Плагин «Автоматизации» выключен в «Настройках» — событий нет: проверяется на каждое событие.
 * @param {{ on: (ev: string, cb: (m: any) => void) => void, request: (cmd: string, a?: any) => Promise<any> } | null} client
 * @param {{ dataDir: string, log: (m: string) => void, launch?: (id: string, tr: import('./run').Trigger) => void, now?: () => number,
 *   projects?: () => string[], pollMs?: number, pauseMs?: number, pluginOn?: () => boolean }} c
 */
function attach(client, c) {
  const on = c.pluginOn || (() => { try { return require('../../main/settings').pluginOn('automations', true); } catch { return true; } });
  if (!hub) {
    hub = createHub({ ...c, pluginOn: on });
    const h = hub;
    h.tick(); // первый круг — только запомнить
    timer = setInterval(() => { if (on()) h.tick(); }, c.pollMs || POLL_MS);
    if (timer.unref) timer.unref();
  }
  if (!client || attached.has(client)) return hub;
  attached.add(client);
  const h = hub;
  const pause = c.pauseMs || PAUSE_MS;
  /** Ждущие «закончил» по вкладке. @type {Map<string, ReturnType<typeof setTimeout>>} */
  const timers = new Map();
  /** Вкладки, по которым событие этого хода уже отдано: новое «работает» снимает отметку. @type {Set<string>} */
  const fired = new Set();
  /** Вкладки запуска карты, чья ошибка уже отдана событием card-error (t1917): новое «работает» снимает отметку. @type {Set<string>} */
  const failed = new Set();
  const cancel = (/** @type {string} */ sid) => { const t = timers.get(sid); if (t) { clearTimeout(t); timers.delete(sid); } };
  /** @param {string} sid @param {'done' | 'waiting'} st */
  const fire = async (sid, st) => {
    timers.delete(sid);
    if (fired.has(sid) || !on()) return;
    let s = null;
    try { const r = await client.request('list'); s = (r.sessions || []).find((/** @type {any} */ x) => x.sid === sid); } catch { return; }
    // Прогрев кеша (t1795) — не работа агента; без проекта — некому.
    if (!s || !s.project || (s.meta && s.meta.warm === '1')) return;
    fired.add(sid);
    const kind = st === 'waiting' || (s.reply && s.reply.ask) ? 'tab-waiting' : 'tab-done';
    h.tab({ kind, project: String(s.project), detail: `${sid} ${String(s.title || '').slice(0, 100)}` });
  };
  /** Вкладка встала с ошибкой (хук StopFailure): вкладка — запуск карты «Роадмапа» — событие card-error (t1917). @param {string} sid */
  const fail = async (sid) => {
    if (failed.has(sid) || !on()) return;
    let s = null;
    try { const r = await client.request('list'); s = (r.sessions || []).find((/** @type {any} */ x) => x.sid === sid); } catch { return; }
    if (!s || !s.project) return;
    if (failed.has(sid)) return;
    if (h.tabError(String(s.project), sid)) failed.add(sid);
  };
  client.on('state', (/** @type {any} */ m) => {
    if (!m || typeof m.sid !== 'string') return;
    if (m.state === 'working') { cancel(m.sid); fired.delete(m.sid); failed.delete(m.sid); return; }
    if (!(LOUD_BY.has(m.by) || m.loud)) return;
    if (m.state === 'done') { cancel(m.sid); timers.set(m.sid, setTimeout(() => { fire(m.sid, 'done'); }, pause)); }
    else if (m.state === 'waiting') { cancel(m.sid); fire(m.sid, 'waiting'); }
    else if (m.state === 'error') { cancel(m.sid); fail(m.sid); }
  });
  client.on('exit', (/** @type {any} */ m) => { if (m && m.sid) { cancel(m.sid); fired.delete(m.sid); failed.delete(m.sid); } });
  return hub;
}

/** Остановить слежение (выход программы и пробы). */
function stop() {
  if (timer) clearInterval(timer);
  if (hub) hub.close();
  timer = null;
  hub = null;
}

module.exports = { attach, stop, createHub, kindOf, parseLine, headLog, takeHour, HOUR_FILE, WAIT_FILE, MARK, FINISHED, PAUSE_MS, POLL_MS, OWN_GRACE_MS, FOLDER_QUIET_MS, FOLDER_POLL_MS, FOLDER_FILES_MAX, FOLDER_SLICE, PARTIAL_RE };
