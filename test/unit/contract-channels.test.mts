// The channel-set test in its first form (docs/main-design.md §1.8): the channels of the contract, by kind, are the
// channels main registers today minus the plugin-owned ones it registers for its plugins (§8.2). Read statically from
// main/*.js (`ipcMain.handle('…'` is an invoke; `ipcMain.on('…'` is a sync read when its listener sets
// `e.returnValue`, a send otherwise), and checked against the refusal sweep of the baseline crooked-ipc, which sends
// every channel main listens to. S6 proper replaces the static read by the run-time one of the app smoke and the
// rule that ipcMain appears only in main/ipc/adapter.ts.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { channels } from '../../contract/index.ts';
import { ADDED_IN_05, GONE_IN_05 } from './new-in-05.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const MAIN = path.join(ROOT, 'main');
/** Plugin-owned channels that main/ registers itself: §8.2. S5 moved the last of them (main/dashboard-window.js). */
const PLUGIN_OWNED_IN_MAIN: string[] = [];
/**
 * The plugin-owned channels of §8.2 that main registered in 1.1.1 and S5 has moved behind plugin:call or into
 * pluginWin:*: main no longer registers them.
 */
const MOVED_BY_S5 = [
  'credits:grants',
  'dashboard:open',
  'dashboard:look',
  'dashboard:dict',
  'dashboard:win',
  'dashboard:list',
  'dashboard:project',
  'dashboard:tab',
];
/** The channels of the plugins' own windows that main serves from S5 (main/plugin-windows.js, §8.3). */
const ADDED_BY_S5 = ['pluginWin:look', 'pluginWin:dict', 'pluginWin:win'];
// Main registers them too (main/settings.ts register), through the adapter.
const ADDED_05 = ADDED_IN_05;

type Kind = 'invoke' | 'send' | 'sync';
const registered = new Map<string, Kind>();
/** A channel served through the adapter: `serveProjects('…'`, `ipc.serveRaw('…'` or `part('plugins')('…'`. */
const ADAPTER_PART = /(?:\bserve[A-Z]\w*|\bpart\('\w+'\))\(\s*'([^']+)'/g;
const contractKind = new Map(
  Object.entries(channels()).flatMap(([k, list]) => list.map((c) => [c, k as Kind] as [string, Kind])),
);
// The JavaScript of main/ and, from Migration 04 S8, its TypeScript, with main/ipc/ (main/ipc/tab-icons.ts).
for (const f of fs
  .readdirSync(MAIN, { recursive: true })
  .map(String)
  .filter((n) => /\.(js|ts)$/.test(n) && !n.endsWith('.d.ts'))) {
  const text = fs.readFileSync(path.join(MAIN, f), 'utf8');
  for (const m of text.matchAll(/ipcMain\.(handle|on)\(\s*'([^']+)'/g)) {
    // The listener's first lines: a sync read sets e.returnValue.
    const body = text.slice(m.index, m.index + 400);
    const kind: Kind = m[1] === 'handle' ? 'invoke' : /returnValue/.test(body) ? 'sync' : 'send';
    registered.set(m[2] as string, kind);
  }
  // A group's part through the adapter (main/ipc/adapter.ts part, S6): `serveProjects('projects:list', …)`, by the
  // contract's kind, which the adapter registers it by.
  for (const m of text.matchAll(ADAPTER_PART)) {
    registered.set(m[1] as string, contractKind.get(m[1] as string) ?? 'invoke');
  }
}
/**
 * The entry of §8.3 that stays outside plugin:call and is served from plugins/browser/main.js until the adapter of S6
 * serves it: read from there the same way.
 */
const SERVED_FROM_PLUGINS = ['browser:picked'];
const fromPlugins = new Map<string, Kind>();
{
  const text = fs.readFileSync(path.join(ROOT, 'plugins', 'browser', 'main.js'), 'utf8');
  for (const m of text.matchAll(/ipcMain\.(handle|on)\(\s*'([^']+)'/g)) {
    if (!SERVED_FROM_PLUGINS.includes(m[2] as string)) continue;
    const body = text.slice(m.index, m.index + 400);
    fromPlugins.set(m[2] as string, m[1] === 'handle' ? 'invoke' : /returnValue/.test(body) ? 'sync' : 'send');
  }
  // Served by the adapter from S6 (main/ipc/adapter.ts part): `part('plugins')('browser:picked', …)`.
  for (const m of text.matchAll(ADAPTER_PART)) {
    if (SERVED_FROM_PLUGINS.includes(m[1] as string))
      fromPlugins.set(m[1] as string, contractKind.get(m[1] as string) ?? 'invoke');
  }
}
/** The plain renames of S5 (test/transcripts/moved.json): the baseline has the channel under its old name. */
const RENAMED = new Map<string, string>(
  (
    JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'transcripts', 'moved.json'), 'utf8')) as Array<
      Record<string, unknown>
    >
  )
    .filter((m) => m.from && !m.args && !m.payload && !m.toKind)
    .map((m) => [`${String(m.kind)} ${String(m.from)}`, String(m.to)]),
);
const sorted = (m: Iterable<[string, string]>) => [...m].map(([c, k]) => `${k} ${c}`).sort();
const contract = Object.entries(channels()).flatMap(([k, list]) => list.map((c) => [c, k] as [string, string]));

describe('contract: the channel set (first form)', () => {
  it("the contract's channels are main's registrations minus the plugin-owned ones, kind by kind", () => {
    expect(registered.size).toBe(97 - MOVED_BY_S5.length + ADDED_BY_S5.length + ADDED_05.length - GONE_IN_05.length);
    // divergence: D-070
    for (const c of GONE_IN_05) expect(registered.has(c)).toBe(false);
    for (const c of [...ADDED_BY_S5, ...ADDED_05]) expect(registered.has(c)).toBe(true);
    const owned = [...registered].filter(([c]) => !PLUGIN_OWNED_IN_MAIN.includes(c));
    expect([...fromPlugins.keys()].sort()).toEqual([...SERVED_FROM_PLUGINS].sort());
    expect(sorted(contract)).toEqual(sorted([...owned, ...fromPlugins]));
  });

  it('the plugin-owned channels left out are the ones §8.2 lists', () => {
    const design = fs.readFileSync(path.join(ROOT, 'docs', 'main-design.md'), 'utf8');
    const s82 = design.slice(design.indexOf('### 8.2'), design.indexOf('### 8.3'));
    for (const c of [...PLUGIN_OWNED_IN_MAIN, ...MOVED_BY_S5]) {
      const [domain, name] = c.split(':') as [string, string];
      expect(
        s82.includes(`\`${c}\``) || (s82.includes(`dashboard 6`) && domain === 'dashboard' && s82.includes(name)),
      ).toBe(true);
      expect(registered.has(c)).toBe(!MOVED_BY_S5.includes(c));
    }
  });

  // The refusal sweep (a data: page) reaches what main listens to at that moment. Five channels are registered later,
  // with a project window (main/project-window.js register: plugin:call through main/plugin-bridge.js:236,
  // project:info, win:icon; main/legacy-storage.js:64 storage:legacy and -done): §1.8 lazy registration. The session's
  // project-window steps reach them.
  it('the crooked sweep of 1.1.1 reached every channel of the contract with the same kind', () => {
    const lines = fs
      .readFileSync(path.join(ROOT, 'test', 'transcripts', 'main', 'crooked-ipc.jsonl'), 'utf8')
      .split('\n');
    const swept = new Set<string>();
    const inSweep = new Set<string>();
    let step = '';
    for (const l of lines) {
      if (!l) continue;
      const r = JSON.parse(l);
      if (r.k === 'step') step = r.name;
      const ch = r.k === 'ipc' ? (RENAMED.get(`${r.kind} ${r.ch}`) ?? r.ch) : '';
      if (r.k === 'ipc') swept.add(`${r.kind} ${ch}`);
      if (r.k === 'ipc' && step === 'refusal-sweep') inSweep.add(`${r.kind} ${ch}`);
    }
    // The channels of 05 are not in 1.1.1 (test/unit/new-in-05.ts).
    const old = sorted(contract).filter((x) => !ADDED_05.includes(x.split(' ')[1] as string));
    expect(old.filter((x) => !swept.has(x))).toEqual([]);
    // browser:picked comes with the browser's register, with a project window too.
    expect(old.filter((x) => !inSweep.has(x))).toEqual([
      'invoke plugin:call',
      'invoke project:info',
      'send browser:picked',
      'send storage:legacy-done',
      'send win:icon',
      'sync storage:legacy',
    ]);
  });
});
