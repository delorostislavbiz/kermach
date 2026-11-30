// @ts-check
// Лимит денег в месяц на прогоны с API-ключа (t1910, ФУНКЦИИ-автоматизации.md п. 19).
// Деньги на ключе — строки журнала «Кредитов» <данные>\credits\journal.jsonl с полем automation (их пишет run.js journalAdd, t1909).
// Строки вкладок на кредитах и пачек в лимит не идут: лимит — на автоматизации. Месяц — местный календарный, с 1-го числа.
// Прогоны по подписке — свой журнал <данные>\automations-spend\sub.jsonl: история прогонов держит только 50 последних (store.prune).
// Лимит и отметки «предупреждение ушло» — там же: limit.json и файлы warn-<месяц>-<лимит>-<вид>.flag (создаются один раз, wx).
// Резерв (t1947, ревью t1931, находки 1–3): прогон на ключе перед запуском claude кладёт hold\<номер>_<прогон>.json с бюджетом,
// урезанным до остатка лимита. Сумма и резерв — под замком hold.lock: два прогона разом не делят один остаток. Резерв входит в лимит, пока не снят.
// Прогон кончился — строка в журнале, резерв снят. Цена не пришла (остановлен, оборвался) — строка без цены с estimate — бюджетом прогона
// (t1970: claude сам вышел с ошибкой до первого ответа модели — строка без estimate, 0 $):
// в лимит идёт оценка по бюджету (решение главной сессии 15.11 по вопросу 2 ревью). В «Кредитах» такая строка — 0 $: точной цены нет.
// Резерв прогона, погашенного снаружи, закрывает строкой окно (запасной «Стоп»), следующий прогон на ключе или month().
const fs = require('fs');
const path = require('path');

const DIR = 'automations-spend';
const LIMIT_DEFAULT = 10;
const LIMIT_MAX = 10000;
/** Доля лимита, с которой уходит предупреждение. */
const WARN_SHARE = 0.8;
const CHUNK = 256 * 1024;
const HOLD = 'hold';
/** Замок старше этого — брошен (держат его миллисекунды). */
const LOCK_STALE_MS = 10000;
const LOCK_WAIT_MS = 10000;
/** Резерв старше этого — прогон точно кончился (предел 30 мин и сторож), даже если номер его процесса занял другой. */
const HOLD_STALE_MS = 2 * 60 * 60 * 1000;
/** Остаток меньше цента — прогон на ключе не стартует. */
const MIN_BUDGET = 0.01;

const dirOf = (/** @type {string} */ dataDir) => path.join(dataDir, DIR);
const holdDir = (/** @type {string} */ dataDir) => path.join(dirOf(dataDir), HOLD);
const holdFile = (/** @type {string} */ dataDir, /** @type {string} */ id, /** @type {string} */ stamp) => path.join(holdDir(dataDir), `${id}_${stamp}.json`);
const journalOf = (/** @type {string} */ dataDir) => path.join(dataDir, 'credits', 'journal.jsonl');
const cents = (/** @type {number} */ n) => Math.round(n * 1e8) / 1e8;
/** Пауза без цикла событий: замок держат миллисекунды. @param {number} ms */
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch {} };
/** Процесс жив. EPERM — жив, но чужой. @param {number} pid */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; } };
/** Начало месяца по местному времени. @param {number} now */
const monthStart = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
/** Начало следующего месяца. @param {number} now */
const nextMonth = (now) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(); };
/** 2026-11. @param {number} now */
const monthKey = (now) => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

/**
 * Лимит в месяц, долларов. Нет файла или число неверное — 10.
 * @param {string} dataDir
 */
function limitOf(dataDir) {
  try {
    const v = Number(JSON.parse(fs.readFileSync(path.join(dirOf(dataDir), 'limit.json'), 'utf8')).limit);
    if (checkLimit(v) === '') return v;
  } catch {}
  return LIMIT_DEFAULT;
}

/**
 * Лимит задан человеком (t2134): limit.json есть и число в нём годится. limitOf молча отдаёт 10 и без файла —
 * автоматизация вида «пачка» без явного лимита не сохраняется и не отправляет. @param {string} dataDir
 */
function limitSet(dataDir) {
  try { return checkLimit(Number(JSON.parse(fs.readFileSync(path.join(dirOf(dataDir), 'limit.json'), 'utf8')).limit)) === ''; } catch { return false; }
}

/**
 * Проверка числа лимита: '' — годится. say — язык ошибки (t1950), без него — русский.
 * @param {any} v @param {(key: string, ru: string, vars?: Record<string, any>) => string} [say]
 */
function checkLimit(v, say = require('./lang').sayer('', '')) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= LIMIT_MAX ? '' : say('auto.lim.bad', 'лимит в месяц — число больше 0 и не больше {max} $', { max: LIMIT_MAX });
}

/**
 * Записать лимит. Число округляется до центов. Ответ — { limit } или { error }; ошибка — на языке папки данных (t1950): её показывает окно.
 * @param {string} dataDir @param {any} v
 */
function setLimit(dataDir, v) {
  const n = Math.round(Number(v) * 100) / 100;
  const why = checkLimit(typeof v === 'string' && v.trim() === '' ? NaN : n, (k, ru, vars) => require('./lang').sayer(dataDir)(k, ru, vars));
  if (why) return { error: why };
  fs.mkdirSync(dirOf(dataDir), { recursive: true });
  const f = path.join(dirOf(dataDir), 'limit.json');
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ limit: n })}\n`);
  fs.renameSync(tmp, f);
  return { limit: n };
}

/**
 * Строки файла JSON Lines с at не раньше from — читает с конца кусками и останавливается на первой строке старше from.
 * Файл растёт годами, а нужен только текущий месяц: целиком его не читаем. Битые строки пропускаются.
 * @param {string} file @param {number} from @returns {any[]}
 */
function rowsSince(file, from) {
  /** @type {any[]} */
  const rows = [];
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return rows; }
  try {
    let pos = fs.fstatSync(fd).size;
    let rest = '';
    while (pos > 0) {
      const n = Math.min(CHUNK, pos);
      pos -= n;
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, pos);
      // Кусок мог разрезать букву UTF-8 — склеиваем байтами, режем по \n (в UTF-8 он не встречается внутри буквы).
      const text = buf.toString('latin1') + rest;
      const lines = text.split('\n');
      rest = pos > 0 ? /** @type {string} */ (lines.shift()) : '';
      let old = false;
      for (let i = lines.length - 1; i >= 0; i--) {
        const l = Buffer.from(lines[i], 'latin1').toString('utf8').trim();
        if (!l) continue;
        let m; try { m = JSON.parse(l); } catch { continue; }
        const at = Number(m && m.at);
        if (!Number.isFinite(at)) continue;
        if (at < from) { old = true; break; }
        rows.push(m);
      }
      if (old) break;
    }
  } finally { fs.closeSync(fd); }
  return rows;
}

/**
 * Замок суммы и резервов (t1947): файл hold.lock, создаётся с wx. Брошенный (старше LOCK_STALE_MS) снимается.
 * Ответ — { value } или { busy: true }, если замок не взят за wait мс.
 * @template T @param {string} dataDir @param {() => T} fn @param {number} [wait] @returns {{ value: T, busy?: undefined } | { busy: true, value?: undefined }}
 */
function locked(dataDir, fn, wait = LOCK_WAIT_MS) {
  fs.mkdirSync(dirOf(dataDir), { recursive: true });
  const f = path.join(dirOf(dataDir), 'hold.lock');
  const until = Date.now() + wait;
  let fd = -1;
  for (;;) {
    try { fd = fs.openSync(f, 'wx'); break; } catch (e) {
      // EPERM, EACCES — на Windows так отвечает файл, который другой процесс как раз удаляет: тоже «занят».
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code)) throw e;
      try { if (Date.now() - fs.statSync(f).mtimeMs > LOCK_STALE_MS) fs.unlinkSync(f); } catch {}
      if (Date.now() >= until) return { busy: true };
      pause(20);
    }
  }
  try { return { value: fn() }; } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(f); } catch {}
  }
}

/**
 * Резервы идущих прогонов: { id, stamp, budget, pid, at, project, model, file }. Битый файл пропускается.
 * @param {string} dataDir @returns {{ id: string, stamp: string, budget: number, pid: number, at: number, project: string, model: string, file: string }[]}
 */
function holds(dataDir) {
  /** @type {any[]} */
  const out = [];
  let names = [];
  try { names = fs.readdirSync(holdDir(dataDir)); } catch { return out; }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const file = path.join(holdDir(dataDir), n);
    try {
      const h = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (h && typeof h.id === 'string' && typeof h.stamp === 'string' && Number(h.budget) > 0) out.push({ ...h, budget: Number(h.budget), file });
    } catch {}
  }
  return out;
}

/** Резерв брошен: процесса прогона нет или резерв старше HOLD_STALE_MS. @param {{ pid: number, at: number }} h @param {number} now */
const dead = (h, now) => !(Number.isInteger(h.pid) && h.pid > 0 && alive(h.pid)) || !(now - Number(h.at) < HOLD_STALE_MS);

/**
 * Резерв → строка журнала без цены с оценкой по бюджету, резерв снят. Только под замком. Ответ — оценка или null, если резерва уже нет.
 * @param {string} dataDir @param {{ id: string, stamp: string, budget: number, project: string, model: string, file: string }} h @param {string} kind
 */
function settleOne(dataDir, h, kind) {
  if (!fs.existsSync(h.file)) return null;
  const estimate = cents(h.budget);
  const row = { at: Date.now(), project: h.project || '', session: '', model: h.model || '', cost: 0, kind, automation: h.id, stamp: h.stamp, unpriced: true, estimate };
  fs.mkdirSync(path.dirname(journalOf(dataDir)), { recursive: true });
  fs.appendFileSync(journalOf(dataDir), `${JSON.stringify(row)}\n`);
  try { fs.unlinkSync(h.file); } catch {}
  return estimate;
}

/** Брошенные резервы — строками без цены. Только под замком. Ответ — сколько закрыто. @param {string} dataDir @param {number} now */
function settleDeadLocked(dataDir, now) {
  let n = 0;
  for (const h of holds(dataDir)) if (dead(h, now) && settleOne(dataDir, h, 'interrupted') !== null) n++;
  return n;
}

/**
 * Сумма месяца без закрытия брошенных резервов (их закрывает month и reserve). Строки одного прогона (automation и stamp) считаются один раз:
 * строка с ценой важнее строки без цены — так окно и сам прогон, записавшие строку оба, не удваивают сумму.
 * @param {string} dataDir @param {number} now
 */
function monthOf(dataDir, now) {
  const from = monthStart(now);
  const to = nextMonth(now);
  const limit = limitOf(dataDir);
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {any[]} */
  const rows = [];
  for (const r of rowsSince(journalOf(dataDir), from)) {
    if (typeof r.automation !== 'string' || !r.automation || Number(r.at) >= to) continue;
    const k = typeof r.stamp === 'string' && r.stamp ? `${r.automation}|${r.stamp}` : '';
    if (k) {
      const j = seen.get(k);
      // Обе без цены (t1970): оценка окна по бюджету важнее строки прогона без оценки — погашенный снаружи прогон не обнуляется.
      if (j !== undefined) { if (rows[j].unpriced && (!r.unpriced || (Number(r.estimate) || 0) > (Number(rows[j].estimate) || 0))) rows[j] = r; continue; }
      seen.set(k, rows.length);
    }
    rows.push(r);
  }
  let priced = 0, estimated = 0, keyRuns = 0, unpriced = 0;
  for (const r of rows) {
    const c = Number(r.cost);
    keyRuns++;
    if (Number.isFinite(c) && c > 0) priced += c;
    if (r.unpriced) {
      unpriced++;
      // Оценка по бюджету (t1947). Старые строки без estimate (до t1947) — 0, как раньше: бюджета в них нет.
      const e = Number(r.estimate);
      if (Number.isFinite(e) && e > 0) estimated += e;
    }
  }
  let held = 0, running = 0;
  for (const h of holds(dataDir)) {
    if (seen.has(`${h.id}|${h.stamp}`)) continue; // строка уже есть, резерв вот-вот снимут
    held += h.budget;
    running++;
  }
  priced = cents(priced);
  estimated = cents(estimated);
  held = cents(held);
  const spent = cents(priced + estimated);
  const left = Math.max(0, Math.floor((limit - spent - held) * 100 + 1e-6) / 100);
  const subRuns = rowsSince(path.join(dirOf(dataDir), 'sub.jsonl'), from).filter((r) => Number(r.at) < to).length;
  const share = spent / limit;
  return { key: monthKey(now), from, to, limit, spent, priced, estimated, held, holds: running, left, keyRuns, unpriced, subRuns, share, warn: share >= WARN_SHARE, over: share >= 1 };
}

/**
 * Расход за месяц. spent — сумма прогонов автоматизаций на ключе: priced — с ценой, estimated — оценка по бюджету у строк без цены (t1947).
 * keyRuns — число прогонов, unpriced — сколько из них без цены (остановлен до итога). held — резерв идущих прогонов, holds — их число,
 * left — сколько ещё можно дать новому прогону. subRuns — прогоны по подписке. share — spent / limit.
 * Брошенные резервы (процесс прогона погашен снаружи) по пути закрываются строками без цены — если замок свободен.
 * @param {string} dataDir @param {number} [now]
 */
function month(dataDir, now = Date.now()) {
  try { locked(dataDir, () => settleDeadLocked(dataDir, now), 0); } catch {}
  return monthOf(dataDir, now);
}

/**
 * Резерв на прогон (t1947): под замком закрыть брошенные резервы, посчитать остаток и положить резерв с бюджетом не больше остатка.
 * Ответ: { ok: true, budget, cut, m } — budget идёт в --max-budget-usd, cut — урезан; { ok: false, m } — остатка нет (меньше цента).
 * m — сумма до этого резерва. Замок не взят за 10 с или файл не записан — исключение: прогон на ключе без резерва не идёт.
 * @param {string} dataDir @param {{ id: string, stamp: string, budget: number, pid: number, project: string, model: string }} o @param {number} [now]
 * @returns {{ ok: true, budget: number, cut: boolean, m: ReturnType<typeof monthOf> } | { ok: false, m: ReturnType<typeof monthOf> }}
 */
function reserve(dataDir, o, now = Date.now()) {
  const r = locked(dataDir, () => {
    settleDeadLocked(dataDir, now);
    const m = monthOf(dataDir, now);
    if (m.over || m.left < MIN_BUDGET) return /** @type {const} */ ({ ok: false, m });
    const want = Number(o.budget);
    const budget = Math.min(want, m.left);
    fs.mkdirSync(holdDir(dataDir), { recursive: true });
    const f = holdFile(dataDir, o.id, o.stamp);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: now, id: o.id, stamp: o.stamp, budget, pid: o.pid, project: o.project, model: o.model }));
    fs.renameSync(tmp, f);
    return /** @type {const} */ ({ ok: true, budget, cut: budget < want, m });
  });
  if (r.busy) throw new Error(`замок ${path.join(dirOf(dataDir), 'hold.lock')} занят дольше ${LOCK_WAIT_MS / 1000} с`);
  return /** @type {any} */ (r.value);
}

/**
 * Резерв на пачку (t2134): сумма «в худшем случае» целиком или отказ — урезать нельзя, пачка не ограничивается бюджетом по ходу.
 * Ответ: { ok: true, m } — резерв лежит; { ok: false, m } — остатка меньше суммы. Замок не взят — исключение, как у reserve.
 * @param {string} dataDir @param {{ id: string, stamp: string, amount: number, pid: number, project: string, model: string }} o @param {number} [now]
 * @returns {{ ok: boolean, m: ReturnType<typeof monthOf> }}
 */
function reserveExact(dataDir, o, now = Date.now()) {
  const r = locked(dataDir, () => {
    settleDeadLocked(dataDir, now);
    const m = monthOf(dataDir, now);
    const amount = cents(Math.max(Number(o.amount) || 0, MIN_BUDGET));
    if (m.over || m.left < amount) return { ok: false, m };
    fs.mkdirSync(holdDir(dataDir), { recursive: true });
    const f = holdFile(dataDir, o.id, o.stamp);
    const tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: now, id: o.id, stamp: o.stamp, budget: amount, pid: o.pid, project: o.project, model: o.model, kind: 'batch' }));
    fs.renameSync(tmp, f);
    return { ok: true, m };
  });
  if (r.busy) throw new Error(`замок ${path.join(dirOf(dataDir), 'hold.lock')} занят дольше ${LOCK_WAIT_MS / 1000} с`);
  return /** @type {any} */ (r.value);
}

/** Снять резерв: строка расхода прогона уже в журнале. @param {string} dataDir @param {string} id @param {string} stamp */
function release(dataDir, id, stamp) {
  try { fs.unlinkSync(holdFile(dataDir, id, stamp)); } catch {}
}

/**
 * Прогон кончился без своей строки расхода (оборвался, погашен окном): резерв → строка без цены с оценкой по бюджету.
 * Ответ — оценка в долларах или null, если резерва нет (прогон сам записал строку или резерва не было). Замок занят — null, резерв остаётся в сумме.
 * Окно (главный процесс) передаёт короткий wait: замок занят — резерв остаётся, его закроет следующий подсчёт (процесс прогона мёртв).
 * @param {string} dataDir @param {string} id @param {string} stamp @param {string} [kind] @param {number} [wait]
 */
function settle(dataDir, id, stamp, kind = 'interrupted', wait = LOCK_WAIT_MS) {
  const f = holdFile(dataDir, id, stamp);
  const r = locked(dataDir, () => {
    let h = null;
    try { h = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
    if (!h || !(Number(h.budget) > 0)) { try { fs.unlinkSync(f); } catch {} return null; }
    return settleOne(dataDir, { ...h, id, stamp, budget: Number(h.budget), file: f }, kind);
  }, wait);
  return r.busy ? null : r.value;
}

/**
 * Прогон по подписке — строкой в sub.jsonl (для строки «по подписке N прогонов»). Ответ — '' или причина сбоя записи.
 * @param {string} dataDir @param {{ id: string, agent: string, status: string }} o
 */
function subAdd(dataDir, o) {
  try {
    fs.mkdirSync(dirOf(dataDir), { recursive: true });
    fs.appendFileSync(path.join(dirOf(dataDir), 'sub.jsonl'), `${JSON.stringify({ at: Date.now(), automation: o.id, agent: o.agent, status: o.status })}\n`);
    return '';
  } catch (e) { return e instanceof Error ? e.message : String(e); }
}

/**
 * Один раз за месяц и величину лимита: первый вызов создаёт отметку и отвечает true, следующие — false.
 * Лимит сменили — отметка другая, предупреждение может уйти снова. Файл создаётся с wx: два прогона разом не пошлют два сообщения.
 * @param {string} dataDir @param {{ key: string, limit: number }} m @param {'warn' | 'over'} kind
 */
function once(dataDir, m, kind) {
  try {
    fs.mkdirSync(dirOf(dataDir), { recursive: true });
    fs.closeSync(fs.openSync(path.join(dirOf(dataDir), `${kind}-${m.key}-${m.limit}.flag`), 'wx'));
    return true;
  } catch { return false; }
}

module.exports = { DIR, LIMIT_DEFAULT, LIMIT_MAX, WARN_SHARE, MIN_BUDGET, limitOf, limitSet, checkLimit, setLimit, rowsSince, month, reserve, reserveExact, release, settle, holds, subAdd, once, monthStart, monthKey };
