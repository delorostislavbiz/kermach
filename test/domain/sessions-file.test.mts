// sessions.json through the whole daemon (plan 03 S8): the document the daemon writes is as its Schema says, whatever
// the client sent. Every write of every domain test goes through the Schema (core/protocol.ts `sessionsFile`), and a
// document that is not by it is a defect line the stand fails on; here are the cases made for it.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { isSessionsFile } from '../../daemon/next/core/protocol.ts';
import { startDaemon, tab, type TestClient, type World } from './harness.ts';

const A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
let w: World;
let c: TestClient;
afterEach(async () => {
  await w?.dispose();
});
const start = async (): Promise<void> => {
  w = await startDaemon({ config: { sleepEnv: 0 } });
  c = w.connect();
  await c.hello();
};
/** The file as it is on the "disk" after the held save went. */
const saved = async (): Promise<{ text: string; doc: any }> => {
  await w.tick(5000);
  await w.settle();
  const text = w.disk.files.get('mem:/sessions.json')!;
  return { text, doc: JSON.parse(text) };
};
const KEYS = [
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
];

describe('sessions.json', () => {
  it('a tab that was made, renamed, given a wake recipe and a hook: twelve fields, in the order of legacy', async () => {
    await start();
    const sid = (
      await c.ask({
        ...tab({ file: 'claude.exe', args: ['--x'], meta: { kind: 'claude' } }),
        wake: { file: 'claude.exe', args: ['--resume', A], env: { SECRET_OF_TEST: 'not-in-the-file' } },
      })
    ).session.sid;
    await c.ask({ cmd: 'update', sid, title: 'mine', color: 3, meta: { note: 'n' } });
    w.hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: A, prompt: 'hello' }, sid);
    await w.settle();
    const { text, doc } = await saved();
    expect(isSessionsFile(doc)).toBe(true);
    expect(Object.keys(doc)).toEqual(['v', 'savedAt', 'sessions']);
    expect(doc.sessions.map((s: object) => Object.keys(s))).toEqual([KEYS]);
    expect(doc.sessions[0]).toMatchObject({
      sid,
      title: 'mine',
      color: 3,
      titleManual: true,
      meta: { kind: 'claude', note: 'n', claudeSessionId: A },
    });
    // What lives in memory only is not in the text at all.
    expect(text).not.toContain('not-in-the-file');
    expect(text).not.toContain('hello');
    // The format of legacy: two spaces.
    expect(text).toBe(JSON.stringify(doc, null, 2));
  });

  it('the last topic an agent gave its tab is in the file when the daemon stops at once, and a tab made with it shows it', async () => {
    await start();
    await c.ask(tab({ file: 'claude.exe', args: [], meta: { kind: 'claude' } }));
    for (const topic of ['the first topic', 'the last topic']) {
      w.ptys[0]!.emit(`\x1b]0;✳ ${topic}\x07`);
      await w.settle();
      await w.screensSettled();
    }
    // The clock has not moved: the held save has not gone yet.
    c.send({ id: 'stop', cmd: 'shutdown' });
    await w.until('the tree of the tab is killed', () => w.kills.length === 1);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    const [kept] = JSON.parse(w.disk.files.get('mem:/sessions.json')!).sessions;
    expect(kept.autoTitle).toBe('the last topic');
    await w.dispose();

    await start();
    await c.ask(tab({ file: 'claude.exe', args: [], meta: kept.meta, autoTitle: kept.autoTitle }));
    expect((await c.ask({ cmd: 'list' })).sessions.map((s: any) => s.autoTitle)).toEqual(['the last topic']);
  });

  it.each([
    ['a number for the program', { file: 7 }],
    ['a number for an argument', { args: [1, 'a'] }],
    ['a number for the folder', { cwd: 5 }],
  ] as [string, object][])(
    '`create` with %s is refused, as legacy refuses it: no tab, nothing of it in the file',
    async (_name, over) => {
      await start();
      const kept = (await c.ask(tab({ file: 'x.exe', args: [] }))).session.sid;
      const answer = await c.ask({ ...tab({ file: 'x.exe', args: [] }), ...over } as any).catch((e: unknown) => e);
      expect(answer).not.toMatchObject({ ok: true });
      expect((await c.ask({ cmd: 'list' })).sessions.map((s: any) => s.sid)).toEqual([kept]);
      const { doc } = await saved();
      expect(isSessionsFile(doc)).toBe(true);
      expect(doc.sessions.map((s: any) => s.sid)).toEqual([kept]);
    },
  );

  it('`create` and `update` with other types for the open fields: written as they came', async () => {
    await start();
    const sid = (await c.ask({ ...tab({ file: 'x.exe', args: [] }), project: ['p'], title: 12, meta: 'text' } as any))
      .session.sid;
    await c.ask({ cmd: 'update', sid, color: null, icon: { a: 1 } });
    const { doc } = await saved();
    expect(isSessionsFile(doc)).toBe(true);
    expect(doc.sessions[0]).toMatchObject({ project: ['p'], title: 12, meta: 'text', color: null, icon: { a: 1 } });
  });

  it('no tabs: an empty list', async () => {
    await start();
    const sid = (await c.ask(tab({ file: 'x.exe', args: [] }))).session.sid;
    await c.ask({ cmd: 'kill', sid });
    await w.tick(20000);
    await w.settle();
    const { doc } = await saved();
    expect(isSessionsFile(doc)).toBe(true);
    expect(doc.sessions).toEqual([]);
  });
});
