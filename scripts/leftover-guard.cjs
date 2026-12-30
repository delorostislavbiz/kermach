// Leftover guard (plan 03 §4): after the tests no process started by them may be alive — a daemon, Electron, a shell,
// a fake agent. It only reports: it never kills, and it never picks a process by its name alone, because a developer
// machine runs the real app under the same names.
//   node scripts/leftover-guard.cjs before <file>   — remember the processes that exist now
//   node scripts/leftover-guard.cjs after <file>    — exit 1 when a process that is not in the list belongs to this tree,
//                                                     or when a folder of the golden scenarios (kermach-golden-*) that
//                                                     was not there before stays in the temp dir
// The temp dir here is the one of the machine; the folder that a run has there for itself (test/own-temp.cjs) is looked into.
// "Belongs": its program file or its command line points into this repository or into a test folder in the temp dir
// (kermach-golden-, kermach-smoke-, kermach-ported-, kermach-theme-moved-, kermach-measure-, kermach-transcript-).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const { RUN } = require('../test/own-temp.cjs');

const ROOT = path.join(__dirname, '..');
const TEMP_MARKS = [
  'kermach-golden-',
  'kermach-smoke-',
  'kermach-ported-',
  'kermach-theme-moved-',
  'kermach-measure-',
  'kermach-transcript-',
];

/** Every process: pid, parent, name, program file, command line. */
function list() {
  if (process.platform !== 'win32') {
    return execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' })
      .split('\n')
      .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3].split(' ')[0], exe: '', cmd: m[3] }));
  }
  // One line per process; the texts go as base64 of UTF-8: a command line may hold any character and the console
  // encoding of the machine is not known.
  const q =
    'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|" + ' +
    '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($_.Name)`t$($_.ExecutablePath)`t$($_.CommandLine)")) }';
  const raw = execFileSync('powershell', ['-NoProfile', '-Command', q], {
    encoding: 'latin1',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  return raw
    .split(/\r?\n/)
    .map((l) => /^(\d+)\|(\d+)\|([A-Za-z0-9+/=]*)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => {
      const [name = '', exe = '', ...cmd] = Buffer.from(m[3], 'base64').toString('utf8').split('\t');
      return { pid: Number(m[1]), ppid: Number(m[2]), name, exe, cmd: cmd.join('\t') };
    });
}

/**
 * Processes that are new since `before` and belong to this tree. Pure: the lists come from the caller.
 * @param {{pid:number,ppid:number,name:string,exe:string,cmd:string}[]} now
 * @param {number[]} before @param {{root:string,temp:string,self:number,own?:string[]}} o
 *   own: the run folders of a transcripts run (KERMACH_LEFTOVER_OWN, set by test/transcripts/session.cjs). Given, a
 *   kermach-transcript- process counts only when it is in one of them or descends from a process of this tree, so a
 *   live run of another worktree on the same machine is not this run's leftover. Not given (the CI steps, which have
 *   the runner to themselves): every kermach-transcript- process counts, as before.
 */
function leftovers(now, before, o) {
  const known = new Set(before);
  const byPid = new Map(now.map((p) => [p.pid, p]));
  // The guard itself and the shells that started it are not leftovers.
  const mine = new Set();
  for (let p = byPid.get(o.self), n = 0; p && n < 64; p = byPid.get(p.ppid), n++) mine.add(p.pid);
  const norm = (s) => s.replace(/\\/g, '/').toLowerCase();
  const root = norm(o.root);
  const temp = norm(o.temp);
  const own = o.own && o.own.length ? o.own.map((d) => norm(d).replace(/\/+$/, '')) : null;
  const textOf = (p) => norm(`${p.exe} ${p.cmd}`);
  const ofTree = (p) => textOf(p).includes(root);
  /** A process of this tree up its parent chain (not the guard's own chain). */
  const underTree = (p) => {
    for (let q = byPid.get(p.ppid), n = 0; q && n < 64; q = byPid.get(q.ppid), n++) {
      if (mine.has(q.pid)) return false;
      if (ofTree(q)) return true;
    }
    return false;
  };
  const marks = own ? TEMP_MARKS.filter((m) => m !== 'kermach-transcript-') : TEMP_MARKS;
  /** What a text names in the temp dir, without the folder of a run before it. */
  const inTemp = (text) =>
    text
      .split(`${temp}/`)
      .slice(1)
      .map((s) => (RUN.test(s.split('/')[0]) ? s.slice(s.indexOf('/') + 1) : s));
  return now.filter((p) => {
    if (known.has(p.pid) || mine.has(p.pid)) return false;
    const text = textOf(p);
    if (text.includes(root) || inTemp(text).some((f) => marks.some((m) => f.startsWith(m)))) return true;
    if (!own) return false;
    return own.some((d) => text.includes(`${d}/`) || text.includes(`${d}"`) || text.endsWith(d)) || underTree(p);
  });
}

/** The run folders a transcripts run names as its own (KERMACH_LEFTOVER_OWN, path.delimiter between). */
function ownFolders(env = process.env) {
  return String(env.KERMACH_LEFTOVER_OWN || '')
    .split(path.delimiter)
    .filter(Boolean);
}

/** The folders of the golden scenarios in the temp dir (docs/answers-03-r26.md §6): a run must not leave one. */
function goldenFolders(temp) {
  const list = (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  };
  const golden = (n) => n.startsWith('kermach-golden-');
  // The folder of a run that could not be removed, or was killed, may still have one.
  return list(temp).flatMap((n) =>
    RUN.test(n)
      ? list(path.join(temp, n))
          .filter(golden)
          .map((g) => `${n}/${g}`)
      : [n].filter(golden),
  );
}
/** Pure: the folders that are there now and were not before. */
function newFolders(now, before) {
  const known = new Set(before);
  return now.filter((n) => !known.has(n));
}

module.exports = { leftovers, goldenFolders, newFolders, ownFolders, TEMP_MARKS };

if (require.main === module) {
  const [mode, file] = process.argv.slice(2);
  if ((mode !== 'before' && mode !== 'after') || !file) {
    console.error('usage: node scripts/leftover-guard.cjs before|after <file>');
    process.exit(2);
  }
  const now = list();
  if (mode === 'before') {
    const folders = goldenFolders(os.tmpdir());
    fs.writeFileSync(file, JSON.stringify({ pids: now.map((p) => p.pid), folders }));
    console.log(`leftover-guard: ${now.length} processes, ${folders.length} kermach-golden-* folders remembered`);
    process.exit(0);
  }
  const remembered = JSON.parse(fs.readFileSync(file, 'utf8'));
  const before = remembered.pids;
  const o = { root: ROOT, temp: os.tmpdir(), self: process.pid, own: ownFolders() };
  let left = leftovers(now, before, o);
  // A daemon that was asked to stop kills its process trees first and exits half a second later: a process that is
  // on its way out is not a leftover. Two more looks, 4 s apart; reported is what is alive in all three.
  for (let i = 0; i < 2 && left.length; i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4000);
    const still = new Set(leftovers(list(), before, o).map((p) => p.pid));
    left = left.filter((p) => still.has(p.pid));
  }
  const foldersNow = goldenFolders(os.tmpdir());
  const stayed = newFolders(foldersNow, remembered.folders);
  console.log(
    `leftover-guard: kermach-golden-* folders — ${remembered.folders.length} before, ${foldersNow.length} after, ${stayed.length} new`,
  );
  if (stayed.length) {
    console.error(`leftover-guard: ${stayed.length} folder(s) of the golden scenarios stayed in ${os.tmpdir()}:`);
    for (const n of stayed.slice(0, 20)) console.error(`  ${n}`);
  }
  if (!left.length) {
    console.log('leftover-guard: ok — no process of the tests is alive');
    process.exit(stayed.length ? 1 : 0);
  }
  console.error(`leftover-guard: ${left.length} process(es) of the tests are still alive:`);
  for (const p of left) console.error(`  pid ${p.pid} (parent ${p.ppid}) ${p.name}  ${p.cmd.slice(0, 220)}`);
  process.exit(1);
}
