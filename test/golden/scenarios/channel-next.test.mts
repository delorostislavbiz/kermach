// Golden scenario (plan 6.3, 5.3): a daemon of channel `next` keeps its data in its own folder and never looks at what
// the stable app or the old TERMINALUS left. The data folder is not given here (KERMACH_DATA is empty): the daemon picks
// it itself under a temporary APPDATA. The pipe stays the isolated one of the test; the names of the pipes by channel
// are covered by test/unit/channel.test.mts.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IMPL, keepJournalsOf, PIPE, sleep, startDaemon, teardown, waitFor } from '../harness.ts';
import { removeFolder } from '../../remove-folder.ts';

const APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-golden-appdata-'));
const OWN = path.join(APPDATA, 'Kermach-Next');
// The daemon of this file picks its own data folder: its journal is kept when a test fails.
keepJournalsOf(OWN);
const LOG = path.join(OWN, 'logs', 'daemon.log');
const log = (): string => {
  try {
    return fs.readFileSync(LOG, 'utf8');
  } catch {
    return '';
  }
};

describe(`channel next (${IMPL})`, { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
    try {
      removeFolder(APPDATA);
    } catch {
      // a folder in TEMP
    }
  });

  it('own data folder; the folders of the stable app and of old TERMINALUS are not touched; idle exit with code 0', async () => {
    // What a stable app and the old name would have left.
    for (const name of ['Kermach', 'TERMINALUS']) {
      fs.mkdirSync(path.join(APPDATA, name));
      fs.writeFileSync(path.join(APPDATA, name, 'sessions.json'), `{"mark":"${name}"}`);
    }
    const d = startDaemon({ env: { KERMACH_CHANNEL: 'next', KERMACH_DATA: '', APPDATA, KERMACH_IDLE_MS: '1500' } });
    expect(await waitFor(() => log().includes(`слушаю ${PIPE}`), 15000, 100)).toBe(true);
    // Nobody connects: the daemon leaves by itself.
    const code = await Promise.race([d.exited, sleep(20000).then(() => 'still running')]);
    expect(code).toBe(0);
    expect(log()).toContain('нет ни терминалов, ни окон — выхожу');
    // It never looked for a daemon on the old pipe.
    expect(log()).not.toMatch(/стар(ом|ый) канал/);
    expect(log()).not.toMatch(/необработанная ошибка|упал:/);
    // Only its own folder appeared; the other two are as they were.
    expect(fs.readdirSync(APPDATA).sort()).toEqual(['Kermach', 'Kermach-Next', 'TERMINALUS']);
    for (const name of ['Kermach', 'TERMINALUS']) {
      expect(fs.readdirSync(path.join(APPDATA, name))).toEqual(['sessions.json']);
      expect(fs.readFileSync(path.join(APPDATA, name, 'sessions.json'), 'utf8')).toBe(`{"mark":"${name}"}`);
    }
  });
});
