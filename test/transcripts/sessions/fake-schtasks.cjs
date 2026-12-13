// kermach-transcript: the fake schtasks of sessions 6b `schedule` and probe-automation (part 4 of S3). The app runs it
// through its own seam KERMACH_SCHTASKS (plugins/automations/schedule.js:87-94, in v1.1.1 too) with
// ELECTRON_RUN_AS_NODE, instead of System32\schtasks.exe. It writes each call, and the task XML a /Create hands over,
// into <data>\fake-schtasks\calls.jsonl, which the data snapshot of the step records. Not a session of its own.
'use strict';
const fs = require('fs');
const path = require('path');

/** The text of the fake, written into the run folder by a session's prepare. */
const FAKE = `'use strict';
const fs = require('fs');
const path = require('path');
const a = process.argv.slice(2);
const at = a.findIndex((x) => String(x).toLowerCase() === '/xml');
let xml;
if (at >= 0 && a[at + 1]) try { xml = fs.readFileSync(a[at + 1], 'utf16le').replace(/^\\uFEFF/, ''); if (!/^<\\?xml/.test(xml)) xml = fs.readFileSync(a[at + 1], 'utf8'); } catch {}
const dir = path.join(process.env.KERMACH_DATA, 'fake-schtasks');
fs.mkdirSync(dir, { recursive: true });
fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify(xml === undefined ? { args: a } : { args: a, xml }) + '\\n');
const op = String(a[0] || '').toLowerCase();
if (op === '/query') { process.stdout.write('ERROR: The system cannot find the file specified.\\r\\n'); process.exit(1); }
process.stdout.write('SUCCESS: done.\\r\\n');
process.exit(0);
`;

/** The fixture part: the seam and the file. @param {string} base */
const fixture = (base) => ({
  env: { KERMACH_SCHTASKS: path.join(base, 'fake-schtasks.js') },
  write: () => fs.writeFileSync(path.join(base, 'fake-schtasks.js'), FAKE),
});

module.exports = { FAKE, fixture };
