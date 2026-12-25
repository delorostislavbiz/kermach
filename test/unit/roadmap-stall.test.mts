// A card whose agent stands on a question does not stand in silence (#425). The screens are recordings of the real agents
// (test/fixtures/agent-screens/README.md), the plugin is the real main part of the roadmap with a ctx of this test.
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const screenOf = (name: string) =>
  fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'agent-screens', `${name}.txt`), 'utf8');

const card = (id: string, agent: string) => `---
id: ${id}
phase: f1
status: в очереди
kind: сделать
agent: ${agent}
model: ${agent === 'claude' ? 'sonnet' : 'gpt-5.6-sol'}
depends: []
human: без человека
created: 2026-12-01 09:00
---
# Card ${id}
Что сделать: one line in a file.
Зачем: the check of the test.
Файлы: \`note.txt\`.
Как проверить: the file is there.
Особые указания: —
Что сделано: —
Доказательство: —
`;
const PHASE = `---
id: f1
status: идёт
---
# Phase
Цель: a phase of the test.
Признаки готовности:
- [ ] done
`;

type Tab = Record<string, any> & { sid: string; kind: string; state: string; hidden: boolean };
const until = async (what: () => boolean, ms = 2500) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (what()) return true;
    await new Promise((ok) => setTimeout(ok, 15));
  }
  return what();
};
const rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

const open: { stop: () => void; dir: string }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.stop();
    fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

/** The plugin with a board of two cards; the tab list and the screens are what the test says. The poll goes every 40 ms. */
function start(agent: string, stall: Record<string, number> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-stall-'));
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'f1.md'), PHASE);
  for (const id of ['t1', 't2']) fs.writeFileSync(path.join(root, `${id}.md`), card(id, agent));
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04, startSec: 600, ...stall } };
  const tabs: Tab[] = [];
  const screens = new Map<string, string>();
  const got = {
    log: [] as string[],
    notes: [] as { sid: string; state: string; text: string }[],
    written: [] as { sid: string; data: string }[],
    shown: [] as { sid: string; focus: unknown }[],
  };
  const subs: ((m: any) => void)[] = [];
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  const ctx = {
    id: 'roadmap',
    project: { id: 'p1', name: 'shop', path: project },
    dataDir: data,
    log: (m: string) => got.log.push(m),
    settings: {
      get: () => structuredClone(bag),
      set: (v: any) => {
        bag = structuredClone(v);
        return bag;
      },
    },
    send: () => true,
    readTab: async (sid: string) => ({ text: screens.get(sid) ?? '' }),
    writeTab: async (sid: string, text: string) => {
      got.written.push({ sid, data: text });
      return { ok: true };
    },
    terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
    onState: (cb: (m: any) => void) => {
      subs.push(cb);
      return () => {};
    },
    openTab: async (o: any) => {
      const sid = `s${tabs.length + 1}`;
      const tab: Tab = { sid, kind: o.kind, state: '', alive: true, pid: 4, hidden: !!o.hidden, ownTitle: o.title };
      tabs.push(tab);
      screens.set(sid, '');
      return { session: structuredClone(tab) };
    },
    showTab: async (sid: string, o?: { focus?: boolean }) => {
      got.shown.push({ sid, focus: o?.focus });
      tabs.find((t) => t.sid === sid)!.hidden = false;
      return { ok: true };
    },
    notify: (o: any) => got.notes.push(o),
  };
  const api = require('../../plugins/roadmap/main.js')(ctx);
  open.push({ stop: () => api.stop('test'), dir });
  const fileOf = (id: string) => fs.readFileSync(path.join(root, `${id}.md`), 'utf8');
  return {
    api,
    got,
    tabs,
    screens,
    fileOf,
    status: (id = 't1') => /^status: (.*)$/m.exec(fileOf(id))![1],
    run: async (id = 't1') => {
      const r = await api.handle('run', id, { bg: true });
      expect(r.error).toBeUndefined();
      return String(r.session.sid);
    },
    main: () => {
      tabs.push({ sid: 'main', kind: 'claude', state: 'done', alive: true, pid: 4, hidden: false, ownTitle: 'work' });
      screens.set('main', '────────────────\n❯ \n────────────────\n');
    },
    state: (sid: string, state: string) => {
      tabs.find((t) => t.sid === sid)!.state = state;
      for (const cb of subs) cb({ sid, state });
    },
    close: (sid: string) => {
      tabs.splice(
        tabs.findIndex((t) => t.sid === sid),
        1,
      );
      for (const cb of subs) cb({ sid, state: '' });
    },
    board: () => api.handle('board'),
    /** The status of the card, waited for. */
    comes: async (status: string, id = 't1') => {
      const of = () => /^status: (.*)$/m.exec(fileOf(id))![1];
      await until(() => of() === status);
      expect(of()).toBe(status);
    },
    about: (sid: string) => got.notes.filter((n) => n.sid === sid && n.state === 'waiting'),
  };
}

beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-stall-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

const QUESTIONS: [screen: string, agent: string, question: string][] = [
  ['claude-trust', 'claude', 'Trust this folder?'],
  ['claude-trust-narrow', 'claude', 'Trust this folder?'],
  ['claude-mcp', 'claude', 'New MCP server found in this project: probe'],
  ['claude-command', 'claude', 'Do you want to proceed?'],
  ['claude-file', 'claude', 'Do you want to create note.txt?'],
  ['codex-trust', 'codex', 'Trust this folder?'],
  ['codex-trust-narrow', 'codex', 'Trust this folder?'],
  ['codex-command', 'codex', 'Would you like to run the following command?'],
];
const ORDINARY: [screen: string, agent: string][] = [
  ['claude-work', 'claude'],
  ['claude-words', 'claude'],
  ['codex-work', 'codex'],
  ['codex-idle', 'codex'],
];

describe('an agent that stands on a question', { timeout: 20000 }, () => {
  it.each(QUESTIONS)('%s: the card waits for an answer and the person is told', async (screen, agent, question) => {
    const p = start(agent);
    const sid = await p.run();
    p.screens.set(sid, screenOf(screen));
    await p.comes('ждёт ответа');
    expect(await until(() => p.about(sid).length > 0)).toBe(true);
    const text = p.about(sid)[0]!.text;
    expect(text).toContain('t1');
    expect(text).toContain(question);
    const c = (await p.board()).cards.find((x: any) => x.id === 't1');
    expect(c.askScreen).toContain(question);
    // The question of the screen is not a question of the card: an answer to the card would be typed into the menu.
    expect(p.fileOf('t1')).not.toContain('Вопрос');
  });

  it.each(ORDINARY)('%s: the card stays in work and nobody is told', async (screen, agent) => {
    const p = start(agent);
    const sid = await p.run();
    p.screens.set(sid, screenOf(screen));
    await rest(500);
    expect(p.status()).toBe('в работе');
    expect(p.got.notes).toEqual([]);
    p.state(sid, 'working');
    await rest(300);
    expect(p.status()).toBe('в работе');
    expect(p.got.notes).toEqual([]);
  });

  it('is told once, also to the main session, and a hidden tab is shown without the focus', async () => {
    const p = start('claude');
    p.main();
    const sid = await p.run();
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => p.got.written.some((w) => w.sid === 'main' && w.data.includes('t1')))).toBe(true);
    const line = p.got.written.find((w) => w.sid === 'main' && w.data.includes('t1'))!.data;
    expect(line).toContain('Trust this folder?');
    expect(line).toContain('Only a person');
    await rest(500);
    expect(p.got.written.filter((w) => w.sid === 'main' && w.data.includes('t1'))).toHaveLength(1);
    expect(p.about(sid)).toHaveLength(1);
    expect(p.got.shown).toEqual([{ sid, focus: false }]);
  });

  it('is in work again when the question is answered', async () => {
    for (const next of ['working', '']) {
      const p = start('claude');
      const sid = await p.run();
      p.screens.set(sid, screenOf('claude-trust'));
      await p.comes('ждёт ответа');
      p.screens.set(sid, screenOf('claude-work'));
      if (next) p.state(sid, next);
      await p.comes('в работе');
      const c = (await p.board()).cards.find((x: any) => x.id === 't1');
      expect(c.askScreen).toBeUndefined();
    }
  });

  it('stays waiting while the tab says "working" and the question is still there', async () => {
    const p = start('claude');
    const sid = await p.run();
    p.state(sid, 'working');
    p.screens.set(sid, screenOf('claude-command'));
    await p.comes('ждёт ответа');
    for (let i = 0; i < 10; i++) {
      p.state(sid, 'working');
      await rest(40);
      expect(p.status()).toBe('ждёт ответа');
    }
  });

  it('gets no key press of the program: an answer to the card waits', async () => {
    for (const [screen, agent] of [
      ['claude-trust', 'claude'],
      ['codex-trust', 'codex'],
    ] as const) {
      const p = start(agent);
      const sid = await p.run();
      p.screens.set(sid, screenOf(screen));
      await p.comes('ждёт ответа');
      const r = await p.api.handle('answer', 't1', 'go on');
      expect(r.error).toBeUndefined();
      await rest(400);
      expect(p.got.written.filter((w) => w.sid === sid)).toEqual([]);
    }
  });

  it('is told with the reason when the state says only that the tab waits', async () => {
    // Codex on its question about trust: the daemon sees a menu, no hook says what it is about.
    const p = start('codex', { pollSec: 600, firstSec: 600 });
    const sid = await p.run();
    p.screens.set(sid, screenOf('codex-trust'));
    p.state(sid, 'waiting');
    await p.comes('ждёт ответа');
    await rest(300);
    expect(p.about(sid)).toHaveLength(1);
    expect(p.about(sid)[0]!.text).toContain('Trust this folder?');
    expect(p.got.shown).toEqual([{ sid, focus: false }]);
    p.close(sid);
    await p.comes('пауза');
    expect((await p.board()).cards.find((x: any) => x.id === 't1').next).toBeUndefined();
  });

  it('is told as before when a hook says what is asked for', async () => {
    const p = start('claude');
    const sid = await p.run();
    p.tabs[0]!.hook = { event: 'PermissionRequest', tool: 'Bash', what: 'mkdir probe-dir' };
    p.screens.set(sid, screenOf('claude-command'));
    p.state(sid, 'waiting');
    await p.comes('ждёт ответа');
    await rest(300);
    expect(p.about(sid)).toHaveLength(1);
    expect(p.about(sid)[0]!.text).toContain('mkdir probe-dir');
    p.screens.set(sid, screenOf('claude-work'));
    p.state(sid, 'working');
    await p.comes('в работе');
  });

  it('marks one card of a batch, not the next one too', async () => {
    const p = start('claude');
    const r = await p.api.handle('runOne', ['t1', 't2'], '', { bg: true });
    expect(r.error).toBeUndefined();
    const sid = p.tabs[0]!.sid;
    p.screens.set(sid, screenOf('claude-trust'));
    await p.comes('ждёт ответа');
    for (const state of ['working', 'done', '']) {
      p.state(sid, state);
      await rest(150);
      expect([p.status('t1'), p.status('t2')]).toEqual(['ждёт ответа', 'в работе']);
    }
    p.screens.set(sid, screenOf('claude-work'));
    await p.comes('в работе');
    expect(p.status('t2')).toBe('в работе');
  });

  it.each([
    ['a menu without a question', '  $ deploy --token abc123'],
    ['a command that ends as a question', 'Pick one\n\n  $ deploy --token abc123 --to host?'],
    ['a permission without a question mark', 'Allow this command\n\n  $ deploy --token abc123 --to host?'],
  ])('does not carry the command, it may hold a secret: %s', async (_name, above) => {
    const p = start('codex');
    const sid = await p.run();
    p.screens.set(sid, `${above}\n\n› 1. Go\n  2. Stop\n\n  Press enter to confirm or esc to cancel\n`);
    await p.comes('ждёт ответа');
    expect(p.about(sid)).toHaveLength(1);
    expect(JSON.stringify([p.got, await p.board()])).not.toContain('abc123');
  });

  it('does not make the next launch take a stronger model', async () => {
    const next = async (stand: (p: ReturnType<typeof start>, sid: string) => void) => {
      const p = start('claude');
      const sid = await p.run();
      stand(p, sid);
      await p.comes('ждёт ответа');
      p.close(sid);
      await p.comes('пауза');
      return (await p.board()).cards.find((x: any) => x.id === 't1').next;
    };
    // The control: a card that waited for an answer of the person itself does take one.
    expect(await next((p, sid) => p.state(sid, 'waiting'))).toMatchObject({ tries: 2 });
    expect(await next((p, sid) => p.screens.set(sid, screenOf('claude-trust')))).toBeUndefined();
  });
});

describe('an agent whose tab has no state', { timeout: 20000 }, () => {
  it('counts as stopped when an unknown screen stands longer than the term', async () => {
    const p = start('claude', { startSec: 0.2 });
    const sid = await p.run();
    p.screens.set(sid, 'A screen of a later version\n  pick one of the two\n');
    expect(await until(() => p.about(sid).length > 0)).toBe(true);
    expect(p.about(sid)[0]!.text).toContain('t1');
    await rest(400);
    expect(p.about(sid)).toHaveLength(1);
  });

  it('is not reported while the screen goes on', async () => {
    const p = start('claude', { startSec: 0.2 });
    const sid = await p.run();
    for (let i = 0; i < 30; i++) {
      p.screens.set(sid, `line ${'x'.repeat(i)}\n`);
      await rest(20);
    }
    expect(p.got.notes).toEqual([]);
  });
});
