// Updater per channel (plan 5.3), run inside Electron: main/update.js needs Electron's net module.
// The release API is pointed at a closed local port, so a real check ends in a network error and never leaves the machine.
// Channel "next" must answer "none" without touching the network; the stable channel must still try (and fail on the port).
// Usage: electron test/smoke/update-channel.cjs      (env: KERMACH_CHANNEL, SMOKE_OUT)
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const finish = (text, code) => {
  try {
    fs.writeFileSync(process.env.SMOKE_OUT, text);
  } catch {
    // nothing to report to
  }
  electron.app.exit(code);
};
process.on('uncaughtException', (e) => finish(`uncaught: ${(e && e.stack) || e}\n`, 1));

electron.app.whenReady().then(async () => {
  const update = require(
    path.join(require('../app-entry.cjs').appEntry(path.join(__dirname, '..', '..')).mainDir, 'update.js'),
  );
  update.setProbeApi('http://127.0.0.1:9/releases');
  const r = await update.check();
  finish(JSON.stringify({ channel: process.env.KERMACH_CHANNEL || '', state: r.state, kind: r.kind || '' }) + '\n', 0);
});
