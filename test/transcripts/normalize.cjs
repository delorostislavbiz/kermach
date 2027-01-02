// kermach-transcript: the allowed normalizations of docs/main-design.md §7.5, and nothing else. Each replaces a value
// that differs from run to run or from machine to machine, and on which the code's behaviour does not depend.
// The rules that compare "by meaning" (void events, repeated polls, terminal output, order across windows, main.log as
// a set) are in test/transcripts/meaning.cjs; the rules here only replace values.
'use strict';
const path = require('path');

/** A loose object of a git repository: `.git/objects/xx/<38 hex>`. */
const GIT_OBJECT = /(^|\/)\.git\/objects\/([0-9a-f]{2})\/([0-9a-f]{38})$/;
const TIME = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g;
// Any absolute Windows path, with either slash (test/golden/transcript.ts:90).
const WIN_PATH = /(?<![A-Za-z])[A-Za-z]:[\\/][^"'\n\r<>|*?]*/g;
// Numbers under time keys (test/golden/transcript.ts:91), with the time keys §7.5 names.
const NUMBER_KEYS = /^(pid|port|at|now|stateAt|createdAt|startedAt|openedAt|mtimeMs|ms|since|idleMs|bytes)$|At$|Pid$/;
const DURATION = /\d+(\.\d+)? ?(мс|ms)(?!\p{L})/gu;
const LOG_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z /;
/**
 * Durations in a journal line → <ms>. The tab-switch line (renderer/terminal.js:389) lists its parts after the total,
 * each a duration in ms without the unit, and which parts are there depends on timing (a WebGL context given back or
 * not): the list is cut to <steps>.
 * @param {string} line
 */
const logLine = (line) =>
  String(line)
    .replace(DURATION, '<ms>')
    .replace(/(переключение вкладки: <ms>) \([^()]*\)/, '$1 (<steps>)');
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The forms one path takes in a transcript: both slashes, JSON-escaped backslashes, a file URL. @param {string} p */
function forms(p) {
  const back = path.resolve(p);
  const fwd = back.replace(/\\/g, '/');
  return [back.replace(/\\/g, '\\\\'), back, fwd, `file:///${fwd}`, `file://${fwd}`].filter(Boolean);
}

/**
 * The replacements of one run, from what the runner knows and what the records name.
 * @param {any} run the result of session.cjs runSession
 */
function contextOf(run) {
  const all = run.launches.flatMap((l) => l.records);
  /** @type {[string, string][]} named paths, longest first */
  const named = [];
  // A path is named in both spellings: as the runner made it and as Windows resolves it. On a machine whose temporary
  // folder is an 8.3 short name (the GitHub runner: C:\Users\RUNNER~1\...), a shell prints the long one in its prompt.
  const addPath = (p, name) => {
    if (!p) return;
    // session.cjs runSession resolves them while the folders exist (run.long).
    const spellings = new Set([p, (run.long && run.long[p]) || p]);
    for (const s of spellings) for (const f of forms(s)) named.push([f, name]);
  };
  // Main's own folder (added in S4, §7.5): from S4 main runs from its build, <app>\dist\main, and on v1.1.1 from
  // <app>\main. A path of main's own file (the worker thread's file of exec-worker.js) is named `<app>\main\…` either
  // way, in the separator of each spelling. Longer than the app root, so it is replaced first.
  {
    const built = path.join(run.appRoot, 'dist', 'main');
    const src = path.join(run.appRoot, 'main');
    const roots = forms(run.appRoot);
    const mains = forms(src);
    forms(built).forEach((f, i) => named.push([f, `<app>${mains[i].slice(roots[i].length)}`]));
  }
  addPath(run.dirs.data, '<data>');
  run.projects.forEach((p, i) => addPath(p, `<project${i + 1}>`));
  addPath(run.dirs.tmp, '<tmp>');
  addPath(run.appRoot, '<app>');
  // The daemon of the run is built from a tree of the repository too (dist/daemon-next.cjs): its own paths (the hook
  // scripts it names) are the app root's.
  addPath(path.dirname(path.dirname(run.daemonFile)), '<app>');
  addPath(run.dirs.home, '<home>');
  addPath(run.exe, '<exe>');
  named.sort((a, b) => b[0].length - a[0].length);

  // pids: the processes of the run, and every number under a pid key the records carry.
  const pids = new Set([...run.pids, ...run.launches.map((l) => l.pid)].filter(Boolean).map(Number));
  const seePid = (v, key = '') => {
    if (typeof v === 'number' && /^(pid|.*Pid)$/.test(key)) pids.add(v);
    else if (Array.isArray(v)) v.forEach((x) => seePid(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) seePid(x, k);
  };
  all.forEach((r) => seePid(r));

  // sids in the order the daemon names them.
  /** @type {Map<string, string>} */
  const sids = new Map();
  const seeSid = (v) => {
    if (!v || typeof v !== 'object') return;
    if (typeof v.sid === 'string' && v.sid && !v.sid.startsWith('-') && !sids.has(v.sid))
      sids.set(v.sid, `<sid${sids.size + 1}>`);
    for (const x of Object.values(v)) seeSid(x);
  };
  for (const r of all) if (r.k === 'daemon' && r.dir === 'd2c') seeSid(r.msg);

  // Project ids (derived from the path) in the order of the fixture's folders; group ids in their order.
  /** @type {Map<string, string>} */
  const ids = new Map();
  const low = (s) => path.resolve(String(s)).toLowerCase();
  const projectIndex = new Map(run.projects.map((p, i) => [low(p), i + 1]));
  const seeProject = (v) => {
    if (!v || typeof v !== 'object') return;
    if (typeof v.id === 'string' && typeof v.path === 'string' && /^[A-Za-z]:/.test(v.path)) {
      // A project the run made itself (a copy, part 3 of S3) is numbered after the fixture's: its id is derived
      // from its path, which is under the run folder.
      let i = projectIndex.get(low(v.path));
      if (!i && !ids.has(v.id) && /^[0-9a-f]{12}$/.test(v.id)) {
        i = projectIndex.size + 1;
        projectIndex.set(low(v.path), i);
      }
      if (i && !ids.has(v.id)) ids.set(v.id, `<p${i}>`);
    }
    if (Array.isArray(v.groups))
      for (const g of v.groups)
        if (g && typeof g.id === 'string' && !ids.has(g.id))
          ids.set(g.id, `<g${[...ids.values()].filter((x) => x.startsWith('<g')).length + 1}>`);
    for (const x of Object.values(v)) seeProject(x);
  };
  all.forEach(seeProject);

  // Conversation numbers: random UUIDs the app makes for a Claude tab (`--session-id`, meta.claudeSessionId) and
  // the like, in the order the records name them. Part 3 of S3.
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
  // The number of a question about a folder (D-106) is as random, and is none of them.
  for (const r of all) for (const m of JSON.stringify(r).matchAll(/"ask":"([0-9a-f-]{36})"/g)) ids.set(m[1], '<ask>');
  let convs = 0;
  for (const r of all) {
    const s = JSON.stringify(r);
    for (const m of s.match(UUID) || []) if (!ids.has(m)) ids.set(m, `<conv${++convs}>`);
  }

  // Automation numbers (plugins/automations/store.js ID_RE `a-<8 hex>`, random at creation), in the order the records
  // name them (part 4 of S3). Only the numbers of automations the run created, the ones that name a folder under
  // `automations` in the data folder: the texts of the app hold an example number (`a-1234abcd`, the dictionaries).
  let autos = 0;
  for (const r of all) {
    const s = JSON.stringify(r);
    for (const m of s.matchAll(/automations(?:\\\\|\/)(a-[0-9a-f]{8})(?![\w])/g))
      if (!ids.has(m[1])) ids.set(m[1], `<auto${++autos}>`);
  }

  // Git object names (sha1) in the projects' repositories, part 3 of S3: a restore point is a commit dated by main's
  // clock (plugins/git/points.js `when`, seconds since the shifted start), so its name, and every name that refers to
  // it, follows the machine's pace. Numbered in a stable order: the repositories' files by name (not the loose
  // objects, whose order is their names'), then the other records; the zero name of a new ref stays.
  const SHA = /(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])/g;
  /** @type {Map<string, string>} */
  const shas = new Map();
  const seeSha = (s) => {
    for (const m of String(s).match(SHA) || [])
      if (!/^0+$/.test(m) && !shas.has(m)) shas.set(m, `<sha${shas.size + 1}>`);
  };
  for (const r of all)
    if (r.k === 'files' && r.files)
      for (const k of Object.keys(r.files).sort())
        if (/(^|\/)\.git\//.test(k) && !GIT_OBJECT.test(k)) seeSha(JSON.stringify(r.files[k]));
  for (const r of all) if (r.k !== 'files') seeSha(JSON.stringify(r));

  // Secrets: the daemon key; the browser command's key (data\browser-cli.key, KERMACH_BROWSER_AUTH of a tab).
  const secrets = new Set();
  if (run.daemonKey) secrets.add(run.daemonKey);
  // A session's fixture API key (sessions/settings.cjs KEY), and the DPAPI blobs main writes for a key or a token
  // (api-key.json, telegram.json: random per encryption, §7.5).
  try {
    const s = require(`./sessions/${run.name}.cjs`);
    if (s && typeof s.KEY === 'string') secrets.add(s.KEY);
  } catch {
    // a run without a session file of its own
  }
  const seeEnc = (v) => {
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'string' && /^enc$/i.test(k) && x.length >= 16) secrets.add(x);
      else seeEnc(x);
    }
  };
  for (const r of all)
    if (r.k === 'files' && r.files)
      for (const f of ['api-key.json', 'telegram.json']) if (r.files[f]) seeEnc(r.files[f]);
  for (const r of all) {
    if (r.k === 'daemon' && r.dir === 'c2d' && r.msg && typeof r.msg.key === 'string') secrets.add(r.msg.key);
    if (r.k === 'daemon' && r.dir === 'c2d' && r.msg && r.msg.env && typeof r.msg.env.KERMACH_BROWSER_AUTH === 'string')
      secrets.add(r.msg.env.KERMACH_BROWSER_AUTH);
    if (r.k === 'files' && r.files) {
      const k = r.files['browser-cli.key'];
      if (Array.isArray(k)) k.filter((x) => x && x.length >= 16).forEach((x) => secrets.add(x.trim()));
      else if (typeof k === 'string' && k.length >= 16) secrets.add(k.trim());
    }
  }

  // The daemon's hook port (a port of the OS, chosen by the daemon at its start).
  const ports = new Set();
  const PORT = /127\.0\.0\.1:(\d+)\/hook\//g;
  for (const r of all) {
    const s = JSON.stringify(r);
    let m;
    while ((m = PORT.exec(s))) ports.add(m[1]);
  }

  const pipes = [
    [String(run.p2 || '').replace(/^\\\\\.\\pipe\\/, ''), '<pipe>'],
    [String(run.p1 || '').replace(/^\\\\\.\\pipe\\/, ''), '<daemon-pipe>'],
  ]
    .filter(([p]) => p)
    .sort((a, b) => b[0].length - a[0].length);

  return {
    named,
    pids,
    sids,
    ids,
    shas,
    secrets: [...secrets].filter(Boolean),
    ports: [...ports],
    pipes,
    versions: run.versions || [],
  };
}

/** A PNG data URL as `<png W×H>` (the IHDR chunk); anything else as it is. @param {string} url */
function pngSize(url) {
  const m = /^data:image\/png;base64,(.*)$/s.exec(url);
  if (!m) return url;
  const b = Buffer.from(m[1].slice(0, 64), 'base64');
  if (b.length < 24 || b.toString('latin1', 12, 16) !== 'IHDR') return '<png>';
  return `<png ${b.readUInt32BE(16)}×${b.readUInt32BE(20)}>`;
}

/**
 * The channels that bring the dictionary, under the key `dict` of the answer. Its words name no process, so a number in
 * them is never a pid: main's run 49980771239 had a process 4000, and "up to 4000 characters" became "up to <pid>".
 */
const WORDS_OF = /^(settings:(dict|first)|pluginWin:dict)$/;
/**
 * Whether a call brings a dictionary: a channel of WORDS_OF, or a plugin asked for its own words (`plugin:call`, the method
 * `i18n`): the run 52463515616 had a process 4000, and "Длина ответа, токенов (4000)" of Credits became "(<pid>)".
 * @param {any} r a record
 */
const bringsWords = (r) =>
  r.k === 'ipc' && (WORDS_OF.test(r.ch) || (r.ch === 'plugin:call' && Array.isArray(r.args) && r.args[1] === 'i18n'));

/**
 * The folders and files of the run by name, after what may stand inside their text: the secrets and the pipes.
 * In a journal line this comes before the durations: the temporary folder of a run has a random name, and one that ends
 * like `7ms` lost its end to `<ms>`, so its paths were not known any more (the run 50144899384). Only this part of the text
 * rules: with the pids first, «за 4000 мс» of a run with a process 4000 would become «за <pid> мс».
 * @param {ReturnType<typeof contextOf>} cx @param {string} s
 */
function namePaths(cx, s) {
  let out = s;
  for (const v of cx.secrets) out = out.split(v).join('<secret>');
  for (const [p, name] of cx.pipes) out = out.split(p).join(name);
  for (const [from, name] of cx.named) out = out.replace(new RegExp(escRe(from), 'gi'), name);
  return out;
}

/** @param {ReturnType<typeof contextOf>} cx @param {boolean} [withPids] whether a pid of the run becomes <pid> */
function textOf(cx, withPids = true) {
  // A percentage is never a pid: the run 53179881662 had a process 100, and «шрифт окон 100 %» became «шрифт окон <pid> %».
  const pidRe =
    withPids && cx.pids.size
      ? new RegExp(`(?<![\\w.-])(${[...cx.pids].filter((p) => p >= 100).join('|')})(?![\\w.-]| ?%)`, 'g')
      : null;
  // A pid under 100 only where the text names a process: `[8] ` at the start of a journal line, `pid 8`, `демон 8`, and the name
  // `main 8` a window gives to the daemon. Elsewhere a small number is a count (main's run 49986779543: the daemon was 8).
  const small = withPids ? [...cx.pids].filter((p) => p > 0 && p < 100).join('|') : '';
  const smallRe = small
    ? new RegExp(`(?<=^\\[)(${small})(?=\\])|(?<=\\bpid |демон |^main |^window:main )(${small})(?![\\w-]|\\.\\d)`, 'g')
    : null;
  const verRe = cx.versions.length
    ? new RegExp(`(?<![\\w.-])(${cx.versions.map(escRe).join('|')})(?![\\w-]|\\.\\d)`, 'g')
    : null;
  return (s) => {
    let out = String(s);
    // The 100 kB string of the crooked-ipc session (sessions/crooked-ipc.cjs BAD) and every cut or echo of it: its
    // length stays, its bytes are the session's own (§7.5, added in part 3 of S3). Folded first, so that no rule below
    // reads 100 kB; the `_` keeps the length from the pid rule until the end: a process of the run may have that number
    // (main's run 51191255165: a process 2000).
    if (out.length >= 1000) out = out.replace(/x{1000,}/g, (m) => `<x × _${m.length}>`);
    out = namePaths(cx, out);
    for (const [sid, name] of cx.sids) out = out.split(sid).join(name);
    for (const [id, name] of cx.ids) out = out.split(id).join(name);
    for (const [sha, name] of cx.shas) out = out.split(sha).join(name);
    // The task XML's temporary file `kermach-<id>-<pid>.xml` (plugins/automations/schedule.js put): the pid follows a
    // `-`, which the pid rule below does not take (part 4 of S3).
    out = out.replace(/(kermach-<auto\d+>-)\d+(\.xml)/g, '$1<pid>$2');
    for (const p of cx.ports) out = out.split(`127.0.0.1:${p}`).join('127.0.0.1:<port>');
    out = out.replace(TIME, '<time>').replace(WIN_PATH, '<path>');
    // The trust hash of a Codex hook (daemon/next/infra/HookFiles.ts codexHookArgs): sha256 of the hook command, whose
    // text names this machine's node and app paths. The command itself is compared next to it, normalized.
    out = out.replace(/(trusted_hash=\\?")sha256:[0-9a-f]{64}/g, '$1<hash of the command>');
    if (pidRe) out = out.replace(pidRe, '<pid>');
    if (smallRe) out = out.replace(smallRe, '<pid>');
    if (verRe) out = out.replace(verRe, '<version>');
    return out.replace(/<x × _(\d+)>/g, '<x × $1>');
  };
}

/**
 * The normalized records of one run, in the order of the calls, launch after launch.
 * @param {any} run the result of session.cjs runSession
 */
function normalize(run) {
  const cx = contextOf(run);
  const text = textOf(cx);
  const words = textOf(cx, false);
  /** @param {any} v @param {string} key @param {boolean} geometry @param {string} [ch] the channel of a call that brings words @param {boolean} [inWords] */
  const walk = (v, key, geometry, ch = '', inWords = false) => {
    if (typeof v === 'string') return inWords ? words(v) : text(v);
    if (typeof v === 'number') {
      if (geometry) return '<n>';
      return NUMBER_KEYS.test(key) ? `<${key}>` : v;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, key, geometry, ch, inWords));
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [
          text(k),
          walk(x, k, geometry || k === 'bounds', ch, inWords || (ch !== '' && k === 'dict')),
        ]),
      );
    return v;
  };
  const out = [];
  run.launches.forEach((l, i) => {
    out.push({ k: 'launch', index: i, code: l.code });
    // webContents ids → window names: a call or event of a page whose address was not known yet is named `wc:<id>`.
    const names = new Map(l.records.filter((r) => r.k === 'window').map((r) => [`wc:${r.id}`, r.name]));
    const sorted = [...l.records].filter((r) => r.k !== 'window').sort((a, b) => a.n - b.n);
    for (const r of sorted) {
      const { n: _n, ...rest } = r;
      if (typeof rest.win === 'string' && names.has(rest.win)) rest.win = names.get(rest.win);
      if (rest.k === 'log') {
        out.push({
          k: 'log',
          file: rest.file,
          lines: rest.lines
            // A stack trace is cut to its first line.
            .filter((line) => !/^\s+at /.test(line))
            .map((line) => text(logLine(namePaths(cx, line.replace(LOG_TIME, ''))))),
        });
        continue;
      }
      // A page's journal line (term:log) is a main.log line sent by the page: the same normalizations.
      if (rest.k === 'ipc' && rest.ch === 'term:log' && Array.isArray(rest.args) && typeof rest.args[0] === 'string')
        rest.args = [logLine(namePaths(cx, rest.args[0])), ...rest.args.slice(1)];
      if (rest.k === 'files') {
        const files = {};
        for (const [name, value] of Object.entries(rest.files)) {
          // An SQLite database (the History plugin's index): its bytes are SQLite's page layout, and its -wal and
          // -shm files come and go with SQLite's checkpoints. The database is kept by name only.
          if (/\.sqlite-(wal|shm|journal)$/.test(name)) continue;
          if (name.endsWith('.sqlite')) {
            files[text(name)] = '<sqlite>';
            continue;
          }
          // A git repository in a project (part 3 of S3): Git's own templates (hooks/*.sample, description,
          // info/exclude) are the installed Git's, left out; the index is a cache of the working tree's file times and
          // inodes; an object is kept by its name (its content hash), its bytes are zlib's of that Git.
          if (/(^|\/)\.git\/(hooks\/|description$|info\/exclude$)/.test(name)) continue;
          if (/(^|\/)\.git\/(worktrees\/[^/]+\/)?index$/.test(name)) {
            files[text(name)] = '<git index>';
            continue;
          }
          const obj = GIT_OBJECT.exec(name);
          if (obj) {
            const sha = cx.shas.get(obj[2] + obj[3]);
            files[sha ? text(name.replace(GIT_OBJECT, `$1.git/objects/${sha}`)) : text(name)] = '<git object>';
            continue;
          }
          // A reflog line's time (`<email> <unix seconds> +0000`): a restore point's commit time is main's clock.
          if (/(^|\/)\.git\/(worktrees\/[^/]+\/)?logs\//.test(name) && Array.isArray(value)) {
            files[text(name)] = value.map((l) => text(l).replace(/(> )\d{9,11}( [+-]\d{4}\t)/, '$1<time>$2'));
            continue;
          }
          // A project's window icon (main/project-window.js win:icon writes the page's raster here): its bytes are
          // the machine's rasterizer (the GPU or the software one), the same on one machine, not across machines.
          if (/(^|\/)icons\/[^/]+\.png$/.test(name)) {
            files[text(name)] = '<png>';
            continue;
          }
          // Window geometry (windows.json): the screen of the machine.
          files[text(name)] = walk(value, '', /(^|\/)windows\.json$/.test(name));
        }
        out.push({ k: 'files', root: text(rest.root), files });
        continue;
      }
      if (rest.k === 'ipc' && rest.ch === 'settings:version' && typeof rest.answer === 'string')
        rest.answer = '<version>';
      const done = walk(rest, '', false, bringsWords(rest) ? rest.ch : '');
      // The same raster as it leaves the page: kept as its size, which is the page's choice; the pixels are not. Set after
      // the walk: the size is a number written here, and a process of the run may have it.
      if (rest.k === 'ipc' && rest.ch === 'win:icon' && Array.isArray(rest.args) && typeof rest.args[0] === 'string') {
        const size = pngSize(rest.args[0]);
        if (size !== rest.args[0]) done.args[0] = size;
      }
      out.push(done);
    }
  });
  return out;
}

module.exports = { normalize, contextOf, TIME, WIN_PATH, NUMBER_KEYS };
