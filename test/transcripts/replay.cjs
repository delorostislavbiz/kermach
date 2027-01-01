// kermach-transcript: the replay runner of the transcript oracle (docs/main-design.md §7.6).
//
//   node test/transcripts/replay.cjs [--app-root <tree>] [--session a,b] [--out <dir>] [--keep]
//       the second driver (docs/renderer-design.md §7): runs the twin of each session, test/transcripts/next/, against
//       <tree> (default: this worktree), normalizes (normalize.cjs), and compares by meaning (meaning.cjs) with the
//       baselines in test/transcripts/main/, which were recorded on the legacy pages of v1.1.1 and stay as they are.
//       Prints the first difference: session, step, window or connection, channel. Exit 1 on any difference, on a
//       baseline whose sha256 is not the one in main/SHA256SUMS, and on a run that left a process alive.
//       A session whose main.log says that the snapshot of localStorage was not taken in 3 s begins again, at most three
//       starts (starts.cjs). The same when a project window measured its place before the plugins had started (#339).
//       Each further start is printed; the records of the one before stay in --out as
//       <session>.start-<n>.jsonl. Any other difference is red in the first start.
//   node test/transcripts/replay.cjs --record --app-root <tree> [--session a,b] [--force]
//       records the baselines on <tree> (the tag v1.1.1) and writes their sha256 into main/SHA256SUMS. An existing
//       baseline is not recorded again without --force: recording again removes the oracle (§7.6), a session that has to
//       change gets a new name. The sessions, test/transcripts/sessions/, drive the legacy pages, which went in S10 of
//       Migration 05: a tree without them is refused.
//   node test/transcripts/replay.cjs --first-driver --app-root <tree> [--session a,b] [--out <dir>]
//       the sessions themselves on such a tree, compared with the baselines as they were recorded: neither moved.json nor
//       divergences.json, which say how this tree differs from v1.1.1 (transcripts-record.yml).
//
// What the baseline may differ in, besides the normalizations:
//   test/transcripts/moved.json — the rename map of S5: [{ "from": "<ch>", "kind": "invoke|send|sync|event",
//       "to": "<ch>", "args": [..., "$args"] | "payload": {..., "payload": "$payload"} }]. "$args" and "$payload" stand
//       for the baseline's own arguments and payload; "toKind" is the new kind (D-018: a send that became an invoke);
//       "win" (a regular expression) limits the entry to those windows (an event that a plugin's own window still gets
//       under its old name).
//       The baseline's record is rewritten, then compared exactly. An entry with "about" and no "from" is a note.
//   test/transcripts/divergences.json — [{ "id": "D-0xx", "session", "step", "win", "ch", "answer" }]: the new answer
//       of that call in that step; "launch" limits it to one launch, and "call": "<id> <cmd>" to one command of a
//       plugin:call (D-018: a former send now answers); "steps": [...] instead of "step" gives the same answer to several
//       steps (D-037: the whole dictionary, read again after each change of the settings). Or [{ "id": "D-0xx", "session", "launch", "step", "add": <record> }]: a record the
//       app makes now and 1.1.1 did not (D-025: plugin:call answers in a launch with only the Projects window), put at
//       the end of that step of that launch, exactly as the app writes it (an ipc record with win, ch, kind, args and
//       answer, a log record with its lines, or the files record of a folder, whole: it takes the place of the baseline's). A new record that no entry names stays red, and so does an entry whose
//       record the app does not make. Or [{ "id": "D-0xx", "session", "launch", "step", "win", "drop": "<old ch>" }]: the
//       baseline's calls of that old channel from that window in that step are gone (D-027: several channels of the
//       plugins' own windows became one, auto:look, tasks:look and dashboard:look are pluginWin:look, so a page that sends
//       every channel sends it once where it sent three). An entry that drops nothing is refused, like an add that is
//       not made. A drop of plugin:call names the command, "call": "<id> <cmd>" (D-057): all the calls of the plugins at
//       once cannot be dropped. A drop of term:log names the page's journal line whole, "line": "<text>" (D-090), for the
//       same reason. "lists": <n> beside it takes away that many `list` calls of main without sessions, which
//       that command made; fewer in the step is refused. An answer entry may say "threw": null, the call no longer throws (D-016),
//       and leave "answer" out for a send. In an answer entry, and in the "answer" of an added ipc record (add.answer),
//       {"$file": "<path>"} in the place of a value is the content
//       of that JSON file of the repository (D-037: the dictionary is plugins/translate/ru.json); the path is from the
//       root, with "/". Its texts are written as normalize.cjs writes them (a time <time>, a Windows path <path>), and the
//       answer is compared exactly with all of it, the order of the keys too. A name that is no file, a path out of the
//       repository, a file that is not JSON, and a key beside "$file" are refused, whatever the session of
//       the run. Everywhere else (the rest of add, insert, relog, unlog) it has no meaning: it is a value like any other, so it is red.
//       Or [{ "id": "D-0xx", "session", "launch", "step", "relog": { "from", "to" } }]: a
//       journal line of that step written in another form now (D-022: a page's long line is cut); one that replaces
//       nothing is refused. With "part": true in "relog", "from" is a plain substring (no patterns), replaced by "to" in
//       every line of that step that has it; one that no line has is refused. Or [{ "id": "D-0xx", "session", "launch", "step", "unlog": "<line>" }]: one journal line of
//       that step, named whole, is gone (D-034: the carry-over of localStorage is made in an earlier step). One that
//       takes away nothing is refused. Or [{ "id": "D-0xx", "session", "launch", "step", "win", "ch", "insert": { "field", "after",
//       "keys": {...} } }]: the answer's object "field" has these keys now, after the key "after" (D-039: new texts in
//       the dictionary of settings:dict). One that inserts nothing, or a key the baseline has, is refused. Or, with the same
//       names, "change": { "field", "keys": { "<key>": { "from", "to" } } }: a key of that object has another text now, or,
//       with "to": null, is gone (D-098, D-100). It is applied after the inserts; one that changes nothing, or whose "from" is not
//       the text there, is refused. declare-texts.cjs writes both for a dictionary. And the other way,
//       "remove": { "field", "keys": [...] } (D-090): these keys are gone; one the baseline has not is refused. Or [{ "id": "D-0xx",
//       "session", "size": ["term:list", …] }] (D-094): the size of a terminal in these calls of the project windows is not compared
//       (page-size.cjs); one that finds no size in the baseline is refused. Or [{ "id": "D-0xx", "session", "gitFirst": [<args>] }]
//       (D-105, D-106): every call of git in that session has these arguments first (git-first.cjs). Or [{ "id": "D-0xx", "session", "trust": [<kinds>] }]
//       (D-106): the answers about folders that a run of that session has (trust-answers.cjs). "pages": "next" in an entry is a note: the
//       difference is of the new pages, not of main. A divergence is visible here, never made by editing a baseline.
//   test/transcripts/folded.json — [{ "ch": "<sync ch>", "field" }]: the sync read of the legacy page
//       and the field of the new page's settings:first it is compared with (next-pages.cjs fold).
// And besides the comparison (S6): every call of a main-owned channel that the run recorded is decoded with the
// contract's schemas (schemas.mts, as test/unit/contract-baselines.test.mts does for the baselines); a call that does
// not fit, or a session with no answer checked, is red.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { runSession } = require('./session.cjs');
const { outerTemp, ownTemp } = require('../own-temp.cjs');
const { STARTS, noSnapshot, pluginsLate, inStarts } = require('./starts.cjs');
const { normalize, TIME, WIN_PATH } = require('./normalize.cjs');
const { meaning, limitsLists, MAIN_CONN } = require('./meaning.cjs');
const { isNext, twinNames, twinProblems, fold, TWINS } = require('./next-pages.cjs');
const { withoutSizes, isSize } = require('./page-size.cjs');
const { withGitFirst, isGitFirst } = require('./git-first.cjs');
const { withoutTrust, isTrust } = require('./trust-answers.cjs');

const HERE = __dirname;
const WORKTREE = path.join(HERE, '..', '..');
const BASE = path.join(HERE, 'main');
const SUMS = path.join(BASE, 'SHA256SUMS');
/** The sessions of §7.3 that exist so far, in their order. */
const SESSIONS = [
  'start',
  'project-three-tabs',
  'agents',
  'settings',
  'projects-window',
  'plugins',
  'schedule',
  'crooked-ipc',
];

/**
 * Every session of the run has a twin: one without it would be compared by nothing.
 * @param {string[]} sessions @param {string[]} [twins]
 */
function needsTwins(sessions, twins = twinNames()) {
  const none = sessions.filter((s) => !twins.includes(s));
  if (none.length) throw new Error(`no twin of ${none.join(', ')} in test/transcripts/next/`);
}

/** The first driver needs the pages it clicks, which this tree no longer has. @param {string} root the app tree */
function needsLegacyPages(root) {
  if (!fs.existsSync(path.join(root, 'renderer', 'index.html')))
    throw new Error(`${root} has no legacy pages (renderer/index.html): give a tag that has them by --app-root`);
}

function args() {
  const a = process.argv.slice(2);
  const o = {
    record: false,
    first: false,
    force: false,
    keep: false,
    appRoot: WORKTREE,
    sessions: SESSIONS,
    out: '',
  };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--record') o.record = o.first = true;
    else if (a[i] === '--first-driver') o.first = true;
    else if (a[i] === '--force') o.force = true;
    else if (a[i] === '--keep') o.keep = true;
    else if (a[i] === '--app-root') o.appRoot = path.resolve(a[++i]);
    else if (a[i] === '--session') o.sessions = String(a[++i]).split(',').filter(Boolean);
    else if (a[i] === '--out') o.out = path.resolve(a[++i]);
    else throw new Error(`unknown argument ${a[i]}`);
  }
  for (const s of o.sessions) if (!SESSIONS.includes(s)) throw new Error(`no session ${s}`);
  if (!o.sessions.length) throw new Error('no session to run');
  if (o.first) needsLegacyPages(o.appRoot);
  else needsTwins(o.sessions);
  return o;
}

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const readSums = () => {
  const m = new Map();
  try {
    for (const l of fs.readFileSync(SUMS, 'utf8').split('\n')) {
      const x = /^([0-9a-f]{64}) {2}(\S+)$/.exec(l.trim());
      if (x) m.set(x[2], x[1]);
    }
  } catch {
    // no sums yet
  }
  return m;
};
const writeSums = (m) =>
  fs.writeFileSync(
    SUMS,
    [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([f, h]) => `${h}  ${f}\n`)
      .join(''),
  );
const toLines = (records) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const fromLines = (s) =>
  s
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const short = (v) => {
  const s = JSON.stringify(v);
  return s && s.length > 700 ? `${s.slice(0, 700)}…` : s;
};

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(HERE, name), 'utf8'));

/** An entry of divergences.json that says "steps": only a new answer of a call may, and not beside "step". @param {any} d */
const severalSteps = (d) =>
  Array.isArray(d.steps) &&
  d.steps.length > 0 &&
  d.steps.every((/** @type {unknown} */ s) => typeof s === 'string') &&
  !('step' in d) &&
  !d.add &&
  !d.drop &&
  !d.relog &&
  !d.unlog &&
  !d.insert &&
  !d.change;

/** The content of a file an answer names ("$file"), its texts as the normalizer writes them. @param {unknown} name */
function fileValue(name) {
  const refused = (/** @type {string} */ why) => new Error(`divergences.json: "$file" ${why}: ${JSON.stringify(name)}`);
  const inside =
    typeof name === 'string' && !path.isAbsolute(name) && !name.split(/[\\/]/).includes('..') && !name.includes(':');
  const file = inside ? path.join(WORKTREE, name) : '';
  if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    throw refused('is not a file of the repository');
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'), (_k, v) =>
      typeof v === 'string' ? v.replace(TIME, '<time>').replace(WIN_PATH, '<path>') : v,
    );
  } catch (e) {
    throw refused(`is not JSON (${String(e)})`);
  }
}

/** An answer of divergences.json with each {"$file": ...} in it replaced by the file's content. @param {any} v @returns {any} */
function withFiles(v) {
  if (Array.isArray(v)) return v.map(withFiles);
  if (!v || typeof v !== 'object') return v;
  if (!('$file' in v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withFiles(x)]));
  if (Object.keys(v).length > 1)
    throw new Error(`divergences.json: "$file" stands alone: ${JSON.stringify(v).slice(0, 200)}`);
  return fileValue(v.$file);
}

/**
 * The `list` calls of main that the dropped commands of plugins made ("lists"), with their answers: the first ones of the
 * step on main's connection that say there are no sessions. Fewer than the entries name is an error.
 * @param {any[]} records @param {any[]} drops
 */
function listsOf(records, drops) {
  const gone = new Set();
  for (const d of drops) {
    if (!d.lists) continue;
    let left = d.lists;
    let step = '';
    let launch = 0;
    for (const r of records) {
      if (!left) break;
      if (r.k === 'launch') [launch, step] = [r.index, ''];
      else if (r.k === 'step') step = r.name;
      if (launch !== d.launch || step !== d.step || gone.has(r)) continue;
      if (r.k !== 'daemon' || r.conn !== MAIN_CONN || r.dir !== 'c2d' || r.msg?.cmd !== 'list') continue;
      const reply = records.find(
        (x, i) =>
          i > records.indexOf(r) && x.k === 'daemon' && x.conn === r.conn && x.dir === 'd2c' && x.msg?.id === r.msg.id,
      );
      if (!Array.isArray(reply?.msg.sessions) || reply.msg.sessions.length) continue;
      gone.add(r).add(reply);
      left--;
    }
    if (left) throw new Error(`divergences.json: fewer "list" in the step than the drop names: ${JSON.stringify(d)}`);
  }
  return gone;
}

/**
 * The baseline after the rename map and the divergences.
 * @param {string} session @param {any[]} records
 * @param {any[]} [moved] test/transcripts/moved.json @param {any[]} [all] test/transcripts/divergences.json
 */
function adjusted(session, records, moved = readJson('moved.json'), all = readJson('divergences.json')) {
  const fill = (tpl, key, value) => JSON.parse(JSON.stringify(tpl), (_k, v) => (v === key ? value : v));
  for (const d of all) {
    if (
      !/^D-\d{3}$/.test(String(d.id)) ||
      typeof d.session !== 'string' ||
      !(isSize(d) || isGitFirst(d) || isTrust(d) || ('steps' in d ? severalSteps(d) : typeof d.step === 'string'))
    )
      throw new Error(`divergences.json: an entry without id, session and step: ${JSON.stringify(d).slice(0, 200)}`);
    if ('pages' in d && d.pages !== 'next')
      throw new Error(`divergences.json: "pages" is "next" or absent: ${JSON.stringify(d).slice(0, 200)}`);
  }
  // Every entry's files are read, also of the other sessions: a name that leads nowhere is refused in any run.
  const filled = (o) => (o && 'answer' in o ? { ...o, answer: withFiles(o.answer) } : o);
  const divs = all
    // The sizes are left out of both sides at once (withoutSizes), the calls of git are written anew after this (withGitFirst), and
    // the answers about folders are left out of the run (withoutTrust).
    .filter((d) => !isSize(d) && !isGitFirst(d) && !isTrust(d))
    .map((d) => (d.add?.k === 'ipc' ? { ...filled(d), add: filled(d.add) } : filled(d)));
  const adds = divs.filter((d) => d.session === session && d.add);
  const drops = divs.filter((d) => d.session === session && d.drop);
  for (const d of drops)
    if (typeof d.drop !== 'string' || typeof d.win !== 'string' || typeof d.launch !== 'number')
      throw new Error(
        `divergences.json: a drop without the old channel, the window or the launch: ${JSON.stringify(d)}`,
      );
    else if ((d.drop === 'plugin:call') !== (typeof d.call === 'string' && !!d.call))
      throw new Error(
        `divergences.json: a drop of plugin:call without "call", or "call" of another channel: ${JSON.stringify(d)}`,
      );
    else if ((d.drop === 'term:log') !== (typeof d.line === 'string' && !!d.line))
      throw new Error(
        `divergences.json: a drop of term:log without "line", or "line" of another channel: ${JSON.stringify(d)}`,
      );
    else if ('lists' in d && !(d.call && Number.isInteger(d.lists) && d.lists > 0))
      throw new Error(`divergences.json: "lists" is a number of a dropped command's own: ${JSON.stringify(d)}`);
  /** How many baseline records each drop entry took away. */
  const dropped = new Map(drops.map((d) => [d, 0]));
  // A journal line the app now writes in another form (D-022: a page's long line is cut): "relog": { "from", "to" }
  // replaces that line of the baseline's log records in that launch and step. One that replaces nothing is refused.
  const relogs = divs.filter((d) => d.session === session && d.relog);
  for (const d of relogs)
    if (
      typeof d.launch !== 'number' ||
      typeof d.relog.from !== 'string' ||
      typeof d.relog.to !== 'string' ||
      (d.relog.part && !d.relog.from)
    )
      throw new Error(`divergences.json: a relog without the launch, from or to: ${JSON.stringify(d).slice(0, 200)}`);
  const relogged = new Map(relogs.map((d) => [d, 0]));
  // A journal line the app does not write in that step any more (D-034), equal as a whole; the journal of a step is
  // compared as a set of lines (meaning.cjs), so a repeat of it goes too.
  const unlogs = divs.filter((d) => d.session === session && 'unlog' in d);
  for (const d of unlogs)
    if (typeof d.launch !== 'number' || typeof d.unlog !== 'string' || !d.unlog)
      throw new Error(`divergences.json: an unlog without the launch or the line: ${JSON.stringify(d).slice(0, 200)}`);
  /** The entries that have taken their line away. */
  const unlogged = new Set();
  // Keys an object of an answer has now and had not (D-039: new texts of a dictionary): each is named with its value.
  const inserts = divs.filter((d) => d.session === session && d.insert);
  for (const d of inserts)
    if (
      typeof d.launch !== 'number' ||
      typeof d.win !== 'string' ||
      typeof d.ch !== 'string' ||
      typeof d.insert.field !== 'string' ||
      typeof d.insert.after !== 'string' ||
      !Object.keys(d.insert.keys || {}).length
    )
      throw new Error(
        `divergences.json: an insert without the launch, win, ch, field, after or keys: ${JSON.stringify(d).slice(0, 200)}`,
      );
  const inserted = new Map(inserts.map((d) => [d, 0]));
  // Keys it had, and has with another text now, or has not at all (D-098): each is named with its old text.
  const changes = divs.filter((d) => d.session === session && d.change);
  for (const d of changes) {
    const keys = Object.values(d.change.keys || {});
    if (
      typeof d.launch !== 'number' ||
      typeof d.win !== 'string' ||
      typeof d.ch !== 'string' ||
      typeof d.change.field !== 'string' ||
      !keys.length ||
      keys.some((k) => !k || !k.from || k.to === undefined || JSON.stringify(k.from) === JSON.stringify(k.to))
    )
      throw new Error(
        `divergences.json: a change without the launch, win, ch, field, or a key's from and another to: ${JSON.stringify(d).slice(0, 200)}`,
      );
  }
  /** The entries that have changed their answer. */
  const changed = new Set();
  // Keys an object of an answer had and has no more (D-090: the texts of the themes that went).
  const removes = divs.filter((d) => d.session === session && d.remove);
  for (const d of removes)
    if (
      typeof d.launch !== 'number' ||
      typeof d.win !== 'string' ||
      typeof d.ch !== 'string' ||
      typeof d.remove.field !== 'string' ||
      !Array.isArray(d.remove.keys) ||
      !d.remove.keys.length
    )
      throw new Error(
        `divergences.json: a remove without the launch, win, ch, field or keys: ${JSON.stringify(d).slice(0, 200)}`,
      );
  const removed = new Map(removes.map((d) => [d, 0]));
  let step = '';
  let launch = 0;
  const out = [];
  const gone = listsOf(records, drops);
  /** The added records of the step that just ended. */
  const flush = () => {
    for (const d of adds) if ((d.launch || 0) === launch && d.step === step) out.push(d.add);
  };
  for (const r0 of records) {
    if (gone.has(r0)) continue;
    if (r0.k === 'step' || r0.k === 'launch') {
      flush();
      if (r0.k === 'launch') {
        launch = r0.index;
        step = '';
      } else step = r0.name;
    }
    const drop =
      r0.k === 'ipc' &&
      drops.find(
        (d) =>
          d.launch === launch &&
          d.step === step &&
          d.win === r0.win &&
          d.drop === r0.ch &&
          (!d.line || (Array.isArray(r0.args) && r0.args.length === 1 && r0.args[0] === d.line)) &&
          (!d.call || (Array.isArray(r0.args) && `${r0.args[0]} ${r0.args[1]}` === d.call)),
      );
    if (drop) {
      dropped.set(drop, (dropped.get(drop) || 0) + 1);
      continue;
    }
    let r = r0;
    if (r.k === 'log' && Array.isArray(r.lines)) {
      for (const d of relogs) {
        const { from, to, part } = d.relog;
        const hit = (l) => (part ? l.includes(from) : l === from);
        if (d.launch !== launch || d.step !== step || !r.lines.some(hit)) continue;
        relogged.set(d, (relogged.get(d) || 0) + 1);
        r = { ...r, lines: r.lines.map((l) => (!hit(l) ? l : part ? l.split(from).join(to) : to)) };
      }
      for (const d of unlogs) {
        if (d.launch !== launch || d.step !== step || !r.lines.includes(d.unlog)) continue;
        unlogged.add(d);
        r = { ...r, lines: r.lines.filter((l) => l !== d.unlog) };
      }
    }
    for (const m of moved) {
      if (
        (r.k === 'ipc' || r.k === 'event') &&
        r.ch === m.from &&
        (!m.kind || m.kind === (r.kind || 'event')) &&
        (!m.win || new RegExp(m.win).test(String(r.win)))
      ) {
        r = { ...r, ch: m.to };
        if (m.args) r.args = fill(m.args, '$args', r0.args);
        if (m.payload) r.payload = fill(m.payload, '$payload', r0.payload);
        if (m.toKind) r.kind = m.toKind;
      }
    }
    for (const d of divs) {
      if (d.add || d.drop || d.relog || d.unlog || d.insert || d.change || d.remove) continue;
      if (
        d.session === session &&
        (d.steps ? d.steps.includes(step) : d.step === step) &&
        (d.launch === undefined || d.launch === launch) &&
        r.k === 'ipc' &&
        r.ch === d.ch &&
        (!d.win || d.win === r.win) &&
        (!d.call || (Array.isArray(r.args) && `${r.args[0]} ${r.args[1]}` === d.call))
      ) {
        // "threw": null — the call no longer throws (D-016: refused before its payload is read); a send then has no
        // answer, so such an entry may leave "answer" out.
        r = 'answer' in d ? { ...r, answer: d.answer } : { ...r };
        if ('threw' in d) {
          if (d.threw === null) delete r.threw;
          else r.threw = d.threw;
        }
      }
    }
    for (const d of inserts) {
      if (r.k !== 'ipc' || d.launch !== launch || d.step !== step || d.win !== r.win || d.ch !== r.ch) continue;
      const old = r.answer && r.answer[d.insert.field];
      if (!old || typeof old !== 'object' || !(d.insert.after in old)) continue;
      const known = Object.keys(d.insert.keys).filter((k) => k in old);
      if (known.length) throw new Error(`divergences.json: an insert of keys the baseline has: ${known.join(', ')}`);
      const entries = Object.entries(old).flatMap((e) =>
        e[0] === d.insert.after ? [e, ...Object.entries(d.insert.keys)] : [e],
      );
      r = { ...r, answer: { ...r.answer, [d.insert.field]: Object.fromEntries(entries) } };
      inserted.set(d, (inserted.get(d) || 0) + 1);
    }
    for (const d of changes) {
      if (r.k !== 'ipc' || d.launch !== launch || d.step !== step || d.win !== r.win || d.ch !== r.ch) continue;
      const old = r.answer && r.answer[d.change.field];
      if (!old || typeof old !== 'object') continue;
      for (const [k, { from }] of Object.entries(d.change.keys))
        if (JSON.stringify(old[k]) !== JSON.stringify(from))
          throw new Error(
            `divergences.json: a change whose "from" is not the old text of ${k}: ${JSON.stringify(old[k])}`,
          );
      const entries = Object.entries(old).flatMap(([k, v]) => {
        const c = Object.hasOwn(d.change.keys, k) ? d.change.keys[k] : { to: v };
        return c.to === null ? [] : [[k, c.to]];
      });
      r = { ...r, answer: { ...r.answer, [d.change.field]: Object.fromEntries(entries) } };
      changed.add(d);
    }
    for (const d of removes) {
      if (r.k !== 'ipc' || d.launch !== launch || d.step !== step || d.win !== r.win || d.ch !== r.ch) continue;
      const old = r.answer && r.answer[d.remove.field];
      if (!old || typeof old !== 'object') continue;
      const unknown = d.remove.keys.filter((k) => !(k in old));
      if (unknown.length)
        throw new Error(`divergences.json: a remove of keys the baseline has not: ${unknown.join(', ')}`);
      const kept = Object.entries(old).filter(([k]) => !d.remove.keys.includes(k));
      r = { ...r, answer: { ...r.answer, [d.remove.field]: Object.fromEntries(kept) } };
      removed.set(d, (removed.get(d) || 0) + 1);
    }
    out.push(r);
  }
  flush();
  for (const [d, n] of removed)
    if (!n) throw new Error(`divergences.json: a remove that removes nothing: ${JSON.stringify(d).slice(0, 200)}`);
  for (const [d, n] of inserted)
    if (!n) throw new Error(`divergences.json: an insert that inserts nothing: ${JSON.stringify(d).slice(0, 200)}`);
  for (const d of changes)
    if (!changed.has(d))
      throw new Error(`divergences.json: a change that changes nothing: ${JSON.stringify(d).slice(0, 200)}`);
  for (const [d, n] of dropped)
    if (!n) throw new Error(`divergences.json: a drop that takes away nothing: ${JSON.stringify(d)}`);
  for (const [d, n] of relogged)
    if (!n) throw new Error(`divergences.json: a relog that replaces nothing: ${JSON.stringify(d).slice(0, 200)}`);
  for (const d of unlogs)
    if (!unlogged.has(d))
      throw new Error(`divergences.json: an unlog that takes away nothing: ${JSON.stringify(d).slice(0, 200)}`);
  return out;
}

/** The first difference of two meanings, or null. */
function firstDifference(session, a, b) {
  const at = (step, where, channel, baseline, actual) => ({ session, step, where, channel, baseline, actual });
  const names = (m) => m.steps.map((s) => s.name);
  if (JSON.stringify(names(a)) !== JSON.stringify(names(b))) return at('(steps)', '-', '-', names(a), names(b));
  for (let i = 0; i < a.steps.length; i++) {
    const x = a.steps[i];
    const y = b.steps[i];
    if (y.errors.length) return at(y.name, 'run', 'error', null, y.errors);
    const seqs = [
      ['window', x.windows, y.windows, (e) => e.ch || e.code],
      ['window (void events)', x.voids, y.voids, (e) => e],
      ['connection', x.conns, y.conns, (e) => e.cmd || (e.event && e.event.ev) || 'reply'],
      ['connection (polls)', x.polls, y.polls, () => 'list'],
    ];
    for (const [kind, xa, ya, chOf] of seqs) {
      const keys = [...new Set([...Object.keys(xa), ...Object.keys(ya)])].sort();
      for (const k of keys) {
        const p = xa[k] || [];
        const q = ya[k] || [];
        for (let j = 0; j < Math.max(p.length, q.length); j++) {
          if (JSON.stringify(p[j]) !== JSON.stringify(q[j]))
            return at(x.name, `${kind} ${k} #${j + 1}`, chOf(p[j] || q[j]), p[j] ?? '(none)', q[j] ?? '(none)');
        }
      }
    }
    for (let j = 0; j < Math.max(x.edges.length, y.edges.length); j++) {
      if (JSON.stringify(x.edges[j]) !== JSON.stringify(y.edges[j]))
        return at(
          x.name,
          `edge #${j + 1}`,
          (x.edges[j] || y.edges[j]).what,
          x.edges[j] ?? '(none)',
          y.edges[j] ?? '(none)',
        );
    }
    const roots = [...new Set([...Object.keys(x.files), ...Object.keys(y.files)])].sort();
    for (const r of roots) {
      const p = x.files[r] || {};
      const q = y.files[r] || {};
      for (const f of [...new Set([...Object.keys(p), ...Object.keys(q)])].sort()) {
        if (JSON.stringify(p[f]) !== JSON.stringify(q[f]))
          return at(x.name, `files ${r}`, f, p[f] ?? '(no file)', q[f] ?? '(no file)');
      }
    }
    const lx = new Set(x.log);
    const ly = new Set(y.log);
    const missing = x.log.filter((l) => !ly.has(l));
    const extra = y.log.filter((l) => !lx.has(l));
    if (missing.length || extra.length) return at(x.name, 'main.log', '-', missing, extra);
  }
  const tk = [...new Set([...Object.keys(a.timers), ...Object.keys(b.timers)])].sort();
  for (const k of tk)
    if (JSON.stringify(a.timers[k]) !== JSON.stringify(b.timers[k]))
      return at('(whole launch)', `timer calls of ${k}`, '-', a.timers[k] ?? '(none)', b.timers[k] ?? '(none)');
  const keys = [...new Set([...Object.keys(a.output), ...Object.keys(b.output)])].sort();
  for (const k of keys)
    if (JSON.stringify(a.output[k]) !== JSON.stringify(b.output[k]))
      return at(
        '(whole session)',
        `terminal output ${k}`,
        'marker lines',
        a.output[k] ?? '(none)',
        b.output[k] ?? '(none)',
      );
  return null;
}

const SCHEMAS = path.join(HERE, 'schemas.mts');
/**
 * The run's own calls of the main-owned channels against the contract's schemas (§7.6, schemas.mts): their kind,
 * arguments and answers, unknown keys an error. The contract is TypeScript: schemas.mts runs in a node of its own,
 * which strips the types (the warning that it parses contract/*.ts as ES modules is the only one turned off).
 * @param {string} session @param {any[]} records
 * @returns {{ tally: { records: number, payloads: number, answers: number } | null, failures: string[] }}
 */
function schemaCheck(session, records) {
  const r = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', SCHEMAS, session], {
    cwd: WORKTREE,
    input: JSON.stringify(records),
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024,
  });
  const out =
    String(r.stdout || '')
      .trim()
      .split('\n')
      .pop() || '';
  if (r.error || r.status !== 0 || !out.startsWith('{')) {
    const why = String(r.error || r.stderr || r.stdout || `exit ${r.status}`)
      .trim()
      .slice(0, 600);
    return { tally: null, failures: [`the schema check did not run: ${why}`] };
  }
  return JSON.parse(out);
}

/** A transcript that proves nothing is a failure: every kind of record must be there. */
function vacuous(m) {
  const need = ['step', 'ipc', 'daemon', 'files', 'log'];
  return need.filter((k) => !m.counts[k]);
}

/** The lines of a launch's diagnostics that are told in every run. */
const TOLD = /^(no answer of|slow write:) .*$/gm;

async function main() {
  const o = args();
  const log = (s) => process.stdout.write(`${s}\n`);
  const versionOf = (root) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    } catch {
      return '';
    }
  };
  const guardFile = path.join(o.keep ? os.tmpdir() : ownTemp(), `kermach-transcript-guard-${process.pid}.json`);
  const leftoverGuard = (mode) =>
    spawnSync(process.execPath, [path.join(WORKTREE, 'scripts', 'leftover-guard.cjs'), mode, guardFile], {
      // It looks into the temporary folder of the machine, as in CI.
      env: { ...process.env, TEMP: outerTemp(), TMP: outerTemp(), TMPDIR: outerTemp() },
      encoding: 'utf8',
      windowsHide: true,
    });
  if (!o.record) log(o.first ? 'the sessions, on the legacy pages of the tree' : 'the twins, on the new pages');
  leftoverGuard('before');
  const sums = readSums();
  let failed = false;
  for (const name of o.sessions) {
    const file = path.join(BASE, `${name}.jsonl`);
    const rel = `${name}.jsonl`;
    if (!o.record) {
      if (!fs.existsSync(file)) {
        log(`${name}: NO BASELINE (${rel}); record it with --record --app-root <v1.1.1 tree>`);
        failed = true;
        continue;
      }
      const want = sums.get(rel);
      if (!want || want !== sha(file)) {
        log(
          `${name}: the baseline ${rel} does not match main/SHA256SUMS (${want ? 'changed' : 'not listed'}): refusing`,
        );
        failed = true;
        continue;
      }
    } else if (fs.existsSync(file) && !o.force) {
      log(`${name}: a baseline exists; recording again removes the oracle (§7.6). Use a new session name, or --force`);
      failed = true;
      continue;
    }
    const twin = !o.first;
    if (twin) {
      const bad = twinProblems(
        require(path.join(HERE, 'sessions', `${name}.cjs`)),
        require(path.join(TWINS, `${name}.cjs`)),
      );
      if (bad.length) {
        log(`${name}: the twin is not the session: ${bad.join('; ')}`);
        failed = true;
        continue;
      }
    }
    const base = o.record ? [] : adjusted(name, fromLines(fs.readFileSync(file, 'utf8')), ...(o.first ? [[], []] : []));
    const nowFile = (tail = '') => path.join(o.out, `${name}${tail}.jsonl`);
    // One start of the session: in a run folder, so in a data folder, of its own.
    const once = async (start) => {
      const t0 = Date.now();
      const run = await runSession(name, {
        appRoot: o.appRoot,
        keep: o.keep,
        log: (s) => log(`  ${name}: ${s}`),
        twin,
        start,
      });
      run.versions = [...new Set([versionOf(o.appRoot), versionOf(WORKTREE)].filter(Boolean))];
      const records = normalize(run);
      if (o.out) {
        fs.mkdirSync(o.out, { recursive: true });
        fs.writeFileSync(nowFile(), toLines(records));
      }
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      if (run.leftovers.length) {
        log(`${name}: processes of the run left alive (killed): ${run.leftovers.join(', ')}`);
        failed = true;
      }
      // Told also when the session is green: a page that did not answer at the end of a step (quiet.cjs), and a slow
      // write of the recorder, during which main stood still (record.cjs `write`).
      for (const l of run.launches) for (const line of l.diag.match(TOLD) || []) log(`${name}: ${line}`);
      return { run, records, secs };
    };
    let why = '';
    const { run, records, secs } = await inStarts(
      once,
      // Only a run that is whole: an app that failed, or an answer the contract does not know, is red at once.
      (r) =>
        !o.record &&
        r.run.launches.length > 0 &&
        r.run.launches.every((l) => l.code === 0) &&
        !!(why = noSnapshot(base, r.records)
          ? 'the snapshot of localStorage was not taken in 3 s'
          : pluginsLate(base, r.records)
            ? 'the window measured its place before the plugins had started'
            : '') &&
        !schemaCheck(name, r.records).failures.length,
      (next) => {
        if (o.out) fs.renameSync(nowFile(), nowFile(`.start-${next - 1}`));
        log(`${name}: start ${next} of ${STARTS} (${why})`);
      },
    );
    const bad = run.launches.filter((l) => l.code !== 0);
    if (bad.length || run.launches.length === 0) {
      log(`${name}: the run failed (exit ${bad.map((l) => l.code).join(', ')}); its journal:`);
      for (const l of run.launches) log(l.diag.split('\n').slice(-12).join('\n'));
      failed = true;
      continue;
    }
    if (o.record) {
      const empty = vacuous(meaning(records));
      if (empty.length) {
        log(`${name}: nothing recorded of ${empty.join(', ')}: not written`);
        failed = true;
        continue;
      }
      fs.writeFileSync(file, toLines(records));
      sums.set(rel, sha(file));
      writeSums(sums);
      log(`${name}: recorded ${records.length} records on ${o.appRoot} in ${secs} s -> ${rel}`);
      continue;
    }
    const onNext = twin ? isNext : () => false;
    const sizes = twin
      ? withoutSizes(
          name,
          withGitFirst(name, base, readJson('divergences.json')),
          withoutTrust(name, records, readJson('divergences.json')),
          readJson('divergences.json'),
        )
      : { base, now: records };
    const sides = twin ? fold(sizes.base, sizes.now, readJson('folded.json'), onNext) : sizes;
    const baseline = meaning(sides.base, onNext);
    const mine = meaning(sides.now, onNext);
    const empty = [...new Set([...vacuous(baseline), ...vacuous(mine)])];
    const counts = Object.entries(mine.counts)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ');
    if (empty.length) {
      log(`${name}: RED — no records of ${empty.join(', ')}`);
      failed = true;
      continue;
    }
    if (twin) limitsLists(name, baseline, mine, onNext);
    const d = firstDifference(name, baseline, mine);
    // §7.6: every call of the run is decoded with the contract's schemas; one that does not fit is a defect of the
    // contract. A session with no answer checked proves nothing about the schemas, so it is red too.
    const sc = schemaCheck(name, records);
    const schemaText = sc.tally
      ? `schemas: ${sc.tally.payloads} payloads and ${sc.tally.answers} answers of ${sc.tally.records} calls fit the contract`
      : 'schemas: not checked';
    if (d) {
      failed = true;
      log(`${name}: RED in ${secs} s (${counts})`);
      log(`  first difference: session ${d.session}, step ${d.step}, ${d.where}, channel ${d.channel}`);
      log(`  baseline: ${short(d.baseline)}`);
      log(`  now:      ${short(d.actual)}`);
    } else if (sc.failures.length || !sc.tally || !sc.tally.answers) {
      failed = true;
      log(`${name}: RED in ${secs} s — calls that do not fit the contract's schemas (${counts})`);
      if (sc.tally && !sc.tally.answers) log('  no answer of a main-owned channel was checked');
      for (const f of sc.failures.slice(0, 5)) log(`  ${f}`);
      if (sc.failures.length > 5) log(`  … ${sc.failures.length - 5} more`);
    } else log(`${name}: green in ${secs} s — ${mine.steps.length} steps (${counts}); ${schemaText}`);
  }
  const g = leftoverGuard('after');
  try {
    fs.rmSync(guardFile, { force: true });
  } catch {
    // a file in the temporary folder
  }
  const gOut = `${g.stdout || ''}${g.stderr || ''}`.trim();
  if (g.status !== 0) {
    log(gOut);
    failed = true;
  } else log(gOut.split('\n').pop() || '');
  log(failed ? 'TRANSCRIPTS: RED' : 'TRANSCRIPTS: green');
  process.exit(failed ? 1 : 0);
}

module.exports = { SESSIONS, firstDifference, vacuous, adjusted, fileValue, needsTwins, needsLegacyPages };

if (require.main === module)
  main().catch((e) => {
    process.stdout.write(`TRANSCRIPTS: RED — ${(e && e.stack) || e}\n`);
    process.exit(1);
  });
