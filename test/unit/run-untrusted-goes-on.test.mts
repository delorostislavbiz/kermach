// A job on credits in a folder that is not trusted, the second half (the first is in run-untrusted.test.mts): a break before the
// check, a copy that became another one, a job that was taken off, the command line, the window and the queue.
// Two files, because one alone was longer than a part of the tests in CI should be (test/parts.cjs).
import { describe, expect, it, vi } from 'vite-plus/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { until } from './roadmap-check-fast.mts';
import {
  ASKED,
  born,
  checkRun,
  COMMITS,
  credits,
  DATA,
  hold,
  jobs,
  lines,
  origin,
  QUEUE,
  start,
  started,
  stops,
  THROWN,
  thrown,
  trust,
} from './run-untrusted.mts';
import type { Plugin } from './run-untrusted.mts';

describe('a job on credits in a folder that is not trusted', { timeout: 90_000 }, () => {
  const { at, headOf, job, run, waits, passed, heldBack, panel, row, blocks, worked, logOf, commits } = jobs;
  const refusedCode = { code: 5, out: expect.stringContaining('не доверяют') };

  it('a price that was changed after the break stays when the job goes on', async () => {
    const p = start({ git: true });
    await worked(p);
    expect(headOf(p).cost).toBe('0.5');
    credits.patchHead(at(p), { cost: '2.5' });
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '2.5' });
    expect(headOf(p).cost).toBe('2.5');
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** The process of the job ends right before or right after a file with this line in it gets its name. */
  const cutAt = async (p: Plugin, when: string, name: string, line: string, cmd = 'run') => {
    const file = path.join(p.dir, 'cut.cjs');
    fs.writeFileSync(
      file,
      `const fs = require('fs'); const real = fs.renameSync;
fs.renameSync = (from, to) => {
  const mine = String(to).endsWith(${JSON.stringify(name)}) && fs.readFileSync(from, 'utf8').split('\\n').some((l) => l.trim().replace(/,$/, '') === ${JSON.stringify(line)});
  if (!mine || ${when === 'after'}) real(from, to);
  if (mine) process.exit(7);
};`,
    );
    const was = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = `--require ${JSON.stringify(file.replaceAll(path.sep, '/'))}`;
    try {
      expect(await p.cli('credits', cmd, 'c1')).toMatchObject({ code: 7 });
    } finally {
      if (was === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = was;
    }
    expect(lines(ASKED)).toHaveLength(1);
  };

  it.each(['before', 'after'])('a break right %s the price is written: it is in the job once', async (when) => {
    const p = start({ git: true });
    job(p);
    await cutAt(p, when, 'c1.md', 'cost: 0.5');
    expect(headOf(p).cost || '').toBe(when === 'after' ? '0.5' : '');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(headOf(p).cost).toBe('0.5');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it.each(['before', 'after'])('a break right %s the price of a rework is written, and new remarks', async (when) => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    await cutAt(p, when, 'c1.md', 'cost: 1', 'redo');
    credits.patchHead(at(p), { status: 'не прошло', pid: '' });
    credits.redoAdd(p.project, 'c1', 'Something else', { dataDir: p.top });
    expect(headOf(p).cost).toBe('1');
    expect(await run(p, true)).toMatchObject({ status: 'прошло', cost: '1.5', redo: 2 });
    expect(blocks(p)).toMatchObject([{ cost: 0.5 }, { cost: 0.5 }]);
  });

  it('a rejected job begins anew', async () => {
    const p = start({ git: true });
    await worked(p);
    await credits.reject(p.project, 'c1', p.top);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it.each(['reject', 'the panel'])('a job rejected on this computer (%s) has nothing left to check', async (how) => {
    const p = start({ git: true });
    await worked(p);
    if (how === 'reject') expect(await p.cli('credits', 'reject', 'c1')).toMatchObject({ code: 0 });
    else await panel(p).handle('reject', 'c1');
    expect(origin.unchecked(p.project, p.top, credits.get(p.project, 'c1'))).toBeNull();
    expect(headOf(p).decision).toBe('отклонено');
  });

  it.each(['отклонено', 'принято'])('the job file alone says "%s": no agent starts unasked', async (decision) => {
    const p = start({ git: true });
    await worked(p);
    credits.patchHead(at(p), { decision, copy: '', branch: '' });
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(r.result).toContain('агент начнёт заново');
    expect(lines(ASKED)).toHaveLength(1);
  });

  const emptied = (copy: string) => {
    for (const args of [
      ['reset', '--hard'],
      ['clean', '-fd'],
    ])
      execFileSync('git', ['-C', copy, ...args], { windowsHide: true, stdio: 'ignore' });
  };
  it.each([
    ['without a check command', ''],
    ['with a check command', 'node -v'],
  ])('the work of the agent is gone from the copy, a job %s: it is not passed', async (_what, check) => {
    const p = start({ git: true });
    const copy = await worked(p, check);
    emptied(copy);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    expect(r.result).toMatch(/^не проверено: .*правок агента в копии нет.*агент начнёт заново/);
    expect(headOf(p)).toMatchObject({ status: 'не прошло', result: r.result });
    expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(false);
    expect(lines(ASKED)).toHaveLength(1);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(2);
  });

  it('the copy is emptied while the check waits in the same process: the job is not passed', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    emptied(headOf(p).copy);
    p.say('yes');
    expect(await r).toMatchObject({
      status: 'не прошло',
      result: expect.stringContaining('правок агента в копии нет'),
    });
    expect(origin.unchecked(p.project, p.top, credits.get(p.project, 'c1'))).toBeNull();
    expect(lines(ASKED)).toHaveLength(1);
  });

  const inside = (copy: string, ...args: string[]) =>
    execFileSync('git', ['-C', copy, ...args], { windowsHide: true, stdio: 'ignore' });
  const committed = (copy: string) => {
    fs.writeFileSync(path.join(copy, 'other.txt'), 'of somebody else');
    inside(copy, 'add', '-A');
    inside(copy, 'commit', '-m', 'of somebody else');
  };
  const MOVED = /^не проверено: .*копия стоит не на том коммите.*агент начнёт заново/;
  /** Another commit in the copy, and whether the program has saved the work of the agent before. */
  const OTHER: [string, boolean, (copy: string) => void][] = [
    ['was taken back to the one before', true, (copy) => inside(copy, 'reset', '--hard', 'HEAD~1')],
    ['has a commit of somebody else', true, committed],
    ['has a commit that takes the work back', true, (copy) => inside(copy, 'revert', '--no-edit', 'HEAD')],
    ['has a commit of somebody else on work that was not saved', false, committed],
  ];
  it.each(OTHER.flatMap((c) => ['', 'node -v'].map((check) => [...c, check] as const)))(
    'the copy %s (saved: %s): the job is not passed',
    async (_how, saved, other, check) => {
      const p = start({ git: true });
      if (saved) {
        job(p, check);
        await cutAt(p, 'after', 'c1.json', '"saved": true');
      } else await worked(p, check);
      other(headOf(p).copy);
      const r = await run(p);
      expect(r).toMatchObject({ status: 'не прошло', cost: '0.5', result: expect.stringMatching(MOVED) });
      expect(headOf(p)).toMatchObject({ status: 'не прошло', cost: '0.5', result: r.result });
      expect(origin.passed(p.project, p.top, credits.get(p.project, 'c1'), 0)).toBe(false);
      expect(lines(ASKED)).toHaveLength(1);
      expect(await run(p)).toMatchObject({ status: 'прошло', cost: '1' });
      expect(lines(ASKED)).toHaveLength(2);
    },
  );

  it.each(['', 'node -v'])('saved work in a copy nobody has touched goes on (check: "%s")', async (check) => {
    const p = start({ git: true });
    job(p, check);
    await cutAt(p, 'after', 'c1.json', '"saved": true');
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('another commit in the copy while the same process waits for the answer: the job is not passed', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    committed(headOf(p).copy);
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло', result: expect.stringMatching(MOVED) });
  });

  it('another commit in the copy while the check waits for its turn: the check does not start', async () => {
    const p = start({ git: true });
    job(p, 'node -p 6*7');
    const busy = path.join(p.dir, 'busy');
    fs.writeFileSync(busy, '');
    fs.writeFileSync(
      path.join(p.project, 'busy.js'),
      `const t = setInterval(() => { if (!require('fs').existsSync(${JSON.stringify(busy)})) clearInterval(t); }, 25);`,
    );
    const first = checkRun.run({ cmd: 'node busy.js', cwd: p.project, turn: QUEUE });
    await until(() => started().some((line) => line.includes('busy.js')));
    const r = run(p);
    await until(() => fs.existsSync(at(p).replace(/md$/, 'log')) && logOf(p).includes('проверка ждёт'));
    inside(headOf(p).copy, 'reset', '--hard', 'HEAD~1');
    fs.rmSync(busy);
    await first;
    expect(await r).toMatchObject({ status: 'не прошло', result: expect.stringMatching(MOVED) });
    expect(started().some((line) => line.includes('6*7'))).toBe(false);
  });

  it.each([true, false])('the agent has made its commit itself (a break: %s): its work is checked', async (cutOff) => {
    const p = start({ git: true });
    fs.writeFileSync(COMMITS, '');
    if (cutOff) await worked(p);
    else job(p);
    expect(await run(p)).toMatchObject({ status: 'прошло', cost: '0.5' });
    expect(commits(headOf(p).copy)).toContain('by the agent');
    expect(lines(ASKED)).toHaveLength(1);
  });

  it('a rework started from the panel waits when the answer is taken back before its process has looked', async () => {
    const p = start({ git: true });
    await passed(p);
    let end: Promise<{ code: number; out: string }> | undefined;
    // The process looks only when the job is written as running: a slow machine may be late with that, and the process would refuse instead.
    const go = path.join(p.dir, 'go');
    const gate = path.join(p.dir, 'gate.cjs');
    fs.writeFileSync(
      gate,
      `const end = Date.now() + 30000, nap = new Int32Array(new SharedArrayBuffer(4));
while (!require('fs').existsSync(${JSON.stringify(go)}) && Date.now() < end) Atomics.wait(nap, 0, 0, 10);`,
    );
    credits.redoStart(p.project, 'c1', 'More work', {
      dataDir: p.top,
      runner: (_dir: string, cmd: string, id: string) => {
        let pid = 0;
        end = p.command(['credits', cmd, id], (n) => (pid = n), ['--require', gate]);
        p.say('no');
        return pid;
      },
    });
    fs.writeFileSync(go, '');
    await until(async () => (await row(p)).trustWait === 'agent');
    expect(headOf(p).status).toBe('идёт');
    p.say('yes');
    expect(await end).toMatchObject({ code: 0 });
    expect(headOf(p)).toMatchObject({ status: 'прошло', cost: '1' });
    expect(lines(ASKED)).toHaveLength(1);
  });

  /** The answer about the copy itself, for this process and for the commands. */
  const sayOf = (p: Plugin, dir: string, answer: 'yes' | 'no') => {
    for (const d of [DATA, p.top]) trust.sayTrust(d, trust.lookAt(dir), answer);
  };
  /** The window has written the job as running: its process waits. */
  const running = (p: Plugin) =>
    credits.patchHead(at(p), { status: 'идёт', pid: String(process.pid), pid_at: String(Date.now()) });

  it('a copy with a "no" of its own: the agent does not start in it, and the job stays as it was', async () => {
    const p = start({ git: true });
    await passed(p);
    sayOf(p, headOf(p).copy, 'no');
    const before = fs.readFileSync(at(p), 'utf8');
    const folders = fs.readdirSync(p.dir);
    expect(await thrown(run(p))).toEqual(THROWN);
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
    expect(fs.readdirSync(p.dir)).toEqual(folders);
  });

  it.each(['run', 'redo', 'retry'])('the button "%s" of a job whose copy has a "no" changes nothing', async (what) => {
    const p = start({ git: true });
    await passed(p);
    if (what === 'retry') credits.patchHead(at(p), { status: 'не прошло', need: 'node -p 1' });
    sayOf(p, headOf(p).copy, 'no');
    const calls: string[] = [];
    const before = fs.readFileSync(at(p), 'utf8');
    expect((await panel(p, calls).handle(what, 'c1', 'More work')).error).toMatch(/не доверяют/);
    expect(calls).toEqual([]);
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
  });

  it('a running job whose copy has a "no" of its own ends with the reason, and no agent starts', async () => {
    const p = start({ git: true });
    await passed(p);
    sayOf(p, headOf(p).copy, 'no');
    running(p);
    const r = await run(p);
    expect(r).toMatchObject({ status: 'не прошло', result: expect.stringContaining('не доверяют'), cost: '0.5' });
    expect(headOf(p)).toMatchObject({ status: 'не прошло', pid: '', cost: '0.5' });
    expect(lines(ASKED)).toEqual([]);
  });

  it('the copy became another folder while a rework waited: no agent starts there', async () => {
    const p = start({ git: true });
    await passed(p);
    credits.redoAdd(p.project, 'c1', 'More work');
    running(p);
    const { copy } = headOf(p);
    // The answer goes after the copy was found: right before the agent it is asked for once more.
    const real = origin.begin;
    const begin = vi.spyOn(origin, 'begin').mockImplementation((...a: any[]) => (p.say('no'), real(...a)));
    try {
      const r = run(p, true);
      await until(() => begin.mock.calls.length);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      fs.renameSync(copy, `${copy}-was`);
      fs.mkdirSync(copy);
      sayOf(p, copy, 'yes');
      p.say('yes');
      expect(await r).toMatchObject({ status: 'не прошло', cost: '0.5' });
    } finally {
      begin.mockRestore();
    }
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readdirSync(copy)).toEqual([]);
  });

  it('a job that was taken off while it waited does not start, and its file stays as it is', async () => {
    const p = start({ git: true });
    job(p);
    running(p);
    p.say('no');
    const r = run(p);
    await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
    credits.patchHead(at(p), { status: 'не прошло', result: 'не прошло: остановлено человеком', pid: '', pid_at: '' });
    const before = fs.readFileSync(at(p), 'utf8');
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло' });
    expect(fs.readFileSync(at(p), 'utf8')).toBe(before);
    expect(lines(ASKED)).toEqual([]);
    expect(fs.readdirSync(p.dir).filter((n) => /credits-c1/.test(n))).toEqual([]);
  });

  it('a job that was taken off while its work waited for the check: the check does not start', async () => {
    const p = start({ git: true });
    const { ended: r } = await heldBack(p);
    await until(async () => (await row(p)).trustWait === 'check');
    credits.patchHead(at(p), { status: 'не прошло', result: 'не прошло: остановлено человеком', pid: '', pid_at: '' });
    born.length = 0;
    p.say('yes');
    expect(await r).toMatchObject({ status: 'не прошло' });
    expect(headOf(p)).toMatchObject({ status: 'не прошло', result: 'не прошло: остановлено человеком', cost: '0.5' });
    expect(started().filter((l) => /node -v/.test(l))).toEqual([]);
  });

  /** An agent job without a check: what the agent says decides. */
  const unchecked = (p: Plugin) => {
    const id = credits.add(p.project, { title: 'job', kind: 'агент', budget: '3' });
    origin.send(p.project, p.top, credits.get(p.project, id));
  };

  it('the work could not be committed in the copy: the job is not checked, and says why', async () => {
    const p = start({ git: true });
    unchecked(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    const { copy } = headOf(p);
    // Git of the copy is at work elsewhere.
    const lock = path.join(p.project, '.git', 'worktrees', path.basename(copy), 'index.lock');
    fs.writeFileSync(lock, '');
    hold(false);
    const { status, result, cost } = await r;
    fs.rmSync(lock);
    expect({ status, cost }).toEqual({ status: 'не прошло', cost: '0.5' });
    expect(result).toMatch(/^не проверено: /);
    expect(headOf(p).status).toBe('не прошло');
  });

  it('the copy is another folder after the agent: the job is not checked, and says why', async () => {
    const p = start({ git: true });
    unchecked(p);
    hold(true);
    const r = run(p);
    await until(() => lines(ASKED).length === 1);
    sayOf(p, headOf(p).copy, 'no');
    hold(false);
    expect(await r).toMatchObject({
      status: 'не прошло',
      result: expect.stringMatching(/^не проверено: .*не доверяют/),
    });
  });

  it('kermach credits run and the queue: code 5', async () => {
    const p = start({ git: true });
    job(p);
    p.say('no');
    await waits(p, async () => {
      expect(await p.cli('credits', 'run', 'c1')).toEqual(refusedCode);
      expect(await p.cli('credits', 'run')).toEqual(refusedCode);
    });
  });

  it('kermach credits redo and retry: code 5', async () => {
    const p = start({ git: true });
    await passed(p);
    p.say('no');
    await waits(p, async () => expect(await p.cli('credits', 'redo', 'c1', 'More work')).toEqual(refusedCode));
    credits.patchHead(at(p), { status: 'не прошло', need: 'npm test' });
    await waits(p, async () => expect(await p.cli('credits', 'retry', 'c1')).toEqual(refusedCode));
  });

  it('the buttons of the window and "Use up the remainder" start no process and write nothing', async () => {
    const p = start({ git: true });
    await passed(p);
    job(p);
    const calls: string[] = [];
    const w = credits({
      project: { path: p.project },
      dataDir: path.join(p.top, 'plugins-data', 'credits'),
      runner: (_dir: string, cmd: string, id: string) => calls.push(`${cmd} ${id}`.trim()) && process.pid,
      tickMs: 0,
      batchMs: -1,
    });
    stops.push(() => w.stop());
    p.say('no');
    const refused = { error: expect.stringMatching(/не доверяют|not trusted/) };
    const second = fs.readFileSync(at(p, 'c2'), 'utf8');
    await waits(p, async () => {
      expect(await w.handle('run', 'c2')).toEqual(refused);
      expect(await w.handle('redo', 'c1', 'More work')).toEqual(refused);
      expect(await w.handle('runQueue')).toEqual(refused);
    });
    credits.patchHead(at(p), { status: 'не прошло', need: 'npm test' });
    await waits(p, async () => expect(await w.handle('retry', 'c1')).toEqual(refused));
    const soon = new Date(Date.now() + 86_400_000);
    credits.addGrant(p.top, {
      amount: 100,
      expires: [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()]
        .map((n) => String(n).padStart(2, '0'))
        .join('-'),
    });
    await w.handle('topup', true);
    expect(await w.handle('topupTick')).toMatchObject({ act: 'wait', reason: refused.error });
    expect(fs.readFileSync(at(p, 'c2'), 'utf8')).toBe(second);
    expect(calls).toEqual([]);
    p.say('yes');
    expect(await w.handle('topupTick')).toMatchObject({ act: 'run', id: 'c2' });
  });

  describe('the queue', () => {
    /** One more job that the person has queued; a "request" starts no agent. */
    const more = (p: Plugin, kind: string) => {
      const id = credits.add(p.project, { title: 'more', kind });
      origin.send(p.project, p.top, credits.get(p.project, id));
    };
    const grant = (p: Plugin) => {
      const soon = new Date(Date.now() + 86_400_000);
      const day = [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()].map((n) => String(n).padStart(2, '0'));
      credits.addGrant(p.top, { amount: 100, expires: day.join('-') });
    };

    it.each([['run'], ['topup']])('kermach credits %s: an agent that may not start holds no request', async (cmd) => {
      const p = start({ git: true });
      job(p);
      more(p, 'запрос');
      grant(p);
      p.say('no');
      const was = fs.readFileSync(at(p), 'utf8');
      expect(await p.cli('credits', cmd)).toEqual(refusedCode);
      expect(headOf(p, 'c2')).toMatchObject({ status: 'прошло' });
      expect(fs.readFileSync(at(p), 'utf8')).toBe(was);
      expect(lines(ASKED)).toEqual([]);
    });

    it('the buttons of the window start the request', async () => {
      const p = start({ git: true });
      job(p);
      more(p, 'запрос');
      const calls: string[] = [];
      const w = panel(p, calls);
      grant(p);
      p.say('no');
      expect(await w.handle('runQueue')).toMatchObject({ pid: process.pid });
      await w.handle('topup', true);
      expect(calls).toEqual(['run', 'run c2']);
    });

    it('a job that waits for the answer holds no request, and no second agent starts beside it', async () => {
      const p = start({ git: true });
      const { ended: r } = await heldBack(p);
      await until(() => origin.waitsFor(p.project, p.top, credits.get(p.project, 'c1')));
      more(p, 'агент');
      more(p, 'запрос');
      const calls: string[] = [];
      const w = panel(p, calls);
      grant(p);
      expect(await w.handle('runQueue')).toMatchObject({ pid: process.pid });
      await w.handle('topup', true);
      expect(calls).toEqual(['run', 'run c3']);
      expect(await p.cli('credits', 'run')).toEqual(refusedCode);
      expect(headOf(p, 'c3').status).toBe('прошло');
      expect(headOf(p, 'c2').status).toBe('в очереди');
      expect(headOf(p).status).toBe('идёт');
      expect(lines(ASKED)).toHaveLength(1);
      p.say('yes');
      expect(await r).toMatchObject({ status: 'прошло' });
    });

    it('the queue itself waits with its agent: the requests go meanwhile', async () => {
      const p = start({ git: true });
      job(p);
      more(p, 'агент');
      more(p, 'запрос');
      hold(true);
      const r = p.cli('credits', 'run');
      await until(() => lines(ASKED).length);
      p.say('no');
      hold(false);
      await until(() => headOf(p, 'c3').status === 'прошло');
      expect(headOf(p).status).toBe('идёт');
      expect(headOf(p, 'c2').status).toBe('в очереди');
      expect(lines(ASKED)).toHaveLength(1);
      p.say('yes');
      expect(await r).toMatchObject({ code: 0 });
      expect([headOf(p).status, headOf(p, 'c2').status]).toEqual(['прошло', 'прошло']);
      expect(lines(ASKED)).toHaveLength(2);
    });
  });
});
