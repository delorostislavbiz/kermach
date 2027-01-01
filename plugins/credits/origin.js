// @ts-check
'use strict';
/**
 * The jobs of Roadmap cards that were sent to credits from this computer, and the agent jobs that were run here: <data>/credits/sent/<project>/cN.json.
 * The file .kermach/credits/cN.md lies in the folder of the project and may come or change with it (git pull). What goes on
 * by itself after a job (the card, the checker, the rework) goes on only for the job that is kept here, as it was sent and as it ended here.
 * A job that ran before this was kept is known by the spending journal: credits-tab.js writes the project, the job and the conversation there at every turn.
 * That is enough to show the job as one of this computer; what goes on by itself needs the record.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const projectKey = require('../roadmap/project-key.js');

/** What makes the job what it is. The copy, the conversation and the price change with every run: they are kept by themselves. */
const FIELDS = ['created', 'card', 'title', 'kind', 'model', 'effort', 'budget', 'files', 'check', 'allow'];
/** How long a job is kept after its file is gone: a file may be away for a while, on another branch of git. */
const KEEP_MS = 30 * 86400000;

/** @typedef {{ project: string, job: string, card: string, mark: string, copy: string, session: string, spent: number, ok: boolean, queued?: boolean, turn?: Turn | null, at: number }} Sent queued: the person has put it into the queue here, and it has not begun; ok: the last run was here and passed; spent: on reworks, $ */
/** What the agent of a run ended with, kept until its work is checked: a run that was cut short goes on from here. redo: the number of the rework, 0 for none; cost: of this turn;
 * had: the price in the file of the job right before that of this turn is added to it, paid: it is added; base: the commit the copy stood on before the agent; tip: the one it stood on after it, or after the program has saved its work; saved: its work is committed in the copy; told: the person has read why it cannot be checked, and the next start begins with a new agent.
 * @typedef {{ mark?: string, base?: string, tip?: string, saved?: boolean, told?: boolean, redo: number, cost: number, had?: string, paid?: boolean, res: { ok: boolean, subtype: string, error: string, denied: any[], text: string } }} Turn */
/** @typedef {{ id: string, head: Record<string, string>, body: string }} Job */

/** @param {string} dir @param {string} dataDir */
const folderOf = (dir, dataDir) => path.join(dataDir, 'credits', 'sent', projectKey.nameOf(dir));

/** Another process holds the file. @param {unknown} e */
const isBusy = (e) => ['EPERM', 'EBUSY', 'EACCES'].includes(String(/** @type {any} */ (e).code));

/** On Windows a file cannot be replaced while another process reads it, and the window reads these all the time. @template T @param {() => T} f @returns {T} */
function held(f) {
  for (let i = 1; ; i++) {
    try { return f(); } catch (e) {
      if (i >= 10 || !isBusy(e)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

/** A file of the data folder is replaced as a whole. @param {string} file @param {unknown} data */
function replace(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
    held(() => fs.renameSync(tmp, file));
  } finally { fs.rmSync(tmp, { force: true }); }
}

/** @param {string} dir @param {string} dataDir @param {string} id @returns {Sent | null} */
function kept(dir, dataDir, id) {
  try {
    const r = JSON.parse(held(() => fs.readFileSync(path.join(folderOf(dir, dataDir), `${id}.json`), 'utf8')));
    return r && r.project === projectKey.keyOf(dir) && r.job === id ? r : null;
  } catch { return null; }
}

/** @param {string} dir @param {string} dataDir @param {Sent} rec */
function put(dir, dataDir, rec) {
  replace(path.join(folderOf(dir, dataDir), `${rec.job}.json`), rec);
}

/** @param {unknown} v */
const sum = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** The job without its reworks: they are added at the end of the text. @param {Job} j */
const markOf = (j) => sum([FIELDS.map((k) => j.head[k] || ''), j.body.replace(/\r\n/g, '\n').split(/^## Доработка \d+ · /m)[0].trim()]);
/** What the person sees before the press: the job, its copy and its conversation. @param {Job} j */
const seenOf = (j) => sum([markOf(j), j.head.copy || '', j.head.branch || '', j.head.session || '']);

/** @param {string} dir @param {string} dataDir @param {Job} j @param {Partial<Sent>} [ch] */
function write(dir, dataDir, j, ch) {
  put(dir, dataDir, { project: projectKey.keyOf(dir), job: j.id, card: j.head.card || '', mark: markOf(j), copy: '', session: '', spent: 0, ok: false, queued: false, at: Date.now(), ...ch });
}

/** A card was sent from here, or the person has put a job into the queue. @param {string} dir @param {string} dataDir @param {Job & { file: string }} j */
function send(dir, dataDir, j) {
  write(dir, dataDir, j, { queued: true });
  tidy(dir, dataDir, j);
}

/** The job is as it was when it was last seen here. @param {string} dir @param {string} dataDir @param {Job} j */
function asKept(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  return !!r && r.mark === markOf(j);
}

/**
 * The job may start by itself: the person has queued it here, it is still the same and has not begun. Any other one waits for a press of "Run".
 * In a record of 1.4.0, which kept only cards, there is no "queued". @param {string} dir @param {string} dataDir @param {Job} j
 */
function queued(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  if (!r || r.mark !== markOf(j) || j.head.copy || j.head.session) return false;
  return r.queued === undefined ? !r.session && !r.copy && !r.ok : r.queued;
}

/** What is kept of jobs whose files are long gone is dropped. @param {string} dir @param {string} dataDir @param {{ file: string }} j */
function tidy(dir, dataDir, j) {
  try {
    const folder = folderOf(dir, dataDir);
    const there = new Set(fs.readdirSync(path.dirname(j.file)));
    for (const n of fs.readdirSync(folder)) {
      const id = path.basename(n, '.json');
      const old = there.has(`${id}.md`) ? null : kept(dir, dataDir, id);
      if (old && Date.now() - old.at > KEEP_MS) fs.rmSync(path.join(folder, n), { force: true });
    }
  } catch { /* next time */ }
}

/** The person has looked at a job that ended elsewhere and lets it go on. @param {string} dir @param {string} dataDir @param {Job} j @param {number} spent */
const accept = (dir, dataDir, j, spent) => write(dir, dataDir, j, { copy: j.head.copy || '', session: j.head.session || '', spent, ok: true });

/** The person has changed the job, or runs it as it is now; nothing for a job that was not sent from here. @param {string} dir @param {string} dataDir @param {Job} j */
function renew(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  if (r && r.mark !== markOf(j)) put(dir, dataDir, { ...r, mark: markOf(j), ok: false });
}

/**
 * A run of an agent job begins here, as the job is now. It is kept for a job without a card too: later its file may name one, with another ceiling and check.
 * Not kept: the card will wait for the person, and the answer is why. @param {string} dir @param {string} dataDir @param {Job & { file: string }} j @param {{ copy: string, session: string }} at @param {number} spent on reworks, by the file
 */
function begin(dir, dataDir, j, at, spent) {
  waiting(dir, dataDir, j.id, null);
  try {
    const r = kept(dir, dataDir, j.id);
    write(dir, dataDir, j, { ...at, spent: r ? r.spent : spent });
    if (!r) tidy(dir, dataDir, j);
    return '';
  } catch (e) { return `запись о запуске не сохранена: ${e instanceof Error ? e.message : e}`; }
}

/**
 * A run ended here; nothing for a job of which nothing is kept. Not kept: the card will wait for the person, and the answer is why.
 * @param {string} dir @param {string} dataDir @param {string} id @param {Partial<Sent>} ch @param {number} [cost] of a rework that ended
 */
function ran(dir, dataDir, id, ch, cost = 0) {
  try {
    const r = kept(dir, dataDir, id);
    if (r) put(dir, dataDir, { ...r, ...ch, spent: r.spent + cost, at: Date.now() });
    return '';
  } catch (e) { return `запись о запуске не сохранена: ${e instanceof Error ? e.message : e}`; }
}

/** The agent of a run has ended, and its work is not checked yet; null: it is over. '' or why it is not kept. @param {string} dir @param {string} dataDir @param {Job} j @param {Turn | null} turn */
const turned = (dir, dataDir, j, turn) => ran(dir, dataDir, j.id, { turn: turn && { ...turn, mark: markOf(j) } });

/**
 * An agent of the job has ended, and its work is not checked yet, whatever has become of the job and of its copy since. off: the file of the job is not the one
 * the agent had: 'copy' another copy or conversation, 'job' another task. "Accept" and "Reject" here take the record away (turned): what the file says of them is no proof.
 * @param {string} dir @param {string} dataDir @param {Job} j @returns {(Turn & { off: '' | 'copy' | 'job' }) | null}
 */
function unchecked(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  const t = r && r.turn;
  if (!r || !t || !t.res) return null;
  return { ...t, off: r.copy !== (j.head.copy || '') || r.session !== (j.head.session || '') ? 'copy' : t.mark !== markOf(j) ? 'job' : '' };
}

/** What is not as it was: '' nothing, or nothing is kept of the job. Without a card nothing goes on by itself, and the person may change the file. After "Accept" and "Reject" there is no copy. @param {string} dir @param {string} dataDir @param {Job} j @returns {'' | 'job' | 'copy'} */
function changed(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  if (!r) return '';
  if (r.mark !== markOf(j) && (r.card || j.head.card)) return 'job';
  return j.head.copy && (j.head.copy !== r.copy || (j.head.session || '') !== r.session) ? 'copy' : '';
}

/** What was read of a spending journal: up to where, the beginning of a line, and the projects of every job and conversation. @typedef {{ size: number, rest: Buffer, turns: Map<string, Set<string>> }} Journal */
/** @type {Map<string, Journal>} */
const journals = new Map();
/** The journal is read by one at a time. */
let reading = Promise.resolve();

/** @param {string} job @param {string} session */
const turnOf = (job, session) => `${job} ${session}`;

/** @param {Journal} seen @param {string} line */
function note(seen, line) {
  if (!line.includes('"job"')) return;
  try {
    const r = JSON.parse(line);
    if (r.kind !== 'success' || !r.job || !r.session || typeof r.project !== 'string' || !r.project) return;
    const turn = turnOf(r.job, r.session);
    seen.turns.set(turn, (seen.turns.get(turn) || new Set()).add(r.project));
  } catch { /* a damaged line */ }
}

/** What was added to the spending journal since the last time; the first time all of it. @param {string} dataDir @returns {Promise<void>} */
function look(dataDir) {
  const next = async () => {
    const file = path.join(dataDir, 'credits', 'journal.jsonl');
    let size = 0;
    try { ({ size } = await fs.promises.stat(file)); } catch { /* no journal */ }
    let seen = journals.get(dataDir);
    if (!seen || size < seen.size) journals.set(dataDir, seen = { size: 0, rest: Buffer.alloc(0), turns: new Map() });
    if (size === seen.size) return;
    try {
      for await (const part of fs.createReadStream(file, { start: seen.size, end: size - 1 })) {
        const data = Buffer.concat([seen.rest, part]);
        const end = data.lastIndexOf(10) + 1;
        for (const line of data.toString('utf8', 0, end).split('\n')) note(seen, line);
        seen.rest = data.subarray(end);
        seen.size += part.length;
      }
    } catch { /* the rest next time */ }
  };
  reading = reading.then(next, next);
  return reading;
}

/** By the spending journal (look): this conversation of the job had a turn of claude here, in this project, and it succeeded. @param {string} dir @param {string} dataDir @param {Job} j */
function inJournal(dir, dataDir, j) {
  const seen = journals.get(dataDir);
  const projects = seen && j.head.session ? seen.turns.get(turnOf(j.id, j.head.session)) : null;
  return !!projects && [...projects].some((p) => projectKey.same(p, dir));
}

/** The job is of this computer: it is kept here with this copy and conversation, or the spending journal has it. @param {string} dir @param {string} dataDir @param {Job} j */
const known = (dir, dataDir, j) => (has(dir, dataDir, j.id) ? !changed(dir, dataDir, j) : inJournal(dir, dataDir, j));

/** Something is kept of the job. @param {string} dir @param {string} dataDir @param {string} id */
const has = (dir, dataDir, id) => !!kept(dir, dataDir, id);

/** The job passed here, and its file is still the same. @param {string} dir @param {string} dataDir @param {Job} j @param {number} spent on reworks, by the file */
function passed(dir, dataDir, j, spent) {
  const r = kept(dir, dataDir, j.id);
  return !!r && r.ok && j.head.status === 'прошло' && !changed(dir, dataDir, j) && spent > r.spent - 1e-4;
}

/** The refusal to run a job of a card that is not as it was sent; '' for none. @param {string} dir @param {string} dataDir @param {Job} j */
function refusal(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  const what = r && (r.card || j.head.card) ? changed(dir, dataDir, j) : '';
  if (!what) return '';
  return what === 'job' ? `${j.id}: файл задания изменился после того, как карту отправили на кредиты. Посмотрите его и нажмите запуск в панели «Кредиты»`
    : `${j.id}: в файле задания другая копия проекта или другой разговор, не те, что были здесь. Отправьте карту на кредиты заново`;
}

/** A rework goes on only in the conversation that was here; '' if it is that one, or nothing is kept of the job. @param {string} dir @param {string} dataDir @param {Job} j */
function otherTalk(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  return r && r.session && r.session !== (j.head.session || '') ? `${j.id}: в файле задания другой разговор, не тот, что был здесь. Запустите задание заново` : '';
}

/** @param {string} dir @param {string} dataDir @param {string} id */
const waitFile = (dir, dataDir, id) => path.join(folderOf(dir, dataDir), `${id}.wait`);

/**
 * The process of a running job waits for the answer about the folder, and this is for the panel; null: it goes on. It is no part of the job, so its file stays as it is.
 * agent: the agent has not started; check: it has finished, and its work waits for the check; other: no answer of the person would help (the server is silent, the list cannot be read).
 * @param {string} dir @param {string} dataDir @param {string} id @param {'agent' | 'check' | 'other' | null} what
 */
function waiting(dir, dataDir, id, what) {
  const file = waitFile(dir, dataDir, id);
  try {
    if (!what) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ pid: String(process.pid), what }));
  } catch { /* the panel still says that the folder is not trusted */ }
}

/** What the process of a running job waits for; '' if it does not. What another process has left says nothing. @param {string} dir @param {string} dataDir @param {Job} j */
function waitsFor(dir, dataDir, j) {
  if (j.head.status !== 'идёт' || !j.head.pid) return '';
  try {
    const r = JSON.parse(fs.readFileSync(waitFile(dir, dataDir, j.id), 'utf8'));
    return r && r.pid === j.head.pid && ['agent', 'check', 'other'].includes(r.what) ? r.what : '';
  } catch { return ''; }
}

module.exports = { held, isBusy, replace, waiting, waitsFor, turned, unchecked, send, asKept, queued, accept, renew, begin, ran, changed, refusal, otherTalk, look, has, known, passed, seenOf };
