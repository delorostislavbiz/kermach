// The file-system edge of the lists of the cards in a merge: a temporary folder for an index of git, behind the port `TempFolders` of
// main/copy-lists.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TempFolders } from '../../copy-lists.ts';

export const tempFolders: TempFolders = {
  make: (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix)),
  drop: (dir) => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* the system clears its temporary files */
    }
  },
};
