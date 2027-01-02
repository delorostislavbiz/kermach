// The small record: what the seven sessions make the program do, as sorted lines of plain text.
// session.cjs runs a session with `record: true`; this file turns its raw records into lines, one set for each launch, and
// compares two such sets. There are no steps, no order and no counts in them: a difference means that the program started,
// wrote or asked for something else. Everything here is a pure function, so test/unit/record-lines.test.mts holds the rules.
'use strict';

/** What record.cjs writes in the place of a .json file that does not parse. */
const BROKEN = '<broken JSON>';

// ---- names: folders, ids, secrets ----
const escRe = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A folder in a regular expression: either separator, also doubled as in JSON. @param {string} p */
const folderRe = (p) =>
  p
    .split(/[\\/]+/)
    .filter(Boolean)
    .map(escRe)
    .join('[\\\\/]+');
/** The name of a folder ends here: `<project1>-copies` and `<project1>.bak` are other folders. */
const END = '(?![\\p{L}\\p{N}_~$@#+()-])(?!\\.[\\p{L}\\p{N}_])';
/** The rest of a path inside a text, up to a space, a quote or another sign that ends it. */
const REST = '((?:[\\\\/]+[^\\\\/\\s"\'<>|*?:;,&]*)*)';
const slashes = (/** @type {string} */ s) => s.replace(/[\\/]+/g, '/');

/**
 * What the run calls its folders and secrets.
 * @param {any} run the result of session.cjs runSession; `secrets` are the keys a session types itself, `driver` is the tree of this file
 */
function namesOf(run) {
  /** @type {[string, string][]} */
  const folders = [];
  // Both spellings: on the GitHub runner the temporary folder has a short name (RUNNER~1), and a program may print the long one.
  const add = (/** @type {string} */ p, /** @type {string} */ name) => {
    if (p) for (const s of new Set([p, (run.long && run.long[p]) || p])) folders.push([s, name]);
  };
  run.projects.forEach((/** @type {string} */ p, /** @type {number} */ i) => add(p, `<project${i + 1}>`));
  add(run.dirs.data, '<data>');
  add(run.dirs.home, '<home>');
  add(run.dirs.tmp, '<tmp>');
  add(run.appRoot, '<app>');
  // Where record.cjs stands: the program starts itself with it, and with --app-root that is another tree.
  add(run.driver, '<app>');
  // The daemon may be built from another tree than the program: <tree>/dist/daemon-next.cjs.
  add(String(run.daemonFile || '').replace(/[\\/]+[^\\/]+[\\/]+[^\\/]+$/, ''), '<app>');
  add(run.exe, '<exe>');
  // The longest first: a project is inside <tmp>.
  folders.sort((a, b) => b[0].length - a[0].length);
  const any = folders.map(([p]) => `(${folderRe(p)})`).join('|');

  const secrets = new Set([run.daemonKey, ...(run.secrets || [])]);
  for (const l of run.launches)
    for (const r of l.records) {
      if (r.k === 'daemon' && r.dir === 'c2d' && r.msg) {
        secrets.add(r.msg.key);
        secrets.add(r.msg.env && r.msg.env.KERMACH_BROWSER_AUTH);
      }
      if (r.k === 'files' && r.files) secrets.add([r.files['browser-cli.key'] || ''].flat()[0]);
    }
  /** @type {[string, string][]} */
  const pipes = [
    [run.p1, '<daemon-pipe>'],
    [run.p2, '<pipe>'],
  ]
    .map(([p, name]) => /** @type {[string, string]} */ ([String(p || '').replace(/^.*[\\/]/, ''), String(name)]))
    .filter(([p]) => p)
    .sort((a, b) => b[0].length - a[0].length);
  return {
    names: folders.map(([, name]) => name),
    inText: new RegExp(`(?<![A-Za-z])(?:${any})${END}${REST}`, 'giu'),
    whole: new RegExp(`^(?:[\\\\/]+\\?[\\\\/]+)?(?:${any})(?=[\\\\/]|$)(.*)$`, 'isu'),
    secrets: [...secrets].filter((s) => typeof s === 'string' && s.length >= 8),
    pipes,
  };
}
/** @typedef {ReturnType<typeof namesOf>} Names */

const UUID = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
/**
 * An id is known by its form only. Sixteen signs are the name of a file about a folder (main/folder-trust.ts), made of its path.
 * The longest forms first: the end of a UUID looks like a project's id.
 */
const ID = new RegExp(
  `(?<![0-9A-Za-z_])(${UUID}|a-[0-9a-f]{8}|[0-9a-f]{40}|[0-9a-f]{16}|[0-9a-f]{12})(?![0-9A-Za-z_])`,
  'g',
);
/** @param {string} s @param {(id: string) => string} [nameId] */
const noIds = (s, nameId = () => '<id>') =>
  s
    .replace(ID, (id) => (/^[0-9a-f]{40}$/.test(id) ? '<sha>' : nameId(id)))
    // The day and the time in the name of a copy, `alpha-1127-1200`.
    .replace(/(?<=[\p{L}\p{N}_])-(?:0\d|1[0-2])[0-3]\d-[0-2]\d[0-5]\d(?!\d)/gu, '-<time>')
    // The number of a process or a moment, only in these places: a process may have any number, also 60.
    .replace(/(kermach-<id\d*>-)\d+(\.xml)/g, '$1<n>$2')
    .replace(/(\.del-)\d+/g, '$1<n>')
    .replace(/\.\d+(\.tmp)\b/g, '.<n>$1')
    // A folder of mkdtemp.
    .replace(/(<tmp>\/kermach-[a-z]+-)[0-9A-Za-z]{6}(?![0-9A-Za-z_-])/g, '$1<id>');

/** The name of a matched folder: the groups of a match, in the order of `names`. @param {Names} cx @param {any[]} groups */
const folderOf = (cx, groups) => cx.names[cx.names.findIndex((_n, i) => groups[i] !== undefined)];
/** The whole string is a path. @param {Names} cx @param {string} p @param {(id: string) => string} [nameId] */
function pathName(cx, p, nameId) {
  const m = cx.whole.exec(p);
  if (!m) return noIds(slashes(p), nameId);
  return noIds(folderOf(cx, m.slice(1)) + slashes(String(m[cx.names.length + 1])), nameId);
}
/** A text, with the folders, secrets and ids in it named. @param {Names} cx @param {string} s @param {(id: string) => string} [nameId] */
function clean(cx, s, nameId) {
  let out = String(s);
  for (const x of cx.secrets) out = out.split(x).join('<secret>');
  for (const [p, name] of cx.pipes) out = out.split(p).join(name);
  // One path and nothing else: a name with a space stays whole.
  if (/^[A-Za-z]:[\\/][^:;"<>|*?\r\n]*$/.test(out) && cx.whole.test(out)) return pathName(cx, out, nameId);
  out = out.replace(cx.inText, (_all, ...g) => folderOf(cx, g) + slashes(String(g[cx.names.length] || '')));
  return noIds(out, nameId);
}
/** The same in every string of a value, the keys too; the keys are sorted. @param {Names} cx @param {any} v @param {(id: string) => string} [nameId] @returns {any} */
function cleanAll(cx, v, nameId) {
  if (typeof v === 'string') return clean(cx, v, nameId);
  if (Array.isArray(v)) return v.map((x) => cleanAll(cx, x, nameId));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [clean(cx, k, nameId), cleanAll(cx, v[k], nameId)]),
  );
}
/** A value on one line; a path without quotes. @param {any} v */
const shown = (v) => (typeof v === 'string' && /^<[a-z]+\d*>[^\s"]*$/.test(v) ? v : JSON.stringify(v));
/** Arguments on one line; one with a space or a quote is in quotes. @param {string[]} args */
const argLine = (args) => args.map((a) => (/^[^\s"'\p{Cc}]+$/u.test(a) ? a : JSON.stringify(a))).join(' ');

// ---- programs ----
const POWERSHELL = /^(powershell|pwsh)(\.exe)?$/;
const PS = ['-NoProfile', '-NonInteractive', '-Command'];
/** The look at all processes: main/proc-table.ts PS_COMMAND, whole (the unit test compares them). */
const PS_COMMAND =
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$([DateTimeOffset]::new($_.CreationDate).ToUnixTimeMilliseconds())|$($_.CommandLine)" }';
/**
 * The only command lines that are left out, each as a whole. The clock and the load of the machine start them:
 *   - the PowerShell that main/agents.ts psRows asks which agent runs in a plain terminal;
 *   - the look at all processes, main/proc-table.ts;
 *   - taskkill of a thread that was stopped while its program worked, main/exec-worker.ts killTree. By main itself it is red.
 * @param {string} file @param {string[]} args @param {boolean} thread
 */
function leftOut(file, args, thread) {
  const same = (/** @type {string[]} */ want) => JSON.stringify(args) === JSON.stringify(want);
  if (file === 'powershell.exe') return same([...PS, '-']) || same([...PS, PS_COMMAND]);
  return thread && file === 'taskkill.exe' && /^\/T \/F \/PID \d+$/.test(args.join(' '));
}
/** A program outside the folders of the run by its last name: where Windows and Git are is the machine's. @param {Names} cx @param {string} file */
function programName(cx, file) {
  const p = pathName(cx, file);
  return /^([A-Za-z]:)?\//.test(p) ? p.replace(/^.*\//, '').toLowerCase() : p;
}
/** The script of -EncodedCommand of PowerShell, or a short form of it (UTF-16 in base64), as text. @param {string} file @param {string[]} args */
function decoded(file, args) {
  if (!POWERSHELL.test(file)) return args;
  const i = args.findIndex((a) => /^-(e|ec|en[a-z]*)$/i.test(a));
  if (i < 0 || args[i + 1] === undefined) return args;
  return args.with(i + 1, Buffer.from(String(args[i + 1]), 'base64').toString('utf16le'));
}

/**
 * The git that runs on a timer: the whole arguments after git's own first options. Whether a timer fired before the launch
 * ended is the clock's, so such a line of the record may be missing in a run. A new one is red like any other.
 */
const TIMERS = [
  'status --porcelain=v1 -z -b -uall', // plugins/git/status.js, asked by plugins/git/window.js
  'rev-parse --show-prefix --show-toplevel', // the same
  'rev-parse --show-toplevel', // the same, when git did not answer (readFail)
  'worktree list --porcelain', // main/worktree.ts copies, asked every second by main/projects-window.ts
  'rev-list --count HEAD\\.\\.kermach/\\S+', // the same
  'status --porcelain', // the same
];
const WORD = '(?:"(?:[^"\\\\]|\\\\.)*"|\\S+)';
const TIMER = new RegExp(
  `^program git(?:\\.exe)? (?:(?:-c ${WORD}|-C ${WORD}|--no-optional-locks) )*(?:${TIMERS.join('|')})(?: \\| in .*)?$`,
);
const isTimer = (/** @type {string} */ line) => TIMER.test(line);

/** The kinds of starts that record.cjs sees. */
const STARTS = /^(spawn|spawnSync|execFile|execFileSync|exec|execSync|fork|utilityProcess\.fork)$/;
/** The line of an act outside the program, or '' when it is not read. @param {Names} cx @param {any} r */
function actLine(cx, r) {
  const what = String(r.what);
  // A thread of the program is not an act outside it.
  if (what === 'worker') return '';
  const file = r.file === undefined ? '' : programName(cx, String(r.file));
  if (STARTS.test(what)) {
    const args = (r.args || []).map(String);
    if (leftOut(file, args, !!r.thread)) return '';
    const words = argLine(decoded(file, args).map((a) => clean(cx, a))).replace(/(\/PID )\d+/g, '$1<n>');
    return `program ${file}${words && ` ${words}`}${r.cwd ? ` | in ${pathName(cx, String(r.cwd))}` : ''}`;
  }
  // What PowerShell gets on stdin is not read: its command line is the rule.
  if (what === 'stdin') return POWERSHELL.test(file) ? '' : `stdin ${file} ${shown(clean(cx, r.text))}`;
  if (/^(http|fetch|net\.request|net\.fetch)$/.test(what))
    return `network ${clean(cx, String(r.url).replace(/[?#].*$/s, ''))}`;
  if (/^(shell|app)\./.test(what)) return `${what} ${JSON.stringify(cleanAll(cx, r.args || []))}`;
  // Their texts are words.
  if (/^(dialog|clipboard)\.|^(notification|flashFrame)$/.test(what)) return what;
  const { k: _k, n: _n, what: _w, thread: _t, double: _d, ...rest } = r;
  return `${what} ${JSON.stringify(cleanAll(cx, rest))}`;
}

// ---- files ----
/** A moment of a write, and what Chromium, the journals and the watch of a slow machine write. */
const NOT_READ = /\.tmp$|\.(sqlite|db)-(wal|shm|journal)$|^<data>\/(chromium|logs)\/|^<data>\/diag\/hang-[^/]+$/;
const unreadable = (/** @type {any} */ v) => typeof v === 'string' && v.startsWith('<unreadable');
/** One line for each key of a JSON value. @param {Names} cx @param {any} v @param {string} at @returns {string[]} */
function keysOf(cx, v, at = '') {
  if (Array.isArray(v)) return v.flatMap((x) => keysOf(cx, x, `${at}[]`));
  if (!v || typeof v !== 'object') return [];
  return Object.entries(v).flatMap(([k, x]) => {
    const key = clean(cx, k);
    const here = /^[\w$<>-]+$/.test(key) ? `${at}.${key}` : `${at}[${JSON.stringify(key)}]`;
    return [here, ...keysOf(cx, x, here)];
  });
}
/** The lists of the person whose length is told: a tab or a project that stands twice, or is gone, has the same keys. */
const COUNTED = /^<data>\/(?:projects\.json \.projects|tabs\/[^/]+\.json \.tabs)$/;
/** @param {string} file @param {string} key as keysOf names it @param {any} v the whole file */
const countOf = (file, key, v) =>
  COUNTED.test(`${file} ${key}`) && Array.isArray(v[key.slice(1)]) ? ` (${v[key.slice(1)].length})` : '';
/**
 * The files at the exit of a launch, and those an earlier look of it saw that are gone.
 * @param {Names} cx @param {any[]} records
 */
function fileLines(cx, records) {
  /** @type {Map<string, Record<string, any>[]>} the looks at each folder, in their order */
  const looks = new Map();
  for (const r of records)
    if (r.k === 'files') {
      const root = pathName(cx, String(r.root));
      looks.set(root, [...(looks.get(root) || []), r.files || {}]);
    }
  const out = [];
  for (const [root, all] of looks) {
    const last = all.at(-1) || {};
    if (root === '<tmp>') {
      for (const name of Object.keys(last)) out.push(`left ${noIds(`<tmp>/${name.replace(/\/.*$/s, '')}`)}`);
      continue;
    }
    /** What is inside a repository is git's own. @param {string} name */
    const named = (name) => {
      const s = noIds(`${root}/${slashes(name)}`).replace(/(\/\.git\/).*$/s, '$1');
      return NOT_READ.test(s) ? '' : s;
    };
    const here = new Set();
    for (const [name, value] of Object.entries(last)) {
      const s = named(name);
      if (!s) continue;
      here.add(s);
      // A file that could not be read at the exit is as the look before saw it.
      const v = unreadable(value) ? all.findLast((f) => f[name] !== undefined && !unreadable(f[name]))?.[name] : value;
      if (s.endsWith('/.git/')) out.push(`file ${s}`);
      else if (!/\.json$/i.test(name))
        out.push(`file ${s}${Array.isArray(v) && v.length === 1 && v[0] === '' ? ' (empty)' : ''}`);
      else if (v === undefined) out.push(`file ${s} (unreadable)`);
      else if (v === BROKEN) out.push(`file ${s} (broken JSON)`);
      else out.push(`file ${s}`, ...keysOf(cx, v).map((k) => `file ${s} ${k}${countOf(s, k, v)}`));
    }
    for (const name of new Set(all.flatMap((f) => Object.keys(f)))) {
      const s = named(name);
      if (s && !here.has(s)) out.push(`gone ${s}`);
    }
    if (root === '<data>') out.push(...taskLines(cx, last['fake-schtasks/calls.jsonl'] || []));
  }
  return out;
}
/** What the fake schtasks of the session `schedule` got: its arguments and the whole task. @param {Names} cx @param {string[]} calls */
const taskLines = (cx, calls) =>
  calls.filter(Boolean).map((line) => {
    const { args, xml } = JSON.parse(line);
    const words = argLine(args.map((/** @type {string} */ a) => clean(cx, a)));
    // The line breaks between the tags go; one inside a text would stay visible.
    const task = xml && clean(cx, xml.trim().replace(/\r?\n\s*(?=<)/g, '')).replace(/\r?\n/g, '\\n');
    return `task ${words}${task ? ` ${task}` : ''}`;
  });
/**
 * A file the program wrote outside its data folder and the projects, or ''. The path is named first: the home of a run is itself
 * inside a system folder called kermach-…, and only kermach-* of this run is the program's own.
 * @param {Names} cx @param {any} r
 */
function writeLine(cx, r) {
  const p = pathName(cx, String(r.path));
  return /^<(data|project\d+)>(\/|$)|^<tmp>\/kermach-/.test(p) ? '' : `file ${p}`;
}

// ---- the daemon ----
/** One line for each variable. @param {Names} cx @param {string} at @param {any} env @param {(id: string) => string} nameId */
const envLines = (cx, at, env, nameId) =>
  Object.entries(env || {}).map(([k, v]) => {
    if (k === 'KERMACH_AGENT_HINT') return `${at}.${k}`; // words
    if (k === 'KERMACH_BROWSER_AUTH') return `${at}.${k}=<secret>`;
    // Main adds the first folder (plugins/browser/cli.js envFor); the others are the machine's.
    const value = /^path$/i.test(k) ? String(v).split(';')[0] : v;
    return `${at}.${k}=${shown(cleanAll(cx, value, nameId))}`;
  });
/**
 * Every command of the program to the daemon, one line for each value.
 * @param {Names} cx @param {any[]} records @param {Map<string, string>} titles the title of each tab by its number, for all launches
 */
function daemonLines(cx, records, titles) {
  const out = [];
  /** @type {Map<string, string>} */
  const created = new Map();
  /** @type {Map<string, string>} */
  const typed = new Map();
  const tab = (/** @type {string} */ sid) => JSON.stringify(titles.get(sid) ?? '?');
  for (const r of records) {
    if (r.k !== 'daemon') continue;
    const m = r.msg || {};
    const call = `${r.conn} ${m.id}`;
    if (r.dir !== 'c2d') {
      const sid = m.session ? m.session.sid : m.sid;
      if (sid && created.has(call)) titles.set(sid, String(created.get(call)));
      if (m.id !== undefined) created.delete(call);
      continue;
    }
    // The size of a terminal is the screen's and the font's.
    if (m.cmd === 'resize') continue;
    if (m.cmd === 'write') {
      // The terminal itself answers with data that begins with ESC; a paste begins with ESC too, and is typed.
      const data = String(m.data);
      if (!data.startsWith('\x1b') || data.startsWith('\x1b[200~')) typed.set(m.sid, (typed.get(m.sid) || '') + data);
      continue;
    }
    // Inside one command the ids have numbers: two places with one id differ from two places with two.
    /** @type {string[]} */
    const ids = [];
    const nameId = (/** @type {string} */ id) => {
      if (!ids.includes(id)) ids.push(id);
      return `<id${ids.indexOf(id) + 1}>`;
    };
    const { id: _id, cmd, sid, cols: _c, rows: _r, ...rest } = m;
    let head = `daemon ${cmd}${sid === undefined ? '' : ` ${tab(sid)}`}`;
    if (cmd === 'create') {
      const title = clean(cx, String(m.title));
      created.set(call, title);
      head += ` ${JSON.stringify(title)}`;
      delete rest.title;
    }
    if (cmd === 'hello') {
      rest.key = '<secret>';
      rest.name = String(rest.name).replace(/^main \d+$/, 'main <n>');
    }
    const lines = Object.keys(rest)
      .sort()
      .flatMap((k) => {
        const v = rest[k];
        if (k === 'env') return envLines(cx, k, v, nameId);
        if ((k !== 'meta' && k !== 'wake') || !v || typeof v !== 'object') return `${k}=${value(cx, k, v, nameId)}`;
        return Object.keys(v)
          .sort()
          .flatMap((i) =>
            i === 'env' ? envLines(cx, 'wake.env', v[i], nameId) : `${k}.${i}=${value(cx, i, v[i], nameId)}`,
          );
      });
    out.push(...(lines.length ? lines.map((l) => `${head} ${l}`) : [head]));
  }
  for (const [sid, data] of typed) out.push(`daemon write ${tab(sid)} ${JSON.stringify(clean(cx, data))}`);
  return out;
}
/** @param {Names} cx @param {string} k @param {any} v @param {(id: string) => string} nameId */
const value = (cx, k, v, nameId) => shown(k === 'file' ? programName(cx, String(v)) : cleanAll(cx, v, nameId));

// ---- a run ----
/** The order of the codes of the letters, the same on every machine. @param {Iterable<string>} lines */
const sorted = (lines) => [...new Set(lines)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
/**
 * @typedef {{ lines: string[], ok: boolean, step: string, why: string }} Launch `ok`: the launch ended as it should; else `step`
 *   is the one it ended at, and `why` the reason
 */
/** The lines of a run, for each launch. @param {any} run the result of session.cjs runSession @returns {Launch[]} */
function linesOf(run) {
  const cx = namesOf(run);
  /** @type {Map<string, string>} */
  const titles = new Map();
  return run.launches.map((/** @type {{ code: number | null, records: any[] }} */ l) => {
    const lines = [
      ...l.records.filter((r) => r.k === 'edge').map((r) => actLine(cx, r)),
      ...l.records.filter((r) => r.k === 'write').map((r) => writeLine(cx, r)),
      ...fileLines(cx, l.records),
      ...daemonLines(cx, l.records, titles),
    ];
    const steps = l.records.filter((r) => r.k === 'step');
    const errors = l.records
      .filter((r) => r.k === 'error')
      .map((r) => clean(cx, String(r.message)).replace(/\s+/g, ' '));
    if (l.code !== 0) errors.push(`exit code ${l.code}`);
    // Without the look at the exit the files of an earlier step would be compared.
    else if (l.records.findLastIndex((r) => r.k === 'files') < l.records.findLastIndex((r) => r.k === 'step'))
      errors.push('no look at the files at the exit');
    return {
      lines: sorted(lines.filter(Boolean)),
      ok: !errors.length,
      step: steps.length ? String(steps.at(-1).name) : '(none)',
      why: errors.join('; '),
    };
  });
}

// ---- the record ----
/** The file of a record. @param {string[][]} launches */
const format = (launches) =>
  launches
    .map((lines, i) =>
      [`== launch ${i} ==`, ...sorted(lines).map((l) => `${isTimer(l) ? '~' : ' '} ${l}`), ''].join('\n'),
    )
    .join('');
/** Throws on a file that `format` does not write, so a mark `~` put by hand excuses nothing. @param {string} text @returns {string[][]} */
function parse(text) {
  /** @type {string[][]} */
  const launches = [];
  for (const row of text.replace(/\r\n/g, '\n').split('\n').filter(Boolean)) {
    if (row === `== launch ${launches.length} ==`) launches.push([]);
    else launches.at(-1)?.push(row.slice(2));
  }
  if (format(launches) !== text.replace(/\r\n/g, '\n'))
    throw new Error('the record was changed by hand: write it again with --write');
  return launches;
}
/**
 * The record from several runs: every line of a timer that one of them had, and the lines that all of them had. `unstable` are the
 * others: they would make a later run red, so nothing is written.
 * @param {Launch[][]} runs
 */
function merge(runs) {
  const count = Math.max(0, ...runs.map((r) => r.length));
  /** @type {{ launch: number, line: string, times: number }[]} */
  const unstable = [];
  const launches = Array.from({ length: count }, (_x, launch) => {
    const sets = runs.map((r) => new Set(r[launch]?.lines));
    return sorted(sets.flatMap((s) => [...s])).filter((line) => {
      const times = sets.filter((s) => s.has(line)).length;
      if (times === runs.length || isTimer(line)) return true;
      unstable.push({ launch, line, times });
      return false;
    });
  });
  return { launches, unstable };
}
/**
 * What to print: nothing when the run is as the record says. A launch that did not end as it should is always red, and only its new
 * lines are told: the missing ones say nothing of the cause.
 * @param {string} name the session @param {string[][]} record @param {Launch[]} run @param {boolean} [all] the lines of timers too
 * @returns {string[]}
 */
function report(name, record, run, all = false) {
  const out = [];
  for (let i = 0; i < Math.max(record.length, run.length); i++) {
    const now = run[i];
    // After a launch that failed the next ones do not start.
    if (!now && run.some((l) => !l.ok)) break;
    if (!now) out.push(`${name}: launch ${i} did not start`);
    else if (!now.ok) out.push(`${name}: ended at step ${now.step}, launch ${i} (${now.why})`);
    const was = new Set(record[i]);
    const has = new Set(now?.lines);
    const lines = [
      ...(!now || now.ok ? sorted(was).filter((l) => !has.has(l) && (all || !isTimer(l))) : []).map((l) => `  - ${l}`),
      ...sorted(has)
        .filter((l) => !was.has(l))
        .map((l) => `  + ${l}`),
    ];
    if (lines.length) out.push(`${name}, launch ${i}`, ...lines);
  }
  return out;
}

// ---- the wrap of fs ----
/**
 * Tells each path that is written through the module `fs`, once. record.cjs runs it in main before the program loads, and its text
 * in each thread, so it uses nothing from outside. A write that fails is told too.
 * @param {any} fs the module @param {(path: string) => void} tell
 */
function installWrites(fs, tell) {
  const path = require('path');
  const url = require('url');
  const seen = new Set();
  const note = (/** @type {any} */ p) => {
    // A number is a file that was opened before, and the opening was told.
    if (typeof p !== 'string' && !(p instanceof URL) && !(p instanceof Uint8Array)) return;
    const full = path.resolve(
      p instanceof URL ? url.fileURLToPath(p) : typeof p === 'string' ? p : Buffer.from(p).toString(),
    );
    if (seen.has(full)) return;
    seen.add(full);
    tell(full);
  };
  /** 'r' and 'rs' only read; as a number, the two low bits are the writing. @param {any} f */
  const writing = (f) => (typeof f === 'number' ? (f & 3) !== 0 : typeof f === 'string' && !/^(r|rs|sr)$/.test(f));
  const wrap = (/** @type {any} */ o, /** @type {string} */ name, /** @type {(a: any[]) => any} */ target) => {
    const orig = o[name];
    if (typeof orig !== 'function') return;
    o[name] = function (/** @type {any[]} */ ...a) {
      try {
        note(target(a));
      } catch {
        // the call itself says what is wrong with its arguments
      }
      return orig.apply(this, a);
    };
  };
  for (const [o, end] of [
    [fs, 'Sync'],
    [fs, ''],
    [fs.promises, ''],
  ]) {
    for (const name of ['writeFile', 'appendFile']) wrap(o, name + end, (a) => a[0]);
    for (const name of ['rename', 'copyFile', 'cp', 'link', 'symlink']) wrap(o, name + end, (a) => a[1]);
    wrap(o, `open${end}`, (a) => (writing(a[1]) ? a[0] : undefined));
  }
  wrap(fs, 'createWriteStream', (a) => a[0]);
}

module.exports = { BROKEN, PS_COMMAND, linesOf, isTimer, format, parse, merge, report, installWrites };
