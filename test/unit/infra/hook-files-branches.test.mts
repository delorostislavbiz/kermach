// infra/HookFiles.ts: the branches of the legacy daemon that had a journal line and no test (docs/port-gaps.md,
// docs/answers-03-r27.md §3) and that do something besides the line — what is written to hooks-settings.json, the
// flags of the Codex hook, the result of the check of the hook.
import { afterAll, afterEach, describe, expect, it } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import '../test-names.ts';
import { makeHookFiles } from '../../../daemon/next/infra/HookFiles.ts';
import type { RenameFs } from '../../../daemon/next/infra/Rename.ts';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-hookfiles-branches-'));
const ENV = { ...process.env };
afterEach(() => {
  for (const k of ['CLAUDE_CONFIG_DIR', 'PATH', 'KERMACH_FAKE_HOOKS', 'KERMACH_FAKE_TRUST'])
    if (ENV[k] === undefined) delete process.env[k];
    else process.env[k] = ENV[k];
});
afterAll(() => {
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

let n = 0;
const world = (dataDir = path.join(DIR, `data-${++n}`), renameFs?: RenameFs) => {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const logs: string[] = [];
  const files = makeHookFiles({
    log: (m) => logs.push(m),
    dataDir,
    ...(renameFs ? { renameFs } : {}),
    scripts: DIR,
    killTree: (pid, done) => void execFile('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true }, done),
  });
  return { dataDir, logs, files };
};
/** A folder that stands for ~/.claude of the user, with this settings.json (no file when `text` is undefined). */
const claudeDir = (text?: string): string => {
  const dir = path.join(DIR, `claude-${++n}`);
  fs.mkdirSync(dir);
  if (text !== undefined) fs.writeFileSync(path.join(dir, 'settings.json'), text);
  return dir;
};
const written = (file: string): any => JSON.parse(fs.readFileSync(file, 'utf8'));

describe('writeHooksSettings: crossSessionInbound (t1211, t1273)', () => {
  it('the user has no settings.json: `accept` is put, nothing in the journal', () => {
    process.env.CLAUDE_CONFIG_DIR = claudeDir();
    const w = world();
    const file = w.files.writeHooksSettings(4321);
    expect(file).toBe(path.join(w.dataDir, 'hooks-settings.json'));
    expect(written(file).crossSessionInbound).toBe('accept');
    expect(w.logs).toEqual([]);
  });

  it('the user says `accept` or says nothing about it: `accept` is put, nothing in the journal', () => {
    for (const text of ['{"crossSessionInbound":"accept"}', '{"model":"x"}']) {
      process.env.CLAUDE_CONFIG_DIR = claudeDir(text);
      const w = world();
      expect(written(w.files.writeHooksSettings(4321)).crossSessionInbound).toBe('accept');
      expect(w.logs).toEqual([]);
    }
  });

  it('the user chose another value: ours is not put over it, one line in the journal', () => {
    for (const own of ['ask', 'deny']) {
      process.env.CLAUDE_CONFIG_DIR = claudeDir(JSON.stringify({ crossSessionInbound: own }));
      const w = world();
      const doc = written(w.files.writeHooksSettings(4321));
      expect('crossSessionInbound' in doc).toBe(false);
      expect(Object.keys(doc).toSorted()).toEqual(['hooks', 'statusLine']);
      expect(w.logs).toEqual([`crossSessionInbound: "${own}" из settings.json человека — accept во вкладки не кладу`]);
    }
  });

  it('the settings.json of the user cannot be read: `accept` is put, one line in the journal', () => {
    const dir = claudeDir('{ not JSON');
    process.env.CLAUDE_CONFIG_DIR = dir;
    const w = world();
    expect(written(w.files.writeHooksSettings(4321)).crossSessionInbound).toBe('accept');
    expect(w.logs.length).toBe(1);
    expect(w.logs[0]).toMatch(/^не прочитал .*settings\.json: SyntaxError: .* — crossSessionInbound: accept$/);
    expect(w.logs[0]).toContain(path.join(dir, 'settings.json'));
  });
});

describe('writeHooksSettings: the file cannot be written', () => {
  it('#354: another process holds the file for a moment: it is written all the same, nothing in the journal', () => {
    process.env.CLAUDE_CONFIG_DIR = claudeDir();
    let refused = 0;
    let t = 0;
    const w = world(undefined, {
      rename: (a, b) => {
        if (refused++ < 3) throw Object.assign(new Error('EPERM: held'), { code: 'EPERM' });
        fs.renameSync(a, b);
      },
      sleep: (ms) => void (t += ms),
      now: () => t,
    });
    expect(written(w.files.writeHooksSettings(4321)).hooks.Stop.length).toBe(1);
    expect(refused).toBe(4);
    expect(w.logs).toEqual([]);
  });

  it('an empty path is answered (Claude runs without hooks), one line in the journal', () => {
    process.env.CLAUDE_CONFIG_DIR = claudeDir();
    // The data folder is a file: nothing can be written into it.
    const dataDir = path.join(DIR, `not-a-folder-${++n}`);
    fs.writeFileSync(dataDir, '');
    const w = world(dataDir);
    expect(w.files.writeHooksSettings(4321)).toBe('');
    expect(w.logs.length).toBe(1);
    expect(w.logs[0]).toMatch(/^не записал .*hooks-settings\.json: Error: .* — Claude будет без хуков$/);
  });
});

describe.skipIf(process.platform !== 'win32')('makeCodexHookArgs: where node is (t793)', () => {
  it('no node.exe in PATH: no flags (Codex runs without hooks), one line in the journal', () => {
    process.env.PATH = path.join(DIR, 'no-node-here');
    const w = world();
    expect(w.files.makeCodexHookArgs()).toEqual([]);
    expect(w.logs).toEqual(['node.exe в PATH не найден — Codex будет без хуков, номер найдёт codexRollout']);
  });

  it('node.exe in a folder with a space: its short name is the start of the command; a volume without short names — «& "path"» and a line', () => {
    const dir = path.join(DIR, 'with space');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'node.exe'), '');
    process.env.PATH = dir;
    const w = world();
    const args = w.files.makeCodexHookArgs();
    const command = JSON.parse(/command=("(?:[^"\\]|\\.)*")/.exec(args[1] ?? '')?.[1] ?? '""') as string;
    const full = path.join(dir, 'node.exe').replace(/\\/g, '/');
    // Which of the two branches a machine pins depends on its volume, so the run says it (docs/answers-03-r28.md §6).
    // Straight to the stream: the run shows nothing a passing test writes through `console`.
    process.stdout.write(
      w.logs.length
        ? 'hook-files-branches: this volume keeps no 8.3 names — the branch «& "path"» ran\n'
        : 'hook-files-branches: this volume keeps 8.3 names — the short-name branch ran\n',
    );
    if (w.logs.length) {
      // This volume keeps no 8.3 names.
      expect(w.logs).toEqual([
        `у ${path.join(dir, 'node.exe')} нет короткого имени 8.3 — хук Codex через «& "путь"», он сработает только в PowerShell`,
      ]);
      expect(command.startsWith(`& "${full}" `)).toBe(true);
    } else {
      const node = command.split(' ')[0]!;
      expect(node).not.toMatch(/["&]/);
      expect(fs.existsSync(node)).toBe(true);
      expect(fs.statSync(node).ino).toBe(fs.statSync(path.join(dir, 'node.exe')).ino);
    }
  });

  // CI and the machine of the executor both keep 8.3 names (the line above says so), so the branch «& "path"» ran
  // on no machine. Here it is reached on every one: the shell that is asked for the short name is not there.
  it('the short name cannot be asked for: a line about it, the line of «no 8.3 name», the command is «& "path"»', () => {
    const dir = path.join(DIR, 'with space 2');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'node.exe'), '');
    process.env.PATH = dir;
    const shell = process.env.ComSpec;
    process.env.ComSpec = path.join(DIR, 'no-such-shell.exe');
    try {
      const w = world();
      const args = w.files.makeCodexHookArgs();
      const command = JSON.parse(/command=("(?:[^"\\]|\\.)*")/.exec(args[1] ?? '')?.[1] ?? '""') as string;
      const node = path.join(dir, 'node.exe');
      expect(w.logs.length).toBe(2);
      expect(w.logs[0]).toMatch(/^короткое имя .+node\.exe не узнал: Error: /);
      expect(w.logs[0]).toContain(node);
      expect(w.logs[1]).toBe(
        `у ${node} нет короткого имени 8.3 — хук Codex через «& "путь"», он сработает только в PowerShell`,
      );
      expect(command.startsWith(`& "${node.replace(/\\/g, '/')}" `)).toBe(true);
    } finally {
      if (shell === undefined) delete process.env.ComSpec;
      else process.env.ComSpec = shell;
    }
  });
});

// A Codex that knows our hooks. It takes the names of the events and the command of the hook from its environment,
// and trusts the hooks as KERMACH_FAKE_TRUST says: `always`, `never`, or `by-hash` — only when the flags carry the
// hash it reports itself (a Codex of another version, with another formula of the hash).
const FAKE = [
  "const flags = process.argv.slice(2).join(' ');",
  'const { events, command } = JSON.parse(process.env.KERMACH_FAKE_HOOKS);',
  'const mode = process.env.KERMACH_FAKE_TRUST;',
  "const trusted = mode === 'always' || (mode === 'by-hash' && flags.includes('HASH-OF-THIS-CODEX'));",
  'const hooks = events.map((name) => ({',
  "  key: '/<session-flags>/config.toml:' + name + ':0:0',",
  "  currentHash: 'HASH-OF-THIS-CODEX',",
  '  command,',
  "  trustStatus: trusted ? 'trusted' : 'modified',",
  '}));',
  "let buf = '';",
  "process.stdin.setEncoding('utf8');",
  "process.stdin.on('data', (d) => {",
  '  buf += d;',
  '  let i;',
  '  while ((i = buf.indexOf(String.fromCharCode(10))) >= 0) {',
  '    const m = JSON.parse(buf.slice(0, i));',
  '    buf = buf.slice(i + 1);',
  '    const say = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));',
  "    if (m.id === 1) say({ id: 1, result: { userAgent: 'kermach/9.9.9 (test)' } });",
  '    if (m.id === 2) say({ id: 2, result: { data: [{ hooks }] } });',
  '  }',
  '});',
  'setInterval(() => {}, 1000);',
  '',
].join('\n');

describe.skipIf(process.platform !== 'win32')(
  'codexHookCheck: a Codex that lists our hooks (t797)',
  { timeout: 60000 },
  () => {
    const script = path.join(DIR, 'fake-codex-hooks.cjs');
    fs.writeFileSync(script, FAKE);
    /** The flags of the hook as the daemon makes them, and what the fake needs to answer about them. */
    const flagsOf = (w: ReturnType<typeof world>): string[] => {
      const args = w.files.makeCodexHookArgs();
      expect(args.length).toBeGreaterThan(2);
      const events = args.filter((a) => a.startsWith('hooks.') && !a.startsWith('hooks.state=')).length;
      const command = JSON.parse(/command=("(?:[^"\\]|\\.)*")/.exec(args[1]!)![1]!) as string;
      // The names of the events as Codex tells them are in the keys of the trust table.
      const names = [...args.at(-1)!.matchAll(/config\.toml:([a-z_]+):0:0/g)].map((m) => m[1]);
      expect(names.length).toBe(events);
      process.env.KERMACH_FAKE_HOOKS = JSON.stringify({ events: names, command });
      return args;
    };

    it('the hooks are trusted as they are: `ok` with the flags of the daemon', async () => {
      const w = world();
      const args = flagsOf(w);
      process.env.KERMACH_FAKE_TRUST = 'always';
      const r = await w.files.codexHookCheck(args, process.execPath, [script], DIR, false);
      expect(r).toMatchObject({ args, state: 'ok', version: '9.9.9', why: '' });
      expect(w.logs.filter((l) => l.includes('сменил формулу'))).toEqual([]);
    });

    it('the hash of the daemon is not trusted, the hash of Codex is: `fixed` with the hash of Codex in the flags, and a line', async () => {
      const w = world();
      const args = flagsOf(w);
      process.env.KERMACH_FAKE_TRUST = 'by-hash';
      const r = await w.files.codexHookCheck(args, process.execPath, [script], DIR, false);
      expect(r).toMatchObject({ state: 'fixed', version: '9.9.9', why: 'было modified' });
      // The flags of the hooks are the same; the trust table carries the hash Codex reported, for every hook.
      expect(r.args.slice(0, -2)).toEqual(args.slice(0, -2));
      expect(r.args.at(-2)).toBe('-c');
      expect(r.args.at(-1)).toMatch(/^hooks\.state=\{/);
      expect(r.args.at(-1)!.match(/trusted_hash="HASH-OF-THIS-CODEX"/g)?.length).toBe((args.length - 2) / 2);
      expect(w.logs).toContain('Codex 9.9.9 сменил формулу хэша хука: был modified, хэш взят у Codex');
      expect(JSON.parse(fs.readFileSync(path.join(w.dataDir, 'codex-hook.json'), 'utf8')).check.state).toBe('fixed');
    });

    it('not trusted with the hash of Codex either: `off`, no flags, the reason says both', async () => {
      const w = world();
      const args = flagsOf(w);
      process.env.KERMACH_FAKE_TRUST = 'never';
      const r = await w.files.codexHookCheck(args, process.execPath, [script], DIR, false);
      expect(r).toMatchObject({
        args: [],
        state: 'off',
        version: '9.9.9',
        why: 'modified, и с хэшем Codex — modified',
      });
      expect(w.logs.filter((l) => l.includes('сменил формулу'))).toEqual([]);
    });
  },
);
