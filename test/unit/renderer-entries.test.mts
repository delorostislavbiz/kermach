// The two entries of the new pages (docs/answers-05-s4.md §2, D-036): only the project page runs the one-time import of
// the four preferences. The keys are the project window's alone, and the projects window flips first (plan S5): if the
// projects page imported, the mark would be set for weeks while the legacy project page goes on writing localStorage.
// The start of each entry runs on the fake bridge (renderer/next/src/adapter/fake.ts) with a storage that has the
// carry-over mark and one key, so the import is due.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect } from 'effect';
import { makeFake } from '../../renderer/next/src/adapter/fake.ts';
import { firstReadOf } from '../../renderer/next/src/first-read.ts';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'renderer', 'next', 'src');
const PREFS = { imported: false, sideOff: {}, grpOff: {} };

/** A storage of the scheme's origin after the carry-over, with one of the four keys. */
const storage = (): Storage => {
  const m = new Map<string, string>([
    ['kermach.legacy', '1'],
    ['kermach.rightWidth', '410'],
  ]);
  return {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  };
};

/** The fake bridge: settings:first gives the preferences even when not asked (the page must not import anyway). */
const fake = () =>
  makeFake({
    'settings:first': () => ({ look: null, dict: null, version: '1.1.1', prefs: PREFS }),
    'prefs:import': () => ({ imported: true, prefs: { ...PREFS, imported: true, rightWidth: 410 } }),
  });

const run = async (page: 'Project' | 'Projects') => {
  const f = fake();
  const first = await Effect.runPromise(firstReadOf(page, storage()).pipe(Effect.provide(f.layer)));
  return { first, calls: f.calls };
};

describe('renderer/next: which entry imports the preferences (D-036)', () => {
  // divergence: D-036
  it('the projects page asks no prefs part and never calls prefs:import', async () => {
    const { calls } = await run('Projects');
    expect(calls.map((c) => c.ch)).toEqual(['settings:first']);
    const ask = calls[0]?.args[0] as { parts?: string[] } | undefined;
    expect(ask?.parts, 'the projects page names its parts').toBeDefined();
    expect(ask?.parts).not.toContain('prefs');
    expect([...(ask?.parts ?? [])].sort()).toEqual(['dict', 'look', 'pages', 'schemes', 'tabIcons', 'version']);
  });

  // divergence: D-036
  it('the project page asks every part, then imports', async () => {
    const { first, calls } = await run('Project');
    expect(calls.map((c) => c.ch)).toEqual(['settings:first', 'prefs:import']);
    const ask = calls[0]?.args[0] as { parts?: string[] } | undefined;
    expect(ask?.parts === undefined || ask.parts.includes('prefs')).toBe(true);
    expect(calls[1]?.args[0]).toEqual({ rightWidth: '410' });
    expect(first?.prefs).toEqual({ ...PREFS, imported: true, rightWidth: 410 });
  });

  // divergence: D-036
  it('each entry starts as its page: project.ts as Project, projects.ts as Projects', () => {
    expect(fs.readFileSync(path.join(SRC, 'project.ts'), 'utf8')).toMatch(
      /\bstart\('Project', \(root, fallback\) => BrowserHost\.mountEffect\(ProjectFrame, /,
    );
    expect(fs.readFileSync(path.join(SRC, 'projects.ts'), 'utf8')).toMatch(
      /\bstart\('Projects', \(root, fallback\) => BrowserHost\.mountEffect\(ProjectsFrame, /,
    );
  });
});
