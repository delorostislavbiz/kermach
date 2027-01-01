// @ts-check
// The card checker (t1330): the agent closed the card, and a separate `claude -p` compares what was done with "What to do" and "How to check".
// The checker sees only "What to do", "Why" (t1434: the card goal is often there) and "How to check" (for review and recon cards also "What was done" and "Proof", t1424) and the changes in the project folder since the card start (git diff from base and new files); the agent conversation it does not see.
// Read only: --tools Read,Glob,Grep, no Bash: it does not run the commands of "How to check", it looks for their output in files (a probe report, a check result).
// A light start, like the card agent (t1322): without the person's settings and hooks, without MCP, without skills and subagents.
// t1419: the model is always opus, the effort follows the effortOf scale before each check, the check time follows the effort (timeoutOf).
// The task is the grader.md template (its own copy is grader.md in ctx.dataDir, like prompt.md), the text goes through stdin. The answer is JSON with verdict, items, remarks.
// A substitute for probes is KERMACH_GRADER (a path to a .js or to a program), like KERMACH_CLAUDE for automations.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { findProgram, fullGit, gitNear, isUntrusted } = require('../../dist/main/find-program');
const agents = require('./agents');
const prompt = require('./prompt');
const projectKey = require('./project-key');
const own = require('./own-files.js');
/** @param {string} n */
const ENV = (n) => require('../../daemon/platform').envOf(process.env, n);

const TEMPLATE = 'grader.md';
/** The checker model (t1419, decision A3): always opus. */
const MODEL = 'opus';
/** The checker effort steps by scale; "maximum" only when it stands in the card itself (decision A3, item 3). */
const STEPS = ['низкое', 'среднее', 'высокое', 'очень высокое'];
/** The check time by effort, minutes (A3, item 4). T1330_GRADER_MS is one time for everything, for probes. */
const MINUTES = { 'низкое': 10, 'среднее': 15, 'высокое': 20, 'очень высокое': 30, 'максимальное': 30 };
/** The changes are big (A3, item 2): more than this many files are touched, or the diff is cut at DIFF_MAX. */
const BIG_FILES = 10;
/** If the check lasts longer, stop it. @param {string} effort */
const timeoutOf = (effort) => Number(process.env.T1330_GRADER_MS) || (MINUTES[/** @type {keyof typeof MINUTES} */ (effort)] || 10) * 60 * 1000;
/** The limit of the changes text in the task: beyond it a "cut" line, and the checker reads the rest itself. */
const DIFF_MAX = 150 * 1024;
/** How many new files to list. */
const NEW_MAX = 100;
/** The checker results. */
const VERDICTS = ['выполнено', 'нужна доработка', 'критерии не подходят'];
/**
 * Card kinds with a light check (t1424, decision B5): review and recon produce a report, not code. The checker compares "file:line" references
 * from the agent conclusions and does not judge the code anew. The template block between the review-and-recon markers goes into the task only for them (build).
 */
const SOFT = ['ревью', 'разведка'];
/** A template block only for review and recon: for the other kinds it is cut out whole. */
const SOFT_BLOCK = /\n?<!-- ревью и разведка -->\n?([\s\S]*?)<!-- конец -->\n?/g;
/** A template block only for a card whose goal is "as in the sample" while the check does not compare with it (t1434, I1): cut out for the others. */
const SAMPLE_BLOCK = /\n?<!-- образец -->\n?([\s\S]*?)<!-- конец образца -->\n?/g;
/**
 * The goal is a match with a sample: layout, a mockup, an old site, "1 to 1" (t1434, the case of a site sample). "Sample" and "design" count only in phrases like "as in the sample",
 * "matches the design": "a probe by the sample spikes/…" and "on the recorded sample" are not a goal (on the TERMINALUS board that gave 9 false of 12, board-scan.js).
 */
const SAMPLE_GOAL = /в[её]рстк|макет|figma|фигм|стар(ый|ого|ом|ому) сайт|1\s*в\s*1|один в один|pixel.?perfect|(как|совпада\S*|похож\S*) (в |на |с |со )?(образц|дизайн)/i;
/** The check compares with the sample: a comparison, a match, sections, a snapshot of the whole page. */
const SAMPLE_CHECK = /сверк|сверя|сравн|совпад|секци|блок[иао]в|снимк|снимок|скриншот|screenshot|pixelmatch|визуальн/i;

/**
 * The card goal is "as in the sample", but "How to check" measures only the absence of errors (t1434, I1): "opens without fatal, one H1".
 * A heuristic by words: the checker itself decides by the sample block of the template, the program only hints. An empty "How to check" is a draft, not here.
 * @param {{ what?: string, why?: string, check?: string }} f the card fields
 */
function sampleGap(f) {
  const check = String(f.check || '').trim();
  if (!check || /^[—-]$/.test(check)) return false;
  return SAMPLE_GOAL.test(`${f.what || ''}\n${f.why || ''}`) && !SAMPLE_CHECK.test(check);
}

/**
 * Whether "How to check" holds a command: a line in backticks that starts with node, kermach, npm, npx, git, powershell, pwsh, bash, python,
 * site commands ssh, curl, wp, php, composer (t1419, hole 3.4) or with a script path (.js, .ps1, .sh, .py, .cmd).
 * A heuristic: "`card.md`" is not a command, "`node probe.js`" is a command. @param {string} text
 */
function hasCommand(text) {
  for (const m of String(text || '').matchAll(/`([^`\n]+)`/g)) {
    const s = m[1].trim();
    if (/^(node|kermach|npm|npx|git|powershell|pwsh|bash|python|py|ssh|curl|wp|php|composer)\s/i.test(s)) return true;
    if (/^\S+\.(js|mjs|ps1|sh|py|cmd)(\s|$)/i.test(s)) return true;
  }
  return false;
}

/**
 * Whether to check the card. on is the project setting (board.cardStart().check). The answer is '' (check) or the skip reason as a journal line.
 * @param {any} c a board.js card @param {boolean} on
 */
function skipOf(c, on) {
  // t1424: review and recon without a command are no longer skipped: before the phase acceptance nobody else looked at them (B5).
  if (!on) return 'проверка карт выключена (card_check: нет)';
  return '';
}

/**
 * The checker effort (t1419, decision A3): it starts from the step the card would have had without the ladder, plus one step for the check difficulty.
 * step is the size.js tier step (stepOf) or, when the model and effort are written into the card, they themselves. The haiku or sonnet tier gives "low";
 * otherwise (opus, and for codex and other agents any of their models, which have no tiers) by the card effort: low or empty gives "medium", medium and higher gives "high".
 * One step on top if at least one is true: the check round is the second or later, the card is on a repeat attempt (tries > 1), the changes are big (big).
 * The signs do not add up. The ceiling is "very high"; "maximum" in the card itself is taken as it is.
 * @param {{ model?: string, effort?: string, card?: string, round?: number, tries?: number, big?: boolean }} o card is the effort written in the card
 */
function effortOf(o) {
  if (String(o.card || '').trim() === 'максимальное') return 'максимальное';
  const light = /haiku|sonnet/i.test(String(o.model || ''));
  const e = STEPS.indexOf(String(o.effort || '').trim());
  let n = light ? 0 : e >= 1 || String(o.effort || '').trim() === 'максимальное' ? 2 : 1;
  if ((Number(o.round) || 1) > 1 || (Number(o.tries) || 1) > 1 || o.big) n += 1;
  return STEPS[Math.min(n, STEPS.length - 1)];
}

/**
 * git in the project folder: the output or null (not a repository, no git, an error). Throws if the folder is not trusted (isUntrusted), in the words for the person:
 * without the changes the checker would judge the words of the agent.
 * @param {string} cwd @param {string[]} args @returns {Promise<string | null>}
 */
async function git(cwd, args) {
  await gitNear(cwd);
  /** @type {[string, string[]]} */
  let full;
  try { full = fullGit('git', ['-c', 'core.quotepath=off', ...args], cwd); } catch (e) { throw require('../../dist/main/worktree').inWords(e); }
  return new Promise((resolve) => {
    execFile(...full, { cwd, windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024 }, (e, so) => resolve(e ? null : String(so)));
  });
}

/** For the start of a card: '' is "not known" there, and changesInfo refuses by itself. @param {any} e @returns {null} */
const noStart = (e) => {
  if (!isUntrusted(e)) throw e;
  return null;
};

/** The card start for diff (t1330): the project HEAD at launch. Not git, or a folder that is not trusted, means ''. @param {string} project */
async function baseOf(project) {
  const h = await git(project, ['rev-parse', 'HEAD']).catch(noStart);
  return h && /^[0-9a-f]{40}$/.test(h.trim()) ? h.trim() : '';
}

/** Paths from the card "Files" field: words with a dot or a slash, in backticks or without. @param {string} files */
function pathsOf(files) {
  const out = new Set();
  for (const w of String(files || '').replace(/`/g, ' ').split(/[\s,;()]+/)) {
    const s = w.trim().replace(/^\.?[\\/]/, '').replace(/\\/g, '/').replace(/[.:]+$/, '');
    if (s && /[./]/.test(s) && !/^https?:/i.test(s) && s.length < 300) out.add(s);
  }
  return [...out];
}

/** Files newer than since without .git, node_modules and .kermach, when the folder is not under git. @param {string} root @param {number} since */
function newer(root, since) {
  /** @type {string[]} */
  const out = [];
  let seen = 0;
  const walk = (/** @type {string} */ dir, /** @type {number} */ depth) => {
    if (depth > 6 || out.length >= NEW_MAX) return;
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const it of items) {
      if (++seen > 20000 || out.length >= NEW_MAX) return;
      const f = path.join(dir, it.name);
      if (it.isDirectory()) { if (!['.git', 'node_modules', '.kermach'].includes(it.name)) walk(f, depth + 1); continue; }
      try { if (fs.statSync(f).mtimeMs >= since) out.push(path.relative(root, f).split(path.sep).join('/')); } catch {}
    }
  };
  walk(root, 0);
  return out;
}

/**
 * The changes since the card start as text for the task. base is HEAD at launch (if none, a comparison with HEAD), since is the launch time.
 * A full diff for files from the card "Files" field (if none, for all), only --stat for the rest. New untracked files are a list, newer than since.
 * A person and other agents work in the same folder: their edits get into the diff too, and the task tells the checker so.
 * .kermach is not shown: there is the card file itself with the agent words ("What was done") and earlier checker reviews, and the work is what should be judged.
 * @param {string} project @param {{ base?: string, since: number, files: string }} o
 */
/**
 * Files newer than since, asynchronously, in batches of 200: the main process is shared by all windows, and a synchronous stat
 * of 66 thousand untracked TERMINALUS files held it for 4 s (review t1339, N7).
 * @param {string} project @param {string[]} files @param {number} since
 */
async function freshOf(project, files, since) {
  /** @type {string[]} */
  const out = [];
  for (let i = 0; i < files.length; i += 200) {
    const part = files.slice(i, i + 200);
    const ok = await Promise.all(part.map((f) => fs.promises.stat(path.join(project, f)).then((s) => s.mtimeMs >= since, () => false)));
    part.forEach((f, k) => { if (ok[k]) out.push(f); });
  }
  return out;
}

/** An exclusion of the program folder for git diff (pathspec). */
const NOT_OWN = ':(exclude).kermach';
/** The card proofs folder (t1419, hole 3.3): command outputs and snapshots the agent saved as files, .kermach/proofs/tN/. */
const PROOFS = '.kermach/proofs';
/** The checker reviews folder: tN-K.md is the result of round K, tN-K-raw.txt is the raw answer on a parse error (t1445). */
const GRADES = '.kermach/grades';

/**
 * Proof files of card id: paths from the project folder, no more than NEW_MAX. The .kermach folder is not shown by diff (NOT_OWN), so the list is separate.
 * @param {string} project @param {string} id
 */
function proofsOf(project, id) {
  if (!/^t\d{1,6}$/.test(String(id || ''))) return [];
  /** @type {string[]} */
  const out = [];
  const walk = (/** @type {string} */ rel, /** @type {number} */ depth) => {
    if (depth > 4 || out.length >= NEW_MAX) return;
    let items;
    try { items = fs.readdirSync(path.join(project, rel), { withFileTypes: true }); } catch { return; }
    for (const it of items.sort((a, b) => a.name.localeCompare(b.name))) {
      if (out.length >= NEW_MAX) return;
      const f = `${rel}/${it.name}`;
      if (it.isDirectory()) walk(f, depth + 1);
      else if (it.isFile()) out.push(f);
    }
  };
  walk(`${PROOFS}/${id}`, 0);
  return out;
}

/** The task section about proof files. @param {string} project @param {string} [id] */
function proofsPart(project, id) {
  const list = id ? proofsOf(project, id) : [];
  return `Файлы доказательств агента (${PROOFS}/${id || 'tN'}/, ${list.length}${list.length >= NEW_MAX ? ', не все' : ''}):\n${list.map((f) => `- ${f}`).join('\n') || '- нет'}`;
}

/** The changes since the card start as text (see changesInfo). @param {string} project @param {{ base?: string, since: number, files: string, id?: string }} o */
async function changesOf(project, o) {
  return (await changesInfo(project, o)).text;
}

/**
 * The changes since the card start: text is for the task, files is how many files are touched, big means the changes are big for the effort scale (t1419):
 * the diff is cut at DIFF_MAX or there are more files than BIG_FILES. id is the card number: the list of its proof files (proofsOf).
 * @param {string} project @param {{ base?: string, since: number, files: string, id?: string }} o
 * Throws if the folder is not trusted: the changes are not known then.
 * @returns {Promise<{ text: string, files: number, big: boolean }>}
 */
async function changesInfo(project, o) {
  const base = o.base || 'HEAD';
  const stat = await git(project, ['diff', '--stat=200', base, '--', '.', NOT_OWN]);
  if (stat === null) {
    const list = newer(project, o.since - 1000);
    const text = `Папка не под git: файлы, изменённые после начала карты (${list.length}${list.length >= NEW_MAX ? ', не все' : ''}):\n${list.map((f) => `- ${f}`).join('\n') || '- нет'}\n\n${proofsPart(project, o.id)}`;
    return { text, files: list.length, big: list.length > BIG_FILES };
  }
  const own = pathsOf(o.files);
  let diff = (own.length ? await git(project, ['diff', base, '--', ...own]) : null) || '';
  if (!diff && !own.length) diff = (await git(project, ['diff', base, '--', '.', NOT_OWN])) || '';
  const all = ((await git(project, ['ls-files', '--others', '--exclude-standard'])) || '').split('\n').map((s) => s.trim()).filter(Boolean)
    .filter((f) => !f.startsWith('.kermach/'));
  const untracked = await freshOf(project, all, o.since - 1000);
  const parts = [
    `Начало карты: ${o.base ? `коммит ${o.base.slice(0, 12)}` : 'запись запуска без коммита — сравнение с HEAD'}.`,
    `Все изменённые файлы (git diff --stat):\n${stat.trim() || 'нет'}`,
    `Новые файлы, не под git (${untracked.length}${untracked.length > NEW_MAX ? `, первые ${NEW_MAX}` : ''}):\n${untracked.slice(0, NEW_MAX).map((f) => `- ${f}`).join('\n') || '- нет'}`,
    proofsPart(project, o.id),
  ];
  let cut = false;
  if (diff) {
    cut = diff.length > DIFF_MAX;
    parts.push(`Полный diff${own.length ? ` файлов из поля «Файлы» карты (${own.join(', ')})` : ''}:\n\`\`\`diff\n${cut ? diff.slice(0, DIFF_MAX) : diff}\n\`\`\`${cut ? `\nОбрезано: diff ${diff.length} знаков, показаны первые ${DIFF_MAX}. Остальное читай сам.` : ''}`);
  } else if (own.length) parts.push(`Файлы из поля «Файлы» карты (${own.join(', ')}) по git не менялись.`);
  // The number of files is the "path | N" lines in --stat (the last line is a summary without "|").
  const files = stat.split('\n').filter((l) => l.includes('|')).length + untracked.length;
  return { text: parts.join('\n\n'), files, big: cut || files > BIG_FILES };
}

/**
 * The task template: its own copy of grader.md in dataDir or the built-in one. lang (t1451) is the board language: grader.uk.md and so on, the order is prompt.templateFile.
 * @param {string} [dataDir] @param {string} [lang]
 */
function template(dataDir, lang = '') {
  const f = prompt.templateFile(dataDir || '', TEMPLATE, lang).file;
  return fs.readFileSync(f, 'utf8');
}

/**
 * The task for the checker. Substitutions go one by one, without re-parsing: a placeholder in braces in the card text is not expanded.
 * o is the plugin data folder and the project: the person answers come from them (answersOf). @param {string} tpl @param {any} c a card @param {string} changes
 * @param {{ dataDir?: string, project?: string, log?: (m: string) => void }} [o]
 */
function build(tpl, c, changes, o = {}) {
  const soft = SOFT.includes(c.kind);
  /** @type {Record<string, string>} */
  const vars = { карта: c.id, что: String(c.fields.what || '').trim() || '(пусто)', проверка: String(c.fields.check || '').trim() || '(пусто)', изменения: changes, ответы: answersOf(c.body, { ...o, ref: c.id }) || '(нет)',
    вид: String(c.kind || '').trim() || '(нет)', сделано: String(c.fields.done || '').trim() || '(пусто)', доказательство: String(c.fields.proof || '').trim() || '(пусто)',
    зачем: String(c.fields.why || '').trim() || '(пусто)', указания: String(c.fields.notes || '').trim() || '(нет)',
    // t1642: the check kind is only the field value: the card file with the agent words is not given to the checker (check t1330, case t8).
    заявлено: (c.tested || []).join(', ') || '(нет)' };
  // t1424: the review and recon block goes before substitution, so the end marker from the card text does not cut it. If the block is missing in the own template copy, the task is as is.
  // t1434: the same for the "as in the sample" block: only for a card with sampleGap.
  const gap = !soft && sampleGap(c.fields || {});
  const t = tpl.replace(SOFT_BLOCK, (m, body) => (soft ? `\n${body}` : '')).replace(SAMPLE_BLOCK, (m, body) => (gap ? `\n${body}` : ''));
  return prompt.defuseAt(t.replace(/\{(карта|что|зачем|проверка|указания|изменения|ответы|вид|сделано|доказательство|заявлено)\}/g, (m, k) => vars[k]));
}

/** Fingerprints of person answers (t1354) are in the plugin data folder, where the card agent does not write: it edits the card file itself. */
const ANSWERS = 'answers.json';
/** If larger, the file is not read: it is not our file. */
const ANSWERS_MAX = 1024 * 1024;
/** The person answer section: "## Person answer (26.10 22:40)", a heading in Russian in the card file; the main session answer (t1393) has the same shape with its own heading. */
const ANSWER_HEAD = /^##\s+Ответ (?:человека|главной сессии)(?:\s.*)?$/;
const FIELD_LINE = /^(?:Что сделать|Зачем|Файлы|Как проверить|Особые указания|Что сделано|Доказательство):/;

/** An answer fingerprint: project, card and text; an answer moved to another card will not match. @param {string} name of the project (project-key.js) @param {string} ref @param {string} text */
const answerSha = (name, ref, text) => require('crypto').createHash('sha1').update(`${name}|${ref}|${text}`).digest('hex');

/**
 * The person answer sections from the card text: the text up to the next heading or card field, with edges stripped of empty lines.
 * The same parse is used when writing the fingerprint (answer) and when checking (answersOf). @param {string} [body] @returns {{ head: string, text: string }[]}
 */
function answerSections(body) {
  /** @type {{ head: string, lines: string[] }[]} */
  const out = [];
  /** @type {{ head: string, lines: string[] } | null} */
  let cur = null;
  for (const l of String(body || '').replace(/\r/g, '').split('\n')) {
    if (ANSWER_HEAD.test(l)) { cur = { head: l.trim(), lines: [] }; out.push(cur); continue; }
    if (cur && (/^#{1,6}\s/.test(l) || FIELD_LINE.test(l))) cur = null;
    if (cur) cur.lines.push(l);
  }
  return out.map((a) => ({ head: a.head, text: a.lines.join('\n').trim() })).filter((a) => a.text);
}

/** Fingerprints: sha1 → { at, where }. No file means empty; a broken or big one is an error. @param {string} dataDir @returns {Record<string, { at: string, where: string }>} */
function readAnswers(dataDir) {
  const f = path.join(dataDir, ANSWERS);
  let st;
  try { st = fs.statSync(f); } catch (e) { if (e && /** @type {any} */ (e).code === 'ENOENT') return {}; throw e; }
  if (!st.isFile()) throw new Error(`${f} — не файл`);
  if (st.size > ANSWERS_MAX) throw new Error(`${f} больше ${ANSWERS_MAX} байт`);
  const o = JSON.parse(fs.readFileSync(f, 'utf8'));
  return o && o.items && typeof o.items === 'object' && !Array.isArray(o.items) ? o.items : {};
}

/** The answers.json lock (t1374): wait up to LOCK_WAIT_MS, a lock not refreshed for LOCK_STALE_MS is abandoned by a crashed process (a live one refreshes it every round, t1385). */
const LOCK_WAIT_MS = 30000;
const LOCK_STALE_MS = 20000;
/** Retries of the card write when it is changed in parallel, and the pause before the "section is in place" check. */
const ANSWER_TRIES = 10;
const ANSWER_SETTLE_MS = 500;
/**
 * t1987: polling steps. Each card read is about 1 ms of the main thread, a board folder of 2300 files too: with 25 ms steps it came to 20-40 reads,
 * 20-40 ms per write. The wait time is the same (500 ms for "section in place", up to 1 s for a foreign temp file), the polling is rarer.
 */
const ANSWER_SETTLE_STEP_MS = 100;
const ANSWER_BUSY_STEP_MS = 50;
const ANSWER_BUSY_MS = 1000;
/** A synchronous pause, like board.save. @param {number} ms */
const pause = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
/**
 * t1987: the answer write is a generator: at pause points it yields a number of milliseconds, and the driver waits.
 * runSync waits with Atomics.wait: the kermach roadmap answer command, its own process. runAsync waits with setTimeout: the program main process:
 * Atomics.wait there held all windows and the daemon for 0.64 s per answer (t1984). Between pauses the code is synchronous, as before: the check and rename are in one piece.
 * @template T @param {Generator<number, T, void>} g @returns {T}
 */
function runSync(g) {
  try {
    for (let s = g.next(); ; s = g.next()) { if (s.done) return s.value; pause(s.value); }
  } finally { g.return(/** @type {any} */ (undefined)); }
}
/** The asynchronous driver (t1987): pauses are setTimeout, the thread is free. @template T @param {Generator<number, T, void>} g @returns {Promise<T>} */
async function runAsync(g) {
  try {
    for (let s = g.next(); ; s = g.next()) { if (s.done) return s.value; await new Promise((r) => setTimeout(r, s.value)); }
  } finally { g.return(/** @type {any} */ (undefined)); }
}
/**
 * rename with a retry: on Windows a foreign read in those milliseconds gives EPERM or EBUSY.
 * still is called before a retry: false means the target is no longer the same, we do not rename, from is deleted, the answer is false. @param {string} from @param {string} to @param {() => boolean} [still]
 * @returns {Generator<number, boolean, void>}
 */
function* renameRetry(from, to, still) {
  for (let i = 0; ; i++) {
    // t1889 (d521): another writer (close) held the file: after the pause it could have written its own; still() says the target is the same as when the text was built.
    // t1987: still() and renameSync are in one synchronous piece after the pause, with no pauses between them.
    if (i > 0 && still && !still()) { try { fs.unlinkSync(from); } catch { /* already gone */ } return false; }
    try { fs.renameSync(from, to); return true; } catch (e) {
      if (i >= 9 || !e || !['EPERM', 'EBUSY', 'EACCES'].includes(/** @type {any} */ (e).code)) { try { fs.unlinkSync(from); } catch { /* already gone */ } throw e; }
      yield 30;
    }
  }
}
/**
 * fn under the answers.json.lock lock in dataDir: a file made with wx, shared by all processes.
 * t1385: the lock holds its own tag; fn gets touch to refresh mtime on every round, so a long write is not taken for abandoned.
 * An abandoned lock is taken by rename into our own file (a second taker gets ENOENT); finally deletes the lock only if the tag is ours.
 * t1987: both the lock wait and fn are generators: two answers in one process (the panel and Telegram) wait for each other without stopping the thread; the lock is released after fn ends.
 * @template T @param {string} dataDir @param {(touch: () => void) => Generator<number, T, void>} fn @returns {Generator<number, T, void>}
 */
function* locked(dataDir, fn) {
  fs.mkdirSync(dataDir, { recursive: true });
  const lk = path.join(dataDir, `${ANSWERS}.lock`);
  const tag = `${process.pid} ${Date.now()} ${Math.random().toString(36).slice(2)}\n`;
  const end = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { fs.writeFileSync(lk, tag, { flag: 'wx' }); break; } catch (e) {
      if (!e || /** @type {any} */ (e).code !== 'EEXIST') throw e;
      try {
        if (Date.now() - fs.statSync(lk).mtimeMs > LOCK_STALE_MS) {
          const gone = `${lk}.${process.pid}.stale`;
          fs.renameSync(lk, gone);
          try { fs.unlinkSync(gone); } catch { /* already gone */ }
          continue;
        }
      } catch { continue; }
      if (Date.now() > end) throw new Error(`ответы заняты другим ответом дольше ${LOCK_WAIT_MS / 1000} с (${lk})`);
      yield 20;
    }
  }
  // t1987: touch is called after pauses too (between them the main thread could be busy with other work): we write no more than once a second: each write is 0.2-0.8 ms of the thread, and a lock counts as abandoned after 20 s.
  let touched = Date.now();
  const touch = () => { if (Date.now() - touched < 1000) return; touched = Date.now(); try { const n = new Date(); fs.utimesSync(lk, n, n); } catch { /* the lock was taken away: finally will not touch it */ } };
  try { return yield* fn(touch); } finally {
    try { if (fs.readFileSync(lk, 'utf8') === tag) fs.unlinkSync(lk); } catch { /* already released */ }
  }
}

/**
 * Write a person answer into the card (t1354): a section "person answer (DD.MM HH:MM)" at the end of the card file and a fingerprint in answers.json of the data folder.
 * Only the panel (the plugin answer command) and the main session (kermach roadmap answer) write; the command refuses from a card agent tab.
 * Lines "#…", "```" and field labels in the text are refused: they would become card markup, and the answer would be parsed from the wrong text.
 * The card file and answers.json go through a temp file and rename. from 'session' (t1393) gives the section "main session answer (…)": the main session answered, not a person.
 * Synchronous, for the kermach command (its own process). In the program main process it is answerAsync (t1987): the same steps, pauses without stopping the thread.
 * @param {string} dataDir @param {string} project @param {string} ref @param {string} text @param {Date} [now] @param {string} [from]
 * @returns {{ head: string, sha1: string }}
 */
function answer(dataDir, project, ref, text, now = new Date(), from = '') { return runSync(answerSteps(dataDir, project, ref, text, now, from)); }
/**
 * answer for the program main process (t1987): the panel, Telegram. A write error is a rejected promise with the same text.
 * @param {string} dataDir @param {string} project @param {string} ref @param {string} text @param {Date} [now] @param {string} [from]
 * @returns {Promise<{ head: string, sha1: string }>}
 */
function answerAsync(dataDir, project, ref, text, now = new Date(), from = '') { return runAsync(answerSteps(dataDir, project, ref, text, now, from)); }
/**
 * The answer steps (t1987): a generator, yield is a pause in ms. @param {string} dataDir @param {string} project @param {string} ref @param {string} text @param {Date} now @param {string} from
 * @returns {Generator<number, { head: string, sha1: string }, void>}
 */
function* answerSteps(dataDir, project, ref, text, now, from) {
  if (!dataDir) throw new Error('нет папки данных программы');
  if (!/^t\d{1,6}$/.test(ref)) throw new Error('нужен номер карты, например t12');
  const t = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').trim();
  if (!t) throw new Error('текст ответа пустой');
  const bad = t.split('\n').find((l) => /^#/.test(l) || /^\s*```/.test(l) || FIELD_LINE.test(l));
  if (bad !== undefined) throw new Error(`строка «${bad.slice(0, 60)}» стала бы разметкой карты — уберите «#», «\`\`\`» или подпись поля в начале строки`);
  const board = require('./board');
  const file = path.join(board.root(project), `${ref}.md`);
  const z = (/** @type {number} */ n) => String(n).padStart(2, '0');
  const head = `## ${from === 'session' ? 'Ответ главной сессии' : 'Ответ человека'} (${z(now.getDate())}.${z(now.getMonth() + 1)} ${z(now.getHours())}:${z(now.getMinutes())})`;
  // t1374: answer is called by the panel (the main process) and by kermach roadmap answer (its own process): a lock in the data folder for the whole read-write:
  // without it two answers in one second read the same answers.json, and the second rename erased the fingerprint of the first.
  return yield* locked(dataDir, function* (touch) {
    let sha1 = '';
    for (let i = 0; ; i++) {
      touch();
      const old = fs.readFileSync(file, 'utf8');
      const next = `${old.replace(/\s+$/, '')}\n\n${head}\n${t}\n`;
      if (Buffer.byteLength(next) > board.MAX_SIZE) throw new Error(`карта станет больше ${board.MAX_SIZE} байт`);
      // The fingerprint is of the parsed text, as answersOf will see it, not of the argument. The fingerprint first, then the card.
      const mine = answerSections(next).pop();
      if (!mine || mine.head !== head) throw new Error('ответ не разобрался после записи');
      if (!sha1) {
        const name = projectKey.keyOf(project);
        sha1 = answerSha(name, ref, mine.text);
        const items = readAnswers(dataDir);
        items[sha1] = { at: board.stamp(), where: `${name}|${ref}` };
        const af = path.join(dataDir, ANSWERS), atmp = `${af}.${process.pid}.tmp`;
        fs.writeFileSync(atmp, JSON.stringify({ items }, null, 1) + '\n', 'utf8');
        yield* renameRetry(atmp, af);
      }
      // close (board.update in the kermach process) does not know the lock: the card file changed while the text was built, so build again on top of the new one.
      // board.save writes through ".<card>.<pid>.<…>.tmp" and rename: if such a file exists, close is mid-write, and our rename would erase its "What was done".
      const dir = path.dirname(file), mark = `.${path.basename(file)}.`;
      const busy = () => { try { return fs.readdirSync(dir).some((n) => n.startsWith(mark) && n.endsWith('.tmp')); } catch { return false; } };
      // t1889 (d521): our temp file is made before the last check: between the check and rename only a card read remains, not a write of the whole file.
      // The rename failed (close holds the file): before a retry we check again: if close managed to write, build again on top of its text.
      // The window is not closed completely (close does not know the lock), only narrowed; a shared card lock in board.save is a separate job.
      // Always a new file, under a name nobody knows before: what stands there already is not written over.
      const unchanged = () => { try { return !busy() && fs.readFileSync(file, 'utf8') === old; } catch { return false; } };
      own.stays(...own.placeOf(file));
      const tmp = own.beside(file, next, '');
      for (let w = 0; busy() && w < ANSWER_BUSY_MS / ANSWER_BUSY_STEP_MS; w++) { yield ANSWER_BUSY_STEP_MS; touch(); }
      if (!unchanged() || !(yield* renameRetry(tmp, file, unchanged))) {
        try { fs.unlinkSync(tmp); } catch { /* already gone */ }
        if (i < ANSWER_TRIES) continue;
        throw new Error('карту всё время меняют — ответ не записан, отпечаток сохранён');
      }
      // close read the card before our rename and wrote after it (board.save repeats rename up to 300 ms): the section is missing, so append it again on top of its "What was done".
      const has = () => answerSections(fs.readFileSync(file, 'utf8')).some((a) => a.head === head && a.text === mine.text);
      let kept = true;
      for (let w = 0; w < ANSWER_SETTLE_MS / ANSWER_SETTLE_STEP_MS && (kept = has()); w++) { yield ANSWER_SETTLE_STEP_MS; touch(); }
      if (kept && has()) return { head, sha1 };
      if (i >= ANSWER_TRIES) throw new Error('ответ пропал из карты после записи — карту переписывают, отпечаток сохранён');
    }
  });
}

/**
 * Person answers for the checker (t1349, t1354): only the person answer sections whose fingerprint is written in answers.json.
 * An "Answer …" line that the card agent wrote itself was not written by the program: it does not count. Without dataDir or project there are no answers.
 * A broken or big answers.json means no answers and a line in o.log (t1374): otherwise the card would silently go to "waiting for an answer".
 * @param {string} [body] @param {{ dataDir?: string, project?: string, ref?: string, log?: (m: string) => void }} [o]
 */
function answersOf(body, o = {}) {
  if (!o.dataDir || !o.project || !o.ref) return '';
  /** @type {Record<string, any>} */
  let items = {};
  try { items = readAnswers(o.dataDir); } catch (e) {
    if (o.log) o.log(`ответы человека не прочитаны, проверяющий их не увидит: ${String((e && /** @type {any} */ (e).message) || e)}`);
    return '';
  }
  const { project, ref } = /** @type {{ project: string, ref: string }} */ (o);
  const names = projectKey.namesBeside(items, project);
  return answerSections(body).filter((a) => names.some((n) => Object.hasOwn(items, answerSha(n, ref, a.text)))).map((a) => `${a.head}\n${a.text}`).join('\n\n');
}

/**
 * Parsing the answer of claude --output-format json: claude 2.1 gives a list of messages, the answer is the last type: result.
 * The answer holds the checker JSON; text around it is allowed: we take from the first "{" to the last "}".
 * @param {string} so
 * @returns {{ verdict: string, items: { criterion: string, ok: boolean, proof: string }[], remarks: string, cost?: number } | { error: string, unparsed?: boolean }}
 */
function parse(so) {
  /** @type {any} */
  let r = null;
  try { r = JSON.parse(so); } catch { return { error: 'ответ claude — не JSON' }; }
  if (Array.isArray(r)) r = r.filter((m) => m && m.type === 'result').pop() || null;
  if (!r || typeof r.result !== 'string') return { error: 'в ответе claude нет результата' };
  // t1419: the error text goes into the result: it tells the subscription limit (limitOf) and the same breakage on different cards (failNote).
  if (r.is_error || (r.subtype && r.subtype !== 'success')) return { error: `claude закончил с ошибкой: ${r.subtype || 'is_error'}${r.result.trim() ? ` — ${r.result.trim().slice(0, 200).replace(/\s+/g, ' ')}` : ''}` };
  const t = r.result;
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  /** @type {any} */
  let v = null;
  // t1445: why is what is wrong in the checker JSON. On 29.10 for t1434 the proof had straight quotes from the card text without "\": broken JSON, and a retry without a hint gave the same.
  let why = '';
  // Text before "{" (except the ```json wrapper) is an answer in prose, and the braces in it are from code: a "JSON error" position would mislead the checker.
  const prose = a > 0 && /[^\s`]/.test(t.slice(0, a).replace(/```json/gi, ''));
  try { v = a >= 0 && b > a ? JSON.parse(t.slice(a, b + 1)) : null; } catch (e) {
    const m = prose ? null : /position (\d+)/.exec(String(e && /** @type {any} */ (e).message));
    const at = m ? a + Number(m[1]) : -1;
    if (!prose) why = at >= 0 ? `JSON с ошибкой у знака ${at - a}, вокруг: «${t.slice(Math.max(a, at - 60), at + 20).replace(/\s+/g, ' ')}»` : 'JSON с ошибкой';
  }
  if (v && !VERDICTS.includes(v.verdict)) why = `verdict «${String(v.verdict).slice(0, 40)}» — не одно из трёх`;
  // t1445: unparsed means the checker answered, but not by the sample: grade repeats once with the REMIND reminder and why.
  if (!v || !VERDICTS.includes(v.verdict)) return { error: `ответ проверяющего не разобран${why ? ` (${why})` : ''}: ${t.slice(0, 200).replace(/\s+/g, ' ')}`, unparsed: true, ...(why ? { why } : {}) };
  const items = (Array.isArray(v.items) ? v.items : []).map((/** @type {any} */ x) => ({ criterion: String((x && x.criterion) || ''), ok: !!(x && x.ok === true), proof: String((x && x.proof) || '') }));
  return { verdict: v.verdict, items, remarks: String(v.remarks || ''), ...(typeof r.total_cost_usd === 'number' ? { cost: r.total_cost_usd } : {}) };
}

/** Stop the checker with its children (claude.cmd goes through cmd.exe). @param {import('child_process').ChildProcess} p */
function killTree(p) {
  if (process.platform !== 'win32' || !p.pid) { p.kill(); return; }
  execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }, () => {});
}

/**
 * The subscription limit message (t1419, D2): the line starts by which Claude Code itself recognizes it (claude.exe 27.10.2026, lists x7r and vos;
 * taken in spikes/t1419-grader/limit-text.txt). The live form: "You've hit your session limit · resets 2:40am (Europe/Berlin)".
 */
const LIMIT_HEADS = ["You've hit your", "You've reached your", "You're out of usage credits", 'Your org is out of usage', "Your seat type doesn't include",
  'Your usage allocation has been disabled', "Your group's usage limit is set to", "You're out of extra usage"];
const LIMIT_RE = /^(?:Fable|Haiku|Mythos|Opus|Sonnet)(?: [^·\n]{1,40})? requires usage credits/;

/** A subscription limit line in the claude output, or ''. We look at the start of every line, and in the result of a JSON answer. @param {...string} texts */
function limitOf(...texts) {
  for (const t of texts) {
    /** @type {string[]} */
    const ls = String(t || '').split(/\r?\n/);
    try { const j = JSON.parse(String(t || '')); for (const m of Array.isArray(j) ? j : [j]) if (m && typeof m.result === 'string') ls.push(...m.result.split(/\r?\n/)); } catch { /* not JSON */ }
    for (const l of ls) {
      const s = l.trim();
      if (LIMIT_HEADS.some((h) => s.startsWith(h)) || LIMIT_RE.test(s)) return s.slice(0, 200);
    }
  }
  return '';
}

/**
 * When to repeat the check after a limit: "resets 2:40am" means the nearest 2:40 by local time plus a minute (the time zone in brackets is usually our own);
 * if the time is not parsed or the reset is further than 12 h, in 20 min (T1419_LIMIT_MS is for probes). @param {string} line @param {number} [now]
 */
function limitWait(line, now = Date.now()) {
  const poll = Number(process.env.T1419_LIMIT_MS) || 20 * 60 * 1000;
  const m = /resets (?:at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(line || ''));
  if (!m) return poll;
  let h = Number(m[1]) % (m[3] ? 12 : 24);
  if (m[3] && m[3].toLowerCase() === 'pm') h += 12;
  const d = new Date(now);
  d.setHours(h, Number(m[2] || 0), 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  const ms = d.getTime() - now + 60000;
  return ms > 12 * 3600 * 1000 ? poll : Math.max(ms, 60000);
}

/** The checker flags: opus with effort effort, a light start and read only. @param {string} [effort] */
function flags(effort = 'низкое') {
  return ['-p', ...agents.launchArgs('claude', MODEL, effort).args, '--output-format', 'json',
    '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands', '--disallowedTools=Agent',
    '--permission-mode', 'default', '--permission-prompts', 'none', '--tools', 'Read,Glob,Grep', '--allowedTools', 'Read,Glob,Grep'];
}

/**
 * A reminder for an unparsed answer (t1445): on 29.10 for t1434 the checker answered in text with a bold "Verdict: done" line. The sample is as in grader.md.
 * It goes into the same conversation (--resume): the checker already has the result, it only needs to rewrite it as JSON.
 */
const REMIND = 'Программа не разобрала твой ответ: нужен только JSON, без текста до и после, без markdown и без ```. '
  + 'Перепиши тот же итог, что ты уже дал, по образцу:\n'
  + '{"verdict": "выполнено", "items": [{"criterion": "что проверял", "ok": true, "proof": "файл:строка — что там"}], "remarks": ""}\n'
  + 'verdict — одно из трёх: «выполнено», «нужна доработка», «критерии не подходят». remarks — пусто, если всё выполнено.\n'
  + 'Внутри значений не ставь прямые двойные кавычки: цитаты бери в «ёлочки» или пиши \\".';

/** A reminder with what was wrong in the previous answer (parse why), or a general one. @param {{ why?: string }} r */
function remindOf(r) {
  return r && r.why ? `${REMIND}\nЧто не так в прошлом ответе: ${r.why}.` : REMIND;
}

/** The claude -p conversation number from the --output-format json answer, or ''. @param {string} so */
function sessionOf(so) {
  try {
    const j = JSON.parse(String(so || ''));
    const r = Array.isArray(j) ? j.filter((m) => m && m.type === 'result').pop() : j;
    const s = r && typeof r.session_id === 'string' ? r.session_id.trim() : '';
    return /^[\w-]{1,100}$/.test(s) ? s : '';
  } catch { return ''; }
}

/**
 * The raw checker answer for the tN-K-raw.txt file (t1445): if the outer claude JSON parsed, its result (this is the checker answer), otherwise the whole stdout;
 * stderr goes at the end as a tail. @param {string} so @param {string} se
 */
function rawOf(so, se) {
  let t = String(so || '');
  try {
    const j = JSON.parse(t);
    const r = Array.isArray(j) ? j.filter((m) => m && m.type === 'result').pop() : j;
    if (r && typeof r.result === 'string') t = r.result;
  } catch { /* not JSON: the whole stdout */ }
  const e = String(se || '').trim();
  return `${t.replace(/\s+$/, '')}\n${e ? `\n--- stderr, конец ---\n${e.slice(-4000)}\n` : ''}`;
}

/**
 * Run the checker in the project folder with the task text. The answer is a parsed result or { error }; both carry the effort and the time ms (t1419).
 * An error with limit is a subscription limit (limitOf): it is not a checker failure, and the check is repeated after the reset.
 * t1445: an answer not by the sample (unparsed) gets one retry with the REMIND reminder: into the same conversation (--resume, reminded 'resume'), and with no conversation number
 * the whole task again with the reminder at the end (reminded 'full'). raws are the raw answers of each attempt with a parse error (rawOf), the files are written by the caller:
 * grade has neither a card nor a round. In a folder that is not trusted claude is not started, neither the first time nor the second: the error has trust (isUntrusted). Each attempt has its own time, ms is the total. o.gone means the check was cancelled between attempts: no retry is started.
 * @param {string} project @param {string} text @param {{ effort?: string, gone?: () => boolean }} [o]
 * @returns {Promise<ReturnType<typeof parse> & { effort: string, ms: number, limit?: string, raws?: string[], reminded?: string, trust?: import('../../main/find-program').Untrusted }>}
 */
async function grade(project, text, spawned = (/** @type {import('child_process').ChildProcess} */ p) => {}, o = {}) {
  const effort = o.effort || 'низкое';
  const timeout = timeoutOf(effort);
  const t0 = Date.now();
  const done = (/** @type {any} */ r) => ({ ...r, effort, ms: Date.now() - t0 });
  const runTrust = require('../../dist/main/run-trust');
  const shut = (/** @type {import('../../main/find-program').Untrusted} */ no) => done({ error: no.message, trust: no });
  const closed = await runTrust.refused(project);
  if (closed) return shut(closed);
  // Called off while the folder was asked about: there was no process to stop yet.
  if (o.gone && o.gone()) return done({ error: 'проверка отменена' });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  let file = '';
  /** @type {string[]} */
  let pre = [];
  const alt = ENV('GRADER');
  if (alt && alt.endsWith('.js')) { file = process.execPath; pre = [alt]; env.ELECTRON_RUN_AS_NODE = '1'; }
  else if (alt) file = alt;
  else { const found = findProgram('claude'); if (found) { file = found.file; pre = found.pre; } }
  if (!file) return done({ error: 'нет claude: не найден claude.exe или claude.cmd' });
  /** One attempt: the parse result and the raw answer if there is an error in the parse. @param {string} input @param {string[]} extra */
  const once = (input, extra) => new Promise((resolve) => {
    const p = spawn(file, [...pre, ...flags(effort), ...extra], { cwd: project, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
    spawned(p);
    let so = '';
    let se = '';
    let timedOut = false;
    // Strings, not Buffer (t2099): otherwise a UTF-8 letter at the junction of chunks turns into the replacement character.
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (b) => { so += b; });
    p.stderr.on('data', (b) => { se += b; });
    p.stdin.on('error', () => {});
    p.stdin.end(input);
    const timer = setTimeout(() => { timedOut = true; killTree(p); }, timeout);
    let failed = '';
    p.on('error', (e) => { failed = e.message; });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return resolve({ r: { error: `проверка дольше ${Math.round(timeout / 60000)} мин — остановлена` }, so });
      if (failed) return resolve({ r: { error: `claude не запустился: ${failed}` }, so });
      // D2: the limit is looked for at any exit code: claude -p reports it with code 0 (is_error in JSON) and with a non-zero one.
      const limit = limitOf(so, se);
      if (limit) return resolve({ r: { error: `лимит подписки: ${limit}`, limit }, so });
      const r = parse(so);
      if (!('error' in r)) return resolve({ r, so });
      // Empty stdout means no answer, a launch failure: its stderr is already in the error text, we write no file.
      const raw = so.trim() ? rawOf(so, se) : '';
      if (code) return resolve({ r: { ...r, error: `${r.error}; код ${code}${se ? `: ${se.trim().slice(-200).replace(/\s+/g, ' ')}` : ''}` }, so, raw });
      resolve({ r, so, raw });
    });
  });
  /** @type {any} */
  const first = await once(text, []);
  /** @type {string[]} */
  const raws = first.raw ? [first.raw] : [];
  if (!first.r.unparsed || (o.gone && o.gone())) return done({ ...first.r, ...(raws.length ? { raws } : {}) });
  const back = runTrust.refusedNow(project);
  if (back) return shut(back);
  const sid = sessionOf(first.so);
  /** @type {any} */
  const remind = remindOf(first.r);
  const again = await once(sid ? remind : `${text}\n\n${remind}`, sid ? ['--resume', sid] : []);
  if (again.raw) raws.push(again.raw);
  return done({ ...again.r, reminded: sid ? 'resume' : 'full', ...(raws.length ? { raws } : {}) });
}

/** The checker reviews folder .kermach/grades with its own .gitignore. @param {string} project */
const gradesDir = (project) => own.unkept(project, GRADES, 'разборы проверяющего карт «Роадмапа»');

/**
 * Raw checker answers as files (t1445): tN-K-raw.txt, the next one in the same round is tN-K-raw2.txt, raw3… A foreign file is not overwritten (wx).
 * The answer is paths from the project folder. @param {string} project @param {string} id @param {number} round @param {string[]} raws
 */
function saveRaws(project, id, round, raws) {
  if (!raws || !raws.length) return [];
  const dir = gradesDir(project);
  /** @type {string[]} */
  const out = [];
  let n = 1;
  for (const raw of raws) {
    for (;; n++) {
      const name = `${id}-${round}-raw${n > 1 ? n : ''}.txt`;
      try { own.create(...own.placeOf(path.join(dir, name)), raw); } catch (e) { if (e && /** @type {any} */ (e).code === 'EEXIST') continue; throw e; }
      out.push(`${GRADES}/${name}`);
      n++;
      break;
    }
  }
  return out;
}

/** A checked: line with the raw answer paths at the end, no longer than 300 characters. @param {string} line @param {string[]} files */
function withRaw(line, files) {
  const tail = files && files.length ? `; сырой ответ — ${files.join(', ')}` : '';
  const s = String(line || '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${s.slice(0, 300 - tail.length).trim()}${tail}`;
}

/**
 * Running checks per process (t1340): the key is the project, the card, the launch start and the check start. In globalThis, not in the module:
 * if the window was reopened mid-check, plugin-bridge.js forget erases the module, and the new instance takes the same claude -p instead of starting a second one.
 * @type {Map<string, { p: import('child_process').ChildProcess | null, kill: NodeJS.Timeout | null, done: Promise<ReturnType<typeof parse>> }>}
 */
const RUNS = /** @type {any} */ (globalThis).__kermachGrades || (/** @type {any} */ (globalThis).__kermachGrades = new Map());

/**
 * The result of check key: if such a check is running, its promise (and the cancel of the deferred stop), otherwise a new claude -p with effort o.effort.
 * @param {string} key @param {string} project @param {string} text @param {{ effort?: string }} [o]
 */
function shared(key, project, text, o = {}) {
  const e = RUNS.get(key);
  if (e) { if (e.kill) { clearTimeout(e.kill); e.kill = null; } return e.done; }
  /** @type {any} */
  const n = { p: null, kill: null, done: null };
  n.done = grade(project, text, (p) => { n.p = p; }, { ...o, gone: () => RUNS.get(key) !== n }).finally(() => { if (n.kill) clearTimeout(n.kill); if (RUNS.get(key) === n) RUNS.delete(key); });
  RUNS.set(key, n);
  return n.done;
}

/** Whether check key is running in this process. @param {string} key */
function running(key) { return RUNS.has(key); }

/** How many checkers at once per program (t1420, B3): each is a separate claude -p, a laptop does not carry more than two (the hang of 11.10). */
const SLOTS = 2;
/**
 * Checker slots (t1420): busy is occupied, wait is the waiting ones in card closing order. In globalThis, like RUNS: if the window was reopened or the module erased,
 * the earlier check keeps the slot until its claude -p ends; the new instance takes it through adopt past the queue and does not take a slot a second time.
 * @type {{ busy: number, wait: (() => void)[] }}
 */
const QUEUE = /** @type {any} */ (globalThis).__kermachGradeQueue || (/** @type {any} */ (globalThis).__kermachGradeQueue = { busy: 0, wait: [] });

/** How many checks are running and how many wait for a slot. */
function queued() { return { busy: QUEUE.busy, wait: QUEUE.wait.length }; }

/**
 * Take a checker slot: free means at once, otherwise at the end of the queue. The answer is "release": call it in finally, a second call does nothing.
 * @returns {Promise<() => void>}
 */
function slot() {
  return new Promise((resolve) => {
    const take = () => {
      QUEUE.busy++;
      let freed = false;
      resolve(() => { if (freed) return; freed = true; QUEUE.busy--; const next = QUEUE.wait.shift(); if (next) next(); });
    };
    if (QUEUE.busy < SLOTS && !QUEUE.wait.length) take(); else QUEUE.wait.push(take);
  });
}

/**
 * Take a running check key (t1352): its promise, the deferred stop is cancelled, or null if there is none. Synchronous:
 * the check and the take are in one piece, so claude -p cannot finish and restart in between. @param {string} key
 */
function adopt(key) {
  const e = RUNS.get(key);
  if (!e) return null;
  if (e.kill) { clearTimeout(e.kill); e.kill = null; }
  return e.done;
}

/** The result of check key is no longer needed (t1352, the card was moved out of "done"): kill claude -p by tree at once, the key is free. Returns whether there was one. @param {string} key */
function cancel(key) {
  const e = RUNS.get(key);
  if (!e) return false;
  if (e.kill) { clearTimeout(e.kill); e.kill = null; }
  RUNS.delete(key);
  if (e.p && e.p.exitCode === null) killTree(e.p);
  return true;
}

/** The instance is stopped: kill the check key by tree after ms, if the new instance did not take it (shared). @param {string} key @param {number} ms */
function release(key, ms) {
  const e = RUNS.get(key);
  if (!e || e.kill) return;
  // t1374: free the key before taskkill, like cancel: adopt a fraction of a second before close would take the dying claude -p and give "not checked".
  e.kill = setTimeout(() => { e.kill = null; if (RUNS.get(key) === e) RUNS.delete(key); if (e.p) killTree(e.p); }, ms);
  e.kill.unref();
}

// Program exit: a deferred stop will not make it, and the checkers would be left orphans, so kill them synchronously. One handler per process.
if (!(/** @type {any} */ (globalThis).__kermachGradesExit)) {
  /** @type {any} */ (globalThis).__kermachGradesExit = true;
  process.on('exit', () => {
    for (const e of RUNS.values()) {
      if (!e.p || !e.p.pid || e.p.exitCode !== null) continue;
      try {
        if (process.platform === 'win32') require('child_process').execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(e.p.pid), '/T', '/F'], { windowsHide: true, timeout: 10000, stdio: 'ignore' });
        else e.p.kill();
      } catch { /* already gone */ }
    }
  });
}

/** The card start by time (t1340): a launch record without base means the last HEAD commit not newer than since. None means ''. @param {string} project @param {number} since */
async function baseAt(project, since) {
  const h = await git(project, ['rev-list', '-1', `--before=${Math.floor(since / 1000)}`, 'HEAD']).catch(noStart);
  return h && /^[0-9a-f]{40}$/.test(h.trim()) ? h.trim() : '';
}

/**
 * The review for a person and an agent: the file .kermach/grades/tN-round.md. @param {any} c @param {number} round
 * @param {{ verdict: string, items: { criterion: string, ok: boolean, proof: string }[], remarks: string }} r
 */
function report(c, round, r) {
  const rows = r.items.map((x) => `- ${x.ok ? 'да' : 'нет'} — ${x.criterion}\n  ${x.proof || '—'}`).join('\n');
  return `# Проверка карты ${c.id}, круг ${round}\n\nИтог: ${r.verdict}\n\n## Критерии\n${rows || '- нет'}\n\n## Замечания\n${r.remarks.trim() || '—'}\n`;
}

/** How the check went (t1419, A3 item 5): like "opus high, 4 min", or '' if there is no effort. @param {{ effort?: string, ms?: number }} r */
function howLine(r) {
  if (!r || !r.effort) return '';
  return `${MODEL} ${r.effort}, ${Math.max(1, Math.round((Number(r.ms) || 0) / 60000))} мин`;
}

/**
 * The checked: line for the card header. At the end: at what effort and how long the check ran (howLine): the scale is verified by them in a couple of weeks.
 * @param {number} round @param {number} max @param {{ verdict: string, items: { ok: boolean }[], remarks: string, effort?: string, ms?: number }} r
 */
function checkedLine(round, max, r) {
  const ok = r.items.filter((x) => x.ok).length;
  const head = r.verdict === 'нужна доработка' ? `${r.verdict}, круг ${round} из ${max}` : `${r.verdict}, круг ${round}`;
  const tail = r.verdict === 'выполнено' ? `${ok} из ${r.items.length} критериев` : String(r.remarks || r.items.filter((x) => !x.ok).map((/** @type {any} */ x) => x.criterion).join('; '));
  const how = howLine(r);
  const line = `${head}: ${tail}`.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return how ? `${line.slice(0, 300 - how.length - 3).trim()} (${how})` : line.slice(0, 300);
}

/** The next check round of a card: the largest K among tN-K.md in the reviews folder plus one; no reviews means 1. @param {string} project @param {string} id */
function nextRound(project, id) {
  let k = 0;
  try {
    for (const n of fs.readdirSync(path.join(project, GRADES))) {
      const m = /^(t\d+)-(\d{1,4})\.md$/.exec(n);
      if (m && m[1] === id) k = Math.max(k, Number(m[2]));
    }
  } catch { /* no folder: there were no reviews */ }
  return k + 1;
}

/** The created: of a card "YYYY-MM-DD HH:MM" by local time, in ms; not parsed means 0. @param {string} s */
function createdAt(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || '').trim());
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() : 0;
}

/**
 * Re-check a closed card (t1445, kermach roadmap grade tN): the next round, the result goes into tN-K.md and a checked: line, the card status does not change.
 * It is the command own process: it has no window launch record, so the card start comes from its created:, base is the HEAD commit at that time (baseAt), the attempt is the first.
 * Others worked in the same folder too: their edits get into the diff as well, and the task tells the checker so, as in a normal check.
 * o.dataDir is the plugin data folder (the grader.md template and person answers), o.say is a line about the launch before the claude answer.
 * @param {string} project @param {string} id @param {{ dataDir?: string, say?: (m: string) => void }} [o]
 * @returns {Promise<{ error: string, untrusted?: true } | { round: number, effort: string, raws: string[], file: string, line: string, r: any }>}
 */
async function regrade(project, id, o = {}) {
  const board = require('./board');
  const size = require('./size');
  const c = board.read(project).cards.find((/** @type {any} */ x) => x.id === id);
  if (!c) return { error: `карты ${id} на доске нет` };
  // t1889 (d567): the window checker twice gave no result (twice, build): "waiting for an answer" and "not checked: …" in checked:, and the person gets the option "1) check once more".
  // This command performs it. "Waiting for an answer" by an agent question or by a checker result (checked is not "not checked") is a refusal, as before.
  const unchecked = c.status === 'ждёт ответа' && /^не проверена:/.test(String((c.extra || {}).checked || '').trim());
  if (c.status !== 'готово' && !unchecked) return { error: `карта ${id} не закрыта (status: ${c.status}) — заново проверяется только карта «готово» или «ждёт ответа», которой проверяющий не дал итога` };
  const closed = await require('../../dist/main/run-trust').refused(project);
  if (closed) return { error: closed.message, untrusted: true };
  const round = nextRound(project, id);
  const since = createdAt(c.created) || Date.now();
  const base = await baseAt(project, since);
  let chg;
  try { chg = await changesInfo(project, { base, since, files: c.fields.files, id }); } catch (e) {
    if (!isUntrusted(e)) throw e;
    return { error: e.message, untrusted: true };
  }
  const t = size.stepOf(c);
  const effort = effortOf({ model: t ? t.model : c.model, effort: t ? t.effort : c.effort, card: c.effort, round, tries: 1, big: chg.big });
  /** @type {string[]} */
  const logs = [];
  const text = build(template(o.dataDir, board.boardLang(project)), c, chg.text, { dataDir: o.dataDir, project, log: (m) => logs.push(m) });
  if (o.say) o.say(`проверяющий ${id}, круг ${round} — claude ${MODEL} ${effort}, до ${Math.round(timeoutOf(effort) / 60000)} мин, начало карты ${c.created || '—'}${base ? ` (коммит ${base.slice(0, 12)})` : ''}, задание ${text.length} знаков${logs.length ? `; ${logs.join('; ')}` : ''}`);
  // Through shared: the command exit (Ctrl+C) kills claude -p by tree: the exit handler above.
  const r = /** @type {any} */ (await shared(`${project}\n${id}\nregrade\n${Date.now()}`, project, text, { effort }));
  // The answer about the folder was taken back meanwhile: nothing is known of the card.
  if (r.trust) return { error: r.error, untrusted: true };
  const raws = saveRaws(project, id, round, r.raws || []);
  if ('error' in r) {
    const line = withRaw(`не проверена: проверка заново, круг ${round}, не дала итога — ${String(r.error).slice(0, 150)}`, raws);
    board.update(project, id, { checked: line });
    return { error: line };
  }
  const dir = gradesDir(project);
  let name = `${id}-${round}.md`;
  // The window recorded the same round at this minute: the next number, we do not overwrite a foreign review.
  for (let k = round; ; k++) {
    name = `${id}-${k}.md`;
    try { own.create(...own.placeOf(path.join(dir, name)), report(c, k, r)); break; } catch (e) { if (!e || /** @type {any} */ (e).code !== 'EEXIST' || k > round + 20) throw e; }
  }
  const k = Number(/-(\d+)\.md$/.exec(name)?.[1]) || round;
  const line = checkedLine(k, Math.max(3, k), r);
  board.update(project, id, { checked: line });
  return { round: k, effort, raws, file: `${GRADES}/${name}`, line, r, status: c.status };
}

module.exports = { TEMPLATE, VERDICTS, GRADES, REMIND, remindOf, SOFT, SOFT_BLOCK, SAMPLE_BLOCK, sampleGap, MODEL, STEPS, hasCommand, skipOf, effortOf, timeoutOf, baseOf, baseAt, pathsOf, changesOf, changesInfo, proofsOf, template, build, ANSWERS, answerSections, answer, answerAsync, answersOf, parse, sessionOf, rawOf, limitOf, limitWait, flags, grade, gradesDir, saveRaws, withRaw, shared, running, SLOTS, queued, slot, adopt, cancel, release, report, howLine, checkedLine, nextRound, regrade };
