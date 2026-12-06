// The edge of the written document sessions.json (daemon/next/core/protocol.ts, plan 03 S8): what its Schema takes.
import { describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSessionsFile, sessionsFile } from '../../../daemon/next/core/protocol.ts';

const RECORDS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'golden', 'transcripts');

const desc = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  sid: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
  project: 'p',
  title: 't',
  color: '',
  icon: '',
  cwd: 'C:/work',
  file: 'claude.exe',
  args: ['--resume', 'x'],
  meta: { kind: 'claude' },
  createdAt: '2026-12-06T00:00:00.000Z',
  autoTitle: '',
  titleManual: false,
  ...over,
});
const doc = (sessions: unknown, over: Record<string, unknown> = {}): unknown => ({
  v: 1,
  savedAt: '2026-12-06T00:00:01.000Z',
  sessions,
  ...over,
});
const without = (key: string): Record<string, unknown> => {
  const { [key]: _gone, ...rest } = desc();
  return rest;
};

describe('the Schema of sessions.json', () => {
  it('takes the document the daemon writes: no tabs, one, several', () => {
    expect(isSessionsFile(doc([]))).toBe(true);
    expect(isSessionsFile(doc([desc()]))).toBe(true);
    expect(isSessionsFile(doc([desc(), desc({ sid: 'b' })]))).toBe(true);
  });

  it('what the client may send with any type stays open: project, title, color, icon, meta', () => {
    expect(isSessionsFile(doc([desc({ project: ['p'], title: 12, color: null, icon: {}, meta: 'text' })]))).toBe(true);
  });

  it.each([
    'sid',
    'project',
    'title',
    'color',
    'icon',
    'cwd',
    'file',
    'args',
    'meta',
    'createdAt',
    'autoTitle',
    'titleManual',
  ])('a description without %s is refused', (key) => {
    expect(isSessionsFile(doc([without(key)]))).toBe(false);
  });

  it.each([
    ['sid', 5],
    ['cwd', 5],
    ['createdAt', 5],
    ['autoTitle', 5],
    ['titleManual', 'yes'],
    ['args', 'a b'],
    ['args', [1, 'a']],
    ['file', 7],
  ] as [string, unknown][])('%s of another type is refused', (key, value) => {
    expect(isSessionsFile(doc([desc({ [key]: value })]))).toBe(false);
  });

  it.each(['wake', 'env', 'hook', 'prompt', 'reply', 'pid', 'state', 'cmdSecrets'])(
    'what a tab keeps in memory only (%s) is refused in a description',
    (key) => {
      expect(isSessionsFile(doc([desc({ [key]: {} })]))).toBe(false);
    },
  );

  it('the envelope: v is 1, savedAt is a text, sessions is a list, nothing else', () => {
    expect(isSessionsFile(doc([desc()], { v: 2 }))).toBe(false);
    expect(isSessionsFile(doc([desc()], { savedAt: 5 }))).toBe(false);
    expect(isSessionsFile(doc({ a: desc() }))).toBe(false);
    expect(isSessionsFile(doc([desc()], { extra: 1 }))).toBe(false);
    expect(isSessionsFile({ v: 1, sessions: [] })).toBe(false);
    expect(isSessionsFile(null)).toBe(false);
    expect(isSessionsFile([])).toBe(false);
  });

  it('takes what the legacy daemon wrote for a tab (transcripts/crooked-create.json, `saved`), field for field', () => {
    const record = JSON.parse(fs.readFileSync(path.join(RECORDS, 'crooked-create.json'), 'utf8')).saved;
    expect(isSessionsFile(doc([record]))).toBe(true);
    // The same fields in the same order as the description of the daemon.
    expect(Object.keys(record)).toEqual(Object.keys(desc()));
    const built = sessionsFile('2026-12-06T00:00:01.000Z', [record]);
    expect(built.defect).toBe('');
    expect(JSON.stringify(built.doc)).toBe(JSON.stringify(doc([record])));
  });
});

describe('sessionsFile: the one place that builds the document', () => {
  const AT = '2026-12-06T00:00:01.000Z';

  it('by the Schema: the text is byte for byte what legacy writes — `{ v, savedAt, sessions }` as it is', () => {
    const sessions = [desc(), desc({ sid: 'b', title: 12, meta: 'text', args: ['--resume', 'x y'] })];
    const built = sessionsFile(AT, sessions);
    expect(built.defect).toBe('');
    expect(JSON.stringify(built.doc, null, 2)).toBe(JSON.stringify({ v: 1, savedAt: AT, sessions }, null, 2));
    expect(isSessionsFile(built.doc)).toBe(true);
  });

  it('what `meta` holds is not copied and not touched', () => {
    const meta = { kind: 'claude', deep: { list: [1, { a: null }] } };
    const built = sessionsFile(AT, [desc({ meta })]) as { doc: { sessions: { meta: unknown }[] } };
    expect(built.doc.sessions[0]!.meta).toBe(meta);
  });

  it('no tabs', () => {
    expect(sessionsFile(AT, [])).toEqual({ doc: { v: 1, savedAt: AT, sessions: [] }, defect: '' });
  });

  it.each([
    [
      'a field nobody described',
      [desc({ env: { KEY: 'value-of-a-secret' } })],
      'Expected no excess property at ["sessions"][0]["env"]',
    ],
    ['a field of another type', [desc(), desc({ cwd: 5 })], 'Expected string at ["sessions"][1]["cwd"]'],
    ['a field missing', [without('titleManual')], 'Missing key at ["sessions"][0]["titleManual"]'],
    ['a description that is not an object', ['text'], 'Expected object at ["sessions"][0]'],
  ] as [string, unknown[], string][])(
    'not by the Schema (%s): the defect names the place, and the document is the one legacy writes',
    (_name, sessions, where) => {
      const built = sessionsFile(AT, sessions);
      expect(built.defect).toBe(`SchemaError(${where})`);
      expect(built.defect).not.toContain('value-of-a-secret');
      expect(JSON.stringify(built.doc, null, 2)).toBe(JSON.stringify({ v: 1, savedAt: AT, sessions }, null, 2));
    },
  );
});
