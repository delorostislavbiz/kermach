// @ts-check
'use strict';
/**
 * The files the program itself writes into the folder of a project (.kermach/…): the one place where it is decided whether a file stays in the
 * project, and the one place where a new file is made there. A folder on the way or the file itself that is a link is refused, also when it leads
 * into the project: git would keep one thing and the program another. The folder of the project itself may be opened through a link.
 * A file is written as a new one beside it, under a name nobody knows before, and then renamed: a reader does not see a half, and a file that has
 * a second name elsewhere keeps there what was in it. test/unit/own-files.test.mts counts the places that write past this module.
 */
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');

/** @param {string} rel a path from path.relative */
const outside = (rel) => !rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

/** Some disks (one in memory, a few network ones) have no answer for the native call. @param {string} p @returns {string} */
function realOf(p) {
  try { return fs.realpathSync.native(p); } catch (e) {
    if (/** @type {any} */ (e).code === 'ENOENT') throw e;
    return fs.realpathSync(p);
  }
}

/**
 * Where the path leaves the folder: every folder on the way to the file and the file itself is no link and lies in it, else the first
 * part that does not; '' if all of it stays. The folder itself may be opened through a link.
 * @param {string} home @param {string} at a path from home @returns {string}
 */
function leaves(home, at) {
  const own = path.normalize(at);
  if (outside(own)) return at;
  const real = realOf(home);
  let rel = '';
  for (const name of own.split(path.sep)) {
    if (!name) continue;
    rel = path.join(rel, name);
    const p = path.join(home, rel);
    const st = fs.lstatSync(p, { throwIfNoEntry: false });
    if (!st) return '';
    if (st.isSymbolicLink() || outside(path.relative(real, realOf(p)))) return rel;
  }
  return '';
}

/** The words in the language of the board; without a dictionary the Russian ones. */
const SAY = {
  'files.away': 'в проекте {at} — ссылка или место за пределами проекта, туда программа ничего не записывает',
  'files.half': 'файл {at} записан не до конца: запись оборвалась. Рядом с ним целиком лежат новый текст ({next}) и прежний ({was}). Перенесите в файл нужный текст сами',
};

/** @param {string} home @param {keyof typeof SAY} key @param {Record<string, string>} values */
function said(home, key, values) {
  let text = SAY[key];
  try {
    const lang = require('./board.js').boardLang(home);
    if (lang) text = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'translate', `${lang}.json`), 'utf8'))[key] || text;
  } catch { /* no dictionary: Russian */ }
  return text.replace(/\{(\w+)\}/g, (_all, name) => values[name].split(path.sep).join('/'));
}

/** @param {string} home @param {string} at */
const refusal = (home, at) => Object.assign(new Error(said(home, 'files.away', { at })), { code: 'KERMACH_AWAY' });
/** A write that was cut short has left a mixture in the file. @param {string} home @param {string} at @param {string} tmp the new text @param {string} before the old one */
const torn = (home, at, tmp, before) => Object.assign(new Error(said(home, 'files.half', { at, next: path.basename(tmp), was: path.basename(before) })), { code: 'KERMACH_HALF' });
/** @param {unknown} e */
const isAway = (e) => !!e && /** @type {any} */ (e).code === 'KERMACH_AWAY';

/** Throws when a file of the project would lie elsewhere. @param {string} home the project @param {string} at a path from home */
function stays(home, at) {
  const away = leaves(home, at);
  if (away) throw refusal(home, away);
}

/** A file of the project whose text is sent: the links on the way may lead anywhere in the project, not out of it. Throws if the file is not there. @param {string} home @param {string} file full path @returns {boolean} */
const inside = (home, file) => !outside(path.relative(home, file)) && !outside(path.relative(realOf(home), realOf(file)));

/** The project of a file <project>/.kermach/<folder>/<file>, and the path from it. @param {string} file @returns {[string, string]} */
function placeOf(file) {
  const home = path.resolve(file, '..', '..', '..');
  const at = path.relative(home, path.resolve(file));
  if (at.split(path.sep)[0] !== '.kermach') throw new Error(`не файл программы в папке проекта: ${file}`);
  return [home, at];
}

/** A folder of the project: made one by one, each looked at before the next, so nothing is made behind a link. @param {string} home @param {string} at @returns {string} its full path */
function folder(home, at) {
  let rel = '';
  for (const name of path.normalize(at).split(path.sep)) {
    if (!name || name === '.') continue;
    rel = path.join(rel, name);
    stays(home, rel);
    try { fs.mkdirSync(path.join(home, rel)); } catch (e) { if (/** @type {any} */ (e).code !== 'EEXIST') throw e; }
  }
  if (rel) stays(home, rel);
  return path.join(home, rel);
}

/** What goes into a file: the data, or a copy of another file. @typedef {string | Uint8Array | { from: string }} Data */
/** @param {Data} data @returns {data is { from: string }} */
const isCopy = (data) => typeof data === 'object' && 'from' in data && typeof data.from === 'string';

/** @param {string} file @param {Data} data */
function make(file, data) {
  if (isCopy(data)) fs.copyFileSync(data.from, file, fs.constants.COPYFILE_EXCL);
  else fs.writeFileSync(file, data, { flag: 'wx' });
}

/** A new file beside the given one, under a name of its own. @param {string} file @param {Data} data @param {string} [mark] what the name begins with @returns {string} */
function beside(file, data, mark = '.') {
  for (let i = 0; ; i++) {
    const tmp = path.join(path.dirname(file), `${mark}${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
    try { make(tmp, data); return tmp; } catch (e) {
      if (/** @type {any} */ (e).code !== 'EEXIST') { fs.rmSync(tmp, { force: true }); throw e; }
      if (i >= 9) throw e;
    }
  }
}

const TRIES = 3;
const PAUSE_MS = 150;
/** How many times a change is made anew on what another program has written meanwhile. */
const CHANGES = 5;
/** Longer than that no write into a file takes: what lies beside it is left from one that was cut short. */
const LEFT_MS = 60000;
/** @param {number} ms */
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Another program holds the file. @param {unknown} e */
const isHeld = (e) => ['EBUSY', 'EPERM', 'EACCES'].includes(/** @type {any} */ (e).code);
/** @param {string} file */
const altered = (file) => Object.assign(new Error(`файл поменяли во время записи (${path.basename(file)}): правка не записана — перечитайте файл и повторите`), { code: 'KERMACH_CHANGED' });
/** @param {unknown} e */
const isAltered = (e) => !!e && /** @type {any} */ (e).code === 'KERMACH_CHANGED';

/** What a new text was made from; null: there was no file. @typedef {string | Uint8Array | null} Old */
/** @param {Buffer | null} now @param {Old} old */
const same = (now, old) => (now === null || old === null ? now === old : typeof old === 'string' ? now.toString('utf8') === old : now.equals(old));

/** What is in the file, null if it is not there. @param {string} file @returns {Buffer | null} */
function bytesOf(file) {
  for (let i = 1; ; i++) {
    try { return fs.readFileSync(file); } catch (e) {
      if (/** @type {any} */ (e).code === 'ENOENT') return null;
      if (!isHeld(e) || i >= TRIES) throw e;
      pause(PAUSE_MS);
    }
  }
}

/** On the disk, not only in the memory of the system. @param {string} file */
function flush(file) {
  const fd = fs.openSync(file, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

/** Over what is in the file, and only then what is left of it is cut off: the file is never empty on the way. @param {number} fd @param {Uint8Array} bytes */
function over(fd, bytes) {
  for (let at = 0; at < bytes.length;) at += fs.writeSync(fd, bytes, at, bytes.length - at, at);
  fs.ftruncateSync(fd, bytes.length);
  fs.fsyncSync(fd);
}

/** The end of the name of the old text, beside the new one: it is there only while the file is written over. */
const OLD = '.was.tmp';
/** The same text until all of it is on the disk: a file that ends with OLD is always whole. */
const PART = '.part.tmp';

/**
 * Into the file as it stands: for one that another program holds, so that nothing can be renamed over it. Not into one that has a second name.
 * While it is written, the whole new text (tmp) and the whole old one lie beside it: settle finds them after a write that was cut short.
 * @param {string} home @param {string} at @param {string} tmp @param {Old} [old]
 */
function intoIt(home, at, tmp, old) {
  const file = path.join(home, at);
  const bytes = fs.readFileSync(tmp);
  const [before, part] = [OLD, PART].map((end) => tmp.replace(/\.tmp$/, end));
  let half = false;
  const fd = fs.openSync(file, 'r+');
  try {
    if (fs.fstatSync(fd).nlink > 1) throw new Error(`файл ${path.basename(file)} не записан: он занят другой программой`);
    const was = fs.readFileSync(fd);
    if (old !== undefined && !same(was, old)) throw altered(file);
    flush(tmp);
    make(part, was);
    flush(part);
    for (let i = 1; ; i++) {
      try { fs.renameSync(part, before); break; } catch (e) {
        if (!isHeld(e) || i >= TRIES) throw e;
        pause(PAUSE_MS);
      }
    }
    try { over(fd, bytes); } catch (e) {
      try { over(fd, was); } catch { half = true; }
      if (!half) throw e;
      throw torn(home, at, tmp, before);
    }
  } finally {
    fs.closeSync(fd);
    if (!half) { for (const f of [part, before]) { try { fs.rmSync(f, { force: true }); } catch { /* settle takes it away */ } } }
  }
}

/** The new text, if the file is still what it was made from. @param {string} home @param {string} at @param {Data} data @param {Old} [old] */
function place(home, at, data, old) {
  folder(home, path.dirname(at));
  stays(home, at);
  const file = path.join(home, at);
  const tmp = beside(file, data);
  let half = false;
  try {
    for (let i = 1; ; i++) {
      if (old !== undefined && !same(bytesOf(file), old)) throw altered(file);
      try { fs.renameSync(tmp, file); return; } catch (e) {
        if (!isHeld(e)) throw e;
        if (i < TRIES) { pause(PAUSE_MS); continue; }
      }
      stays(home, at);
      try { intoIt(home, at, tmp, old); } catch (e) { half = /** @type {any} */ (e).code === 'KERMACH_HALF'; throw e; }
      return;
    }
  } finally { if (!half) fs.rmSync(tmp, { force: true }); }
}

/** The process of a write that is not over yet. @param {number} pid @param {string} file */
function goesOn(pid, file) {
  if (pid === process.pid) return false;
  try { process.kill(pid, 0); } catch (e) { if (/** @type {any} */ (e).code === 'ESRCH') return false; }
  try { return Date.now() - fs.statSync(file).mtimeMs < LEFT_MS; } catch { return false; }
}

/** A write of one text over the other was cut short here: the beginning of the new one, then what is left of the old one. @param {Buffer} now @param {Buffer} next @param {Buffer} was */
function isBetween(now, next, was) {
  let n = 0;
  while (n < now.length && n < next.length && now[n] === next[n]) n++;
  return now.length === Math.max(was.length, n) && now.subarray(n).equals(was.subarray(n));
}

/** What is in a file of its own; null for a link and for one with a second name. @param {string} file */
function plain(file) {
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  return st && st.isFile() && st.nlink === 1 ? fs.readFileSync(file) : null;
}

/**
 * What writes that were cut short have left of the file (intoIt). All of the new text is in it: what lies beside it goes away. A part of it is: nothing
 * more is written, and the person is told where both whole texts are. None of it is, or the file has been changed since: the file stays as it is, and the
 * new text stays beside it. Nothing from beside ever goes into the file: it lies in the project and may have come with it. Only before a write.
 * @param {string} home @param {string} at @returns {boolean} another process is writing the file right now
 */
function settle(home, at) {
  const file = path.join(home, at);
  const dir = path.dirname(file);
  /** @type {string[]} */
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.startsWith(`.${path.basename(file)}.`) && (n.endsWith(OLD) || n.endsWith(PART))); } catch { return false; }
  let goes = false;
  for (const name of names) {
    const [, id, pid] = /^(.*\.(\d+)\.[0-9a-f]{12})\.(?:was|part)\.tmp$/.exec(name) || [];
    if (!id) continue;
    const [before, tmp] = [path.join(dir, name), path.join(dir, `${id}.tmp`)];
    if (goesOn(Number(pid), before)) { goes = true; continue; }
    try {
      // The file was not touched yet.
      if (name.endsWith(PART)) { fs.rmSync(before, { force: true }); continue; }
      const [now, next, was] = [bytesOf(file), plain(tmp), plain(before)];
      const done = !!now && !!next && now.equals(next);
      if (!done && now && next && was && !now.equals(was) && isBetween(now, next, was)) throw torn(home, at, tmp, before);
      fs.rmSync(before, { force: true });
      if (done) fs.rmSync(tmp, { force: true });
    } catch (e) { if (!isHeld(e)) throw e; /* the next write looks again */ }
  }
  return goes;
}

/** Nobody else writes the file, and nothing is left of a write that was cut short. @param {string} home @param {string} at */
function ready(home, at) {
  stays(home, at);
  for (let i = 0; i < 10 && settle(home, at); i++) pause(20);
}

/**
 * A file of the project; its folder is made if it is not there. A text made from what was in the file is given together with that (old), or goes
 * through change: a file that has been changed since then is left as it is (isAltered).
 * @param {string} home the project @param {string} at the path from it @param {Data} data @param {Old} [old]
 */
function write(home, at, data, old) {
  ready(home, at);
  place(home, at, data, old);
}

/**
 * The text of a file made from the text that is in it (null: there is no file). Changed by another program or by the person before it is written,
 * it is read again and the change is made anew. @param {string} home @param {string} at @param {(was: string | null) => string | null} next
 */
function change(home, at, next) {
  for (let i = 1; ; i++) {
    ready(home, at);
    const bytes = bytesOf(path.join(home, at));
    const was = bytes && bytes.toString('utf8');
    const text = next(was);
    if (text === null || text === was) return;
    try { place(home, at, text, was); return; } catch (e) { if (!isAltered(e) || i >= CHANGES) throw e; }
  }
}

/** The same for a file <project>/.kermach/<folder>/<file> that has to be there. @param {string} file @param {(was: string) => string} next */
function edit(file, next) {
  change(...placeOf(file), (was) => {
    if (was === null) throw Object.assign(new Error(`нет файла ${path.basename(file)}`), { code: 'ENOENT' });
    return next(was);
  });
}

/** A file to another place in the project, over what is there. Nothing is copied, so no change made meanwhile is lost. @param {string} home @param {string} from @param {string} at */
function move(home, from, at) {
  folder(home, path.dirname(at));
  for (let i = 1; ; i++) {
    stays(home, from);
    stays(home, at);
    try { fs.renameSync(path.join(home, from), path.join(home, at)); return; } catch (e) {
      if (!isHeld(e) || i >= TRIES) throw e;
      pause(PAUSE_MS);
    }
  }
}

/** A file that is not there yet; EEXIST if it is. @param {string} home @param {string} at @param {Data} data */
function create(home, at, data) {
  folder(home, path.dirname(at));
  stays(home, at);
  make(path.join(home, at), data);
}

/** To the end of a file, as a journal is written. One that has a second name elsewhere is written anew. @param {string} home @param {string} at @param {string | Uint8Array} text */
function append(home, at, text) {
  folder(home, path.dirname(at));
  const file = path.join(home, at);
  for (let i = 1; ; i++) {
    stays(home, at);
    /** @type {Buffer | null} */
    let was = null;
    const fd = fs.openSync(file, 'a+');
    try {
      if (fs.fstatSync(fd).nlink > 1) was = fs.readFileSync(file);
      else fs.writeSync(fd, text);
    } finally { fs.closeSync(fd); }
    if (!was) return;
    try { write(home, at, Buffer.concat([was, Buffer.from(text)]), was); return; } catch (e) { if (!isAltered(e) || i >= CHANGES) throw e; }
  }
}

/** A folder with a .gitignore of its own. @param {string} home @param {string} at @param {string} what the line in .gitignore @returns {string} its full path */
function unkept(home, at, what) {
  const dir = folder(home, at);
  try { create(home, path.join(at, '.gitignore'), `# Kermach: ${what} — не для git.\n*\n`); } catch (e) { if (/** @type {any} */ (e).code !== 'EEXIST') throw e; }
  return dir;
}

module.exports = { outside, inside, leaves, stays, isAway, placeOf, folder, beside, write, isAltered, change, edit, move, create, append, unkept };
