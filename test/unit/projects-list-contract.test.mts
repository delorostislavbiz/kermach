// The answer of projects:list in the contract (Migration 05 S5): the shape counts() of main/projects-window.ts builds.
// The baselines only hold empty maps, so the contract left them open; a wrong number there has to be refused.
import { describe, expect, it } from 'vite-plus/test';
import { Schema } from 'effect';
import { operations } from '../../contract/index.ts';

const success = operations().find((o) => o.tag === 'projects:list')?.success as Schema.Codec<unknown>;
const fits = (o: unknown) => Schema.is(success)(o);
const project = { id: 'p1', name: 'One', path: 'D:/one', color: '#fff', icon: 'folder', group: null };
const list = {
  groups: [{ id: 'g1', name: 'Work' }],
  projects: [{ ...project, image: 'data:image/png;base64,AA==', pinned: true, bypass: true }, project],
  counts: { p1: 3 },
  agents: { p1: 2 },
  kinds: { p1: { claude: 2, shell: 1 } },
  states: { p1: { working: 1, waiting: 1 } },
  bg: { p1: 1 },
  collapsed: [],
  mode: 'list',
  section: 'all',
};

describe('projects:list (m05 S5)', () => {
  it('takes the maps counts() builds and the three fields of a project', () => {
    expect(fits(list)).toBe(true);
  });

  it('refuses a count that is not a number', () => {
    for (const k of ['counts', 'agents', 'bg']) expect(fits({ ...list, [k]: { p1: '3' } }), k).toBe(false);
    for (const k of ['kinds', 'states']) expect(fits({ ...list, [k]: { p1: { claude: '3' } } }), k).toBe(false);
  });

  it('refuses a picture, a pin or a bypass of another type', () => {
    for (const bad of [{ image: 1 }, { pinned: 'yes' }, { bypass: 1 }])
      expect(fits({ ...list, projects: [{ ...project, ...bad }] }), JSON.stringify(bad)).toBe(false);
  });
});
