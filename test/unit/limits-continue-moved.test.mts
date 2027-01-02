// "Continue after the limit resets" for one tab: its own setting and its timer go with the tab when the terminal is started again
// under a new id (plugins/limits/continue.js), and a file of limits that holds no object (plugins/limits/main.js).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vite-plus/test';
import { removeFolder } from '../remove-folder.ts';

const need = createRequire(import.meta.url);
const make = need('../../plugins/limits/continue.js') as (ctx: unknown, opts: unknown) => any;
const { readCodex } = need('../../plugins/limits/main.js') as { readCodex: (dir: string) => any };

const dirs: string[] = [];
const folder = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-limits-moved-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => dirs.forEach(removeFolder));

type Tab = { sid: string; kind: string; title: string; alive: boolean; codexSessionId?: string };
const codex = (sid: string, more: Partial<Tab> = {}): Tab => ({
  sid,
  kind: 'codex',
  title: 'Codex',
  alive: true,
  ...more,
});
let projects = 0;
/** The window of a project with one Codex tab `old` that has a setting and a timer of its own. */
async function start() {
  const dir = folder();
  const id = `moved-${++projects}`;
  const dataDir = path.join(dir, 'plugins-data', 'limits');
  fs.mkdirSync(dataDir, { recursive: true });
  let bag: any = {};
  let answer: any = { tabs: [codex('old')], waiting: [], moved: {} };
  const c = make(
    {
      dataDir,
      project: { id, name: 'shop', path: dir },
      log: () => {},
      settings: { get: () => structuredClone(bag), set: (v: unknown) => (bag = structuredClone(v)) },
      terminals: async () => answer,
      onState: () => () => {},
      send: () => true,
    },
    { manual: true },
  );
  await c.refresh();
  await c.tabSet({ sid: 'old', on: true, text: 'Go on here' });
  await c.timerSet({ sid: 'old', on: true, min: 90, text: 'Look' });
  return {
    /** The daemon was started again: these tabs are there now. */
    now: async (tabs: Tab[], moved: Record<string, string> = {}) => {
      answer = { tabs, waiting: [], moved };
      return (await c.refresh()).tabs as any[];
    },
    kept: () => Object.keys(bag.continueTabs ?? {}).map((k) => k.slice(id.length + 1)),
  };
}

it('a Codex tab without a conversation number keeps its setting and its timer under the new id', async () => {
  const w = await start();
  const [tab] = await w.now([codex('new')], { old: 'new' });
  expect(tab).toMatchObject({ sid: 'new', on: true, text: 'Go on here', timer: { on: true, min: 90, text: 'Look' } });
  expect(w.kept()).toEqual(['new']);
});

it('of two Codex tabs, each keeps its own', async () => {
  const w = await start();
  const tabs = await w.now([codex('other'), codex('new')], { old: 'new', second: 'other' });
  expect(tabs.map((t) => [t.sid, t.on, t.text])).toEqual([
    ['other', null, ''],
    ['new', true, 'Go on here'],
  ]);
});

it('a tab that the person has closed takes its setting with it: a new tab does not get it', async () => {
  const w = await start();
  const [tab] = await w.now([codex('fresh')]);
  expect([tab.on, tab.text]).toEqual([null, '']);
  expect(w.kept()).toEqual([]);
});

it('a file of the limits of Codex without an object in it: no data, and no error', () => {
  const dir = folder();
  for (const text of ['null', '7', '"x"']) {
    fs.writeFileSync(path.join(dir, 'codex-rate-limits.json'), text);
    expect(readCodex(dir)).toMatchObject({ source: 'codex', status: 'no_data', reason: 'bad_file', rate_limits: null });
  }
});
