// divergence: D-012 (docs/answers-03-r30.md §3, §4). The next daemon gets its channel on the command line, and
// leaves with the crashed line before it opens a pipe or writes a file of the data folder when the channel cannot be told.
//
// The bundle is copied into a folder laid out as an installed app (resources/app/dist, package.json one level up):
// "installed" is known by the folder. No daemon is left behind: every case ends in exit code 1 before the pipe.
// The prereleases -2 … -4 are the first case: the window says `next`, the package.json the daemon reads says stable.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import { DATA, PIPE, ROOT, teardown } from '../harness.ts';

const guard = createRequire(import.meta.url)('../../guard.cjs');
const BUNDLE = path.join(ROOT, 'dist', 'daemon-next.cjs');
// The copies lie inside the folder of this test file: the harness makes it before the first test and removes it in
// teardown. A folder of its own made on import would stay behind when every test here is skipped.
const base = path.join(DATA, 'apps');
let n = 0;

/** Starts a copy of the bundle laid out as an installed app (or as a source tree) and waits for it to leave. */
function run(o: { pkg: string | null; args: string[]; installed?: boolean; env?: Record<string, string> }) {
  const app = path.join(base, String(++n), ...(o.installed === false ? ['tree'] : ['resources', 'app']));
  fs.mkdirSync(path.join(app, 'dist'), { recursive: true });
  const file = path.join(app, 'dist', 'daemon-next.cjs');
  fs.copyFileSync(BUNDLE, file);
  if (o.pkg !== null) fs.writeFileSync(path.join(app, 'package.json'), o.pkg);
  const data = path.join(DATA, `arg-${n}`);
  const env: Record<string, string | undefined> = { ...process.env, KERMACH_PIPE: PIPE, KERMACH_DATA: data, ...o.env };
  // The shared guard of every entry point: this file starts the daemon itself, not through startDaemon.
  guard.assertIsolated({ pipe: env.KERMACH_PIPE, data: env.KERMACH_DATA, appdata: env.APPDATA }, 'channel-arg');
  const r = spawnSync(process.execPath, [file, ...o.args], {
    env,
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
  });
  const journal = path.join(data, 'logs', 'daemon.log');
  return {
    status: r.status,
    stderr: String(r.stderr),
    journal: fs.existsSync(journal) ? fs.readFileSync(journal, 'utf8') : '',
    files: fs.existsSync(data) ? fs.readdirSync(data).sort() : [],
  };
}

describe.runIf(fs.existsSync(BUNDLE))('the next daemon and the channel of its command line', { timeout: 60000 }, () => {
  afterAll(async () => {
    await teardown();
  });

  it('an installed daemon told `next` whose package.json says stable leaves before the pipe', () => {
    const r = run({ pkg: '{"name":"kermach"}', args: ['--channel', 'next'] });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^упал: the command line names the channel next, package\.json names stable$/m);
    expect(r.journal).toMatch(/\] упал: the command line names the channel next, package\.json names stable\n$/);
    // Only the journal: no key, no hook settings, no sessions.
    expect(r.files).toEqual(['logs']);
    expect(r.journal).not.toMatch(/слушаю/);
  });

  it('an installed daemon whose package.json cannot be parsed leaves before the pipe', () => {
    const r = run({ pkg: '{ not json', args: [] });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^упал: cannot read package\.json: /m);
    expect(r.files).toEqual(['logs']);
    expect(r.journal).not.toMatch(/слушаю/);
  });

  it('an installed daemon without a package.json leaves before the pipe, whatever KERMACH_CHANNEL says', () => {
    const r = run({ pkg: null, args: [], env: { KERMACH_CHANNEL: 'next' } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^упал: cannot read package\.json: /m);
    expect(r.journal).not.toMatch(/слушаю/);
  });

  it('an unknown word on the command line is «упал», not stable', () => {
    const r = run({ pkg: '{"channel":"next"}', args: ['--channel', 'beta'] });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^упал: the command line names an unknown channel: beta$/m);
    expect(r.journal).not.toMatch(/слушаю/);
  });

  it('with no data folder named, nothing is written anywhere: stderr only', () => {
    // An APPDATA of the test's own: were the daemon to pick a folder, it would be there, never in the real one.
    const appdata = path.join(base, 'appdata');
    fs.mkdirSync(appdata, { recursive: true });
    const r = run({ pkg: '{}', args: ['--channel', 'next'], env: { KERMACH_DATA: '', APPDATA: appdata } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^упал: the command line names the channel next/m);
    expect(r.files).toEqual([]);
    expect(fs.readdirSync(appdata)).toEqual([]);
  });

  it('an installed daemon whose command line and package.json agree gets past the channel', () => {
    // The copy has no node_modules, so it stops at the first native module — after the channel, and that is the point.
    const r = run({ pkg: '{"channel":"next"}', args: ['--channel', 'next'], env: { KERMACH_CHANNEL: '' } });
    expect(r.stderr).not.toMatch(/channel|package\.json/);
    expect(r.journal).not.toMatch(/channel|package\.json/);
    expect(r.journal).toMatch(/упал: модуль .* не загрузился/);
  });

  // divergence: D-012, the working-tree rule (docs/answers-03-r30-2.md §2). The one case of the suite that starts a
  // daemon with no pipe and no data folder named: `guard.unnamedChild` lets it through with an APPDATA of its own
  // and with the refusal of the real pipes in the child, so a daemon that did not refuse still reaches nothing.
  describe('a working tree that nobody told its channel', () => {
    /** A copy of the bundle laid out as a working tree (no resources/app), started with nothing that aims it. */
    const tree = (keep: { KERMACH_CHANNEL?: 'next' | 'stable' }) => {
      const home = path.join(base, `tree-${++n}`);
      const appdata = path.join(home, 'appdata');
      fs.mkdirSync(path.join(home, 'dist'), { recursive: true });
      fs.mkdirSync(appdata, { recursive: true });
      const file = path.join(home, 'dist', 'daemon-next.cjs');
      fs.copyFileSync(BUNDLE, file);
      // The package.json of this branch: no "channel" field.
      fs.writeFileSync(path.join(home, 'package.json'), '{"name":"kermach"}');
      const r = spawnSync(process.execPath, [file], {
        env: guard.unnamedChild(process.env, appdata, keep),
        encoding: 'utf8',
        timeout: 20000,
        windowsHide: true,
      });
      const journal = path.join(appdata, 'Kermach', 'logs', 'daemon.log');
      return {
        status: r.status,
        stderr: String(r.stderr),
        made: fs.readdirSync(appdata),
        journal: fs.existsSync(journal) ? fs.readFileSync(journal, 'utf8') : '',
      };
    };

    it('refuses with one line and code 1, and makes no folder: neither variable is set', () => {
      const r = tree({});
      expect(r.status).toBe(1);
      expect(r.stderr).toBe('упал: из рабочего дерева канал не задан: KERMACH_CHANNEL=next или stable\n');
      // No data folder — not the stable one, not the next one — and so no key, no hook settings, no journal.
      expect(r.made).toEqual([]);
    });

    it('goes past the channel when KERMACH_CHANNEL names stable', () => {
      // The copy has no node_modules: it stops at the first native module, after the channel and before the pipe.
      const r = tree({ KERMACH_CHANNEL: 'stable' });
      expect(r.stderr).not.toMatch(/канал не задан/);
      expect(r.made).toEqual(['Kermach']);
      expect(r.journal).toMatch(/упал: модуль .* не загрузился/);
      expect(r.journal).not.toMatch(/слушаю/);
    });
  });
});
