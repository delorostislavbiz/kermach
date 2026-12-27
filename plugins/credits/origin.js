// @ts-check
'use strict';
/**
 * The jobs of Roadmap cards that were sent to credits from this computer: <data>/credits/sent/<project>/cN.json.
 * The file .kermach/credits/cN.md lies in the folder of the project and may come or change with it (git pull). What goes on
 * by itself after a job (the card, the checker, the rework) goes on only for the job that is kept here, as it was sent and as it ended here.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const projectKey = require('../roadmap/project-key.js');

/** What makes the job what it is. The copy, the conversation and the price change with every run: they are kept by themselves. */
const FIELDS = ['created', 'card', 'title', 'kind', 'model', 'effort', 'budget', 'files', 'check', 'allow'];
/** How long a job is kept after its file is gone: a file may be away for a while, on another branch of git. */
const KEEP_MS = 30 * 86400000;

/** @typedef {{ project: string, job: string, card: string, mark: string, copy: string, session: string, spent: number, ok: boolean, at: number }} Sent ok: the last run was here and passed; spent: on reworks, $ */
/** @typedef {{ id: string, head: Record<string, string>, body: string }} Job */

/** @param {string} dir @param {string} dataDir */
const folderOf = (dir, dataDir) => path.join(dataDir, 'credits', 'sent', projectKey.nameOf(dir));

/** @param {string} dir @param {string} dataDir @param {string} id @returns {Sent | null} */
function kept(dir, dataDir, id) {
  try {
    const r = JSON.parse(fs.readFileSync(path.join(folderOf(dir, dataDir), `${id}.json`), 'utf8'));
    return r && r.project === projectKey.keyOf(dir) && r.job === id ? r : null;
  } catch { return null; }
}

/** @param {string} dir @param {string} dataDir @param {Sent} rec */
function put(dir, dataDir, rec) {
  const file = path.join(folderOf(dir, dataDir), `${rec.job}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(rec, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

/** @param {unknown} v */
const sum = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** The job without its reworks: they are added at the end of the text. @param {Job} j */
const markOf = (j) => sum([FIELDS.map((k) => j.head[k] || ''), j.body.replace(/\r\n/g, '\n').split(/^## Доработка \d+ · /m)[0].trim()]);
/** What the person sees before the press: the job, its copy and its conversation. @param {Job} j */
const seenOf = (j) => sum([markOf(j), j.head.copy || '', j.head.session || '']);

/** @param {string} dir @param {string} dataDir @param {Job} j @param {Partial<Sent>} [ch] */
function write(dir, dataDir, j, ch) {
  put(dir, dataDir, { project: projectKey.keyOf(dir), job: j.id, card: j.head.card || '', mark: markOf(j), copy: '', session: '', spent: 0, ok: false, at: Date.now(), ...ch });
}

/** A card was sent from here. What is kept of jobs whose files are long gone is dropped. @param {string} dir @param {string} dataDir @param {Job & { file: string }} j */
function send(dir, dataDir, j) {
  write(dir, dataDir, j);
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
 * A run began or ended here; nothing for a job that was not sent from here. Not kept: the card will wait for the person, and the answer is why.
 * @param {string} dir @param {string} dataDir @param {string} id @param {Partial<Sent>} ch @param {number} [cost] of a rework that ended
 */
function ran(dir, dataDir, id, ch, cost = 0) {
  try {
    const r = kept(dir, dataDir, id);
    if (r) put(dir, dataDir, { ...r, ...ch, spent: r.spent + cost, at: Date.now() });
    return '';
  } catch (e) { return `запись о запуске не сохранена: ${e instanceof Error ? e.message : e}`; }
}

/** What is not as it was: '' nothing, or the job was not sent from here. After "Accept" and "Reject" there is no copy. @param {string} dir @param {string} dataDir @param {Job} j @returns {'' | 'job' | 'copy'} */
function changed(dir, dataDir, j) {
  const r = kept(dir, dataDir, j.id);
  if (!r) return '';
  if (r.mark !== markOf(j)) return 'job';
  return j.head.copy && (j.head.copy !== r.copy || (j.head.session || '') !== r.session) ? 'copy' : '';
}

/** The job was sent from here, it passed here, and its file is still the same. @param {string} dir @param {string} dataDir @param {Job} j @param {number} spent on reworks, by the file */
function passed(dir, dataDir, j, spent) {
  const r = kept(dir, dataDir, j.id);
  return !!r && r.ok && j.head.status === 'прошло' && !changed(dir, dataDir, j) && spent > r.spent - 1e-4;
}

/** The refusal to run a job that is not as it was sent; '' for none. @param {string} dir @param {string} dataDir @param {Job} j */
function refusal(dir, dataDir, j) {
  const what = changed(dir, dataDir, j);
  if (!what) return '';
  return what === 'job' ? `${j.id}: файл задания изменился после того, как карту отправили на кредиты. Посмотрите его и нажмите запуск в панели «Кредиты»`
    : `${j.id}: в файле задания другая копия проекта или другой разговор, не те, что были здесь. Отправьте карту на кредиты заново`;
}

module.exports = { send, accept, renew, ran, changed, refusal, passed, seenOf };
