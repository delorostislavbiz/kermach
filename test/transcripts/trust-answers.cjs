// kermach-transcript: the answers about the folders of a session (divergence D-106). v1.1.1 asked no such question, so its
// baselines have no folder-trust/ in the data folder. An entry of divergences.json
//   { "id": "D-106", "session", "trust": ["person", "mark"] }
// says which records of it a run of that session has, and only those are left out of the run before the comparison:
//   person   "yes" of the person about a project of the session: the driver writes it before the first launch (session.cjs)
//   created  "yes" of the program about a project it has just made
//   mark     the list of projects was taken over, and it had none
//   look     a window of the program read that a folder of the session is trusted (trust:look), as often as it did
// Any other record (another answer, another folder, one more field), and one of a kind the entry does not name, is red. A kind
// that is not in the run is refused: the program has stopped writing it.
'use strict';

const KINDS = {
  person: /^\{"project":"<project\d+>","answer":"yes","from":"person","top":"","at":"<time>"\}$/,
  created: /^\{"project":"<project\d+>","answer":"yes","from":"created","top":"","at":"<time>"\}$/,
  mark: /^\{"at":"<time>","projects":0\}$/,
};
const MARK = 'folder-trust/list-carried.json';
const LOOK = /^\[(null|"<p\d+>")\]\{"st":"yes","project":"<project\d+>","top":"","ask":"<ask>"\}$/;
/** @param {any} r a record of the run */
const isLook = (r) =>
  r.k === 'ipc' &&
  r.ch === 'trust:look' &&
  r.kind === 'invoke' &&
  /^(projects|project:<p\d+>)$/.test(r.win) &&
  LOOK.test(JSON.stringify(r.args) + JSON.stringify(r.answer));

/** Is this entry one of the answers about folders; a wrong one is refused. @param {any} d */
function isTrust(d) {
  if (!('trust' in d)) return false;
  const known = Object.keys(d).every((k) => ['id', 'session', 'trust', 'about'].includes(k));
  if (
    !known ||
    !Array.isArray(d.trust) ||
    !d.trust.length ||
    !d.trust.every((/** @type {string} */ k) => k in KINDS || k === 'look')
  )
    throw new Error(
      `divergences.json: "trust" without its kinds of records, or with more: ${JSON.stringify(d).slice(0, 200)}`,
    );
  return true;
}

/**
 * The run without the declared answers; as it is when the session has no entry.
 * @param {string} session @param {any[]} now the records of the run @param {any[]} all test/transcripts/divergences.json
 * @returns {any[]}
 */
function withoutTrust(session, now, all) {
  const kinds = new Set(all.filter((e) => isTrust(e) && e.session === session).flatMap((d) => d.trust));
  if (!kinds.size) return now;
  const met = new Set();
  const kindOf = (/** @type {string} */ name, /** @type {any} */ value) => {
    if (!name.startsWith('folder-trust/')) return undefined;
    const text = JSON.stringify(value);
    return [...kinds].find(
      (k) => k !== 'look' && (k === 'mark') === (name === MARK) && KINDS[/** @type {'mark'} */ (k)].test(text),
    );
  };
  const rest = kinds.has('look') ? now.filter((r) => !isLook(r)) : now;
  if (rest.length < now.length) met.add('look');
  const out = rest.map((r) => {
    if (r.k !== 'files' || r.root !== '<data>') return r;
    const left = Object.entries(r.files).filter(([name, value]) => {
      const kind = kindOf(name, value);
      if (kind) met.add(kind);
      return !kind;
    });
    return { ...r, files: Object.fromEntries(left) };
  });
  const lost = [...kinds].filter((k) => !met.has(k));
  if (lost.length) throw new Error(`divergences.json: "trust" of ${session} that the run has not: ${lost.join(', ')}`);
  return out;
}

module.exports = { isTrust, withoutTrust };
