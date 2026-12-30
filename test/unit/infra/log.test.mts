// logs/daemon.log (daemon/next/infra/Log.ts) on the real file system: the line, the rotation, and what happens when
// the file cannot be read or written — nothing: the daemon never stops because of its journal (as in legacy).
import { afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openLog } from '../../../daemon/next/infra/Log.ts';
import { removeFolder } from '../../remove-folder.ts';

let dir = '';
const fresh = (): string => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-log-test-')));
afterEach(() => {
  if (dir) removeFolder(dir);
  dir = '';
});

describe('openLog', () => {
  it('makes the folders and writes a line: the time, the number of the process, the text', () => {
    const file = path.join(fresh(), 'deep', 'logs', 'daemon.log');
    const log = openLog(file);
    // No log yet: nothing to rotate, nothing thrown, nothing made but the folders.
    expect(fs.existsSync(file)).toBe(false);
    log('first');
    log('second\nline');
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n');
    expect(lines[0]).toMatch(
      new RegExp(`^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{3}Z \\[${process.pid}\\] first$`),
    );
    expect(lines[1]).toMatch(new RegExp(`Z \\[${process.pid}\\] second$`));
    expect(lines.slice(2)).toEqual(['line', '']);
  });

  it('a journal over 1 MB becomes daemon.old.log at the opening; a smaller one stays and is added to', () => {
    const file = path.join(fresh(), 'daemon.log');
    fs.writeFileSync(file, 'small\n');
    openLog(file)('more');
    expect(fs.readFileSync(file, 'utf8')).toMatch(/^small\n.* more\n$/);
    expect(fs.existsSync(path.join(dir, 'daemon.old.log'))).toBe(false);

    fs.writeFileSync(file, 'x'.repeat(1024 * 1024 + 1));
    const log = openLog(file);
    expect(fs.statSync(path.join(dir, 'daemon.old.log')).size).toBe(1024 * 1024 + 1);
    expect(fs.existsSync(file)).toBe(false);
    log('new');
    expect(fs.readFileSync(file, 'utf8')).toMatch(/ new\n$/);
    expect(fs.statSync(file).size).toBeLessThan(200);
  });

  it('exactly 1 MB is not rotated', () => {
    const file = path.join(fresh(), 'daemon.log');
    fs.writeFileSync(file, 'x'.repeat(1024 * 1024));
    openLog(file);
    expect(fs.existsSync(path.join(dir, 'daemon.old.log'))).toBe(false);
  });

  it('the journal cannot be written (its name is taken by a folder): a line is dropped, nothing is thrown', () => {
    const file = path.join(fresh(), 'daemon.log');
    fs.mkdirSync(file);
    const log = openLog(file);
    expect(() => log('lost')).not.toThrow();
    expect(() => log('lost again')).not.toThrow();
    expect(fs.statSync(file).isDirectory()).toBe(true);
  });

  it('the rotation fails (the old name is taken by a folder that is not empty): the opening does not throw, the journal goes on', () => {
    const file = path.join(fresh(), 'daemon.log');
    fs.writeFileSync(file, 'x'.repeat(1024 * 1024 + 1));
    fs.mkdirSync(path.join(dir, 'daemon.old.log'));
    fs.writeFileSync(path.join(dir, 'daemon.old.log', 'keep'), 'k');
    let log: (m: string) => void = () => {};
    expect(() => (log = openLog(file))).not.toThrow();
    log('goes on');
    expect(fs.readFileSync(file, 'utf8')).toMatch(/ goes on\n$/);
  });
});
