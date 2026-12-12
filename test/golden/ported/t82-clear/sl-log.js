// t82: a status line for the probe. Writes session_id from stdin and the tab key from the environment into the log (argv[2]), prints a mark.
const fs = require('fs');
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  let d = {};
  try { d = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
  const rec = { at: new Date().toISOString(), session_id: d.session_id || '', tabKey: process.env.KERMACH_TAB_KEY || '',
    transcript: d.transcript_path || '', limits: !!d.rate_limits, keys: Object.keys(d) };
  try { fs.appendFileSync(process.argv[2], JSON.stringify(rec) + '\n'); } catch {}
  process.stdout.write(`T82 ${String(rec.session_id).slice(0, 8)}`);
});
setTimeout(() => process.exit(0), 3000).unref();
