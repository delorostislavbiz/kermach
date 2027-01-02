// What the program does with the check command of a card, with the checker agent and with a job on credits in a folder the person
// has not trusted: nothing is started, no card, phase or job is written, and the work goes on by itself after "I trust it".
// What these tests stand on is in run-untrusted.mts; the jobs on credits go on in run-untrusted-goes-on.test.mts.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { rest, until } from './roadmap-check-fast.mts';
import { picture, rowsOf } from './roadmap-window.mts';
import {
  ANSWER,
  ASKED,
  board,
  born,
  cardFile,
  CHECKED,
  checkRun,
  credits,
  damage,
  dirAlive,
  grader,
  hold,
  jobs,
  LINE,
  lines,
  nothing,
  ONE_LINE,
  onStart,
  origin,
  QUEUE,
  rule,
  runTrust,
  start,
  started,
  THROWN,
  thrown,
} from './run-untrusted.mts';
import type { Plugin } from './run-untrusted.mts';

describe('the check command in a folder that is not trusted', { timeout: 60_000 }, () => {
  const run = (p: Plugin, more: object = {}) => checkRun.run({ cmd: LINE, cwd: p.project, ...more });
  const REFUSED = { st: 'notStarted', why: 'refused', untrusted: THROWN };

  it('neither the command nor its helper is started, and the consent is not asked for', async () => {
    const p = start();
    p.say('no');
    let asked = 0;
    await nothing(p, async () => expect(await run(p, { may: () => (asked++, '') })).toMatchObject(REFUSED));
    expect(asked).toBe(0);
  });

  it.each([
    ['taken back', (p: Plugin) => p.say('no'), /не доверяют|not trusted/],
    ['damaged', (p: Plugin) => damage(p.project), /не читается|cannot be read/],
  ])('the answer is %s while the check waits for its turn', async (_how, lose, words) => {
    const other = start();
    hold(true);
    const first = run(other);
    await until(() => other.runs().length === 1);
    const p = start();
    let waits = false;
    const mine = run(p, { onWait: () => (waits = true) });
    await until(() => waits);
    lose(p);
    hold(false);
    expect((await first).st).toBe('passed');
    const refused = await mine;
    expect(refused).toMatchObject({ st: 'notStarted', why: 'refused', untrusted: { code: 'UNTRUSTED' } });
    expect(refused.untrusted?.message).toMatch(words);
    expect(p.runs()).toEqual([]);
  });

  it.runIf(process.platform === 'win32')('the answer is taken back while the helper starts', async () => {
    const p = start();
    onStart((c) => {
      if (/helper-|powershell/i.test(c.spawnfile ?? '')) p.say('no');
    });
    expect(await run(p)).toMatchObject(REFUSED);
    expect(p.runs()).toEqual([]);
  });

  it('of a card: the card waits, the journal says it once, and the command goes after the answer', async () => {
    const p = start({ line: LINE });
    await p.open();
    p.say('no');
    p.done();
    await nothing(p, async () => {
      await p.handle('board');
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await p.handle('checkState', 't1')).toMatchObject({ going: 'trust' });
      expect([p.notes, p.typed]).toEqual([[], []]);
    });
    p.say('yes');
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.runs()).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
    await until(async () => !(await p.handle('checkState', 't1')).going);
  });

  it('of a card that was finished elsewhere: after the answer about the folder it still waits for the press', async () => {
    const p = start({ line: LINE });
    await p.open();
    p.say('no');
    p.done(false);
    const waits = async () =>
      expect(await p.handle('checkState', 't1')).toMatchObject({ press: [expect.stringContaining('t1|')] });
    await nothing(p, async () => {
      await p.handle('board');
      await rest(300);
      await waits();
      p.say('yes');
      await rest(500);
      await waits();
    });
  });

  it('kermach roadmap close', async () => {
    const p = start({ line: LINE });
    const proofs = path.join(p.project, '.kermach', 'proofs', 't1');
    fs.mkdirSync(proofs, { recursive: true });
    fs.writeFileSync(path.join(proofs, 'out.txt'), 'seen\n');
    fs.writeFileSync(path.join(proofs, board.CHECKLIST), '- one line — .kermach/proofs/t1/out.txt\n');
    const proof = ['--done', 'it is there', '--proof', '.kermach/proofs/t1/out.txt', '--tested', 'настоящая'];
    const close = () => p.cli('roadmap', 'close', 't1', ...proof);
    p.say('no');
    await nothing(p, async () => {
      expect(await close()).toEqual({ code: 5, out: ONE_LINE });
      expect(rule.read(p.data, p.project, true).cards.t1?.stop).toBeUndefined();
    });
    p.say('yes');
    expect((await close()).code).toBe(0);
    expect(p.runs()).toHaveLength(1);
  });

  it('of the whole project: the phase waits, the journal says it once, and the command goes after the answer', async () => {
    const p = start({ all: LINE });
    await p.open();
    p.say('no');
    p.done();
    const check = async () => (await p.handle('board')).phaseChecks?.f1?.st;
    await nothing(p, async () => {
      await check();
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await check()).toBe('trust');
      expect(p.notes).toEqual([]);
    });
    p.say('yes');
    await until(async () => (await check()) === 'passed');
    expect(p.runs()).toHaveLength(1);
  });

  it('kermach roadmap accept', async () => {
    const p = start({ all: LINE });
    p.done();
    p.say('no');
    await nothing(p, async () => {
      expect(await p.cli('roadmap', 'accept', 'f1')).toEqual({ code: 5, out: ONE_LINE });
    });
    p.say('yes');
    await p.cli('roadmap', 'accept', 'f1');
    expect(p.runs()).toHaveLength(1);
  });
});

/** The phase f1 is over, and f2 with its review card stands in the queue: its wave asks the checker first. */
const twoPhases = () => {
  const p = start({ checker: true });
  const cards = path.join(p.project, '.kermach', 'roadmap');
  const was = p.text('f1');
  fs.writeFileSync(path.join(cards, 'f1.md'), was.replace('идёт', 'готова'));
  fs.writeFileSync(path.join(cards, 'f2.md'), was.replace('id: f1', 'id: f2'));
  const next = cardFile('').replace('phase: f1', 'phase: f2').replace('в работе', 'в очереди');
  fs.writeFileSync(path.join(cards, 't2.md'), next.replace('id: t1', 'id: t2'));
  const review = next.replace('id: t1', 'id: t3').replace('kind: сделать', 'kind: ревью');
  fs.writeFileSync(
    path.join(cards, 't3.md'),
    review.replace('depends: []', 'depends: [t2]').replace('by eye.', 'one.'),
  );
  return p;
};

describe('the checker agent in a folder that is not trusted', { timeout: 60_000 }, () => {
  it('is not started', async () => {
    const p = start();
    p.say('no');
    await nothing(p, async () => expect(await grader.grade(p.project, 'x')).toMatchObject({ trust: THROWN }));
  });

  it('is not started a second time when the answer was taken back after the first', async () => {
    const p = start();
    fs.writeFileSync(ANSWER, 'no JSON');
    hold(true);
    const g = grader.grade(p.project, 'x');
    await until(() => lines(CHECKED).length === 1);
    p.say('no');
    hold(false);
    expect(await g).toMatchObject({ trust: THROWN });
    expect(lines(CHECKED)).toHaveLength(1);
  });

  it('is not left at work when its check is called off at once', async () => {
    const p = start();
    const g = grader.shared('k', p.project, 'x');
    expect(grader.cancel('k')).toBe(true);
    await g;
    expect(lines(CHECKED)).toEqual([]);
  });

  it('of a card: the card stays done, the journal says it once, and the checker comes after the answer', async () => {
    const p = start({ checker: true });
    await p.open();
    await p.launch();
    p.say('no');
    p.done();
    await nothing(p, async () => {
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect((await p.handle('board')).grades).toMatchObject([{ card: 't1', st: 'trust', round: 1 }]);
      expect(p.notes).toEqual([]);
    });
    p.say('yes');
    await until(() => /^checked: /m.test(p.text()));
    expect(lines(CHECKED)).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('of a phase before its wave: the round waits, the journal says it once, and the checker comes after the answer', async () => {
    const p = twoPhases();
    p.done();
    await p.open();
    p.say('no');
    await nothing(p, async () => {
      expect((await p.handle('wave', 'f2', 'all', [])).error).toMatch(/не доверяют/);
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect((await p.handle('board')).reviews).toMatchObject([{ trust: true }]);
    });
    p.say('yes');
    await until(() => lines(CHECKED).length);
    expect(lines(CHECKED)).toHaveLength(1);
    await until(async () => !(await p.handle('board')).reviews.length);
  });

  it('kermach roadmap grade writes nothing into the card', async () => {
    const p = start({ checker: true });
    p.done();
    p.say('no');
    await nothing(p, async () => expect(await p.cli('roadmap', 'grade', 't1')).toEqual({ code: 5, out: ONE_LINE }));
  });
});

describe('a file of the window that has another name elsewhere keeps what is in it there', { timeout: 60_000 }, () => {
  /** The file .kermach/<at> of the project is the same file as one beside the project. */
  const twin = (p: Plugin, at: string) => {
    const [mine, file] = [path.join(p.dir, 'mine.txt'), path.join(p.project, '.kermach', at)];
    fs.writeFileSync(mine, 'mine');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.linkSync(mine, file);
    return { mine: () => fs.readFileSync(mine, 'utf8'), file: () => fs.readFileSync(file, 'utf8') };
  };

  it('the report of the checker of a card', async () => {
    const p = start({ checker: true });
    const it = twin(p, 'grades/t1-1.md');
    await p.open();
    await p.launch();
    p.done();
    await until(() => /^checked: /m.test(p.text()));
    expect(it.mine()).toBe('mine');
    expect(it.file()).toContain('t1');
  });

  it('what the command of a card has said', async () => {
    const p = start({ line: LINE });
    fs.writeFileSync(path.join(p.project, 'check.cjs'), `console.log('said'); process.exitCode = 1;`);
    const it = twin(p, 'grades/t1-check.txt');
    await p.open();
    p.done();
    await until(() => /^check_result: /m.test(p.text()));
    await until(() => it.file() !== 'mine');
    expect(it.mine()).toBe('mine');
    expect(it.file()).toContain('said');
  });

  it('the list of the waves, by the name of its new file too', async () => {
    const p = start();
    const cards = path.join(p.project, '.kermach', 'roadmap');
    const card = cardFile('').replace('в работе', 'в очереди');
    fs.writeFileSync(path.join(cards, 't1.md'), card);
    const review = card.replace('id: t1', 'id: t2').replace('kind: сделать', 'kind: ревью');
    fs.writeFileSync(
      path.join(cards, 't2.md'),
      review.replace('depends: []', 'depends: [t1]').replace('by eye.', 'one.'),
    );
    const it = twin(p, `waves/waves.json.${process.pid}.tmp`);
    await p.open();
    expect((await p.handle('wave', 'f1', 'all', [])).error).toBeUndefined();
    const list = path.join(p.project, '.kermach', 'waves', 'waves.json');
    await until(() => fs.existsSync(list));
    expect(it.mine()).toBe('mine');
    expect(JSON.parse(fs.readFileSync(list, 'utf8')).waves).toHaveLength(1);
  });
});

/** The project lies on a server; the call makes it silent or lets it answer again. answer: that of the person about the folder itself. */
const onServer = (p: Plugin, answer: 'yes' | 'no' = 'yes') => {
  let silent = false;
  const { ok, isNet } = dirAlive;
  const here = (dir: string) => path.resolve(dir) === p.project;
  vi.spyOn(dirAlive, 'isNet').mockImplementation((dir) => here(dir) || isNet(dir));
  vi.spyOn(dirAlive, 'ok').mockImplementation((dir) => !(silent && here(dir)) && ok(dir));
  p.say(answer);
  return (on: boolean) => void (silent = on);
};

describe('the server of the project falls silent', { timeout: 60_000 }, () => {
  afterEach(() => void vi.restoreAllMocks());
  /** As onServer, and the files of the board are out of reach too. */
  const server = (p: Plugin) => {
    const silent = onServer(p);
    const dir = path.join(p.project, '.kermach', 'roadmap');
    return (on: boolean) => {
      if (on) silent(true);
      fs.renameSync(...((on ? [dir, `${p.dir}/away`] : [`${p.dir}/away`, dir]) as [string, string]));
      if (!on) silent(false);
    };
  };
  /** The panel is opened while the server is silent: the board is read, and there is nothing on it. */
  const quiet = async (p: Plugin, silent: (on: boolean) => void) => {
    silent(true);
    expect((await p.handle('board')).cards).toEqual([]);
    await rest(300);
  };

  it('a check that goes is not broken off, and its answer counts', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = server(p);
    hold(true);
    p.done();
    await p.handle('board');
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    silent(false);
    hold(false);
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.runs()).toHaveLength(1);
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('a check that ends meanwhile is made up for when the server answers again', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = server(p);
    hold(true);
    p.done();
    await p.handle('board');
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    hold(false);
    await rest(500);
    silent(false);
    expect(p.text()).not.toMatch(/^check_result: /m);
    await until(() => /^check_result: /m.test(p.text()));
    expect(p.text()).toMatch(/^status: готово$/m);
  });

  it('the check of the whole project is not broken off, and the press of the person holds', async () => {
    const p = start({ all: LINE });
    await p.open();
    const silent = server(p);
    const check = async () => (await p.handle('board')).phaseChecks?.f1?.st;
    hold(true);
    p.done();
    await check();
    await until(() => p.runs().length === 1);
    await quiet(p, silent);
    silent(false);
    hold(false);
    await until(async () => (await check()) === 'passed');
    expect(p.runs()).toHaveLength(1);
  });

  it('a card that close has given to the person is still told of', async () => {
    const p = start({ line: LINE });
    await p.open();
    const silent = onServer(p);
    silent(true);
    rule.patch(p.data, p.project, 't1', (r: object) => ({
      ...r,
      stop: { at: 1, by: 'red', text: 'three red checks' },
    }));
    await quiet(p, silent);
    expect(rule.read(p.data, p.project, true).cards.t1).toHaveProperty('stop');
  });

  it('the round of the checker of a phase waits for it', async () => {
    const p = twoPhases();
    p.done();
    await p.open();
    p.say('no');
    expect((await p.handle('wave', 'f2', 'all', [])).error).toMatch(/не доверяют/);
    await until(() => p.told().length);
    const silent = onServer(p);
    silent(true);
    await rest(500);
    expect(lines(CHECKED)).toEqual([]);
    silent(false);
    await until(() => lines(CHECKED).length === 1);
  });
});

describe('a wave in a folder that is not trusted', { timeout: 60_000 }, () => {
  afterEach(() => void vi.restoreAllMocks());
  /** t1 and t2 stand in the queue, neither waits for the other. */
  const queued = () => {
    const p = start();
    const cards = path.join(p.project, '.kermach', 'roadmap');
    const card = cardFile('').replace('в работе', 'в очереди');
    fs.writeFileSync(path.join(cards, 't1.md'), card);
    fs.writeFileSync(path.join(cards, 't2.md'), card.replaceAll('t1', 't2'));
    return p;
  };
  const go = async (p: Plugin) => {
    let w = await p.handle('wave', 'f1', 'all', []);
    if (w.error) w = await p.handle('waveForce', 'f1');
    expect(w.error).toBeUndefined();
  };
  const waveOf = async (p: Plugin) => (await p.handle('board')).waves[0];
  const states = async (p: Plugin) => (await waveOf(p)).items.map((it: any) => `${it.id} ${it.st}`);
  const queue = (p: Plugin) => ['t1', 't2'].map((id) => /^status: (.*)$/m.exec(p.text(id))![1]);
  const WAITS = ['t1 trust', 't2 trust'];
  const IN_QUEUE = ['в очереди', 'в очереди'];
  /** The words of the window: the line of the wave and the rows of the two cards. */
  const shown = async (p: Plugin) => {
    const html = await picture(await p.handle('board'));
    const { t1, t2 } = rowsOf(html);
    return { line: /<div class="wx warn trust">([^<]*)</.exec(html)?.[1], rows: [t1, t2] };
  };
  const goesOn = async (p: Plugin) => {
    p.say('yes');
    await until(() => p.tabs.length === 2);
    await until(() => queue(p).every((st) => st === 'в работе'));
    expect(await states(p)).toEqual(['t1 run', 't2 run']);
  };

  it('its cards wait, the journal and the window say it, and they start after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await nothing(p, async () => {
      await go(p);
      await until(() => p.told().length);
      await rest(500);
      expect(p.told()).toHaveLength(1);
      expect(await states(p)).toEqual(WAITS);
      expect((await waveOf(p)).state).toBe('run');
      expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    });
    const row = 'ждёт ответа, доверяете ли вы папке';
    expect(await shown(p)).toEqual({
      line: 'Этой папке не доверяют: агенты и git в ней не запускаются. Нажмите «Доверять» над терминалами, и волна продолжит сама. Ждут: t1, t2',
      rows: [row, row],
    });
    // The page of the phase says the same in its rows.
    const page = await picture(await p.handle('board'), 'f1');
    expect(page.split(row)).toHaveLength(3);
    await goesOn(p);
    expect((await shown(p)).line).toBeUndefined();
  });

  it('the answer is taken back right before the tab: the card stays in the queue and waits', async () => {
    const p = queued();
    await p.open();
    p.atTab(() => p.say('no'));
    await go(p);
    await until(() => p.told().length);
    await p.still();
    expect([await states(p), p.tabs.length, queue(p)]).toEqual([WAITS, 0, IN_QUEUE]);
    p.atTab(() => null);
    await goesOn(p);
  });

  it('the answer cannot be read: the cards wait and say so', async () => {
    const p = queued();
    await p.open();
    damage(p.project);
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    const { line, rows } = await shown(p);
    expect(line).toMatch(/^Прежний ответ об этой папке не читается/);
    expect(rows[0]).toBe('ждёт: ответ о папке не читается');
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    await goesOn(p);
  });

  it.each([
    ['offline', /^Сервер этой папки не отвечает.*Волна ждёт: t1, t2$/, 'ждёт: сервер папки не отвечает'],
    [
      'list',
      /^Kermach не может прочитать или записать.*Волна ждёт: t1, t2$/,
      'ждёт: список доверенных папок недоступен',
    ],
  ] as const)('no answer to be had (%s): the cards wait, say why and go on by themselves', async (why, line, row) => {
    const p = queued();
    await p.open();
    const no = Object.assign(new Error('not trusted'), {
      code: 'UNTRUSTED' as const,
      trust: { st: 'broken' as const, project: p.project, top: '', why },
    });
    const real = vi.spyOn(runTrust, 'refused').mockResolvedValue(no);
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    const now = await shown(p);
    expect(now.line).toMatch(line);
    expect(now.rows).toEqual([row, row]);
    expect(p.tabs).toEqual([]);
    real.mockRestore();
    await goesOn(p);
  });

  it('the server falls silent while a tab opens: the card has not failed, it waits', async () => {
    const p = queued();
    await p.open();
    const trusts = { st: 'broken' as const, project: p.project, top: '', why: 'offline' as const };
    const no = Object.assign(new Error('not trusted'), { code: 'UNTRUSTED' as const, trust: trusts });
    p.atTab(() => {
      vi.spyOn(runTrust, 'refused').mockResolvedValue(no);
      return { error: 'the folder does not respond' };
    });
    await go(p);
    await until(async () => (await states(p))[0] !== 't1 slot' && (await states(p))[0] !== 't1 run');
    expect([await states(p), queue(p)]).toEqual([WAITS, IN_QUEUE]);
    p.atTab(() => null);
    vi.restoreAllMocks();
    await goesOn(p);
  });

  const SILENT =
    /Доска не прочитана: the server of this folder does not answer.*Сервер этой папки не отвечает.*Волна ждёт: t1, t2</s;

  it.each([
    ['trusted', 'yes'],
    ['refused', 'no'],
  ] as const)(
    'the server of a %s folder is silent: the cards wait, the window says why, and they go on by themselves',
    async (_name, answer) => {
      const p = queued();
      await p.open();
      p.say('no');
      await go(p);
      await until(async () => String(await states(p)) === String(WAITS));
      const silent = onServer(p, answer);
      silent(true);
      // What wakes the wave while the folder is refused: any change of a tab.
      await p.handle('sync');
      await until(async () => (await waveOf(p)).items.every((it: any) => it.why === 'offline'));
      await rest(500);
      expect([await states(p), (await waveOf(p)).state, p.tabs.length]).toEqual([WAITS, 'run', 0]);
      expect(await picture(await p.handle('board'))).toMatch(SILENT);
      silent(false);
      await goesOn(p);
      expect((await p.handle('board')).error).toBeUndefined();
    },
  );

  it('the server of a trusted folder falls silent while a tab opens: the card waits', async () => {
    const p = queued();
    await p.open();
    const silent = onServer(p);
    p.atTab(() => {
      silent(true);
      return { error: 'the project folder does not respond' };
    });
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    expect(queue(p)).toEqual(IN_QUEUE);
    p.atTab(() => null);
    silent(false);
    await goesOn(p);
  });

  it('the server is silent for a while: the wave still leads the cards that are at work', async () => {
    const p = queued();
    await p.open();
    const silent = onServer(p);
    await go(p);
    await until(() => p.tabs.length === 2);
    await until(() => queue(p).every((st) => st === 'в работе'));
    silent(true);
    await p.handle('sync');
    await rest(500);
    silent(false);
    await p.handle('sync');
    await rest(500);
    expect([await states(p), (await waveOf(p)).state]).toEqual([['t1 run', 't2 run'], 'run']);
  });

  it('an interrupted wave is not continued without its board: no card is left out of it', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    p.close();
    await p.open();
    const [cut] = (await p.handle('board')).cut;
    const silent = onServer(p);
    silent(true);
    expect((await p.handle('waveResume', cut.id)).error).toBeTruthy();
    silent(false);
    expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
    await goesOn(p);
  });

  it('"Stop" ends the wait, and nothing starts after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    await p.handle('waveStop', (await waveOf(p)).id);
    const { line, rows } = await shown(p);
    expect(line).toBeUndefined();
    expect(rows.join()).not.toMatch(/довер/);
    p.say('yes');
    await rest(500);
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    // The next wave that waits is news for the journal again.
    p.say('no');
    await go(p);
    await until(() => p.told().length === 2);
  });

  it('interrupted while it waited, it is continued: the cards wait again and start after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    await go(p);
    await until(async () => String(await states(p)) === String(WAITS));
    p.close();
    await p.open();
    const [cut] = (await p.handle('board')).cut;
    expect((await p.handle('waveResume', cut.id)).error).toBeUndefined();
    await until(async () => String(await states(p)) === String(WAITS));
    expect(p.tabs).toEqual([]);
    await goesOn(p);
  });

  it('a card started by hand is refused, stays in the queue and starts after the answer', async () => {
    const p = queued();
    await p.open();
    p.say('no');
    expect(await p.handle('run', 't1', {})).toMatchObject({
      code: 'UNTRUSTED',
      error: expect.stringMatching(/доверяют|not trusted/),
    });
    expect([p.tabs.length, queue(p)]).toEqual([0, IN_QUEUE]);
    p.say('yes');
    await p.launch();
    expect(p.tabs).toHaveLength(1);
  });
});

describe('a job on credits in a folder that is not trusted', { timeout: 90_000 }, () => {
  const { at, headOf, job, run, waits, passed, heldBack, panel, row, blocks, cut, worked, logOf, commits } = jobs;

  it('a new one: no copy and no cost, and it runs after the answer', async () => {
    const p = start({ git: true });
    job(p);
    p.say('no');
    await waits(p, async () => expect(await thrown(run(p))).toEqual(THROWN));
    p.say('yes');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
  });

  it('a rework: the remarks stay and nothing is paid, and it runs after the answer', async () => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    p.say('no');
    await waits(p, async () => expect(await thrown(run(p, true))).toEqual(THROWN));
    p.say('yes');
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1', redo: 1 });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('one the window has already written as running waits for the answer', async () => {
    const p = start({ git: true });
    job(p);
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });
    p.say('no');
    let r: unknown;
    await waits(p, async () => {
      r = thrown(run(p));
      await rest(500);
    });
    p.say('yes');
    expect(await r).toMatchObject({ answered: { status: 'прошло', cost: '0.5' } });
  });

  it('the answer is taken back while claude works: its work waits, and claude is not asked again', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    born.length = 0;
    hold(false);
    await rest(1500);
    expect(headOf(p).status).toBe('идёт');
    expect(started()).toEqual([]);
    p.say('yes');
    expect(await r).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('the panel is told what the job waits for, before the agent and after it', async () => {
    const p = start({ git: true });
    job(p);
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });
    p.say('no');
    hold(true);
    const r = run(p);
    await until(async () => (await row(p)).trustWait === 'agent');
    p.say('yes');
    await until(() => lines(ASKED).length === 1);
    expect(await row(p)).toMatchObject({ status: 'идёт', running: true });
    expect(await row(p)).not.toHaveProperty('trustWait');
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    p.say('yes');
    expect((await r).status).toBe('прошло');
    expect(await row(p)).not.toHaveProperty('trustWait');
  });

  it('while it waits, other checks have their turn and a job of another project goes to its end', async () => {
    const p = start({ git: true });
    let over = false;
    const r = { job: (await heldBack(p)).ended };
    void r.job.finally(() => (over = true));
    await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
    const q = start({ git: true });
    const turns: string[] = [];
    const onWait = (what: string) => turns.push(what);
    expect((await checkRun.run({ cmd: 'node -v', cwd: q.project, turn: QUEUE, onWait })).st).toBe('passed');
    expect(turns).toEqual([]);
    job(q);
    expect((await run(q)).status).toBe('прошло');
    expect(over).toBe(false);
    p.say('yes');
    expect((await r.job).status).toBe('прошло');
  });

  it('the wait does not count for the time limit of the check', async () => {
    const p = start({ git: true });
    const real = checkRun.run;
    const limited = vi.spyOn(checkRun, 'run').mockImplementation((o: any) => real({ ...o, ms: 4000 }));
    try {
      const { ended: r } = await heldBack(p);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      await rest(5000);
      p.say('yes');
      expect(await r).toMatchObject({ status: 'прошло', cost: '0.5' });
      expect(limited).toHaveBeenCalled();
    } finally {
      limited.mockRestore();
    }
  });

  it('its process was ended while it waited: the work stays in the copy, and no agent starts by itself', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    const { copy, pid, session } = headOf(p);
    execFileSync('taskkill', ['/T', '/F', '/PID', pid], { windowsHide: true, stdio: 'ignore' });
    await end;
    p.say('yes');
    const calls: string[] = [];
    const w = panel(p, calls);
    const soon = new Date(Date.now() + 86_400_000);
    credits.addGrant(p.top, {
      amount: 100,
      expires: [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-'),
    });
    await w.handle('topup', true);
    await w.handle('topupTick');
    expect(await p.cli('credits', 'run')).toMatchObject({ code: 0 });
    expect((await w.handle('list')).jobs[0]).toMatchObject({ status: 'идёт', running: false });
    expect(await row(p)).not.toHaveProperty('trustWait');
    expect(calls).toEqual([]);
    expect(lines(ASKED)).toHaveLength(1);
    expect(fs.readFileSync(path.join(copy, 'made.txt'), 'utf8')).toBe('the work of the agent');
    // The price is in the job at once, and the repeat goes on with the check: the agent is not asked and paid a second time.
    expect(headOf(p).cost).toBe('0.5');
    expect(await w.handle('run', 'c1')).toEqual({ pid: process.pid });
    expect(calls).toEqual(['run c1']);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy, session });
    expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(true);
    expect(lines(ASKED)).toHaveLength(1);
    // A job that has ended begins anew.
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  /** A rework in a process of its own: its agent has worked, and the check waits for the answer. */
  const reworked = async (p: Plugin) => {
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    hold(true);
    const end = p.cli('credits', 'redo', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    return { end, pid: headOf(p).pid };
  };

  it('a rework whose process was ended while it waited goes on with its check, at its price', async () => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    execFileSync('taskkill', ['/T', '/F', '/PID', pid], { windowsHide: true, stdio: 'ignore' });
    await end;
    p.say('yes');
    expect(headOf(p).cost).toBe('1');
    const calls: string[] = [];
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 1 });
    expect(calls).toEqual(['redo c1']);
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1', redo: 1 });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  const SAVED = 'Kermach: задание c1';
  const UNSAVED = 'правки агента ещё не сохранены коммитом';

  it('the work of the agent is saved in the copy before the check waits for its turn', async () => {
    const p = start({ git: true });
    job(p);
    const busy = path.join(p.dir, 'busy');
    fs.writeFileSync(busy, '');
    fs.writeFileSync(
      path.join(p.project, 'busy.js'),
      `const t = setInterval(() => { if (!require('fs').existsSync(${JSON.stringify(busy)})) clearInterval(t); }, 25);`,
    );
    const first = checkRun.run({ cmd: 'node busy.js', cwd: p.project, turn: QUEUE });
    await until(() => started().some((line) => line.includes('busy.js')));
    const end = p.cli('credits', 'run', 'c1');
    await until(() => fs.existsSync(at(p).replace(/md$/, 'log')) && logOf(p).includes('проверка ждёт'));
    const { copy, pid, cost } = headOf(p);
    expect(commits(copy)).toContain(SAVED);
    expect(cost).toBe('0.5');
    await cut(p, end, pid);
    fs.rmSync(busy);
    await first;
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy });
    expect(logOf(p)).not.toContain(UNSAVED);
    expect(logOf(p)).not.toContain('правки в копии не появились');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('work that could not be saved while the folder was not trusted: it is said, and it is saved when the job goes on', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    expect(commits(copy)).not.toContain(SAVED);
    expect(await p.cli('credits', 'run', 'c1')).toMatchObject({ code: 0, out: expect.stringContaining(UNSAVED) });
    expect(logOf(p)).toContain(UNSAVED);
    expect(commits(copy)).toContain(SAVED);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('"kermach credits retry" goes on with the check too', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    expect(await p.cli('credits', 'retry', 'c1')).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '0.5', copy });
    expect(lines(ASKED)).toHaveLength(1);
    expect(await p.cli('credits', 'retry', 'c1')).toMatchObject({
      code: 3,
      out: expect.stringContaining('разрешение не требовалось'),
    });
  });

  it.each(['run', 'retry'])('"kermach credits %s" goes on with the check of a rework', async (cmd) => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    await cut(p, end, pid);
    expect(await p.cli('credits', cmd, 'c1')).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a job stopped while its check waited goes on with the check', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    expect(await panel(p).handle('stop', 'c1')).toHaveProperty('stopped');
    await end;
    p.say('yes');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a rework stopped while it waited goes on with its check, at the price of one agent', async () => {
    const p = start({ git: true });
    const { end } = await reworked(p);
    expect(await panel(p).handle('stop', 'c1')).toHaveProperty('stopped');
    await end;
    p.say('yes');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '1' });
    const calls: string[] = [];
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 1 });
    expect(calls).toEqual(['redo c1']);
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: true, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('new remarks after a stopped rework: the agent works on them, and the price of the first one is kept', async () => {
    const p = start({ git: true });
    const { end } = await reworked(p);
    await panel(p).handle('stop', 'c1');
    await end;
    p.say('yes');
    credits.redoAdd(p.project, 'c1', 'Something else', { dataDir: p.top });
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5', redo: 2 });
    expect(blocks(p)).toMatchObject([
      { n: 1, done: true, ok: false, cost: 0.5 },
      { n: 2, done: true, ok: true, cost: 0.5 },
    ]);
    expect(lines(ASKED)).toHaveLength(2);
  });

  const LOST: [string, (p: Plugin, copy: string) => void, RegExp][] = [
    ['is gone', (_p, copy) => fs.renameSync(copy, `${copy}-away`), /копии задания нет/],
    [
      'is another folder',
      (_p, copy) => {
        fs.renameSync(copy, `${copy}-away`);
        fs.mkdirSync(copy);
      },
      /не копия этого проекта/,
    ],
    ['is not named in the job', (p) => credits.patchHead(at(p), { copy: '' }), /копи/],
    ['is of another conversation', (p) => credits.patchHead(at(p), { session: '' }), /разговор/],
    ['is of another job', (p) => credits.patchHead(at(p), { title: 'another job' }), /изменили/],
  ];
  it.each(LOST)('the copy %s: no agent starts unasked, and the reason is said', async (_how, lose, why) => {
    const p = start({ git: true });
    const copy = await worked(p);
    lose(p, copy);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5', result: expect.stringMatching(why) });
    expect(r.result).toContain('агент начнёт заново');
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5', result: r.result });
    expect(lines(ASKED)).toHaveLength(1);
    // The person has read it and starts the job once more.
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('the copy is back after the refusal: the job goes on with its check', async () => {
    const p = start({ git: true });
    const copy = await worked(p);
    fs.renameSync(copy, `${copy}-away`);
    expect(await run(p)).toMatchObject({ status: 'не прошло' });
    fs.renameSync(`${copy}-away`, copy);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('the copy disappears while the check waits: the next start says it, and no agent starts', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const end = p.cli('credits', 'run', 'c1');
    await until(() => lines(ASKED).length === 1);
    p.say('no');
    hold(false);
    await until(async () => (await row(p)).trustWait === 'check');
    const { copy } = headOf(p);
    fs.renameSync(copy, `${copy}-away`);
    p.say('yes');
    await end;
    expect(headOf(p)).toMatchObject({ cost: '0.5', result: expect.stringContaining('не проверено') });
    expect(await run(p)).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it.each(['gone', 'changed'])('a rework whose copy or job is %s: the panel starts no agent unasked', async (how) => {
    const p = start({ git: true });
    const { end, pid } = await reworked(p);
    await cut(p, end, pid);
    const { copy } = headOf(p);
    if (how === 'gone') fs.renameSync(copy, `${copy}-away`);
    else credits.patchHead(at(p), { title: 'another job' });
    const calls: string[] = [];
    await panel(p, calls).handle('run', 'c1');
    expect(calls).toEqual(['redo c1']);
    await thrown(run(p, true));
    expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '1' });
    expect(blocks(p)).toMatchObject([{ n: 1, done: true, ok: false, cost: 0.5 }]);
    expect(lines(ASKED)).toHaveLength(1);
    // What the next press costs is said before it.
    expect(headOf(p).result).toContain('агент начнёт заново');
    if (how === 'gone') fs.renameSync(`${copy}-away`, copy);
    expect(await panel(p, calls).handle('run', 'c1')).toMatchObject({ redo: true, n: 2 });
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('that the agent has ended is kept while another process reads the record', async () => {
    const p = start({ git: true });
    job(p);
    const j = credits.get(p.project, 'c1');
    const sent = path.join(p.top, 'credits', 'sent');
    const file = path.join(sent, fs.readdirSync(sent)[0], 'c1.json');
    const reader = spawn(
      process.execPath,
      ['-e', "require('fs').openSync(process.argv[1], 'r'); console.log('open'); setTimeout(() => {}, 200)", file],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    await new Promise((ok) => reader.stdout.once('data', ok));
    const res = { ok: true, subtype: 'success', error: '', denied: [], text: '' };
    expect(origin.turned(p.project, p.top, j, { redo: 0, cost: 1, res })).toBe('');
    expect(origin.unchecked(p.project, p.top, j)).toMatchObject({ cost: 1, off: '' });
    expect(fs.readdirSync(path.dirname(file))).toEqual(['c1.json']);
  });

  it('a price that was changed while the agent worked: that of the run is added to it', async () => {
    const p = start({ git: true });
    job(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    credits.patchHead(at(p), { cost: '2' });
    hold(false);
    expect(await r).toMatchObject({ status: 'прошло', cost: '2.5' });
    expect(headOf(p).cost).toBe('2.5');
  });
});
