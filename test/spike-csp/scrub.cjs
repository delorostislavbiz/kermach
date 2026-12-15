// Before a commit: the run's output must not carry the user's folders. The temporary folder becomes %TEMP% and the
// home folder %USERPROFILE%, in every spelling the files use (\, \\ in JSON, / in file: URLs).
// Usage: node test/spike-csp/scrub.cjs [results-dir]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = path.resolve(process.argv[2] || path.join(__dirname, 'results'));
// JSON inside a JSON string doubles the escape once more: four backslashes first.
const spellings = (p) => [p.replace(/\\/g, '\\\\\\\\'), p.replace(/\\/g, '\\\\'), p, p.replace(/\\/g, '/')];
const pairs = [
  [os.tmpdir(), '%TEMP%'],
  [os.homedir(), '%USERPROFILE%'],
];
let left = 0;
for (const f of fs.readdirSync(dir)) {
  const file = path.join(dir, f);
  let text = fs.readFileSync(file, 'utf8');
  for (const [p, name] of pairs) for (const s of spellings(p)) text = text.split(s).join(name);
  fs.writeFileSync(file, text);
  const user = os.userInfo().username;
  const n = text.split(user).length - 1;
  left += n;
  console.log(`${f}: ${n ? `${n} mentions of the user name left` : 'clean'}`);
}
process.exit(left ? 1 : 0);
