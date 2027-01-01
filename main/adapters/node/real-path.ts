// The real path of a folder, for main/worktree.ts and the trust in folders (trust-files.ts).
import fs from 'node:fs';

/**
 * Some disks do not tell it (a disk in memory). Then on Windows node goes through the links itself, as in plugins/credits/copy.js.
 * A path that is not there throws at once.
 */
export function realPath(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code || '';
    if (process.platform !== 'win32' || ['ENOENT', 'ENOTDIR'].includes(code)) throw e;
    return fs.realpathSync(p);
  }
}
