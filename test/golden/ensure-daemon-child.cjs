// A window of the app, as far as the daemon goes: `ensureDaemon()` of the real client, run in the Electron binary as
// Node (the app starts the daemon with its own binary through rundll32; with node.exe that would open a console).
// Prints one line of JSON: { ok, pid, via, ms, tabs } or { ok: false, error, ms }.
//   <electron as node> ensure-daemon-child.cjs <root of the repo>
const path = require('path');

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const pipe = String(process.env.KERMACH_PIPE || '');
const data = String(process.env.KERMACH_DATA || '');
// The shared guard of every entry point (docs/answers-03-r30.md §2), before the check of the names below.
try {
  require('../guard.cjs').assertIsolated({ pipe, data }, 'ensure-daemon-child');
} catch (e) {
  out({ ok: false, error: String(e && e.message), ms: 0 });
  process.exit(2);
}
// Never the daemon of the user: only the pipe and the data folder of a golden test.
if (!pipe.includes('kermach-golden-') || !data.includes('kermach-golden-')) {
  out({ ok: false, error: 'not the pipe and the data folder of a golden test', ms: 0 });
  process.exit(2);
}
const { ensureDaemon } = require(path.join(process.argv[2], 'daemon', 'client.js'));
const t0 = Date.now();
ensureDaemon({ role: 'test', name: 'ensure-daemon' })
  .then(async (c) => {
    const r = await c.request('list');
    out({ ok: true, pid: c.daemonPid, via: c.spawnedVia, ms: Date.now() - t0, tabs: r.sessions.length });
    c.close();
  })
  .catch((e) => {
    out({ ok: false, error: String(e && e.message), ms: Date.now() - t0 });
    process.exitCode = 1;
  });
