// The counts of a project say what the rule "who needs the person" says (main/tab-need.ts, plan 1.5.0 §4.3 point 2): the
// answer of projects:list from main's real handler, and the lanes of the Dashboard over the same tabs. The stand is
// test/main-domain/projects-window-harness.ts: a temporary data folder, no window; the daemon is a list of sessions.
import '../unit/test-names.ts';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { fromProjectsWindow, misfit, serveProjectsWindow } from './projects-window-harness.ts';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const sound = require('../../dist/main/sound.js') as typeof import('../../main/sound.ts');
const projects = require('../../dist/main/projects.js') as typeof import('../../main/projects.ts');
const { laneOf } = require('../../plugins/dashboard/collect.js') as {
  laneOf: (tabs: readonly object[]) => { lane: string };
};

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-need-counts-'));
const DIR = path.join(root, 'alpha');
const ID = projects.projectId(DIR);

type Session = { sid: string; state: string; unseen?: boolean; reply?: { ask: string }; hidden?: boolean };
let sessions: Session[] = [];
const daemon = Object.assign(new EventEmitter(), {
  request: async () => ({
    sessions: sessions.map(({ hidden, ...s }) => ({ ...s, project: DIR, meta: { kind: 'claude', hidden } })),
  }),
});

let stand: Awaited<ReturnType<typeof serveProjectsWindow>>;
const counted = async () => {
  const a = (await stand.call('projects:list', fromProjectsWindow())) as {
    counts: Record<string, number>;
    states: Record<string, Record<string, number>>;
    bg: Record<string, number>;
  };
  expect(misfit('projects:list', a)).toBe('');
  return { tabs: a.counts[ID] ?? 0, states: a.states[ID] ?? {}, bg: a.bg[ID] ?? 0 };
};
/** The lane the Dashboard gives the same tabs. */
const lane = () =>
  laneOf(sessions.map((s) => ({ kind: 'claude', title: s.sid, at: 1, ...s, hushed: sound.isHushed(s.sid) }))).lane;

beforeAll(async () => {
  stand = await serveProjectsWindow({
    dataDir: path.join(root, 'data'),
    projects: [],
    daemon: daemon as unknown as NonNullable<Parameters<typeof serveProjectsWindow>[0]['daemon']>,
  });
});
beforeEach(() => {
  sessions = [];
  sound.hush('a', false);
});
afterAll(() => {
  try {
    removeFolder(root);
  } catch {
    // a file still held on Windows: the system cleans its temporary folder
  }
});

describe('one rule for every count', () => {
  it('a tab that waits is counted as waiting; its question with the main session, as working', async () => {
    sessions = [{ sid: 'a', state: 'waiting' }];
    expect(await counted()).toEqual({ tabs: 1, states: { waiting: 1 }, bg: 0 });
    expect(lane()).toBe('wait');
    sound.hush('a', true);
    expect(await counted()).toEqual({ tabs: 1, states: { working: 1 }, bg: 0 });
    expect(lane()).toBe('work');
  });
  it('an answer that ended with a question waits until the tab is opened', async () => {
    sessions = [{ sid: 'a', state: 'done', unseen: true, reply: { ask: 'Go on?' } }];
    expect(await counted()).toEqual({ tabs: 1, states: { waiting: 1 }, bg: 0 });
    expect(lane()).toBe('wait');
    sessions = [{ sid: 'a', state: 'done', reply: { ask: 'Go on?' } }];
    expect(await counted()).toEqual({ tabs: 1, states: { done: 1 }, bg: 0 });
    expect(lane()).toBe('quiet');
  });
  it('a tab in the background is counted by its state only when it needs the person', async () => {
    sessions = [{ sid: 'a', state: 'working', hidden: true }];
    expect(await counted()).toEqual({ tabs: 0, states: {}, bg: 1 });
    expect(lane()).toBe('quiet');
    sessions = [{ sid: 'a', state: 'error', hidden: true }];
    expect(await counted()).toEqual({ tabs: 0, states: { error: 1 }, bg: 0 });
    expect(lane()).toBe('wait');
  });
});
