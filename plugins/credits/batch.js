// @ts-check
// Batches (t1367, phase f17; spec of the batch plugin, "How it works"): many requests in one Message Batch on top of "Credits".
// The key, the API address and the request come only from request.js (apiKey, call): there is no second key and no second Batches API client.
// A batch is one or more server packages (split by 100,000 requests and 256 MB), and it is one row in the list.
// Each piece (a file, a card, a line) is a request with custom_id r1, r2...; the map "id to piece" is in the batch list.
// The project's batch list is <data>\plugins-data\batch\<project>.json; the spending is <data>\plugins-data\batch\spend.jsonl
// and a line with kind: batch in <data>\credits\journal.jsonl (counted by "Spent this month" and by the remaining credit grants of the "Credits" panel).
// Results are in <project>\.kermach\batch\<batch>\: results\<id>-<piece>.md, results.jsonl (raw server lines), the summary file (a Russian-named .md),
// requests.jsonl (the sent requests, for "Repeat" and "Send the rest"). The folder .kermach/batch/ goes into the project's .gitignore at the first batch.
// Server polling is poll(): main.js calls it when a project window opens and every 5 minutes; if the window is closed nothing is lost.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const request = require('./request');
const own = require('../roadmap/own-files.js');

const DIR = path.join('.kermach', 'batch');
/** Server package limits (the batch-processing documentation, "Batch limitations"); the bytes leave a margin for the request wrapper. */
const LIMIT_COUNT = 100000;
const LIMIT_BYTES = 255 * 1024 * 1024;
/** Results stay on the server for 29 days from package creation; warn 3 days ahead. */
const KEEP_DAYS = 29;
const WARN_DAYS = 3;
const DAY = 86400000;
/** Web search costs $10 per 1000, and the batch discount does not apply to it (investigation t1365). */
const SEARCH_USD = 0.01;
const SEARCH_MAX_USES = 5;
/** The default batch model is sonnet (spec, wizard step 3). */
const MODEL_DEF = 'sonnet';
/**
 * The default answer limit (t1563). In Claude 5 thinking is always on and counts toward max_tokens: with 1500 on Sonnet 5.5
 * 53 answers out of 140 went entirely into thinking (the live batch "Kermach review", 02.11). The limit is the answer plus thinking, with a margin.
 */
const MAX_TOKENS_DEF = 8000;
/**
 * The thinking depth is output_config.effort (t1563): low | medium | high; a batch defaults to low (for Sonnet 5.5 without the field it is high).
 * We do not send thinking: { type: 'disabled' }: Sonnet 5.5 and Opus 5.5 answer it with 400.
 */
const EFFORTS = ['low', 'medium', 'high'];
const EFFORT_DEF = 'low';
/** "Approximately": this many output tokens (thinking and text) per answer by effort, at most max_tokens. */
const TYPICAL_OUT = { low: 800, medium: 1500, high: 2500 };
/** Characters per token for the price estimate (t1563): a live batch of code averaged 2.17; "approximately" uses 2.2, "worst case" uses 2 and 100 wrapper tokens per request. */
const CHARS_TYPICAL = 2.2;
const CHARS_WORST = 2;
const REQ_OVERHEAD = 100;
/** Dense text (base64, long lines without spaces) is about 1.3 characters per token; in the worst case we count a character as a token. */
const DENSE = /[A-Za-z0-9+\/=_-]{80,}/g;
/** A file piece is up to 200 KB, as for a "request" (request.js). */
const FILE_MAX = 200 * 1024;
/** The "worst case" price threshold, $: above it, sending needs a confirmation number issued by estimate (spec, 6a). */
const THRESHOLD_DEF = 5;
/** Folder walk by mask: the most entries allowed and which folders to skip. */
const WALK_MAX = 20000;
const SKIP_DIRS = new Set(['.git', 'node_modules', '.kermach']);
/** Secrets (spec, "Secrets"): by name and by content. \bsk- with a word boundary, otherwise task-, desk-, risk- would match. */
const SECRET_NAME = /^(\.env.*|.*\.kdbx|.*\.key|.*\.pem|id_rsa.*|secrets.*)$/i;
const SECRET_TEXT = /sk-ant-|\bsk-[A-Za-z0-9]|ghp_|-----BEGIN [A-Z ]*PRIVATE KEY-----|password=/;

/** @typedef {{ name: string, file?: string, text: string }} Piece */
/**
 * @typedef {{ cid: string, name: string, file?: string, state: string, out?: string, stop?: string, error?: string, cost?: number, searches?: number, thinkOnly?: boolean }} Item
 * state (a Russian word in the code): waiting, done, error, expired, canceled, unfinished (pause_turn), refusal, truncated (max_tokens)
 * thinkOnly means truncated without a single line of text: the whole limit went to the model's thinking (t1563)
 */
/** @typedef {{ batch: string, ids: string[], status: string, fetched: boolean, expires_at?: string, results_url?: string, error?: string }} Part */
/**
 * @typedef {{ id: string, name: string, created: number, model: string, maxTokens: number, effort?: string, web: boolean, state: string, canceled?: boolean,
 *   from?: string, kind?: string, auto?: { id: string, stamp: string, worst: number }, lost?: boolean, parts: Part[], items: Item[], cost: number, searches: number, priced: boolean, notified?: boolean, done?: number, error?: string }} Pack
 * state (a Russian word in the code): running, canceling, done, canceled
 * auto is an automation batch (t2137): its run and its "worst case" estimate; lost means the results were deleted on the server and the price is unknown
 */

const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
const ymd = (/** @type {number} */ ms) => { const d = new Date(ms); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const stampOf = (/** @type {number} */ ms) => { const d = new Date(ms); return `${ymd(ms)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const r8 = (/** @type {number} */ n) => Math.round(n * 1e8) / 1e8;

/** The project list file name: folder name plus a path hash, so two projects with the same name get different lists. @param {string} dir */
function projectKey(dir) {
  const abs = path.resolve(dir);
  const base = path.basename(abs).replace(/[^\w.-]+/g, '_').slice(0, 40) || 'project';
  return `${base}-${crypto.createHash('sha1').update(abs.toLowerCase()).digest('hex').slice(0, 10)}`;
}

/** The plugin folder in the Kermach data. @param {string} dataDir */
const home = (dataDir) => path.join(dataDir, 'plugins-data', 'batch');
/** @param {string} dataDir @param {string} dir */
const listFile = (dataDir, dir) => path.join(home(dataDir), `${projectKey(dir)}.json`);

/** The project's batches; empty if there is no file. @param {string} dataDir @param {string} dir @returns {Pack[]} */
function load(dataDir, dir) {
  try {
    const j = JSON.parse(fs.readFileSync(listFile(dataDir, dir), 'utf8'));
    return Array.isArray(j && j.packs) ? j.packs : [];
  } catch { return []; }
}

/** @param {string} dataDir @param {string} dir @param {Pack[]} packs */
function save(dataDir, dir, packs) {
  fs.mkdirSync(home(dataDir), { recursive: true });
  const f = listFile(dataDir, dir);
  fs.writeFileSync(`${f}.tmp`, `${JSON.stringify({ v: 1, project: path.resolve(dir), packs }, null, 2)}\n`);
  fs.renameSync(`${f}.tmp`, f);
}

/** A pause without the event loop: the list lock is held for milliseconds. @param {number} ms */
const pause = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* no pause */ } };
/** The process is alive. EPERM means alive but foreign. @param {number} pid */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; } };

/**
 * The lock of the project's batch list (t2137): read, change, write, with no pauses inside. Different processes change the list: the window, a Scheduler task,
 * the kermach batch command, an automation run. It is held for milliseconds; one older than 10 s is abandoned.
 * @template T @param {string} dataDir @param {string} dir @param {() => T} fn @returns {T}
 */
function withList(dataDir, dir, fn) {
  fs.mkdirSync(home(dataDir), { recursive: true });
  const f = `${listFile(dataDir, dir)}.lock`;
  const until = Date.now() + 15000;
  let fd = -1;
  for (;;) {
    try { fd = fs.openSync(f, 'wx'); break; } catch (e) {
      // EPERM, EACCES: on Windows a file answers this way while another process is deleting it.
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code)) throw e;
      try { if (Date.now() - fs.statSync(f).mtimeMs > 10000) fs.unlinkSync(f); } catch { /* already released */ }
      if (Date.now() >= until) throw new Error('список пачек занят другим процессом');
      pause(20);
    }
  }
  try { return fn(); } finally {
    try { fs.closeSync(fd); } catch { /* closed */ }
    try { fs.unlinkSync(f); } catch { /* released */ }
  }
}

/** A poll older than this is abandoned, even if another process took its pid. */
const POLL_STALE_MS = 2 * 60 * 60 * 1000;
/**
 * The project poll lock (t2137): only one process asks the server. A second one waits wait ms and leaves empty-handed. If the owner died, the lock is released.
 * The answer is a function that releases the lock, or null. This saves requests; "once" for the price and the notification is held by writing the result under withList.
 * @param {string} dataDir @param {string} dir @param {number} wait @returns {Promise<(() => void) | null>}
 */
async function pollLock(dataDir, dir, wait) {
  fs.mkdirSync(home(dataDir), { recursive: true });
  const f = `${listFile(dataDir, dir)}.poll`;
  const until = Date.now() + wait;
  const token = `${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  for (;;) {
    try {
      fs.writeFileSync(f, JSON.stringify({ pid: process.pid, token }), { flag: 'wx' });
      return () => { try { if (JSON.parse(fs.readFileSync(f, 'utf8')).token === token) fs.unlinkSync(f); } catch { /* released */ } };
    } catch (e) { if (!['EEXIST', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code)) throw e; }
    try {
      const age = Date.now() - fs.statSync(f).mtimeMs;
      let pid = 0;
      try { pid = Number(JSON.parse(fs.readFileSync(f, 'utf8')).pid) || 0; } catch { /* being written, or corrupt */ }
      if (age > POLL_STALE_MS || (pid ? !alive(pid) : age > 10000)) { fs.unlinkSync(f); continue; }
    } catch { /* released by someone else */ }
    if (Date.now() >= until) return null;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** The batch results folder. @param {string} dir @param {string} id */
const packDir = (dir, id) => path.join(dir, DIR, id);

/** A mask becomes a regular expression over a path with /: ** is any folders, * and ? are within a name. @param {string} mask */
function maskRe(mask) {
  let s = '';
  const m = mask.replace(/\\/g, '/').replace(/^\.\//, '');
  for (let i = 0; i < m.length; i++) {
    const ch = m[i];
    if (ch === '*' && m[i + 1] === '*') { i++; if (m[i + 1] === '/') { i++; s += '(?:.*/)?'; } else s += '.*'; continue; }
    if (ch === '*') { s += '[^/]*'; continue; }
    if (ch === '?') { s += '[^/]'; continue; }
    s += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${s}$`, process.platform === 'win32' ? 'i' : '');
}

/** Project files by masks (comma-separated or a list); without * and ? the file is taken as it is. @param {string} dir @param {string | string[]} masks @returns {string[]} paths from the project folder with / */
function expand(dir, masks) {
  const list = (Array.isArray(masks) ? masks : String(masks || '').split(/[,\n]/)).map((s) => s.trim()).filter(Boolean);
  /** @type {string[]} */
  const out = [];
  const wild = list.filter((m) => /[*?]/.test(m));
  for (const m of list.filter((x) => !/[*?]/.test(x))) out.push(m.replace(/\\/g, '/').replace(/^\.\//, ''));
  if (wild.length) {
    const res = wild.map(maskRe);
    // The walk starts from the fixed part of the mask (src/**/*.js gives src), not from the project root: otherwise in a project with large
    // probe folders (TERMINALUS, spikes: 70 thousand files) the mask hits WALK_MAX even though it is narrow itself.
    const bases = [...new Set(wild.map((m) => {
      const segs = m.replace(/\\/g, '/').replace(/^\.\//, '').split('/');
      const fixed = [];
      for (const s of segs.slice(0, -1)) { if (/[*?]/.test(s) || s === '..') break; fixed.push(s); }
      return fixed.join('/');
    }))];
    const roots = bases.includes('') ? [''] : bases.filter((b) => !bases.some((o) => o !== b && b.startsWith(`${o}/`)));
    let seen = 0;
    /** @param {string} rel */
    const walk = (rel) => {
      /** @type {fs.Dirent[]} */
      let ents;
      try { ents = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (++seen > WALK_MAX) throw new Error(`маска захватила больше ${WALK_MAX} записей — сузьте её`);
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(r); } else if (e.isFile() && res.some((re) => re.test(r))) out.push(r);
      }
    };
    for (const r of roots) walk(r);
  }
  return [...new Set(out)];
}

/**
 * Batch pieces: files by masks, board cards, lines. Secret files are skipped (skipped), and they can be sent only one by one,
 * through the allowSecret list.
 * @param {string} dir
 * @param {{ files?: string | string[], cards?: string[], lines?: string | string[], allowSecret?: string[] }} src
 * @returns {{ pieces: Piece[], skipped: { file: string, why: string }[] }}
 */
function collect(dir, src) {
  /** @type {Piece[]} */
  const pieces = [];
  const skipped = [];
  const okSecret = new Set((src.allowSecret || []).map((f) => f.replace(/\\/g, '/')));
  const files = expand(dir, src.files || []);
  for (const c of src.cards || []) {
    if (!/^t\d{1,6}$/.test(c)) throw new Error(`карта — номер вида t12, а не «${c}»`);
    files.push(`.kermach/roadmap/${c}.md`);
  }
  for (const rel of files) {
    const abs = path.resolve(dir, rel);
    const away = () => new Error(`файл ${rel} вне папки проекта`);
    if (own.outside(path.relative(dir, abs))) throw away();
    let st;
    let here;
    try { st = fs.statSync(abs); here = own.inside(dir, abs); } catch { skipped.push({ file: rel, why: 'нет файла' }); continue; }
    if (!here) throw away();
    if (!st.isFile()) { skipped.push({ file: rel, why: 'не файл' }); continue; }
    if (st.size > FILE_MAX) { skipped.push({ file: rel, why: `больше ${FILE_MAX / 1024} КБ` }); continue; }
    const text = fs.readFileSync(abs, 'utf8');
    if (!okSecret.has(rel)) {
      if (SECRET_NAME.test(path.basename(rel))) { skipped.push({ file: rel, why: 'секрет: имя файла' }); continue; }
      if (SECRET_TEXT.test(text)) { skipped.push({ file: rel, why: 'секрет: ключ или пароль в тексте' }); continue; }
    }
    pieces.push({ name: rel, file: rel, text: `Файл ${rel}:\n\`\`\`\n${text}\n\`\`\`` });
  }
  const lines = (Array.isArray(src.lines) ? src.lines : String(src.lines || '').split(/\r?\n/)).map((s) => s.trim()).filter(Boolean);
  lines.forEach((l, i) => pieces.push({ name: `строка ${i + 1}`, text: l }));
  return { pieces, skipped };
}

/**
 * The skip reason (collect writes it in Russian, and the "Batches" wizard compares against it too) in the language say: the "Automations" window, kermach auto, the run history (t2141).
 * @param {string} why @param {(key: string, ru: string, vars?: Record<string, any>) => string} say
 */
function skipWhy(why, say) {
  const big = /^больше (\d+) КБ$/.exec(why);
  if (big) return say('auto.bt.skBig', 'larger than {n} KB', { n: big[1] });
  if (why === 'нет файла') return say('auto.bt.skNone', 'no such file');
  if (why === 'не файл') return say('auto.bt.skNot', 'not a file');
  if (why === 'секрет: имя файла') return say('auto.bt.skName', 'secret: file name');
  if (why === 'секрет: ключ или пароль в тексте') return say('auto.bt.skText', 'secret: key or password in the text');
  return why;
}

/** Page reading (t1368): at most 5 pages per request and 20,000 tokens per page, so the wizard's "worst case" is finite. */
const FETCH_MAX_USES = 5;
const FETCH_MAX_TOKENS = 20000;
/**
 * Request tools on the Anthropic server: web search, page reading and code execution (t1368). Versions without the anthropic-beta header
 * (the web-fetch-tool and code-execution-tool documentation, 02.11.2026). @param {boolean} web @param {boolean} [fetch] @param {boolean} [code]
 */
const toolsOf = (web, fetch, code) => {
  const t = [
    ...(web ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: SEARCH_MAX_USES }] : []),
    ...(fetch ? [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: FETCH_MAX_USES, max_content_tokens: FETCH_MAX_TOKENS }] : []),
    ...(code ? [{ type: 'code_execution_20250825', name: 'code_execution' }] : []),
  ];
  return t.length ? t : undefined;
};

/** The batch effort: low | medium | high; empty means the default, low. @param {any} e @returns {string} */
function effortOf(e) {
  const v = String(e === undefined || e === null ? '' : e).trim().toLowerCase();
  if (!v) return EFFORT_DEF;
  if (!EFFORTS.includes(v)) throw new Error(`усилие — low, medium или high, а не «${e}»`);
  return v;
}

/**
 * Batch requests: the common instruction is a system message with a 1-hour cache mark (a batch runs longer than 5 minutes), and a piece is the human message.
 * output_config.effort is the model's thinking depth (t1563).
 * @param {Piece[]} pieces @param {{ instruction: string, model?: string, maxTokens?: number, effort?: string, web?: boolean, fetch?: boolean, code?: boolean }} o
 */
function build(pieces, o) {
  const model = request.modelId(o.model || MODEL_DEF);
  const maxTokens = Number(o.maxTokens) > 0 ? Math.floor(Number(o.maxTokens)) : MAX_TOKENS_DEF;
  const effort = effortOf(o.effort);
  const instruction = String(o.instruction || '').trim();
  if (!instruction) throw new Error('нужно указание — общий текст для всех запросов');
  const tools = toolsOf(!!o.web, !!o.fetch, !!o.code);
  return pieces.map((p, i) => ({
    custom_id: `r${i + 1}`,
    params: {
      model, max_tokens: maxTokens, output_config: { effort },
      system: [{ type: 'text', text: instruction, cache_control: { type: 'ephemeral', ttl: '1h' } }],
      messages: [{ role: 'user', content: p.text }],
      ...(tools ? { tools } : {}),
    },
  }));
}

/** Splitting into server packages: by count and by body bytes. @param {any[]} reqs @param {{ count?: number, bytes?: number }} [lim] @returns {any[][]} */
function split(reqs, lim = {}) {
  const maxN = lim.count || LIMIT_COUNT;
  const maxB = lim.bytes || LIMIT_BYTES;
  /** @type {any[][]} */
  const out = [];
  let cur = [];
  let bytes = 20;
  for (const r of reqs) {
    const b = Buffer.byteLength(JSON.stringify(r)) + 1;
    if (b + 20 > maxB) throw new Error(`запрос ${r.custom_id} один больше предела пакета`);
    if (cur.length && (cur.length >= maxN || bytes + b > maxB)) { out.push(cur); cur = []; bytes = 20; }
    cur.push(r);
    bytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Batch prices per million tokens: input, output, cache read, cache write for 5 min and for 1 h (twice the input price), already with the batch discount. @param {string} model */
function rates(model) {
  const p = request.PRICE[/** @type {'claude-haiku-5-5'} */ (model)];
  if (!p) return null;
  const off = 0.5;
  return { in: p.in * off, out: p.out * off, read: p.read * off, w5: p.write * off, w1h: p.in * 2 * off };
}

/**
 * The price of one answer from usage: tokens at batch prices, web searches separately, without the discount.
 * @param {string} model @param {any} u @returns {{ cost: number, searches: number, priced: boolean, tokens: { in: number, out: number, read: number, write: number } }}
 */
function priceOf(model, u) {
  const n = (/** @type {any} */ v) => Number(v) || 0;
  const x = u || {};
  const searches = n(x.server_tool_use && x.server_tool_use.web_search_requests);
  const cc = x.cache_creation || {};
  const w1h = n(cc.ephemeral_1h_input_tokens);
  const wAll = n(x.cache_creation_input_tokens);
  const w5 = Math.max(0, wAll - w1h);
  const tokens = { in: n(x.input_tokens), out: n(x.output_tokens), read: n(x.cache_read_input_tokens), write: wAll };
  const p = rates(model);
  const tok = p ? (tokens.in * p.in + tokens.out * p.out + tokens.read * p.read + w5 * p.w5 + w1h * p.w1h) / 1e6 : 0;
  return { cost: r8(tok + searches * SEARCH_USD), searches, priced: !!p, tokens };
}

/** Confirmation numbers for expensive batches: number to the "worst case" amount. They live in the process for 30 minutes. */
const confirms = new Map();

/**
 * Text tokens by length (t1563): dense pieces (base64 and the like) use dense characters per token, the rest use chars.
 * @param {string} text @param {number} chars @param {number} dense
 */
function tokensOf(text, chars, dense) {
  const t = String(text);
  let d = 0;
  for (const m of t.matchAll(DENSE)) d += m[0].length;
  return Math.ceil((t.length - d) / chars + d / dense);
}

/**
 * The number of requests and the approximate price before sending (spec, wizard step 4). Tokens come from the text length (tokensOf).
 * worst means every answer uses the whole max_tokens (thinking counts toward it), input at 2 characters per token plus 100 wrapper tokens per request,
 * the instruction in each request is a 1 h cache write (twice the input price), and max_uses searches per request.
 * The live batch "Kermach review" (t1563): at 3 characters per token the input was underestimated by 28% (1.04 million against 1.45 million tokens),
 * hence $2.10 against the worst case of $2.09; the cache write there was 519 tokens for the whole batch, about $0.001.
 * @param {string} dir @param {any} o
 */
function estimate(dir, o) {
  const { pieces, skipped } = collect(dir, o);
  const model = request.modelId(o.model || MODEL_DEF);
  const maxTokens = Number(o.maxTokens) > 0 ? Math.floor(Number(o.maxTokens)) : MAX_TOKENS_DEF;
  const effort = effortOf(o.effort);
  const instrText = String(o.instruction || '');
  const inTok = pieces.reduce((a, p) => a + tokensOf(p.text, CHARS_TYPICAL, 1.3), 0) + pieces.length * tokensOf(instrText, CHARS_TYPICAL, 1.3);
  const inWorst = pieces.reduce((a, p) => a + tokensOf(p.text, CHARS_WORST, 1) + REQ_OVERHEAD, 0);
  const instrWorst = pieces.length * tokensOf(instrText, CHARS_WORST, 1);
  const p = rates(model);
  const typical = p ? (inTok * p.in + pieces.length * Math.min(maxTokens, TYPICAL_OUT[/** @type {'low'} */ (effort)]) * p.out) / 1e6 : 0;
  // Page reading (t1368): in the worst case each of the FETCH_MAX_USES pages arrives in the input whole, FETCH_MAX_TOKENS tokens.
  const fetchTok = o.fetch ? pieces.length * FETCH_MAX_USES * FETCH_MAX_TOKENS : 0;
  const worst = p ? ((inWorst + fetchTok) * p.in + instrWorst * p.w1h + pieces.length * maxTokens * p.out) / 1e6 + (o.web ? pieces.length * SEARCH_MAX_USES * SEARCH_USD : 0) : 0;
  const threshold = Number(o.threshold) >= 0 && o.threshold !== undefined && o.threshold !== '' ? Number(o.threshold) : THRESHOLD_DEF;
  /** @type {string} */
  let token = '';
  // The model is not in the price table, so we do not know the price and confirmation is always required (otherwise worst = 0 and the threshold never fires).
  if (pieces.length && (worst > threshold || !p)) {
    token = crypto.randomBytes(8).toString('hex');
    confirms.set(token, { worst: r8(worst), model, at: Date.now() });
  }
  return { count: pieces.length, parts: split(build(pieces.length ? pieces : [{ name: '-', text: '-' }], { ...o, instruction: o.instruction || '-' })).length,
    inTokens: inTok, worstInTokens: inWorst + instrWorst, fetchTokens: fetchTok, maxTokens, effort, typical: r8(typical), worst: r8(worst), priced: !!p, model, threshold, needConfirm: !!token, token, skipped, names: pieces.map((x) => x.name) };
}

/** Append .kermach/batch/ to the project's .gitignore if the project is under git and the line is missing; where that is a link, the folder gets one of its own. @param {string} dir */
function ignore(dir) {
  const gi = path.join(dir, '.gitignore');
  const hasGit = fs.existsSync(path.join(dir, '.git'));
  const named = (/** @type {string} */ text) => text.split(/\r?\n/).some((l) => /^\/?\.kermach(\/batch)?\/?\*{0,2}$/.test(l.trim()));
  try { if (named(fs.readFileSync(gi, 'utf8'))) return false; } catch { if (!hasGit) return false; }
  try {
    own.change(dir, '.gitignore', (was) => {
      const text = was || '';
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      return named(text) ? was : `${text}${text && !/\n$/.test(text) ? eol : ''}# Пачки Kermach: в результатах бывает текст исходных файлов${eol}.kermach/batch/${eol}`;
    });
  } catch (e) {
    if (!own.isAway(e)) throw e;
    own.unkept(dir, DIR, 'в результатах пачек бывает текст исходных файлов');
  }
  return true;
}

/** The batch folder name: the date and the name in Latin letters, Cyrillic letters and digits; if taken, with a number. @param {string} dir @param {Pack[]} packs @param {string} name @param {number} now */
function newId(dir, packs, name, now) {
  const slug = String(name || 'пачка').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'пачка';
  const base = `${ymd(now)}-${slug}`;
  for (let n = 1; n < 1000; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!packs.some((p) => p.id === id) && !fs.existsSync(packDir(dir, id))) return id;
  }
  throw new Error('не нашёл свободное имя пачки');
}

/** A piece file in results\: the number comes first, so equal names from different folders do not overwrite each other. @param {Item} it @param {number} i */
const outName = (it, i) => `${String(i + 1).padStart(3, '0')}-${it.name.replace(/[\\/]+/g, '__').replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 80)}.md`;

/**
 * Send a batch: the requests become one or more server packages, an entry in the list, and requests.jsonl in the batch folder.
 * @param {string} dir @param {string} dataDir
 * @param {{ name: string, instruction?: string, model?: string, maxTokens?: number, effort?: string, web?: boolean, files?: any, cards?: string[], lines?: any, allowSecret?: string[],
 *   threshold?: number, confirm?: string, requests?: any[], items?: { name: string, file?: string }[], from?: string, kind?: string, limits?: { count?: number, bytes?: number }, auto?: { id: string, stamp: string, worst: number } }} o
 * @param {{ now?: number, key?: string }} [env]
 * @returns {Promise<Pack & { skipped?: any[] }>}
 */
async function send(dir, dataDir, o, env = {}) {
  const now = env.now || Date.now();
  let reqs = o.requests;
  /** @type {{ name: string, file?: string }[]} */
  let pieces = o.items || [];
  /** @type {any[]} */
  let skipped = [];
  let model = request.modelId(o.model || MODEL_DEF);
  if (!reqs) {
    const c = collect(dir, o);
    if (!c.pieces.length) throw new Error(`нечего отправлять: ни одного куска${c.skipped.length ? `, пропущены: ${c.skipped.map((s) => `${s.file} (${s.why})`).join(', ')}` : ''}`);
    const est = estimate(dir, o);
    if (est.needConfirm) {
      const ok = o.confirm && confirms.get(o.confirm);
      if (!ok || ok.worst < est.worst || ok.model !== est.model || Date.now() - ok.at > 30 * 60000) throw new Error(est.priced ? `цена в худшем случае $${est.worst} выше порога $${est.threshold} — нужно подтверждение суммы (номер из «Посчитать»)` : `цены модели ${est.model} нет в таблице — нужно подтверждение (номер из «Посчитать»)`);
      confirms.delete(o.confirm);
    }
    reqs = build(c.pieces, o);
    pieces = c.pieces.map((p) => ({ name: p.name, ...(p.file ? { file: p.file } : {}) }));
    skipped = c.skipped;
  } else model = String((reqs[0] && reqs[0].params && reqs[0].params.model) || model);
  if (!reqs.length) throw new Error('нечего отправлять');
  const chunks = split(reqs, o.limits);
  const packs = load(dataDir, dir);
  const id = newId(dir, packs, o.name, now);
  const key = env.key || await request.apiKey(dataDir);
  /** @type {Part[]} */
  const parts = [];
  own.folder(dir, path.join(DIR, id, 'results'));
  ignore(dir);
  own.write(dir, path.join(DIR, id, 'requests.jsonl'), `${reqs.map((r) => JSON.stringify(r)).join('\n')}\n`);
  /** @type {Item[]} */
  const items = reqs.map((r, i) => ({ cid: r.custom_id, name: (pieces[i] && pieces[i].name) || r.custom_id, ...(pieces[i] && pieces[i].file ? { file: pieces[i].file } : {}), state: 'ждёт' }));
  /** @type {Pack} */
  const pack = { id, name: String(o.name || id).trim().slice(0, 120) || id, created: now, model, maxTokens: Number(reqs[0].params.max_tokens) || 0,
    effort: String((reqs[0].params.output_config && reqs[0].params.output_config.effort) || ''),
    web: !!(reqs[0].params.tools && reqs[0].params.tools.some((/** @type {any} */ t) => t.name === 'web_search')), state: 'идёт', parts, items, cost: 0, searches: 0, priced: !!rates(model),
    ...(o.from ? { from: o.from, kind: o.kind || 'повтор' } : {}), ...(o.auto ? { auto: o.auto } : {}) };
  try {
    for (const ch of chunks) {
      const b = await request.call(key, 'POST', '/v1/messages/batches', { requests: ch });
      if (!b || !b.id) throw new Error('API не вернул номер пакета');
      parts.push({ batch: String(b.id), ids: ch.map((r) => r.custom_id), status: String(b.processing_status || 'in_progress'), fetched: false, ...(b.expires_at ? { expires_at: String(b.expires_at) } : {}) });
    }
  } catch (e) {
    // Some packages went out: the batch is in the list with what went out, and the rest is marked as an error, so money for what went out is not lost from view.
    if (!parts.length) {
      try { fs.rmSync(pd, { recursive: true, force: true }); } catch { /* let it stay */ }
      // Whether the first package went out (t2134): if the server answered with an error or there was no connection, it did not; otherwise (the link broke, the answer was not read)
      // it is unknown, and the server may have accepted the batch. A scheduled batch does not repeat its slot because of this mark.
      throw posted(e, !notSent(e));
    }
    const sent = new Set(parts.flatMap((p) => p.ids));
    for (const it of items) if (!sent.has(it.cid)) { it.state = 'ошибка'; it.error = `не отправлено: ${e instanceof Error ? e.message : e}`; }
    pack.error = `отправлено ${parts.length} из ${chunks.length} пакетов: ${e instanceof Error ? e.message : e}`;
  }
  // The packages are already on the server: a failure to write the list also counts as "went out" (t2134).
  try {
    // The list is re-read under the lock (t2137): while sending ran, another process's poll could have changed it.
    withList(dataDir, dir, () => { const list = load(dataDir, dir); list.push(pack); save(dataDir, dir, list); });
    writeSummary(dir, pack);
  } catch (e) { throw posted(e, true); }
  return { ...pack, skipped };
}

/** Network codes meaning the request did not reach the server: the connection was not established. */
const NO_LINK = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH'];
/**
 * Sending certainly did not happen (t2134): the server answered with an error (request.call: "API 401: ...") or the connection was not established.
 * A broken link, a timeout, an unreadable answer are not "certain": the server may have accepted the batch. @param {any} e
 */
function notSent(e) {
  if (e instanceof Error && /^API \d{3}:/.test(e.message)) return true;
  const c = e && e.cause;
  return !!(c && (NO_LINK.includes(c.code) || (c.errors && [...c.errors].some((/** @type {any} */ x) => x && NO_LINK.includes(x.code)))));
}
/** An error with the mark batchPosted: true: the package could have gone to the server (t2134). @param {any} e @param {boolean} maybe */
function posted(e, maybe) {
  const err = e instanceof Error ? e : new Error(String(e));
  if (maybe) /** @type {any} */ (err).batchPosted = true;
  return err;
}

/** The line for a truncated answer without text (t1563): in results and in the summary file. */
const THINK_ONLY = 'Ответа нет: весь лимит ушёл на размышления модели — повторите с большим max_tokens или усилием low';

/** The answer text and what happened to it. @param {any} msg */
const textOf = (msg) => (Array.isArray(msg && msg.content) ? msg.content : []).filter((/** @type {any} */ c) => c && c.type === 'text').map((/** @type {any} */ c) => c.text).join('\n\n').trim();

/**
 * Parse a server result line into a batch piece and a file in results\.
 * @param {string} dir @param {Pack} pack @param {any} row
 */
function take(dir, pack, row) {
  const i = pack.items.findIndex((x) => x.cid === row.custom_id);
  if (i < 0) return;
  const it = pack.items[i];
  const r = row.result || {};
  if (r.type === 'succeeded') {
    const msg = r.message || {};
    const pr = priceOf(String(msg.model || pack.model), msg.usage);
    it.cost = pr.cost; it.searches = pr.searches;
    if (!pr.priced) pack.priced = false;
    it.stop = String(msg.stop_reason || '');
    it.state = it.stop === 'pause_turn' ? 'не закончен' : it.stop === 'refusal' ? 'отказ' : it.stop === 'max_tokens' ? 'обрезан' : 'готово';
    const text = textOf(msg);
    // Claude 5 always thinks and thinking counts toward max_tokens: an answer without a text block means the whole limit went to thinking (t1563).
    if (it.state === 'обрезан' && !text) it.thinkOnly = true; else delete it.thinkOnly;
    const think = Number(msg.usage && msg.usage.output_tokens_details && msg.usage.output_tokens_details.thinking_tokens) || 0;
    const note = it.state === 'не закончен' ? '\n\n> Модель не закончила (pause_turn): «Дослать незаконченные» отправит продолжение.\n'
      : it.state === 'отказ' ? '\n\n> Отказ модели (refusal) — показан как есть, повтора нет.\n'
        : it.thinkOnly ? `\n\n> ${THINK_ONLY}${think ? ` (размышления — ${think} из ${pack.maxTokens || think} токенов)` : ''}.\n`
          : it.state === 'обрезан' ? '\n\n> Ответ обрезан: кончился max_tokens. «Повторить обрезанные» отправит их с вдвое большим лимитом.\n' : '';
    it.out = outName(it, i);
    own.write(dir, path.join(DIR, pack.id, 'results', it.out), `${text}\n${note}`);
  } else if (r.type === 'errored') {
    it.state = 'ошибка';
    it.error = String((r.error && r.error.error && r.error.error.message) || (r.error && r.error.message) || (r.error && r.error.type) || 'нет текста').slice(0, 300);
  } else if (r.type === 'expired') it.state = 'истёк';
  else if (r.type === 'canceled') it.state = 'отменён';
  else { it.state = 'ошибка'; it.error = `неизвестный итог ${r.type}`; }
}

/** The batch summary: how many of each. @param {Pack} p */
function counts(p) {
  /** @type {Record<string, number>} */
  const c = {};
  for (const it of p.items) c[it.state] = (c[it.state] || 0) + 1;
  return c;
}

/** The batch summary file (the Russian-named summary .md). @param {string} dir @param {Pack} p */
function writeSummary(dir, p) {
  const c = counts(p);
  const usd = (/** @type {number} */ n) => `$${n.toFixed(n >= 0.1 || n === 0 ? 2 : 6).replace(/0+$/, '').replace(/\.$/, '.00')}`;
  const lines = [`# Пачка «${p.name}»`, '',
    `- Отправлена: ${stampOf(p.created)}, модель ${p.model}, max_tokens ${p.maxTokens}${p.effort ? `, усилие ${p.effort}` : ''}${p.web ? ', веб-поиск' : ''}${p.from ? ` · ${p.kind} пачки ${p.from}` : ''}`,
    `- Пакеты сервера: ${p.parts.map((x) => `${x.batch} (${x.status}${x.fetched ? ', скачан' : ''})`).join(', ') || '—'}`,
    `- Состояние: ${p.state}${p.error ? ` — ${p.error}` : ''}`,
    `- Запросов: ${p.items.length}; ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`,
    `- Цена: ${usd(p.cost)}${p.priced ? '' : p.lost ? ' (не полная: результаты удалены сервером)' : ' (не полная: модели нет в таблице цен, считались только поиски)'} по usage и ценам пачек`,
    `- Веб-поисков: ${p.searches}${p.searches ? ` (${usd(p.searches * SEARCH_USD)}, без скидки пачки)` : ''}`,
    `- Результаты на сервере до ${ymd(p.created + KEEP_DAYS * DAY)}`, '',
    '| № | Кусок | Итог | Файл | Цена |', '|---|---|---|---|---|',
    ...p.items.map((it, i) => `| ${i + 1} | ${it.name.replace(/\|/g, '\\|')} | ${it.state}${it.thinkOnly ? ' — весь лимит ушёл на размышления модели' : ''}${it.error ? `: ${it.error.replace(/\|/g, '/')}` : ''} | ${it.out ? `results/${it.out}` : '—'} | ${it.cost !== undefined ? usd(it.cost) : '—'} |`)];
  const bad = p.items.filter((it) => ['не закончен', 'ошибка', 'истёк', 'отменён'].includes(it.state));
  if (bad.length) lines.push('', `Не закончены: ${bad.map((it) => `${it.name} (${it.state})`).join(', ')}`);
  const cut = p.items.filter((it) => it.state === 'обрезан');
  const thinkN = cut.filter((it) => it.thinkOnly).length;
  if (thinkN) lines.push('', `${THINK_ONLY}: ${thinkN} из ${cut.length} обрезанных без единой строки текста (max_tokens ${p.maxTokens}${p.effort ? `, усилие ${p.effort}` : ''}).`);
  if (cut.length) lines.push('', `Обрезаны: ${cut.length}. «Повторить обрезанные» в окне или kermach batch again ${p.id} truncated [--max-tokens N] [--effort low] — по умолчанию лимит вдвое больше.`);
  own.write(dir, path.join(DIR, p.id, 'итог.md'), `${lines.join('\n')}\n`);
}

/** Whether this batch already has a spending line (a break between writing the line and the list). @param {string} file @param {number} from @param {(r: any) => boolean} same */
const written = (file, from, same) => require('../automations/spend').rowsSince(file, from).some(same);

/**
 * The batch spending line: the plugin's spend.jsonl and the "Credits" journal. Called under the list lock. If this batch already has a line, no second one is written.
 * An automation batch (t2137): the line of the same run (automation, stamp) replaces the estimate line in the monthly limit (spend.monthOf),
 * and is written even at price 0 (the reserve is returned). If the price is incomplete: unpriced and the rest of the estimate, so the limit holds the "worst case". If it was not written,
 * an exception: the batch stays open and the next poll repeats it.
 * @param {string} dataDir @param {string} dir @param {Pack} p @param {number} now
 */
function spend(dataDir, dir, p, now) {
  const c = counts(p);
  const tok = { in: 0, out: 0, read: 0, write: 0 };
  const proj = path.resolve(dir);
  const since = Math.min(p.created, now);
  const row = { at: now, project: proj, pack: p.id, name: p.name, model: p.model, cost: r8(p.cost), searches: p.searches, requests: p.items.length, states: c,
    batches: p.parts.map((x) => x.batch), ...(p.priced ? {} : { unpriced: true }) };
  try {
    const f = path.join(home(dataDir), 'spend.jsonl');
    fs.mkdirSync(home(dataDir), { recursive: true });
    if (!written(f, since, (r) => r.pack === p.id && r.project === proj)) fs.appendFileSync(f, `${JSON.stringify(row)}\n`);
  } catch { /* the journal is secondary */ }
  if (!(p.cost > 0) && !p.auto) return;
  try {
    const f = path.join(dataDir, 'credits', 'journal.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (written(f, since, (r) => r.kind === 'batch' && r.job === p.id && r.project === proj)) return;
    const rest = p.auto && !p.priced ? Math.max(0, r8(p.auto.worst - p.cost)) : 0;
    fs.appendFileSync(f, `${JSON.stringify({ at: now, project: proj, session: '', model: p.model, cost: r8(p.cost), kind: 'batch', job: p.id, tokens: tok,
      ...(p.auto ? { automation: p.auto.id, stamp: p.auto.stamp, ...(p.priced ? {} : { unpriced: true, estimate: rest }) } : {}) })}\n`);
  } catch (e) { if (p.auto) throw e; }
}

/**
 * The results are no longer on the server (t2137): the package is archived, or the server answers 404 / gives no address after 29 days. A young batch with 404 is not the end:
 * a foreign key (the workspace was changed) answers this way too, so we ask later. After 30 days it is the end for any reason.
 * @param {Pack} p @param {any} b @param {string} msg @param {number} now
 */
const gone = (p, b, msg, now) => !!(b && b.archived_at) || (now - p.created > KEEP_DAYS * DAY && (/^API (404|410):/.test(msg) || !!(b && b.processing_status === 'ended' && !b.results_url)))
  || now - p.created > (KEEP_DAYS + 1) * DAY;

/** A package without results: its pieces are errors and the price is unknown. @param {Pack} p @param {Part} part */
function lose(p, part) {
  const ids = new Set(part.ids);
  for (const it of p.items) if (ids.has(it.cid) && it.state === 'ждёт') { it.state = 'ошибка'; it.error = 'результаты удалены сервером (хранятся 29 дней)'; }
  part.fetched = true;
  part.status = 'lost';
  p.lost = true;
  p.priced = false;
  p.error = 'результаты удалены сервером, цена неизвестна';
}

/**
 * Polling: for each running batch ask the server packages; for finished ones download, parse, write the summary, the spending and one notification.
 * The key is taken only if there is something to ask about.
 * t2137: different processes poll (the window, a Scheduler task, kermach batch). Only one asks the server (pollLock); the batch result is written by the one
 * that found it open under the list lock, and the others leave it alone. The notification about an automation batch is shown not by polling but by run.settleBatches.
 * @param {string} dir @param {string} dataDir
 * @param {{ now?: number, key?: string, wait?: number, only?: (p: Pack) => boolean, notify?: (p: Pack, text: string) => void, log?: (m: string) => void }} [o]
 * only is which batches to ask about; wait is how long to wait for another process's poll, ms
 * @returns {Promise<{ checked: number, finished: string[], errors: string[], busy?: boolean }>}
 */
async function poll(dir, dataDir, o = {}) {
  const isOpen = (/** @type {Pack} */ p) => (p.state === 'идёт' || p.state === 'отменяется') && (!o.only || o.only(p));
  const out = { checked: 0, finished: /** @type {string[]} */ ([]), errors: /** @type {string[]} */ ([]) };
  if (load(dataDir, dir).some(isOpen)) {
    const free = await pollLock(dataDir, dir, o.wait === undefined ? 15000 : o.wait);
    if (!free) return { ...out, busy: true };
    try { await pollOpen(dir, dataDir, o, out, isOpen); } finally { free(); }
  }
  // The project window: the result of automation batches goes into the history and a notification (t2137). Without a window a Scheduler task does this.
  if (o.notify) {
    try { await require('../automations/run').settleBatches({ dataDir, project: dir, log: o.log || (() => {}) }); } catch (e) { out.errors.push(`итог пачки автоматизации: ${e instanceof Error ? e.message : e}`); }
  }
  return out;
}

/** The poll itself under the lock. @param {string} dir @param {string} dataDir @param {any} o @param {{ checked: number, finished: string[], errors: string[] }} out @param {(p: Pack) => boolean} isOpen */
async function pollOpen(dir, dataDir, o, out, isOpen) {
  let open = load(dataDir, dir).filter(isOpen);
  if (!open.length) return;
  const now = o.now || Date.now();
  // No key is not the end: we ask later. But once the retention period has passed (t2137; the ordinary one, t2141) the batch is closed even without a key.
  let key = o.key || '';
  let keyErr = '';
  if (!key) {
    try { key = await request.apiKey(dataDir); } catch (e) {
      keyErr = e instanceof Error ? e.message : String(e);
      open = open.filter((p) => gone(p, null, keyErr, now));
      if (!open.length) throw e;
      out.errors.push(keyErr);
    }
  }
  for (const p of open) {
    for (const part of p.parts) {
      if (part.fetched) continue;
      out.checked++;
      /** @type {any} */
      let b = null;
      try {
        if (keyErr) throw new Error(keyErr);
        b = await request.call(key, 'GET', `/v1/messages/batches/${encodeURIComponent(part.batch)}`);
        part.status = String(b.processing_status || part.status);
        if (b.expires_at) part.expires_at = String(b.expires_at);
        if (b.results_url) part.results_url = String(b.results_url);
        delete part.error;
        if (part.status !== 'ended') continue;
        if (!part.results_url) throw new Error(`пакет ${part.batch} закончен, но адреса результатов нет`);
        const text = String(await request.call(key, 'GET', part.results_url, undefined, true));
        const rows = text.split('\n').filter((l) => l.trim());
        own.append(dir, path.join(DIR, p.id, 'results.jsonl'), rows.map((l) => `${l}\n`).join(''));
        for (const l of rows) { try { take(dir, p, JSON.parse(l)); } catch (e) { out.errors.push(`${p.id}: строка результата не разобрана — ${e instanceof Error ? e.message : e}`); } }
        part.fetched = true;
      } catch (e) {
        const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
        if (gone(p, b, msg, now)) { lose(p, part); delete part.error; continue; }
        part.error = msg;
        out.errors.push(`${p.id} · ${part.batch}: ${part.error}`);
      }
    }
    const ended = p.parts.every((x) => x.fetched);
    if (p.auto && ended) {
      // The piece has no line or it was not parsed, so money could have been charged for it: the price is incomplete and the estimate stays in the limit.
      for (const it of p.items) if (it.state === 'ждёт') { it.state = 'ошибка'; it.error = 'сервер не прислал результат этого запроса'; p.priced = false; }
    }
    p.cost = r8(p.items.reduce((a, it) => a + (it.cost || 0), 0));
    p.searches = p.items.reduce((a, it) => a + (it.searches || 0), 0);
    const won = withList(dataDir, dir, () => {
      const packs = load(dataDir, dir);
      const i = packs.findIndex((x) => x.id === p.id);
      // While the network ran, another process finished the batch or it was removed, so our result is redundant.
      if (i < 0 || !(packs[i].state === 'идёт' || packs[i].state === 'отменяется')) return false;
      if (packs[i].canceled) { p.canceled = true; p.state = 'отменяется'; }
      if (ended) {
        p.state = p.canceled ? 'отменена' : 'готово';
        p.done = now;
        p.notified = true;
        spend(dataDir, dir, p, now);
      }
      packs[i] = p;
      save(dataDir, dir, packs);
      return true;
    });
    if (!won) continue;
    writeSummary(dir, p);
    if (!ended) continue;
    out.finished.push(p.id);
    const c = counts(p);
    // Only successful ones count as "done": a truncated answer (max_tokens ran out, possibly during the model's thinking) is not done (live run t1367).
    const ok = c['готово'] || 0;
    const rest = Object.entries(c).filter(([k]) => k !== 'готово').map(([k, v]) => `${k} ${v}`).join(', ');
    const text = p.lost ? `Пачка «${p.name}»: результаты удалены сервером (хранятся ${KEEP_DAYS} дней), цена неизвестна; получено ${ok} из ${p.items.length}`
      : `Пачка «${p.name}» ${p.state === 'отменена' ? 'отменена' : 'готова'}: ${ok} из ${p.items.length}${rest ? ` (${rest})` : ''}, $${p.cost >= 0.01 ? p.cost.toFixed(2) : p.cost}`;
    if (o.log) o.log(text);
    if (p.auto) continue;
    try { if (o.notify) o.notify(p, text); } catch (e) { if (o.log) o.log(`уведомление не показано: ${e instanceof Error ? e.message : e}`); }
  }
}

/** A batch by id. @param {Pack[]} packs @param {string} id */
function find(packs, id) {
  const p = packs.find((x) => x.id === id);
  if (!p) throw new Error(`нет пачки «${id}»`);
  return p;
}

/** Cancel: packages still running get cancel on the server; the next poll downloads the ready answers. @param {string} dir @param {string} dataDir @param {string} id @param {{ key?: string }} [o] */
async function cancel(dir, dataDir, id, o = {}) {
  const packs = load(dataDir, dir);
  const p = find(packs, id);
  if (p.state !== 'идёт') throw new Error(`пачка «${p.name}» не идёт (${p.state})`);
  const key = o.key || await request.apiKey(dataDir);
  let n = 0;
  for (const part of p.parts) {
    if (part.fetched || part.status === 'ended') continue;
    const b = await request.call(key, 'POST', `/v1/messages/batches/${encodeURIComponent(part.batch)}/cancel`);
    part.status = String((b && b.processing_status) || 'canceling');
    n++;
  }
  // Meanwhile another process's poll could have finished the batch (t2137), so we do not overwrite its result.
  const now = withList(dataDir, dir, () => {
    const list = load(dataDir, dir);
    const q = find(list, id);
    if (q.state !== 'идёт') return null;
    for (const x of q.parts) { const mine = p.parts.find((y) => y.batch === x.batch); if (mine && !x.fetched) x.status = mine.status; }
    q.canceled = true;
    q.state = 'отменяется';
    save(dataDir, dir, list);
    return q;
  });
  if (now) writeSummary(dir, now);
  return { id, canceled: n };
}

/** The lines of a JSONL file by custom_id (the last one wins). @param {string} file */
function byCid(file) {
  /** @type {Map<string, any>} */
  const m = new Map();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return m; }
  for (const l of text.split('\n')) { if (!l.trim()) continue; try { const r = JSON.parse(l); if (r && r.custom_id) m.set(r.custom_id, r); } catch { /* a corrupt line */ } }
  return m;
}

/** Which pieces a repeat takes; truncated means the truncated ones (max_tokens), with a larger limit (t1563). */
const AGAIN = { errored: ['ошибка'], expired: ['истёк', 'отменён'], paused: ['не закончен'], truncated: ['обрезан'] };
/** A repeat of truncated pieces without its own limit uses twice the previous one, at least MAX_TOKENS_DEF and at most AGAIN_MAX. */
const AGAIN_MAX = 64000;

/**
 * A new batch from pieces of the previous one: errored are the erroneous ones, expired are the expired and canceled ones (the same requests), paused is a pause_turn continuation:
 * the same request plus the unchanged partial model answer (documentation, "Server tools and the agentic loop"); truncated are the truncated ones
 * again with the limit opt.maxTokens (by default twice the previous one) and the effort opt.effort (by default the previous one, low for old batches).
 * Refusals are not repeated.
 * @param {string} dir @param {string} dataDir @param {string} id @param {'errored'|'expired'|'paused'|'truncated'} what @param {{ key?: string, now?: number }} [env]
 * @param {{ maxTokens?: any, effort?: string }} [opt]
 */
async function again(dir, dataDir, id, what, env = {}, opt = {}) {
  const states = AGAIN[/** @type {'errored'} */ (what)];
  if (!states) throw new Error(`повтор: errored, expired, paused или truncated, а не «${what}»`);
  const mt = opt.maxTokens === undefined || opt.maxTokens === null || String(opt.maxTokens) === '' ? 0 : Number(opt.maxTokens);
  if (mt && !(Number.isInteger(mt) && mt > 0 && mt <= AGAIN_MAX)) throw new Error(`лимит повтора — целое от 1 до ${AGAIN_MAX}, а не «${opt.maxTokens}»`);
  if (Number.isNaN(mt)) throw new Error(`лимит повтора — целое от 1 до ${AGAIN_MAX}, а не «${opt.maxTokens}»`);
  const eff = opt.effort ? effortOf(opt.effort) : '';
  const p = find(load(dataDir, dir), id);
  if (p.state === 'идёт' || p.state === 'отменяется') throw new Error(`пачка «${p.name}» ещё идёт — повтор после итога`);
  const its = p.items.filter((it) => states.includes(it.state));
  if (!its.length) throw new Error(`в пачке «${p.name}» нет кусков: ${states.join(', ')}`);
  const reqs = byCid(path.join(packDir(dir, p.id), 'requests.jsonl'));
  const res = what === 'paused' ? byCid(path.join(packDir(dir, p.id), 'results.jsonl')) : null;
  const out = its.map((it, i) => {
    const r = reqs.get(it.cid);
    if (!r) throw new Error(`нет запроса ${it.cid} в requests.jsonl пачки ${p.id}`);
    const params = JSON.parse(JSON.stringify(r.params));
    if (what === 'truncated') {
      const old = Number(params.max_tokens) || MAX_TOKENS_DEF;
      params.max_tokens = mt || Math.min(AGAIN_MAX, Math.max(MAX_TOKENS_DEF, old * 2));
      // Old batches (before t1563) went without output_config, which for Sonnet 5.5 means high; a repeat uses low unless told otherwise.
      params.output_config = { ...(params.output_config || {}), effort: eff || (params.output_config && params.output_config.effort) || EFFORT_DEF };
    } else {
      if (mt) params.max_tokens = mt;
      if (eff) params.output_config = { ...(params.output_config || {}), effort: eff };
    }
    if (res) {
      const msg = res.get(it.cid) && res.get(it.cid).result && res.get(it.cid).result.message;
      if (!msg || !Array.isArray(msg.content)) throw new Error(`нет частичного ответа ${it.cid} в results.jsonl пачки ${p.id}`);
      params.messages = [...params.messages, { role: 'assistant', content: msg.content }];
    }
    return { custom_id: `r${i + 1}`, params };
  });
  const kind = what === 'paused' ? 'продолжение' : 'повтор';
  return send(dir, dataDir, { name: `${p.name} · ${kind}`, requests: out, items: its.map((it) => ({ name: it.name, ...(it.file ? { file: it.file } : {}) })), from: p.id, kind }, env);
}

/** Remove a batch from the list (the results folder stays). A running one cannot be removed. @param {string} dir @param {string} dataDir @param {string} id */
function remove(dir, dataDir, id) {
  withList(dataDir, dir, () => {
    const packs = load(dataDir, dir);
    const p = find(packs, id);
    if (p.state === 'идёт' || p.state === 'отменяется') throw new Error(`пачка «${p.name}» ещё идёт — сначала «Отменить»`);
    save(dataDir, dir, packs.filter((x) => x !== p));
  });
  return { id, folder: packDir(dir, id) };
}

/** Batches for the window: the summary, the deadlines, which buttons. @param {string} dir @param {string} dataDir @param {number} [now] */
function view(dir, dataDir, now = Date.now()) {
  return load(dataDir, dir).slice().reverse().map((p) => {
    const c = counts(p);
    const until = p.created + KEEP_DAYS * DAY;
    const daysLeft = Math.ceil((until - now) / DAY);
    const unfetched = p.parts.some((x) => !x.fetched);
    const exp = p.parts.map((x) => Date.parse(String(x.expires_at || ''))).filter(Number.isFinite);
    return { id: p.id, name: p.name, state: p.state, created: p.created, model: p.model, maxTokens: p.maxTokens, effort: p.effort || '', web: p.web,
      thinkOnly: p.items.filter((it) => it.thinkOnly).length, total: p.items.length, counts: c,
      ok: c['готово'] || 0, cost: p.cost, searches: p.searches, priced: p.priced, parts: p.parts.length, from: p.from || '', kind: p.kind || '',
      folder: path.join(DIR, p.id), until: ymd(until), daysLeft, expiresAt: exp.length ? Math.min(...exp) : 0,
      warn: unfetched && daysLeft <= WARN_DAYS ? `результаты пропадут через ${Math.max(0, daysLeft)} дн.` : '',
      error: p.error || p.parts.map((x) => x.error).filter(Boolean).join('; '),
      can: { cancel: p.state === 'идёт', errored: !!c['ошибка'] && p.state !== 'идёт' && p.state !== 'отменяется', expired: !!(c['истёк'] || c['отменён']) && p.state !== 'идёт' && p.state !== 'отменяется',
        paused: !!c['не закончен'] && p.state !== 'идёт' && p.state !== 'отменяется', truncated: !!c['обрезан'] && p.state !== 'идёт' && p.state !== 'отменяется', remove: p.state !== 'идёт' && p.state !== 'отменяется' } };
  });
}

/** The batch summary file as text. @param {string} dir @param {string} id */
function summary(dir, id) {
  if (!/^[\p{L}\p{N}-]{1,80}$/u.test(String(id || ''))) throw new Error(`нет пачки «${id}»`);
  try { return fs.readFileSync(path.join(packDir(dir, id), 'итог.md'), 'utf8'); } catch { return ''; }
}

module.exports = { skipWhy, ignore, DIR, LIMIT_COUNT, LIMIT_BYTES, KEEP_DAYS, THRESHOLD_DEF, MODEL_DEF, MAX_TOKENS_DEF, EFFORTS, EFFORT_DEF, AGAIN_MAX, THINK_ONLY, effortOf, tokensOf, FETCH_MAX_USES, FETCH_MAX_TOKENS, SEARCH_USD, projectKey, listFile, load, expand, maskRe, collect, build, split,
  rates, priceOf, estimate, ignore, send, poll, cancel, again, remove, view, summary, writeSummary, counts };
