'use strict';
// The writes of sessions.json, for the checks that count them (t85, t333).
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Watches the data folder and collects `savedAt` of each write of sessions.json. The file is not read again and again: on
 * Windows the daemon's rename over sessions.json fails with EPERM while anyone holds the file open (#309). It is open only
 * for the read after an event.
 * @param {string} data the data folder of the daemon
 * @returns {() => Promise<{ seen: Set<string>, error: string }>} stops the watch; `error` is why a write may be missed
 */
function watchSaves(data) {
  const file = path.join(data, 'sessions.json');
  const readJson = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  };
  /** @type {Set<string>} */
  const seen = new Set();
  let error = '';
  // A read that fails (someone else holds the file) is tried again in 10 ms, for 500 ms at most; the file is not held between
  // the tries. One such wait at a time: an event that comes during it asks for one more read after it.
  let reading = false;
  let again = false;
  let read = Promise.resolve();
  const look = () => {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    read = (async () => {
      do {
        again = false;
        const limit = Date.now() + 500;
        let j = readJson();
        while (!j && Date.now() < limit) {
          await sleep(10);
          j = readJson();
        }
        if (!j) error = error || 'sessions.json не читается 500 мс после события';
        else if (j.savedAt) seen.add(j.savedAt);
      } while (again);
      reading = false;
    })();
  };
  // An event with no name (the buffer of the watch overflowed) may be one of sessions.json too.
  const watcher = fs.watch(data, (_event, name) => {
    if (!name || name === 'sessions.json') look();
  });
  watcher.on('error', (er) => {
    error = error || String((er && er.message) || er);
  });
  return async () => {
    await read;
    watcher.close();
    look();
    await read;
    return { seen, error };
  };
}

module.exports = { watchSaves };
