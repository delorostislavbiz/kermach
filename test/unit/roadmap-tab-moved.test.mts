// After a restart of the program the tab of a card can come back under a new id. The checker returns the card for rework:
// its remarks go to that tab, and to no other tab. The checker is a stand-in, the tabs are made up.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-tab-moved-')));

// The checker always finds the work unfinished.
fs.writeFileSync(
  path.join(work, 'checker.js'),
  `process.stdin.resume();
process.stdin.on('end', () => {
  const answer = { verdict: 'нужна доработка', items: [{ criterion: 'x', ok: false, proof: 'a.txt:1' }], remarks: 'ADD THE SECOND LINE' };
  process.stdout.write(JSON.stringify({ type: 'result', result: JSON.stringify(answer), session_id: 'x' }));
});
`,
);
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n\ttemplateDir =\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
// The person's answers about the folders are read here, not on this computer.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = path.join(work, 'data');
process.env.KERMACH_GRADER = path.join(work, 'checker.js');

const roadmap = require('../../plugins/roadmap/main.js');
const board = require('../../plugins/roadmap/board.js');
const rule = require('../../plugins/roadmap/check-close.js');

const opened: any[] = [];
afterEach(async () => {
  for (const w of opened.splice(0)) w.stop('test');
  await new Promise((r) => setTimeout(r, 200));
});
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const TITLE = 't1 Card';
const tab = (sid: string) => ({
  sid,
  kind: 'claude',
  ownTitle: TITLE,
  title: TITLE,
  state: 'done',
  alive: true,
  pid: 1,
});
let made = 0;

/** A window of a project whose card t1 is "done" and was made in the tab "old". `list` is what the program says of the tabs; closed: by kermach roadmap close. */
const openWindow = (list: () => any, closed = false) => {
  const root = path.join(work, `p${++made}`);
  const dir = path.join(root, 'project');
  const cards = path.join(dir, '.kermach', 'roadmap');
  const data = path.join(root, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(cards, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  trustFolders(process.env.KERMACH_DATA, dir);
  fs.writeFileSync(path.join(cards, 'passport.md'), '---\nabout: x\n---\n# P\n');
  fs.writeFileSync(path.join(cards, 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: x\n');
  const file = path.join(cards, 't1.md');
  fs.writeFileSync(
    file,
    '---\nid: t1\nphase: f1\nstatus: готово\nagent: claude\ndepends: []\ncreated: 2026-11-30 10:00\nclosed: 2026-12-01 10:00\n---\n# Card\nЧто сделать: x\nЗачем: y\nКак проверить: x\n\n## Что сделано\nx\n',
  );
  for (const a of [
    ['init', '-q'],
    ['add', '-A'],
    ['commit', '-q', '-m', 'start'],
  ])
    execFileSync('git', a, { cwd: dir, stdio: 'pipe', windowsHide: true });
  const key = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
  let bag: any = { runs: { [key]: { t1: { sid: 'old', started: 1, title: TITLE, kind: 'claude' } } } };
  if (closed) rule.closedHere(data, dir, board.oneCard(dir, 't1'));
  const typed: Record<string, string> = {};
  const w = roadmap({
    project: { path: dir, id: 'p' },
    dataDir: data,
    log: () => {},
    send: () => true,
    notify: () => {},
    settings: { get: () => bag, set: (v: any) => (bag = v) },
    terminals: async () => list(),
    onState: () => () => {},
    openTab: async () => ({ error: 'no' }),
    readTab: async () => ({ text: '' }),
    writeTab: async (sid: string, text: string) => {
      typed[sid] = (typed[sid] ?? '') + text;
      return { ok: true };
    },
    showTab: () => {},
    agents: () => [],
  });
  opened.push(w);
  w.handle('sync');
  const status = () => /^status: (.*)$/m.exec(fs.readFileSync(file, 'utf8'))![1];
  return { typed, status, run: () => bag.runs[key]?.t1 };
};
const until = (fn: () => void) => vi.waitFor(fn, { timeout: 25_000, interval: 50 });

describe('the remarks of the checker after a restart of the program', { timeout: 60_000 }, () => {
  it('go to the tab under its new id, and the agent works on', async () => {
    const w = openWindow(() => ({ tabs: [tab('new')], waiting: [], moved: { old: 'new' } }));
    await until(() => expect(w.status()).toBe('в работе'));
    expect(w.typed.new).toContain('ADD THE SECOND LINE');
    expect(w.run().sid).toBe('new');
  });

  it('wait for a tab that is still coming back', async () => {
    let back = false;
    let asked = 0;
    const w = openWindow(() => {
      asked++;
      return back ? { tabs: [tab('new')], waiting: [], moved: { old: 'new' } } : { tabs: [], waiting: ['old'] };
    }, true);
    // The check has ended when the program looks for the tab again and again.
    await until(() => expect(w.run().grade?.st).toBe('run'));
    const before = asked;
    await until(() => expect(asked).toBeGreaterThan(before + 1));
    expect(w.status()).toBe('готово');
    back = true;
    await until(() => expect(w.status()).toBe('в работе'));
    expect(w.typed.new).toContain('ADD THE SECOND LINE');
  });

  it('never go to another tab with the same name', async () => {
    const w = openWindow(() => ({ tabs: [tab('other')], waiting: [] }));
    await until(() => expect(w.status()).toBe('ждёт ответа'));
    expect(w.typed).toEqual({});
  });
});
