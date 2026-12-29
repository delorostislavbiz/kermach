// A card whose agent stands on a question does not stand in silence (#425). The screens are recordings of the real agents
// (test/fixtures/agent-screens/README.md), the plugin is the real main part of the roadmap with a ctx of this test.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const { askOnScreen } = require('../../plugins/roadmap/tab-ask.js');
const boardFiles = require('../../plugins/roadmap/board.js');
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
  vi.restoreAllMocks();
  for (const o of open.splice(0)) {
    o.stop();
    fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

/** The plugin with a board of two cards; the tab list and the screens are what the test says. The poll goes every 40 ms. */
function start(agent: string, stall: Record<string, number | undefined> = {}) {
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
  const reads = { after: (_sid: string, _format: string) => {} };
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
    readTab: async (sid: string, format: string) => {
      const text = screens.get(sid) ?? '';
      reads.after(sid, format);
      return { text };
    },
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
  const here = { stop: () => api.stop('test'), dir };
  open.push(here);
  const fileOf = (id: string) => fs.readFileSync(path.join(root, `${id}.md`), 'utf8');
  return {
    api,
    got,
    tabs,
    screens,
    /** What happens right after the plugin has read a screen. */
    reads,
    /** The file with the last board, the window shows it first after a restart. */
    shot: () => {
      const at = path.join(data, 'board-shot');
      const files = fs.existsSync(at) ? fs.readdirSync(at).filter((f) => f.endsWith('.json')) : [];
      return files.map((f) => fs.readFileSync(path.join(at, f), 'utf8')).join('');
    },
    /** The window is opened again: the plugin starts anew with the same files and settings. */
    reopen: () => {
      api.stop('test');
      subs.length = 0;
      const next = require('../../plugins/roadmap/main.js')(ctx);
      here.stop = () => next.stop('test');
      return next;
    },
    fileOf,
    status: (id = 't1') => /^status: (.*)$/m.exec(fileOf(id))![1],
    run: async (id = 't1', from = '') => {
      const r = await api.handle('run', id, { bg: true, from });
      expect(r.error).toBeUndefined();
      return String(r.session.sid);
    },
    /** A tab of the person, where a line may come. */
    main: (sid = 'main', kind = 'claude') => {
      tabs.push({ sid, kind, state: 'done', alive: true, pid: 4, hidden: false, ownTitle: 'work' });
      screens.set(sid, kind === 'codex' ? screenOf('codex-idle') : '────────────────\n❯ \n────────────────\n');
    },
    /** The lines typed into a tab, without the key Enter. */
    lines: (sid: string) => got.written.filter((w) => w.sid === sid && w.data !== '\r').map((w) => w.data),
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
  ['codex-command-long', 'codex', 'Would you like to run the following command?'],
];
/** The recorded long command with one line of it replaced: not a recording. */
const LINE = '  Set-Content -LiteralPath note20.txt -Value 20\n';
const longWith = (lines: string) => {
  const text = screenOf('codex-command-long');
  expect(text.split(LINE)).toHaveLength(2);
  return text.replace(LINE, lines);
};
/** The recording with the cursor on another option, as after an arrow key of the person. */
const cursorDown = (name: string, first: string, next: string) => {
  const text = screenOf(name);
  const mark = text[text.lastIndexOf(first) - 2]!;
  expect(mark).toMatch(/[❯›]/);
  expect(text).toContain(`  ${next}`);
  return text.replace(`${mark} ${first}`, `  ${first}`).replace(`  ${next}`, `${mark} ${next}`);
};
const TRUSTS: [screen: string, agent: string, first: string, next: string][] = [
  ['codex-trust', 'codex', '1. Trust and continue', '2. Back to Agent Command Center'],
  ['claude-trust', 'claude', 'No, exit', 'Yes, I trust this folder'],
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

  it.each([
    ['two Claude tabs, no state', ['claude', 'claude'], ''],
    ['two Claude tabs, the state says "waiting"', ['claude', 'claude'], 'waiting'],
    ['a Codex tab, no state', ['codex'], ''],
    ['a Codex tab, the state says "waiting"', ['codex'], 'waiting'],
  ])('is told to the tab that launched the card: %s', async (_name, kinds, state) => {
    const p = start('codex', { remindMin: 0.01 });
    for (const [i, kind] of kinds.entries()) p.main(i ? 'other' : 'src', kind);
    const sid = await p.run('t1', 'src');
    p.screens.set(sid, screenOf('codex-trust'));
    if (state) p.state(sid, state);
    expect(await until(() => p.lines('src').length > 0)).toBe(true);
    expect(p.lines('src')[0]).toContain('t1');
    expect(p.lines('src')[0]).toContain('Trust this folder?');
    // The reminder goes the same way.
    expect(await until(() => p.lines('src').length > 1, 5000)).toBe(true);
    await rest(300);
    expect(p.lines('src')).toHaveLength(2);
    expect(p.lines('other')).toEqual([]);
    expect(p.got.notes).toHaveLength(1);
  });

  it('is told to the tab with the "Main" mark, not to the one that launched the card', async () => {
    const p = start('claude');
    for (const sid of ['src', 'other']) p.main(sid);
    expect((await p.api.handle('mainSet', 'other')).error).toBeUndefined();
    const sid = await p.run('t1', 'src');
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => p.lines('other').length > 0)).toBe(true);
    await rest(300);
    expect(p.lines('other')).toHaveLength(1);
    expect(p.lines('src')).toEqual([]);
    expect(p.got.notes).toHaveLength(1);
  });

  it('is told to the only Claude tab when the tab that launched the card is closed', async () => {
    const p = start('claude');
    for (const sid of ['src', 'other']) p.main(sid);
    const sid = await p.run('t1', 'src');
    p.close('src');
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => p.lines('other').length > 0)).toBe(true);
    expect(p.got.notes).toHaveLength(1);
  });

  it('tells the person all the same that the line got mixed with the text typed in that tab', async () => {
    const p = start('claude');
    p.main('src');
    const sid = await p.run('t1', 'src');
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => p.lines('src').length > 0)).toBe(true);
    const frame = '─'.repeat(200);
    p.screens.set('src', `${frame}\n❯ ${p.lines('src')[0]} and my own words\n${frame}\n`);
    expect(await until(() => p.got.notes.length > 1, 5000)).toBe(true);
    expect(p.got.notes[1]!.text).toContain('Строка программы не отправлена');
    expect(p.got.written.filter((w) => w.sid === 'src' && w.data === '\r')).toEqual([]);
  });

  it.each([0, 2])('is told to the person in words for a person, %i Claude tabs and no mark', async (n) => {
    const p = start('claude', { remindMin: 0.01 });
    for (const sid of ['one', 'two'].slice(0, n)) p.main(sid);
    const sid = await p.run();
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => p.got.notes.length > 0)).toBe(true);
    await rest(300);
    expect(p.got.notes).toHaveLength(1);
    // The reminder, once.
    expect(await until(() => p.got.notes.length > 1)).toBe(true);
    await rest(300);
    expect(p.got.notes).toHaveLength(2);
    for (const note of p.got.notes) {
      expect(note.sid).toBe(sid);
      expect(note.text).toContain('Trust this folder?');
      expect(note.text).not.toContain('CLAUDE.md');
    }
    expect([...p.lines('one'), ...p.lines('two')]).toEqual([]);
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

  it('gets no reminder of the program either, when its state says that the turn is over', async () => {
    const p = start('claude', { pollSec: 600, firstSec: 600 });
    const sid = await p.run();
    p.screens.set(sid, screenOf('claude-trust'));
    p.state(sid, 'done');
    expect(await until(() => p.got.log.some((l) => l.includes('t1: напоминание пачке не ушло')))).toBe(true);
    expect(p.lines(sid)).toEqual([]);
  });

  it('is not a menu that a person opened in a tab that works', async () => {
    const p = start('claude');
    const sid = await p.run();
    p.state(sid, 'working');
    p.screens.set(sid, screenOf('claude-mcp'));
    await rest(500);
    expect(p.status()).toBe('в работе');
    expect(p.got.notes).toEqual([]);
  });

  it('is not the menu of the subscription limit', async () => {
    const p = start('codex');
    const sid = await p.run();
    // Not a recording: the line that the limit is known by, over a menu.
    p.screens.set(
      sid,
      "■ You've hit your usage limit.\n\n› 1. Switch the model\n  2. Keep it\n\n  Press enter to confirm or esc to cancel\n",
    );
    expect(await until(() => p.got.notes.length > 0)).toBe(true);
    await rest(300);
    expect(p.got.notes.filter((n) => !n.text.includes('limit') || n.text.includes('choice'))).toEqual([]);
    expect(p.status()).toBe('в работе');
  });

  it('is not told by one poll when the tab has a state: the hook may tell of it first', async () => {
    const p = start('claude', { pollSec: 600, firstSec: 0.5 });
    const sid = await p.run();
    p.state(sid, 'working');
    p.screens.set(sid, screenOf('claude-command'));
    await rest(1000);
    expect(p.status()).toBe('в работе');
    expect(p.got.notes).toEqual([]);
  });

  it('does not show the tab for a permission, and the list of hidden tabs says that it waits', async () => {
    const p = start('claude');
    const sid = await p.run();
    p.screens.set(sid, screenOf('claude-command'));
    await p.comes('ждёт ответа');
    await rest(200);
    expect(p.got.shown).toEqual([]);
    // The list is read only while the panel is open, so by the second request.
    await p.board();
    await rest(200);
    expect((await p.board()).bg).toMatchObject([{ sid, card: 't1', st: 'wait' }]);
  });

  it.each([
    ['claude-file', 'claude', ' · esc to cancel', ' · esc to\n cancel'],
    ['codex-command', 'codex', 'or esc to cancel', 'or esc to\n  cancel'],
    ['codex-trust', 'codex', ' · esc back', ' · esc\n  back'],
  ])('%s: is known when a narrow window breaks the hint of the keys', async (screen, agent, whole, broken) => {
    // The recording with a line break that the recorded widths do not have.
    const text = screenOf(screen);
    expect(text.split(whole)).toHaveLength(2);
    const p = start(agent);
    const sid = await p.run();
    p.screens.set(sid, text.replace(whole, broken));
    await p.comes('ждёт ответа');
    // The hint above the last line of the screen is text of the conversation.
    expect(askOnScreen(text, agent)).not.toBeNull();
    expect(askOnScreen(`${text.trimEnd()}\n  status line\n`, agent)).toBeNull();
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
    ['the same, shifted as in Codex', '  Pick one\n\n  $ deploy --token abc123 --to host?'],
    ['a permission without a question mark, shifted', '  Allow this command\n\n  $ deploy --token abc123 --to host?'],
    ['a permission without a question mark', 'Allow this command\n\n  $ deploy --token abc123 --to host?'],
  ])('does not carry the command, it may hold a secret: %s', async (_name, above) => {
    const p = start('codex');
    const sid = await p.run();
    p.screens.set(sid, `${above}\n\n› 1. Go\n  2. Stop\n\n  Press enter to confirm or esc to cancel\n`);
    await p.comes('ждёт ответа');
    expect(p.about(sid)).toHaveLength(1);
    expect(JSON.stringify([p.got, await p.board()])).not.toContain('abc123');
  });

  it.each([0, 9, 20, 21, 25, 60, 400])('knows the permission over a command of %i more lines', (n) => {
    // The recorded short command made longer.
    const text = screenOf('codex-command');
    const last = "  $ Set-Content -LiteralPath 'note.txt' -Value 'probe' -NoNewline\n";
    expect(text.split(last)).toHaveLength(2);
    const more = Array.from({ length: n }, (_, i) => `  Set-Content -LiteralPath note${i}.txt -Value ${i}\n`);
    expect(askOnScreen(text.replace(last, last + more.join('')), 'codex')).toEqual({
      kind: 'perm',
      text: 'Would you like to run the following command?',
    });
  });

  it.each([
    ['no state', '', false],
    ['the state says "waiting"', 'waiting', false],
    ['a hook tells of it', 'waiting', true],
  ])('is a permission also when the command is long: %s', async (_name, state, hook) => {
    const p = start('codex');
    const sid = await p.run();
    if (hook) p.tabs[0]!.hook = { event: 'PermissionRequest', tool: 'Bash', what: 'Set-Content' };
    p.screens.set(sid, screenOf('codex-command-long'));
    if (state) p.state(sid, state);
    await p.comes('ждёт ответа');
    await rest(300);
    expect(p.about(sid)).toHaveLength(1);
    expect(p.about(sid)[0]!.text).toMatch(/asks for (a )?permission/);
    expect(p.got.shown).toEqual([]);
    const c = (await p.board()).cards.find((x: any) => x.id === 't1');
    expect(c.askScreen).toBe('Would you like to run the following command?');
  });

  it.each([
    ['a line that ends as a question', '  Invoke-Thing -Token abc123 -Force?\n'],
    ['a line in the words of a permission', '  Do you want to send abc123?\n'],
    ['the same after an empty line', '\n  Allow abc123 to go?\n'],
    ['the same before a line with a dollar', '\n  Allow abc123 to go?\n\n  $ abc123\n'],
    ['words about trust', '\n  Do you trust the files of abc123?\n  exit\n'],
  ])('does not carry a line of a long command: %s', async (_name, lines) => {
    // Also with a question whose words are not known here.
    for (const [hook, words] of [
      [false, 'Would you like to run'],
      [true, 'Would you like to run'],
      [false, 'Now run'],
      [true, 'Now run'],
    ] as const) {
      const p = start('codex');
      const sid = await p.run();
      if (hook) p.tabs[0]!.hook = { event: 'PermissionRequest', tool: 'Bash', what: 'Set-Content' };
      const text = longWith(lines).replace('Would you like to run', words);
      p.screens.set(sid, text.replace('`Set-Content -LiteralPath note1.txt', '`exit'));
      if (hook) p.state(sid, 'waiting');
      await p.comes('ждёт ответа');
      await rest(200);
      const board = await p.board();
      expect(p.about(sid)).toHaveLength(1);
      expect(JSON.stringify([p.got, board])).not.toContain('abc123');
      expect(board.cards.find((x: any) => x.id === 't1').askScreen).toBe(`${words} the following command?`);
    }
  });

  it('does not carry the command either when the words of the question are not known', () => {
    const codex = longWith('  Invoke-Thing -Token abc123 -Force?\n').replace('Would you like to run', 'Now run');
    expect(askOnScreen(codex, 'codex')).toEqual({ kind: 'menu', text: 'Now run the following command?' });
    expect(askOnScreen(codex.replace('command?', 'command'), 'codex')).toEqual({ kind: 'menu', text: '…' });
    const claude = screenOf('claude-command')
      .replace(' mkdir probe-dir\n╌', ' ────────────\n Send abc123?\n╌')
      .replace('Do you want to proceed?', 'Proceed with it');
    expect(claude).toContain('Send abc123?');
    expect(askOnScreen(claude, 'claude')).toEqual({ kind: 'menu', text: 'Bash command' });
    const close = claude.replace('\n\n Proceed', '\n Proceed');
    expect(close).not.toBe(claude);
    expect(askOnScreen(close, 'claude')).toEqual({ kind: 'menu', text: 'Bash command' });
  });

  it('does not take the words of the conversation for the question', () => {
    const said = '• I need one more thing.\n\n  Would you like to see the plan?\n\n\n  Would you like to run';
    expect(askOnScreen(screenOf('codex-command').replace('  Would you like to run', said), 'codex').text).toBe(
      'Would you like to run the following command?',
    );
    // A command in a message above the question has the same sign.
    const code = '• Now this one:\n\n  $ npm test\n\n\n  Would you like to run';
    expect(askOnScreen(screenOf('codex-command').replace('  Would you like to run', code), 'codex')).toEqual({
      kind: 'perm',
      text: 'Would you like to run the following command?',
    });
    // A permission without a command: a wrapped reason may look like a question too.
    const edit = screenOf('codex-command')
      .replace('run the following command', 'make the following edits')
      .replace('  current folder?', '  Do you want to allow it?')
      .replace(/^ {2}\$ .*$/m, '');
    expect(edit).toContain('Do you want to allow it?');
    expect(askOnScreen(edit, 'codex')).toEqual({ kind: 'perm', text: 'Would you like to make the following edits?' });
    // The words of an earlier message, over an answer.
    const before =
      '› Ask me:\n  Would you like to go on?\n\n• Done.\n\n  Pick a colour\n\n› 1. Red\n  2. Blue\n\n  Press enter to confirm\n';
    expect(askOnScreen(before, 'codex')).toEqual({ kind: 'menu', text: '…' });
    const menu = '• Shall I go on?\n\n• Done.\n\n  Pick a colour\n\n› 1. Red\n  2. Blue\n\n  Press enter to confirm\n';
    expect(askOnScreen(menu, 'codex')).toEqual({ kind: 'menu', text: '…' });
    expect(askOnScreen(menu.replace('a colour', 'a colour?'), 'codex')).toEqual({
      kind: 'menu',
      text: 'Pick a colour?',
    });
  });

  it('does not look for a question of Claude far above a menu without a frame', () => {
    const menu = `Do you want to go on?\n${'a line\n'.repeat(60)}\n ❯ 1. Red\n   2. Blue\n\n enter to confirm\n`;
    expect(askOnScreen(menu, 'claude')).toEqual({ kind: 'menu', text: '…' });
  });

  it.each(TRUSTS)('%s: is the same question when the person moves the cursor', async (screen, agent, first, next) => {
    for (const state of ['', 'waiting']) {
      const p = start(agent);
      const sid = await p.run();
      p.screens.set(sid, screenOf(screen));
      if (state) p.state(sid, state);
      await p.comes('ждёт ответа');
      p.screens.set(sid, cursorDown(screen, first, next));
      await rest(300);
      expect(p.about(sid)).toHaveLength(1);
      const c = (await p.board()).cards.find((x: any) => x.id === 't1');
      expect(c.askScreen).toBe('Trust this folder?');
    }
  });

  it.each(TRUSTS)('%s: with other options it is not the question about trust', (screen, agent, first, next) => {
    const text = screenOf(screen).replace(first, '1. Red').replace(next, '2. Blue');
    expect(askOnScreen(text, agent).kind).toBe('menu');
  });

  it('holds a line whose tab gets a question between the look and the typing', async () => {
    const p = start('claude');
    p.main('src');
    const field = p.screens.get('src')!;
    const sid = await p.run('t1', 'src');
    let looks = 0;
    // The look for a question reads the text. The look at the field is next: the colours and, as there are none, the text again.
    p.reads.after = (at, format) => {
      if (at === 'src' && (format === 'ansi' || looks) && ++looks === 2)
        p.screens.set('src', screenOf('claude-command'));
    };
    p.screens.set(sid, screenOf('claude-trust'));
    expect(await until(() => looks > 1)).toBe(true);
    await rest(400);
    expect(p.got.written).toEqual([]);
    expect(p.got.notes).toHaveLength(1);
    p.screens.set('src', field);
    expect(await until(() => p.lines('src').length > 0, 5000)).toBe(true);
    expect(p.lines('src')[0]).toContain('Trust this folder?');
    await rest(300);
    expect(p.lines('src')).toHaveLength(1);
    expect(p.got.notes).toHaveLength(1);
  });

  it('is not looked for on the old screen of a sleeping tab: the line wakes it', async () => {
    const p = start('claude');
    p.main('src');
    p.tabs.find((t) => t.sid === 'src')!.pid = 0;
    p.screens.set('src', screenOf('claude-trust'));
    const sid = await p.run('t1', 'src');
    p.screens.set(sid, screenOf('claude-mcp'));
    expect(await until(() => p.lines('src').length > 0)).toBe(true);
  });

  it('is not shown from the board of the former window', async () => {
    const p = start('claude');
    const sid = await p.run();
    p.screens.set(sid, screenOf('claude-trust'));
    await p.comes('ждёт ответа');
    await p.board();
    expect(await until(() => p.shot().includes('askScreen'), 5000)).toBe(true);
    p.screens.set(sid, screenOf('claude-work'));
    await p.comes('в работе');
    // The files are read slowly: the window gets the former board first.
    const prime = boardFiles.prime;
    vi.spyOn(boardFiles, 'prime').mockImplementation(async (...a: any[]) => {
      await rest(300);
      return prime(...a);
    });
    const c = (await p.reopen().handle('board')).cards.find((x: any) => x.id === 't1');
    expect(p.shot()).toContain('askScreen');
    expect(c.status).toBe('ждёт ответа');
    expect(c.askScreen).toBeUndefined();
  });

  it('is in the row of the card in the window', () => {
    // The window part needs a page, so the function that draws a row is taken out of it.
    const src = fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', 'window.js'), 'utf8');
    const body = /\n  const cardRow = (\(c, byId, pick = false\) => \{\n[\s\S]*?\n  \});\n/.exec(src)![1];
    const names = {
      got: (o: any, k: string) => o[k],
      RM_STATUS: { 'ждёт ответа': { icon: '?', tone: 'warn' } },
      shownWord: (c: any) => c.status,
      wItems: new Map(),
      crBadge: () => '',
      when: () => '',
      esc: (s: unknown) => String(s).replaceAll('<', '&lt;'),
    };
    const row = vm.runInNewContext(`(${body})`, names);
    const one = { id: 't1', title: 'Card', status: 'ждёт ответа', depends: [] };
    expect(row({ ...one, askScreen: 'Trust <this> folder?' }, new Map())).toContain('· Trust &lt;this> folder?');
    expect(row(one, new Map())).not.toContain('undefined');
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

  it('counts as stopped after a minute when the settings name no term', async () => {
    const p = start('claude', { startSec: undefined });
    const sid = await p.run();
    p.screens.set(sid, 'A screen of a later version\n');
    await rest(300);
    const now = Date.now;
    let on = 50_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + on);
    await rest(300);
    expect(p.got.notes).toEqual([]);
    on = 61_000;
    expect(await until(() => p.about(sid).length > 0)).toBe(true);
  });

  it.each([
    ['the screen goes on', (p: ReturnType<typeof start>, sid: string) => p.screens.set(sid, 'Another screen\n')],
    ['the tab gets a state', (p: ReturnType<typeof start>, sid: string) => p.state(sid, 'working')],
  ])('is reported again when it stops a second time: %s', async (_name, go) => {
    const p = start('claude', { startSec: 0.2 });
    const sid = await p.run();
    p.screens.set(sid, 'A screen of a later version\n');
    expect(await until(() => p.about(sid).length > 0)).toBe(true);
    go(p, sid);
    await rest(120);
    if (p.tabs[0]!.state) p.state(sid, '');
    expect(await until(() => p.about(sid).length > 1)).toBe(true);
  });

  it('is not judged while it sleeps', async () => {
    const p = start('claude', { startSec: 0.2 });
    const sid = await p.run();
    p.tabs[0]!.pid = 0;
    p.screens.set(sid, 'A screen of a later version\n');
    await rest(700);
    expect(p.got.notes).toEqual([]);
  });

  it('is not reported after the short term when the screen says that the agent works', async () => {
    const p = start('codex', { startSec: 0.2 });
    const sid = await p.run();
    p.screens.set(sid, screenOf('codex-work'));
    await rest(800);
    expect(p.got.notes).toEqual([]);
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
