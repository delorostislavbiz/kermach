// Which daemon file the client starts: KERMACH_DAEMON_ENTRY is for tests of another daemon build, never for an installed app.
import { describe, it, expect } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
// D-012, the working-tree rule: daemon/client.js loads daemon/protocol.js, and a process of a working tree that names
// neither its channel nor both a pipe and a data folder refuses. This file connects to nothing; it gives test names.
process.env.KERMACH_PIPE = require('../guard.cjs').mintPipe('test');
process.env.KERMACH_DATA = path.join(os.tmpdir(), `kermach-test-unit-${process.pid}`);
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
  it('KERMACH_DAEMON_IMPL=next starts dist/daemon-next.cjs when the bundle exists, also in an installed app', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-entry-'));
    const withBundle = path.join(tmp, 'resources', 'app', 'daemon');
    fs.mkdirSync(withBundle, { recursive: true });
    fs.mkdirSync(path.join(withBundle, '..', 'dist'));
    fs.writeFileSync(path.join(withBundle, '..', 'dist', 'daemon-next.cjs'), '');
    try {
      const next = path.join(withBundle, '..', 'dist', 'daemon-next.cjs');
      expect(daemonEntry({ env: { KERMACH_DAEMON_IMPL: 'next' }, dir: withBundle })).toBe(next);
      expect(daemonEntry({ env: { TERMINALUS_DAEMON_IMPL: 'next' }, dir: withBundle })).toBe(next);
      expect(daemonEntry({ env: { KERMACH_DAEMON_IMPL: 'legacy' }, dir: withBundle })).toBe(
        path.join(withBundle, 'daemon.js'),
      );
      expect(daemonEntry({ env: {}, dir: withBundle })).toBe(path.join(withBundle, 'daemon.js'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it('channel next: the Effect daemon is the default, KERMACH_DAEMON_IMPL=legacy switches back (plan 03 S1)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-entry-'));
    const dir = path.join(tmp, 'resources', 'app', 'daemon');
    fs.mkdirSync(path.join(dir, '..', 'dist'), { recursive: true });
    fs.mkdirSync(dir);
    const next = path.join(dir, '..', 'dist', 'daemon-next.cjs');
    fs.writeFileSync(next, '');
    try {
      expect(daemonEntry({ env: { KERMACH_CHANNEL: 'next' }, dir })).toBe(next);
      expect(daemonEntry({ env: {}, dir, channel: 'next' })).toBe(next);
      expect(daemonEntry({ env: { KERMACH_CHANNEL: 'next', KERMACH_DAEMON_IMPL: 'legacy' }, dir })).toBe(
        path.join(dir, 'daemon.js'),
      );
      // The stable channel keeps the legacy daemon unless it is asked for the Effect one.
      expect(daemonEntry({ env: { KERMACH_CHANNEL: '' }, dir })).toBe(path.join(dir, 'daemon.js'));
      expect(daemonEntry({ env: {}, dir, channel: '' })).toBe(path.join(dir, 'daemon.js'));
      expect(daemonEntry({ env: { KERMACH_CHANNEL: 'other' }, dir })).toBe(path.join(dir, 'daemon.js'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it('channel next without the bundle stays on legacy', () => {
    expect(daemonEntry({ env: { KERMACH_CHANNEL: 'next' }, dir: DEV })).toBe(path.join(DEV, 'daemon.js'));
  });
  it('KERMACH_DAEMON_IMPL=next without the bundle stays on legacy', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_IMPL: 'next' }, dir: DEV })).toBe(path.join(DEV, 'daemon.js'));
  });
  it('ignores the variable in an installed app', () => {
    expect(daemonEntry({ env: { KERMACH_DAEMON_ENTRY: HERE }, dir: INSTALLED })).toBe(
      path.join(INSTALLED, 'daemon.js'),
    );
  });
});
