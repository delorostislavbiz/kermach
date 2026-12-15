// The test program of scripts/perf-term.cjs: it runs in a tab of the daemon, under a pty, and pours output on a key.
//
//   node scripts/perf-term-pour.cjs <bytes> <stat file>
//
// Keys (stdin in raw mode, sent by the measure through the daemon's `write`):
//   g  pour: a start mark line, <bytes> of text lines with some colour, an end mark line
//   p  one ping line, so that the page writes into this tab's xterm (the measure finds the tab's xterm so)
//   q  quit
// For each pour one JSON line goes into the stat file: when the first and the last chunk were handed to stdout and when
// the last one was flushed (wall clock, ms). The marks are what the page looks for; ConPTY may cut a chunk anywhere.
'use strict';
const fs = require('node:fs');

const BYTES = Number(process.argv[2] || 4 * 1048576);
const STAT = process.argv[3] || '';
const START = '@@KTERM-START@@';
const END = '@@KTERM-END@@';
const now = () => performance.timeOrigin + performance.now();

// Lines of 60-100 columns, like the output of a build or an agent: words, numbers, a colour every few lines.
const WORDS = 'alpha beta gamma delta build test pass file src main page tab daemon render parse write frame'.split(
  ' ',
);
const lineOf = (i) => {
  let s = `${String(i).padStart(7, '0')} `;
  let w = i;
  while (s.length < 60 + (i % 41)) {
    w = (w * 1103515245 + 12345) >>> 0;
    s += WORDS[w % WORDS.length] + ' ';
  }
  if (i % 5 === 0) s = `\x1b[32m${s}\x1b[0m`;
  else if (i % 7 === 0) s = `\x1b[1;34m${s.slice(0, 20)}\x1b[0m${s.slice(20)}`;
  return s + '\r\n';
};
const CHUNK = 64 * 1024;
const chunks = [];
{
  let cur = '';
  let total = 0;
  for (let i = 0; total < BYTES; i++) {
    const l = lineOf(i);
    cur += l;
    total += l.length;
    if (cur.length >= CHUNK) {
      chunks.push(cur);
      cur = '';
    }
  }
  if (cur) chunks.push(cur);
}

let busy = false;
function pour() {
  if (busy) return;
  busy = true;
  const row = { bytes: 0, first_ms: now() };
  process.stdout.write(`${START}\r\n`);
  let i = 0;
  const next = () => {
    while (i < chunks.length) {
      const c = chunks[i++];
      row.bytes += c.length;
      if (!process.stdout.write(c)) return void process.stdout.once('drain', next);
    }
    row.handed_ms = now();
    process.stdout.write(`${END}\r\n`, () => {
      row.flushed_ms = now();
      if (STAT) fs.appendFileSync(STAT, `${JSON.stringify(row)}\n`);
      busy = false;
    });
  };
  next();
}

process.stdout.write(`perf-term-pour ready, ${chunks.length} chunks, ${BYTES} bytes a pour\r\n`);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  for (const ch of d) {
    if (ch === 'g') pour();
    else if (ch === 'p') process.stdout.write(`perf-term ping ${now()}\r\n`);
    else if (ch === 'q') process.exit(0);
  }
});
