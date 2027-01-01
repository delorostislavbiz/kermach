// @ts-check
// A job of the "request" kind (t1519; spec "credit jobs", item 2): one request to the model without an agent and without tools; the answer is a file
// cN.answer.md next to the job, and the price is a line in <data>/credits/journal.jsonl (the same journal as for a tab on credits and for Limits).
// The key comes from Settings, "API credits": the same helper command that Claude gets prints it (main\api-key.js helper()).
// The key lives only in the memory of this process: it does not reach a file, the children's environment or the journal.
// The "as a batch" flag (batch: yes) uses the Batch API: -50% of the price, an answer within a day. A run sends the batch and writes batch_id into the header;
// the next run of the same job (or kermach credits fetch) fetches the answer when the batch is ready; run --wait waits by itself.
// The API address for probes on a fake server is the variable KERMACH_CREDITS_API (default https://api.anthropic.com).
'use strict';
const fs = require('fs');
const path = require('path');
const origin = require('./origin.js');
const own = require('../roadmap/own-files.js');

/** Job model aliases to API names. Anything else (claude-...) goes as it is. */
const MODEL_ID = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' };
/** The job effort written in Russian maps to output_config.effort. */
const EFFORT_EN = { низкое: 'low', среднее: 'medium', высокое: 'high' };
/**
 * Prices, $ per million tokens: input, output, cache read, cache write (5 min). Derived from modelUsage.costUSD of the Claude Code results
 * (spikes\t1355-credits, spikes\t1518-job): Haiku 5.5 exactly from two lines, Sonnet 5.5 by a decision from three lines.
 * Opus 5.5 is Anthropic's price list (https://platform.claude.com/docs/en/about-claude/pricing, the table in the credits study notes); both costUSD lines of
 * opus from spikes/credits-lean give it exactly, and the t2141 probe checks it.
 * If a model is not in the table, the journal line has unpriced: true and the tokens; we do not invent a price.
 */
const PRICE = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, write: 0.125 },
  'claude-sonnet-5-5': { in: 2, out: 10, read: 0.2, write: 2.5 },
  'claude-opus-5-5': { in: 4, out: 20, read: 0.2, write: 5 },
};
/** The batch discount (Batch API). */
const BATCH_OFF = 0.5;
const MAX_TOKENS = 16000;
/** Job files in a request: each up to 200 KB, 600 KB in all. */
const FILE_MAX = 200 * 1024;
const FILES_MAX = 600 * 1024;
const WAIT_STEP = 60 * 1000;

const API_REAL = 'https://api.anthropic.com';
/** The local probe address: only http://127.0.0.1[:port][/path], otherwise the API key would go to a foreign server (t1805, as t1746). */
const LOCAL = /^http:\/\/127\.0\.0\.1(:\d+)?(\/|$)/;
const api = () => {
  const own = String(process.env.KERMACH_CREDITS_API || '').trim();
  return (LOCAL.test(own) ? own : API_REAL).replace(/\/+$/, '');
};

/**
 * A full address (the batch results_url is stored on disk) is allowed only on the same server as the other requests:
 * https://api.anthropic.com or the local probe address. A foreign one is refused before the key is sent (t1805). @param {string} p @returns {string}
 */
function fullUrl(p) {
  let u;
  try { u = new URL(p); } catch { throw new Error('адрес API не разобран — ключ не отправлен'); }
  const b = new URL(api());
  if (u.protocol !== b.protocol || u.host !== b.host || u.username || u.password) throw new Error(`адрес ${u.protocol}//${u.host} — не сервер API ${b.host}, ключ не отправлен`);
  return u.href;
}

/** @param {string} m */
const modelId = (m) => MODEL_ID[/** @type {'haiku'} */ (String(m || 'haiku').toLowerCase())] || String(m || 'haiku');

/**
 * The price by the answer tokens. @param {string} model the API name @param {any} u usage @param {boolean} batch
 * @returns {{ cost: number, priced: boolean }}
 */
function price(model, u, batch) {
  const p = PRICE[/** @type {'claude-haiku-5-5'} */ (model)];
  if (!p || !u) return { cost: 0, priced: false };
  const n = (/** @type {any} */ v) => Number(v) || 0;
  const usd = (n(u.input_tokens) * p.in + n(u.output_tokens) * p.out + n(u.cache_read_input_tokens) * p.read + n(u.cache_creation_input_tokens) * p.write) / 1e6;
  return { cost: Math.round(usd * (batch ? BATCH_OFF : 1) * 1e8) / 1e8, priced: true };
}

/**
 * The key from "API credits": the helper command prints it to stdout. The Kermach window is not needed.
 * It works outside of the project: a short name in it is a program of the system, not a file of the folder.
 * @param {string} dataDir @returns {Promise<string>}
 */
function apiKey(dataDir) {
  const ak = require('../../dist/main/api-key');
  ak.init(dataDir);
  const cmd = ak.helper();
  if (!cmd) return Promise.reject(new Error('ключ API не задан: «Настройки» → «Кредиты API»'));
  const { exec } = require('child_process');
  const shell = process.platform === 'win32' ? require('../../dist/main/find-program').cmdExe() : undefined;
  return new Promise((resolve, reject) => {
    exec(cmd, { cwd: ak.helperDir(), shell, windowsHide: true, timeout: 30000, env: ak.cleanEnv(), maxBuffer: 1024 * 1024 }, (e, out) => {
      const k = String(out || '').trim();
      if (e || !k) reject(new Error(`команда ключа «Кредиты API» не выдала ключ${e ? `: ${String(e.message).split('\n')[0].slice(0, 200)}` : ''}`));
      else resolve(k);
    });
  });
}

/**
 * A request to the API. An API error becomes readable text without the key. @param {string} key @param {string} method @param {string} p
 * @param {any} [body] @param {boolean} [raw] text instead of JSON (batch results are JSONL)
 * @returns {Promise<any>}
 */
async function call(key, method, p, body, raw) {
  const url = /^[a-z][a-z0-9+.-]*:/i.test(p) ? fullUrl(p) : `${api()}${p.startsWith('/') ? p : `/${p}`}`;
  const r = await fetch(url, {
    method,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  const text = await r.text();
  if (!r.ok) {
    let msg = text.slice(0, 300);
    try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error.type)) || msg; } catch { /* not JSON */ }
    throw new Error(`API ${r.status}: ${msg}`);
  }
  if (raw) return text;
  return JSON.parse(text);
}

/** The request text: the title, the job text, the job files. @param {string} dir @param {import('./main').Job} j @param {(v: string) => string[]} list */
function userText(dir, j, list) {
  const body = j.body.replace(/^# [^\n]*\n?/, '').trim();
  const parts = [j.head.title, body];
  let total = 0;
  for (const f of list(j.head.files)) {
    const abs = path.resolve(dir, f);
    const away = () => new Error(`файл ${f} вне папки проекта`);
    if (own.outside(path.relative(dir, abs))) throw away();
    let st;
    let here;
    try { st = fs.statSync(abs); here = own.inside(dir, abs); } catch { throw new Error(`файла ${f} нет`); }
    if (!here) throw away();
    if (st.size > FILE_MAX) throw new Error(`файл ${f} больше ${FILE_MAX / 1024} КБ`);
    total += st.size;
    if (total > FILES_MAX) throw new Error(`файлы задания вместе больше ${FILES_MAX / 1024} КБ`);
    parts.push(`Файл ${f}:\n\`\`\`\n${fs.readFileSync(abs, 'utf8')}\n\`\`\``);
  }
  return parts.filter(Boolean).join('\n\n');
}

/** The model answer becomes text. @param {any} msg */
const answerText = (msg) => (Array.isArray(msg && msg.content) ? msg.content : []).filter((/** @type {any} */ c) => c && c.type === 'text').map((/** @type {any} */ c) => c.text).join('\n\n').trim();

/**
 * A spending journal line: as for a tab on credits, plus job, kind request|batch and the tokens.
 * @param {string} dataDir @param {any} row
 */
function journal(dataDir, row) {
  try {
    fs.mkdirSync(path.join(dataDir, 'credits'), { recursive: true });
    fs.appendFileSync(path.join(dataDir, 'credits', 'journal.jsonl'), `${JSON.stringify(row)}\n`);
  } catch { /* the journal is secondary; the price is in the job too */ }
}

/**
 * The answer is ready: the file cN.answer.md, a journal line, the result in the header. The price is added to the one that is in the header at that moment. For a batch j is
 * the job as it was before the server was asked: when its batch_id is not in the header any more, the answer was taken by another, and nothing is added or changed.
 * @param {any} store main.js @param {string} dir @param {import('./main').Job} j @param {any} msg @param {string} dataDir @param {boolean} batch
 */
function finish(store, dir, j, msg, dataDir, batch) {
  const model = String((msg && msg.model) || modelId(j.head.model));
  const { cost, priced } = price(modelId(j.head.model), msg && msg.usage, batch);
  const text = answerText(msg);
  const answer = path.join(store.root(dir), `${j.id}.answer.md`);
  own.write(...own.placeOf(answer), `${text}\n`);
  const u = (msg && msg.usage) || {};
  /** Up to 7 decimals: a short Haiku request costs hundredths of a cent, and with 4 decimals it would be recorded as 0. @param {any} was */
  const plus = (was) => String(Math.round(((Number(was) || 0) + cost) * 1e7) / 1e7);
  let total = plus(j.head.cost);
  /** @type {Record<string, string> | null} */
  let taken = null;
  const cut = msg && msg.stop_reason === 'max_tokens' ? ' (обрезан: кончился max_tokens)' : '';
  const status = text ? 'прошло' : 'не прошло';
  const result = text ? `ответ — ${j.id}.answer.md${cut}` : `не прошло: модель вернула пустой ответ (${(msg && msg.stop_reason) || '?'})`;
  // t1574 (no. 10): the header first (it erases batch_id), then the journal. If the header was not written for a batch, batch_id is intact and the next fetch
  // will record the spending itself; a journal line now would record the same spending twice. An ordinary request cannot be fetched a second time, so its spending is written anyway.
  /** @type {unknown} */
  let err = null;
  origin.ran(dir, dataDir, j.id, { ok: !!text });
  try {
    store.patchHead(j.file, (/** @type {Record<string, string>} */ h) => {
      if (batch && (h.batch_id || '') !== (j.head.batch_id || '')) { taken = h; return {}; }
      total = plus(h.cost);
      return { status, result, cost: total, batch_id: '', closed: store.stamp() };
    });
  } catch (e) { err = e || new Error('шапка не записана'); }
  const theirs = /** @type {Record<string, string> | null} */ (taken);
  if (theirs) return { id: j.id, status: theirs.status, result: theirs.result || '', cost: theirs.cost || '0', runCost: 0, priced, answer, model };
  if (!err || !batch) {
    journal(dataDir, { at: Date.now(), project: dir, session: '', model, cost, kind: batch ? 'batch' : 'request', job: j.id,
      tokens: { in: u.input_tokens || 0, out: u.output_tokens || 0, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0 },
      ...(priced ? {} : { unpriced: true }) });
  }
  if (err) throw err;
  return { id: j.id, status, result, cost: total, runCost: cost, priced, answer, model };
}

/**
 * Run a "request": an ordinary one gives the answer at once; as a batch it sends the batch (or fetches a ready one).
 * @param {any} store main.js @param {string} dir @param {string} id
 * @param {{ dataDir: string, wait?: boolean, out?: (s: string) => void }} opt
 * @returns {Promise<{ id: string, status: string, result: string, cost: string, runCost?: number, priced?: boolean, answer?: string, model?: string, pending?: boolean, batchId?: string }>}
 */
async function ask(store, dir, id, opt) {
  const j0 = store.get(dir, id);
  if (j0.head.kind !== 'запрос') throw new Error(`${id}: вид «${j0.head.kind}» — это не «запрос»`);
  if (!opt.dataDir) throw new Error('нет папки данных Kermach');
  const unlock = lock(store, dir, id);
  try {
    return await askLocked(store, dir, id, opt);
  } finally { unlock(); }
}

/**
 * The job lock cN.lock (t1574, no. 9): a second run of the same "request" is refused as already running, not run as a second paid request.
 * A "request" job writes no process id into the header (t1559), so the lock is a separate file holding the owner's pid and start time.
 * If the owner died or the pid belongs to another program, the lock is abandoned and we remove it. The "already running" error carries code BUSY: do not touch the header.
 * @param {any} store @param {string} dir @param {string} id @returns {() => void} releases the lock
 */
function lock(store, dir, id) {
  const file = path.join(store.root(dir), `${id}.lock`);
  // Before anything is paid: there must be a place for the answer.
  own.stays(...own.placeOf(path.join(store.root(dir), `${id}.answer.md`)));
  const me = JSON.stringify({ pid: process.pid, at: store.selfStart() });
  /** @param {any} pid */
  const busy = (pid) => Object.assign(new Error(`${id} уже идёт (процесс ${pid || '?'}) — второй запуск не отправлю`), { code: 'BUSY' });
  for (let n = 0; n < 3; n++) {
    try {
      own.create(...own.placeOf(file), me);
      return () => { try { if (fs.readFileSync(file, 'utf8') === me) fs.unlinkSync(file); } catch { /* already released */ } };
    } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') throw e;
    }
    /** @type {any} */
    let o = null;
    try { o = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* being written right now, or corrupt */ }
    if (!o) {
      // A file just created and still empty means an owner exists; an old corrupt one (over 10 s) is abandoned.
      let age = Infinity;
      try { age = Date.now() - fs.statSync(file).mtimeMs; } catch { continue; }
      if (age < 10000) throw busy('');
    } else if (o.pid === process.pid || store.procState(o.pid, o.at) !== 'no') throw busy(o.pid); // t1876: the start time cannot be learned, so the lock is held and a second paid request does not go out
    try { fs.unlinkSync(file); } catch { /* someone else removed it */ }
  }
  throw busy('');
}

/**
 * The effort of a "request" (t1675) is output_config.effort, as for batches (t1563). If not set, low: for Sonnet 5.5 without the field it is high, and thinking
 * counts toward MAX_TOKENS and is billed as output. Haiku without an explicit effort gets no field, as before: a live run did not check the field on Haiku.
 * @param {string} model @param {any} effort @returns {{ output_config?: { effort: string } }}
 */
function effortParam(model, effort) {
  const e = EFFORT_EN[/** @type {'низкое'} */ (String(effort || '').trim())] || '';
  if (!e && /haiku/i.test(model)) return {};
  return { output_config: { effort: e || 'low' } };
}

/** ask under the lock: the header is re-read, because the batch could have gone out while we waited. @param {any} store @param {string} dir @param {string} id @param {any} opt */
async function askLocked(store, dir, id, opt) {
  const j = store.get(dir, id);
  const h = j.head;
  if (h.batch_id) return fetchLocked(store, dir, id, opt);
  const other = origin.refusal(dir, opt.dataDir, j);
  if (other) {
    store.patchHead(j.file, { status: 'не прошло', result: `не прошло: ${other}`, closed: store.stamp() });
    throw new Error(other);
  }
  const batch = h.batch === 'да';
  const model = modelId(h.model);
  const params = { model, max_tokens: MAX_TOKENS, ...effortParam(model, h.effort), messages: [{ role: 'user', content: userText(dir, j, store.list) }] };
  const key = await apiKey(opt.dataDir);
  origin.ran(dir, opt.dataDir, id, { queued: false });
  store.patchHead(j.file, { status: 'идёт', result: '', closed: '' });
  try {
    if (!batch) {
      const msg = await call(key, 'POST', '/v1/messages', params);
      return finish(store, dir, store.get(dir, id), msg, opt.dataDir, false);
    }
    const b = await call(key, 'POST', '/v1/messages/batches', { requests: [{ custom_id: id, params }] });
    if (!b || !b.id) throw new Error('API не вернул номер пакета');
    store.patchHead(j.file, { batch_id: String(b.id), result: `пакет ${b.id} отправлен, ответ в течение суток — kermach credits fetch` });
    if (opt.out) opt.out(`пакет ${b.id} отправлен\n`);
    return opt.wait ? fetchLocked(store, dir, id, opt) : { id, status: 'идёт', result: `пакет ${b.id} отправлен`, cost: h.cost || '0', pending: true, batchId: String(b.id) };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    store.patchHead(j.file, { status: 'не прошло', result: `не прошло: ${m.replace(/[\r\n]+/g, ' ').slice(0, 300)}`, closed: store.stamp() });
    throw e;
  }
}

/**
 * Fetch the batch answer: if ready, the file and the journal; if not, "running". wait means polling once a minute until it is ready.
 * @param {any} store @param {string} dir @param {string} id @param {{ dataDir: string, wait?: boolean, out?: (s: string) => void, step?: number }} opt
 */
async function fetchOne(store, dir, id, opt) {
  const unlock = lock(store, dir, id);
  try {
    return await fetchLocked(store, dir, id, opt);
  } finally { unlock(); }
}

/** fetchOne under the lock: two fetches of one batch at once would record the spending twice. @param {any} store @param {string} dir @param {string} id @param {any} opt */
async function fetchLocked(store, dir, id, opt) {
  const j = store.get(dir, id);
  const bid = j.head.batch_id;
  if (!bid) throw new Error(`${id}: пакета нет — задание не отправлялось пакетом или ответ уже забран`);
  const key = await apiKey(opt.dataDir);
  for (;;) {
    const b = await call(key, 'GET', `/v1/messages/batches/${encodeURIComponent(bid)}`);
    if (b.processing_status === 'ended') {
      if (!b.results_url) throw new Error(`пакет ${bid} закончен, но адреса результатов нет`);
      const lines = String(await call(key, 'GET', b.results_url, undefined, true)).split('\n').filter((l) => l.trim());
      /** @type {any} */
      let row = null;
      for (const l of lines) { try { const r = JSON.parse(l); if (r.custom_id === id) row = r; } catch { /* a corrupt line */ } }
      const r = row && row.result;
      if (!r || r.type !== 'succeeded') {
        const why = !r ? 'нет строки задания в результатах' : r.type === 'errored' ? `ошибка: ${(r.error && r.error.error && r.error.error.message) || (r.error && r.error.message) || 'нет текста'}` : r.type;
        const result = `не прошло: пакет ${bid} — ${why}`.slice(0, 400);
        store.patchHead(j.file, { status: 'не прошло', result, batch_id: '', closed: store.stamp() });
        return { id, status: 'не прошло', result, cost: j.head.cost || '0' };
      }
      return finish(store, dir, j, r.message, opt.dataDir, true);
    }
    if (!opt.wait) return { id, status: 'идёт', result: `пакет ${bid} ещё не готов (${b.processing_status || '?'})`, cost: j.head.cost || '0', pending: true, batchId: bid };
    if (opt.out) opt.out(`пакет ${bid}: ${b.processing_status || '?'}, жду\n`);
    await new Promise((res) => setTimeout(res, opt.step || WAIT_STEP));
  }
}

/** All sent batches of the project: fetch the ready ones. @param {any} store @param {string} dir @param {{ dataDir: string }} opt */
async function fetchAll(store, dir, opt) {
  const out = [];
  for (const j of store.read(dir)) {
    if (j.error || !j.head.batch_id) continue;
    try { out.push(await fetchOne(store, dir, j.id, { ...opt, wait: false })); } catch (e) { out.push({ id: j.id, status: 'ошибка', result: e instanceof Error ? e.message : String(e), cost: j.head.cost || '0' }); }
  }
  return out;
}

// call and apiKey are for batches (batch.js, t1367): the same key and the same API client; there is no second one.
module.exports = { finish, lock, ask, fetchOne, fetchAll, price, modelId, effortParam, PRICE, MODEL_ID, call, apiKey };
