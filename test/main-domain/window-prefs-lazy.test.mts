// main/window-prefs.ts is not on main's path to the first window (docs/answers-05-s4 owners' word of 16.12, item 1):
// main/settings.ts registers prefs:* and settings:first at the start, but loads the module at the first of those calls,
// as the module itself reaches its file only at the first call. The built modules (dist/main) run in a node process of
// their own (a clean require cache). Run `vp pack -F main` first.
import '../unit/test-names.ts';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-prefs-lazy-'));
afterAll(() => removeFolder(tmp));

describe('main/settings.ts: window-prefs.ts at the first call', () => {
  // divergence: D-036
  it('the registration does not load window-prefs.js; the first prefs:get does, and answers the defaults', () => {
    const r = spawnSync(process.execPath, [path.join(HERE, 'window-prefs-lazy-driver.cjs'), ROOT, tmp], {
      encoding: 'utf8',
      timeout: 30000,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', KERMACH_DATA: tmp },
    });
    expect(r.status, r.stderr).toBe(0);
    const v = JSON.parse(String(r.stdout).trim().split('\n').pop() || '{}');
    expect(v.afterRegister).toBe(false);
    expect(v.afterFirstCall).toBe(true);
    expect(v.prefs).toEqual({ imported: false, sideOff: {}, grpOff: {} });
  });
});
