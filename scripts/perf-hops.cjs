// The echo of a keystroke split by hop (docs/answers-03-r26.md §2, docs/answers-03-r27.md §1; report §27.4, §28):
// where the time goes between the client sending a key and the client reading its echo, in the next daemon and in
// legacy, while three tabs pour output into a window. The choice of the scheduler of the daemon (ADR 0003) rests on
// this split.
//
//   node scripts/perf-hops.cjs [commit] [rounds]        (commit: HEAD; rounds: 40 keystrokes a side)
//
// The marks are put into a copy of the code, never into the working tree: the commit is checked out into a worktree
// in the temp dir, as scripts/perf-side.cjs does, the marks are applied there, the next daemon is packed there and
// legacy is run from there. The worktree is removed at the end; the link to node_modules is removed first.
// The run is test/golden/scenarios/hops.test.mts (GOLDEN_HOPS=1). GOLDEN_RUNTIME=node|electron (electron by default).
// KERMACH_PERF_STOP=<file>: when that file exists nothing is built or run (a load flag).
//
// The hops: t0 the client sends the key; k1 the daemon read the line from the socket; k2 the dispatcher took it (next
// only); k3 pty.write; e1 onData of the pty with the echo; e2 the dispatcher took the output (next only); e3
// sock.write of the frame with the echo; e4 the client read it. The key is «~»: the pouring tabs do not print it.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();
// The shared guard (docs/answers-03-r30.md §2): the scenario gets an environment that aims at no daemon; its own
// folder and pipe are set and checked by test/golden/harness.ts.
const guard = require('../test/guard.cjs');

const ROOT = path.resolve(__dirname, '..');
const commit = process.argv[2] || 'HEAD';
const rounds = Number(process.argv[3] || 40);
if (!(rounds > 0)) {
  console.error('usage: node scripts/perf-hops.cjs [commit] [rounds]');
  process.exit(2);
}
if (process.env.KERMACH_PERF_STOP && fs.existsSync(process.env.KERMACH_PERF_STOP)) {
  console.error(`perf-hops: ${process.env.KERMACH_PERF_STOP} exists — nothing is run`);
  process.exit(3);
}
const run = (cmd, args, cwd, env) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true, env: env || process.env });
  if (r.status !== 0)
    throw new Error(
      `${cmd} ${args.join(' ')}: ${(r.stderr || r.stdout || r.error || '').toString().trim().slice(-600)}`,
    );
  return r.stdout.trim();
};

// --- the marks ---------------------------------------------------------------------------------------------------
const INIT =
  '(globalThis as any).__hop = (() => {\n' +
  "  const hfs = process.getBuiltinModule('fs');\n" +
  '  const file = process.env.KERMACH_HOP_FILE;\n' +
  '  let turns = 0;\n' +
  '  const tick = (): void => {\n    turns++;\n    setImmediate(tick);\n  };\n' +
  '  if (file) tick();\n' +
  '  let cur: any = null;\n' +
  '  return (name: string, has: unknown, extra?: number): void => {\n' +
  '    if (!file || !has) return;\n' +
  "    if (name === 'k1') cur = {};\n" +
  '    if (!cur || cur[name]) return;\n' +
  '    cur[name] = [performance.timeOrigin + performance.now(), turns, extra ?? 0];\n' +
  "    if (name === 'e3') {\n      hfs.appendFileSync(file, JSON.stringify(cur) + '\\n');\n      cur = null;\n    }\n" +
  '  };\n})();\n';
const INIT_JS = INIT.replace(/\(globalThis as any\)/g, 'globalThis')
  .replace(/: void =>/g, ' =>')
  .replace('let cur: any = null', 'let cur = null')
  .replace('(name: string, has: unknown, extra?: number)', '(name, has, extra)');
const H = '(globalThis as any).__hop';

const NEXT = [
  ['daemon/next/main.ts', 'const log: LogFn = openLog(LOG_FILE);\n', 'const log: LogFn = openLog(LOG_FILE);\n' + INIT],
  [
    'daemon/next/infra/PipeServer.ts',
    "          sock.on('data', o.lineReader(on.line));\n",
    "          sock.on(\n            'data',\n            o.lineReader((m: any) => {\n              " +
      H +
      "?.('k1', m && m.cmd === 'write' && m.data === '~');\n              on.line(m);\n            }),\n          );\n",
  ],
  [
    'daemon/next/infra/PipeServer.ts',
    '              if (!sock.destroyed) sock.write(o.frame(msg));\n',
    '              if (!sock.destroyed) {\n                const m = msg as any;\n                ' +
      H +
      "?.('e3', m.ev === 'data' && String(m.data).includes('~'), sock.writableLength);\n                sock.write(o.frame(msg));\n              }\n",
  ],
  [
    'daemon/next/Daemon.ts',
    '      return apply(sig);\n',
    '      const g = sig as any;\n      ' +
      H +
      "?.('k2', g._tag === 'Line' && g.msg && g.msg.cmd === 'write' && g.msg.data === '~');\n      " +
      H +
      "?.('e2', g._tag === 'Tab' && g.sig._tag === 'PtyOutput' && String(g.sig.data).includes('~'));\n      return apply(sig);\n",
  ],
  [
    'daemon/next/domain/TabShell.ts',
    "      p.onData((data: string) => d.post({ _tag: 'PtyOutput', gen, data }));\n",
    '      p.onData((data: string) => {\n        ' +
      H +
      "?.('e1', data.includes('~'));\n        d.post({ _tag: 'PtyOutput', gen, data });\n      });\n",
  ],
  [
    'daemon/next/domain/TabShell.ts',
    '    write: (data) => proc().write(data),\n',
    '    write: (data) => {\n      ' + H + "?.('k3', data === '~');\n      proc().write(data);\n    },\n",
  ],
];
const LEGACY = [
  [
    "sock.on('data', lineReader((msg) => {",
    "sock.on('data', lineReader((msg) => { globalThis.__hop('k1', msg && msg.cmd === 'write' && msg.data === '~');",
  ],
  ['    this.pty.write(d);\n', "    globalThis.__hop('k3', d === '~');\n    this.pty.write(d);\n"],
  [
    '    this.outAt = Date.now();\n    this.term.write(d);\n',
    "    globalThis.__hop('e1', d.includes('~'));\n    this.outAt = Date.now();\n    this.term.write(d);\n",
  ],
  [
    '    if (!this.sock.destroyed) this.sock.write(frame(msg));\n',
    "    if (!this.sock.destroyed) { globalThis.__hop('e3', msg.ev === 'data' && String(msg.data).includes('~'), this.sock.writableLength); this.sock.write(frame(msg)); }\n",
  ],
];

const put = (file, pairs) => {
  let s = fs.readFileSync(file, 'utf8');
  for (const [from, to] of pairs) {
    if (s.split(from).length !== 2)
      throw new Error(`the marks do not fit ${path.basename(file)} of this commit: ${from.trim().slice(0, 60)}`);
    s = s.replace(from, () => to);
  }
  return s;
};

// --- the sides ---------------------------------------------------------------------------------------------------
const sha = run('git', ['rev-parse', '--short', `${commit}^{commit}`], ROOT);
const outDir = path.join(ROOT, 'node_modules', '.kermach-perf', 'hops');
fs.mkdirSync(outDir, { recursive: true });
const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-perf-hops-'));
const link = path.join(tree, 'node_modules');
const vp = path.join(ROOT, 'node_modules', 'vite-plus', 'bin', 'vp');
const results = [];
let failed = null;
run('git', ['worktree', 'add', '--detach', '--force', tree, sha], ROOT);
try {
  fs.symlinkSync(path.join(ROOT, 'node_modules'), link, 'junction');
  const byFile = new Map();
  for (const [f, from, to] of NEXT) byFile.set(f, [...(byFile.get(f) || []), [from, to]]);
  for (const [f, pairs] of byFile) fs.writeFileSync(path.join(tree, f), put(path.join(tree, f), pairs));
  // Since the cutover (docs/adr/0005) the legacy daemon is the frozen copy; a commit before it has the file in daemon/.
  const frozen = path.join(tree, 'test', 'fixtures', 'legacy-daemon', 'daemon');
  const legacyDir = fs.existsSync(frozen) ? frozen : path.join(tree, 'daemon');
  const legacy = path.join(legacyDir, 'daemon.hop.js');
  fs.writeFileSync(legacy, INIT_JS + put(path.join(legacyDir, 'daemon.js'), LEGACY));
  run(process.execPath, [vp, 'pack'], tree);
  const next = path.join(outDir, 'next.cjs');
  fs.copyFileSync(path.join(tree, 'dist', 'daemon-next.cjs'), next);
  // D-012: the bundle reads the package.json one level above its own folder, from the disk, and a missing one is
  // «упал: cannot read package.json» (this script failed so from 07.12 until 12.12). The one of the commit is put there.
  fs.copyFileSync(path.join(tree, 'package.json'), path.join(outDir, '..', 'package.json'));

  for (const [name, file] of [
    ['legacy', legacy],
    ['next', next],
  ]) {
    const daemonMarks = path.join(outDir, `${name}.daemon.jsonl`);
    const clientMarks = path.join(outDir, `${name}.client.jsonl`);
    fs.rmSync(daemonMarks, { force: true });
    fs.rmSync(clientMarks, { force: true });
    run(process.execPath, [vp, 'test', 'run', 'test/golden/scenarios/hops.test.mts', '--maxWorkers=1'], ROOT, {
      ...guard.scrub(process.env),
      GOLDEN_HOPS: '1',
      GOLDEN_HOPS_ROUNDS: String(rounds),
      GOLDEN_HOPS_DAEMON: daemonMarks,
      GOLDEN_HOPS_CLIENT: clientMarks,
      GOLDEN_IMPL: 'next',
      GOLDEN_DAEMON_FILE: file,
      GOLDEN_RUNTIME: process.env.GOLDEN_RUNTIME || 'electron',
    });
    results.push([name, daemonMarks, clientMarks]);
  }
} catch (e) {
  failed = e;
}
// The link first, and only the link: `unlinkSync` and `rmdirSync` do not follow a junction.
try {
  fs.rmdirSync(link);
} catch {
  try {
    fs.unlinkSync(link);
  } catch {
    // looked at below
  }
}
if (fs.existsSync(link)) {
  console.error(`perf-hops: the link ${link} could not be removed; the worktree ${tree} goes with the temporary`);
  console.error(
    'folder of this run, now or in the next one, and the link only as a link. Then run `git worktree prune`.',
  );
  process.exit(1);
}
run('git', ['worktree', 'remove', '--force', tree], ROOT);
if (failed) {
  console.error(`perf-hops: ${failed.message}`);
  process.exit(1);
}

// --- the table ---------------------------------------------------------------------------------------------------
const at = (a, q) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length * q)];
};
const ms = (n) => (Number.isNaN(n) ? '      —' : n.toFixed(2).padStart(7));
const lines = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
console.log(`perf-hops: ${sha}, ${process.env.GOLDEN_RUNTIME || 'electron'}, ${rounds} keystrokes a side; ms`);
for (const [name, daemonMarks, clientMarks] of results) {
  const dm = lines(daemonMarks);
  const cl = lines(clientMarks);
  const end = cl.find((r) => r.end);
  const keys = cl.filter((r) => !r.end && r.e4 > 0);
  const hops = {
    't0→k1 client → socket of the daemon': [],
    'k1→k2 socket → dispatcher': [],
    'k1→k3 socket → pty.write': [],
    'k3→e1 pty.write → onData (the echo)': [],
    'e1→e2 onData → dispatcher': [],
    'e1→e3 onData → sock.write': [],
    'e3→e4 sock.write → the client read it': [],
    't0→e4 the whole echo': [],
  };
  const turns = { k: [], p: [], e: [] };
  const queued = [];
  let matched = 0;
  for (const r of keys) {
    hops['t0→e4 the whole echo'].push(r.e4 - r.t0);
    // The record of the daemon whose k1 and e3 lie between t0 and e4 of this keystroke.
    const d = dm.find((x) => x.k1 && x.e3 && x.k1[0] >= r.t0 - 1 && x.e3[0] <= r.e4 + 1);
    if (!d) continue;
    matched++;
    hops['t0→k1 client → socket of the daemon'].push(d.k1[0] - r.t0);
    if (d.k2) hops['k1→k2 socket → dispatcher'].push(d.k2[0] - d.k1[0]);
    if (d.k3) hops['k1→k3 socket → pty.write'].push(d.k3[0] - d.k1[0]);
    if (d.k3 && d.e1) hops['k3→e1 pty.write → onData (the echo)'].push(d.e1[0] - d.k3[0]);
    if (d.e2 && d.e1) hops['e1→e2 onData → dispatcher'].push(d.e2[0] - d.e1[0]);
    if (d.e1) hops['e1→e3 onData → sock.write'].push(d.e3[0] - d.e1[0]);
    hops['e3→e4 sock.write → the client read it'].push(r.e4 - d.e3[0]);
    if (d.k3) turns.k.push(d.k3[1] - d.k1[1]);
    if (d.k3 && d.e1) turns.p.push(d.e1[1] - d.k3[1]);
    if (d.e1) turns.e.push(d.e3[1] - d.e1[1]);
    queued.push(d.e3[2]);
  }
  console.log(
    `== ${name}: ${keys.length} keystrokes, ${matched} matched, the client read ${end ? end.clientMbPerS.toFixed(1) : '?'} MB/s`,
  );
  for (const [hop, a] of Object.entries(hops))
    console.log(`  ${hop.padEnd(40)} median ${ms(at(a, 0.5))}  p90 ${ms(at(a, 0.9))}  n=${a.length}`);
  console.log(
    `  turns of the event loop (median): k1→k3 ${at(turns.k, 0.5)}, k3→e1 ${at(turns.p, 0.5)}, e1→e3 ${at(turns.e, 0.5)}; ` +
      `writableLength of the socket before the echo is written: median ${(at(queued, 0.5) / 1024).toFixed(0)} KB, p90 ${(at(queued, 0.9) / 1024).toFixed(0)} KB`,
  );
}
