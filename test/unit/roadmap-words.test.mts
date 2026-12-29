// "Yes" and "no" of the board files are read in any of the four board languages, whatever the language of the board is:
// `draft` and `advisor` of a card, `solo` of a phase, `card_skills`, `card_check` and `card_mcp` of the passport, `pattern`
// and `global` of a record. A remark about a wrong word names words that the board then reads.
// The plugins that read a draft by themselves know it as well: automations and credits; and the window draws its mark.
// Here too: `tested` follows a change of the board language, and a long run of spaces in a header does not hang the reading.
// `roadmap new` and `roadmap find` run from dist/bin/kermach.cjs: the build is made before the tests (`pnpm run build`).
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const board = require('../../plugins/roadmap/board.js');
const prompt = require('../../plugins/roadmap/prompt.js');
const { facts } = require('../../plugins/roadmap/accept.js');
const credits = require('../../plugins/credits/main.js');
const automations = require('../../plugins/automations/store.js');
const { createHub } = require('../../plugins/automations/events.js');
const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'dist', 'bin', 'kermach.cjs');
const LANGS = ['ru', 'uk', 'en', 'de'] as const;
type Lang = (typeof LANGS)[number];
const YES: Record<Lang, string> = { ru: 'да', uk: 'так', en: 'yes', de: 'ja' };
const NO: Record<Lang, string> = { ru: 'нет', uk: 'ні', en: 'no', de: 'nein' };
/** A board of every language with the words of every language. */
const PAIRS = LANGS.flatMap((lang) => LANGS.map((of) => [lang, of] as const));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-words-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
/** The texts of the program are in one language, not in the one of the person who runs the test. */
beforeAll(() => {
  const data = path.join(work, 'settings');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
});

let count = 0;
/** A project with a board: file name → text; `passport` are more lines of the passport header. */
function newBoard(lang: Lang, files: Record<string, string>, passport: string[] = []) {
  const project = path.join(work, `board-${++count}-${lang}`);
  const folder = path.join(project, '.kermach', 'roadmap');
  fs.mkdirSync(folder, { recursive: true });
  const head = [...(lang === 'ru' ? [] : [`lang: ${lang}`]), ...passport];
  fs.writeFileSync(path.join(folder, 'passport.md'), ['---', ...head, '---', '## Журнал', 'x', ''].join('\n'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, `${name}.md`), text);
  return { project, folder };
}
const text = (id: string, title: string, head: string[], body: string[] = []): string =>
  ['---', `id: ${id}`, ...head, '---', `# ${title}`, ...body, ''].join('\n');
const card = (id: string, phase: string, ...head: string[]): string =>
  text(id, `Card ${id}`, [`phase: ${phase}`, 'status: в очереди', ...head], ['Что сделать: x', 'Файлы: `a.js`']);
const phase = (id: string, ...head: string[]): string => text(id, `Phase ${id}`, ['status: идёт', ...head]);
const reasons = (project: string, file: string): string[] =>
  board
    .read(project)
    .warnings.filter((w: { file: string }) => w.file === file)
    .map((w: { reason: string }) => w.reason);

/** The main part of the plugin in a program of this test: no terminals, no agents, nothing is started. */
async function withPlugin<T>(project: string, use: (api: any) => Promise<T>): Promise<T> {
  let bag: any = {};
  const data = `${project}-data`;
  fs.mkdirSync(data, { recursive: true });
  const api = require('../../plugins/roadmap/main.js')({
    id: 'roadmap',
    project: { id: 'p1', name: 'shop', path: project },
    dataDir: data,
    log: () => {},
    settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
    send: () => true,
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ ok: true }),
    terminals: async () => ({ tabs: [], waiting: [] }),
    onState: () => () => {},
    openTab: async () => ({ error: 'no tabs in this test' }),
    showTab: async () => ({ ok: true }),
    notify: () => {},
  });
  try {
    return await use(api);
  } finally {
    api.stop('test');
  }
}

/** An element as far as the window of the plugin uses one: a part is made when it is asked for, any other member does nothing. */
function fakeElement(): any {
  const parts = new Map<string, any>();
  const own: Record<string | symbol, unknown> = {
    hidden: true,
    checked: false,
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    querySelectorAll: () => [],
    querySelector(selector: string) {
      if (!parts.has(selector)) parts.set(selector, fakeElement());
      return parts.get(selector);
    },
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : () => undefined) });
}

/** The rows of the cards as plugins/roadmap/window.js draws them from this answer of the main part: card → its line of marks. */
async function drawn(answer: unknown): Promise<Record<string, string>> {
  const made: any[] = [];
  const nothing = () => {};
  const quiet = { addEventListener: nothing, removeEventListener: nothing };
  const createElement = () => made[made.push(fakeElement()) - 1];
  let setup: (host: unknown) => () => void = () => nothing;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'plugins', 'roadmap', 'window.js'), 'utf8'), {
    window: { ...quiet },
    document: { ...quiet, createElement, head: fakeElement(), body: fakeElement() },
    localStorage: { getItem: () => null },
    I18n: { t: (_key: string, ru: string) => ru, n: () => '', lang: 'ru' },
    kermachPlugin: (fn: typeof setup) => (setup = fn),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  const answers: Record<string, unknown> = { state: { open: true }, board: JSON.parse(JSON.stringify(answer)) };
  const stop = setup({
    project: { id: 'p1', name: 'shop', path: 'shop' },
    side: fakeElement(),
    right: fakeElement(),
    log: nothing,
    on: nothing,
    onTerminals: nothing,
    terminals: () => [],
    call: async (cmd: string) => answers[cmd] ?? {},
  });
  try {
    const rows = await vi.waitFor(() => {
      const html = made.map((e) => String(e.querySelector('.rbody').innerHTML)).join('');
      const found = [...html.matchAll(/<div class="card" data-id="(t\d+)">.*?<span class="meta[^>]*>([^<]*)</g)];
      expect(found).not.toEqual([]);
      return found;
    });
    return Object.fromEntries(rows.map((m) => [m[1], m[2]]));
  } finally {
    stop();
  }
}

describe('a draft', () => {
  const drafts = (lang: Lang, of: Lang) =>
    newBoard(lang, {
      f1: phase('f1'),
      f2: phase('f2'),
      t1: card('t1', 'f1', `draft: ${YES[of]}`),
      t2: card('t2', 'f1', `draft: ${NO[of]}`),
      t3: card('t3', 'f2', `draft: ${YES[of].toUpperCase()}`),
    }).project;

  it.each(PAIRS)('%s board, %s word: no wave and no batch takes it', async (lang, of) => {
    await withPlugin(drafts(lang, of), async (api) => {
      for (const mode of ['all', 'free']) {
        // The phase has no review card, so the wave stops at the check of the roadmap and starts nothing.
        const wave = await api.handle('wave', 'f1', mode);
        expect(wave.skipped).toEqual([{ id: 't1', why: 'draft' }]);
        expect(wave.check.filter((x: { id: string }) => x.id).map((x: any) => [x.id, x.code])).toEqual([
          ['t2', 'noCheck'],
        ]);
      }
      const batch = await api.handle('runOne', [], 'f2');
      expect(batch.skipped).toEqual([{ id: 't3', why: 'draft' }]);
    });
  });

  it.each(PAIRS)('%s board, %s word: the window and the acceptance of a phase know it', async (lang, of) => {
    const project = drafts(lang, of);
    const { sent, saved } = await withPlugin(project, async (api) => ({
      sent: await api.handle('board'),
      saved: await api.handle('update', 't1', { model: 'opus' }),
    }));
    expect(sent.cards.map((c: { id: string; draft: boolean }) => [c.id, c.draft])).toEqual([
      ['t1', true],
      ['t2', false],
      ['t3', true],
    ]);
    // An edit answers with the card alone, and the window puts it in the place of the old one.
    expect(saved.item).toMatchObject({ id: 't1', model: 'opus', draft: true });
    const mark = expect.stringContaining('draft');
    expect(await drawn(sent)).toEqual({ t1: mark, t2: expect.not.stringContaining('draft'), t3: mark });

    const word = { ru: 'черновик', uk: 'чернетка', en: 'draft', de: 'Entwurf' }[lang];
    const line = facts(board.read(project), 'f1', project).lines.find((l: string) => l.trim().startsWith('t3 '));
    expect(line).toContain(`t3 [${word}, `);
  });

  it.each(PAIRS)('%s board, %s word: an automation neither waits for it nor counts it', async (lang, of) => {
    const { project, folder } = newBoard(lang, {
      f1: phase('f1'),
      t1: text('t1', 'A', ['phase: f1', 'status: в работе']),
      t2: text('t2', 'B', ['phase: f1', 'status: ждёт ответа', `draft: ${YES[of]}`]),
      t3: text('t3', 'C', ['status: ждёт ответа', `draft: ${NO[of]}`]),
    });
    const dataDir = `${project}-data`;
    automations.create(dataDir, {
      project,
      cfg: {
        name: 'A phase is done',
        model: 'haiku',
        budget: 0.1,
        notify: false,
        events: { on: ['phase-cards-done'] },
      },
      task: 'Look at the phase.',
    });
    const started: { kind: string; detail: string }[] = [];
    const hub = createHub({
      dataDir,
      log: () => {},
      launch: (_id: string, why: { kind: string; detail: string }) => started.push(why),
      projects: () => [project],
      bag: () => ({}),
    });
    const look = async () => {
      for (const key of hub.boards.keys()) await hub.scan(key);
    };
    try {
      hub.listen();
      await look();
      const waits = Object.values<object>(hub.waits()).flatMap((cards) => Object.keys(cards));
      fs.writeFileSync(path.join(folder, 't1.md'), text('t1', 'A', ['phase: f1', 'status: готово']));
      await look();
      expect({ waits, started: started.map((e) => [e.kind, e.detail]) }).toEqual({
        waits: ['t3'],
        started: [['phase-cards-done', 'f1 Phase f1']],
      });
    } finally {
      hub.close();
    }
  });

  it.each(PAIRS)('%s board, %s word: the list of cards for a paid batch knows it', async (lang, of) => {
    const project = drafts(lang, of);
    const dataDir = path.join(`${project}-data`, 'plugins', 'credits');
    const api = credits({ project: { path: project }, dataDir, runner: () => 0, tickMs: 0, batchMs: -1 });
    try {
      const ids = async (draft: string) =>
        (await api.handle('batchCards', { draft })).cards.map((c: { id: string; draft: boolean }) => [c.id, c.draft]);
      expect(await ids('no')).toEqual([['t2', false]]);
      expect(await ids('only')).toEqual([
        ['t3', true],
        ['t1', true],
      ]);
    } finally {
      api.stop();
    }
  });

  it('is known in a board that an older version of the program saved', { timeout: 20000 }, async () => {
    const project = drafts('en', 'en');
    const folder = path.join(`${project}-data`, 'board-shot');
    const file = await withPlugin(project, async (api) => {
      await api.handle('board');
      // The board is saved some time after the reading.
      return vi.waitFor(
        () => {
          const name = fs.readdirSync(folder).find((n) => n.endsWith('.json'));
          expect(name).toBeDefined();
          return path.join(folder, String(name));
        },
        { timeout: 15000, interval: 50 },
      );
    });
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const c of saved.board.cards) {
      delete c.draft;
      c.title = `Saved ${c.id}`;
    }
    fs.writeFileSync(file, JSON.stringify(saved));

    // The files are read only after the answer, so the answer can only be the saved board.
    const { prime } = board;
    let go = () => {};
    const answered = new Promise<void>((done) => (go = done));
    board.prime = (...args: unknown[]) => answered.then(() => prime(...args));
    try {
      await withPlugin(project, async (api) => {
        const first = await api.handle('board');
        expect(first.cards.map((c: { title: string; draft: boolean }) => [c.title, c.draft])).toEqual([
          ['Saved t1', true],
          ['Saved t2', false],
          ['Saved t3', true],
        ]);
        // The reading that waited ends before the plugin is stopped: nothing is left to write after the test.
        go();
        // On a busy computer the reading takes longer than the board waits for it, and the answer is the saved board once more.
        await vi.waitFor(
          async () => {
            const fresh = await api.handle('board');
            expect(fresh.cards.map((c: { title: string }) => c.title)).toEqual(['Card t1', 'Card t2', 'Card t3']);
          },
          { timeout: 10000, interval: 50 },
        );
      });
    } finally {
      go();
      board.prime = prime;
    }
  });

  it('is only the word "yes"', () => {
    const { project } = newBoard('en', {
      t1: card('t1', ''),
      t2: card('t2', '', 'draft: maybe'),
      t3: card('t3', '', 'draft:'),
    });
    expect(board.read(project).cards.map((c: { draft: boolean }) => c.draft)).toEqual([false, false, false]);
  });
});

describe('the advisor of a card', () => {
  it.each(PAIRS)('%s board, %s word: the task of the agent has the line', (lang, of) => {
    const { project, folder } = newBoard(lang, {});
    const task = (word: string): string => {
      fs.writeFileSync(path.join(folder, 't1.md'), card('t1', '', 'model: opus', `advisor: ${word}`));
      return prompt.build(project, 't1').text;
    };
    const line = prompt.line('advisor', {}, undefined, false, lang === 'ru' ? '' : lang);
    expect(line).not.toBe('');
    expect(task(YES[of])).toContain(line);
    expect(task(NO[of])).not.toContain(line);
  });
});

describe('the passport', () => {
  it.each(PAIRS)('%s board, %s words: the start of the agents is set', (lang, of) => {
    const none = { ru: 'никаких', uk: 'ніяких', en: 'none', de: 'keine' }[of];
    const all = { ru: 'все', uk: 'все', en: 'all', de: 'alle' }[of];
    const start = (...head: string[]) => {
      const { project } = newBoard(lang, {}, head);
      expect(reasons(project, 'passport.md')).toEqual([]);
      return board.cardStart(project);
    };
    expect(start(`card_skills: ${NO[of]}`, `card_check: ${NO[of]}`, `card_mcp: ${none}`)).toMatchObject({
      skills: false,
      check: false,
      mcp: 'никаких',
      mcpSet: true,
    });
    expect(start(`card_skills: ${YES[of]}`, `card_check: ${YES[of]}`, `card_mcp: ${all}`)).toMatchObject({
      skills: true,
      check: true,
      mcp: 'все',
      mcpSet: true,
    });
  });

  it('names of servers are still names', () => {
    const { project } = newBoard('en', {}, ['card_mcp: playwright, all']);
    expect(board.cardStart(project)).toMatchObject({ mcp: ['playwright', 'all'], mcpSet: true });
  });

  const keys = ['card_skills', 'card_check', 'card_mcp'];
  it.each(LANGS.flatMap((lang) => keys.map((key) => [lang, key] as const)))(
    '%s, %s: a word that the remark advises removes the remark',
    (lang, key) => {
      const [said, ...more] = reasons(newBoard(lang, {}, [`${key}: a b?`]).project, 'passport.md');
      expect(more).toEqual([]);
      expect(said).toContain('a b?');
      // The words in quotes; the first is the wrong one.
      const advised = [...said.matchAll(/[«"„]([^»"“]+)[»"“]/g)].slice(1).map((m) => m[1]);
      expect(advised).toHaveLength(2);
      for (const word of advised) {
        const { project } = newBoard(lang, {}, [`${key}: ${word}`]);
        expect(reasons(project, 'passport.md')).toEqual([]);
        expect(Array.isArray(board.cardStart(project).mcp)).toBe(false);
      }
    },
  );
});

describe('a phase and a record', () => {
  it.each(PAIRS)('%s board, %s words: they are read', (lang, of) => {
    const { project } = newBoard(lang, {
      f1: phase('f1', `solo: ${YES[of]}`),
      f2: phase('f2', `solo: ${NO[of]}`),
      d1: text('d1', 'A', ['type: решение', `pattern: ${NO[of]}`, `global: ${YES[of]}`]),
    });
    const read = board.read(project);
    expect(read.errors).toEqual([]);
    expect(read.phases.map(board.phaseSolo)).toEqual([true, false]);
    expect(read.decisions[0]).toMatchObject({ pattern: 'нет', global: true });
  });

  it.each(LANGS)('%s: the error about a wrong word names the word of the board language', (lang) => {
    const { project } = newBoard(lang, {
      d1: text('d1', 'A', ['type: решение', 'pattern: robot']),
      d2: text('d2', 'B', ['type: решение', 'global: robot']),
    });
    const words = board.read(project).errors.map((e: { reason: string }) => e.reason.split(' '));
    expect(words).toHaveLength(2);
    expect(words[0]).toContain(NO[lang]);
    expect(words[1]).toContain(YES[lang]);
  });
});

describe('a change of the board language', () => {
  const TESTED: Record<Lang, string> = {
    ru: 'настоящая,только человек , robot',
    uk: 'справжня,лише людина , robot',
    en: 'real,human only , robot',
    de: 'echt,nur Mensch , robot',
  };
  it('translates the words of `tested` and nothing else in the line', () => {
    const { project, folder } = newBoard('ru', { t1: card('t1', '', `tested: ${TESTED.ru}`, 'draft: да') });
    const read = () => board.read(project).cards[0];
    const was = read();
    expect(was.tested).toEqual(['настоящая', 'только человек']);
    for (const lang of ['de', 'uk', 'en', 'ru'] as const) {
      board.setLang(project, lang);
      const lines = fs.readFileSync(path.join(folder, 't1.md'), 'utf8').split('\n');
      expect(lines).toContain(`tested: ${TESTED[lang]}`);
      // The labels in the text of the card are translated too: only the Russian text is the one of the start.
      expect(read()).toEqual(lang === 'ru' ? was : { ...was, body: expect.any(String) });
    }
  });
});

describe('a long run of spaces in the header of a card', { timeout: 60000 }, () => {
  const SPACES = ' '.repeat(40000);
  // With a time that grows as the square of the length the lines without a dash take seconds.
  it.each([
    ['check_by, no dash', `check_by: человек${SPACES}x`, { check_by: '' }],
    ['check_by, a dash', `check_by: человек${SPACES}— вид`, { check_by: 'человек', check_by_why: 'вид' }],
    ['check_by, hyphens', `check_by: человек ${'-x '.repeat(20000)}`, { check_by: '' }],
    ['used, no dash', `used: d12 помогла${SPACES}x`, { used: { d12: 'помогла' } }],
    ['used, a dash', `used: помогла: d12${SPACES}— нашёл причину`, { used: { d12: 'помогла' } }],
  ])('%s: does not hang the reading', (_, line, fields) => {
    const { project } = newBoard('ru', { t1: card('t1', '', line) });
    const from = performance.now();
    const read = board.read(project);
    expect(performance.now() - from).toBeLessThan(1000);
    expect(read.cards[0]).toMatchObject(fields);
  });
});

/** An environment with a test pipe and data folder named, outside any Kermach terminal. */
const named = (): NodeJS.ProcessEnv => {
  const env = guard.scrub(process.env);
  for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete env[k];
  delete env.ELECTRON_RUN_AS_NODE;
  return guard.childOptions({
    ...env,
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: path.join(work, 'data'),
    APPDATA: path.join(work, 'appdata'),
  });
};
const roadmap = (project: string, ...args: string[]): SpawnSyncReturns<string> =>
  spawnSync(process.execPath, [CLI, 'roadmap', ...args], {
    cwd: project,
    env: named(),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });

describe('a flag in the place of words', { timeout: 120000 }, () => {
  it.each([
    ['--check-run', ['--check-heavy']],
    ['--check-run', ['--check-by', 'human']],
    ['--check-run', ['-h']],
    ['--check-by', ['--check-heavy']],
    ['--files', ['--check-heavy']],
    ['--files', ['-h']],
    ['--why', ['--check', 'look']],
    ['--check', ['--why', 'so']],
    ['--text', ['--check', 'look']],
    ['--why', ['--check-heavy']],
  ])('roadmap new: %s does not take the next flag for its value: %j', (flag, next) => {
    const { project, folder } = newBoard('en', {});
    const before = fs.readdirSync(folder);
    const r = roadmap(project, 'new', 't', 'New', flag, ...next);
    expect([r.status, r.stdout]).toEqual([1, '']);
    expect(r.stderr).toContain(`${flag} needs a value`);
    expect(fs.readdirSync(folder)).toEqual(before);
  });

  it('roadmap new d: a key is not taken for the value of a field of a record', () => {
    const { project, folder } = newBoard('en', {});
    const before = fs.readdirSync(folder);
    for (const flag of ['--error', '--how', '--agent', '--type', '--stack', '--text']) {
      const r = roadmap(project, 'new', 'd', 'New', flag, '--global');
      expect([r.status, r.stdout], flag).toEqual([1, '']);
      expect(r.stderr, flag).toContain(`${flag} needs a value`);
    }
    expect(fs.readdirSync(folder)).toEqual(before);
  });

  it('a value that only begins like a key is a value still', () => {
    const { project, folder } = newBoard('en', {});
    const args = ['--text', '- a list item', '--why', '--force does not work', '--check', '-h'];
    const r = roadmap(project, 'new', 't', 'New', ...args);
    expect([r.status, r.stderr]).toEqual([0, '']);
    const made = fs
      .readdirSync(folder)
      .filter((n) => /^t\d+\.md$/.test(n))
      .map((n) => fs.readFileSync(path.join(folder, n), 'utf8'))
      .join('');
    for (const value of ['- a list item', '--force does not work', '-h']) expect(made).toContain(value);
  });

  /** A board with a card in work and a note: what the commands below would write to. */
  function working() {
    const made = newBoard('ru', { t1: card('t1', '').replace('status: в очереди', 'status: в работе') });
    expect(roadmap(made.project, 'new', 'd', 'Мысль', '--type', 'заметка').status).toBe(0);
    const all = () => fs.readdirSync(made.folder).map((n) => [n, fs.readFileSync(path.join(made.folder, n), 'utf8')]);
    return { ...made, all };
  }
  const closing = ['close', 't1', '--tested', 'настоящая'];
  it.each([
    ['--goal', ['new', 'f', 'Phase', '--goal', '--files']],
    ['--why', ['note', 'drop', 'd1', '--why', '--all']],
    ['--title', ['note', 'take', 'd1', '--title', '--all']],
    ['--phase', ['note', 'take', 'd1', '--phase', '--all']],
    ['--done', [...closing, '--done', '--force', '--no-file', 'why']],
    ['--done-file', [...closing, '--done-file', '--force', '--no-file', 'why']],
    ['--proof', [...closing, '--done', 'x', '--proof', '--force']],
    ['--used', [...closing, '--done', 'x', '--no-file', 'why', '--used', '--force']],
    ['--tested', ['close', 't1', '--done', 'x', '--no-file', 'why', '--tested', '--force']],
    ['--no-file', [...closing, '--done', 'x', '--no-file', '--force']],
    ['--summary', ['start', '--summary', '--force']],
    ['--text-file', ['answer', 't1', '--text-file', '--force']],
    ['--skip', ['human', 'f1.1', '--skip', '--done']],
  ])('%s does not take the next flag for its value: %j', (flag, args) => {
    const { project, all } = working();
    const before = all();
    const r = roadmap(project, ...args);
    expect([r.status, r.stdout]).toEqual([1, '']);
    expect(r.stderr).toContain(`после ${flag} нуж`);
    expect(all()).toEqual(before);
  });

  it('a reason that only begins like a key is a reason still', () => {
    const { project, folder } = working();
    const r = roadmap(project, 'note', 'drop', 'd1', '--why', '--force does not work');
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(fs.readFileSync(path.join(folder, 'd1.md'), 'utf8')).toContain('--force does not work');
  });

  it('close: a value that only begins like a key is a value still', () => {
    const { project, folder } = working();
    const r = roadmap(project, ...closing, '--done', '--force does not work', '--no-file', '--proof is not needed');
    expect([r.status, r.stderr]).toEqual([0, '']);
    const text = fs.readFileSync(path.join(folder, 't1.md'), 'utf8');
    for (const value of ['--force does not work', '--proof is not needed']) expect(text).toContain(value);
  });

  it('answer: an unknown key is an error, not the words of the person', () => {
    const { project, all } = working();
    const before = all();
    for (const args of [['--force'], ['yes', '--force'], ['--force', 'yes']]) {
      const r = roadmap(project, 'answer', 't1', ...args);
      expect([r.status, r.stdout], args.join(' ')).toEqual([1, '']);
      expect(r.stderr).toContain('не понял аргумент --force');
      expect(all()).toEqual(before);
    }
  });

  it.each([
    ['ru', 'после {a} нужно значение', 'не понял аргумент --force', 'в кавычках', 'сразу после номера карты'],
    ['uk', 'після {a} потрібне значення', 'не зрозумів аргумент --force', 'у лапках', 'одразу після номера картки'],
    ['en', '{a} needs a value', 'argument --force not understood', 'in quotes', 'right after the card number'],
    [
      'de',
      'nach {a} wird ein Wert benötigt',
      'Argument --force nicht verstanden',
      'in Anführungszeichen',
      'direkt nach der Kartennummer',
    ],
  ] as const)('%s: the refusals of a key are in the language of the board', (lang, value, unknown, quotes, place) => {
    const { project } = newBoard(lang, { t1: card('t1', ''), f1: phase('f1') });
    const said = (...args: string[]) => {
      const r = roadmap(project, ...args);
      expect([r.status, r.stdout], args.join(' ')).toEqual([1, '']);
      return r.stderr;
    };
    for (const args of [
      ['start', '--summary', '--force'],
      ['human', 'f1.1', '--skip', '--done'],
      ['new', 'f', 'Phase', '--goal', '--files'],
      ['note', 'drop', 'd1', '--why', '--all'],
      ['new', 't', 'New', '--why', '--check'],
      ['new', 't', 'New', '--files', '-h'],
      ['new', 't', 'New', '--text-file', ' '],
      ['new', 't', 'New', '--check-run', ' '],
      ['new', 't', 'New', '--goal', ' '],
      ['new', 't', 'New', '--priority', ' '],
    ])
      expect(said(...args), args.join(' ')).toContain(value.replace('{a}', args.at(-2)!));
    expect(said('answer', 't1', 'yes', '--text-file', 'answer.md')).toContain(place);
    const words = said('answer', 't1', 'yes', '--force');
    expect(words).toContain(unknown);
    expect(words).toContain(quotes);
    // The shell takes the quotes off one word, so the ways that work are named.
    for (const args of [['--force'], ['--', '--force']]) {
      const word = said('answer', 't1', ...args);
      expect(word).toContain(unknown);
      expect(word).toContain('kermach roadmap answer t1 --text-file ');
      expect(word).toMatch(/kermach roadmap answer t1 -[»”“"]/);
      expect(word).not.toContain(quotes);
    }
  });

  it('answer: one word with two dashes goes in the ways the refusal names, and who answers stays', () => {
    for (const from of [[], ['--from', 'session']]) {
      const { project, folder } = working();
      const read = () => fs.readFileSync(path.join(folder, 't1.md'), 'utf8');
      const command = ['kermach roadmap answer t1', ...from].join(' ');
      const refusal = roadmap(project, 'answer', 't1', ...from, '--force').stderr;
      expect(refusal).toContain(`${command} --text-file `);
      expect(refusal).toContain(`${command} -»`);
      fs.writeFileSync(path.join(project, 'answer.md'), '--by-file');
      roadmap(project, 'answer', 't1', ...from, '--text-file', 'answer.md');
      expect(read()).toContain('--by-file');
      spawnSync(process.execPath, [CLI, 'roadmap', 'answer', 't1', ...from, '-'], {
        cwd: project,
        env: named(),
        input: '--by-input',
        windowsHide: true,
        timeout: 30000,
      });
      expect(read()).toContain('--by-input');
    }
  });

  it('answer: --text-file after other words is told its place, not called unknown', () => {
    const { project, all } = working();
    const before = all();
    const r = roadmap(project, 'answer', 't1', 'yes', '--text-file', 'answer.md');
    expect([r.status, r.stdout]).toEqual([1, '']);
    expect(r.stderr).toContain('--text-file ставится сразу после номера карты');
    expect(r.stderr).not.toContain('не понял');
    expect(all()).toEqual(before);
  });

  it('answer: two dashes alone are no answer, among other words they are a dash', () => {
    const { project, folder, all } = working();
    const before = all();
    const r = roadmap(project, 'answer', 't1', '--');
    expect([r.status, r.stdout]).toEqual([1, '']);
    expect(all()).toEqual(before);
    roadmap(project, 'answer', 't1', 'variant 1', '--', 'the short one');
    expect(fs.readFileSync(path.join(folder, 't1.md'), 'utf8')).toContain('variant 1 -- the short one');
  });

  it('answer: words that only begin like a key are an answer still', () => {
    const { project, folder } = working();
    const r = roadmap(project, 'answer', 't1', '--force does not work');
    expect(r.stderr).not.toContain('не понял аргумент');
    expect(fs.readFileSync(path.join(folder, 't1.md'), 'utf8')).toContain('--force does not work');
  });

  it.each([
    ['ru', 'не понял аргумент --all'],
    ['uk', 'не зрозумів аргумент --all'],
    ['en', 'unknown argument --all'],
    ['de', 'unbekanntes Argument --all'],
  ] as const)('%s, roadmap find: an unknown flag is an error, not a word', (lang, said) => {
    const { project } = newBoard(lang, { t1: card('t1', '') });
    for (const args of [
      ['card', '--all'],
      ['--all', 'card'],
    ]) {
      const r = roadmap(project, 'find', ...args);
      expect([r.status, r.stdout]).toEqual([1, '']);
      expect(r.stderr).toContain(`roadmap find: ${said}`);
    }
    // Inside a phrase in quotes it is a word.
    expect(roadmap(project, 'find', 'card --all').status).toBe(0);
  });
});
