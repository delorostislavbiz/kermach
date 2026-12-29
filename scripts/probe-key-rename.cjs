#!/usr/bin/env node
// The cause probe of the key finding of 08.12 (answers r32 §1, addition 1). No daemon: two processes on files in the
// temporary folder. The writer does what writeKey does — writes `<file>.<pid>.tmp` and renames it over `<file>` — N
// times and counts the codes of the failed tries; a failed rename is tried again with the pauses of the fix (10, 20,
// 40 … ms, at most 2 s), and the probe reports how many tries and how long it took to go through. The reader, a second process, reads the file in a tight loop, the
// way the window does (readFileSync in daemon/client.js).
//
//   node scripts/probe-key-rename.cjs            — writer alone, then writer with one reader, then with four readers
//   node scripts/probe-key-rename.cjs 1000       — the number of renames per round (a round stops after 60 s)
// One JSON line per round.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

if (process.argv[2] === 'reader') {
  const file = process.argv[3];
  const stopFile = process.argv[4];
  let reads = 0;
  let fails = 0;
  for (;;) {
    try {
      fs.readFileSync(file, 'utf8');
      reads++;
    } catch {
      fails++;
    }
    if ((reads + fails) % 200 === 0 && fs.existsSync(stopFile)) break;
  }
  process.stdout.write(JSON.stringify({ reads, fails }));
  process.exit(0);
}

const N = Number(process.argv[2]) || 1000;
/** A round ends after this long even if N renames were not done: a rename that never goes through costs 2 s. */
const ROUND_MS = 60000;
// Everything of this run goes into one temporary folder, removed when this process ends.
require('../test/own-temp.cjs').ownTemp();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-key-probe-'));
const file = path.join(dir, 'daemon.key');

/** One round: `readers` reader processes, then N renames; the codes of the failures. */
async function round(readers) {
  fs.writeFileSync(file, 'x'.repeat(64));
  const stopFile = path.join(dir, `stop-${readers}`);
  const kids = [];
  for (let i = 0; i < readers; i++) {
    const k = spawn(process.execPath, [__filename, 'reader', file, stopFile], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    k.stdout.on('data', (d) => (out += d));
    kids.push(new Promise((res) => k.on('exit', () => res(out))));
  }
  if (readers) await new Promise((r) => setTimeout(r, 300));
  const codes = {};
  const tmp = `${file}.${process.pid}.tmp`;
  // With retry: how many tries and how long until the rename went through (the pauses of the fix: 10, 20, 40 … ms).
  const tries = [];
  const waits = [];
  let gaveUp = 0;
  const t0 = Date.now();
  let done = 0;
  for (let i = 0; i < N && Date.now() - t0 < ROUND_MS; i++, done++) {
    fs.writeFileSync(tmp, String(i).padStart(64, '0'), { mode: 0o600 });
    const s = Date.now();
    let pause = 10;
    for (let t = 1; ; t++) {
      try {
        fs.renameSync(tmp, file);
        tries.push(t);
        waits.push(Date.now() - s);
        break;
      } catch (e) {
        codes[e.code || String(e)] = (codes[e.code || String(e)] || 0) + 1;
        if (Date.now() - s > 2000) {
          gaveUp++;
          break;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pause);
        pause = Math.min(pause * 2, 500);
      }
    }
  }
  const ms = Date.now() - t0;
  const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;
  const retry = {
    firstTry: tries.filter((t) => t === 1).length,
    maxTries: Math.max(0, ...tries),
    waitMsP99: q(waits, 0.99),
    waitMsMax: Math.max(0, ...waits),
    gaveUp,
  };
  fs.writeFileSync(stopFile, '');
  const reads = (await Promise.all(kids)).map((o) => JSON.parse(o || '{}'));
  try {
    fs.rmSync(tmp, { force: true });
  } catch {
    // the temporary file is gone already
  }
  return { readers, renames: done, failedTries: codes, retry, ms, reads };
}

void (async () => {
  console.log(JSON.stringify({ node: process.version, platform: process.platform, dir }));
  for (const r of [0, 1, 4]) console.log(JSON.stringify(await round(r)));
  fs.rmSync(dir, { recursive: true, force: true });
})();
