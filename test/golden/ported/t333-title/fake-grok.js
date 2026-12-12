// A fake program for check t333: prints real grok titles into the terminal title (titles-grok.json, from probe t331).
// "play live" / "play ask" - a set with a GAP ms pause between frames, at the end a "<set> ready" line; "title <text>" - a single title.
const fs = require('fs');
const path = require('path');
const SETS = JSON.parse(fs.readFileSync(path.join(__dirname, 'titles-grok.json'), 'utf8'));
// The pause is like the real grok: a spinner frame every 0.2-0.4 s (spikes\t331-states\live-grok.txt).
const GAP = 300;
const title = (t) => process.stdout.write(`\x1b]0;${t}\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.stdout.write('fake-grok готов\r\n');
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (d) => {
  buf += d;
  const parts = buf.split(/\r\n|\r|\n/);
  buf = parts.pop();
  for (const line of parts) {
    if (line.startsWith('title ')) title(line.slice(6));
    else if (line.startsWith('play ')) {
      const name = line.slice(5);
      for (const t of SETS[name] || []) { title(t); await sleep(GAP); }
      process.stdout.write(`${name} готов\r\n`);
    }
  }
});
setInterval(() => {}, 60000);
