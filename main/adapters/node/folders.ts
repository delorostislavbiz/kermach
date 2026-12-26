// The file-system edge of the copies for the cards of the roadmap: the one call main/pilot-copies.ts needs, behind its port `Folders`.
import fs from 'node:fs';
import type { Folders } from '../../pilot-copies.ts';

export const folders: Folders = {
  list: async (dir) =>
    (await fs.promises.readdir(dir, { withFileTypes: true })).map((x) => ({ name: x.name, folder: x.isDirectory() })),
};
