// The check of the Codex hook (daemon/next/infra/HookFiles.ts `codexHookCheck`, t797) where it reads the disk: the
// stamp of the program and the result saved by the last run. "Codex" here is node with a script that ends at once,
// so no real codex is started and the answer is always «app-server вышел с кодом …».
import { afterAll, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeHookFiles } from '../../../daemon/next/infra/HookFiles.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-hookfiles-test-'));
afterAll(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
});

const script = path.join(DIR, 'fake-codex.cjs');
fs.writeFileSync(script, 'process.exit(3);\n');

let n = 0;
const world = (saved?: string) => {
  const dataDir = path.join(DIR, `data-${++n}`);
  fs.mkdirSync(dataDir, { recursive: true });
  if (saved !== undefined) fs.writeFileSync(path.join(dataDir, 'codex-hook.json'), saved);
  const logs: string[] = [];
  const files = makeHookFiles({ log: (m) => logs.push(m), dataDir, scripts: DIR });
  return { dataDir, logs, files };
};

describe('codexHookCheck', { timeout: 30000 }, () => {
  it('no saved result: Codex is asked; it ends at once → off with the reason, one log line, nothing saved', async () => {
    const w = world();
    const r = await w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [script], DIR, false);
    expect(r).toMatchObject({ args: [], state: 'off', version: '', why: 'app-server вышел с кодом 3' });
    expect(w.logs.length).toBe(1);
    expect(w.logs[0]).toContain('хук Codex: не работает (app-server вышел с кодом 3)');
    expect(fs.existsSync(path.join(w.dataDir, 'codex-hook.json'))).toBe(false);
  });

  it.each([
    ['not JSON', 'not json at all'],
    ['the JSON value null', 'null'],
    ['of another key', JSON.stringify({ key: 'another', check: { args: [], state: 'ok' } })],
    ['without a check', JSON.stringify({ key: 'x' })],
  ])('the saved result is %s: it is passed by, Codex is asked anew', async (_name, saved) => {
    const w = world(saved);
    const r = await w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [script], DIR, false);
    expect(r).toMatchObject({ state: 'off', why: 'app-server вышел с кодом 3' });
    expect(w.logs.some((l) => l.includes('итог прошлой проверки'))).toBe(false);
    // The file is left as it was: an answer without a version is not remembered.
    expect(fs.readFileSync(path.join(w.dataDir, 'codex-hook.json'), 'utf8')).toBe(saved);
  });

  it('the saved result is a folder (cannot be read): passed by', async () => {
    const w = world();
    fs.mkdirSync(path.join(w.dataDir, 'codex-hook.json'));
    const r = await w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [script], DIR, false);
    expect(r).toMatchObject({ state: 'off', why: 'app-server вышел с кодом 3' });
  });

  it('the first file of the program is not there: the stamp is taken from the next one, nothing is thrown', async () => {
    const w = world();
    const missing = path.join(DIR, 'no-such-script.cjs');
    const r = await w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [missing], DIR, false);
    // node cannot find the script and ends with 1.
    expect(r).toMatchObject({ state: 'off', why: 'app-server вышел с кодом 1' });
  });

  it('no file of the program at all (neither is on disk): an empty stamp, the start fails with its reason', async () => {
    const w = world();
    const r = await w.files.codexHookCheck(['-c', 'x=1'], path.join(DIR, 'no-such-codex.exe'), [], DIR, false);
    expect(r.state).toBe('off');
    expect(r.why).not.toBe('');
    expect(w.logs.length).toBe(1);
  });

  it('the same check is asked once: the second call gets the same promise', async () => {
    const w = world();
    const a = w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [script], DIR, false);
    const b = w.files.codexHookCheck(['-c', 'x=1'], process.execPath, [script], DIR, false);
    expect(a).toBe(b);
    await a;
    expect(w.logs.length).toBe(1);
  });
});
