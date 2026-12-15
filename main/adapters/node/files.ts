// The file-system edge of the key owner check of notify.ts (Migration 04 part B, item 22): the one call it needs, behind
// the port `KeyFiles`. notify.ts loads this file at its first use; the layer test (test/unit/main-layers.test.mts) lets
// `fs` be imported here, as `electron` is imported in adapters/electron/.
import fs from 'node:fs';
import type { KeyFiles } from '../../notify.ts';

export const files: KeyFiles = {
  exists: (file) => fs.existsSync(file),
};
