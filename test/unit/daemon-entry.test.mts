// Which daemon file the client starts: KERMACH_DAEMON_ENTRY is for tests of another daemon build, never for an installed app.
import { describe, it, expect } from 'vite-plus/test';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { daemonEntry } = require('../../daemon/client.js');
const HERE = fileURLToPath(import.meta.url);
const DEV = path.join('C:', 'work', 'kermach', 'daemon');
const INSTALLED = path.join(
  'C:',
  'Users',
  'u',
  'AppData',
  'Local',
  'Programs',
  'Kermach-Next',
  'resources',
  'app',
  'daemon',
);

describe('daemonEntry', () => {
  it('is daemon.js next to the client when the variable is not set', () => {
    expect(daemonEntry({ env: {}, dir: DEV })).toBe(path.join(DEV, 'daemon.js'));
  });
  it('takes an existing absolute file from KERMACH_DAEMON_ENTRY', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE }, dir: DEV })).toBe(HERE);
  });
  it('ignores a relative path and a missing file', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: 'daemon-next.cjs' }, dir: DEV })).toBe(
      path.join(DEV, 'daemon.js'),
    );
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE + '.absent' }, dir: DEV })).toBe(
      path.join(DEV, 'daemon.js'),
    );
  });
  it('ignores the variable in an installed app', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE }, dir: INSTALLED })).toBe(
      path.join(INSTALLED, 'daemon.js'),
    );
  });
});
