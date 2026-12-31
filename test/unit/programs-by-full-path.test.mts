// The command `kermach` starts the programs of the system and of the person, whatever lies in the folder it is called in.
// The built CLI (`pnpm run build` before the tests); the server that gets the key is a local stand-in.
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { COMMAND, commandEnv } from '../kermach-code.ts';

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-full-path-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const SYSTEM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const NODE = path.dirname(process.execPath);
let made = 0;

/** A folder with programs of these names in it: a .cmd leaves a mark, an .exe is not node. */
function folder(...names: string[]) {
  const dir = path.join(work, `p${++made}`, 'shop');
  const mark = path.join(dir, 'started.txt');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) {
    const at = path.join(dir, n);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    if (n.endsWith('.exe')) fs.copyFileSync(path.join(SYSTEM, 'whoami.exe'), at);
    else fs.writeFileSync(at, `@echo off\r\necho x>"${mark}"\r\necho other\r\n`);
  }
  return { dir, started: () => fs.existsSync(mark) };
}

/** Called from any terminal: without the variables of a tab of Kermach. */
const called = (cwd: string, file: string, args: string[], vars: Record<string, string>) =>
  new Promise<{ code: number | null; out: string; err: string }>((ok) => {
    const env = commandEnv(vars) as NodeJS.ProcessEnv;
    for (const k of Object.keys(env))
      if (/^NoDefaultCurrentDirectoryInExePath$/i.test(k) || (vars.PATH !== undefined && /^path$/i.test(k)))
        delete env[k];
    if (vars.PATH !== undefined) env.PATH = vars.PATH;
    const c = spawn(file, args, { cwd, windowsHide: true, env });
    let [out, err] = ['', ''];
    c.stdout.on('data', (d) => (out += d));
    c.stderr.on('data', (d) => (err += d));
    c.on('close', (code) => ok({ code, out, err }));
  });

describe.runIf(process.platform === 'win32')('programs by their full path', { timeout: 60_000 }, () => {
  it('the command that gives the API key works in the home folder of the person', async () => {
    const keys: unknown[] = [];
    const server = createServer((q, r) => {
      keys.push(q.headers['x-api-key']);
      r.writeHead(400).end('{"error":{"message":"stand-in"}}');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    try {
      const p = folder('keytool-of-shop.cmd');
      const data = path.join(p.dir, '..', 'data');
      fs.mkdirSync(data);
      fs.mkdirSync(path.join(p.dir, '.kermach', 'roadmap'), { recursive: true });
      fs.writeFileSync(path.join(p.dir, '.kermach', 'roadmap', 'passport.md'), '---\n---\n# Passport\n');
      const vars = {
        KERMACH_DATA: data,
        KERMACH_CREDITS_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      };
      const run = (...args: string[]) => called(p.dir, process.execPath, [COMMAND, 'credits', ...args], vars);
      const ask = (cmd: string) => {
        fs.writeFileSync(path.join(data, 'api-key.json'), JSON.stringify({ v: 1, mode: 'cmd', cmd }));
        return run('run', 'c1');
      };
      expect(await run('add', 'A job', '--kind', 'запрос', '--text', 'text')).toMatchObject({ code: 0 });
      expect((await ask('keytool-of-shop')).err).toContain('не выдала ключ');
      expect(p.started()).toBe(false);
      expect(keys).toEqual([]);
      // A command of the system works as before, and its folder is the home one.
      expect((await ask('cd')).err).toContain('stand-in');
      expect(keys).toEqual([os.homedir()]);
    } finally {
      server.close();
    }
  });

  describe('node for the wrapper, in a terminal that is not of Kermach', () => {
    const wrapped = (cwd: string, PATH: string, name = 'kermach.cmd') => {
      const file = path.join(import.meta.dirname, '..', '..', 'bin', name);
      return called(cwd, path.join(SYSTEM, 'cmd.exe'), ['/d', '/c', file, 'code', '--help'], { PATH });
    };
    const WORKS = { code: 0, out: expect.stringContaining('kermach code'), err: '' };
    const NONE = { code: 2, out: '', err: expect.stringContaining('works only in a Kermach terminal') };

    it('it is taken from PATH', async () => {
      const p = folder('node.cmd', 'where.cmd', 'node.exe');
      for (const name of ['kermach.cmd', 'terminalus.cmd'])
        expect(await wrapped(p.dir, `${SYSTEM};${NODE}`, name), name).toEqual(WORKS);
      expect(p.started()).toBe(false);
    });

    it('only a full path in PATH counts', async () => {
      const p = folder('node.exe', 'bin/node.exe', 'node.cmd');
      for (const own of ['', '.', 'bin', '.\\bin', '..\\shop', p.dir.slice(0, 2)]) {
        expect(await wrapped(p.dir, `${own};${SYSTEM};${NODE}`), own).toEqual(WORKS);
        expect(await wrapped(p.dir, `${own};${SYSTEM}`), own).toEqual(NONE);
      }
      expect(p.started()).toBe(false);
    });

    it('a long PATH and a place with signs that have a meaning for cmd', async () => {
      const p = folder('node.exe');
      const odd = path.join(p.dir, '..', "a (b) & c, !x! ^d = 'e'");
      fs.mkdirSync(odd);
      fs.copyFileSync(process.execPath, path.join(odd, 'node.exe'));
      expect(await wrapped(p.dir, `${SYSTEM};${odd}`)).toEqual(WORKS);
      const far = 'C:\\Program Files\\A tool of the person\\bin;'.repeat(170);
      expect(await wrapped(p.dir, `${SYSTEM};${far}${NODE}`)).toEqual(WORKS);
    });

    it('no node: code 2 and the words', async () => {
      const p = folder('node.cmd');
      for (const PATH of [SYSTEM, ';;']) expect(await wrapped(p.dir, PATH), PATH).toEqual(NONE);
    });
  });
});
