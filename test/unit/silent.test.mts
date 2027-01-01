// No test shows a notification to the person or writes to their Telegram (test/silent.cjs).
import { afterAll, describe, expect, it } from 'vite-plus/test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { NOWHERE, silence } = require('../silent.cjs');
const RUN = path.join(import.meta.dirname, '..', '..', 'plugins', 'automations', 'run.js');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-silent-'));
afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

/** As the tests of the command clean it: no variable of Kermach is left. */
const bare = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:KERMACH|TERMINALUS)_/.test(k)));
const node = (code: string, env: NodeJS.ProcessEnv, ...args: string[]) =>
  spawnSync(process.execPath, ['-e', code, ...args], { env, encoding: 'utf8', windowsHide: true });

describe('the tests are silent', () => {
  it('here, in a child, and in a child without the variables of Kermach', () => {
    const said = `${process.env.KERMACH_NOTIFY} ${process.env.KERMACH_TG_API}`;
    expect(said).toBe(`0 ${NOWHERE}`);
    const code = 'process.stdout.write(`${process.env.KERMACH_NOTIFY} ${process.env.KERMACH_TG_API}`)';
    expect(node(code, process.env).stdout).toBe(said);
    expect(bare().KERMACH_NOTIFY).toBeUndefined();
    expect(node(code, bare()).stdout).toBe(said);
  });

  it('a runner that loads the guard is silent too, whatever it was started with', () => {
    const code = 'require(process.argv[1]); process.stdout.write(process.env.KERMACH_NOTIFY)';
    const env = { ...bare(), NODE_OPTIONS: '', KERMACH_NOTIFY: '1' };
    expect(node(code, env, require.resolve('../guard.cjs')).stdout).toBe('0');
  });

  it('a stand-in of a test and its server stay; another address does not', () => {
    const own = { KERMACH_NOTIFY: 'C:\\t\\toast.js', KERMACH_TG_API: 'http://127.0.0.1:4100' };
    const env = { ...own };
    silence(env);
    expect(env).toEqual(own);
    const far = { KERMACH_NOTIFY: '1', KERMACH_TG_API: 'https://api.telegram.org' };
    silence(far);
    expect(far).toEqual({ KERMACH_NOTIFY: '0', KERMACH_TG_API: NOWHERE });
  });

  it('a run that is refused before its description is read tells the stand-in, and without one nobody', () => {
    const told = path.join(work, 'told.txt');
    const toast = path.join(work, 'toast.js');
    fs.writeFileSync(
      toast,
      `require('fs').appendFileSync(${JSON.stringify(told)}, process.argv.slice(2).join(' | ') + '\\n');`,
    );
    const code =
      'require(process.argv[1]).runAutomation({ dataDir: process.argv[2], id: process.argv[3], log: () => {} }).then((c) => process.exit(c))';
    const refused = (more: Record<string, string>) => {
      const data = fs.mkdtempSync(path.join(work, 'data-'));
      const env = { ...bare(), KERMACH_DATA: data, KERMACH_PIPE: guard.mintPipe('test'), ...more };
      expect(node(code, env, RUN, data, 'a-1234abcd').status).not.toBe(0);
    };
    refused({});
    expect(fs.existsSync(told)).toBe(false);
    refused({ KERMACH_NOTIFY: toast });
    expect(fs.readFileSync(told, 'utf8')).toMatch(/a-1234abcd.* \| ./);
  });
});
