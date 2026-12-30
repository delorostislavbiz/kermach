// One temporary folder for a whole run of the tests, a smoke, a replay or a measurement. Each test removes its own folders,
// but a run that is killed, or a file that a program still holds, used to leave them in the temporary folder for good.
//
//   require('./own-temp.cjs').ownTemp()   first in the program that starts the run, before test/guard.cjs: that one reads the
//                                         temporary folder when it is loaded
//
// It makes <temp>/kermach-t<pid> and names it in the environment, so os.tmpdir() here and in every child is that folder. The
// folder goes when this process ends: the children, Electron among them, have ended by then. A run that was killed removes
// nothing, so each run first removes the folders of the runs that are gone. A run inside another one uses the folder it is given.
//
// The name is short on purpose. On macOS the temporary folder takes 48 characters and test/guard.cjs puts the sockets of the
// tests there, whose whole path may have 103. The same holds for browser.sock in a data folder: when its path is longer, the
// program takes one name in /tmp for all, and two runs would share it. So the runners of the smokes give short names too.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The name of a folder of a run: the number of its process, and `-1`, `-2`… when that name could not be freed. */
const RUN = /^kermach-t(\d+)(?:-\d+)?$/;
/**
 * The number of a process that ended may belong to another one by now. No process is older than the start of the machine: a
 * folder in which nothing was made or removed since this long before it is of a run that is gone, whatever its number says.
 * The rest of the time the number decides, so a run that sleeps for days keeps its folder. The margin is for a clock that is set.
 */
const STALE_MS = 24 * 60 * 60 * 1000;

/** @param {number} pid */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM';
  }
}

/**
 * Removes a folder; a link, inside it or in its place, is removed, not what it points to. A held file does not keep the rest.
 * @param {string} dir @param {number} retries @returns {string} why it is still there, or ''
 */
function remove(dir, retries) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: retries, retryDelay: 100 });
    return '';
  } catch (e) {
    try {
      // A link that cannot be removed is left alone: readdirSync would go through it, to files that are not of a run.
      for (const name of fs.lstatSync(dir).isDirectory() ? fs.readdirSync(dir) : []) {
        try {
          fs.rmSync(path.join(dir, name), { recursive: true, force: true });
        } catch {
          // this one is held
        }
      }
    } catch {
      // the folder itself cannot be read
    }
    return String(/** @type {NodeJS.ErrnoException} */ (e).code || e);
  }
}

/** Removes the folders of the runs that are gone. @param {string} temp */
function sweep(temp) {
  const started = Date.now() - os.uptime() * 1000;
  /** @type {string[]} */
  let names = [];
  try {
    names = fs.readdirSync(temp);
  } catch {
    // nothing to remove
  }
  for (const name of names) {
    const pid = Number(RUN.exec(name)?.[1]);
    if (!pid) continue;
    const dir = path.join(temp, name);
    try {
      const old = fs.lstatSync(dir).mtimeMs < started - STALE_MS;
      // A folder with the number of this process is of an earlier one: this run has none yet.
      if (old || pid === process.pid || !alive(pid)) remove(dir, 0);
    } catch {
      // another run has just removed it
    }
  }
}

/** What a ported check writes next to itself: its data and its copy of the app. The reports and the pictures are small and stay. */
const OUTPUT = /^(?:(?:live)?data|app-(?:new|old))(?:-|$)/;

/** Removes the data of a ported check from its folder. @param {string} dir the folder of the check */
function dropOutput(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }))
    if (e.isDirectory() && OUTPUT.test(e.name)) {
      const why = remove(path.join(dir, e.name), 10);
      if (why) console.log(`      ${e.name} is not removed (${why}), the next run of this check removes it`);
    }
}

/** The temporary folder of the machine, also inside a run. */
function outerTemp() {
  const temp = os.tmpdir();
  return RUN.test(path.basename(temp)) ? path.dirname(temp) : temp;
}

/** Makes the folder of this run the temporary folder of this process and its children. @returns {string} the folder */
function ownTemp() {
  // In full: a program may change its working folder before it ends.
  const temp = path.resolve(os.tmpdir());
  if (RUN.test(path.basename(temp))) return temp;
  sweep(temp);
  let dir = '';
  for (let n = 0; !dir; n++) {
    const next = path.join(temp, `kermach-t${process.pid}${n ? `-${n}` : ''}`);
    try {
      fs.mkdirSync(next);
      dir = next;
    } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EEXIST') throw e;
    }
  }
  process.env.TEMP = process.env.TMP = dir;
  // Windows and Node do not read TMPDIR there, but the programs of Git do: it is changed only when it is set.
  if (process.platform !== 'win32' || process.env.TMPDIR) process.env.TMPDIR = dir;
  process.on('exit', () => {
    const why = remove(dir, 10);
    if (why) console.error(`own-temp: ${dir} is not removed (${why}), the next run removes it`);
  });
  return dir;
}

module.exports = { RUN, STALE_MS, dropOutput, outerTemp, ownTemp, sweep };
