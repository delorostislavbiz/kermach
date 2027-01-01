// `kermach roadmap` from a copy of the project (dist/bin/kermach.cjs): with KERMACH_BOARD, which the core gives the tab
// of a card, the board is the one of the project. A card closed in the copy is done in the project, its proof is there
// too, and the board file of the copy is not touched. Without KERMACH_BOARD and outside of a copy all is as before.
// The repositories are temporary and real. The build is made before the tests (`pnpm run build`).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');
const board = require('../../plugins/roadmap/board.js');
const proofs = require('../../plugins/roadmap/copy-proofs.js');
const CLI = path.join(import.meta.dirname, '..', '..', 'dist', 'bin', 'kermach.cjs');

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-roadmap-copy-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }));
fs.writeFileSync(
  path.join(work, 'gitconfig'),
  '[user]\n\tname = t\n\temail = t@t\n[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n',
);
process.env.GIT_CONFIG_GLOBAL = path.join(work, 'gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';
// The person's answers about the folders are read here, not on this computer.
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = path.join(work, 'data');
// A UTF-8 locale, as on Linux, macOS and the runners of GitHub: git converts the messages by it even with --encoding=none.
process.env.LC_ALL = 'en_US.UTF-8';
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
worktree.useText((_key, text) => text);

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', windowsHide: true });
const put = (dir: string, name: string, text = `${name}\n`) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
  return path.join(dir, name);
};
const read = (dir: string, name: string) => {
  try {
    return fs.readFileSync(path.join(dir, name), 'utf8');
  } catch {
    return null;
  }
};
const CARD = '.kermach/roadmap/t1.md';
const PROOF = '.kermach/proofs/t1/out.txt';
/** What the agent leaves for close: the proof and the list of what it shows. */
function prove(dir: string, text = `${PROOF}\n`, name = PROOF) {
  put(dir, '.kermach/proofs/t1/checklist.md', `- сделано — ${name}\n`);
  return put(dir, name, text);
}
const boardOf = (project: string) => path.join(project, '.kermach', 'roadmap');

let count = 0;
/** A project with a card t1. The board is under git, or ignored, or its card is not committed yet. */
function newProject(how: 'under git' | 'ignored' | 'not committed' = 'under git'): string {
  const dir = path.join(work, `p${++count}`);
  put(dir, 'src/a.js', 'module.exports = 0;\n');
  put(dir, 'spikes/old.txt');
  if (how === 'ignored') put(dir, '.gitignore', '.kermach/\n');
  put(dir, '.kermach/roadmap/passport.md', '# Паспорт проекта\n\n## Зачем\n\nПроба.\n');
  put(dir, '.kermach/proofs/t1/before.txt');
  git(dir, 'init', '-q');
  trustFolders(process.env.KERMACH_DATA, dir);
  const card = () => board.create(dir, 'card', { title: 'Первая', what: 'Сделать.', files: '`src/a.js`' });
  if (how !== 'not committed') card();
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  if (how === 'not committed') card();
  return dir;
}
async function newCopy(project: string, opt: { name?: string; fromHead?: boolean } = {}) {
  const r = await worktree.create(project, { name: 't1', ...opt });
  if ('error' in r) throw new Error(String(r.error));
  return { ...r, name: opt.name || 't1' };
}

/** The environment of a tab: its own pipe and data folder, nothing of the tab that runs the tests. */
function env(more: Record<string, string>): NodeJS.ProcessEnv {
  const e = guard.scrub(process.env);
  for (const k of Object.keys(e)) if (/^(KERMACH|TERMINALUS)_/.test(k)) delete e[k];
  delete e.ELECTRON_RUN_AS_NODE;
  return guard.childOptions({
    ...e,
    KERMACH_PIPE: guard.mintPipe('test'),
    KERMACH_DATA: path.join(work, 'data'),
    APPDATA: path.join(work, 'appdata'),
    ...more,
  });
}
type Env = Record<string, string>;
const kermach = (cwd: string, vars: Env, ...args: string[]) => command(cwd, vars, 'roadmap', ...args);
function command(cwd: string, vars: Env, ...args: string[]) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env: env(vars),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const tab = (project: string): Env => ({ KERMACH_CARD: 't1', KERMACH_BOARD: boardOf(project) });
const close = (cwd: string, vars: Env, proof = PROOF, done = 'Сделал.') =>
  kermach(cwd, vars, 'close', 't1', '--done', done, '--proof', proof, '--tested', 'настоящая');
const card = (dir: string) => board.oneCard(dir, 't1');

describe('a card closed from a copy', { timeout: 120000 }, () => {
  for (const how of ['under git', 'ignored', 'not committed'] as const)
    it(`is done in the project, with its proof: the board is ${how}`, async () => {
      const project = newProject(how);
      const copy = await newCopy(project, { fromHead: true });
      const before = read(copy.path, CARD);
      const file = prove(copy.path, 'all passed\n');
      const when = new Date(Date.now() + 60000);
      fs.utimesSync(file, when, when);
      const r = close(copy.path, tab(project));
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(card(project)).toMatchObject({ status: 'готово' });
      expect(card(project).fields.proof).toBe(PROOF);
      expect(read(project, PROOF)).toBe('all passed\n');
      // The time of the proof is the time of the work, not of the copying.
      expect(Math.abs(fs.statSync(path.join(project, PROOF)).mtimeMs - when.getTime())).toBeLessThan(2000);
      // The board of the copy is not written, and none is made there.
      expect(read(copy.path, CARD)).toBe(before);
    });

  for (const fromHead of [true, false])
    it(`the merge after it goes through: a copy ${fromHead ? 'from the last commit' : 'with the edits of the person'}`, async () => {
      const project = newProject();
      board.update(project, 't1', { status: 'в работе' });
      const copy = await newCopy(project, { fromHead });
      put(copy.path, 'src/a.js', 'module.exports = 1;\n');
      prove(copy.path);
      expect(close(copy.path, tab(project)).code).toBe(0);
      expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
      const merged = await worktree.mergeCopy(project, copy);
      expect(merged).not.toHaveProperty('error');
      expect(merged).toHaveProperty('commit');
      expect(read(project, 'src/a.js')).toBe('module.exports = 1;\n');
      expect(card(project)).toMatchObject({ status: 'готово' });
      expect(read(project, PROOF)).toBe(`${PROOF}\n`);
      // The proofs that stayed in the copy do not hold it, and those of the project outlive it.
      expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
      expect(fs.existsSync(copy.path)).toBe(false);
      expect(read(project, PROOF)).toBe(`${PROOF}\n`);
    });

  const LIST = '.kermach/proofs/t1/checklist.md';
  /** The agent edits the code and writes the list with the full path of the proof. */
  function proveFully(copy: string, n: number) {
    put(copy, 'src/a.js', `module.exports = ${n};\n`);
    put(copy, PROOF, `run ${n}\n`);
    put(copy, LIST, `- run ${n} — ${path.join(copy, PROOF)}\n`);
  }
  const merges = async (project: string, copy: Awaited<ReturnType<typeof newCopy>>) => {
    const r = await worktree.mergeCopy(project, copy);
    expect(r).not.toHaveProperty('error');
    expect(r).toHaveProperty('commit');
  };

  for (const fromHead of [true, false])
    for (const first of ['close', 'the commit of the copy'] as const)
      it(`the merge goes through with full paths in the list: ${first} first, ${fromHead ? 'from the last commit' : 'with the edits of the person'}`, async () => {
        const project = newProject();
        board.update(project, 't1', { status: 'в работе' });
        const copy = await newCopy(project, { fromHead });
        proveFully(copy.path, 1);
        if (first === 'close') expect(close(copy.path, tab(project)).err).toBe('');
        expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
        if (first !== 'close') expect(close(copy.path, tab(project)).err).toBe('');
        await merges(project, copy);
        expect(read(project, 'src/a.js')).toBe('module.exports = 1;\n');
        // The merge does not bring the paths into the copy back, neither to the folder nor to the history.
        expect(read(project, LIST)).toBe(`- run 1 — ${PROOF}\n`);
        expect(git(project, 'show', `HEAD:${LIST}`)).toBe(`- run 1 — ${PROOF}\n`);
        expect(git(project, 'status', '--porcelain', '--', LIST)).toBe('');
      });

  it('the merge goes through when the person has committed the closed card, and after a second round too', async () => {
    const project = newProject();
    const copy = await newCopy(project, { fromHead: true });
    for (const n of [1, 2]) {
      proveFully(copy.path, n);
      const when = new Date(Date.now() + n * 60000);
      for (const f of [PROOF, LIST]) fs.utimesSync(path.join(copy.path, f), when, when);
      if (n === 2) board.update(project, 't1', { status: 'в работе' });
      expect(close(copy.path, tab(project)).err).toBe('');
      expect(await worktree.saveCopy(copy.path, `round ${n}`)).toMatchObject({ saved: true });
      if (n === 1) {
        git(project, 'add', '-A');
        git(project, 'commit', '-qm', 'the board');
      }
      await merges(project, copy);
      expect(read(project, 'src/a.js')).toBe(`module.exports = ${n};\n`);
      expect(read(project, LIST)).toBe(`- run ${n} — ${PROOF}\n`);
      expect(git(project, 'show', `HEAD:${LIST}`)).toBe(`- run ${n} — ${PROOF}\n`);
    }
  });

  it('the merge leaves no temporary folder of the lists behind', async () => {
    const project = newProject();
    const copy = await newCopy(project, { fromHead: true });
    proveFully(copy.path, 1);
    expect(close(copy.path, tab(project)).err).toBe('');
    expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
    const spy = vi.spyOn(fs, 'mkdtempSync');
    try {
      await merges(project, copy);
      const made = spy.mock.results.map((r) => String(r.value)).filter((dir) => dir.includes('kermach-lists-'));
      expect(made.length).toBeGreaterThan(0);
      expect(made.filter((dir) => fs.existsSync(dir))).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });

  it('a list the person has changed after close still stops the merge', async () => {
    const project = newProject();
    const copy = await newCopy(project, { fromHead: true });
    proveFully(copy.path, 1);
    expect(close(copy.path, tab(project)).err).toBe('');
    expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
    put(project, LIST, `- run 1 — ${PROOF}\n- mine — ${PROOF}\n`);
    expect(await worktree.mergeCopy(project, copy)).toMatchObject({ humanDirty: [LIST] });
    expect(read(project, LIST)).toContain('- mine');
    expect(read(project, 'src/a.js')).toBe('module.exports = 0;\n');
  });

  it('the merge goes through with full paths in the list when the board is ignored', async () => {
    const project = newProject('ignored');
    const copy = await newCopy(project);
    proveFully(copy.path, 1);
    expect(close(copy.path, tab(project)).err).toBe('');
    expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
    await merges(project, copy);
    expect(read(project, 'src/a.js')).toBe('module.exports = 1;\n');
    expect(read(project, LIST)).toBe(`- run 1 — ${PROOF}\n`);
  });

  /** A project reached through a link above its folder: linked is its path through the link, real is the one git answers with. */
  function linkedProject() {
    const real = newProject();
    const link = path.join(work, `link${count}`);
    fs.symlinkSync(work, link, 'junction');
    return { real, linked: path.join(link, path.basename(real)) };
  }

  for (const written of ['through the link', 'by the real path', 'in both ways'] as const)
    it(`a project opened through a link, full paths in the list ${written}: the command merges the copy`, async () => {
      const { real, linked } = linkedProject();
      const copy = await newCopy(linked, { fromHead: true });
      const asReal = fs.realpathSync.native(copy.path);
      expect(asReal).not.toBe(copy.path);
      const at = { 'through the link': [copy.path], 'by the real path': [asReal], 'in both ways': [copy.path, asReal] };
      proveFully(copy.path, 1);
      put(copy.path, LIST, at[written].map((dir) => `- run — ${path.join(dir, PROOF)}\n`).join(''));
      expect(close(copy.path, tab(linked)).err).toBe('');
      expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
      const r = command(linked, {}, 'copy', 'merge', 't1');
      expect([r.code, r.err]).toEqual([0, '']);
      expect(read(real, 'src/a.js')).toBe('module.exports = 1;\n');
      const list = `- run — ${PROOF}\n`.repeat(at[written].length);
      expect(read(real, LIST)).toBe(list);
      expect(git(real, 'show', `HEAD:${LIST}`)).toBe(list);
    });

  it('a project opened through a link: the merge goes through when the folder of the copy is gone', async () => {
    const { real, linked } = linkedProject();
    const copy = await newCopy(linked, { fromHead: true });
    const asReal = fs.realpathSync.native(copy.path);
    proveFully(copy.path, 1);
    expect(close(copy.path, tab(linked)).err).toBe('');
    expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
    fs.rmSync(path.dirname(asReal), { recursive: true, force: true, maxRetries: 5 });
    await merges(real, { ...copy, path: asReal });
    expect(git(real, 'show', `HEAD:${LIST}`)).toBe(`- run 1 — ${PROOF}\n`);
  });

  it('a project opened through a link: a list the person has changed after close still stops the merge', async () => {
    const { real, linked } = linkedProject();
    const copy = await newCopy(linked, { fromHead: true });
    proveFully(copy.path, 1);
    expect(close(copy.path, tab(linked)).err).toBe('');
    expect(await worktree.saveCopy(copy.path, 't1')).toMatchObject({ saved: true });
    put(real, LIST, `- run 1 — ${PROOF}\n- mine — ${PROOF}\n`);
    const r = command(linked, {}, 'copy', 'merge', 't1');
    expect(r.code).toBe(4);
    expect(r.err).toContain(LIST);
    expect(read(real, LIST)).toContain('- mine');
  });

  it('a proof named by the real path when the project is opened through a link: it is brought', async () => {
    const { real, linked } = linkedProject();
    const copy = await newCopy(linked, { fromHead: true });
    const asReal = fs.realpathSync.native(copy.path);
    const file = put(asReal, 'spikes/t1/shot.txt', 'a shot\n');
    const more = put(asReal, 'spikes/t1/more.txt', 'more\n');
    put(copy.path, LIST, `- more — ${more}\n`);
    expect(close(copy.path, tab(linked), file).err).toBe('');
    expect(card(real).fields.proof).toBe('spikes/t1/shot.txt');
    expect(read(real, '.kermach/proofs/t1/spikes/t1/shot.txt')).toBe('a shot\n');
    expect(read(real, '.kermach/proofs/t1/spikes/t1/more.txt')).toBe('more\n');
  });

  it('the removal of the copy after it, when the board is ignored: the proofs of the project stay', async () => {
    const project = newProject('ignored');
    const copy = await newCopy(project);
    prove(copy.path);
    expect(close(copy.path, tab(project)).code).toBe(0);
    expect(await worktree.remove(copy.path)).toMatchObject({ removed: true });
    expect(read(project, PROOF)).toBe(`${PROOF}\n`);
    expect(card(project)).toMatchObject({ status: 'готово' });
  });

  it('also from a folder inside of the copy, and by the absolute path of the proof', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    const file = prove(copy.path);
    put(copy.path, 'src/a.js', 'one\ntwo\n');
    const code = path.join(copy.path, 'src', 'a.js');
    const r = close(path.join(copy.path, 'src'), tab(project), `вывод: ${file}`, `Правка — ${code}:2`);
    expect(r.err).toBe('');
    // The copy goes away one day: the card names the files as they are in the project.
    expect(card(project).fields.proof).toBe(`вывод: ${PROOF}`);
    expect(card(project).fields.done).toBe('Правка — src/a.js:2');
    expect(read(project, PROOF)).not.toBe(null);
  });

  it('a proof in another folder of the copy goes to the proofs of the card, the code does not', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path, 'a shot\n', 'spikes/t1/shot.txt');
    put(copy.path, 'src/a.js', 'edited\n');
    const r = close(copy.path, tab(project), 'spikes/t1/shot.txt; src/a.js; spikes/old.txt');
    expect(r.err).toBe('');
    // Close looks for a path in the folder of the proofs too, so the words of the card stay true.
    expect(read(project, '.kermach/proofs/t1/spikes/t1/shot.txt')).toBe('a shot\n');
    expect(fs.existsSync(path.join(project, '.kermach/proofs/t1/src'))).toBe(false);
    // Under git and not changed since the copy was made: the project has it.
    expect(fs.existsSync(path.join(project, '.kermach/proofs/t1/spikes/old.txt'))).toBe(false);
    expect(read(project, 'src/a.js')).toBe('module.exports = 0;\n');
  });

  it('a proof named from the folder the agent stands in: the card says where it is in the project', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    put(copy.path, 'src/run.txt', 'passed\n');
    put(copy.path, 'src/more.txt', 'more\n');
    put(copy.path, '.kermach/proofs/t1/checklist.md', '- одно — run.txt\n- другое — src/more.txt\n');
    expect(close(path.join(copy.path, 'src'), tab(project), 'run.txt').err).toBe('');
    expect(card(project).fields.proof).toBe('run.txt; .kermach/proofs/t1/src/run.txt');
    expect(read(project, '.kermach/proofs/t1/src/run.txt')).toBe('passed\n');
    // Only the list names it.
    expect(read(project, '.kermach/proofs/t1/src/more.txt')).toBe('more\n');
  });

  it('too many files among the proofs: a refusal in the language of the board, nothing is brought', async () => {
    const project = newProject('ignored');
    put(project, '.kermach/roadmap/passport.md', '---\nlang: en\n---\n# Project\n');
    const copy = await newCopy(project);
    prove(copy.path);
    for (let i = 0; i <= proofs.MAX_FILES; i++) put(copy.path, `.kermach/proofs/t1/cache/${i}`, '');
    const r = close(copy.path, tab(project));
    expect(r.code).toBe(4);
    expect(r.err).toMatch(/card not closed: the proofs of the card are 20\d\d files/);
    expect(card(project).status).not.toBe('готово');
    expect(read(project, PROOF)).toBe(null);
  });

  it('the newer of two proofs stays, and an old one of the project is not touched', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path, 'of the copy\n');
    const mine = put(copy.path, '.kermach/proofs/t1/deep/b.txt', 'of the copy\n');
    const theirs = put(project, '.kermach/proofs/t1/deep/b.txt', 'of the project, later\n');
    const old = put(project, PROOF, 'of the project, earlier\n');
    const at = (file: string, minutes: number) => {
      const when = new Date(Date.now() + minutes * 60000);
      fs.utimesSync(file, when, when);
    };
    at(old, -60);
    at(mine, 1);
    at(theirs, 60);
    fs.writeFileSync(path.join(project, '.kermach/proofs/t1/before.txt'), 'changed by the person\n');
    expect(close(copy.path, tab(project)).code).toBe(0);
    expect(read(project, PROOF)).toBe('of the copy\n');
    expect(read(project, '.kermach/proofs/t1/deep/b.txt')).toBe('of the project, later\n');
    expect(read(project, '.kermach/proofs/t1/before.txt')).toBe('changed by the person\n');
  });

  it('a link among the proofs is not followed', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path);
    const foreign = path.join(work, `foreign${++count}`);
    put(foreign, 'secret.txt');
    fs.symlinkSync(foreign, path.join(copy.path, '.kermach/proofs/t1/link'), 'junction');
    expect(close(copy.path, tab(project)).code).toBe(0);
    expect(read(project, PROOF)).not.toBe(null);
    expect(fs.existsSync(path.join(project, '.kermach/proofs/t1/link'))).toBe(false);
  });

  it('a proof named through a link: a refusal, the foreign file does not get to the project', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path);
    const foreign = path.join(work, `foreign${++count}`);
    put(foreign, 'secret.txt');
    fs.symlinkSync(foreign, path.join(copy.path, '.kermach/proofs/t1/link'), 'junction');
    const r = close(copy.path, tab(project), `${PROOF}; .kermach/proofs/t1/link/secret.txt`);
    expect(r.code).toBe(4);
    expect(r.err).toContain('ELOOP');
    expect(card(project).status).not.toBe('готово');
    expect(read(project, PROOF)).toBe(null);
    expect(fs.existsSync(path.join(project, '.kermach/proofs/t1/link'))).toBe(false);
  });

  for (const [lang, say] of [
    [
      '',
      'карта не закрыта: доказательства из копии не попали в проект: в проекте {at} — ссылка или место вне папки проекта',
    ],
    [
      'en',
      'card not closed: the proofs did not get from the copy to the project: {at} in the project is a link or a place',
    ],
    ['uk', 'картку не закрито: докази з копії не потрапили до проєкту: у проєкті {at} — посилання або місце поза'],
    ['de', 'die Belege sind nicht aus der Kopie ins Projekt gelangt: {at} im Projekt ist ein Link oder ein Ort'],
  ])
    it(`the place of the proofs is not in the project: a refusal with the reason, nothing is written (${lang || 'ru'})`, async () => {
      const project = newProject('ignored');
      if (lang) put(project, '.kermach/roadmap/passport.md', `---\nlang: ${lang}\n---\n# Project\n`);
      const copy = await newCopy(project);
      prove(copy.path);
      const other = path.join(work, `other${++count}`);
      put(other, 'kept.txt');
      fs.rmSync(path.join(project, '.kermach/proofs'), { recursive: true });
      fs.symlinkSync(other, path.join(project, '.kermach/proofs'), 'junction');
      const r = close(copy.path, tab(project));
      expect(r.code).toBe(4);
      expect(r.err).toContain(say.replace('{at}', '.kermach/proofs'));
      expect(card(project).status).not.toBe('готово');
      expect(fs.readdirSync(other)).toEqual(['kept.txt']);
    });

  it('the proof did not get to the project: the card is not closed', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path);
    fs.rmSync(path.join(project, '.kermach/proofs'), { recursive: true });
    put(project, '.kermach/proofs', 'a file in the place of the folder\n');
    const r = close(copy.path, tab(project));
    expect(r.code).toBe(4);
    expect(r.err).toContain('карта не закрыта');
    expect(card(project).status).not.toBe('готово');
  });

  it('full paths into the copy in the list of the card become paths from the project', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    const file = prove(copy.path);
    const shot = put(copy.path, 'spikes/t1/shot.txt', 'a shot\n');
    put(copy.path, 'src/a.js', 'edited\n');
    const slashes = copy.path.split(path.sep).join('/');
    const list = `- сделано — ${file}\n- снимок — ${shot}\n- правка — ${slashes}/src/a.js:1\n`;
    put(copy.path, '.kermach/proofs/t1/checklist.md', list);
    expect(close(copy.path, tab(project)).err).toBe('');
    expect(read(project, '.kermach/proofs/t1/checklist.md')).toBe(
      `- сделано — ${PROOF}\n- снимок — spikes/t1/shot.txt\n- правка — src/a.js:1\n`,
    );
    // The list is true in the project without the copy, and the one of the copy stays as it was.
    expect(board.proofChecklist(card(project), [project], { at: 0 })).toMatchObject({ ok: true });
    expect(read(copy.path, '.kermach/proofs/t1/checklist.md')).toBe(list);
  });

  it('the checks are the ones of the copy: no proof, an old one', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    for (const proof of [PROOF, '.kermach/proofs/t1/before.txt'])
      expect(close(copy.path, tab(project), proof).code).toBe(4);
    expect(card(project).status).not.toBe('готово');
  });

  it('a file of the person from the snapshot of his edits is no proof, whatever encoding git has for the messages', async () => {
    for (const keys of [[], ['logOutput'], ['commit'], ['logOutput', 'commit']]) {
      const project = newProject();
      for (const k of keys) git(project, 'config', `i18n.${k}Encoding`, 'windows-1251');
      put(project, 'spikes/old.txt', 'an edit of the person\n');
      // Made before the work on the card: the one in the copy gets the time of the copy from git.
      const before = new Date(Date.now() - 3600000);
      fs.utimesSync(path.join(project, 'spikes/old.txt'), before, before);
      const copy = await newCopy(project);
      expect(copy.changed, keys.join()).toBeGreaterThan(0);
      prove(copy.path);
      const r = close(copy.path, tab(project), 'spikes/old.txt');
      expect([r.code, r.out], keys.join()).toEqual([4, '']);
      expect(card(project).status, keys.join()).not.toBe('готово');
      // What the agent has written there since is its work.
      put(copy.path, 'spikes/old.txt', 'a run of the agent\n');
      expect(close(copy.path, tab(project), 'spikes/old.txt').err, keys.join()).toBe('');
    }
  });

  it('... also when that commit is signed and git shows the signatures', async () => {
    const project = newProject();
    put(project, 'spikes/old.txt', 'an edit of the person\n');
    const before = new Date(Date.now() - 3600000);
    fs.utimesSync(path.join(project, 'spikes/old.txt'), before, before);
    const copy = await newCopy(project);
    // As after a rebase with commit.gpgsign. git has no list of the signers to check it by, and says so before the message.
    const mark = (word: string) => `-----${word} SSH SIGNATURE-----`;
    const signed = git(copy.path, 'cat-file', 'commit', 'HEAD').replace(
      '\n\n',
      () => `\ngpgsig ${mark('BEGIN')}\n \n AAAA\n ${mark('END')}\n\n`,
    );
    const sha = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], {
      cwd: copy.path,
      input: signed,
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
    git(copy.path, 'reset', '-q', '--soft', sha);
    git(project, 'config', 'log.showSignature', 'true');
    expect(git(copy.path, 'log', '-1', '--format=%H')).not.toBe(`${sha}\n`);
    prove(copy.path);
    const r = close(copy.path, tab(project), 'spikes/old.txt');
    expect([r.code, r.out]).toEqual([4, '']);
    expect(card(project).status).not.toBe('готово');
  });

  it('a project that is itself a linked working folder: its board, not that of the main folder', async () => {
    const main = newProject();
    const project = path.join(work, `linked${++count}`);
    git(main, 'worktree', 'add', '-q', '-b', `b${count}`, project);
    trustFolders(process.env.KERMACH_DATA, project);
    const copy = await newCopy(project, { name: 'c1' });
    prove(copy.path);
    expect(close(copy.path, tab(project)).err).toBe('');
    expect(card(project)).toMatchObject({ status: 'готово' });
    expect(card(main).status).not.toBe('готово');
    expect(read(main, PROOF)).toBe(null);
  });
});

describe('the other commands from a copy', { timeout: 120000 }, () => {
  it('read and write the board of the project', async () => {
    const project = newProject('ignored');
    const copy = await newCopy(project);
    // There is no board in this copy at all.
    expect(fs.existsSync(boardOf(copy.path))).toBe(false);
    expect(kermach(copy.path, tab(project), 'status').out).toContain('карт 1 (в очереди 1)');
    const r = kermach(copy.path, tab(project), 'new', 'd', 'Нашёл ошибку', '--type', 'заметка');
    expect(r.err).toBe('');
    expect(read(project, '.kermach/roadmap/d1.md')).toContain('Нашёл ошибку');
    expect(fs.existsSync(path.join(copy.path, '.kermach'))).toBe(false);
  });

  it('a file named from the root of the copy is the one of the copy', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    put(project, 'done.txt', 'Слова проекта.\n');
    put(copy.path, 'done.txt', 'Слова копии.\n');
    prove(copy.path);
    const args = ['close', 't1', '--done-file', 'done.txt', '--proof', PROOF, '--tested', 'настоящая'];
    expect(kermach(path.join(copy.path, 'src'), tab(project), ...args).err).toBe('');
    expect(card(project).fields.done).toBe('Слова копии.');
  });
});

describe('the paths in the words of a card', () => {
  const copy = path.resolve('/work/p (1)-копии/t1');
  const words = (text: string) => proofs.localWords(text, copy);

  it('the ones into the copy become paths from the project, with either slash, as an address too', () => {
    const slashes = copy.split(path.sep).join('/');
    expect(
      words(`${path.join(copy, 'src', 'a.js')}:2, «${slashes}/b c.txt» и file:///${slashes.replace(/^\//, '')}/d.txt.`),
    ).toBe('src/a.js:2, «b c.txt» и d.txt.');
  });

  it('the copy itself, its neighbour and other paths stay', () => {
    for (const s of [copy, `${copy}0${path.sep}a.js`, 'src/a.js:2', path.resolve('/work/p/a.js')])
      expect(words(s)).toBe(s);
  });

  it('the ones through a link become paths from the project; a folder of the same name that is not the copy stays', () => {
    const own = path.join(work, 'words', 'p-копии', 't1');
    const other = path.join(work, 'words', 'q-копии', 't1');
    for (const dir of [own, other]) fs.mkdirSync(dir, { recursive: true });
    const link = path.join(work, 'words link');
    fs.symlinkSync(path.join(work, 'words'), link, 'junction');
    const linked = path.join(link, 'p-копии', 't1');
    const foreign = `${path.join(other, 'b.js')}, ${path.join(link, 'q-копии', 't1', 'b.js')}`;
    const text = `${path.join(own, 'src', 'a.js')}:2, ${path.join(linked, 'src', 'a.js')}:3; ${foreign}`;
    // Whichever path of the copy is known, the words are the same.
    for (const known of [own, linked])
      expect(proofs.localWords(text, known)).toBe(`src/a.js:2, src/a.js:3; ${foreign}`);
  });

  /** The ways to write a full path: with the slashes of the system, and on Windows as Git Bash does. */
  const ways: [string, (p: string) => string][] = [['as the system writes them', (p) => p]];
  if (process.platform === 'win32')
    ways.push(['as Git Bash writes them', (p) => `/${p[0]!.toLowerCase()}${p.slice(2).split(path.sep).join('/')}`]);
  /** A copy by its real path, and by the one through a link. */
  function linkedCopy() {
    const own = path.join(work, `many${++count}`, 'p-копии', 't1');
    fs.mkdirSync(path.join(own, 'src'), { recursive: true });
    const link = path.join(work, `many link${count}`);
    fs.symlinkSync(path.dirname(path.dirname(own)), link, 'junction');
    return { own, linked: path.join(link, 'p-копии', 't1') };
  }

  for (const [how, as] of ways) {
    it(`many of them in one line, ${how}: the disk is asked once for a folder and once for the end of a path`, () => {
      const { own, linked } = linkedCopy();
      const text = (n: number, sep: string) =>
        Array.from({ length: n }, (_, i) => as(path.join(i % 2 ? own : linked, 'src', `a${i}.js`))).join(sep);
      const said = (n: number, sep: string) => Array.from({ length: n }, (_, i) => `src/a${i}.js`).join(sep);
      const folders = linked.split(path.sep).length + own.split(path.sep).length + 10;
      const spy = vi.spyOn(fs.realpathSync, 'native');
      try {
        for (const sep of [', ', '\n']) {
          spy.mockClear();
          expect(proofs.localWords(text(16, sep), own)).toBe(said(16, sep));
          expect(spy.mock.calls.length, JSON.stringify(sep)).toBeLessThanOrEqual(folders + 16);
        }
      } finally {
        spy.mockRestore();
      }
    });
  }

  // The count above does not see this: names already known are looked through without the disk. 100 of them go first: when the names are followed
  // past the folders that are there, 100 as Git Bash writes them take seconds and 200 all the memory.
  for (const [how, as] of ways)
    it(
      `100 and 500 of them in one line, ${how}: the look for them is not felt, also when the copy is gone`,
      {
        timeout: 600000,
      },
      () => {
        const { own, linked } = linkedCopy();
        const gone = path.join(work, 'gone', 'p-копии', 't1');
        for (const n of [100, 500])
          for (const [copy, said] of [
            [own, linked],
            [gone, gone],
          ] as const) {
            const text = Array.from({ length: n }, (_, i) => as(path.join(said, `a${i}.js`))).join(', ');
            const from = performance.now();
            const out = proofs.localWords(text, copy);
            expect(performance.now() - from, `${n} in ${copy}`).toBeLessThan(1000);
            expect(out).toBe(Array.from({ length: n }, (_, i) => `a${i}.js`).join(', '));
          }
      },
    );

  it('a link with another name that leads to the copy stays, also with a path of the copy after it in the line', () => {
    const { own } = linkedCopy();
    const link = path.join(work, `current${count}`);
    fs.symlinkSync(own, link, 'junction');
    const file = path.join(link, 'src', 'a.js');
    expect(proofs.localWords(`${file}, ${path.join(own, 'b.js')}`, own)).toBe(`${file}, b.js`);
  });

  it('a path with dots in the place of a name stays and says nothing about the other paths', () => {
    const { own, linked } = linkedCopy();
    const [link, rest] = [path.dirname(path.dirname(linked)), path.join('p-копии', 't1', 'a.js')];
    for (const dots of ['.', `..${path.sep}${path.basename(link)}`]) {
      // No full path begins after a letter, so only the first one could tell of the link.
      const text = `${link}${path.sep}${dots}${path.sep}${rest} x${linked}${path.sep}b.js`;
      expect(proofs.localWords(text, own)).toBe(text);
    }
  });

  it.skipIf(process.platform !== 'win32')(
    'a folder the disk does not open is passed, one that is not there is not',
    () => {
      const { own, linked } = linkedCopy();
      const above = path.dirname(path.dirname(linked));
      const file = path.join(linked, 'a.js');
      const native = fs.realpathSync.native;
      let code = '';
      const spy = vi.spyOn(fs.realpathSync, 'native').mockImplementation(((p: string) => {
        if (p === above) throw Object.assign(new Error(code), { code });
        return native(p);
      }) as typeof fs.realpathSync.native);
      try {
        for (code of ['EPERM', 'EACCES', 'EBUSY']) expect(proofs.localWords(file, own), code).toBe('a.js');
        code = 'ENOENT';
        expect(proofs.localWords(file, own)).toBe(file);
      } finally {
        spy.mockRestore();
      }
    },
  );

  it('a copy that is gone is known through a link too; its neighbours stay', () => {
    const { own, linked } = linkedCopy();
    fs.rmSync(path.dirname(own), { recursive: true, force: true, maxRetries: 5 });
    const near = `${path.join(linked, '..', 't10', 'c.js')}, ${path.join(linked, '..', 'x', 't1', 'c.js')}`;
    for (const known of [own, linked])
      expect(proofs.localWords(`${path.join(own, 'a.js')}, ${path.join(linked, 'b.js')}; ${near}`, known)).toBe(
        `a.js, b.js; ${near}`,
      );
  });

  it.skipIf(process.platform !== 'win32')('as Git Bash writes them, and in another case', () => {
    const bash = `/${copy[0]!.toLowerCase()}${copy.slice(2).split(path.sep).join('/')}`;
    expect(words(`${bash}/src/a.js ${copy.toUpperCase()}\\B.TXT`)).toBe('src/a.js B.TXT');
  });
});

describe('what is brought from a copy', () => {
  /** Two plain folders: a copy with proofs and a project. */
  function folders() {
    const copy = path.join(work, `bring${++count}`);
    const home = path.join(work, `bring${++count}`);
    fs.mkdirSync(copy, { recursive: true });
    fs.mkdirSync(home, { recursive: true });
    return { copy, home, o: { copy, home, id: 't1', named: [], stale: () => false } };
  }

  it('more bytes than the limit: nothing is brought; exactly the limit goes', () => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/a.txt', '12345');
    put(copy, '.kermach/proofs/t1/b.txt', '12345');
    expect(proofs.MAX_BYTES).toBe(1024 ** 3);
    expect(proofs.bring({ ...o, maxBytes: 9 })).toEqual({ many: 2 });
    expect(fs.existsSync(path.join(home, '.kermach'))).toBe(false);
    expect(proofs.bring({ ...o, maxBytes: 10 })).toHaveProperty('brought');
    expect(read(home, '.kermach/proofs/t1/b.txt')).toBe('12345');
  });

  /** Everything in a folder, a link by its name only. */
  const all = (dir: string) =>
    (fs.readdirSync(dir, { recursive: true }) as string[]).map((f) => f.split(path.sep).join('/')).sort();
  const LEVELS = ['.kermach', '.kermach/proofs', '.kermach/proofs/t1', '.kermach/proofs/t1/deep'];

  for (const inside of [false, true])
    for (const level of LEVELS)
      it(`${level} of the project is a link ${inside ? 'to another folder of it' : 'out of it'}: nothing is written at all`, () => {
        const { copy, home, o } = folders();
        // The first one goes to a place that is all right.
        put(copy, '.kermach/proofs/t1/a.txt', 'of the copy');
        put(copy, '.kermach/proofs/t1/deep/b.txt', 'of the copy');
        const other = inside ? path.join(home, 'other') : path.join(work, `other${++count}`);
        const rest = LEVELS[3]!.slice(level.length + 1);
        fs.mkdirSync(path.join(other, rest), { recursive: true });
        fs.mkdirSync(path.dirname(path.join(home, level)), { recursive: true });
        fs.symlinkSync(other, path.join(home, level), 'junction');
        const before = [all(other), all(home)];
        expect(() => proofs.bring(o)).toThrow(`в проекте ${level} — ссылка`);
        expect([all(other), all(home)]).toEqual(before);
      });

  it('the file itself is a link in the project: nothing is written, whether the other file is there or not', (ctx) => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/a.txt', 'of the copy');
    put(copy, '.kermach/proofs/t1/b.txt', 'of the copy');
    const other = put(path.join(work, `other${++count}`), 'b.txt', 'kept');
    const to = path.join(home, '.kermach/proofs/t1/b.txt');
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
      fs.symlinkSync(other, to, 'file');
    } catch (e) {
      // Windows lets only some accounts make a link to a file.
      if ((e as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip();
      throw e;
    }
    for (const there of [true, false]) {
      if (!there) fs.rmSync(other);
      expect(() => proofs.bring(o)).toThrow('в проекте .kermach/proofs/t1/b.txt — ссылка');
      expect(fs.existsSync(path.join(home, '.kermach/proofs/t1/a.txt'))).toBe(false);
      expect(read(path.dirname(other), 'b.txt')).toBe(there ? 'kept' : null);
      expect(fs.lstatSync(to).isSymbolicLink()).toBe(true);
    }
  });

  it('a link to a folder stands in the place of the file: nothing is written', () => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/a.txt', 'of the copy');
    put(copy, '.kermach/proofs/t1/b.txt', 'of the copy');
    const other = path.join(work, `other${++count}`);
    fs.mkdirSync(other);
    fs.mkdirSync(path.join(home, '.kermach/proofs/t1'), { recursive: true });
    fs.symlinkSync(other, path.join(home, '.kermach/proofs/t1/b.txt'), 'junction');
    expect(() => proofs.bring(o)).toThrow('в проекте .kermach/proofs/t1/b.txt — ссылка');
    expect(all(path.join(home, '.kermach/proofs/t1'))).toEqual(['b.txt']);
    expect(all(other)).toEqual([]);
  });

  it('the place is looked at once more right before each file', () => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/a.txt', 'of the copy');
    put(copy, '.kermach/proofs/t1/deep/b.txt', 'of the copy');
    const other = path.join(work, `other${++count}`);
    fs.mkdirSync(other);
    const rename = fs.renameSync;
    // After the first file has come the folder of the second one is another.
    const spy = vi.spyOn(fs, 'renameSync').mockImplementationOnce((from, to) => {
      rename(from, to);
      fs.symlinkSync(other, path.join(home, '.kermach/proofs/t1/deep'), 'junction');
    });
    try {
      expect(() => proofs.bring(o)).toThrow('в проекте .kermach/proofs/t1/deep — ссылка');
    } finally {
      spy.mockRestore();
    }
    expect(all(other)).toEqual([]);
  });

  it('the file beside is a new one: what lies there under a like name stays', () => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/a.txt', 'of the copy');
    const like = put(home, `.kermach/proofs/t1/a.txt.${process.pid}.tmp`, 'of the project');
    expect(proofs.bring(o)).toHaveProperty('brought');
    expect(fs.readFileSync(like, 'utf8')).toBe('of the project');
    expect(all(path.join(home, '.kermach/proofs/t1'))).toEqual(['a.txt', path.basename(like)]);
  });

  it('a project that is itself opened through a link gets the proofs', () => {
    const { copy, home, o } = folders();
    put(copy, '.kermach/proofs/t1/deep/b.txt', 'of the copy');
    const link = path.join(work, `link${++count}`);
    fs.symlinkSync(home, link, 'junction');
    for (const text of ['of the copy', 'of the copy, later']) {
      const file = put(copy, '.kermach/proofs/t1/deep/b.txt', text);
      const when = new Date(Date.now() + text.length * 60000);
      fs.utimesSync(file, when, when);
      expect(proofs.bring({ ...o, home: link })).toHaveProperty('brought');
      expect(read(home, '.kermach/proofs/t1/deep/b.txt')).toBe(text);
    }
  });

  it('without a limit given it is one gigabyte', () => {
    const { copy, home, o } = folders();
    const big = put(copy, '.kermach/proofs/t1/big.bin', 'x');
    const stat = fs.statSync;
    let size = proofs.MAX_BYTES + 1;
    // A file of this size is not written for a test: only its size is said.
    const spy = vi.spyOn(fs, 'statSync').mockImplementation(((file: fs.PathLike, opt?: fs.StatSyncOptions) => {
      const st = stat(file, opt);
      return st && file === big ? Object.assign(st, { size }) : st;
    }) as typeof fs.statSync);
    try {
      expect(proofs.bring(o)).toEqual({ many: 1 });
      expect(fs.existsSync(path.join(home, '.kermach'))).toBe(false);
      size = proofs.MAX_BYTES;
      expect(proofs.bring(o)).toHaveProperty('brought');
    } finally {
      spy.mockRestore();
    }
  });

  it('a list that is not UTF-8 is brought byte for byte; the same name in a folder of a probe is not touched', () => {
    const { copy, home, o } = folders();
    const full = `- x — ${path.join(copy, 'a.txt')}\n`;
    const bytes = Buffer.concat([Buffer.from([0xe4, 0xee]), Buffer.from(full)]);
    put(copy, '.kermach/proofs/t1/checklist.md');
    fs.writeFileSync(path.join(copy, '.kermach/proofs/t1/checklist.md'), bytes);
    put(copy, '.kermach/proofs/t1/probe/checklist.md', full);
    expect(proofs.bring(o)).toHaveProperty('brought');
    expect(fs.readFileSync(path.join(home, '.kermach/proofs/t1/checklist.md')).equals(bytes)).toBe(true);
    expect(read(home, '.kermach/proofs/t1/probe/checklist.md')).toBe(full);
  });
});

describe('as before', { timeout: 120000 }, () => {
  it('without KERMACH_BOARD: both boards get the card, the proof stays in the copy', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    const file = prove(copy.path);
    const r = close(copy.path, { KERMACH_CARD: 't1' }, file);
    expect(r.err).toBe('');
    for (const dir of [project, copy.path]) {
      expect(card(dir)).toMatchObject({ status: 'готово' });
      expect(card(dir).fields.proof).toBe(file);
    }
    expect(read(project, PROOF)).toBe(null);
  });

  it('in the project itself, with KERMACH_BOARD', () => {
    const project = newProject();
    const file = prove(project);
    expect(close(project, tab(project), file).err).toBe('');
    expect(card(project)).toMatchObject({ status: 'готово' });
    expect(card(project).fields.proof).toBe(file);
  });

  it('a board inside of the project, another project, a copy of another project: KERMACH_BOARD does not decide', async () => {
    const project = newProject();
    const other = newProject();
    const copy = await newCopy(other);
    const inner = path.join(project, 'inner');
    put(inner, '.kermach/roadmap/passport.md', '# Паспорт проекта\n');
    for (const [dir, file] of [
      [inner, 'd1.md'],
      [other, 'd1.md'],
      [copy.path, 'd1.md'],
    ] as const) {
      const r = kermach(dir, tab(project), 'new', 'd', 'Запись', '--type', 'заметка');
      expect(r.err, dir).toBe('');
      expect(fs.existsSync(path.join(boardOf(dir), file)), dir).toBe(true);
    }
    expect(fs.existsSync(path.join(boardOf(project), 'd1.md'))).toBe(false);
  });

  it('a nearer board inside of the copy wins over KERMACH_BOARD', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    const inner = path.join(copy.path, 'inner');
    put(inner, '.kermach/roadmap/passport.md', '# Паспорт проекта\n');
    put(inner, 'deep/x.txt');
    const r = kermach(path.join(inner, 'deep'), tab(project), 'new', 'd', 'Запись', '--type', 'заметка');
    expect(r.err).toBe('');
    expect(fs.existsSync(path.join(boardOf(inner), 'd1.md'))).toBe(true);
    expect(fs.existsSync(path.join(boardOf(project), 'd1.md'))).toBe(false);
  });

  it('a board that is not there: a refusal in the copy, not a card done only there', async () => {
    const project = newProject();
    const copy = await newCopy(project);
    prove(copy.path);
    const before = read(copy.path, CARD);
    const r = close(copy.path, tab(path.join(work, 'gone')));
    expect(r.code).toBe(3);
    expect(r.err).toContain('KERMACH_BOARD');
    expect(read(copy.path, CARD)).toBe(before);
    expect(card(project).status).not.toBe('готово');
  });
});
