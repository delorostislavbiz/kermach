// node extract.js raw-<метка>.jsonl [с] [по] — OSC 0/2 (заголовок) и OSC 9 из сырого вывода pty, по времени; одинаковые подряд — один раз.
const fs = require('fs');
const [file, from = '0', to = '1e9'] = process.argv.slice(2);
const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let all = '';
const marks = [];
for (const r of rows) { marks.push([all.length, r.t]); all += r.d; }
const at = (i) => { let t = '0'; for (const [p, x] of marks) { if (p > i) break; t = x; } return t; };
const re = /\x1b\](0|2|9);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
let m, last = '';
while ((m = re.exec(all))) {
  const t = at(m.index);
  if (+t < +from || +t > +to) continue;
  const key = m[1] + m[2];
  if (key === last) continue;
  last = key;
  console.log(`${t} с  OSC ${m[1]}  ${JSON.stringify(m[2]).slice(0, 100)}`);
}
