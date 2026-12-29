// The file-system edge of the copies for the cards of the roadmap: the calls main/pilot-copies.ts needs, behind its port `Folders`.
import fs from 'node:fs';
import type { Folders } from '../../pilot-copies.ts';

export const folders: Folders = {
  list: async (dir) =>
    (await fs.promises.readdir(dir, { withFileTypes: true })).map((x) => ({ name: x.name, folder: x.isDirectory() })),
  size: async (file) => {
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile()) return null;
      await fs.promises.access(file, fs.constants.R_OK);
      return st.size;
    } catch {
      return null;
    }
  },
};
