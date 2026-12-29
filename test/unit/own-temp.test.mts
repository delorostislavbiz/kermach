// The temporary folder of a run (test/own-temp.cjs): real processes that use it, in a temporary folder of this test.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const MODULE = path.resolve(import.meta.dirname, '..', 'own-temp.cjs');
const { STALE_MS, outerTemp, sweep } = createRequire(import.meta.url)(MODULE);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-own-temp-'));
const children: ChildProcess[] = [];
afterAll(() => {
  for (const c of children) c.kill('SIGKILL');
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

let made = 0;
/** A temporary folder of the machine, for the processes of one test. */
const machine = (): string => {
  const temp = path.join(work, `m${++made}`);
  fs.mkdirSync(temp);
  return temp;
};
const envOf = (temp: string) => ({ ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp });
const OWN = `require(${JSON.stringify(MODULE)}).ownTemp();`;
/** A run to its end: what it printed. */
const run = (temp: string, code: string) =>
  spawnSync(process.execPath, ['-e', OWN + code], { env: envOf(temp), encoding: 'utf8', windowsHide: true });
/** A run that goes on, and its folder. */
async function live(temp: string): Promise<{ child: ChildProcess; dir: string }> {
  const child = spawn(
    process.execPath,
    ['-e', `${OWN} console.log(require('os').tmpdir()); setInterval(() => {}, 1000);`],
    { env: envOf(temp), stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true },
  );
  children.push(child);
  const [line] = await once(child.stdout!, 'data');
  return { child, dir: String(line).trim() };
}
const kill = async (child: ChildProcess): Promise<void> => {
  const end = once(child, 'exit');
  child.kill('SIGKILL');
  await end;
};
// `fs`, `path` and `os` are there by themselves in `node -e`.
const USE = `fs.mkdirSync(path.join(os.tmpdir(), 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(os.tmpdir(), 'a', 'f'), 'x');`;

describe('the temporary folder of a run', () => {
  it('is the temporary folder of the process and of its children, and goes when the run ends', () => {
    const temp = machine();
    const r = run(
      temp,
      `${USE} console.log(os.tmpdir());
       console.log(child_process.execFileSync(process.execPath, ['-p', 'os.tmpdir()'], { encoding: 'utf8' }));`,
    );
    const [mine, child] = r.stdout.split(/\s+/);
    expect(path.dirname(mine!)).toBe(temp);
    expect(path.basename(mine!)).toMatch(/^kermach-t\d+$/);
    expect(child).toBe(mine);
    expect(fs.readdirSync(temp)).toEqual([]);
  });
  it('goes when the run fails, and the exit code stays', () => {
    const temp = machine();
    expect(run(temp, `${USE} throw new Error('red');`).status).toBe(1);
    expect(run(temp, `${USE} process.exit(3);`).status).toBe(3);
    expect(fs.readdirSync(temp)).toEqual([]);
  });
  it('a run inside a run uses the folder it is given and leaves it', () => {
    const temp = machine();
    const inner = `${OWN} console.log(os.tmpdir())`;
    const r = run(
      temp,
      `${USE} const inner = child_process.execFileSync(process.execPath, ['-e', ${JSON.stringify(inner)}], { encoding: 'utf8' });
       console.log(inner.trim() === os.tmpdir(), fs.existsSync(path.join(os.tmpdir(), 'a', 'f')));`,
    );
    expect(r.stdout.trim()).toBe('true true');
  });
  it('of a run that was killed is removed by the next one; a live run and what is not of a run stay', async () => {
    const temp = machine();
    const others = ['kermach-paste-1', 'kermach-theme-moved-a', 'kermach-t1x', 'kermach-t', 'some'];
    for (const n of others) fs.mkdirSync(path.join(temp, n));
    const dead = await live(temp);
    const alive = await live(temp);
    for (const { dir } of [dead, alive]) fs.writeFileSync(path.join(dir, 'file'), 'x');
    await kill(dead.child);
    expect(fs.existsSync(path.join(dead.dir, 'file'))).toBe(true);
    run(temp, '');
    expect(fs.readdirSync(temp).sort()).toEqual([...others, path.basename(alive.dir)].sort());
    expect(fs.readdirSync(alive.dir)).toEqual(['file']);
  });
  it('a link in it to a folder elsewhere is removed as a link: what it points to stays', async () => {
    const temp = machine();
    const elsewhere = machine();
    fs.mkdirSync(path.join(elsewhere, 'sub'));
    fs.writeFileSync(path.join(elsewhere, 'sub', 'keep'), 'x');
    const { child, dir } = await live(temp);
    fs.mkdirSync(path.join(dir, 'tree'));
    fs.symlinkSync(elsewhere, path.join(dir, 'tree', 'node_modules'), 'junction');
    await kill(child);
    // The next run has such a link too: the folder is removed both by the next run and at the end of its own.
    const r = run(temp, `fs.symlinkSync(${JSON.stringify(elsewhere)}, path.join(os.tmpdir(), 'link'), 'junction');`);
    expect(r.status).toBe(0);
    expect(fs.readdirSync(temp)).toEqual([]);
    expect(fs.readFileSync(path.join(elsewhere, 'sub', 'keep'), 'utf8')).toBe('x');
  });
  it('a number that another process has by now does not keep an old folder', async () => {
    const temp = machine();
    const { dir } = await live(temp);
    const second = `${dir}-1`;
    fs.mkdirSync(second);
    const old = new Date(Date.now() - STALE_MS - 60000);
    fs.utimesSync(second, old, old);
    sweep(temp);
    expect(fs.readdirSync(temp)).toEqual([path.basename(dir)]);
  });
  it('the tests run in one, and the folder of the machine is known there', () => {
    expect(path.dirname(os.tmpdir())).toBe(outerTemp());
  });
});
