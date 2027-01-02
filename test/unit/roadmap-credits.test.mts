// A card whose job on credits waits or goes is not given to an agent a second time: the same work would be done and paid for twice.
// The real main part of the roadmap with files of a board; the jobs are files too, no agent and no runner is started.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { trustFolders } = require('../trusted.cjs');
/** The data folder of the program, named before its files are loaded: the answers about the folders lie there. */
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-data-'));
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_PIPE = require('../guard.cjs').mintPipe('test');
afterAll(() => fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5 }));
const credits = require('../../plugins/credits/main.js');
const origin = require('../../plugins/credits/origin.js');
const projectKey = require('../../plugins/roadmap/project-key.js');
const checkAllow = require('../../plugins/roadmap/check-allow.js');

const cardFile = (id: string, status: string, depends = '') =>
  `---\nid: ${id}\nphase: f1\nstatus: ${status}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: [${depends}]\nhuman: без человека\ncreated: 2026-12-01 09:00\n---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: \`type ${id}.txt\`.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
const PHASE = '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase of the test.\nПризнаки готовности:\n- [ ] one\n';
/** No process has this number. */
const DEAD = '999999999';

const open: { stop: () => void; dir: string }[] = [];
afterEach(() => {
  for (const o of open.splice(0)) {
    o.stop();
    fs.rmSync(o.dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
/** The language of the program. */
function language(lang: string) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
}
beforeEach(() => language('en'));

/** The main part on a board of cards in the queue; the poll of stuck cards, which also moves the waves, goes every 40 ms. */
function start(cards: Record<string, string>, more: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-'));
  const project = path.join(dir, 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(root, 'f1.md'), PHASE);
  for (const [id, depends] of Object.entries(cards))
    fs.writeFileSync(path.join(root, `${id}.md`), cardFile(id, 'в очереди', depends));
  trustFolders(DATA, project);
  let bag: any = { stall: { pollSec: 0.04, firstSec: 0.04, gatherSec: 0.04, quietMin: 0.0005 }, ...more };
  const tabs: any[] = [];
  const log: string[] = [];
  const make = () =>
    require('../../plugins/roadmap/main.js')({
      id: 'roadmap',
      project: { id: 'p1', name: 'shop', path: project },
      dataDir: data,
      log: (m: string) => log.push(m),
      settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
      send: () => true,
      readTab: async () => ({ text: '' }),
      writeTab: async () => ({ ok: true }),
      terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
      onState: () => () => {},
      openTab: async (o: any) => {
        const sid = `s${tabs.length + 1}`;
        const tab = { sid, kind: o.kind, state: 'working', alive: true, pid: 4, ownTitle: o.title };
        tabs.push(tab);
        return { session: structuredClone(tab) };
      },
      showTab: async () => ({ ok: true }),
      notify: () => {},
    });
  let api = make();
  const here = { stop: () => api.stop('test'), dir };
  open.push(here);
  const file = (id: string) => path.join(root, `${id}.md`);
  const p = {
    log,
    dir,
    project,
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    set: (v: Record<string, unknown>) => {
      bag = { ...bag, ...v };
    },
    /** The window is closed; the next call of open() is the window opened again. */
    close: () => api.stop('test'),
    open: () => {
      api = make();
    },
    status: (id: string) => /^status: (.*)$/m.exec(fs.readFileSync(file(id), 'utf8'))![1],
    /** The cards that have a tab: their numbers stand before the point in its title. */
    started: () => tabs.flatMap((t) => String(t.ownTitle).split('·')[0]!.match(/t\d+/g) ?? []),
    send: async (id: string) => {
      const r = await api.handle('creditsSend', id);
      expect(r.error).toBeUndefined();
      expect(p.status(id)).toBe('в работе');
      return String(r.id);
    },
    /** The person puts a card back into the queue. at is the time of the file. */
    back: (id: string, at?: number) => {
      fs.writeFileSync(file(id), cardFile(id, 'в очереди', cards[id]));
      if (at) fs.utimesSync(file(id), at / 1000, at / 1000);
    },
    head: (job: string) => credits.get(project, job).head,
    edit: (id: string, from: string, to: string) =>
      fs.writeFileSync(file(id), fs.readFileSync(file(id), 'utf8').replace(from, to)),
    /** One more line in the head of the card. */
    key: (id: string, line: string) =>
      fs.writeFileSync(file(id), fs.readFileSync(file(id), 'utf8').replace('\nhuman:', `\n${line}\nhuman:`)),
    /** The words of the card name this command. */
    names: (id: string, command: string) =>
      fs.writeFileSync(file(id), fs.readFileSync(file(id), 'utf8').replace(`type ${id}.txt`, command)),
    job: (job: string, head: Record<string, string>) =>
      credits.patchHead(path.join(project, credits.DIR, `${job}.md`), head),
    wave: async (mode: string, ids: string[] = []) => {
      let w = await api.handle('wave', 'f1', mode, ids);
      if (w.error) w = await api.handle('waveForce', 'f1');
      expect(w.error).toBeUndefined();
      return w.wave;
    },
    /** What the wave says of a card. */
    item: async (id: string) => (await api.handle('board')).waves.at(-1).items.find((x: { id: string }) => x.id === id),
  };
  return p;
}
type Plugin = ReturnType<typeof start>;

const going = { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) };
const HOLDS: [what: string, head: Record<string, string>][] = [
  ['waits for its turn', {}],
  ['goes', going],
];
const FREE: [what: string, head: Record<string, string>][] = [
  ['did not pass', { status: 'не прошло', result: 'no' }],
  ['has lost its runner', { status: 'идёт', pid: DEAD, pid_at: String(Date.now()) }],
];

describe('a folder that became a link: nothing is deleted behind it', { timeout: 20000 }, () => {
  /** The folder .kermach/<name> lies elsewhere from now on, with this file in it. */
  const moved = (p: Plugin, name: string, file: string) => {
    const [at, other] = [path.join(p.project, '.kermach', name), path.join(p.dir, 'other')];
    fs.rmSync(at, { recursive: true, force: true });
    fs.mkdirSync(other);
    fs.symlinkSync(other, at, 'junction');
    fs.writeFileSync(path.join(other, file), 'mine');
    return path.join(other, file);
  };

  it.each([
    ['in the project', false],
    ['elsewhere', true],
  ])('the note of a wave over remarks, with the folder of the analyses %s', async (_where, away) => {
    const p = start({ t1: '' });
    const root = path.join(p.project, '.kermach', 'roadmap');
    fs.writeFileSync(path.join(root, 'f1.md'), PHASE.replace('идёт', 'готова'));
    fs.writeFileSync(path.join(root, 'f2.md'), PHASE.replace('id: f1', 'id: f2'));
    fs.writeFileSync(path.join(root, 't1.md'), cardFile('t1', 'в очереди').replace('phase: f1', 'phase: f2'));
    fs.writeFileSync(
      path.join(root, 't2.md'),
      cardFile('t2', 'в очереди', 't1')
        .replace('phase: f1', 'phase: f2')
        .replace('kind: сделать', 'kind: ревью')
        .replace('`type t2.txt`', 'one'),
    );
    p.set({ phaseReview: { [projectKey.keyOf(p.project)]: { f2: { round: 1, st: 'done', serious: 0 } } } });
    let note = path.join(p.project, '.kermach', 'grades', 'launch-f2.json');
    if (away) note = moved(p, 'grades', 'launch-f2.json');
    else {
      fs.mkdirSync(path.dirname(note));
      fs.writeFileSync(note, 'old');
    }
    const answer = await p.handle('wave', 'f2', 'all', []);
    expect(p.log.join(' '), JSON.stringify(answer)).toContain('серьёзных замечаний нет');
    expect(fs.existsSync(note)).toBe(away);
  });

  it.each([
    ['in the project', false],
    ['elsewhere', true],
  ])('the job that could not be kept, with the folder of the jobs %s', async (_where, away) => {
    const p = start({ t1: '' });
    let file = path.join(p.project, credits.DIR, 'c1.md');
    const send = vi.spyOn(origin, 'send').mockImplementation(() => {
      expect(fs.existsSync(file)).toBe(true);
      if (away) file = moved(p, 'credits', 'c1.md');
      throw new Error('no place');
    });
    try {
      expect((await p.handle('creditsSend', 't1')).error).toContain('no place');
    } finally {
      send.mockRestore();
    }
    expect(fs.existsSync(file)).toBe(away);
  });

  it('a job is not made where the folder of the jobs already lies elsewhere', async () => {
    const p = start({ t1: '' });
    const mine = moved(p, 'credits', 'a.txt');
    expect((await p.handle('creditsSend', 't1')).error).toContain('.kermach');
    expect(fs.readdirSync(path.dirname(mine))).toEqual(['a.txt']);
  });
});

describe('a card whose job on credits holds it', { timeout: 20000 }, () => {
  describe.each(HOLDS)('the job %s', (_what, head) => {
    it.each([
      ['in work, as credits have put it', false],
      ['put back into the queue', true],
    ])('is not started by hand: %s', async (_name, queued) => {
      const p = start({ t1: '' });
      const job = await p.send('t1');
      p.job(job, head);
      if (queued) p.back('t1');
      for (const opt of [{}, { bg: true }, { credits: true }]) {
        const r = await p.handle('run', 't1', opt);
        expect(r.error).toBe(`t1 is already on credits: job ${job}`);
      }
      expect(p.started()).toEqual([]);
      expect(p.status('t1')).toBe(queued ? 'в очереди' : 'в работе');
    });

    it.each([
      ['named', ['t1', 't2']],
      ['of the phase', []],
    ])('is not taken by one agent for several cards: %s', async (_name, ids) => {
      const p = start({ t1: '', t2: '' });
      p.job(await p.send('t1'), head);
      p.back('t1');
      const r = await p.handle('runOne', ids, 'f1');
      expect(r.error).toBeUndefined();
      expect([r.ids, r.skipped]).toEqual([['t2'], [{ id: 't1', why: 'credits' }]]);
      expect(p.started()).toEqual(['t2']);
    });

    it('is not started by the wave in which it waited', async () => {
      const p = start({ t1: '', t2: '', t3: '' }, { maxRuns: 1 });
      await p.wave('all');
      await expect.poll(p.started).toEqual(['t1']);
      p.job(await p.send('t2'), head);
      p.back('t2');
      p.set({ maxRuns: 3 });
      // The one after it is started: the wave has passed the card by.
      await expect.poll(p.started, { timeout: 5000 }).toEqual(['t1', 't3']);
      expect(await p.item('t2')).toMatchObject({ st: 'off', why: 'на кредитах' });
      const w = (await p.handle('board')).waves[0];
      expect(w.skipped).toEqual([{ id: 't2', why: 'credits' }]);
      expect(p.status('t2')).toBe('в очереди');
    });

    it('is not started by an interrupted wave that goes on', async () => {
      const p = start({ t1: '', t2: '', t3: '' }, { maxRuns: 1 });
      const { id } = await p.wave('all');
      await expect.poll(p.started).toEqual(['t1']);
      const before = Date.now() - 60000;
      p.close();
      p.open();
      p.job(await p.send('t2'), head);
      // Not a change after the stop: the job alone holds the card.
      p.back('t2', before);
      const r = await p.handle('waveResume', id);
      expect(r.error).toBeUndefined();
      expect(r.wave.skipped).toEqual([{ id: 't2', why: 'credits' }]);
      p.set({ maxRuns: 3 });
      await expect.poll(p.started, { timeout: 5000 }).toEqual(['t1', 't3']);
      expect(p.status('t2')).toBe('в очереди');
    });
  });

  it.each(FREE)('is free again when the job %s', async (_what, head) => {
    const p: Plugin = start({ t1: '', t2: '' });
    p.job(await p.send('t1'), head);
    p.back('t1');
    const r = await p.handle('runOne', [], 'f1');
    expect([r.ids, r.skipped]).toEqual([['t1', 't2'], []]);
    const q: Plugin = start({ t1: '' });
    q.job(await q.send('t1'), head);
    q.back('t1');
    expect((await q.handle('run', 't1')).error).toBeUndefined();
    expect(q.started()).toEqual(['t1']);
  });

  it('is not taken by the same wave after the job either, only by the person', async () => {
    const p = start({ t1: '', t2: '', t3: '' }, { maxRuns: 1 });
    await p.wave('all');
    await expect.poll(p.started).toEqual(['t1']);
    const job = await p.send('t2');
    p.back('t2');
    await expect.poll(async () => (await p.item('t2')).st).toBe('off');
    p.job(job, { status: 'прошло', result: 'done' });
    p.set({ maxRuns: 3 });
    await expect.poll(p.started, { timeout: 5000 }).toEqual(['t1', 't3']);
    expect((await p.handle('run', 't2')).error).toBeUndefined();
    expect(p.started()).toEqual(['t1', 't3', 't2']);
  });

  it('gets the check command that the form has shown before', async () => {
    const p = start({ t1: '' });
    p.names('t1', 'node check.cjs');
    const { check } = await p.handle('creditsCheck', 't1');
    expect(check).toBe('node check.cjs');
    expect(p.head(await p.send('t1')).check).toBe(check);
    expect(await p.handle('creditsCheck', 't9')).toEqual({ error: 'gone' });
  });

  it.each(['ru', 'en', 'uk', 'de'])('%s: the reason without a tick is in the language of the program', async (lang) => {
    language(lang);
    // Where the program looks for the dictionaries of its plugins.
    require('../../dist/main/i18n.js').init({ dataDir: path.resolve('test', 'unit'), log: () => {} });
    const dict = JSON.parse(fs.readFileSync(path.resolve(`plugins/translate/${lang}.json`), 'utf8'));
    const p = start({ t1: '', t2: '', t3: '', t4: '', t5: '' });
    p.edit('t1', 'human: без человека', 'human: нужен человек');
    p.edit('t2', 'agent: claude', 'agent: codex');
    p.names('t3', 'node deploy.js');
    p.key('t4', 'check_heavy: да');
    const { rows } = await p.handle('creditsPlan', 'f1');
    expect(rows.map((r: any) => r.why)).toEqual([
      dict['roadmap.wave.why.human'],
      dict['roadmap.cr.whyAgent'].replace('{agent}', 'codex'),
      dict['roadmap.cr.whyProd'],
      dict['roadmap.cr.whyHeavy'],
      '',
    ]);
  });

  describe('from the form of one card', () => {
    it('is told what is seen of the command and whether it is ever run', async () => {
      const p = start({ t1: '', t2: '' });
      const line = `node a${String.fromCodePoint(0x202e)}b.cjs`;
      p.names('t1', line);
      p.key('t2', 'check_run: node a.cjs && node b.cjs');
      expect(await p.handle('creditsCheck', 't1')).toEqual({
        check: line,
        checkShown: 'node a<U+202E>b.cjs',
        checkNever: true,
      });
      expect(await p.handle('creditsCheck', 't2')).toEqual({ check: '', checkShown: '', checkNever: true });
    });

    it.each([
      ['another command', 'node one.cjs', (p: Plugin) => p.edit('t1', 'node one.cjs', 'node two.cjs')],
      [
        'a command that is never run in place of none',
        'the words say how',
        (p: Plugin) => p.key('t1', 'check_run: node a.cjs && node b.cjs'),
      ],
    ])('the card goes only with what the form has shown: %s', async (_what, first, change) => {
      const p = start({ t1: '' });
      p.names('t1', first);
      const seen = await p.handle('creditsCheck', 't1');
      change(p);
      const r = await p.handle('creditsSend', 't1', { budget: '3', ...seen });
      const now = await p.handle('creditsCheck', 't1');
      expect(r).toEqual({ error: expect.stringContaining('t1'), now });
      expect(p.status('t1')).toBe('в очереди');
      const sent = await p.handle('creditsSend', 't1', { budget: '3', ...now });
      expect(p.head(sent.id).check || '').toBe(now.check);
    });
  });

  describe('from the window of the phase', () => {
    const pick = (row: any) => ({
      id: row.id,
      model: 'sonnet',
      effort: 'низкое',
      budget: '3',
      check: row.check,
      checkNever: row.checkNever,
    });

    it('has the check command that the window has shown', async () => {
      const p = start({ t1: '', t2: '' });
      p.names('t1', 'node check.cjs');
      p.names('t2', 'the words say how');
      const { rows } = await p.handle('creditsPlan', 'f1');
      expect(rows.map((r: any) => [r.check, r.checkShown])).toEqual([
        ['node check.cjs', 'node check.cjs'],
        ['', ''],
      ]);
      const r = await p.handle('creditsPhase', 'f1', rows.map(pick));
      expect(r.sent.map((x: any) => [x.card, p.head(x.id).check || ''])).toEqual([
        ['t1', 'node check.cjs'],
        ['t2', ''],
      ]);
    });

    it('a sign that is not seen or that turns the letters around is shown by its code', async () => {
      const p = start({ t1: '' });
      const line = `node a${String.fromCodePoint(0x202e)}b${String.fromCodePoint(0xa0)}c.cjs`;
      p.names('t1', line);
      const [row] = (await p.handle('creditsPlan', 'f1')).rows;
      expect(row).toMatchObject({ check: line, checkShown: 'node a<U+202E>b<U+00A0>c.cjs' });
    });

    it('the window is told of a command that goes with no job', async () => {
      const p = start({ t1: '', t2: '' });
      p.key('t1', 'check_run: node a.cjs && node b.cjs');
      p.names('t2', 'node check.cjs');
      const { rows } = await p.handle('creditsPlan', 'f1');
      expect(rows.map((r: any) => [r.check, r.checkNever])).toEqual([
        ['', true],
        ['node check.cjs', false],
      ]);
      const r = await p.handle('creditsPhase', 'f1', rows.map(pick));
      expect(r.fail).toEqual([]);
      expect(r.sent.map((x: any) => p.head(x.id).check || '')).toEqual(['', 'node check.cjs']);
    });

    const HIDDEN = `node a${String.fromCodePoint(0x202e)}b.cjs`;
    it.each([
      ['two commands in the words', 'names', 'node a.cjs && node b.cjs'],
      ['a hidden sign in the words', 'names', HIDDEN],
      ['a hidden sign in the key', 'key', HIDDEN],
    ] as const)('says of a command that goes with the job that it is never run: %s', async (_what, where, line) => {
      const p = start({ t1: '' });
      p[where]('t1', where === 'key' ? `check_run: ${line}` : line);
      const row = async () => (await p.handle('creditsPlan', 'f1')).rows[0];
      expect(await row()).toMatchObject({ check: line, checkNever: true });
      // The same for a card whose agent has started with another command.
      if (where === 'key') {
        const data = path.join(p.dir, 'data', 'plugins-data', 'roadmap');
        checkAllow.remember(data, p.project, [{ id: 't1', check_run: 'node first.cjs' }]);
        expect(await row()).toMatchObject({ check: line, checkNever: true });
      }
    });

    it('nothing of the phase goes while a card has a command that is never run and the window has shown none', async () => {
      const p = start({ t1: '', t2: '' });
      p.names('t1', 'the words say how');
      p.names('t2', 'node check.cjs');
      const seen = (await p.handle('creditsPlan', 'f1')).rows;
      p.key('t1', 'check_run: node a.cjs && node b.cjs');
      const r = await p.handle('creditsPhase', 'f1', seen.map(pick));
      expect(r).toMatchObject({ sent: [], fail: [], moved: ['t1'] });
      expect(r.plan.rows[0]).toMatchObject({ check: '', checkNever: true });
      expect(p.status('t2')).toBe('в очереди');
      expect((await p.handle('creditsPhase', 'f1', r.plan.rows.map(pick))).sent).toHaveLength(2);
    });

    it.each([
      ['two commands', 'node a.cjs && node b.cjs', ''],
      ['a hidden sign', HIDDEN, HIDDEN],
    ])(
      'a command that is never run is told from none when the approvals cannot be read: %s',
      async (_what, line, check) => {
        const p = start({ t1: '', t2: '' });
        p.key('t1', `check_run: ${line}`);
        p.names('t2', 'the words say how');
        const data = path.join(p.dir, 'data', 'plugins-data', 'roadmap');
        fs.mkdirSync(path.join(data, 'check-allow'), { recursive: true });
        fs.writeFileSync(path.join(data, 'check-allow', `${projectKey.nameOf(p.project)}.json`), 'not a list');
        const { rows } = await p.handle('creditsPlan', 'f1');
        expect(rows.map((r: any) => [r.check, r.checkNever])).toEqual([
          [check, true],
          ['', false],
        ]);
      },
    );

    it('nothing of the phase goes while a command is another one than the person has seen', async () => {
      const p = start({ t1: '', t2: '' });
      p.names('t1', 'node one.cjs');
      p.names('t2', 'node two.cjs');
      const { rows } = await p.handle('creditsPlan', 'f1');
      p.key('t2', 'check_run: node other.cjs');
      const r = await p.handle('creditsPhase', 'f1', rows.map(pick));
      expect(r).toMatchObject({ sent: [], fail: [], moved: ['t2'] });
      expect(r.plan.rows.map((x: any) => x.check)).toEqual(['node one.cjs', 'node other.cjs']);
      expect([p.status('t1'), p.status('t2'), credits.read(p.project)]).toEqual(['в очереди', 'в очереди', []]);
      // The changed card is not picked: the other one goes.
      const one = await p.handle('creditsPhase', 'f1', rows.slice(0, 1).map(pick));
      expect(one.sent.map((x: any) => x.card)).toEqual(['t1']);
      // The new command has been seen.
      const all = await p.handle('creditsPhase', 'f1', r.plan.rows.map(pick));
      expect(all.sent.map((x: any) => p.head(x.id).check)).toEqual(['node other.cjs']);
    });

    it('a card that has left the queue is named also when nothing goes because of the command of another one', async () => {
      const p = start({ t1: '', t2: '', t3: '' });
      p.names('t1', 'node one.cjs');
      const { rows } = await p.handle('creditsPlan', 'f1');
      p.key('t1', 'check_run: node other.cjs');
      await p.handle('update', 't3', { status: 'в работе' });
      const r = await p.handle('creditsPhase', 'f1', rows.map(pick));
      expect(r).toMatchObject({ sent: [], moved: ['t1'], fail: [{ id: 't3' }] });
      expect(r.fail[0].error).toMatch(/^t3: /);
      expect(r.plan.rows.map((x: any) => x.id)).toEqual(['t1', 't2']);
    });

    it('the window is told of each card that did not go, and what is still in the queue', async () => {
      const p = start({ t1: '', t2: '', t3: '' });
      p.key('t1', 'check_run: node check.cjs');
      const { rows } = await p.handle('creditsPlan', 'f1');
      const data = path.join(p.dir, 'data', 'plugins-data', 'roadmap', 'check-allow');
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(path.join(data, `${projectKey.nameOf(p.project)}.json`), 'not a list');
      // Meanwhile an agent has taken a card.
      p.edit('t3', 'status: в очереди', 'status: в работе');
      const r = await p.handle('creditsPhase', 'f1', rows.map(pick));
      expect(r.sent.map((x: any) => x.card)).toEqual(['t2']);
      expect(r.fail).toEqual([
        { id: 't1', error: expect.stringContaining('approvals of the check commands cannot be read') },
        { id: 't3', error: 't3: no longer in the queue of this phase' },
      ]);
      expect(r.plan.rows.map((x: any) => x.id)).toEqual(['t1']);
      expect([p.status('t1'), p.status('t2')]).toEqual(['в очереди', 'в работе']);
    });

    it('a card without the command that was seen does not go', async () => {
      const p = start({ t1: '' });
      p.names('t1', 'node check.cjs');
      const r = await p.handle('creditsPhase', 'f1', [{ id: 't1', model: 'sonnet', effort: 'низкое', budget: '3' }]);
      expect(r).toMatchObject({ sent: [], moved: ['t1'] });
      expect(p.status('t1')).toBe('в очереди');
    });
  });

  it.each([
    ['in work', false, 'there is no agent tab — restart the card'],
    ['in the queue', true, 'nobody will run it: run it by hand'],
  ])('%s, is not a reason to ask for a restart', async (_name, queued, words) => {
    const p = start({ t1: '', t2: 't1' });
    const job = await p.send('t1');
    if (queued) p.back('t1', Date.now() - 60000);
    await p.wave('all');
    const asked = () => p.log.some((l) => l.includes(words));
    const waits = async () => (await p.item('t2')).st;
    await expect.poll(waits).toBe('wait');
    await new Promise((ok) => setTimeout(ok, 400));
    expect(p.log.filter((l) => l.startsWith('t2: карта встала'))).toEqual([]);
    // The runner has died: now nobody is at the card, and the main session hears of it.
    p.job(job, { status: 'идёт', pid: DEAD, pid_at: String(Date.now()) });
    await expect.poll(asked, { timeout: 5000 }).toBe(true);
  });
});
