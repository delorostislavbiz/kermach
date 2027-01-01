// The answers about the folders of a session, in the transcripts (test/transcripts/trust-answers.cjs). divergence: D-106.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { withoutTrust } = req('../transcripts/trust-answers.cjs');
const { adjusted } = req('../transcripts/replay.cjs');

const yes = (from: string, project = '<project1>') => ({ project, answer: 'yes', from, top: '', at: '<time>' });
const MARK = { at: '<time>', projects: 0 };
const run = (files: Record<string, unknown>, root = '<data>') => [
  { k: 'step', name: 'open' },
  { k: 'files', root, files: { 'folder-trust/list-carried.json': MARK, 'settings.json': {}, ...files } },
];
const ALL = [{ id: 'D-106', session: 's', trust: ['person', 'mark'] }];
const left = (records: unknown[], all: unknown[] = ALL) =>
  Object.keys((withoutTrust('s', records, all) as { files: object }[])[1].files);

describe('transcripts: the answers about folders', () => {
  it('only the declared ones are left out; every other record stays, and is red against a baseline that has none', () => {
    expect(left(run({ 'folder-trust/a.json': yes('person') }))).toEqual(['settings.json']);
    for (const other of [
      yes('created'),
      yes('list'),
      yes('person', '<tmp>/elsewhere'),
      { ...yes('person'), answer: 'no' },
      { ...yes('person'), top: '<project1>' },
      { ...yes('person'), more: 1 },
      MARK,
      'half a record',
    ])
      expect(
        left(run({ 'folder-trust/a.json': yes('person'), 'folder-trust/b.json': other })),
        JSON.stringify(other),
      ).toEqual(['settings.json', 'folder-trust/b.json']);
    expect(
      left(run({ 'folder-trust/a.json': yes('person'), 'folder-trust/list-carried.json': { ...MARK, projects: 2 } }), [
        { ...ALL[0], trust: ['person'] },
      ]),
    ).toContain('folder-trust/list-carried.json');
    expect(left(run({ 'other/a.json': yes('person'), 'folder-trust/a.json': yes('person') }))).toContain(
      'other/a.json',
    );
  });
  it('a session with no entry keeps them all, and a declared kind that the run has not is refused', () => {
    const records = run({ 'folder-trust/a.json': yes('person') });
    expect(withoutTrust('another', records, ALL)).toBe(records);
    expect(() => withoutTrust('s', run({}), ALL)).toThrow(/has not: person/);
    expect(() => withoutTrust('s', run({ 'folder-trust/a.json': yes('person') }, '<home>'), ALL)).toThrow(/has not/);
  });
  it('a window that reads that a folder is trusted is left out when it is declared; any other call or answer about it stays', () => {
    const answer = { st: 'yes', project: '<project1>', top: '', ask: '<ask>' };
    const look = { k: 'ipc', win: 'project:<p1>', ch: 'trust:look', kind: 'invoke', args: [null], answer };
    const all = [{ ...ALL[0], trust: ['look'] }];
    const kept = (r: object, of: unknown[] = all) => withoutTrust('s', [look, r], of).includes(r);
    expect(withoutTrust('s', [look, { ...look, win: 'projects', args: ['<p2>'] }], all)).toEqual([]);
    for (const other of [
      { ...look, answer: { ...answer, st: 'no' } },
      { ...look, answer: { ...answer, top: '<project1>' } },
      { ...look, answer: { ...answer, more: 1 } },
      { ...look, answer: { error: 'x' } },
      { ...look, args: ['C:/elsewhere'] },
      { ...look, args: [null, 1] },
      { ...look, win: 'foreign' },
      { ...look, ch: 'trust:answer' },
    ])
      expect(kept(other), JSON.stringify(other)).toBe(true);
    const files = run({ 'folder-trust/a.json': yes('person') });
    expect(withoutTrust('s', [look, ...files], ALL)).toContain(look);
    expect(() => withoutTrust('s', files, all)).toThrow(/has not: look/);
  });
  it('an entry with no kinds, an unknown kind or a step is refused', () => {
    const on = (d: object) => () => adjusted('s', [], [], [{ ...ALL[0], ...d }]);
    expect(on({})).not.toThrow();
    for (const d of [{ trust: [] }, { trust: 'person' }, { trust: ['no'] }, { step: 'open' }, { win: 'w' }])
      expect(on(d), JSON.stringify(d)).toThrow(/"trust" without its kinds/);
  });
});
