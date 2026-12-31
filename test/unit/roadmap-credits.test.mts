// A card whose job on credits waits or goes is not given to an agent a second time: the same work would be done and paid for twice.
// The real main part of the roadmap with files of a board; the jobs are files too, no agent and no runner is started.
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const credits = require('../../plugins/credits/main.js');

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
beforeAll(() => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-credits-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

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
