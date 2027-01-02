// A person closes the last window and starts the app again while the old copy still exits. The start must not be lost, and no
// window may open in the copy that goes away: in the end one new copy lives and has the Projects window.
// Usage: node test/smoke/run-start-during-exit.cjs
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
// Before test/guard.cjs is loaded: everything of this run goes into one temporary folder, removed when this process ends.
require('../own-temp.cjs').ownTemp();
const guard = require('../guard.cjs');

const ROOT = path.join(__dirname, '..', '..');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-smoke-'));
const data = path.join(base, 'data');
fs.mkdirSync(data);
fs.writeFileSync(
  path.join(data, 'projects.json'),
  JSON.stringify({ v: 2, groups: [], projects: [], importedFromOrca: { at: '', count: 0 } }),
);
const pipe = guard.mintPipe('smoke');
guard.assertIsolated({ pipe, data }, 'start-during-exit');
const NOTES = path.join(base, 'notes.txt');
const GO = path.join(base, 'go');
const END = path.join(base, 'end');
/** @type {NodeJS.ProcessEnv} */
const env = { ...guard.scrub(process.env), SMOKE_DATA: data, SMOKE_PIPE: pipe };
Object.assign(env, { SMOKE_NOTES: NOTES, SMOKE_GO: GO, SMOKE_END: END });
delete env.ELECTRON_RUN_AS_NODE;

/** What the copies wrote, in its order. @returns {{ pid: number, word: string }[]} */
const notes = () => {
  if (!fs.existsSync(NOTES)) return [];
  const lines = fs.readFileSync(NOTES, 'utf8').split('\n').filter(Boolean);
  return lines.map((l) => ({ pid: Number(l.split(' ')[0]), word: l.slice(l.indexOf(' ') + 1) }));
};
/** @param {number} pid */
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Asks until the answer is yes, 30 s at most. @param {() => boolean} ask */
const until = async (ask) => {
  for (let i = 0; i < 600 && !ask(); i++) await new Promise((r) => setTimeout(r, 50));
  return ask();
};
let ok = true;
/** @param {string} name @param {boolean} good */
const check = (name, good) => {
  console.log(`${good ? 'ok  ' : 'FAIL'} ${name}`);
  if (!good) ok = false;
  return good;
};
/** A start by a person. */
const launch = () => {
  const copy = { pid: 0, ended: false };
  const child = spawn(String(require('electron')), [path.join(__dirname, 'start-during-exit.cjs')], {
    cwd: ROOT,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  copy.pid = Number(child.pid);
  child.on('exit', () => (copy.ended = true));
  return copy;
};
/** The copies whose Projects window had its page. */
const windows = () => notes().flatMap((n) => (n.word === 'window' ? [n.pid] : []));

const steps = async () => {
  const old = launch();
  const exits = () => notes().some((n) => n.word === 'exit');
  await until(() => exits() || old.ended);
  if (!check('the last window of the old copy is closed, and it exits', exits())) return;
  const second = launch();
  check('the start during the exit ends by itself', await until(() => second.ended));
  check('the old copy still exits', !old.ended);
  fs.writeFileSync(GO, '');
  check('the old copy ends', await until(() => old.ended));
  const isNew = (/** @type {number} */ pid) => pid !== old.pid && pid !== second.pid;
  check('a new copy opens the Projects window', await until(() => windows().some(isNew)));
  check('no other copy opened a window', windows().length === 2 && windows()[0] === old.pid);
  const live = new Set(notes().flatMap((n) => (isNew(n.pid) && alive(n.pid) ? [n.pid] : [])));
  check('one new copy lives', live.size === 1);
};

void steps()
  .catch((e) => check(String((e && e.stack) || e), false))
  .then(async () => {
    const errors = notes().filter((n) => n.word.startsWith('error'));
    check('no copy had an error', !errors.length);
    if (!ok)
      console.log(
        notes()
          .map((n) => `     ${n.pid} ${n.word}`)
          .join('\n'),
      );
    fs.writeFileSync(GO, '');
    fs.writeFileSync(END, '');
    check('every copy has ended', await until(() => !notes().some((n) => alive(n.pid))));
    const stop = spawnSync(process.execPath, [path.join(__dirname, 'stop-daemon.cjs')], {
      env: { ...env, KERMACH_DATA: data, KERMACH_PIPE: pipe },
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    console.log(`daemon of the run: ${String(stop.stdout || '').trim()}`);
    console.log(ok ? 'START DURING THE EXIT: ok' : 'START DURING THE EXIT: FAILED');
    process.exit(ok ? 0 : 1);
  });
