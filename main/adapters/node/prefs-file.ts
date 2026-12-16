// The file edge of the window preferences (main/window-prefs.ts, Migration 05): window-prefs.json read whole, and written
// the way settings.json is, the whole file to .tmp, then a rename. Loaded at the first read or write; the layer test
// (test/unit/main-layers.test.mts) lets `fs` be imported here.
import fs from 'node:fs';
import type { PrefsFile } from '../../window-prefs.ts';

export const prefsFile: PrefsFile = {
  read: (file) => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  },
  write: (file, text) => {
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
  },
};
