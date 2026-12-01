// t2032: правило верхней черты inputBox (копия из src/daemon/daemon.js) на строках настоящих снимков.
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', '..', 'src', 'daemon', 'daemon.js'), 'utf8');
const m = src.match(/const top = \(.*?\) => !!s && (\/.*\/)\.test\(s\);/);
const re = eval(m[1]);
console.log('правило из daemon.js:', m[1]);
const look = ['look-result.txt', 'look-rename-result.txt'].flatMap((f) => fs.readFileSync(require('path').join(__dirname, '..', '..', '.kermach', 'proofs', 't2032', f), 'utf8').split('\n'));
const tops = [...new Set(look.filter((l) => /^\|─/.test(l)).map((l) => l.slice(1)))];
let bad = 0;
for (const s of tops) {
  const want = !/History/.test(s);
  const got = re.test(s);
  if (got !== want) bad++;
  console.log(`${got === want ? 'да ' : 'НЕТ'}  берёт ${got ? 'да ' : 'нет'}  ждал ${want ? 'да ' : 'нет'}  ${s.replace(/─{20,}/g, (x) => `─×${x.length}`)}`);
}
for (const [s, want] of [['─── History 100/100 ───────── think ─', false], ['────────── a ─ b ─', false], ['──────────', true], ['── think ─', false]]) {
  const got = re.test(s); if (got !== want) bad++;
  console.log(`${got === want ? 'да ' : 'НЕТ'}  берёт ${got ? 'да ' : 'нет'}  ждал ${want ? 'да ' : 'нет'}  ${s}  (придуманная строка)`);
}
console.log(bad ? `ИТОГ: НЕТ — ${bad}` : 'ИТОГ: всё прошло');
