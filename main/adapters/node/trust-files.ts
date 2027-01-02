// The file-system edge of the trust in folders (main/folder-trust.ts), behind its port `TrustFiles`. Every call here waits for
// the disk: which of them may go to a server is decided in folder-trust.ts.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as dirAlive from '../../dir-alive.ts';
import { realPath } from './real-path.ts';
import type { TrustFiles } from '../../folder-trust.ts';

const codeOf = (e: unknown): string => String((e as NodeJS.ErrnoException | null)?.code || '');
const none = (e: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(codeOf(e));

/** An antivirus, an indexer or another process that writes holds a file for a moment. */
function patient<T>(f: () => T): T {
  for (let i = 0; ; i++) {
    try {
      return f();
    } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(codeOf(e))) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** Whole under a name of its own first: a reader never sees a half. @param put takes it to its place */
function whole<T>(file: string, text: string, put: (tmp: string) => T): T {
  const tmp = `${file}.${randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(tmp, text);
    return put(tmp);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // held for a moment: what was asked for is done, and nobody reads this name
    }
  }
}

export const trustFiles: TrustFiles = {
  read: (file, max) =>
    patient(() => {
      try {
        if (max && fs.statSync(file).size > max) throw new Error(`more than ${max} bytes`);
        return fs.readFileSync(file, 'utf8');
      } catch (e) {
        if (none(e)) return null;
        throw e;
      }
    }),
  replace: (file, text) => whole(file, text, (tmp) => patient(() => fs.renameSync(tmp, file))),
  create: (file, text) =>
    whole(file, text, (tmp) => {
      try {
        // Unlike a rename, a link does not take the place of a file that is there.
        fs.linkSync(tmp, file);
      } catch (e) {
        if (codeOf(e) === 'EEXIST') return;
        // A disk without links, a memory stick for one.
        try {
          fs.writeFileSync(file, text, { flag: 'wx' });
        } catch (e2) {
          if (codeOf(e2) !== 'EEXIST') throw e2;
        }
      }
    }),
  kind: (p, follow) => {
    try {
      const st = follow ? fs.statSync(p) : fs.lstatSync(p);
      return st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : 'file';
    } catch (e) {
      // Something is there that does not let itself be looked at.
      return none(e) ? '' : 'file';
    }
  },
  head: (file, bytes) => {
    let fd = -1;
    try {
      fd = fs.openSync(file, 'r');
      const buf = Buffer.alloc(bytes);
      return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, bytes, 0));
    } catch {
      return '';
    } finally {
      if (fd >= 0) fs.closeSync(fd);
    }
  },
  real: (p) => {
    try {
      return realPath(p);
    } catch {
      return null;
    }
  },
  home: () => os.homedir(),
  alive: (dir) => dirAlive.ok(dir),
  reach: (dir) => dirAlive.state(dir),
  now: () => Date.now(),
};
