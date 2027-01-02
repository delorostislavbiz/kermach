// "Cache warm-up" in the menu of a Claude tab (main/terminals/handlers.ts `warm`, the build as the app loads it): the daemon
// is told, and the saved tab keeps it, so that it is on again after a restart. The daemon is a stand-in, nothing is started.
import '../unit/test-names.ts';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, expect, it } from 'vite-plus/test';
// Stands Electron in before main is loaded.
import './projects-window-harness.ts';

const require = createRequire(import.meta.url);
const handlers = require('../../dist/main/terminals/handlers.js') as typeof import('../../main/terminals/handlers.ts');
const shared = require('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');
const tabs = require('../../dist/main/tabs.js') as typeof import('../../main/tabs.ts');
const projects = require('../../dist/main/projects.js') as typeof import('../../main/projects.ts');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-warm-switch-')));
const DATA = path.join(work, 'data');
const PROJECT = { id: projects.projectId(work), path: work };
const log = () => {};
afterAll(() => {
  tabs.flush();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** The daemon: its tabs, and what it was asked to change. */
let sessions: any[] = [];
let updates: any[] = [];
let refusal = '';
const daemon = {
  on: () => {},
  off: () => {},
  request: async (cmd: string, a: any) => {
    if (cmd === 'list') return { sessions };
    if (refusal) throw new Error(refusal);
    updates.push([cmd, a]);
    return {};
  },
};
const on = handlers.start({ dataDir: DATA, log, daemon: Promise.resolve(daemon) } as any, {
  fromId: () => null,
  projectWindows: () => [],
  windowOf: () => null,
  onQuit: () => {},
  emit: (() => {}) as any,
})!;

let count = 0;
/** A live tab of the project, saved as the window saves it. */
const aTab = (kind: string, runs = '') => {
  const sid = `s${++count}`;
  sessions.push({ sid, project: work, meta: { kind }, runs, createdAt: '2027-01-01' });
  tabs.add(DATA, PROJECT.id, { sid, kind, title: 'a tab' }, log);
  return sid;
};
/** The saved tab, from the file. */
const saved = (sid: string) => {
  tabs.flush();
  return JSON.parse(fs.readFileSync(tabs.fileOf(DATA, PROJECT.id), 'utf8')).tabs.find((t: any) => t.sid === sid);
};
beforeEach(() => {
  sessions = [];
  updates = [];
  refusal = '';
  shared.state.client = daemon as any;
});

it('on and off go to the daemon and into the saved tab', async () => {
  const sid = aTab('claude');
  expect(await on.warm(PROJECT, sid, true)).toEqual({ ok: true });
  expect(updates).toEqual([['update', { sid, meta: { warm: '1' } }]]);
  expect(saved(sid)).toMatchObject({ title: 'a tab', warm: '1' });
  expect(await on.warm(PROJECT, sid, false)).toEqual({ ok: true });
  expect(updates.at(-1)).toEqual(['update', { sid, meta: { warm: null } }]);
  expect(saved(sid)).toMatchObject({ title: 'a tab' });
  expect(saved(sid)).not.toHaveProperty('warm');
});

it('a terminal where the person started claude may have it, a plain one may not', async () => {
  const [byHand, plain] = [aTab('shell', 'claude'), aTab('shell')];
  expect(await on.warm(PROJECT, byHand, true)).toEqual({ ok: true });
  expect(await on.warm(PROJECT, plain, true)).toEqual({ error: expect.stringContaining('claude') });
  expect(updates.map(([, a]) => a.sid)).toEqual([byHand]);
  expect(saved(plain)).not.toHaveProperty('warm');
});

it('a refusal of the daemon comes back as its text, and the saved tab stays', async () => {
  const sid = aTab('claude');
  refusal = 'the daemon is leaving';
  expect(await on.warm(PROJECT, sid, true)).toEqual({ error: 'the daemon is leaving' });
  expect(saved(sid)).not.toHaveProperty('warm');
});

it('a tab that is not there is an error, not a success', async () => {
  expect(await on.warm(PROJECT, 'gone', true)).toEqual({ error: expect.stringContaining('gone') });
  expect(updates).toEqual([]);
});
