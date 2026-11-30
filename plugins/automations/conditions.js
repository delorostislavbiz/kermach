// @ts-check
// Условия запуска и догон пропущенного прогона (t1907, ФУНКЦИИ-автоматизации.md п. 9, решено 14.11).
// Условия выбираются в описании каждой автоматизации (ключ conditions), в коде не вшиты:
//   load  — компьютер перегружен: есть файл флага нагрузки СТОП-НАГРУЗКА.txt в папке проекта или в папке данных программы;
//   gate  — идёт гейт: есть <проект>\spikes\gate\gate.lock (для TERMINALUS);
//   cards — работают агенты карт: на доске проекта (.kermach\roadmap) есть карта со status: в работе;
//   busy  — идёт другой прогон этой же автоматизации.
// Условие сработало — прогон не идёт: в папке прогонов пишется pending.json (причина, когда пропущен, до какого времени догонять).
// Несколько пропусков сливаются в один файл. Догоняет открытая программа (app.js, раз в минуту — catchUp): условий больше нет —
// один прогон, файл удаляется. Пропуск старше следующего планового запуска не догоняется: файл удаляется, идёт плановый.
const fs = require('fs');
const path = require('path');
const store = require('./store');

const NAMES = ['load', 'gate', 'cards', 'busy'];
const LOAD_FLAG = 'СТОП-НАГРУЗКА.txt';
const PENDING = 'pending.json';
/** Сколько начала файла карты читать в поисках status: шапка карты короче. */
const HEAD = 600;

/** @typedef {{ load?: boolean, gate?: boolean, cards?: boolean, busy?: boolean }} Conditions */
/** @typedef {{ first: string, last: string, count: number, until: string, reasons: string[] }} Pending */

/** Проверка ключа conditions в automation.json. Текст ошибки или ''. @param {any} c */
function check(c) {
  if (c === undefined) return '';
  if (!c || typeof c !== 'object' || Array.isArray(c)) return 'conditions — объект, например {"load": true}';
  for (const k of Object.keys(c)) {
    if (!NAMES.includes(k)) return `conditions: неизвестное условие «${k}», допустимы ${NAMES.join(', ')}`;
    if (typeof c[k] !== 'boolean') return `conditions.${k} — true или false`;
  }
  return '';
}

/** Есть ли на доске проекта карта «в работе». Читается только начало каждого файла карты. @param {string} project */
function cardsWorking(project) {
  const dir = path.join(project, '.kermach', 'roadmap');
  let names;
  try { names = fs.readdirSync(dir).filter((n) => /^t\d+\.md$/.test(n)); } catch { return ''; }
  const buf = Buffer.alloc(HEAD);
  for (const n of names) {
    let fd;
    try { fd = fs.openSync(path.join(dir, n), 'r'); } catch { continue; }
    try {
      const head = buf.subarray(0, fs.readSync(fd, buf, 0, HEAD, 0)).toString('utf8');
      if (/^status:\s*в работе\s*$/m.test(head)) return n.replace(/\.md$/, '');
    } catch {} finally { fs.closeSync(fd); }
  }
  return '';
}

/**
 * Какие из включённых условий сейчас мешают запуску. Ответ — причины текстом; пусто — можно запускать.
 * busy здесь не смотрится: его ловит замок прогона (run.js lock), а догон — store.running.
 * @param {string} dataDir @param {{ project: string, cfg: any }} item
 */
function blockers(dataDir, item) {
  const c = /** @type {Conditions} */ ((item.cfg && item.cfg.conditions) || {});
  /** @type {string[]} */
  const why = [];
  const say = require('./lang').sayer(dataDir); // язык причин пропуска (t1932)
  if (c.load) {
    const flag = [item.project, dataDir].filter(Boolean).map((d) => path.join(d, LOAD_FLAG)).find((f) => fs.existsSync(f));
    if (flag) why.push(say('auto.why.load', 'флаг нагрузки {file}', { file: flag }));
  }
  if (c.gate && item.project && fs.existsSync(path.join(item.project, 'spikes', 'gate', 'gate.lock'))) why.push(say('auto.why.gate', 'идёт гейт'));
  if (c.cards && item.project) { const t = cardsWorking(item.project); if (t) why.push(say('auto.why.cards', 'работают агенты карт ({card} в работе)', { card: t })); }
  return why;
}

const pendingFile = (/** @type {string} */ dataDir, /** @type {string} */ id) => path.join(store.runsOf(dataDir, id), PENDING);

/** Пропуск, ждущий догона; null — нет. @param {string} dataDir @param {string} id @returns {Pending | null} */
function pending(dataDir, id) {
  let p = null;
  try { p = store.readJson(pendingFile(dataDir, id)); } catch {}
  return p && typeof p === 'object' && typeof p.until === 'string' ? p : null;
}

/**
 * Записать пропуск. Уже есть пропуск того же планового окна (тот же until) — сливается: count + 1, first прежний.
 * Нет следующего планового (разовый) — until пустой: догоняется, когда условия снимутся.
 * @param {string} dataDir @param {string} id @param {any} cfg @param {string[]} reasons @param {Date} [now]
 */
function markSkipped(dataDir, id, cfg, reasons, now = new Date()) {
  const next = cfg && cfg.repeat ? store.nextRun(cfg.repeat, now) : null;
  const until = next ? next.toISOString() : '';
  const was = pending(dataDir, id);
  const same = was && was.until === until;
  /** @type {Pending} */
  const p = { first: same ? was.first : now.toISOString(), last: now.toISOString(), count: same ? (Number(was.count) || 1) + 1 : 1, until, reasons };
  store.writeAtomic(pendingFile(dataDir, id), JSON.stringify(p, null, 2));
  return p;
}

const clearPending = (/** @type {string} */ dataDir, /** @type {string} */ id) => { try { fs.unlinkSync(pendingFile(dataDir, id)); } catch {} };

/**
 * Догон: по каждой своей включённой автоматизации с пропуском. Пропуск старше следующего планового — удалить без прогона.
 * Условия ещё мешают или прогон идёт — ждать. Иначе — удалить пропуск и запустить один прогон (start).
 * Ответ — что сделано, для журнала и проверки.
 * @param {string} dataDir @param {store.Item[]} items @param {(id: string) => void} start @param {Date} [now]
 * @returns {{ id: string, did: 'run' | 'expired' | 'wait', why?: string }[]}
 */
function catchUp(dataDir, items, start, now = new Date()) {
  /** @type {{ id: string, did: 'run' | 'expired' | 'wait', why?: string }[]} */
  const out = [];
  for (const i of items) {
    if (i.foreign || i.error || !i.cfg || !i.on) continue;
    const p = pending(dataDir, i.id);
    if (!p) continue;
    if (p.until && now.getTime() >= Date.parse(p.until)) { clearPending(dataDir, i.id); out.push({ id: i.id, did: 'expired', why: `плановый ${p.until}` }); continue; }
    const why = blockers(dataDir, i);
    if (store.running(dataDir, i.id)) why.push('идёт другой прогон');
    if (why.length) { out.push({ id: i.id, did: 'wait', why: why.join('; ') }); continue; }
    clearPending(dataDir, i.id);
    start(i.id);
    out.push({ id: i.id, did: 'run', why: `пропусков слито: ${p.count}` });
  }
  return out;
}

module.exports = { NAMES, LOAD_FLAG, PENDING, check, blockers, cardsWorking, pending, markSkipped, clearPending, catchUp };
