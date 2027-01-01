// A check command that came with a board does nothing until the person of this computer has approved it, and only what was
// approved may go: another key, a sign of the shell or a line changed by the agent waits for the person again.
// The real main part of the roadmap on boards of files, asked the way its window asks; no agent and no command is started.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { I18n, T } from './ru-words.mts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
// Named before the first module of the program is loaded: the person's answers about the folders are read there.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-allow-data-'));
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = DATA;
const PLUGINS = path.join(import.meta.dirname, '..', '..', 'plugins');
const FORM = path.join(PLUGINS, 'roadmap', 'check-form.js');
/** The files the commands of the tests name: a place takes only a file that is there. */
const FILES = [
  ...['a.js', 'b.js', 'c.js', 'tools/lua.exe', 'gate/run.js'],
  ...['test/a.test.ts', 'test/b.test.ts', 'test/the cart.test.ts'],
  ...['tsx/dist/cli.mjs', 'electron/cli.js', 'vitest/vitest.mjs', '@playwright/test/cli.js'].map(
    (n) => `node_modules/${n}`,
  ),
];
/** Later than any launch of these tests: a card of a board made anew. */
const LATER = '2099-01-01 10:00';

const cardFile = (id: string, line?: string, status = 'в очереди', created = '2026-12-01 09:00') =>
  `---\nid: ${id}\nphase: f1\nstatus: ${status}\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\nhuman: без человека\ncreated: ${created}\n${line === undefined ? '' : `check_run: ${line}\n`}---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: in words.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
const phaseFile = (solo: boolean) =>
  `---\nid: f1\nstatus: идёт\n${solo ? 'solo: да\n' : ''}---\n# Phase\nЦель: a phase of the test.\nПризнаки готовности:\n- [ ] one\n`;

const stops: (() => void)[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
const temp = () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-allow-')));
  dirs.push(dir);
  return dir;
};
beforeAll(() => {
  // Should a checker agent be started all the same, there is nothing to start.
  vi.stubEnv('KERMACH_GRADER', path.join(import.meta.dirname, 'no-such-checker.exe'));
  // The window checks a card that is done. It does not wait for the checks of other files of tests and of the program of this computer.
  vi.stubEnv('KERMACH_CHECK_QUEUE', `kermach-check-${process.pid}-allow`);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-allow-set-'));
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang: 'en' }));
  require('../../dist/main/settings.js').load(data);
  fs.rmSync(data, { recursive: true, force: true });
});

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(DATA, { recursive: true, force: true });
});

type Lines = Record<string, string | undefined>;
/** The window of a project; two projects of one dir share the data folder of the program, as they do in life. */
function start(lines: Lines, o: { dir?: string; name?: string; solo?: boolean } = {}) {
  const dir = o.dir ?? temp();
  const project = path.join(dir, o.name ?? 'shop');
  const root = path.join(project, '.kermach', 'roadmap');
  const data = path.join(dir, 'data', 'plugins-data', 'roadmap');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  trustFolders(DATA, project);
  fs.writeFileSync(path.join(root, 'f1.md'), phaseFile(!!o.solo));
  // A closed card gets no checker agent: that would be a real one.
  fs.writeFileSync(path.join(root, 'passport.md'), '---\ncard_check: нет\n---\n# Passport\n');
  const file = (id: string) => path.join(root, `${id}.md`);
  for (const [id, line] of Object.entries(lines)) fs.writeFileSync(file(id), cardFile(id, line));
  let bag: any = {};
  let noTab = false;
  const tabs: any[] = [];
  const log: string[] = [];
  const api = require('../../plugins/roadmap/main.js')({
    id: 'roadmap',
    project: { id: `p-${o.name ?? 'shop'}`, name: 'shop', path: project },
    dataDir: data,
    log: (m: string) => log.push(m),
    settings: { get: () => structuredClone(bag), set: (v: any) => (bag = structuredClone(v)) },
    send: () => true,
    readTab: async () => ({ text: '' }),
    writeTab: async () => ({ ok: true }),
    terminals: async () => ({ tabs: structuredClone(tabs), waiting: [] }),
    onState: () => () => {},
    openTab: async (t: any) => {
      if (noTab) return { error: 'no tab' };
      const sid = `s${tabs.length + 1}`;
      const tab = { sid, kind: t.kind, state: 'working', alive: true, pid: 4, ownTitle: t.title };
      tabs.push(tab);
      return { session: structuredClone(tab) };
    },
    showTab: async () => ({ ok: true }),
    notify: () => {},
  });
  stops.push(() => api.stop('test'));
  const put = (rel: string) => {
    fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
    fs.writeFileSync(path.join(project, rel), '');
  };
  FILES.forEach(put);
  const p = {
    dir,
    project,
    data,
    log,
    file,
    handle: (...a: any[]): Promise<any> => api.handle(...a),
    tabs: () => tabs.length,
    noTab: (v: boolean) => (noTab = v),
    /** The agent, or anyone with an editor, writes the line of a card. */
    write: (id: string, line?: string, status?: string, created?: string) =>
      fs.writeFileSync(file(id), cardFile(id, line, status, created)),
    put,
    state: (id = 't1') => p.handle('checkState', id),
    /** What the person does: reads the command and approves a pattern for it. */
    allow: async (pattern: string, id = 't1') =>
      p.handle('checkAllow', id, { line: (await p.state(id)).line, pattern }),
    ok: async (pattern: string, id = 't1') => expect(await p.allow(pattern, id)).toMatchObject({ st: 'ok' }),
    /** The file with the approvals, there after the first one. */
    store: () => {
      const folder = path.join(data, 'check-allow');
      return path.join(
        folder,
        fs.readdirSync(folder).find((n) => n.endsWith('.json'))!,
      );
    },
    /** Looks at the board until the line of the card is kept; of a card that is done, only after its command has run: the person lets it run. */
    kept: async (id: string) => {
      const look = async () => {
        await p.handle('sync');
        const { press } = await p.state(id);
        if (press) await p.handle('checkGo', id, press);
        return JSON.parse(fs.readFileSync(p.store(), 'utf8')).lines;
      };
      await expect.poll(look, { timeout: 30000 }).toHaveProperty(id);
    },
    launch: async (id = 't1') => {
      const r = await p.handle('run', id);
      expect(r.error).toBeUndefined();
    },
  };
  return p;
}

const TEST = 'pnpm exec vp test run';

describe('a command of a board that came from elsewhere', () => {
  it('waits for the person and is shown to him whole, with the folder', async () => {
    const p = start({ t1: `${TEST} test/cart.test.ts` });
    expect(await p.state()).toMatchObject({ st: 'new', line: `${TEST} test/cart.test.ts`, folder: p.project });
  });

  it('is not approved by the approval of another project', async () => {
    const mine = start({ t1: 'npm test' });
    await mine.ok('npm test');
    const other = start({ t1: 'npm test' }, { dir: mine.dir, name: 'other' });
    expect((await other.state()).st).toBe('new');
    expect((await mine.state()).st).toBe('ok');
  });

  it('is not approved by files that came with the board', async () => {
    const mine = start({ t1: 'npm test' });
    await mine.ok('npm test');
    const other = start({ t1: 'npm test' });
    for (const to of [path.dirname(other.file('t1')), path.join(other.project, '.kermach'), other.project])
      fs.cpSync(mine.data, to, { recursive: true });
    expect((await other.state()).st).toBe('new');
  });

  it('is not approved by the approvals of another project under its own name', async () => {
    const mine = start({ t1: 'npm test' });
    await mine.ok('npm test');
    const other = start({ t1: 'npm test' }, { dir: mine.dir, name: 'other' });
    await other.ok('npm test');
    const folder = path.join(mine.data, 'check-allow');
    const files = fs.readdirSync(folder).map((n) => path.join(folder, n));
    expect(files).toHaveLength(2);
    const [a, b] = files.map((f) => fs.readFileSync(f, 'utf8'));
    fs.writeFileSync(files[0]!, b!);
    fs.writeFileSync(files[1]!, a!);
    expect((await mine.state()).st).toBe('broken');
    expect((await other.state()).st).toBe('broken');
  });

  it('is not approved from a terminal', async () => {
    const p = start({ t1: 'npm test' });
    for (const sub of ['checkAllow', 'check-allow'])
      expect((await p.handle('cli', sub, { id: 't1', line: 'npm test', pattern: 'npm test' }, '')).error).toBeTruthy();
    expect((await p.state()).st).toBe('new');
    expect(fs.readFileSync(path.join(PLUGINS, 'browser', 'cli.js'), 'utf8')).not.toContain('checkAllow');
  });

  it('is approved only as the person has seen it', async () => {
    const p = start({ t1: 'npm test' });
    const { line } = await p.state();
    p.write('t1', 'npm run wipe');
    const r = await p.handle('checkAllow', 't1', { line, pattern: 'npm run wipe' });
    expect(r).toMatchObject({ error: 'moved' });
    expect(await p.state()).toMatchObject({ st: 'new', line: 'npm run wipe' });
  });

  it('is asked about again when the approval is taken back', async () => {
    const p = start({ t1: 'npm test', t2: 'npm run lint' });
    await p.ok('npm test');
    await p.ok('npm run lint', 't2');
    expect(await p.handle('checkForget', 't1')).toMatchObject({ st: 'new' });
    expect((await p.state()).st).toBe('new');
    expect((await p.state('t2')).st).toBe('ok');
  });
});

describe('a pattern', () => {
  it.each([
    ['another file', `${TEST} test/a.test.ts`, `${TEST} {файлы}`, `${TEST} test/b.test.ts "test/the cart.test.ts"`],
    ['another name', 'cargo test cart_total', 'cargo test {имена}', 'cargo test cart::sum,order-2'],
    [
      'the number of its card',
      'node gate/run.js --agent t1 --only a',
      'node gate/run.js --agent {карточка} --only {имена}',
      'node gate/run.js --agent t2 --only b,c',
    ],
  ])('lets the next card through with %s', async (_what, one, pattern, two) => {
    const p = start({ t1: one, t2: two });
    await p.ok(pattern);
    expect((await p.state('t2')).st).toBe('ok');
  });

  it.each([
    ['another key', 'npm test a.js --update'],
    ['a key before the file', 'npm test --update a.js'],
    ['another program', 'npx test a.js'],
    ['another case of a word', 'npm Test a.js'],
    ['no file at all', 'npm test'],
    ['a word less', 'npm a.js'],
  ])('does not let through %s', async (_what, line) => {
    const p = start({ t1: 'npm test a.js', t2: line });
    await p.ok('npm test {файлы}');
    expect((await p.state('t2')).st).toBe('new');
  });

  // Behind every word stands a real file, so that it is the word that is refused.
  it.each([
    ['C:a.js', 'a.js'],
    ['a.js:x', 'a.js:x'],
    ['/etc/a.js', 'etc/a.js'],
    ['//server/share/a.js', 'server/share/a.js'],
    ['../a.js', '../a.js'],
    ['src/../../a.js', '../a.js'],
    ['src/../a.js', 'a.js'],
    ['".. /a.js"', '../a.js'],
    ['src/a.js.', 'src/a.js'],
    ['--config=a.js', '--config=a.js'],
    ['"--config=a.js"', '--config=a.js'],
    ['@a.js', '@a.js'],
    ['~/a.js', '~/a.js'],
    ["'a.js'", "'a.js'"],
    ['*.js', 'a.js'],
    ['src/?.js', 'src/a.js'],
    ['src/', 'src/a.js'],
    ['src', 'src/a.js'],
    ['.', 'a.js'],
    ['out/a.js', '../away/a.js'],
  ])('does not take for a file of the project: %s', async (word, real) => {
    const p = start({ t1: 'npm test a.js', t2: `npm test ${word}` });
    p.put('src/a.js');
    p.put('../away/a.js');
    p.put(real);
    fs.symlinkSync(path.join(p.dir, 'away'), path.join(p.project, 'out'), 'junction');
    await p.ok('npm test {файлы}');
    expect((await p.state('t2')).st).toBe('new');
  });

  it('does not take for a file of the project the full path of its file', async () => {
    const p = start({ t1: 'npm test a.js' });
    p.write('t2', `npm test ${path.join(p.project, 'a.js')}`);
    await p.ok('npm test {файлы}');
    expect((await p.state('t2')).st).toBe('new');
  });

  it.each(['watch', 'src/new.test.ts', 'deploy.prod', 'owner/repo', 'evil.example/pkg@latest', './other.dir'])(
    'does not take for a file of the project what is not there: %s',
    async (word) => {
      const p = start({ t1: 'npm test a.js', t2: `npm test ${word}` });
      await p.ok('npm test {файлы}');
      expect((await p.state('t2')).st).toBe('new');
    },
  );

  it('takes a file as soon as it is there', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test src/new.test.ts' });
    await p.ok('npm test {файлы}');
    p.put('src/new.test.ts');
    expect((await p.state('t2')).st).toBe('ok');
  });

  it('of an approved command says which file is not there yet, and so does the approval', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test a.js src/new.test.ts', t3: 'npm run lint src/new.test.ts' });
    await p.ok('npm test {файлы}');
    expect(await p.state('t2')).toMatchObject({ st: 'new', later: true, absent: 'src/new.test.ts' });
    expect(await p.allow('npm run lint {файлы}', 't3')).toMatchObject({ error: 'absent', what: 'src/new.test.ts' });
    // The file is not all that is wrong here.
    expect(await p.allow('npm test {файлы}', 't3')).toMatchObject({ error: 'other' });
    expect(await p.state('t3')).not.toHaveProperty('absent');
  });

  // It may be no file at all: a test runner takes a part of a name there.
  it.each(['order', 'unit', 'src/order'])(
    'does not stand in the way of approving the command as it is: %s',
    async (word) => {
      const p = start({ t1: `${TEST} test/a.test.ts`, t2: `${TEST} ${word}` });
      await p.ok(`${TEST} {файлы}`);
      const s = await p.state('t2');
      expect(s).toMatchObject({ st: 'new', later: true, absent: word, pattern: `${TEST} ${word}` });
      const w = form();
      await w.show(s, { ...s, st: 'ok' });
      expect(w.text()).toContain(`файла ${word} ещё нет`);
      expect(w.box.innerHTML).toContain('data-act="chkOk"');
      await w.f.click('chkOk');
      const [, , sent] = w.calls.find((c) => c[0] === 'checkAllow')!;
      expect(await p.handle('checkAllow', 't2', sent)).toMatchObject({ st: 'ok', pattern: `${TEST} ${word}` });
    },
  );

  it.each(['src/a.js', './src/a.js', 'src/[id]/a.js', '"src/(shop)/два слова.js"', 'Makefile'])(
    'takes for a file of the project: %s',
    async (word) => {
      const p = start({ t1: 'npm test a.js', t2: `npm test ${word}` });
      p.put(word.replaceAll('"', ''));
      await p.ok('npm test {файлы}');
      expect((await p.state('t2')).st).toBe('ok');
    },
  );

  it.each(['-a', '--all', 'a,--all', 'a,,b', ',a', 'a/b', '"a b"', 'a b', '.', '*', 'a=b'])(
    'does not take for a name: %s',
    async (word) => {
      const p = start({ t1: 'cargo test one', t2: `cargo test ${word}` });
      await p.ok('cargo test {имена}');
      expect((await p.state('t2')).st).toBe('new');
    },
  );

  it('takes only the number of the card itself', async () => {
    const p = start({ t1: 'node run.js t1', t2: 'node run.js t1' });
    await p.ok('node run.js {карточка}');
    expect((await p.state('t2')).st).toBe('new');
  });

  it.each([
    ['instead of the program', '{имена} test a.js', 'program'],
    ['nobody knows', 'npm test {anything}', 'place'],
    ['in a part of a word', 'npm test x{файлы}', 'place'],
    ['of files twice', 'npm {файлы} {файлы}', 'place'],
    ['in another command', 'npm run {файлы}', 'other'],
    ['beside a sign of the shell', 'npm test {файлы} & del', 'sign'],
  ])('is not approved with a place %s', async (_what, pattern, error) => {
    const p = start({ t1: 'npm test a.js' });
    expect(await p.allow(pattern)).toMatchObject({ error });
    expect((await p.state()).st).toBe('new');
  });

  it('is not approved empty', async () => {
    const p = start({ t1: 'npm test a.js' });
    expect(await p.allow('  ')).toMatchObject({ error: 'empty' });
    expect((await p.state()).st).toBe('new');
  });

  it.each([
    ['{файлы}', '{имена}', '{карточка}'],
    ['{файли}', '{імена}', '{картка}'],
    ['{files}', '{names}', '{card}'],
    ['{Dateien}', '{Namen}', '{Karte}'],
  ])('has its places in the language of the person: %s %s %s', async (files, names, card) => {
    const p = start({ t1: 'npm t a.js one t1', t2: 'npm t b.js c.js two t2' });
    await p.ok(`npm t ${files} ${names} ${card}`);
    expect(await p.state('t2')).toMatchObject({ st: 'ok', pattern: 'npm t {файлы} {имена} {карточка}' });
  });

  it.each([
    [`${TEST} test/a.test.ts test/b.test.ts`, `${TEST} {файлы}`],
    [`${TEST} test/new.test.ts`, `${TEST} test/new.test.ts`],
    [`${TEST} --config b.js test/a.test.ts`, `${TEST} --config b.js {файлы}`],
    ['node gate/run.js --agent t1 --only a,b', 'node gate/run.js --agent {карточка} --only {имена}'],
    ['node a.js b.js', 'node a.js {файлы}'],
    ['python -m pytest a.js', 'python -m pytest {файлы}'],
    ['python -m pytest -k cart a.js', 'python -m pytest -k {имена} {файлы}'],
    ['node --test a.js', 'node --test {файлы}'],
    ['npm run test -- a.js', 'npm run test -- {файлы}'],
    ['bun test a.js', 'bun test {файлы}'],
    ['npx eslint a.js b.js', 'npx eslint {файлы}'],
    ['./node_modules/.bin/eslint.cmd a.js', './node_modules/.bin/eslint.cmd {файлы}'],
    ['npm run test:unit a.js', 'npm run test:unit {файлы}'],
    ['vitest run a.js -t cart', 'vitest run {файлы} -t {имена}'],
    ['bash ./a.js b.js', 'bash ./a.js {файлы}'],
    // The first word is a file of the project, but what it does with the next one is not known.
    ['./a.js b.js', './a.js b.js'],
    ['go test ./a.js -run Cart', 'go test {файлы} -run {имена}'],
    ['cargo test cart', 'cargo test {имена}'],
    ['npm test', 'npm test'],
    [
      'node node_modules/vitest/vitest.mjs run a.js --only cart',
      'node node_modules/vitest/vitest.mjs run {файлы} --only {имена}',
    ],
    ['node node_modules/@playwright/test/cli.js test a.js', 'node node_modules/@playwright/test/cli.js test {файлы}'],
  ])('is offered for %s', async (line, pattern) => {
    const p = start({ t1: line });
    expect((await p.state()).pattern).toBe(pattern);
    await p.ok(pattern);
  });

  // The files of both are there: they may have come with the board.
  it.each([
    ['node a.js', 'node b.js'],
    ['node --import ./a.js c.js', 'node --import ./b.js c.js'],
    ['node --import ./a.js c.js', 'node --import ./a.js b.js'],
    ['node --test --import ./a.js c.js', 'node --test --import ./b.js c.js'],
    ['bash -e a.js', 'bash -e b.js'],
    ['python3.12 a.js', 'python3.12 b.js'],
    ['cmd /c a.js', 'cmd /c b.js'],
    ['./tools/node.exe a.js', './tools/node.exe b.js'],
    ['bun run a.js', 'bun run b.js'],
    ['deno run a.js', 'deno run b.js'],
    ['uv run a.js', 'uv run b.js'],
    ['go run ./a.js', 'go run ./b.js'],
    ['go run ./a.js b.js', 'go run ./a.js c.js'],
    ['make -f a.js', 'make -f b.js'],
    ['npm run a.js', 'npm run b.js'],
    ['npx ./a.js', 'npx ./b.js'],
    ['pnpm exec ./a.js', 'pnpm exec ./b.js'],
    ['docker run test/a.test.ts', 'docker run test/b.test.ts'],
    ['npm --prefix ./a.js test', 'npm --prefix ./b.js test'],
    ['npm i -g one', 'npm i -g two'],
    ['docker run -t one', 'docker run -t two'],
    ['npm i jest -g one', 'npm i jest -g two'],
    ['npm run t1', 'npm run t2'],
    // Programs nobody has listed: what they do with a file is not known.
    ['electron a.js', 'electron b.js'],
    ['npx vite-node a.js', 'npx vite-node b.js'],
    ['pnpm exec electron a.js', 'pnpm exec electron b.js'],
    ['node18 a.js', 'node18 b.js'],
    ['foo --only one', 'foo --only two'],
    ['foo --grep one a.js', 'foo --grep two a.js'],
    // The same programs by their file in the project.
    ['node node_modules/tsx/dist/cli.mjs a.js', 'node node_modules/tsx/dist/cli.mjs b.js'],
    ['node ./node_modules/electron/cli.js a.js', 'node ./node_modules/electron/cli.js b.js'],
    ['nodemon a.js', 'nodemon b.js'],
    ['time ./a.js', 'time ./b.js'],
    ['source a.js', 'source b.js'],
    ['poetry run ./a.js', 'poetry run ./b.js'],
    ['poetry run electron a.js', 'poetry run electron b.js'],
    ['coverage run a.js', 'coverage run b.js'],
    ['python -m pdb a.js', 'python -m pdb b.js'],
    ['concurrently a.js b.js', 'concurrently a.js c.js'],
    // The same with the program in the folder of the project.
    ['./tools/lua.exe a.js', './tools/lua.exe b.js'],
    ['pnpm exec ./tools/lua.exe a.js', 'pnpm exec ./tools/lua.exe b.js'],
    ['uv run ./tools/lua.exe a.js', 'uv run ./tools/lua.exe b.js'],
    ['powershell ./tools/lua.exe a.js', 'powershell ./tools/lua.exe b.js'],
    ['make test a.js', 'make test b.js'],
    ['npm i jest ./a.js', 'npm i jest ./b.js'],
    ['npm test node a.js', 'npm test node b.js'],
    // The number of a card after a key that says what is run or from where: a folder or a module may have this name too.
    ['npm --prefix t1 test', 'npm --prefix t2 test'],
    ['npm test -C t1', 'npm test -C t2'],
    ['node --import t1 c.js', 'node --import t2 c.js'],
    ['node -r t1 c.js', 'node -r t2 c.js'],
    ['node --test -r t1 c.js', 'node --test -r t2 c.js'],
    ['make -C t1 test', 'make -C t2 test'],
    ['pnpm --dir t1 test', 'pnpm --dir t2 test'],
    ['npx -p t1 eslint .', 'npx -p t2 eslint .'],
    ['npx eslint --config t1 a.js', 'npx eslint --config t2 a.js'],
    ['vitest run --root t1', 'vitest run --root t2'],
    ['python -m pytest -p t1', 'python -m pytest -p t2'],
    ['docker run -v t1 img', 'docker run -v t2 img'],
  ])('that is offered for "%s" does not let through "%s"', async (one, two) => {
    const p = start({ t1: one, t2: two });
    await p.ok((await p.state()).pattern);
    expect((await p.state('t2')).st).toBe('new');
  });

  it('is not taken when the project has five hundred', async () => {
    const p = start({ t1: 'npm test', t2: 'npm run lint' });
    await p.ok('npm test');
    const store = p.store();
    const kept = JSON.parse(fs.readFileSync(store, 'utf8'));
    for (let i = 1; i < 500; i++) kept.allow.push({ pattern: `npm run n${i}`, at: '' });
    fs.writeFileSync(store, JSON.stringify(kept));
    expect(await p.allow('npm run lint', 't2')).toMatchObject({ error: 'many' });
    expect((await p.state('t2')).st).toBe('new');
    // One that is there already may be approved again.
    await p.ok('npm test');
  });
});

describe('a sign of the shell', () => {
  const SIGNS = ['&', '&&', '|', ';', '<', '>', '%', '^', '`', '$(', '$', '\t', '\u0001'];
  const UNSEEN = ['\u00a0', '\u200b', '\u202e', '\u2028'];
  it.each([...SIGNS, ...UNSEEN])('stops the command: %j', async (sign) => {
    const line = `npm test ${sign} a.js`;
    const p = start({ t1: 'npm test a.js', t2: line, t3: `npm test "a${sign}b.js"` });
    await p.ok('npm test {файлы}');
    for (const id of ['t2', 't3']) expect(await p.state(id)).toMatchObject({ st: 'bad', why: 'sign' });
    expect(await p.allow(line, 't2')).toMatchObject({ error: 'sign' });
    expect((await p.state('t2')).st).toBe('bad');
  });

  it('is not the only thing that stops it: a place in the command, a quote left open, a line without end', async () => {
    const p = start({ t1: 'npm test {файлы}', t2: 'npm "test', t3: `npm ${'a'.repeat(3000)}`, t4: 'npm "a \\"b"' });
    const why = [];
    for (const id of ['t1', 't2', 't3', 't4']) why.push((await p.state(id)).why);
    expect(why).toEqual(['place', 'quote', 'long', 'quote']);
  });
});

describe('the line of a card at the launch of its agent', { timeout: 60000 }, () => {
  const WAYS: [string, (p: ReturnType<typeof start>) => Promise<any>][] = [
    ['by itself', (p) => p.handle('run', 't1')],
    ['with others in one tab', (p) => p.handle('runOne', ['t1', 't2'], 'f1')],
    ['on credits', (p) => p.handle('creditsSend', 't1')],
  ];
  it.each(WAYS)('is what may go: %s', async (_way, launch) => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' });
    await p.ok('npm test {файлы}');
    expect((await launch(p)).error).toBeUndefined();
    expect((await p.state()).st).toBe('ok');
    // Within the approved pattern: the line alone tells.
    p.write('t1', 'npm test c.js', 'в работе');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
    p.write('t1', 'npm test a.js', 'в работе');
    expect((await p.state()).st).toBe('ok');
  });

  it('is kept for a card the main session makes without a tab', async () => {
    const p = start({ t1: 'npm test a.js' }, { solo: true });
    await p.ok('npm test {файлы}');
    p.write('t1', 'npm test a.js', 'в работе');
    await p.kept('t1');
    p.write('t1', 'npm test c.js', 'в работе');
    expect((await p.state()).st).toBe('changed');
  });

  it('is the one of the queue when the main session closes the card before anyone sees it in work', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' }, { solo: true });
    await p.ok('npm test {файлы}');
    // The line of t2 is kept by the look that has seen t1 in the queue.
    p.write('t2', 'npm test b.js', 'в работе');
    await p.kept('t2');
    p.write('t1', 'npm test c.js', 'готово');
    await p.kept('t1');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
  });

  it('is the one of the queue when the main session changes it as it takes the card', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' }, { solo: true });
    await p.ok('npm test {файлы}');
    p.write('t2', 'npm test b.js', 'в работе');
    await p.kept('t2');
    p.write('t1', 'npm test c.js', 'в работе');
    await p.kept('t1');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
  });

  it('is the one of the closed card when nobody has seen it before', async () => {
    const p = start({ t2: 'npm test b.js' }, { solo: true });
    await p.ok('npm test {файлы}', 't2');
    // The project has been looked at: a card that was done before that waits for the person.
    p.write('t2', 'npm test b.js', 'в работе');
    await p.kept('t2');
    p.write('t1', 'npm test a.js', 'готово');
    await p.kept('t1');
    p.write('t1', 'npm test c.js', 'готово');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js' });
  });

  it('is not replaced by the next launch: the agent would have changed it with nobody asked', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    await p.launch();
    p.write('t1', 'npm test c.js');
    expect((await p.handle('creditsSend', 't1')).error).toBeUndefined();
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js' });
  });

  it('is replaced by the person', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    await p.launch();
    p.write('t1', 'npm test c.js', 'в работе');
    expect((await p.state()).pattern).toBe('npm test {файлы}');
    await p.ok('npm test {файлы}');
    p.write('t1', 'npm test a.js', 'в работе');
    expect((await p.state()).st).toBe('changed');
  });

  it('is asked about once more when the board is made anew and another card has its number', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' });
    await p.ok('npm test {файлы}');
    await p.launch();
    p.write('t2', 'npm test b.js', 'в очереди', LATER);
    p.write('t1', 'npm test c.js', 'в очереди', LATER);
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
    // One consent is enough: from now on this is the command of the number.
    await p.ok('npm test {файлы}');
    expect((await p.handle('creditsSend', 't1')).error).toBeUndefined();
    expect((await p.state()).st).toBe('ok');
    p.write('t1', 'npm test b.js', 'в работе', LATER);
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test c.js' });
  });

  it('is asked about so on a board the main session makes by itself', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' }, { solo: true });
    await p.ok('npm test {файлы}');
    p.write('t1', 'npm test a.js', 'в работе');
    await p.kept('t1');
    p.write('t2', 'npm test b.js', 'в очереди', LATER);
    p.write('t1', 'npm test c.js', 'в очереди', LATER);
    const seen = async () => {
      await p.handle('sync');
      return (await p.handle('board')).cards.find((c: any) => c.id === 't1').created;
    };
    await expect.poll(seen, { timeout: 30000 }).toBe(LATER);
    p.write('t1', 'npm test c.js', 'в работе', LATER);
    p.write('t2', 'npm test b.js', 'в работе', LATER);
    await p.kept('t2');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
    expect((await p.state('t2')).st, 'a new number has nothing to be compared with').toBe('ok');
  });

  it('is not forgotten when the agent writes its card anew and all the other cards are later than its launch', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    await p.launch();
    p.write('t2', 'npm test b.js', 'в очереди', LATER);
    p.write('t1', 'npm test c.js', 'в очереди', LATER);
    const changed = { st: 'changed', was: 'npm test a.js', line: 'npm test c.js' };
    expect(await p.state()).toMatchObject(changed);
    expect((await p.handle('creditsSend', 't1')).error).toBeUndefined();
    p.write('t1', 'npm test c.js', 'в работе', LATER);
    expect(await p.state(), 'after the next launch').toMatchObject(changed);
  });

  it('is the same in a file of an earlier version, which had dates beside the lines', async () => {
    const p = start({ t1: 'npm test a.js', t2: 'npm test b.js' });
    await p.ok('npm test {файлы}');
    const s = JSON.parse(fs.readFileSync(p.store(), 'utf8'));
    const old = JSON.stringify({ ...s, lines: { t1: 'npm test a.js' }, kept: { t1: '2020-01-01 09:00' } });
    fs.writeFileSync(p.store(), old);
    expect((await p.state()).st).toBe('ok');
    p.write('t1', 'npm test c.js');
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js', line: 'npm test c.js' });
    expect((await p.state('t2')).st).toBe('ok');
    expect(fs.readFileSync(p.store(), 'utf8'), 'reading changes nothing').toBe(old);
    await p.ok('npm test {файлы}');
    expect(JSON.parse(fs.readFileSync(p.store(), 'utf8')).lines).toEqual({ t1: 'npm test c.js' });
  });

  it('stays as it was when the card was not started after all', async () => {
    const p = start({ t1: 'npm test a.js', t2: undefined });
    await p.ok('npm test {файлы}');
    await p.launch();
    const lines = () => JSON.parse(fs.readFileSync(p.store(), 'utf8')).lines;
    for (const id of ['t2', 't1']) p.write(id, 'npm test c.js', 'в очереди', LATER);
    p.put('.kermach/credits');
    expect((await p.handle('creditsSend', 't1')).error).toContain('credits');
    expect(lines()).toEqual({ t1: 'npm test a.js' });
  });

  it('is not forgotten when the agent writes another date into its card', async () => {
    const p = start({ t1: 'npm test a.js', t2: undefined });
    await p.ok('npm test {файлы}');
    await p.launch();
    const changed = { st: 'changed', was: 'npm test a.js', line: 'npm test c.js' };
    p.write('t1', 'npm test c.js', 'в работе', LATER);
    expect(await p.state()).toMatchObject(changed);
    // Back in the queue it looks like a new card, but the rest of the board is as it was.
    p.write('t1', 'npm test c.js', 'в очереди', LATER);
    expect(await p.state()).toMatchObject(changed);
    expect((await p.handle('creditsSend', 't1')).error).toBeUndefined();
    p.write('t1', 'npm test c.js', 'в работе', LATER);
    expect(await p.state(), 'after the next launch').toMatchObject(changed);
  });

  it('is not forgotten on a board of one card: nothing there tells a new card from an old one', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    await p.launch();
    p.write('t1', 'npm test c.js', 'в очереди', LATER);
    expect(await p.state()).toMatchObject({ st: 'changed', was: 'npm test a.js' });
  });

  it('tells of a command written or erased by the agent', async () => {
    const p = start({ t1: undefined, t2: 'npm test' });
    await p.ok('npm test', 't2');
    await p.launch('t1');
    await p.launch('t2');
    p.write('t1', 'npm test', 'в работе');
    p.write('t2', undefined, 'в работе');
    expect(await p.state('t1')).toMatchObject({ st: 'changed', was: '', line: 'npm test' });
    expect(await p.state('t2')).toMatchObject({ st: 'changed', was: 'npm test', line: '' });
    expect(await p.handle('checkAllow', 't2', { line: '', pattern: '' })).toMatchObject({ st: 'none' });
  });

  it('is not kept when no tab was opened', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    p.noTab(true);
    expect((await p.handle('run', 't1')).error).toBe('no tab');
    expect((await p.handle('runOne', ['t1'], 'f1')).error).toBe('no tab');
    p.write('t1', 'npm test b.js');
    expect((await p.state()).st).toBe('ok');
  });

  it('is not kept when the job on credits was not made', async () => {
    const p = start({ t1: 'npm test a.js' });
    await p.ok('npm test {файлы}');
    p.put('.kermach/credits');
    expect((await p.handle('creditsSend', 't1')).error).toContain('credits');
    p.write('t1', 'npm test b.js');
    expect((await p.state()).st).toBe('ok');
  });
});

describe('approvals that cannot be read', () => {
  it('approve nothing, are not written over, and hold only the cards with a command', async () => {
    const p = start({ t1: 'npm test', t2: undefined });
    await p.ok('npm test');
    const store = p.store();
    const name = path.basename(store);
    fs.writeFileSync(store, '{ "allow": [');
    expect((await p.state()).st).toBe('broken');
    const r = await p.handle('checkAllow', 't1', { line: 'npm test', pattern: 'npm test' });
    expect(r).toMatchObject({ error: 'broken' });
    expect((await p.handle('run', 't1')).error).toContain(name);
    expect((await p.handle('runOne', ['t1'], 'f1')).error).toContain(name);
    expect((await p.handle('creditsSend', 't1')).error).toContain(name);
    expect(p.tabs()).toBe(0);
    await p.launch('t2');
    expect(fs.readFileSync(store, 'utf8')).toBe('{ "allow": [');
  });
});

describe('a card without a command', () => {
  it('is as it was: nothing to ask, the file is not touched', async () => {
    const p = start({ t1: undefined, t2: '' });
    const before = fs.readFileSync(p.file('t1'), 'utf8');
    for (const id of ['t1', 't2']) expect(await p.state(id)).toMatchObject({ st: 'none', line: '' });
    expect(fs.readFileSync(p.file('t1'), 'utf8')).toBe(before);
    await p.launch();
    expect((await p.state()).st).toBe('none');
  });
});

const NEW = { st: 'new', line: 'npm test <a.js', folder: '/work/shop', pattern: 'npm test {файлы}' };
const form = () => {
  const page: any = { I18n };
  if (fs.existsSync(FORM)) vm.runInNewContext(fs.readFileSync(FORM, 'utf8'), { window: page });
  expect(page.kermachCheckForm).toBeTypeOf('function');
  const field = { value: '' };
  let html = '';
  const box = {
    hidden: true,
    get innerHTML() {
      return html;
    },
    set innerHTML(v: string) {
      html = v;
      field.value = /value="([^"]*)"/.exec(v)?.[1] ?? '';
    },
    querySelector: () => field,
  };
  const calls: any[][] = [];
  let state: any = {};
  let answer: any = null;
  const f = page.kermachCheckForm({
    esc: (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    api: async (...a: any[]) => {
      calls.push(a);
      return a[0] === 'checkState' ? state : answer;
    },
    card: () => 't1',
    box: () => box,
  });
  return {
    f,
    box,
    field,
    calls,
    text: () => html.replace(/<[^>]*>/g, ' '),
    show: async (s: any, a: any = null) => {
      state = s;
      answer = a;
      await f.refresh();
    },
  };
};

describe('the row of the check of the whole project on the board', () => {
  const row = (s: any) => {
    const page: any = { I18n };
    vm.runInNewContext(fs.readFileSync(FORM, 'utf8'), { window: page });
    return page.kermachCheckForm.phase({ esc: (x: unknown) => String(x) }).row(s, 'f3');
  };
  it('a check that waits for the person has its button in the row, with the phase it is for', () => {
    expect(row({ st: 'press' })).toMatch(/<button[^>]* data-phcheck="f3">/);
  });
  it('no other state has the button, and a passed check has no row', () => {
    for (const st of ['due', 'ask', 'failed', 'timeout', 'load', 'blind', 'start']) {
      expect(row({ st })).toContain('class="wnote"');
      expect(row({ st })).not.toContain('<button');
    }
    expect(row({ st: 'passed' })).toBe('');
  });
});

describe('the form of the card', () => {
  it('shows the command whole, the folder and what the command does', async () => {
    const w = form();
    await w.show(NEW);
    expect(w.box.hidden).toBe(false);
    for (const t of ['npm test &lt;a.js', '/work/shop', 'Команда выполнит код этого проекта'])
      expect(w.text()).toContain(t);
    expect(w.field.value).toBe('npm test {файлы}');
  });

  it('asks to delete the file of the approvals when it is damaged, but not when another program holds it', async () => {
    const w = form();
    const broken = { st: 'broken', line: 'npm test', folder: '/work/shop', pattern: '', what: 'list.json' };
    await w.show(broken);
    expect(w.text()).toContain('Удалите его');
    await w.show({ ...broken, held: true });
    expect(w.text()).toContain('занят другой программой');
    expect(w.text()).not.toContain('Удалите');
  });

  it('sends the command it has shown and the pattern of the person', async () => {
    const w = form();
    await w.show(NEW, { error: 'moved' });
    w.field.value = 'npm test {имена}';
    await w.f.click('chkOk');
    expect(w.calls).toContainEqual(['checkAllow', 't1', { line: NEW.line, pattern: 'npm test {имена}' }]);
    expect(w.text()).toContain('Команда уже другая');
  });

  it('a command corrected before any launch is not taken for one an agent was started with', () => {
    const project = path.join(temp(), 'shop');
    const data = path.join(temp(), 'data');
    const { keeps, remember, rewritten } = require('../../plugins/roadmap/check-allow.js');
    rewritten(data, project, { id: 't1', check_run: 'node b.js' });
    expect(keeps(data, project, 't1')).toBe(false);
    remember(data, project, [{ id: 't1', check_run: '' }]);
    rewritten(data, project, { id: 't1', check_run: 'node b.js' });
    expect(keeps(data, project, 't1')).toBe(true);
  });

  it('keeps what the person types while the board is read again', async () => {
    const w = form();
    await w.show(NEW);
    w.field.value = 'npm test {имена}';
    await w.f.refresh();
    expect(w.field.value).toBe('npm test {имена}');
  });

  it('says that the file is not there yet, when only it is missing', async () => {
    const w = form();
    await w.show(NEW, { error: 'absent', what: 'src/new.test.ts' });
    await w.f.click('chkOk');
    expect(w.text()).toContain('Файла src/new.test.ts ещё нет');
    expect(w.text()).not.toContain('Образец не подходит');
  });

  it('names the file an approved pattern waits for, and the command may be approved without it', async () => {
    const w = form();
    await w.show({ ...NEW, later: true, absent: 'src/new.test.ts' });
    expect(w.text()).toContain('файла src/new.test.ts ещё нет');
    expect(w.text(), 'nobody has approved this one').not.toContain('Команда утверждена');
    expect(w.box.innerHTML).toMatch(/<input[^]*data-act="chkOk"/);
    // The same after a check that found no file.
    await w.show({
      ...NEW,
      later: true,
      absent: 'src/new.test.ts',
      result: { st: 'failed', why: 'noFile', at: 'then' },
    });
    expect(w.box.innerHTML).toMatch(/<input[^]*data-act="chkOk"/);
    // A command the agent has changed needs the consent, whatever files are there.
    await w.show({ ...NEW, st: 'changed', was: 'npm run old', later: true, absent: 'src/new.test.ts' });
    expect(w.text()).toContain('Команда не та, что была раньше под этим номером');
    expect(w.box.innerHTML).toContain('data-act="chkOk"');
  });

  it('does not dress the row of the board check, which has the class "chk" too', () => {
    const page: any = { I18n };
    vm.runInNewContext(fs.readFileSync(FORM, 'utf8'), { window: page });
    const src = fs.readFileSync(path.join(PLUGINS, 'roadmap', 'window.js'), 'utf8');
    const row = /<div class="wave cut chk"[\s\S]*?<\/div><\/div>/.exec(src)![0];
    const inside = [...row.matchAll(/class="([^"]+)"/g)].slice(1).flatMap((m) => m[1]!.split(' '));
    expect(inside).toContain('warn');
    const dressed = page.kermachCheckForm.css
      .split('\n')
      .map((l: string) => /\.chk ([^{]+)\{/.exec(l)?.[1]?.trim() ?? '');
    for (const c of inside) expect(dressed).not.toContain(`.${c}`);
  });

  it('shows both lines of a changed command, and is not there without one', async () => {
    const w = form();
    await w.show({ ...NEW, st: 'changed', was: 'npm run old' });
    for (const t of ['npm run old', 'npm test &lt;a.js']) expect(w.text()).toContain(t);
    await w.show({ st: 'none', line: '', folder: '/work/shop' });
    expect(w.box.hidden).toBe(true);
  });

  // An agent may have changed it, or the board was made anew and the number is of another card: nobody knows which.
  it('says of a changed command that it is not the one the number had before, and blames no agent', async () => {
    const rule = require('../../plugins/roadmap/check-close.js');
    const w = form();
    for (const line of ['npm test', '']) {
      await w.show({ ...NEW, st: 'changed', was: 'npm run old', line });
      expect(w.text()).toContain('аньше под этим номером');
      expect(w.text()).not.toContain('агента');
    }
    const byLang = {
      ru: 'раньше под этим номером',
      uk: 'під цим номером',
      en: 'under this number',
      de: 'unter dieser Nummer',
    };
    for (const [lang, words] of Object.entries(byLang)) {
      const texts = ['changed', 'gone'].map((k) => rule.say(k, lang, { was: 'x', line: 'y' }));
      if (lang !== 'ru') {
        const dict = JSON.parse(fs.readFileSync(path.join(PLUGINS, 'translate', `${lang}.json`), 'utf8'));
        texts.push(dict['roadmap.chk.st.changed'], dict['roadmap.chk.st.erased']);
      }
      for (const t of texts) {
        expect(t).toContain(words);
        expect(t).not.toMatch(/агент|agent/i);
      }
    }
  });
});

describe('the form of a command that is never run', () => {
  it.each([
    ['as it came', { st: 'bad' }],
    ['as the agent has changed it', { st: 'changed', was: 'npm test' }],
  ])('has nothing to approve it with: %s', async (_what, s) => {
    const w = form();
    await w.show({ line: 'npm test & del', folder: '/work/shop', pattern: '', why: 'sign', what: '&', ...s });
    expect(w.text()).toContain('Знак &amp; в команде запрещён');
    expect(w.text(), 'it does not ask for a consent that nobody can give').not.toContain('согласия');
    if (s.was) expect(w.text()).toContain('Было');
    expect(w.box.innerHTML).not.toMatch(/<button|<input/);
  });
});

describe('the window of the card', () => {
  // The window part needs a page, so what it does with the form is taken out of it.
  const src = fs.readFileSync(path.join(PLUGINS, 'roadmap', 'window.js'), 'utf8');
  const cut = (what: RegExp) => {
    const found = what.exec(src);
    expect(found, String(what)).not.toBeNull();
    return found![1]!;
  };

  it('has the box, gives it to the form and passes the buttons of the form on', async () => {
    const page: any = { I18n };
    vm.runInNewContext(fs.readFileSync(FORM, 'utf8'), { window: page });
    const calls: any[][] = [];
    const heard: Record<string, (ev: any) => void> = {};
    const box = { hidden: true, innerHTML: '', querySelector: () => null };
    let html = '';
    const names = {
      w: page,
      esc: String,
      T,
      RM_TEXT: [],
      RM_CLOSE: [],
      RM_HUMAN: {},
      RM_CHECK: '',
      stopped: false,
      cur: { id: 't1' },
      // The same start makes the form of the passport, which is closed here.
      ps: null,
      passEl: { querySelector: () => null },
      open: false,
      paintPhase: () => {},
      style: { textContent: '' },
      host: { log: () => {} },
      setTimeout: (go: () => void) => go(),
      api: async (...a: any[]) => {
        calls.push(a);
        return { st: a[0] === 'checkForget' ? 'new' : 'ok', line: 'npm test', folder: '/shop', pattern: 'npm test' };
      },
      cardEl: {
        querySelector: (what: string) => (what === '.chk' && /class="[^"]*\bchk\b/.test(html) ? box : null),
        addEventListener: (type: string, go: (ev: any) => void) => (heard[type] = go),
      },
    };
    html = vm.runInNewContext(`(${cut(/\n  const cardHtml = (\(\) => \{\n[\s\S]*?\n  \});\n/)})()`, { ...names });
    expect(html).toMatch(/class="[^"]*\bchk\b/);
    const wiring = cut(/\n(  let ckf = null;\n[\s\S]*?)\n  const draw = /);
    const click = cut(/\n(  cardEl\.addEventListener\('click', [\s\S]*?\n  \}\);)\n/);
    vm.runInNewContext(`${wiring}\n${click}`, names);
    await expect.poll(() => box.hidden).toBe(false);
    const act = /data-act="(chk\w+)"/.exec(box.innerHTML)![1];
    const button = { dataset: { act } };
    heard.click!({ target: { closest: (what: string) => (what === '[data-act]' ? button : null) } });
    expect(calls.at(-1)).toEqual(['checkForget', 't1']);
  });

  it.each(['openCard', 'refreshCard'])('asks for the command again: %s', (name) => {
    const body = src.split(`\n  const ${name} = (`)[1]!.split('\n  };\n')[0];
    expect(body).toContain('ckf.refresh()');
  });
});
