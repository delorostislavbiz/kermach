// @ts-check
// Credit jobs (t1517, phase f26; spec "credit jobs", items 1-3): files .kermach\credits\cN.md in the project folder,
// one job per file. It works without the Roadmap: only the project's .kermach folder is needed.
// For now this is the storage for kermach credits (cli.js): there is no plugin.json and no window; the "Credits" panel and job running are cards t1518-t1522.
// The id works as for "Tasks" (tasks/store.js): counter.json plus the largest id among the files, and the file is written with the wx flag
// and a retry on a taken id, because two sessions add jobs at the same time.
// Editing a job changes only its own header lines: we leave the other bytes of the file alone.
'use strict';
const fs = require('fs');
const path = require('path');
const checkAllow = require('../roadmap/check-allow');
const checkRun = require('../roadmap/check-run');
const checkClose = require('../roadmap/check-close');
const folder = require('./copy.js');
const own = require('../roadmap/own-files.js');

const DIR = path.join('.kermach', 'credits');
const NAME_RE = /^c(\d{1,6})\.md$/;
const REF_RE = /^c\d{1,6}$/;
const KEY_RE = /^([A-Za-z_][\w-]*):([\s\S]*)$/;
const MAX_SIZE = 256 * 1024;
const KINDS = ['агент', 'запрос'];
const EFFORTS = ['низкое', 'среднее', 'высокое'];
/** Job states (Russian words in the code): queued, running, passed / failed. Running is t1518 and t1519. */
const STATUS = ['в очереди', 'идёт', 'прошло', 'не прошло'];
/** The default model: a "request" job uses haiku (t1519); an "agent" job uses sonnet: in the trimmed mode it is twice as cheap as opus, and the file is right (probe t1516). */
const MODEL = { агент: 'sonnet', запрос: 'haiku' };
/**
 * The header fields in order: add writes a new job in this order. kind_by is who chose the kind: the program or a person.
 * Running an "agent" job (t1518): copy and branch are the project copy and its branch, need is the commands that lacked permission,
 * decision is accepted or rejected, session is the claude conversation of the last run, pid is the runner of the running job,
 * pid_at is its start time, ms since 1970 (t1574: "Stop" kills the pid only if the time matches, because the pid could have gone to a foreign program).
 * card is the Roadmap card the job came from (t1522: the buttons "To credits" and "Phase to credits"); budget is the job ceiling in dollars.
 */
const HEAD = ['id', 'title', 'card', 'kind', 'kind_by', 'model', 'effort', 'budget', 'batch', 'files', 'check', 'allow', 'status', 'result', 'need', 'cost',
  'copy', 'branch', 'session', 'pid', 'pid_at', 'batch_id', 'decision', 'created', 'closed'];
/** The fields edit changes: id, created, status, result, cost and closed belong to the done command. batch is a "request" run as a batch (t1519): yes (a Russian word) or empty. */
const EDITABLE = ['title', 'kind', 'model', 'effort', 'batch', 'files', 'check', 'allow'];

/** @typedef {{ id: string, num: number, file: string, head: Record<string, string>, body: string, error?: string }} Job */

const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };

/** A list in the header: [a, b] becomes ['a', 'b']. Commands in allow are separated by " ; ", and they may contain commas. @param {string} v @param {string} [sep] */
function list(v, sep = ',') {
  const m = /^\[(.*)\]$/.exec((v || '').trim());
  return (m ? m[1] : v || '').split(sep).map((s) => s.trim()).filter(Boolean);
}

/** The allow commands become a header line. @param {string[]} cmds */
const allowLine = (cmds) => cmds.map((c) => c.replace(/\s*;\s*/g, ' ')).join(' ; ');

/**
 * The job kind from the text (spec, item 2): texts and translations are a "request" (one request to the model), everything else is an "agent" (step-by-step work).
 * Words about code and files outweigh words about text ("write a script" gives an agent); a translation is always a request.
 * @param {string} text @returns {'агент'|'запрос'}
 */
function guessKind(text) {
  const t = ` ${String(text || '').toLowerCase().replace(/ё/g, 'е')} `;
  if (/перев(од|ед|ест)|переклад|übersetz|translat/.test(t)) return 'запрос';
  const code = /код|скрипт|файл|функци|проб|тест|исправ|почин|правк|поправ|ошибк|баг|сборк|коммит|ветк|\.js\b|\.ts\b|\.py\b|\bsrc\b|\bcode\b|\bscript\b|\bfix\b|\bbug\b|\btest\b/.test(t);
  if (code) return 'агент';
  const words = /текст|стать|письм|пост\b|описани|резюме|аннотац|перескаж|пересказ|перефраз|сократи|отредактир|редактур|заголов|слоган|подпис|тезис|\btext\b|\barticle\b|\bemail\b|\bsummar|\brewrite\b/.test(t);
  return words ? 'запрос' : 'агент';
}

/** A field value check; '' means valid, otherwise why not. @param {string} k @param {string} v */
function invalid(k, v) {
  if (/[\r\n]/.test(v)) return `${k}: значение — одна строка`;
  if (k === 'title' && !v.trim()) return 'название — одна непустая строка';
  if (k === 'kind' && !KINDS.includes(v)) return `kind: агент или запрос, а не «${v}»`;
  if (k === 'effort' && v && !EFFORTS.includes(v)) return `effort: ${EFFORTS.join(', ')}, а не «${v}»`;
  if (k === 'model' && v && !/^[\w.:-]{1,64}$/.test(v)) return `model: имя модели латиницей, например sonnet или claude-haiku-5-5, а не «${v}»`;
  if (k === 'batch' && v && v !== 'да') return `batch: да или пусто, а не «${v}»`;
  if (k === 'status' && !STATUS.includes(v)) return `status: ${STATUS.join(', ')}, а не «${v}»`;
  if (k === 'cost' && v && !/^\d{1,6}(?:\.\d{1,4})?$/.test(v)) return `cost: доллары числом, например 0.42, а не «${v}»`;
  if (k === 'budget' && v && !(/^\d{1,4}(?:\.\d{1,2})?$/.test(v) && Number(v) > 0)) return `budget: потолок в долларах числом больше нуля, например 3, а не «${v}»`;
  if (k === 'card' && v && !/^t\d{1,6}$/.test(v)) return `card: номер карты вида t12, а не «${v}»`;
  return '';
}

/** The header and text of a job file. @param {string} src */
function parse(src) {
  const s = src.replace(/^﻿/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(s);
  if (!m) throw new Error('нет шапки между строками ---');
  /** @type {Record<string, string>} */
  const head = {};
  for (const ln of m[1].split(/\r?\n/)) {
    const k = KEY_RE.exec(ln);
    if (k) head[k[1]] = k[2].trim();
  }
  return { head, body: s.slice(m[0].length).replace(/^\r?\n/, '').replace(/\s+$/, '') };
}

/** The project's jobs folder. @param {string} dir */
const root = (dir) => path.join(dir, DIR);

/** All project jobs by id. A corrupt file becomes an entry with error, and the others are read. @param {string} dir @returns {Job[]} */
function read(dir) {
  /** @type {string[]} */
  let names;
  try { names = fs.readdirSync(root(dir)); } catch { return []; }
  /** @type {Job[]} */
  const out = [];
  for (const name of names) {
    const m = NAME_RE.exec(name);
    if (!m) continue;
    const file = path.join(root(dir), name);
    const id = `c${Number(m[1])}`;
    try {
      if (fs.statSync(file).size > MAX_SIZE) throw new Error(`файл больше ${MAX_SIZE / 1024} КБ`);
      const { head, body } = parse(fs.readFileSync(file, 'utf8'));
      out.push({ id, num: Number(m[1]), file, head, body });
    } catch (e) {
      out.push({ id, num: Number(m[1]), file, head: {}, body: '', error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out.sort((a, b) => a.num - b.num);
}

/** @typedef {{ dir: string, names: string[], files: Map<string, { key: string, job: Job }> }} ScanMemo */
/** The scan memory: each poll has its own. @returns {ScanMemo} */
const scanMemo = () => ({ dir: '', names: [], files: new Map() });

/**
 * t1986: the same jobs as read, without synchronous fs, for polling once a second (the Roadmap panel, askPoll).
 * File names are re-read only when the folder modification time changed: a job was added, removed or renamed.
 * A file is re-read only when its modification time or size changed: one that another program holds is written in place, and the folder time stays the same.
 * If there is no folder, one stat per call.
 * @param {string} dir @param {ScanMemo} memo @returns {Promise<Job[]>}
 */
async function scan(dir, memo) {
  const d = root(dir);
  const none = () => { memo.dir = ''; memo.names = []; memo.files.clear(); return []; };
  let ds;
  try { ds = await fs.promises.stat(d); } catch { return none(); }
  const dk = String(ds.mtimeMs);
  if (dk !== memo.dir) {
    try { memo.names = (await fs.promises.readdir(d)).filter((n) => NAME_RE.test(n)); } catch { return none(); }
    memo.dir = dk;
    const keep = new Set(memo.names.map((n) => path.join(d, n)));
    for (const f of [...memo.files.keys()]) if (!keep.has(f)) memo.files.delete(f);
  }
  const all = await Promise.all(memo.names.map(async (name) => {
    const num = Number(/** @type {RegExpExecArray} */ (NAME_RE.exec(name))[1]);
    const file = path.join(d, name);
    const id = `c${num}`;
    try {
      /** @type {fs.Stats} */
      let st;
      try { st = await fs.promises.stat(file); } catch (e) {
        // The file vanished while the folder time is the same (an edit at the same instant): re-read the list next time, the job is gone.
        if (/** @type {any} */ (e).code === 'ENOENT') { memo.dir = ''; memo.files.delete(file); return null; }
        throw e;
      }
      if (st.size > MAX_SIZE) throw new Error(`файл больше ${MAX_SIZE / 1024} КБ`);
      const key = `${st.mtimeMs}:${st.size}`;
      const was = memo.files.get(file);
      if (was && was.key === key) return was.job;
      const { head, body } = parse(await fs.promises.readFile(file, 'utf8'));
      /** @type {Job} */
      const job = { id, num, file, head, body };
      memo.files.set(file, { key, job });
      return job;
    } catch (e) {
      memo.files.delete(file);
      return /** @type {Job} */ ({ id, num, file, head: {}, body: '', error: e instanceof Error ? e.message : String(e) });
    }
  }));
  return /** @type {Job[]} */ (all.filter(Boolean)).sort((a, b) => a.num - b.num);
}

/** The next id: counter.json and the largest among the files. @param {string} dir */
function nextNum(dir) {
  let n = 0;
  try { n = Number(JSON.parse(fs.readFileSync(path.join(root(dir), 'counter.json'), 'utf8')).last) || 0; } catch { /* none, so start from zero */ }
  try { for (const name of fs.readdirSync(root(dir))) { const m = NAME_RE.exec(name); if (m) n = Math.max(n, Number(m[1])); } } catch { /* no folder */ }
  return n + 1;
}

/** The file text from the header and the text. @param {Record<string, string>} head @param {string} body */
function render(head, body) {
  const lines = HEAD.filter((k) => head[k] !== undefined).map((k) => `${k}: ${head[k]}`.trimEnd());
  return `---\n${lines.join('\n')}\n---\n# ${head.title}\n${body ? `\n${body}\n` : ''}`;
}

/**
 * A new job. If the kind is not given, the program proposes it from the text (kind_by is the program); if given, it is the person's (kind_by is the person; both are Russian words in the code).
 * The program itself puts "How to verify" and kermach credits done into allow; git in the copy is allowed by the runner (t1518).
 * @param {string} dir
 * @param {{ title: string, body?: string, kind?: string, model?: string, effort?: string, batch?: boolean, files?: string, check?: string, allow?: string[], card?: string, budget?: string }} f
 * @returns {string} the id
 */
function add(dir, f) {
  const title = String(f.title || '').trim();
  const kind = f.kind || guessKind(`${title}\n${f.body || ''}`);
  /** @type {Record<string, string>} */
  const head = {
    title,
    ...(f.card ? { card: f.card } : {}),
    kind,
    kind_by: f.kind ? 'человек' : 'программа',
    model: f.model || MODEL[/** @type {'агент'|'запрос'} */ (kind)] || '',
    effort: f.effort || (kind === 'агент' ? 'среднее' : ''),
    ...(f.budget ? { budget: String(f.budget) } : {}),
    ...(f.batch ? { batch: 'да' } : {}),
    files: f.files ? `[${list(f.files).join(', ')}]` : '',
    check: f.check || '',
    allow: '',
    status: 'в очереди',
    result: '',
    cost: '',
    created: stamp(),
  };
  for (const [k, v] of Object.entries(head)) { const bad = invalid(k, v); if (bad) throw new Error(bad); }
  const cmds = [...(f.check ? [f.check] : []), 'kermach credits done', ...(f.allow || [])];
  const bad = cmds.find((c) => /[\r\n]/.test(c) || !c.trim());
  if (bad !== undefined) throw new Error('allow: каждая команда — одна непустая строка');
  head.allow = `[${allowLine([...new Set(cmds.map((c) => c.trim()))])}]`;
  const body = String(f.body || '').trim();
  for (let i = 0; i < 50; i++) {
    const num = nextNum(dir) + i;
    const id = `c${num}`;
    try {
      own.create(dir, path.join(DIR, `${id}.md`), render({ id, ...head }, body));
    } catch (e) {
      if (/** @type {any} */ (e).code === 'EEXIST') continue;
      throw e;
    }
    try {
      own.change(dir, path.join(DIR, 'counter.json'), (was) => {
        let last = 0;
        try { last = Number(JSON.parse(was || '').last) || 0; } catch { /* none */ }
        return num > last ? `${JSON.stringify({ last: num })}\n` : was;
      });
    } catch { /* the counter is a hint; the id is also taken from the files */ }
    return id;
  }
  throw new Error('не нашёл свободный номер за 50 попыток');
}

/** A job by id; an error if it is missing or corrupt. @param {string} dir @param {string} id */
function get(dir, id) {
  if (!REF_RE.test(id)) throw new Error(`нужен номер задания, например c3, а не «${id}»`);
  const j = read(dir).find((x) => x.id === id);
  if (!j) throw new Error(`нет задания ${id}`);
  if (j.error) throw new Error(`${id}: файл не читается — ${j.error}. Файл: ${j.file}`);
  return j;
}

/**
 * Change header lines in the file of a job, as it is at that moment. What is made from the header is a function of it.
 * @param {string} file @param {Record<string, string> | ((head: Record<string, string>) => Record<string, string>)} ch
 */
const patch = (file, ch) => own.edit(file, (src) => patched(src, typeof ch === 'function' ? ch(parse(src).head) : ch));

/**
 * Existing header lines are replaced, a missing line is added before the end of the header. We leave the rest alone.
 * @param {string} src @param {Record<string, string>} ch
 */
function patched(src, ch) {
  const m = /^(﻿?---\r?\n)([\s\S]*?)(\r?\n---)/.exec(src);
  if (!m) throw new Error('нет шапки между строками ---');
  const eol = m[1].includes('\r\n') ? '\r\n' : '\n';
  const lines = m[2].split(/\r?\n/);
  for (const [k, v] of Object.entries(ch)) {
    const i = lines.findIndex((ln) => ln.startsWith(`${k}:`));
    const ln = `${k}: ${v}`.trimEnd();
    if (i >= 0) lines[i] = ln; else lines.push(ln);
  }
  return m[1] + lines.join(eol) + src.slice(m[1].length + m[2].length);
}

/**
 * The job result (kermach credits done): passed or failed, the result text, the price.
 * @param {string} dir @param {string} id @param {{ result: string, failed?: boolean, cost?: string }} r
 */
function done(dir, id, r) {
  const j = get(dir, id);
  const result = String(r.result || '').trim();
  if (!result) throw new Error('итог — одна непустая строка');
  /** @type {Record<string, string>} */
  const ch = { status: r.failed ? 'не прошло' : 'прошло', result, closed: stamp() };
  if (r.cost !== undefined) ch.cost = r.cost;
  for (const [k, v] of Object.entries(ch)) { const bad = invalid(k, v); if (bad) throw new Error(bad); }
  patch(j.file, ch);
  return { id, status: ch.status };
}

/**
 * Fix fields (kermach credits edit): the kind, the model, the effort, the files, "How to verify", the allowed commands.
 * A kind change by a person writes kind_by as the person. allow is the whole command list.
 * @param {string} dir @param {string} id @param {Record<string, string>} o @param {string[]} [allow]
 * @returns {string[]} which fields changed
 */
function edit(dir, id, o, allow) {
  const j = get(dir, id);
  /** @type {Record<string, string>} */
  const ch = {};
  for (const [k, v0] of Object.entries(o)) {
    if (!EDITABLE.includes(k) || k === 'allow') throw new Error(`поле ${k} edit не меняет`);
    const v = k === 'files' ? (v0 ? `[${list(v0).join(', ')}]` : '') : v0.trim();
    const bad = invalid(k, v);
    if (bad) throw new Error(bad);
    if ((j.head[k] || '') !== v) ch[k] = v;
  }
  if (allow) {
    if (allow.some((c) => /[\r\n]/.test(c) || !c.trim())) throw new Error('allow: каждая команда — одна непустая строка');
    const v = `[${allowLine([...new Set(allow.map((c) => c.trim()))])}]`;
    if ((j.head.allow || '') !== v) ch.allow = v;
  }
  if (ch.kind) ch.kind_by = 'человек';
  if (Object.keys(ch).length) patch(j.file, ch);
  if (ch.title) {
    // The "# ..." heading under the header is the same title.
    own.edit(j.file, (src) => src.replace(/(\r?\n---\r?\n)# [^\r\n]*/, (_all, end) => `${end}# ${ch.title}`));
  }
  return Object.keys(ch).filter((k) => k !== 'kind_by');
}

// ── Running an "agent" job (t1518; spec, items 2, 6, 7) ──────────────────────────────────────────────────────────────
// run: a project copy (main\worktree.js, branch kermach/credits-cN), then the wrapper daemon\credits-tab.js --job in the copy (trimmed mode,
// a command gatekeeper hook), then a commit of the copy, then "How to verify" in the copy, then the result passed / failed, the price, and the cN.log journal next to the job.
// accept merges the copy into the project and deletes it; reject deletes the copy; retry is "Allow and repeat"; diff shows the copy's changes for the panel.

/**
 * git in the copy allows only these subcommands, right after git: no push, pull, fetch, clone, remote, config (git push from the copy would go
 * to the real remote). It is an allowlist, not a blocklist: "git -c core.sshCommand=... push" and "git -C .." would slip past a blocklist.
 * No checkout, switch, branch, tag and stash: branches and the stash are shared with the person's project, so the agent would move to a foreign branch
 * or delete it, and the person's stash would be lost. To revert a file in the copy, use git restore.
 */
const GIT_OK = /^git\s+(status|diff|log|show|add|commit|restore|reset|rm|mv|grep|ls-files|blame|rev-parse)(\s|$)/;
/**
 * git options that run a program or write a file anywhere: git grep -O<program> / --open-files-in-pager,
 * --output=<path> for diff, log, show, --ext-diff, --exec. git also accepts abbreviations of long options (--out=), so
 * any long option that begins a dangerous name is forbidden, and so is any short option cluster containing O (-nOvim).
 */
const GIT_BAD_LONG = ['output', 'open-files-in-pager', 'ext-diff', 'exec', 'textconv', 'upload-pack', 'receive-pack', 'template'];
/** Real git options that are themselves the beginning of a dangerous name (--text of diff and grep is not --textconv). */
const GIT_OK_LONG = ['text'];
/**
 * A dangerous option in a git command part. A word must be wholly quoted or unquoted, without \ and $: otherwise bash would join
 * --outp"ut"=x, --out\put=x, --outp$X=x into --output=x, and a per-word check would not see it. @param {string} p
 */
function gitBadOpt(p) {
  const raw = p.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  if (raw.some((w) => !(/^"[^"$\\]*"$/.test(w) || /^'[^']*'$/.test(w) || /^[^"'\\$]*$/.test(w)))) return true;
  const words = raw.map((w) => w.replace(/^(["'])([\s\S]*)\1$/, '$2'));
  return words.slice(2).some((w) => {
    if (w === '--') return false;
    if (/^--/.test(w)) {
      const n = w.slice(2).split('=')[0];
      return n.length > 0 && !GIT_OK_LONG.includes(n) && GIT_BAD_LONG.some((b) => b.startsWith(n));
    }
    return /^-[^-]*O/.test(w);
  });
}
const EFFORT_EN = { низкое: 'low', среднее: 'medium', высокое: 'high' };

/** Collapse spaces. @param {string} s */
const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');

/**
 * Split a command into parts by &&, ||, ;, | and a line break outside quotes. An unclosed quote gives null (we do not trust such a command).
 * @param {string} cmd @returns {string[] | null}
 */
function splitCmd(cmd) {
  const parts = [];
  let cur = '';
  let q = '';
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (q) { cur += ch; if (ch === q) q = ''; else if (ch === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i]; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '\\' && i + 1 < cmd.length) { cur += ch + cmd[++i]; continue; }
    if (ch === ';' || ch === '\n' || ch === '\r' || ch === '|' || (ch === '&' && cmd[i + 1] === '&')) {
      parts.push(cur);
      cur = '';
      if ((ch === '|' && cmd[i + 1] === '|') || ch === '&') i++;
      continue;
    }
    if (ch === '&') return null; // a background "cmd &" is not parsed
    cur += ch;
  }
  if (q) return null;
  parts.push(cur);
  return parts.map(norm).filter(Boolean);
}

/** A Git Bash path /d/x or D:/x becomes D:\x. @param {string} p */
const winPath = (p) => (process.platform === 'win32' ? p.replace(/^\/([a-zA-Z])(\/|$)/, '$1:/').replace(/\//g, '\\') : p);

/**
 * Whether the job agent may run this command (the gatekeeper hook, spec item 7): the whole command is in the list; or each of its parts is a listed command
 * or its continuation ("node check.js" allows "node check.js --verbose"), git in the copy (GIT_OK), cd inside the copy.
 * Substitutions $(...), `...` and redirections < > are allowed only if the whole command is in the list as it is.
 * @param {string} cmd @param {string[]} allow @param {string} [copy] the copy folder, for cd
 */
function cmdAllowed(cmd, allow, copy) {
  const c = norm(cmd);
  if (!c) return false;
  const al = allow.map(norm).filter(Boolean);
  if (al.includes(c)) return true;
  if (/`|\$\(/.test(c)) return false;
  const parts = splitCmd(String(cmd));
  if (!parts || !parts.length) return false;
  return parts.every((p) => {
    // A redirection writes and reads files anywhere, including outside the copy: allowed only if the whole command is in the list as it is.
    if (/[<>]/.test(p.replace(/"[^"]*"|'[^']*'/g, ''))) return false;
    if (/^cd(\s|$)/.test(p)) {
      if (!copy) return false;
      const to = p.slice(2).trim().replace(/^(["'])(.*)\1$/, '$2');
      if (!to || to === '.') return true;
      const abs = path.resolve(copy, winPath(to));
      const rel = path.relative(copy, abs);
      return !rel.startsWith('..') && !path.isAbsolute(rel);
    }
    if (/^git(\s|$)/.test(p)) return (GIT_OK.test(p) && !gitBadOpt(p)) || al.some((a) => p === a || p.startsWith(`${a} `));
    return al.some((a) => p === a || p.startsWith(`${a} `));
  });
}

/** The copies core without a window: the texts are the Russian ones from the call (as for kermach copy without Electron). */
function worktree() {
  const wt = require('../../dist/main/worktree');
  if (!process.versions.electron) wt.useText((k, ru, v) => String(ru).replace(/\{(\w+)\}/g, (m, n) => (v && v[n] !== undefined ? String(v[n]) : m)));
  return wt;
}

/** git in a folder; the code and the output. Throws if the folder is not trusted: that is no code of git. @param {string[]} args @param {string} cwd @param {Record<string, string>} [env] @returns {Promise<{ code: number, out: string, err: string }>} */
async function git(args, cwd, env) {
  const { execFile } = require('child_process');
  const { gitExe, gitNear } = require('../../dist/main/find-program');
  await gitNear(cwd);
  /** @type {ReturnType<typeof gitExe>} */
  let g;
  try { g = gitExe(cwd); } catch (e) { throw worktree().inWords(e); }
  return new Promise((resolve) => {
    execFile(g.file, [...g.pre, ...args], { cwd, timeout: 60000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', env: { ...process.env, ...(env || {}) } }, (e, out, err) => {
      resolve({ code: e ? (typeof (/** @type {any} */ (e)).code === 'number' ? /** @type {any} */ (e).code : 1) : 0, out: String(out || ''), err: String(err || (e && e.message) || '') });
    });
  });
}
const WHO = { GIT_AUTHOR_NAME: 'Kermach', GIT_AUTHOR_EMAIL: 'credits@kermach.local', GIT_COMMITTER_NAME: 'Kermach', GIT_COMMITTER_EMAIL: 'credits@kermach.local' };

/** An error made of an answer about a folder. One that git was not started for, because the folder is not trusted, stays that (isUntrusted): it is no failure of git. @param {string} text @param {object} answer */
const failed = (text, answer) => Object.assign(new Error(text), 'untrusted' in answer && answer.untrusted ? { code: 'UNTRUSTED' } : {});

/** The folder of the job, asked of git of the project; one that is not its copy is an error. @param {string} dir @param {Job} j */
async function ownCopy(dir, j) {
  const at = await folder.find(dir, j.id, j.head.copy, j.head.branch);
  const why = folder.refusal(j.id, j.head.copy, at);
  if (why) throw failed(why, at);
  return at;
}

/** Commit everything in the copy but the settings files of the project (worktree.saveCopy); false if there is nothing to commit. @param {string} dir the project @param {string} id @param {string} copy @param {string} msg */
async function commitCopy(dir, id, copy, msg) {
  const at = await folder.find(dir, id, copy);
  if (at.is !== 'own') throw failed(folder.refusal(id, copy, at) || `папки копии нет: ${copy}`, at);
  const r = await worktree().saveCopy(at.path, msg, { who: WHO, noVerify: true });
  if ('error' in r) throw failed(`копия: ${r.error}`, r);
  return r.saved;
}

/** Loaded with the first run. @returns {typeof import('../../main/run-trust')} */
const runTrust = () => require('../../dist/main/run-trust');
/** An agent and its check start only in a folder the person has trusted: throws otherwise (isUntrusted), before anything is written into the job. A request starts nothing there. @param {string} dir @param {Job} j */
const needTrust = async (dir, j) => {
  if (j.head.kind !== 'агент') return;
  await runTrust().need(dir);
  // The copy goes with the project, but it may have a "no" of its own.
  const at = await folder.find(dir, j.id, j.head.copy, j.head.branch);
  if (at.is === 'own') await runTrust().need(at.path);
};

/** Whether the process is alive. @param {string} pid */
function alive(pid) {
  const n = Number(pid);
  if (!n) return false;
  try { process.kill(n, 0); return true; } catch (e) { return /** @type {any} */ (e).code === 'EPERM'; }
}

/** The command that prints a process start time. @param {number} pid @returns {{ file: string, args: string[], timeout: number }} */
function startCmd(pid) {
  if (process.platform === 'win32') {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return { file: ps, args: ['-NoProfile', '-NonInteractive', '-Command',
      `[DateTimeOffset]::new((Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`], timeout: 15000 };
  }
  return { file: 'ps', args: ['-o', 'etimes=', '-p', String(Number(pid))], timeout: 5000 };
}

/** The output of startCmd becomes ms since 1970; 0 if unknown. @param {boolean} good exit code 0 @param {any} out */
function startOf(good, out) {
  const s = String(out || '').trim();
  if (!good) return 0;
  if (process.platform === 'win32') { const t = Number(s); return t > 0 ? t : 0; }
  return /^\d+$/.test(s) ? Date.now() - Number(s) * 1000 : 0;
}

/**
 * The process start time, ms since 1970; 0 if unknown (no such process, a foreign user, the OS did not answer).
 * Expensive (PowerShell, up to a second, up to 15 s under load): only for "Stop" and the "request" lock, not for alive() in the list every 3 s.
 * It waits for the shell, so only in separate processes (the kermach credits runner, the "request" lock); the app's main process calls procStartAsync (t2045).
 * @param {number} pid
 */
function procStart(pid) {
  const { spawnSync } = require('child_process');
  try {
    const c = startCmd(pid);
    const r = spawnSync(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout });
    return startOf(r.status === 0, r.stdout);
  } catch { return 0; }
}

/**
 * The same without blocking the main thread (t2045, like the automations' procStartAsync in t2043): the shell goes through execFile. It does not throw: a failure gives 0.
 * We do not write the execFile error text to the journal: it contains the whole command.
 * @param {number} pid @returns {Promise<number>}
 */
function procStartAsync(pid) {
  const { execFile } = require('child_process');
  return new Promise((resolve) => {
    try {
      const c = startCmd(pid);
      execFile(c.file, c.args, { windowsHide: true, encoding: 'utf8', timeout: c.timeout }, (err, out) => resolve(startOf(!err, out)));
    } catch { resolve(0); }
  });
}

/** The tolerance for the start-time comparison: for rounding and clock shift. */
const PID_SLACK = 5000;
/** The start time of this process, for pid_at. */
const selfStart = () => String(Math.round(Date.now() - process.uptime() * 1000));

/**
 * Whether this is the same process (t1574): alive and started no later than the recorded time (+5 s). A pid without a time, or an unknown time, is not recognized:
 * Windows reuses pids, and the pid in the header of a crashed runner may belong to a foreign program.
 * The comparison is one-sided: pid_at is never earlier than the real start (the parent writes after spawn, and process.uptime()
 * under Electron-as-node ticks after initialization, which takes seconds under load). A foreign process with the same pid
 * appeared only after ours died, that is, later than pid_at.
 * @param {string|number} pid @param {string|number|undefined} at
 */
function sameProc(pid, at) {
  return procState(pid, at) === 'yes';
}

/**
 * The pid comparison with three answers (t1876): 'yes' is our runner; 'no' means there is no such pid, no time in the header, or the process started later than pid_at;
 * 'unknown' means the pid is alive and pid_at exists, but the start time cannot be learned (PowerShell did not answer in 15 s under load, a foreign user).
 * For "Stop", 'unknown' means do not kill (sameProc); for "is it running", it means running (running): a second launch is a second charge to the person's key.
 * @param {string|number} pid @param {string|number|undefined} at @returns {'yes'|'no'|'unknown'}
 */
function procState(pid, at) {
  const n = Number(pid);
  const t = Number(at);
  if (!n || !t || !alive(String(n))) return 'no';
  return stateBy(procStart(n), t);
}

/** The comparison answer for start time s (0 means unknown) and pid_at t. @param {number} s @param {number} t @returns {'yes'|'no'|'unknown'} */
function stateBy(s, t) {
  if (!s) return 'unknown';
  return s <= t + PID_SLACK ? 'yes' : 'no';
}

/**
 * procState without blocking the main thread (t2045): the buttons of the "Credits" window: "Run", "Allow and repeat", "the whole queue", "Stop", "Reject".
 * @param {string|number} pid @param {string|number|undefined} at @returns {Promise<'yes'|'no'|'unknown'>}
 */
async function procStateAsync(pid, at) {
  const n = Number(pid);
  const t = Number(at);
  if (!n || !t || !alive(String(n))) return 'no';
  return stateBy(await procStartAsync(n), t);
}

/**
 * The job is really running (t1675): the header says running and the pid belongs to the runner, checked with sameProc by pid_at.
 * For actions (run, repeat, reject, queue): the pid of a crashed runner could have gone to a foreign program, and the queue would stand "already running".
 * The pid of this same process (a launch inside the app) counts as running without comparison. The list every 3 s (view) calls the cheap alive(): the comparison is PowerShell.
 * @param {Record<string, string>} h the header
 */
function running(h) {
  if (h.status !== 'идёт' || !alive(h.pid)) return false;
  return Number(h.pid) === process.pid || procState(h.pid, h.pid_at) !== 'no';
}

/**
 * The "already running" refusal with a reason (t1876): if the process start time cannot be learned, tell the person why the queue stands and what to do.
 * @param {string} id @param {Record<string, string>} h the header
 */
function busyText(id, h) {
  return busyLine(id, h, Number(h.pid) === process.pid ? 'yes' : procState(h.pid, h.pid_at));
}

/** The "already running" refusal text from a ready comparison answer st. @param {string} id @param {Record<string, string>} h @param {'yes'|'no'|'unknown'} st */
function busyLine(id, h, st) {
  const base = `${id} уже идёт (процесс ${h.pid})`;
  if (Number(h.pid) === process.pid || st !== 'unknown') return base;
  return `${base}: Windows не сказала, когда запущен этот процесс, поэтому считаю, что задание ещё идёт, — второй запуск оплатился бы второй раз. `
    + 'Подождите минуту и повторите; задание зависло — нажмите «Стоп»: процесс не тронется, задание снимется с «идёт»';
}

/**
 * running() and busyText() with one background comparison (t2045): the "already running" refusal, or '' if the job is not running. The main thread does not wait for the shell.
 * @param {string} id @param {Record<string, string>} h the header @returns {Promise<string>}
 */
async function busyAsync(id, h) {
  if (h.status !== 'идёт' || !alive(h.pid)) return '';
  if (Number(h.pid) === process.pid) return busyLine(id, h, 'yes');
  const st = await procStateAsync(h.pid, h.pid_at);
  return st === 'no' ? '' : busyLine(id, h, st);
}

/** The header is the same: the status, the runner pid and its start time. @param {Record<string, string>} a @param {Record<string, string>} b */
const sameHead = (a, b) => a.status === b.status && a.pid === b.pid && a.pid_at === b.pid_at;

/**
 * The job is not running, checked in the background (t2045). While we waited for the shell, the header could have been rewritten by a second click, the runner or "Use up the remainder":
 * if the header after the comparison differs, compare again (earlier the synchronous comparison itself blocked a second click). If running, the refusal is busy(job) or busyLine.
 * @param {string} dir @param {string} id @param {(j: Job) => string} [busy] @returns {Promise<Job>} the job read after the comparison
 */
async function idleJob(dir, id, busy) {
  for (let n = 0; n < 5; n++) {
    const j = get(dir, id);
    const why = await busyAsync(j.id, j.head);
    if (why) throw new Error(busy ? busy(j) : why);
    const k = get(dir, j.id);
    if (sameHead(j.head, k.head)) return k;
  }
  throw new Error(`${id}: задание меняется прямо сейчас — повторите через минуту`);
}

/** Strip terminal colors: plain text for the cN.log journal. @param {string} s */
const plain = (s) => s.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n/g, '\n');

/** One result line: no line breaks, up to 400 characters. @param {string} s */
const oneLine = (s) => { const t = norm(String(s).replace(/[\r\n]+/g, ' ')); return t.length > 400 ? `${t.slice(0, 397)}…` : t; };

/** The task for the agent: what to do, the files, "How to verify". @param {Job} j */
function jobPrompt(j) {
  const h = j.head;
  const body = j.body.replace(/^# [^\n]*\n?/, '').trim();
  return [`Задание ${j.id}: ${h.title}`, body, list(h.files).length ? `Файлы: ${list(h.files).join(', ')}` : '',
    h.check ? `Как проверить (программа запустит сама, после тебя): ${h.check}` : ''].filter(Boolean).join('\n\n');
}

// ── "Rework" (t1560): a person's remarks on a finished job, in the same claude conversation (--resume session) in the same copy ──
// The remarks are a block at the end of the job text: the heading "## Rework N · date" (Russian words in the file), then "Remarks:" and the text. While the block has no "Result:" line,
// the rework waits to run (the runner is a separate process, and the file passes the text to it). After the run, run() appends the result and the price to the block.
const REDO_RE = /^## Доработка (\d+) · [^\n]*\n([\s\S]*?)(?=^## Доработка \d+ · |(?![\s\S]))/gm;

/**
 * The rework blocks of the job text. budget (t1547) is the rework run ceiling from the line "Rework ceiling: $x" above "Remarks:";
 * cost is "Rework price: $x" of a finished block. @param {string} body
 * ok means the block result is "passed". @returns {{ n: number, text: string, done: boolean, ok: boolean, budget: number, cost: number }[]}
 */
function redoBlocks(body) {
  return [...String(body || '').matchAll(REDO_RE)].map((m) => {
    const t = m[2];
    const r = /^Замечания:\n?([\s\S]*?)(?=^Итог: |(?![\s\S]))/m.exec(t);
    const top = t.split(/^Замечания:/m)[0];
    const b = /^Потолок доработки: \$(\d+(?:\.\d+)?)\s*$/m.exec(top);
    const c = /^Цена доработки: \$(\d+(?:\.\d+)?)/m.exec(t.slice(r ? r.index + r[0].length : 0));
    return { n: Number(m[1]), text: (r ? r[1] : '').trim(), done: /^Итог: /m.test(t), ok: /^Итог: прошло/m.test(t), budget: b ? Number(b[1]) : 0, cost: c ? Number(c[1]) : 0 };
  });
}

/** A rework waiting to run; null if none. @param {Job} j */
const redoPending = (j) => { const b = redoBlocks(j.body); const last = b[b.length - 1]; return last && !last.done ? last : null; };

/** The number of a conversation, as the program makes it; a rework takes only such a one. @param {string} s */
const isTalk = (s) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

/** Why the job cannot be reworked; '' means it can. here is false for a job that did not run on this computer: its folder is not asked for. @param {Job} j @param {boolean} [here] */
function redoBlocked(j, here = true) {
  const h = j.head;
  if (h.kind !== 'агент') return `${j.id}: дорабатывается задание вида «агент», а это «${h.kind}»`;
  if (h.status === 'идёт' && alive(h.pid)) return `${j.id} ещё идёт (процесс ${h.pid}) — дождитесь итога`;
  if (h.status !== 'прошло' && h.status !== 'не прошло') return `${j.id}: доработать можно законченное задание, а оно «${h.status}»`;
  if (h.decision) return `${j.id}: правки уже ${h.decision === 'принято' ? 'приняты' : 'отклонены'}, копии нет — заведите новое задание`;
  if (!h.copy || (here && !folder.there(h.copy, path.dirname(j.file)))) return `${j.id}: копии задания нет${h.copy ? ` (${h.copy})` : ''} — дорабатывать нечего`;
  if (!h.session) return `${j.id}: разговора прошлого запуска нет — доработка продолжает его`;
  if (!isTalk(h.session)) return `${j.id}: в файле задания не номер разговора — заведите новое задание`;
  return '';
}

/**
 * Write the remarks (kermach credits redo, the "Rework" button): a new block at the end of the job text. Running is run(..., { redo: true }).
 * opt.budget (t1547) is this run's ceiling in dollars, as the "Rework ceiling" line in the block; if absent, the job ceiling (the header's budget).
 * opt.left (t1842) is the run ceiling, the rest of the rework ceiling (redoLeft) computed after closing an interrupted block; if the rest is below
 * REDO_MIN, refuse. A job without budget in the header has no ceiling. opt.dataDir is the Kermach data folder: the price of the interrupted block comes from the spending journal.
 * @param {string} dir @param {string} id @param {string} text @param {{ budget?: number, left?: boolean, dataDir?: string }} [opt] @returns {{ id: string, n: number, budget: number }}
 */
function redoAdd(dir, id, text, opt = {}) {
  let j = get(dir, id);
  const t = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!t) throw new Error('замечания — непустой текст: что поправить в результате');
  if (t.length > 20000) throw new Error('замечания длиннее 20 000 знаков — сократите');
  if (/^(## |Итог: )/m.test(t)) throw new Error('в замечаниях строка не может начинаться с «## » или «Итог: »');
  const bad = redoBlocked(j);
  if (bad) throw new Error(bad);
  // t1842: a block without a result while the header says "failed" means a rework was started and interrupted. Replacing it would lose what was spent, so we close it with the price.
  if (redoPending(j) && j.head.status !== 'прошло') { redoAbort(j, 'не прошло: запуск прерван, итога нет', opt.dataDir); j = get(dir, id); }
  let budget = Number(opt.budget) > 0 ? Number(opt.budget) : 0;
  if (opt.left) {
    const l = redoLeft(j);
    if (l.cap > 0 && l.left < REDO_MIN) throw new Error(`${id}: потолок доработок исчерпан — потрачено $${l.spent} из $${l.cap}; поднимите потолок задания (budget) или заведите новое задание`);
    budget = l.cap > 0 ? l.left : 0;
  }
  let n = 0;
  own.edit(j.file, (src) => {
    const b = redoBlocks(src.replace(/\r\n/g, '\n'));
    const last = b[b.length - 1];
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    // A waiting rework without a result (the run did not start) is replaced by a new one: otherwise the agent would get the old remarks.
    const open = !!last && !last.done;
    n = open ? last.n : (last ? last.n : 0) + 1;
    const i = open ? src.lastIndexOf(`## Доработка ${last.n} · `) : -1;
    const base = i >= 0 ? src.slice(0, i) : src;
    const cap = budget > 0 ? `Потолок доработки: $${Math.round(budget * 100) / 100}${eol}` : '';
    return `${base.replace(/\s+$/, '')}${eol}${eol}## Доработка ${n} · ${stamp()}${eol}${cap}Замечания:${eol}${t.split('\n').join(eol)}${eol}`;
  });
  return { id, n, budget };
}

/** A remainder below this means no rework (t1547, t1842): a run on cents can accomplish nothing. */
const REDO_MIN = 0.05;

/**
 * The rest of the rework ceiling (t1547, t1842): the job ceiling (the header's budget) for all reworks together minus the "Rework price" of the finished blocks.
 * cap 0 means the job has no ceiling. @param {Job} j @returns {{ cap: number, spent: number, left: number }}
 */
function redoLeft(j) {
  const cap = Number(j.head.budget) || 0;
  const spent = Math.round(redoBlocks(j.body).reduce((s, b) => s + (b.cost || 0), 0) * 1e4) / 1e4;
  return { cap, spent, left: Math.floor((cap - spent) * 100) / 100 };
}

/** @param {number} n dollars */
const usd4 = (n) => String(Math.round(n * 1e4) / 1e4);

/**
 * The price of an agent that has ended goes into the header once: it is added to the one that is there at that moment. Before that keep writes down what
 * was there. After a break that tells whether it was added: a header with another price than that counts as having it, so nothing is ever added twice.
 * @param {string} file @param {import('./origin.js').Turn} turn @param {(ch: Partial<import('./origin.js').Turn>) => void} keep
 */
function pay(file, turn, keep) {
  if (turn.paid) return;
  const { had, cost } = turn;
  patch(file, (h) => {
    const has = h.cost || '';
    if (had !== undefined && had !== has) return {};
    keep({ had: has });
    return { cost: usd4((Number(has) || 0) + cost) };
  });
  keep({ paid: true });
}

/** The same for a run that was cut short. @param {string} dir @param {string} dataDir @param {Job} j @param {ReturnType<typeof origin.unchecked>} turn */
function payLeft(dir, dataDir, j, turn) {
  if (!turn || turn.paid) return j;
  const { off: _off, ...rec } = turn;
  pay(j.file, rec, (ch) => { origin.ran(dir, dataDir, j.id, { turn: Object.assign(rec, ch) }); });
  return get(dir, j.id);
}

/**
 * Close a started rework without a result (t1842): "Stop", a crashed runner. The wrapper is killed as a tree, and it writes the spending journal line
 * only at the end of a turn, so the price of an interrupted turn is often unknown. The price is the journal sum for the job (the job field) since the start of the run
 * (the header's pid_at, with no margin: pid_at is written before claude starts, and a line of the previous run can be a second before it); if the journal does not know the price, the run ceiling (of the block or the job) is counted, so the remainder is not larger than the real one.
 * The price is added to the header's cost. If there is no block without a result, null. @param {Job} j @param {string} result @param {string} [dataDir]
 * @returns {{ n: number, cost: number, priced: boolean } | null}
 */
function redoAbort(j, result, dataDir) {
  const last = redoPending(j);
  if (!last) return null;
  const dir = path.resolve(path.dirname(j.file), '..', '..');
  const turn = dataDir ? origin.unchecked(dir, dataDir, j) : null;
  if (dataDir && turn && turn.redo === last.n) {
    // Its agent had ended.
    redoFinish(j, 'не прошло', oneLine(result), turn.cost, payLeft(dir, dataDir, j, turn).head.cost || '0');
    origin.turned(dir, dataDir, j, null);
    return { n: last.n, cost: turn.cost, priced: true };
  }
  const since = Number(j.head.pid_at) || 0;
  const rows = dataDir && since ? journalRows(dataDir).filter((r) => r.job === j.id && r.at >= since) : [];
  const priced = rows.some((r) => r.cost > 0);
  const cap = last.budget > 0 ? last.budget : Number(j.head.budget) || 0;
  const runCost = Math.round((priced ? rows.reduce((s, r) => s + r.cost, 0) : cap) * 1e4) / 1e4;
  let cost = '';
  patch(j.file, (h) => ({ cost: cost = usd4((Number(h.cost) || 0) + runCost) }));
  redoFinish(j, 'не прошло', oneLine(result), runCost, cost, priced ? '' : ` (журнал расходов цены не знает — засчитан потолок запуска $${cap})`);
  return { n: last.n, cost: runCost, priced };
}

/** The message to the agent for a rework: the remarks and "How to verify". @param {Job} j @param {string} text */
function redoPrompt(j, text) {
  return [`Доработка задания ${j.id}: ${j.head.title}`, 'Человек посмотрел твой результат в этой же копии и просит поправить. Его замечания:', text,
    j.head.check ? `Как проверить (программа запустит сама, после тебя): ${j.head.check}` : ''].filter(Boolean).join('\n\n');
}

/** Append the result and the run price to the rework block (the block is at the end of the file). @param {Job} j @param {string} status @param {string} result @param {number} runCost @param {string} cost @param {string} [note] */
function redoFinish(j, status, result, runCost, cost, note = '') {
  own.edit(j.file, (src) => {
    const eol = src.includes('\r\n') ? '\r\n' : '\n';
    return `${src.replace(/\s+$/, '')}${eol}Итог: ${status} — ${result}${eol}Цена доработки: $${runCost} · всего по заданию $${cost}${note}${eol}`;
  });
}

/** The system text from agent.md. @param {Job} j @param {string} copy @param {string[]} allow */
function systemText(j, copy, allow) {
  const t = fs.readFileSync(path.join(__dirname, 'agent.md'), 'utf8');
  return t.replace(/\{\{id\}\}/g, j.id).replace(/\{\{copy\}\}/g, copy).replace(/\{\{allow\}\}/g, allow.map((a) => `- ${a}`).join('\n') || '- (нет)').trim();
}

/**
 * Process output as text (t2101): stdout and stderr with setEncoding('utf8'), so a letter split between chunks does not become a replacement character.
 * @param {import('child_process').ChildProcess} c @param {(s: string) => void} fn
 */
function readOut(c, fn) {
  for (const s of [c.stdout, c.stderr]) if (s) { s.setEncoding('utf8'); s.on('data', fn); }
}

/**
 * The command that checks the job, as it is now: check_run of its card, else the command of the job itself. A command of a card came
 * with the board, so it goes only with the consent of the person (check-allow.js); no says why it does not, '' if it does.
 * later: it is approved, but names a file that is not there yet. A job without a card has the command the person gave it.
 * @param {string} dir @param {Record<string, string>} h the header @param {string} dataDir @param {string} files the folder with the files of the command
 * @returns {{ line: string, no: string, later: boolean, heavy: boolean }}
 */
function checkNow(dir, h, dataDir, files) {
  if (!h.card) return { line: h.check || '', no: '', later: false, heavy: false };
  /** @type {any} */
  let card = null;
  try { card = require('../roadmap/board').oneCard(dir, h.card); } catch { /* without the card the command of the job is judged */ }
  const v = checkAllow.verdict(path.join(dataDir, 'plugins-data', 'roadmap'), dir, checkAllow.ofJob(card || { id: h.card }, h.check), files);
  const cut = (/** @type {string} */ s) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);
  const again = `в карте ${h.card}, верните её в очередь и снова отправьте на кредиты`;
  const no = {
    none: '',
    ok: '',
    new: `команда проверки не утверждена (${cut(v.line)}). Утвердите её ${again}`,
    changed: v.line ? `команда проверки не та, что была раньше под номером этой карты (было: ${cut(v.was || '—')}, стало: ${cut(v.line)}). Утвердите её ${again}`
      : `команды проверки в карте нет, а раньше под её номером была: ${cut(v.was || '')}. Решите это ${again}`,
    bad: `такую команду проверки программа не запускает: ${v.why === 'sign' ? `знак ${v.what}` : `${v.why} ${v.what || ''}`.trim()} (${cut(v.line)}). Поправьте её ${again}`,
    broken: `файл утверждений не читается (${v.what})`,
  }[v.st];
  return { line: v.line, no, later: v.st === 'new' && !!v.later, heavy: !!(card && card.check_heavy) };
}

/**
 * Run an "agent" job. The copy is the job's own (branch kermach/credits-cN); a repeat uses the same copy.
 * The result: rejected commands give "failed: permission X needed" and need; if the agent did not finish, failed; otherwise "How to verify" decides (checkNow,
 * roadmap/check-run.js). A check that may not run or could not start gives "not checked": the work is not to blame. If it may not run already now, the agent is not started.
 * The price is the sum of the job's runs; each run is a line in the spending journal (<data>/credits/journal.jsonl, the job field) and in cN.log.
 * @param {string} dir the project folder
 * @param {string} id
 * opt.redo (t1560) is a rework: the remarks from the waiting block "## Rework N" (redoAdd), the same claude conversation (--resume session)
 * in the same copy; the result and the price are appended to the block. If there is no copy or conversation, refuse: a rework never makes a new copy.
 * @param {{ dataDir: string, out?: (s: string) => void, redo?: boolean, turn?: string }} opt dataDir is the Kermach data folder (the API key, the spending journal); out is the feed into the terminal;
 * turn is another place in the queue of checks, for tests
 * @returns {Promise<{ id: string, status: string, result: string, cost: string, need: string[], copy: string, session: string, redo?: number }>}
 */
async function run(dir, id, opt) {
  let j = get(dir, id);
  let h = j.head;
  if (h.kind !== 'агент') throw new Error(`${id}: вид «${h.kind}» — run запускает задания вида «агент»`);
  // t1559: the panel bridge and "Use up the remainder" write "running" with this process's pid before the copy exists; this is not a second run.
  const mine = h.pid === String(process.pid);
  if (!mine && running(h)) throw new Error(busyText(id, h));
  const say = opt.out || (() => {});
  const log = (/** @type {string} */ s) => { try { own.append(dir, path.join(DIR, `${id}.log`), s.endsWith('\n') ? s : `${s}\n`); } catch { /* the journal is secondary */ } };
  let waits = false;
  /** How many times it has waited for the answer. */
  let waited = 0;
  /** The agent has finished: what waits now is the check of its work. */
  let worked = false;
  const me = String(process.pid);
  /** The header as it is in the file now; null: the job is gone. */
  const now = () => { try { return get(dir, id).head; } catch { return null; } };
  /** The job is still that of this process: it may have been stopped or changed while it waited. */
  const ours = () => { const n = now(); return !!n && n.pid === me && (worked || n.status === 'идёт'); };
  /**
   * The folder is trusted, or an error. A job that is already "running" waits for the answer of the person, as it waits for the load flag:
   * its work is neither lost nor done twice. @param {string} at @param {boolean} [goes] @returns {Promise<boolean>} whether it has waited
   */
  const trusted = async (at, goes = mine) => {
    for (let n = 0; ; n++) {
      const no = await runTrust().refused(at);
      if (!no) {
        if (waits && opt.dataDir) origin.waiting(dir, opt.dataDir, id, null);
        waits = false;
        return n > 0;
      }
      if (!goes) throw no;
      if (!waits) { waits = true; waited++; say(`${no.message}\n`); log(`${stamp()} задание ждёт: ${no.message}`); }
      if (!n && opt.dataDir) origin.waiting(dir, opt.dataDir, id, no.trust.why === 'offline' || no.trust.why === 'list' ? 'other' : worked && h.check ? 'check' : 'agent');
      await new Promise((resolve) => { setTimeout(resolve, Number(process.env.KERMACH_LOAD_POLL_MS) || 5000); });
    }
  };
  /**
   * Why nothing is started in the copy, '' if it may be. The copy goes with the project, so the answer about the project is waited for. After every wait
   * it is looked for anew and asked about itself: it may be another folder by then, or have a "no" of its own, and nobody will ever be asked about that one.
   * @param {string} copy @param {string} branch @returns {Promise<string>}
   */
  const copyShut = async (copy, branch) => {
    for (;;) {
      await trusted(dir, true);
      const found = await folder.find(dir, id, copy, branch);
      const no = found.is === 'own' ? await runTrust().refused(found.path) : null;
      if (found.is === 'own' && !no) return '';
      if ((no || found.is === 'unknown') && await runTrust().refused(dir)) continue;
      return no ? no.message : folder.refusal(id, copy, found) || `${id}: копии задания нет: ${copy}`;
    }
  };
  /** Another one has the job now, or the person has stopped it: nothing more is started, and its file stays as it is. */
  const takenOff = () => {
    const n = now();
    const result = `задание сняли или изменили, пока оно ждало: ${worked ? 'проверка не запускалась, правки агента в копии' : 'агент не запускался'}`;
    log(`${stamp()} ${result}`);
    if (opt.dataDir) origin.waiting(dir, opt.dataDir, id, null);
    return { id, status: 'не прошло', result, cost: (n && n.cost) || '0', need: [], copy: (n && n.copy) || '', session: (n && n.session) || '' };
  };
  if (await trusted(dir)) {
    if (!ours()) return takenOff();
    j = get(dir, id); h = j.head;
  }
  /** The agent of a run that was cut short has ended: only the check is left. */
  const left = opt.dataDir ? origin.unchecked(dir, opt.dataDir, j) : null;
  if (left && opt.dataDir) { j = payLeft(dir, opt.dataDir, j, left); h = j.head; }
  const open = redoPending(j);
  // The rework goes on by "Run" too.
  if (left && left.redo && open && open.n === left.redo) opt = { ...opt, redo: true };
  const redo = opt.redo ? open : null;
  /** What the agent of this very rework has cost, if it has worked. */
  const spent = left && redo && left.redo === redo.n ? left.cost : 0;
  const other = (opt.dataDir ? origin.refusal(dir, opt.dataDir, j) : '')
    || (opt.redo && h.session && !isTalk(h.session) ? `${id}: в файле задания не номер разговора — заведите новое задание` : '')
    || (opt.redo && opt.dataDir ? origin.otherTalk(dir, opt.dataDir, j) : '');
  let at = other ? null : await folder.find(dir, id, h.copy, h.branch);
  while (at && at.is === 'unknown' && at.untrusted) { await trusted(dir); at = await folder.find(dir, id, h.copy, h.branch); }
  if (mine && !ours()) return takenOff();
  if (opt.redo || other || (at && at.is === 'unknown')) {
    // The bridge already wrote "running" with its own pid and checked the state before that (redoAdd); here we check the copy, the conversation, the remarks.
    const why = other || (!opt.redo ? folder.refusal(id, h.copy, at || { is: 'gone' }) : !redo ? `${id}: замечаний для доработки нет — kermach credits redo ${id} "что поправить"`
      // Its agent has worked: that nothing can be checked, and what the next start costs, is said below.
      : spent && at && at.is !== 'unknown' ? '' : !at || at.is === 'gone' ? `${id}: копии задания нет — дорабатывать нечего` : at.is !== 'own' ? folder.refusal(id, h.copy, at) : !h.session ? `${id}: разговора прошлого запуска нет` : '');
    if (why) {
      if (mine) patch(j.file, { status: 'не прошло', result: oneLine(`не прошло: ${why}`), pid: '', pid_at: '', closed: stamp() });
      // t1842: claude did not start, so the block is closed with price 0; otherwise the next rework would consider it interrupted and count the ceiling.
      if (redo) { try { redoFinish(j, 'не прошло', oneLine(`не прошло: ${why}`), spent, String(Number(h.cost) || 0)); } catch { /* the result is in the header */ } }
      if (spent && opt.dataDir) origin.ran(dir, opt.dataDir, id, {}, spent);
      throw new Error(why);
    }
  }
  if (!opt.dataDir) {
    // The bridge wrote the "running" header; without a result the line would hang as "running, but there is no process".
    if (mine) patch(j.file, { status: 'не прошло', result: 'не прошло: нет папки данных Kermach', pid: '', pid_at: '', closed: stamp() });
    if (redo) { try { redoFinish(j, 'не прошло', 'не прошло: нет папки данных Kermach', spent, String(Number(h.cost) || 0)); } catch { /* the result is in the header */ } }
    throw new Error('нет папки данных Kermach');
  }
  const { dataDir } = opt;
  /** The job ends, and no agent was started: the conversation and the price are those of before. @param {string} why @param {boolean} [begun] what is kept of the job here is already about this run */
  const without = (why, begun = true) => {
    const result = oneLine(why);
    const cost = String(Number((now() || h).cost) || 0);
    const session = h.session || '';
    const lost = origin.ran(dir, dataDir, id, { ok: false, ...(begun ? { session } : {}) }, spent);
    if (lost) log(lost);
    patch(j.file, { status: 'не прошло', result, need: '', session, pid: '', pid_at: '', closed: stamp() });
    if (redo) { try { redoFinish(j, 'не прошло', result, spent, cost); } catch { /* the result is in the header */ } }
    log(`${stamp()} агент не запускался: ${result}`);
    return { id, status: 'не прошло', result, cost, need: [], copy: h.copy || '', session, ...(redo ? { redo: redo.n } : {}) };
  };
  // New remarks are work for the agent anyway.
  const goesOn = !!left && (!opt.redo || !!redo && left.redo === redo.n);
  const lostWork = !left || !goesOn ? '' : !at || at.is !== 'own' ? folder.refusal(id, h.copy, at || { is: 'gone' }) || `копии задания нет${h.copy ? `: ${h.copy}` : ''}`
    : left.off === 'copy' ? 'в файле задания другая копия или другой разговор' : left.off ? 'после этого задание изменили'
      : left.redo !== (redo ? redo.n : 0) ? `доработку ${left.redo} уже закрыли` : '';
  if (left && lostWork && !left.told) {
    // Never silently: a new agent is paid a second time.
    if (mine && !ours()) return takenOff();
    const { off: _off, ...was } = left;
    const no = origin.ran(dir, dataDir, id, { turn: { ...was, paid: true, told: true } });
    if (no) log(no);
    return without(`не прошло: агент уже закончил (цена $${left.cost}), но проверить его работу нельзя: ${lostWork}. Если запустить ещё раз, агент начнёт заново`, false);
  }
  const turn = left && goesOn && !lostWork ? left : null;
  if (at && at.is === 'own') {
    // The refusal of a job that is not running yet changes nothing in it.
    const no = await runTrust().refused(at.path);
    if (no && !mine) throw no;
    const shut = no && !turn ? await copyShut(at.path, at.branch) : '';
    if (mine && !ours()) return takenOff();
    if (shut) return without(`не прошло: ${shut}`);
  }
  const given = h.check;
  const rmData = path.join(dataDir, 'plugins-data', 'roadmap');
  if (h.card) checkClose.jobStarts(rmData, dir, h.card);
  const first = checkNow(dir, h, opt.dataDir, at && at.is === 'own' ? at.path : dir);
  if (first.no && !first.later && !turn) return without(`не проверено: ${first.no}`);
  // The command of a card is not in the list of the job: the agent gets it below, only while it is approved.
  const same = (/** @type {string} */ a, /** @type {string} */ b) => !!b && norm(a) === norm(allowLine([b]));
  const listed = list(h.allow, ';').filter((c) => !h.card || (!same(c, given) && !same(c, first.line)));
  // In the header read above too: origin.js keeps the job as it is in the file.
  if (first.line !== given && !turn) { const ch = { check: first.line, allow: `[${allowLine(listed)}]` }; patch(j.file, ch); Object.assign(h, ch); }
  const wt = worktree();
  let copy = h.copy;
  let branch = h.branch;
  let common = '';
  if (at && at.is === 'own') ({ path: copy, branch, common } = at);
  else {
    if (at && at.is === 'other') log(`${folder.refusal(id, copy, at)}; делаю новую копию`);
    // The copy's progress goes to the job journal too: a runner started from the panel has no output (stdio: ignore).
    const step = (/** @type {string} */ m) => { say(`${m}\n`); log(`копия: ${plain(String(m)).trim()}`); };
    try {
      // After "Reject" the unmerged branch stays (remove deletes only a merged one), so the next run takes a name with a number.
      const create = async (/** @type {string} */ name) => {
        for (;;) {
          await trusted(dir);
          if (mine && !ours()) return null;
          const made = await wt.create(dir, { name, log: step });
          if (!('untrusted' in made && made.untrusted)) return made;
        }
      };
      let r = await create(`credits-${id}`);
      for (let n = 2; r && 'error' in r && /already exists|уже есть/.test(r.error) && n < 20; n++) r = await create(`credits-${id}-${n}`);
      if (!r) return takenOff();
      if ('error' in r) throw failed(`копия проекта не создана: ${r.error}`, r);
      // By the name git has for it, as in a rework: claude keeps a conversation by its folder.
      const at1 = await folder.find(dir, id, r.path, r.branch);
      copy = at1.is === 'own' ? at1.path : r.path;
      if (at1.is === 'own') common = at1.common;
      branch = r.branch;
    } catch (e) {
      // The "running" header was written for us (the panel), so the result is "failed"; otherwise the line would hang as "running, but there is no process".
      const m = e instanceof Error ? e.message : String(e);
      if (mine) patch(j.file, { status: 'не прошло', result: oneLine(`не прошло: ${m}`), pid: '', pid_at: '', closed: stamp() });
      log(`${stamp()} не запустилось: ${m}`);
      throw e;
    }
  }
  const allow = h.card && first.line && !first.no ? [first.line, ...listed] : listed;
  const crypto = require('crypto');
  // A rework continues the previous conversation: the agent remembers what it did and sees its own changes in the copy.
  const session = redo || turn ? h.session : crypto.randomUUID();
  const unkept = turn ? '' : origin.begin(dir, opt.dataDir, j, { copy, session }, redoLeft(j).spent);
  if (unkept) log(unkept);
  patch(j.file, { status: 'идёт', result: '', need: '', copy, branch, session, pid: String(process.pid), pid_at: selfStart(), decision: '', closed: '' });
  log(`\n=== ${stamp()} ${turn ? 'агент уже закончил, осталась проверка:' : redo ? `доработка ${redo.n}` : 'запуск'} ${id} · ${h.model || 'модель по умолчанию'}${h.effort ? ` · усилие ${h.effort}` : ''} · копия ${copy} (${branch}) · разговор ${session}${redo ? ' (продолжение)' : ''}`);
  if (turn && !turn.saved) {
    const m = 'правки агента ещё не сохранены коммитом: они лежат в копии, сохраняю сейчас';
    say(`${m}\n`);
    log(m);
  }
  if (redo) log(`замечания: ${oneLine(redo.text)}`);
  log(`разрешённые команды: ${allow.join(' ; ') || '—'}`);
  /** The turn of the agent; over: it was not started, and this is the result of the run. @returns {Promise<any>} */
  const agent = async () => {
    const tmp = path.join(opt.dataDir, 'credits');
    fs.mkdirSync(tmp, { recursive: true });
    const gate = path.join(tmp, `${session}.gate.json`);
    const outFile = path.join(tmp, `${session}.job-out.json`);
    const jobFile = path.join(tmp, `${session}.job.json`);
    fs.writeFileSync(gate, JSON.stringify({ allow, copy }));
    fs.writeFileSync(jobFile, JSON.stringify({ id, project: dir, prompt: redo ? redoPrompt(j, redo.text) : jobPrompt(j), system: systemText(j, copy, allow), allow, model: h.model || '',
      effort: EFFORT_EN[/** @type {'низкое'} */ (h.effort)] || '', out: outFile, gate,
      // t1522: the job ceiling; the wrapper daemon\credits-tab.js will apply it once it starts reading the budget field (the card in "Inbox").
      // t1547: a rework has its own ceiling, the block's "Rework ceiling" line (a rework from the card reviewer's remarks).
      ...(redo && redo.budget > 0 ? { budget: redo.budget } : Number(h.budget) > 0 ? { budget: Number(h.budget) } : {}) }));
    try {
      // Right before the start: the answer, the copy and the job itself are asked for once more.
      const shut = await copyShut(copy, branch);
      if (!ours()) return { over: takenOff() };
      if (shut) return { over: without(`не прошло: ${shut}`) };
      return await new Promise((resolve) => {
        const { spawn } = require('child_process');
        const c = spawn(process.execPath, [path.join(__dirname, '..', '..', 'daemon', 'credits-tab.js'), '--data', opt.dataDir, '--session', session, ...(redo ? ['--resume'] : []), '--job', jobFile],
          { cwd: copy, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const feed = (/** @type {string} */ s) => { say(s); log(plain(s).replace(/\n$/, '')); };
        readOut(c, feed);
        c.on('error', (e) => resolve({ ok: false, subtype: 'spawn', error: e.message, cost: 0, denied: [], text: '' }));
        c.on('close', () => {
          try { resolve(JSON.parse(fs.readFileSync(outFile, 'utf8'))); } catch { resolve({ ok: false, subtype: 'no_result', error: 'обёртка вышла без итога', cost: 0, denied: [], text: '' }); }
        });
      });
    } finally {
      // Also what the wrapper writes for the conversation (the tab sum, the --settings file): a job's conversation is single-use.
      for (const f of [gate, outFile, jobFile, path.join(tmp, `${session}.json`), path.join(tmp, `${session}.settings.json`)]) { try { fs.unlinkSync(f); } catch { /* already gone */ } }
    }
  };
  /** The commit the copy stands on; '' if git does not say. */
  const headNow = async () => { try { const tip = folder.tipOf(common, branch); if (tip) return tip; const r = await git(['rev-parse', 'HEAD'], copy); return r.code ? '' : r.out.trim(); } catch { return ''; } };
  const base = turn ? turn.base || '' : await headNow();
  const res = turn ? turn.res : await agent();
  if (res.over) return res.over;
  const runCost = turn ? turn.cost : Number(res.cost) || 0;
  let committed = false;
  worked = true;
  const { ok, subtype, error, denied, text } = res;
  /** Without git: it may not start here any more, and the agent is kept first of all. */
  const tip = turn ? turn.tip || '' : folder.tipOf(common, branch);
  /** @type {import('./origin.js').Turn} */
  const rec = { redo: redo ? redo.n : 0, cost: runCost, paid: !!turn, base, tip, saved: !!turn && !!turn.saved, res: { ok, subtype, error, denied, text } };
  /** @param {Partial<import('./origin.js').Turn>} ch */
  const keepTurn = (ch) => {
    const lostTurn = origin.turned(dir, dataDir, j, Object.assign(rec, ch));
    if (lostTurn) log(lostTurn);
  };
  if (!turn) {
    // Before any wait: whatever ends this process now, the agent is neither lost nor paid a second time.
    keepTurn({});
    if (now()) pay(j.file, rec, keepTurn);
    if (!rec.tip) keepTurn({ tip: await headNow() });
  }
  /** What the copy stands on now is not what the agent has left. @param {string} head */
  const moved = (head) => {
    const [was, is] = [rec.tip, head].map((c) => (c ? c.slice(0, 8) : 'неизвестно какой'));
    return `агент закончил (цена $${runCost}), но копия стоит не на том коммите, который был после его работы (был ${was}, сейчас ${is}): его правок в ней может не быть. Если запустить ещё раз, агент начнёт заново`;
  };
  /** Why the work of the agent is not checked: it is not where it should be, or it is not kept. */
  let shut = '';
  /** The copy stands on another commit; or its work was not saved at once, and there is none in the copy now: whether there was any, nobody can say. */
  let gone = false;
  const before = waited;
  for (;;) {
    shut = await copyShut(copy, branch);
    if (!ours()) return takenOff();
    if (shut) break;
    try {
      const head = await headNow();
      if (!head) throw new Error('git не ответил, на каком коммите стоит копия');
      gone = head !== rec.tip;
      if (gone) { shut = moved(head); break; }
      committed = await commitCopy(dir, id, copy, `Kermach: задание ${id} (${session.slice(0, 8)})`);
      const late = turn ? !turn.saved : waited > before;
      gone = late && !committed && (!base || head === base);
      if (gone) shut = `агент закончил (цена $${runCost}), его правки не успели сохранить сразу, и сейчас правок агента в копии нет: проверять нечего. Если запустить ещё раз, агент начнёт заново`;
      else keepTurn({ saved: true, tip: committed ? await headNow() : head });
      break;
    } catch (e) {
      if (await runTrust().refused(dir)) continue;
      shut = `правки агента не сохранены в копии: ${e instanceof Error ? e.message : e}`;
      log(`коммит копии не удался: ${e instanceof Error ? e.message : e}`);
      break;
    }
  }
  log(`агент: ${res.subtype}${res.error ? ` — ${res.error}` : ''} · $${runCost} · правки в копии ${committed ? 'закоммичены' : turn && turn.saved ? 'закоммичены раньше' : 'не появились'}`);
  // A permission is needed: commands rejected by the gatekeeper and the agent's line saying it lacked permission for X.
  const need = [...new Set([
    ...(Array.isArray(res.denied) ? res.denied : []).filter((d) => /^(Bash|PowerShell)$/.test(d.tool) && d.command).map((d) => norm(d.command)),
    ...[...String(res.text || '').matchAll(/не хватило разрешения на\s+[«"`]?([^\n»"`]+)/g)].map((m) => norm(m[1]).replace(/[.。]$/, '')),
  ])].filter((c) => c && !(first.no && (same(c, first.line) || c.startsWith(`${norm(first.line)} `))));
  let status = 'не прошло';
  let result;
  if (need.length) result = `не прошло: нужно разрешение ${need.join(' ; ')}`;
  else if (!res.ok) result = `не прошло: агент не закончил (${res.subtype}${res.error ? `: ${res.error}` : ''})`;
  else if (shut) result = `не проверено: ${shut}`;
  else if (h.check) {
    const now = checkNow(dir, h, opt.dataDir, copy);
    const from = { root: copy, job: id };
    if (now.later) {
      result = `не прошло: в копии нет файла, который называет команда проверки (${now.line})`;
      if (h.card) checkClose.ran(rmData, dir, h.card, now.line, { st: 'failed', code: -1, out: '', why: 'noFile' }, from);
    }
    else if (now.no) result = `не проверено: ${now.no}`;
    else {
      const cmd = now.line;
      say(`\n▸ Как проверить: ${cmd}\n`);
      let at = stamp();
      const check = () => checkRun.run({
        cmd, cwd: copy, turn: opt.turn, heavy: now.heavy, flag: path.join(dir, LOAD_FLAG),
        // It may have waited for hours: the line and the consent are looked at again.
        may: async () => {
          at = stamp();
          if (!ours()) return 'задание сняли';
          // The one that waits for the answer gives its turn away: copyShut below waits.
          const found = await folder.find(dir, id, copy, branch);
          again = found.is === 'unknown' && !!found.untrusted;
          if (found.is !== 'own') return folder.refusal(id, copy, found) || `${id}: копии задания нет: ${copy}`;
          const head = await headNow();
          again = !head && !!(await runTrust().refused(dir));
          if (head !== rec.tip) return moved(head);
          const v = checkNow(dir, h, opt.dataDir, copy); return v.no || (v.line === cmd ? '' : 'команду проверки изменили, пока она ждала очереди');
        },
        onWait: (what) => { const m = what === 'load' ? `проверка тяжёлая и ждёт: стоит флаг нагрузки ${LOAD_FLAG}` : 'проверка ждёт: на этом компьютере идёт другая'; say(`${m}\n`); log(m); },
      });
      let again = false;
      let ck = await check();
      let foreign = '';
      while ((ck.untrusted || again) && !(foreign = await copyShut(copy, branch))) { again = false; ck = await check(); }
      if (!ours()) return takenOff();
      if (foreign) shut = foreign;
      log(`--- как проверить: ${cmd} (${ck.st}, код ${ck.code}, ${Math.round(ck.ms / 1000)} с)\n${plain(ck.out).trimEnd()}`);
      say(ck.out);
      // The window shows in the card how its command went here too.
      if (h.card && !foreign) checkClose.ran(rmData, dir, h.card, cmd, ck, from, at);
      const last = plain(ck.out).trim().split('\n').pop() || '';
      if (ck.st === 'passed') {
        status = 'прошло'; result = `прошло: проверка прошла (${cmd})`;
        // The window does not take the word of the job file for it, but on the same files it does not run the command a second time.
        if (h.card) checkClose.passed(rmData, dir, h.card, cmd, await checkClose.printOf(copy));
      }
      else if (ck.st === 'failed') result = `не прошло: проверка не прошла, код ${ck.code}${last ? ` — ${last}` : ''}`;
      else if (ck.st === 'timeout') result = `не прошло: проверка не уложилась в ${checkRun.LIMIT_MS / 60000} мин и остановлена (${cmd})`;
      else if (ck.why === 'refused') result = `не проверено: ${foreign || ck.what}`;
      else if (ck.why === 'lost') result = `не проверено: проверка оборвалась, её вспомогательный процесс закрылся раньше времени (${cmd}). Правки агента целы, они в копии`;
      else result = `не проверено: команда проверки не запустилась — ${ck.why === 'program' ? 'на компьютере нет нужной программы' : ck.why === 'helper' ? 'не ответил PowerShell, а без него программа не закрыла бы всё, что команда запустит' : ck.what || ck.why} (${cmd}). Правки агента целы, они в копии`;
    }
  } else { status = 'прошло'; result = `прошло: проверки нет, агент закончил — ${res.text || ''}`; }
  result = oneLine(result);
  // Before the file: the window looks at the file, and "passed" there is worth something only with this.
  const lost = origin.ran(dir, opt.dataDir, id, { ok: status === 'прошло' });
  if (lost) log(lost);
  let cost = '';
  patch(j.file, (head) => { cost = head.cost || '0'; return { status, result, need: need.join(' ; '), pid: '', pid_at: '', closed: stamp() }; });
  if (redo) { try { redoFinish(j, status, result, runCost, cost); } catch (e) { log(`итог доработки в задание не дописан: ${e instanceof Error ? e.message : e}`); } }
  // After the block: the price here is never ahead of the file. The work that could not be looked at in the copy stays unchecked: the next start goes on with it.
  origin.ran(dir, opt.dataDir, id, shut && !gone && res.ok && !need.length ? {} : { turn: null }, redo ? runCost : 0);
  log(`итог: ${status} — ${result} · цена запуска $${runCost}, всего по заданию $${cost}`);
  return { id, status, result, cost, need, copy, session, ...(redo ? { redo: redo.n } : {}) };
}

/** The job's copy, or an error. @param {string} dir @param {Job} j */
async function copyOf(dir, j) {
  if (!j.head.copy || !j.head.branch) throw new Error(`${j.id}: копии нет — задание не запускалось, принято или отклонено`);
  const at = await ownCopy(dir, j);
  if (at.is !== 'own') throw new Error(`${j.id}: папки копии нет: ${j.head.copy}`);
  return { name: path.basename(at.path), path: at.path, branch: at.branch };
}

/** The copy's changes against the project (spec item 6: "Changes" before "Accept"). @param {string} dir @param {string} id @param {{ stat?: boolean }} [o] */
async function diff(dir, id, o = {}) {
  const c = await copyOf(dir, get(dir, id));
  const r = await worktree().diffCopy(dir, c, { stat: !!o.stat });
  if ('error' in r) throw failed(r.error, r);
  // Job files (.kermach\credits) get into the copy as a project snapshot; they are not the agent's changes, so we do not show them to the person.
  const svc = `${DIR.replace(/\\/g, '/')}/`;
  if ('files' in r) {
    const files = r.files.filter((f) => !f.path.startsWith(svc));
    return { files, add: files.reduce((a, f) => a + f.add, 0), del: files.reduce((a, f) => a + f.del, 0) };
  }
  if ('patch' in r) return { patch: r.patch.split(/^(?=diff --git )/m).filter((b) => !b.startsWith(`diff --git a/${svc}`)).join('') };
  return r;
}

/**
 * "Accept": merge the copy into the project and delete it. Only for a job that passed.
 * The project's .kermach\credits files visible to git are first put into the copy: the runner changes them along the way (status, journal), and without this
 * kermach copy merge would refuse with "the person's changes in the merge files". They go only into the copy: where a part of the path is a link there, nothing is written and nothing is merged.
 * @param {string} dir @param {string} id @param {string} [dataDir] what is kept here of an agent that ended is over with it
 */
async function accept(dir, id, dataDir) {
  const j = get(dir, id);
  if (j.head.status !== 'прошло') throw new Error(`${id}: принять можно задание «прошло», а оно «${j.head.status}»`);
  const c = await copyOf(dir, j);
  const stays = (/** @type {string} */ at) => {
    const away = own.leaves(c.path, path.normalize(at));
    if (away) throw new Error(`${id}: в копии ${away} — ссылка или место вне копии, файлы заданий туда не записываются. Копия не принята, проект не изменён`);
  };
  stays(DIR);
  await commitCopy(dir, id, c.path, `Kermach: задание ${id}, остаток перед слиянием`);
  const names = fs.readdirSync(root(dir)).filter((n) => !n.endsWith('.tmp') && fs.statSync(path.join(root(dir), n)).isFile());
  const rel = names.map((n) => `${DIR.replace(/\\/g, '/')}/${n}`);
  const ign = rel.length ? await git(['check-ignore', '--', ...rel], c.path) : { code: 1, out: '' };
  const ignored = new Set(ign.out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  const sync = rel.filter((r) => !ignored.has(r));
  if (sync.length) {
    for (const r of sync) stays(r);
    for (const r of sync) own.write(c.path, path.normalize(r), { from: path.join(dir, r) });
    await commitCopy(dir, id, c.path, `Kermach: задание ${id}, файлы заданий проекта`);
  }
  const wt = worktree();
  const m = await wt.mergeCopy(dir, c);
  if ('conflict' in m) throw new Error(`конфликт слияния, проект не изменён: ${m.conflict.map((x) => `${x.file}${x.lines ? ` (строки ${x.lines})` : ''}`).join(', ')}`);
  if ('error' in m) throw failed(`${m.error}${m.humanDirty ? `: ${m.humanDirty.join(', ')}` : ''}${m.copyDirty ? `: ${m.copyDirty.join(', ')}` : ''}`, m);
  const rm = await wt.remove(c.path, { force: true });
  const files = 'files' in m ? m.files.filter((f) => !f.startsWith(`${DIR.replace(/\\/g, '/')}/`)) : [];
  patch(j.file, { decision: 'принято', copy: '', branch: '', closed: stamp() });
  if (dataDir) origin.turned(dir, dataDir, j, null);
  return { id, merged: files, commit: 'commit' in m ? m.commit : '', removed: 'removed' in rm, removeError: 'error' in rm ? rm.error : '' };
}

/** "Reject": delete the copy with its changes; the job stays as it was. @param {string} dir @param {string} id @param {string} [dataDir] as in accept */
async function reject(dir, id, dataDir) {
  // The pid comparison in the background (t2045): the window's "Reject" runs in the main process.
  const j = await idleJob(dir, id, (x) => `${id} ещё идёт (процесс ${x.head.pid}) — дождитесь итога`);
  const c = await copyOf(dir, j);
  const r = await worktree().remove(c.path, { force: true });
  if ('error' in r) throw failed(`копия не удалена: ${r.error}`, r);
  patch(j.file, { decision: 'отклонено', copy: '', branch: '', closed: stamp() });
  if (dataDir) origin.turned(dir, dataDir, j, null);
  return { id, removed: c.path, branch: r.branch, branchDeleted: r.branchDeleted };
}

/**
 * "Allow and repeat": the commands from need go into the job's list, and the run starts again in the same copy.
 * @param {string} dir @param {string} id @param {{ dataDir: string, out?: (s: string) => void }} opt
 */
async function retry(dir, id, opt) {
  const j = get(dir, id);
  const need = list(j.head.need, ';');
  if (!need.length && origin.unchecked(dir, opt.dataDir, j)) return { added: need, ...(await run(dir, id, opt)) };
  if (!need.length) throw new Error(`${id}: разрешение не требовалось — запустите заново: kermach credits run ${id}`);
  await needTrust(dir, j);
  const same = !origin.changed(dir, opt.dataDir, j);
  patch(j.file, (h) => ({ allow: `[${allowLine([...new Set([...list(h.allow, ';'), ...need])])}]`, need: '' }));
  if (same) origin.renew(dir, opt.dataDir, get(dir, id));
  return { added: need, ...(await run(dir, id, opt)) };
}

// ── The "Credits" panel (t1520): the main part on the shared plugin bridge (main\plugin-bridge.js) ──
// The window (window.js) calls handle(cmd, ...args). Long work, running an agent and a request, goes in a separate process kermach credits run cN:
// it survives closing the window, writes its own pid into the header, and "Stop" kills it as a tree. The window re-reads list on a timer.
// Credit grants: <data>\credits\grants.json, [{ "amount": 200, "from": "2026-10-29", "expires": "2026-12-02" }]; they are entered with the command
// kermach credits grants add and the bridge (grantAdd); the Settings window for them is not done yet. The remainder of each is balance() above.
// "Use up the remainder" (t1521): the topup flag of the project (settings.js, kept in the data folder), a timer in make() every three minutes while the project window is open.

const { read: settings, save: saveSettings, former } = require('./settings.js');
const origin = require('./origin.js');
const LOG_TAIL = 64 * 1024;

/** Credit grants from <data>\credits\grants.json (t1521); empty if missing or corrupt. change: a file that cannot be read now is an error, or it would be written over. @param {string} dataDir @param {boolean} [change] */
function grants(dataDir, change = false) {
  try {
    const g = JSON.parse(origin.held(() => fs.readFileSync(path.join(dataDir, 'credits', 'grants.json'), 'utf8')));
    return (Array.isArray(g) ? g : []).filter((x) => x && Number.isFinite(Number(x.amount)) && /^\d{4}-\d\d-\d\d/.test(String(x.expires)))
      .map((x) => ({ amount: Number(x.amount), expires: String(x.expires).slice(0, 10), from: /^\d{4}-\d\d-\d\d/.test(String(x.from)) ? String(x.from).slice(0, 10) : '' }))
      .sort((a, b) => a.expires.localeCompare(b.expires));
  } catch (e) {
    if (change && origin.isBusy(e)) throw e;
    return [];
  }
}

// ── The remainder by grants, the queue and "Use up the remainder" (t1521; spec, items 4, 5, 8) ──
// A grant is { amount, expires, from } in <data>\credits\grants.json. It lives from "from" (if absent, a month before expires) to the end of the day "expires"
// by the computer clock. Grants overlap: each journal turn is charged to the live grant that expires earliest, and the excess goes
// to the next one; a turn outside all live grants is not counted. This is an assumption: the Console may count differently, and the balance cannot be learned with an ordinary key.
// "Use up the remainder": in the last "days" days before the nearest grant expires, queue jobs run one by one while its remainder
// is above the reserve; before each, the load-flag file (a Russian-named .txt) in the project root is checked. The decision is the pure function plan(): everything is an input, no clock and no disk.

const { LOAD_FLAG } = checkRun;
const TOPUP_DAYS = 5;
const TOPUP_RESERVE = 5;
const JOURNAL = path.join('credits', 'journal.jsonl');
const JOURNAL_TAIL = 4 * 1024 * 1024;
const DAY = 86400000;

/** A date YYYY-MM-DD by the computer clock. @param {number} ms */
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
/** The start of the day YYYY-MM-DD by the computer clock, ms. @param {string} s */
const dayStart = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
/** The same date a month later; the 31st in a short month becomes the last day. @param {string} s */
function plusMonth(s, k = 1) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(y, m - 1 + k + 1, 0).getDate();
  return ymd(new Date(y, m - 1 + k, Math.min(d, last)).getTime());
}

/** Spending journal turns: [{ at, cost }] by time. Empty if there is no journal. @param {string} dataDir */
function journal(dataDir) {
  return journalRows(dataDir).filter((m) => m.cost > 0).map((m) => ({ at: m.at, cost: m.cost }));
}

/**
 * The whole spending journal lines (t1842: the job field is the job, kind, unpriced) by time; the last JOURNAL_TAIL bytes.
 * @param {string} dataDir @returns {{ at: number, cost: number, job: string, kind: string, unpriced: boolean }[]}
 */
function journalRows(dataDir) {
  let text = '';
  try {
    const f = path.join(dataDir, JOURNAL);
    const size = fs.statSync(f).size;
    const fd = fs.openSync(f, 'r');
    try {
      const n = Math.min(size, JOURNAL_TAIL);
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n);
      text = buf.toString('utf8');
      if (n < size) text = text.slice(text.indexOf('\n') + 1);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
  /** @type {{ at: number, cost: number, job: string, kind: string, unpriced: boolean }[]} */
  const out = [];
  for (const l of text.split('\n')) {
    if (!l.trim()) continue;
    try {
      const m = JSON.parse(l);
      const at = Number(m && m.at);
      const cost = Number(m && m.cost);
      if (Number.isFinite(at) && Number.isFinite(cost) && cost >= 0) out.push({ at, cost, job: String(m.job || ''), kind: String(m.kind || ''), unpriced: !!m.unpriced });
    } catch { /* a corrupt line, skip it */ }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The remainder of each grant by the journal turns.
 * @param {{ amount: number, expires: string, from?: string }[]} gs
 * @param {{ at: number, cost: number }[]} entries
 * @param {number} now
 * @returns {{ grants: { amount: number, from: string, expires: string, spent: number, left: number, burned: boolean }[], nearest: any, uncovered: number }}
 *   nearest is the live grant that expires earliest (with days, the number of days to the end of its last day); uncovered is the sum of turns outside the grants
 */
function balance(gs, entries, now) {
  const list = gs.map((g) => {
    const from = g.from || plusMonth(g.expires, -1);
    return { amount: g.amount, from, expires: g.expires, spent: 0, left: g.amount, burned: false, s: dayStart(from), e: dayStart(g.expires) + DAY };
  }).sort((a, b) => a.e - b.e);
  let uncovered = 0;
  for (const x of entries) {
    if (x.at > now + 60000) continue;
    let rest = x.cost;
    for (const g of list) {
      if (rest <= 0) break;
      if (x.at < g.s || x.at >= g.e || g.left <= 0) continue;
      const take = Math.min(g.left, rest);
      g.left -= take; g.spent += take; rest -= take;
    }
    uncovered += rest;
  }
  const r2 = (/** @type {number} */ n) => Math.round(n * 1e4) / 1e4;
  const out = list.map((g) => ({ amount: g.amount, from: g.from, expires: g.expires, spent: r2(g.spent), left: r2(g.left), burned: now >= g.e, _s: g.s, _e: g.e }));
  const live = out.find((g) => !g.burned && now >= g._s);
  const nearest = live ? { amount: live.amount, from: live.from, expires: live.expires, spent: live.spent, left: live.left, days: Math.ceil((live._e - now) / DAY) } : null;
  return { grants: out.map(({ _s, _e, ...g }) => g), nearest, uncovered: r2(uncovered) };
}

/**
 * The next job of the queue; the jobs go one at a time. While the folder is not trusted (shut), or a running job waits for the answer
 * about it (waits), no agent starts, and a "request", which starts none, does not wait for them.
 * mine: the job may start by itself (origin.queued); the others wait for the person.
 * @param {{ jobs: Job[], mine: (j: Job) => boolean, runs?: (j: Job) => boolean, waits?: (j: Job) => boolean, shut?: string }} o
 * @returns {{ job?: Job, going?: Job, held: Job[], why: string }} going: a job is at work, nothing else starts; held and why: the agents that are kept back
 */
function next(o) {
  const runs = o.runs || ((j) => alive(j.head.pid));
  const busy = o.jobs.filter((j) => !j.error && j.head.status === 'идёт' && runs(j));
  const going = busy.find((j) => !o.waits || !o.waits(j));
  if (going) return { going, held: [], why: '' };
  const inQueue = o.jobs.filter((j) => !j.error && j.head.status === 'в очереди' && o.mine(j));
  const held = o.shut || busy.length ? inQueue.filter((j) => j.head.kind === 'агент') : [];
  return { job: inQueue.find((j) => !held.includes(j)), held, why: held.length ? o.shut || `идёт ${busy[0].id}` : '' };
}

/**
 * The "Use up the remainder" decision for now. A pure function: the clock, the journal, the flag and the jobs are inputs.
 * mine, runs, waits, shut and held are those of next().
 * @param {{ nearest: any, jobs: Job[], mine: (j: Job) => boolean, runs?: (j: Job) => boolean, waits?: (j: Job) => boolean, shut?: string, days?: number, reserve?: number, flag?: boolean }} o
 * @returns {{ act: 'run' | 'wait' | 'idle' | 'done', reason: string, job?: Job, low?: boolean, held?: Job[] }}
 *   run means start job; wait means a job is running or the load flag is set; idle means not the time (outside the window, no grants); done means "Use up" finished (low means the remainder reached the reserve)
 */
function plan(o) {
  const days = Number.isFinite(o.days) ? Number(o.days) : TOPUP_DAYS;
  const reserve = Number.isFinite(o.reserve) ? Number(o.reserve) : TOPUP_RESERVE;
  const n = o.nearest;
  if (!n) return { act: 'idle', reason: 'начислений нет или все сгорели' };
  if (n.days > days) return { act: 'idle', reason: `до ${n.expires} ещё ${n.days} дн., «Добрать» — в последние ${days}` };
  if (n.left <= reserve) return { act: 'done', low: true, reason: `остаток $${n.left} дошёл до запаса $${reserve}` };
  const { job, going, held, why } = next(o);
  if (going) return { act: 'wait', reason: `идёт ${going.id}` };
  if (o.flag) return { act: 'wait', reason: `флаг нагрузки ${LOAD_FLAG} — пауза` };
  if (!job && held.length) return { act: 'wait', reason: why, held };
  const inQueue = o.jobs.filter((j) => !j.error && j.head.status === 'в очереди');
  if (!job) return { act: 'done', reason: inQueue.length ? `ждут вашего нажатия «Запустить»: ${inQueue.map((j) => j.id).join(', ')}; остаток $${n.left}` : `очередь пуста, остаток $${n.left}` };
  return { act: 'run', job, held, reason: `остаток $${n.left} выше запаса $${reserve}, до ${n.expires} ${n.days} дн.` };
}

/** The load flag in the project root. @param {string} dir */
const loadFlag = (dir) => fs.existsSync(path.join(dir, LOAD_FLAG));

/** Write the grants. @param {string} dataDir @param {{ amount: number, expires: string, from?: string }[]} gs */
function saveGrants(dataDir, gs) {
  origin.replace(path.join(dataDir, 'credits', 'grants.json'), gs.map((g) => ({ amount: g.amount, expires: g.expires, ...(g.from ? { from: g.from } : {}) })));
}

/** The next grant the program proposes: the same amount, both dates a month after the last one. @param {string} dataDir @param {number} [now] */
function suggestGrant(dataDir, now = Date.now()) {
  const gs = grants(dataDir);
  const last = gs[gs.length - 1];
  if (!last) return { amount: 200, from: ymd(now), expires: plusMonth(ymd(now)) };
  const from = last.from || plusMonth(last.expires, -1);
  return { amount: last.amount, from: plusMonth(from), expires: plusMonth(last.expires) };
}

/** Add a grant; without from it is today. @param {string} dataDir @param {{ amount: any, expires: string, from?: string }} g @param {number} [now] */
function addGrant(dataDir, g, now = Date.now()) {
  const amount = Number(String(g.amount).replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(`сумма «${g.amount}» — нужно число больше нуля, например 200`);
  const date = (/** @type {any} */ s, /** @type {string} */ what) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(String(s)) || ymd(dayStart(String(s))) !== String(s)) throw new Error(`${what} «${s}» — нужна дата ГГГГ-ММ-ДД, например 2026-12-02`);
    return String(s);
  };
  const expires = date(g.expires, 'дата, когда сгорает,');
  const from = g.from ? date(g.from, 'дата начисления') : ymd(now);
  if (from > expires) throw new Error(`начисление ${from} позже, чем сгорает ${expires}`);
  const gs = grants(dataDir, true);
  if (gs.some((x) => x.expires === expires && (x.from || '') === from)) throw new Error(`начисление ${from} → ${expires} уже есть`);
  gs.push({ amount, expires, from });
  gs.sort((a, b) => a.expires.localeCompare(b.expires));
  saveGrants(dataDir, gs);
  return { amount, from, expires };
}

/** Remove a grant by its expiry date. @param {string} dataDir @param {string} expires */
function removeGrant(dataDir, expires) {
  const gs = grants(dataDir, true);
  const left = gs.filter((x) => x.expires !== expires);
  if (left.length === gs.length) throw new Error(`начисления, которое сгорает ${expires}, нет`);
  saveGrants(dataDir, left);
  return gs.length - left.length;
}

/** The remainder for now: the grants with the journal. @param {string} dataDir @param {number} [now] */
const balanceNow = (dataDir, now = Date.now()) => balance(grants(dataDir), journal(dataDir), now);

/** The file tail as text. @param {string} file */
function tail(file) {
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    try {
      const n = Math.min(st.size, LOG_TAIL);
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, st.size - n);
      const s = buf.toString('utf8');
      return n < st.size ? s.slice(s.indexOf('\n') + 1) : s;
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}

/** The panel's own dictionary: i18n.<language>.json next to it (the program dictionary takes one file per language, and merging is not allowed). Cached by time and size. */
const dicts = new Map();
/** @param {string} lang */
function dict(lang) {
  if (!/^[a-z]{2}(-[A-Za-z]{2})?$/.test(lang || '')) return null;
  const file = path.join(__dirname, `i18n.${lang}.json`);
  try {
    const st = fs.statSync(file);
    const sig = `${st.mtimeMs}:${st.size}`;
    const had = dicts.get(file);
    if (had && had.sig === sig) return had.data;
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    dicts.set(file, { sig, data });
    return data;
  } catch { return null; }
}

/** The runner is started by the program, not by an agent: the marks of a tab the program itself was started from are not for it (caller.js). */
function runnerEnv() {
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  for (const k of ['CARD', 'AUTOMATION']) { delete env[`KERMACH_${k}`]; delete env[`TERMINALUS_${k}`]; }
  return env;
}

/**
 * Run kermach credits run|retry cN as a separate process without a console window; the window does not wait for it.
 * @param {string} dir @param {string} cmd @param {string} id @returns {number}
 */
function spawnRunner(dir, cmd, id) {
  const { spawn } = require('child_process');
  const c = spawn(process.execPath, [path.join(__dirname, '..', '..', 'dist', 'bin', 'kermach.cjs'), 'credits', cmd, ...(id ? [id] : [])],
    { cwd: dir, env: runnerEnv(), windowsHide: true, detached: true, stdio: 'ignore' });
  c.on('error', () => { /* the launch failed: the header stays "queued" and the window will show it */ });
  c.unref();
  return c.pid || 0;
}

/**
 * A rework without the panel (t1547: the remarks of the Roadmap card reviewer): the remarks block, the runner kermach credits redo cN
 * and the "running" header with its pid, like the bridge's "Rework" button. runner is a substitute for probes. @param {string} dir @param {string} id
 * opt.left and opt.dataDir (t1842) work as for redoAdd: the run ceiling is the remainder after closing an interrupted block.
 * @param {string} text @param {{ budget?: number, left?: boolean, dataDir?: string, why?: string, runner?: (dir: string, cmd: string, id: string) => number }} [opt]
 * Throws in a folder that is not trusted (isUntrusted), before the remarks are written.
 * @returns {{ n: number, pid: number, budget: number }}
 */
function redoStart(dir, id, text, opt = {}) {
  const no = runTrust().refusedNow(dir);
  if (no) throw no;
  const r = redoAdd(dir, id, text, { budget: opt.budget, left: opt.left, dataDir: opt.dataDir });
  const j = get(dir, id);
  const pid = (opt.runner || spawnRunner)(dir, 'redo', j.id);
  if (!pid) return { n: r.n, pid: 0, budget: r.budget };
  patch(j.file, { status: 'идёт', pid: String(pid), pid_at: String(Date.now()), result: '', closed: '' });
  try { own.append(dir, path.join(DIR, `${j.id}.log`), `\n${stamp()} ${opt.why || 'доработка'}: доработка в прежней копии ${j.head.copy}, тот же разговор (процесс ${pid})\n`); } catch { /* the journal is secondary */ }
  return { n: r.n, pid, budget: r.budget };
}

/**
 * Kill a process as a tree. The main thread does not wait for taskkill (t2045: a synchronous call held the window's "Stop" for 270 ms); the answer is a promise
 * resolved when taskkill exits. @param {number} pid @returns {Promise<void>}
 */
function killTree(pid) {
  if (process.platform !== 'win32') {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
    return Promise.resolve();
  }
  const { execFile } = require('child_process');
  return new Promise((resolve) => {
    // By its full path: `kermach credits` works in the folder of the project, and Windows looks for a short name there first.
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    try { execFile(taskkill, ['/T', '/F', '/PID', String(pid)], { windowsHide: true, timeout: 15000 }, () => resolve()); } catch { resolve(); }
  });
}

// ── The "New batch" wizard (t1368; spec of the batch plugin, "What the person sees", "Recipes") ──

/** The wizard input fields that main.js passes to batch.js. The window does not set the rest (requests, items, threshold, limits, from, kind). */
const PACK_FIELDS = ['name', 'instruction', 'model', 'maxTokens', 'effort', 'web', 'fetch', 'code', 'files', 'cards', 'lines', 'allowSecret', 'confirm'];
const PACK_MODELS = ['haiku', 'sonnet', 'opus'];
const PACK_EFFORTS = ['low', 'medium', 'high'];

/**
 * The window input becomes the batch.js input: only the wizard fields; the threshold comes from the project settings and the window can only lower it (item 6a: foreign window code cannot raise the threshold).
 * @param {string} dir @param {any} o @param {string} dataDir
 */
function packInput(dir, o, dataDir) {
  /** @type {Record<string, any>} */
  const x = {};
  const src = o && typeof o === 'object' ? o : {};
  for (const k of PACK_FIELDS) if (src[k] !== undefined) x[k] = src[k];
  for (const k of ['web', 'fetch', 'code']) x[k] = !!x[k];
  if (x.model !== undefined && !PACK_MODELS.includes(String(x.model))) throw new Error(`модель — haiku, sonnet или opus, а не «${x.model}»`);
  // The effort (t1563): low | medium | high; empty means the batch default (low).
  if (x.effort === '' || x.effort === null) delete x.effort;
  if (x.effort !== undefined && !PACK_EFFORTS.includes(String(x.effort))) throw new Error(`усилие — low, medium или high, а не «${x.effort}»`);
  for (const k of ['files', 'cards', 'allowSecret']) if (x[k] !== undefined && !Array.isArray(x[k]) && typeof x[k] !== 'string') throw new Error(`${k} — список`);
  if (typeof x.files === 'string') x.files = x.files.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
  if (typeof x.cards === 'string') x.cards = x.cards.split(/[\s,]+/).filter(Boolean);
  // The window's threshold can only lower the settings threshold (stricter), not raise it.
  const th = settings(dir, dataDir).batchThreshold;
  const w = src.threshold;
  x.threshold = typeof w === 'number' && Number.isFinite(w) && w >= 0 ? Math.min(th, w) : th;
  return x;
}

/** A board card header: the fields between --- and the "# ..." heading. Reads only the start of the file. @param {string} file */
function cardHead(file) {
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try { const b = Buffer.alloc(4096); text = b.subarray(0, fs.readSync(fd, b, 0, 4096, 0)).toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return null; }
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n(?:#\s*(.*))?/.exec(text);
  if (!m) return null;
  /** @type {Record<string, string>} */
  const h = {};
  for (const l of m[1].split(/\r?\n/)) { const k = /^([a-z_]+):\s*(.*)$/.exec(l); if (k) h[k[1]] = k[2].trim(); }
  return { id: h.id || '', title: (m[2] || '').trim(), phase: h.phase || '', status: h.status || '', draft: require('../roadmap/board').isYes(h.draft) };
}

/**
 * Board cards for step 1 with a filter: phase, status, drafts ('only' means only drafts, 'no' means none, otherwise all).
 * The newest first, at most 300; the phases and statuses are for the drop-down lists.
 * @param {string} dir @param {{ phase?: string, status?: string, draft?: string, q?: string }} [f]
 */
function boardCards(dir, f = {}) {
  const rd = path.join(dir, '.kermach', 'roadmap');
  let names = [];
  try { names = fs.readdirSync(rd).filter((n) => /^t\d{1,6}\.md$/.test(n)); } catch { return { cards: [], phases: [], statuses: [], total: 0 }; }
  const all = names.map((n) => cardHead(path.join(rd, n))).filter((c) => c && /^t\d+$/.test(c.id));
  const cards = /** @type {{ id: string, title: string, phase: string, status: string, draft: boolean }[]} */ (all);
  const phases = [...new Set(cards.map((c) => c.phase).filter(Boolean))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)) || a.localeCompare(b));
  const statuses = [...new Set(cards.map((c) => c.status).filter(Boolean))].sort();
  const q = String(f.q || '').trim().toLowerCase();
  const hit = cards.filter((c) => (!f.phase || c.phase === f.phase) && (!f.status || c.status === f.status)
    && (f.draft === 'only' ? c.draft : f.draft === 'no' ? !c.draft : true) && (!q || `${c.id} ${c.title}`.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)));
  return { cards: hit.slice(0, 300), total: hit.length, phases, statuses };
}

/**
 * Built-in recipes (spec, "Recipes"): the texts come from the window language dictionary, with the Russian ones as a fallback.
 * source: files | cards | lines; files is the default mask.
 * maxTokens is the recipe's answer plus the model's thinking (t1563): in Claude 5 thinking is always on and counts toward the limit;
 * effort is its depth (output_config.effort), low for all built-in ones.
 * @param {(k: string, ru: string) => string} t
 */
const builtinRecipes = (t) => [
  { id: 'summary', name: t('rcpSummary', 'Выжимка по каждому файлу'), source: 'files', files: 'docs/*.md', model: 'haiku', maxTokens: 4000, effort: 'low', web: false, fetch: false, code: false,
    instruction: t('rcpSummaryText', 'О чём этот файл — в пяти строках. Без вступлений, только суть: что в нём лежит и для чего он нужен.') },
  { id: 'review', name: t('rcpReview', 'Ревью по списку правил'), source: 'files', files: 'src/**/*.js', model: 'sonnet', maxTokens: 8000, effort: 'low', web: false, fetch: false, code: false,
    instruction: t('rcpReviewText', 'Проверь файл по правилам ниже. На каждое нарушение — строка «нарушение — номер строки — почему». Нарушений нет — ответ «нет».\n\nПравила:\n1. …\n2. …') },
  { id: 'research', name: t('rcpResearch', 'Исследование по списку'), source: 'lines', model: 'sonnet', maxTokens: 12000, effort: 'low', web: true, fetch: true, code: false,
    instruction: t('rcpResearchText', 'Строка — вопрос или адрес сайта. Найди ответ в интернете и прочитай нужные страницы. Ответ — коротко, со ссылками на источники.') },
  { id: 'cards', name: t('rcpCards', 'Проверка карт доски'), source: 'cards', model: 'sonnet', maxTokens: 8000, effort: 'low', web: false, fetch: false, code: false,
    instruction: t('rcpCardsText', 'Проверь карту по правилам хорошей карты. Ответ списком: где «Как проверить» расплывчато, где не названы файлы, где карта слишком большая и её стоит разделить. Всё хорошо — ответ «нет замечаний».') },
];

/** Recipe headings to fields. @type {Record<string, string>} */
const RECIPE_HEADS = { 'источник': 'source', 'source': 'source', 'указание': 'instruction', 'instruction': 'instruction', 'модель': 'model', 'model': 'model',
  'инструменты': 'tools', 'tools': 'tools', 'формат ответа': 'format', 'format': 'format', 'длина ответа': 'maxTokens', 'max_tokens': 'maxTokens',
  'усилие': 'effort', 'effort': 'effort' };

/**
 * A custom recipe is a .md in .kermach\batch\recipes\ (spec, "Recipes"): "# name", then "## Source" (files: mask | cards | lines),
 * "## Instruction", "## Model", "## Tools" (web search, page reading, code), "## Answer format" is appended to the instruction,
 * "## Answer length" (max_tokens, 8000 by default), "## Effort" is low, medium or high (the headings and the effort words are Russian in the file; low by default, t1563).
 * @param {string} file @returns {any}
 */
function parseRecipe(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  /** @type {Record<string, string>} */
  const sec = {};
  let name = path.basename(file, '.md');
  let cur = '';
  for (const l of text.split(/\r?\n/)) {
    const h1 = /^#\s+(.+)$/.exec(l);
    const h2 = /^##\s+(.+?)\s*$/.exec(l);
    if (h1 && !cur) { name = h1[1].trim(); continue; }
    if (h2) { cur = RECIPE_HEADS[h2[1].toLowerCase()] || ''; if (cur) sec[cur] = ''; continue; }
    if (cur) sec[cur] += `${l}\n`;
  }
  const s = (/** @type {string} */ k) => String(sec[k] || '').trim();
  const src = s('source').toLowerCase();
  const source = /^(карт|cards)/.test(src) ? 'cards' : /^(строк|lines)/.test(src) ? 'lines' : 'files';
  const files = source === 'files' ? s('source').replace(/^(файлы|files)\s*:?\s*/i, '').replace(/`/g, '').trim() : '';
  const tools = s('tools').toLowerCase();
  const m = s('model').toLowerCase();
  const model = PACK_MODELS.find((x) => m.includes(x)) || 'sonnet';
  const mt = Number(s('maxTokens').replace(/\D+/g, ''));
  const ef = s('effort').toLowerCase();
  const effort = /^(low|низк|низьк|niedrig)/.test(ef) ? 'low' : /^(medium|средн|середн|mittel)/.test(ef) ? 'medium' : /^(high|высок|висок|hoch)/.test(ef) ? 'high' : '';
  if (ef && !effort) throw new Error(`«## Усилие»: low, medium или high, а не «${s('effort')}»`);
  const instr = s('instruction') + (s('format') ? `\n\nФормат ответа:\n${s('format')}` : '');
  if (!instr.trim()) throw new Error('нет раздела «## Указание»');
  return { id: `own:${path.basename(file)}`, name, own: true, source, files, model, maxTokens: mt > 0 ? mt : 8000, effort: effort || 'low',
    web: /веб-поиск|web search|search/.test(tools), fetch: /чтение страниц|web fetch|fetch/.test(tools), code: /код|code/.test(tools), instruction: instr };
}

/** Recipes: built-in and custom ones from .kermach\batch\recipes\*.md (a corrupt one comes with an error, which the wizard shows). @param {string} dir @param {string} lang */
function recipes(dir, lang) {
  const d = dict(lang) || {};
  const t = (/** @type {string} */ k, /** @type {string} */ ru) => (typeof d[`credits.${k}`] === 'string' ? d[`credits.${k}`] : ru);
  const out = builtinRecipes(t);
  const rd = path.join(dir, '.kermach', 'batch', 'recipes');
  let names = [];
  try { names = fs.readdirSync(rd).filter((n) => /\.md$/i.test(n)).sort(); } catch { /* no custom ones */ }
  for (const n of names) {
    try { out.push(parseRecipe(path.join(rd, n))); } catch (e) { out.push({ id: `own:${n}`, name: n, own: true, error: e instanceof Error ? e.message : String(e) }); }
  }
  return out;
}

/** The job fields for the window. @param {Job} j @param {boolean} here the job ran on this computer */
const view = (j, here) => ({ id: j.id, num: j.num, error: j.error || '', running: j.head.status === 'идёт' && alive(j.head.pid), hasLog: fs.existsSync(path.join(path.dirname(j.file), `${j.id}.log`)),
  hasAnswer: fs.existsSync(path.join(path.dirname(j.file), `${j.id}.answer.md`)), ...j.head, body: j.body,
  // t1560: "Rework" is for a finished agent job with a live copy and conversation; redos is how many reworks there already were.
  canRedo: !j.error && !redoBlocked(j, here), redos: j.error ? 0 : redoBlocks(j.body).length });

/**
 * The bridge factory: one instance per project window. ctx.project.path is the project folder; ctx.dataDir is <data>\plugins-data\credits,
 * and the Kermach data folder is two levels above.  * ctx.runner is a launch substitute for probes: (dir, cmd, id) => pid. ctx.notify is the bridge notification (plugin-bridge.js).
 * For probes: ctx.now is a substitute clock, ctx.tickMs is the "Use up" timer step (0 means no timer, the tick is called by the topupTick command),
 * ctx.batchMs is the batch poll step (0 means only the poll at creation, below zero means not even that; the tick is the batchTick command).
 * @param {{ project: { path: string }, dataDir: string, log?: (m: string) => void, runner?: (dir: string, cmd: string, id: string) => number,
 *   notify?: (o: { sid: string, state: string, text: string }) => void, now?: () => number, tickMs?: number, batchMs?: number }} ctx
 */
function make(ctx) {
  const dir = ctx.project && ctx.project.path;
  const dataDir = path.resolve(ctx.dataDir, '..', '..');
  const runner = ctx.runner || spawnRunner;
  const limits = (() => { try { return require('../limits/main'); } catch { return null; } })();
  /** @param {string} id */
  const ref = (id) => { if (!REF_RE.test(String(id || ''))) throw new Error(`нет задания «${id}»`); return String(id); };
  const now = ctx.now || Date.now;
  const say = (/** @type {string} */ m) => { try { if (ctx.log) ctx.log(`кредиты: ${m}`); } catch { /* the journal is secondary */ } };
  /** A notification once per grant and reason. @param {string} expires @param {string} what @param {string} text */
  const tell = (expires, what, text) => {
    const st = settings(dir, dataDir);
    const had = Array.isArray(st.notified[expires]) ? st.notified[expires] : [];
    if (had.includes(what)) return false;
    saveSettings(dir, dataDir, { notified: { ...st.notified, [expires]: [...had, what] } });
    say(`уведомление: ${text}`);
    try { if (ctx.notify) ctx.notify({ sid: `credits-${what}`, state: 'done', text }); } catch (e) { say(`уведомление не показано: ${e instanceof Error ? e.message : e}`); }
    return true;
  };
  /**
   * Run a job as a separate process (t1559): the "running" header with the runner pid at once, before the project copy (up to a minute for a large project),
   * and the first journal line about preparation. If the runner did not start (pid 0), we leave the header alone. The runner's run() skips its own pid in the header.
   * @param {Job} j @param {string} why @param {string} [cmd] run or redo (t1560) @param {boolean} [again] in the copy the job has
   */
  const start = (j, why, cmd = 'run', again = false) => {
    const pid = runner(dir, cmd, j.id);
    // The "running" header with the pid in advance applies only to an agent job: its run() erases the pid itself at the end. A request neither writes nor erases the pid
    // (a second launch holds the cN.lock lock, request.js), and a dead pid would remain. pid_at is the runner start time: "Stop" compares it.
    if (!pid || j.head.kind !== 'агент') return pid || 0;
    patch(j.file, { status: 'идёт', pid: String(pid), pid_at: String(Date.now()), result: '', closed: '' });
    const prep = cmd === 'redo' ? `доработка в прежней копии ${j.head.copy}, тот же разговор` : again ? `запускаю в прежней копии ${j.head.copy}` : 'готовлю копию проекта — у большого проекта до минуты';
    try { own.append(dir, path.join(DIR, `${j.id}.log`), `\n${stamp()} ${why}: ${prep} (процесс ${pid})\n`); } catch { /* the journal is secondary */ }
    return pid;
  };
  /**
   * A repeat after a failed rework (t1842): "Run again" and "Allow and repeat" continue it: the same conversation and copy,
   * the remarks of the last block as a new block, and the ceiling is the rest of the rework ceiling. If the runner crashed (the header says running, but there is no process), the block
   * is closed with the price from the journal. If the last block passed, there are no blocks, or there is no copy or conversation, null: an ordinary run.
   * @param {Job} j @param {string} why @param {boolean} own the folder in the job is its copy
   */
  const redoAgain = (j, why, own) => {
    const b = redoBlocks(j.body);
    const last = b[b.length - 1];
    const cut = j.head.status === 'идёт' && !alive(j.head.pid);
    // The agent has ended, and its work is not checked: the same run goes on with the check, or says why it cannot.
    const turn = origin.unchecked(dir, dataDir, j);
    if (turn && !turn.redo && !turn.told) return null;
    if (turn && last && !last.done && turn.redo === last.n) return { n: last.n, budget: last.budget, redo: true, pid: start(j, `${why} — проверка доработки ${last.n}`, 'redo') };
    if (!last || last.ok || !last.text || j.head.kind !== 'агент' || !own || !j.head.session) return null;
    if (cut) {
      redoAbort(j, 'не прошло: раннер доработки упал, итога нет', dataDir);
      patch(j.file, { status: 'не прошло', result: 'не прошло: раннер доработки упал, итога нет', pid: '', pid_at: '', closed: stamp() });
    }
    const r = redoAdd(dir, j.id, last.text, { left: true, dataDir });
    return { n: r.n, budget: r.budget, redo: true, pid: start(get(dir, j.id), `${why} — повтор доработки ${last.n}`, 'redo') };
  };
  /** A stopped rework is closed; the one whose agent has ended stays open for its check. @param {string} id @param {string} result */
  const endRedo = (id, result) => {
    const j = get(dir, id);
    const turn = origin.unchecked(dir, dataDir, j);
    const last = redoPending(j);
    if (!turn || !last || turn.redo !== last.n) redoAbort(j, result, dataDir);
  };
  /** The folder of the job is the same as when git was asked about it. @param {Job} j @param {Job} was */
  const sameCopy = (j, was) => {
    if (j.head.copy !== was.head.copy || j.head.branch !== was.head.branch) throw new Error(`${j.id}: задание меняется прямо сейчас — повторите через минуту`);
  };
  /** @param {Job} j an agent job may run again in its copy; git gave no answer: an error */
  const inCopy = async (j) => {
    const at = j.head.kind === 'агент' ? await folder.find(dir, j.id, j.head.copy, j.head.branch) : null;
    if (at && at.is === 'unknown') throw failed(folder.refusal(j.id, j.head.copy, at), at);
    return !!at && at.is === 'own';
  };
  /** The job may start by itself. @param {Job} j */
  const mine = (j) => origin.queued(dir, dataDir, j);
  /** A running job waits for the answer about the folder. @param {Job} j */
  const waits = (j) => !!origin.waitsFor(dir, dataDir, j);
  /** @param {Job} j */
  const queuedAgent = (j) => !j.error && j.head.status === 'в очереди' && j.head.kind === 'агент' && mine(j);
  /** The agents of "Use up the remainder" wait until the folder is trusted. */
  let shut = false;
  /** A "Use up the remainder" step: the plan() decision and, if it is time, a launch of one job. If the remainder reached the reserve, a notification, even without "Use up". */
  const topupTick = () => {
    const st = settings(dir, dataDir);
    const b = balanceNow(dataDir, now());
    const n = b.nearest;
    if (n && n.left <= st.reserve) tell(n.expires, 'low', `Кредиты: остаток $${n.left} дошёл до запаса $${st.reserve} (начисление до ${n.expires})`);
    if (!st.topup) return { act: 'off', reason: '«Добрать остаток» выключен', nearest: n };
    const jobs = read(dir);
    const no = jobs.some(queuedAgent) ? runTrust().refusedNow(dir) : null;
    const p = plan({ nearest: n, jobs, mine, waits, shut: no ? no.message : '', days: st.days, reserve: st.reserve, flag: loadFlag(dir) });
    /** @type {any} */
    const out = { act: p.act, reason: p.reason, nearest: n };
    const held = !!no && !!p.held && p.held.length > 0;
    if (no && held) {
      // Said once. The server of a network folder is asked for the next step.
      if (!shut) say(`«Добрать остаток» ждёт: ${no.message}`);
      void runTrust().refused(dir);
    }
    shut = held;
    if (p.act === 'run' && p.job) {
      // The "running" header at once: a next tick before the runner writes it itself will not start a second job.
      const pid = start(p.job, '«Добрать остаток»');
      out.id = p.job.id; out.pid = pid;
      say(`«Добрать остаток»: ${pid ? `запущено ${p.job.id} (процесс ${pid})` : `${p.job.id} не запустилось`} — ${p.reason}`);
    } else if (p.act === 'done' && n) {
      tell(n.expires, 'done', `Кредиты: «Добрать остаток» закончил — ${p.reason}`);
    }
    return out;
  };
  const tickMs = ctx.tickMs === undefined ? 3 * 60 * 1000 : ctx.tickMs;
  const timer = tickMs > 0 ? setInterval(() => { try { topupTick(); } catch (e) { say(`«Добрать остаток»: ${e instanceof Error ? e.message : e}`); } }, tickMs) : null;
  if (timer && timer.unref) timer.unref();
  // Batches (t1367, batch.js): server polling right when the project window opens and every 5 minutes while it stays open.
  // All batch actions go one at a time (the lock chain): a poll and a send do not overwrite each other's list.
  const batch = require('./batch');
  let lock = Promise.resolve();
  /** @template T @param {() => Promise<T> | T} f @returns {Promise<T>} */
  const one = (f) => { const p = lock.then(f, f); lock = p.then(() => undefined, () => undefined); return p; };
  const batchTick = () => one(() => batch.poll(dir, dataDir, {
    now: now(), log: say,
    notify: (p, text) => { if (ctx.notify) ctx.notify({ sid: `credits-batch-${p.id}`, state: 'done', text }); },
  }));
  const autoTick = () => { batchTick().then((r) => { for (const e of r.errors) say(`пачки: ${e}`); }, (e) => say(`пачки: ${e instanceof Error ? e.message : e}`)); };
  const batchMs = ctx.batchMs === undefined ? 5 * 60 * 1000 : ctx.batchMs;
  const batchTimer = dir && batchMs > 0 ? setInterval(autoTick, batchMs) : null;
  if (batchTimer && batchTimer.unref) batchTimer.unref();
  if (dir && batchMs >= 0) autoTick();
  /** For the window: what a running job waits for, if it does (origin.waiting). @param {Job} j */
  const trustWait = (j) => {
    const what = !j.error && alive(j.head.pid) ? origin.waitsFor(dir, dataDir, j) : '';
    return what ? { trustWait: what } : {};
  };
  /** @type {Record<string, (...a: any[]) => any>} */
  const cmds = {
    async list() {
      await origin.look(dataDir);
      const spent = limits && limits.readCredits ? limits.readCredits(dataDir) : null;
      /** @type {any[]} */
      let packs = [];
      try { packs = batch.view(dir, dataDir, now()); } catch (e) { say(`пачки: ${e instanceof Error ? e.message : e}`); }
      const was = former(dir, dataDir);
      return { jobs: read(dir).map((j) => ({ ...view(j, !j.error && origin.known(dir, dataDir, j)), ...(!j.error && j.head.status === 'в очереди' && !origin.queued(dir, dataDir, j) ? { waits: true } : {}), ...trustWait(j) })), spent, grants: grants(dataDir), balance: balanceNow(dataDir, now()), settings: settings(dir, dataDir), now: now(), packs, ...(was.length ? { former: was } : {}), ...(await runTrust().refused(dir) ? { untrusted: true } : {}) };
    },
    /** The whole queue one job at a time from top to bottom, as a separate process kermach credits run (without an id). */
    async runQueue() {
      const jobs = read(dir);
      // A "request" starts no agent: it waits neither for the answer about the folder nor for a job that waits for it.
      const request = jobs.some((j) => !j.error && j.head.status === 'в очереди' && j.head.kind !== 'агент' && mine(j));
      if (!request && jobs.some(queuedAgent)) await runTrust().need(dir);
      // The pid comparison in the background (t2045); if the headers changed while we waited for the shell, compare again.
      /** @param {Job[]} js */
      const heads = (js) => js.filter((j) => !j.error && j.head.status === 'идёт' && alive(j.head.pid) && !(request && waits(j)));
      for (let n = 0; n < 5; n++) {
        const going = heads(read(dir));
        for (const j of going) { const why = await busyAsync(j.id, j.head); if (why) throw new Error(why); }
        const now2 = heads(read(dir));
        if (now2.length === going.length && now2.every((j, i) => j.id === going[i].id && sameHead(j.head, going[i].head))) return { pid: runner(dir, 'run', '') };
      }
      throw new Error('задания меняются прямо сейчас — повторите через минуту');
    },
    /** A "Use up the remainder" step now (the timer calls it itself). */
    topupTick: () => topupTick(),
    /** The grants with remainders and a proposal for the next one (for Settings, "API credits"). */
    grants: () => ({ ...balanceNow(dataDir, now()), suggest: suggestGrant(dataDir, now()) }),
    /** @param {{ amount: any, expires: string, from?: string }} g */
    grantAdd: (g) => addGrant(dataDir, g || /** @type {any} */ ({}), now()),
    /** @param {string} expires */
    grantRemove: (expires) => ({ removed: removeGrant(dataDir, String(expires || '')) }),
    /** The "Use up" window and reserve. @param {{ days?: any, reserve?: any }} o */
    topupSet(o) {
      /** @type {Record<string, number>} */
      const ch = {};
      for (const k of /** @type {const} */ (['days', 'reserve'])) {
        if (!o || o[k] === undefined) continue;
        const v = Number(String(o[k]).replace(',', '.'));
        if (!Number.isFinite(v) || v < 0 || (k === 'days' && v > 31)) throw new Error(`${k}: «${o[k]}» — нужно число${k === 'days' ? ' от 0 до 31' : ' не меньше нуля'}`);
        ch[k] = v;
      }
      return saveSettings(dir, dataDir, ch);
    },
    /** @param {{ title: string, text?: string, kind?: string, model?: string, effort?: string, check?: string }} f */
    add(f) {
      const kind = f.kind && KINDS.includes(f.kind) ? f.kind : '';
      const id = add(dir, { title: String(f.title || '').trim(), body: String(f.text || ''), kind: kind || undefined, model: f.model || undefined,
        effort: f.effort || undefined, check: f.check || undefined, allow: [] });
      // Not kept: the job stays, and it waits for "Run".
      try { origin.send(dir, dataDir, get(dir, id)); } catch (e) { say(`${id}: запись о задании не сохранена: ${e instanceof Error ? e.message : e}`); }
      return { id };
    },
    /** "Run" and "Run again"; after a failed or crashed rework, its repeat (t1842). @param {string} id */
    async run(id) {
      const j0 = get(dir, ref(id));
      await needTrust(dir, j0);
      const own = await inCopy(j0);
      const j = await idleJob(dir, j0.id);
      sameCopy(j, j0);
      origin.renew(dir, dataDir, j);
      const again = redoAgain(j, 'нажато «Запустить заново»', own);
      if (again) return again;
      return { pid: start(j, 'нажато «Запустить»', 'run', own) };
    },
    /**
     * "Rework" (t1560): the remarks go into the job as a block at once (the runner is a separate process and reads them from the file), then kermach credits redo cN runs:
     * the same conversation in the same copy. @param {string} id @param {string} text
     */
    async redo(id, text) {
      const j0 = get(dir, ref(id));
      await needTrust(dir, j0);
      if (j0.head.kind === 'агент') await ownCopy(dir, j0);
      const j = get(dir, j0.id);
      sameCopy(j, j0);
      // t1842: the run ceiling is the rest of the job's rework ceiling, as for a rework from the reviewer's remarks.
      const r = redoAdd(dir, j.id, String(text || ''), { left: true, dataDir });
      origin.renew(dir, dataDir, j);
      return { n: r.n, budget: r.budget, pid: start(get(dir, j.id), 'нажато «Доработать»', 'redo') };
    },
    /** "Allow and repeat": the need commands go into allow at once (the file changes before the run), then an ordinary run. @param {string} id */
    async retry(id) {
      const j0 = get(dir, ref(id));
      if (!list(j0.head.need, ';').length) throw new Error(`${j0.id}: разрешение не требовалось`);
      await needTrust(dir, j0);
      const own = await inCopy(j0);
      // The comparison in the background (t2045); the header was re-read after it, and need is taken from there.
      const j = await idleJob(dir, j0.id);
      sameCopy(j, j0);
      const need = list(j.head.need, ';');
      if (!need.length) throw new Error(`${j.id}: разрешение не требовалось`);
      patch(j.file, (h) => ({ allow: `[${allowLine([...new Set([...list(h.allow, ';'), ...need])])}]`, need: '' }));
      origin.renew(dir, dataDir, get(dir, j.id));
      // t1842: if a rework failed, the repeat continues it: the same conversation, the same remarks, the rest of the ceiling.
      const again = redoAgain(get(dir, j.id), 'нажато «Разрешить и повторить»', own);
      if (again) return { added: need, ...again };
      return { added: need, pid: start(j, 'нажато «Разрешить и повторить»', 'run', own) };
    },
    /** @param {string} id */
    async stop(id) {
      const j = get(dir, ref(id));
      const pid = Number(j.head.pid);
      if (!(j.head.status === 'идёт' && alive(j.head.pid))) throw new Error(`${j.id} не идёт`);
      if (pid === process.pid) throw new Error(`${j.id} запущено внутри программы — остановить можно только закрыв её`);
      // t1574: the runner crashed, the header stayed "running", and Windows gave the pid to another program. We kill the tree only if
      // the process start time matched pid_at; if it did not match or there is none, we leave the process alone and take the job off "running".
      // The comparison is in the background (t2045). While we waited for the shell, the job could have finished or started again: we do not overwrite its result
      // and do not kill a new runner by the old comparison.
      const st = await procStateAsync(pid, j.head.pid_at);
      const k = get(dir, j.id).head;
      if (!(k.status === 'идёт' && alive(k.pid))) throw new Error(`${j.id} не идёт`);
      if (!sameHead(j.head, k)) throw new Error(`${j.id} запущено заново, пока я сверял процесс, — нажмите «Стоп» ещё раз`);
      if (st !== 'yes') {
        endRedo(j.id, 'не прошло: раннер не опознан — снято человеком');
        patch(j.file, { status: 'не прошло', result: `не прошло: процесс ${pid} не опознан как раннер задания (номер мог достаться другой программе) — не гасил`, pid: '', pid_at: '', closed: stamp() });
        try { own.append(dir, path.join(DIR, `${j.id}.log`), `${stamp()} «Стоп»: процесс ${pid} не опознан как раннер (время запуска не совпало) — не гасил, задание снято\n`); } catch { /* the journal is secondary */ }
        return { stopped: 0, unknown: pid };
      }
      await killTree(pid);
      // While taskkill ran, the main thread was free (t2045): the runner could have written its result, and we do not overwrite it.
      if (!sameHead(k, get(dir, j.id).head)) return { stopped: pid };
      // t1842: for an interrupted rework, the result and price go into the block while the header still has pid_at; otherwise the spent amount would not enter the rest of the ceiling.
      endRedo(j.id, 'не прошло: остановлено человеком');
      patch(j.file, { status: 'не прошло', result: 'не прошло: остановлено человеком', pid: '', pid_at: '', closed: stamp() });
      try { own.append(dir, path.join(DIR, `${j.id}.log`), `${stamp()} остановлено человеком (процесс ${pid})\n`); } catch { /* the journal is secondary */ }
      return { stopped: pid };
    },
    /** @param {string} id */
    accept: (id) => accept(dir, ref(id), dataDir),
    /** @param {string} id */
    reject: (id) => reject(dir, ref(id), dataDir),
    /** @param {string} id */
    diff: (id) => diff(dir, ref(id)),
    /** The job journal and answer. @param {string} id */
    log(id) {
      const j = get(dir, ref(id));
      return { log: tail(path.join(root(dir), `${j.id}.log`)), answer: tail(path.join(root(dir), `${j.id}.answer.md`)) };
    },
    /** @param {boolean} on */
    topup(on) {
      const st = saveSettings(dir, dataDir, { topup: !!on });
      // When turned on, the first step runs at once, not in three minutes.
      if (on) { try { topupTick(); } catch (e) { say(`«Добрать остаток»: ${e instanceof Error ? e.message : e}`); } }
      return st;
    },
    /** The checkbox "Card agents may send batches" (t1675): it is switched on only here. @param {boolean} on */
    batchAgents: (on) => saveSettings(dir, dataDir, { batchAgents: on === true }),
    /** The person has seen the line about what was on in the project folder. */
    formerSeen: () => { saveSettings(dir, dataDir, { formerSeen: true }); return true; },
    /** @param {string} lang */
    i18n: (lang) => ({ dict: dict(lang) }),
    /** The project's batches for the window. */
    batchList: () => ({ packs: batch.view(dir, dataDir, now()), now: now() }),
    /** How many requests and what they cost, before sending. @param {any} o */
    batchEstimate: (o) => batch.estimate(dir, packInput(dir, o, dataDir)),
    /** Sending from the wizard: only the wizard fields, the threshold from the settings (packInput). @param {any} o */
    batchSend: (o) => one(() => batch.send(dir, dataDir, packInput(dir, o, dataDir), { now: now() })),
    /** Board cards for wizard step 1. @param {any} f */
    batchCards: (f) => boardCards(dir, f && typeof f === 'object' ? f : {}),
    /** Wizard recipes: built-in ones in the window language and custom ones from .kermach\batch\recipes\. @param {string} lang */
    batchRecipes: (lang) => ({ recipes: recipes(dir, String(lang || 'ru')) }),
    /** Ask the server now (the timer calls it itself). */
    batchTick: () => batchTick(),
    /** @param {string} id */
    batchCancel: (id) => one(() => batch.cancel(dir, dataDir, String(id || ''))),
    /**
     * A repeat of errored, expired, a continuation of paused (pause_turn), or of truncated ones with the limit o.maxTokens (twice as large by default) and the effort o.effort (t1563).
     * @param {string} id @param {'errored'|'expired'|'paused'|'truncated'} what @param {{ maxTokens?: number, effort?: string }} [o]
     */
    batchRetry: (id, what, o) => one(() => batch.again(dir, dataDir, String(id || ''), what, { now: now() },
      o && typeof o === 'object' ? { maxTokens: o.maxTokens, effort: o.effort } : {})),
    /** @param {string} id */
    batchRemove: (id) => one(() => batch.remove(dir, dataDir, String(id || ''))),
    /** The batch summary file. @param {string} id */
    batchSummary: (id) => ({ text: batch.summary(dir, String(id || '')) }),
  };
  return {
    /** @param {string} cmd @param {...any} a */
    async handle(cmd, ...a) {
      if (!dir) return { error: 'нет папки проекта' };
      const f = cmds[cmd];
      if (!f) return { error: `нет команды ${cmd}` };
      try { return await f(...a); } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
    },
    stop() { if (timer) clearInterval(timer); if (batchTimer) clearInterval(batchTimer); },
  };
}

// The storage is properties of the factory: cli.js and request.js take them as before (require('./main').read and so on).
module.exports = Object.assign(make, { DIR, KINDS, EFFORTS, STATUS, MODEL, EDITABLE, root, read, scan, scanMemo, add, get, done, edit, guessKind, list, parse,
  needTrust, runTrust, next, cmdAllowed, splitCmd, alive, sameProc, procState, procStateAsync, busyAsync, running, selfStart, run, accept, reject, retry, diff, ownCopy, redoAdd, redoBlocks, redoBlocked, redoStart, redoLeft, redoAbort, REDO_MIN, journalRows, patchHead: patch, stamp, settings, saveSettings, grants,
  journal, balance, balanceNow, plan, loadFlag, addGrant, removeGrant, suggestGrant, plusMonth, LOAD_FLAG, TOPUP_DAYS, TOPUP_RESERVE, recipes, packInput, readOut });
