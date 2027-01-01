// Whether the person trusts a folder (main/folder-trust.ts, the build as the program loads it): where the answer comes from,
// what does not count as one, and how the projects of an earlier version are taken over, once.
// The folders and the repositories are temporary and real; a disk that is not there or does not answer is a stand-in.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const MODULE = path.join(ROOT, 'dist', 'main', 'folder-trust.js');
const trust = require(MODULE) as typeof import('../../main/folder-trust.ts');
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
const { trustFolders } = require('../trusted.cjs') as {
  trustFolders: (this: void, dataDir: string, ...dirs: string[]) => void;
};

const WIN = process.platform === 'win32';
const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-trust-')));
afterAll(() => fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(work, 'gitconfig') };
fs.writeFileSync(env.GIT_CONFIG_GLOBAL, '[user]\n\tname = t\n\temail = t@t\n[protocol "file"]\n\tallow = always\n');
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env, stdio: 'pipe', windowsHide: true });

/** Of each test its own folder and its own data folder. */
let base = '';
let data = '';
let count = 0;
beforeEach(() => {
  base = path.join(work, `t${++count}`);
  data = path.join(base, 'data');
  fs.mkdirSync(data, { recursive: true });
});
let restore = () => {};
afterEach(() => restore());
const stand = (part: Parameters<typeof trust.useFiles>[0]) => {
  restore = trust.useFiles(part);
};

const folder = (...names: string[]) => {
  const dir = path.join(base, ...names);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const repository = (...names: string[]) => {
  const dir = folder(...names);
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  return dir;
};
/** The copy as the program makes it: beside the project, with git's own records. */
const copyOf = (project: string, name = 'c1') => {
  const { dir } = worktree.target(project, new Date(), name);
  git(project, 'worktree', 'add', '-q', '-b', `kermach/${name}`, dir);
  return dir;
};
/** Junctions need no rights on Windows; elsewhere it is a symbolic link. */
const link = (to: string, at: string) => {
  fs.symlinkSync(to, at, 'junction');
  return at;
};
const st = (dir: string) => trust.trustOf(data, dir).st;
const say = (dir: string, answer: 'yes' | 'no') => trust.sayTrust(data, trust.lookAt(dir), answer);
const kept = () => {
  try {
    return fs.readdirSync(path.join(data, 'folder-trust'));
  } catch {
    return [];
  }
};
const answers = () =>
  kept()
    .filter((n) => /^[0-9a-f]{16}\.json$/.test(n))
    .map((n) => path.join(data, 'folder-trust', n));
const list = (...dirs: string[]) =>
  fs.writeFileSync(
    path.join(data, 'projects.json'),
    JSON.stringify({ v: 2, last: '', groups: [], projects: dirs.map((p) => ({ id: p, name: 'x', path: p })) }),
  );

describe('the answer of a folder', () => {
  it('no answer is a question about the folder itself', () => {
    const dir = folder('App');
    expect(trust.trustOf(data, dir)).toEqual({ st: 'ask', project: dir, top: '' });
  });

  it('is what the person has said, and the last word counts', () => {
    const dir = folder('App');
    say(dir, 'no');
    expect(st(dir)).toBe('no');
    say(dir, 'yes');
    expect(st(dir)).toBe('yes');
    const [file] = answers();
    expect(JSON.parse(fs.readFileSync(file!, 'utf8'))).toMatchObject({
      project: WIN ? dir.toLowerCase() : dir,
      answer: 'yes',
      from: 'person',
      top: '',
    });
    expect(kept().filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('is read anew: what another process has written counts at once', () => {
    const dir = folder('App');
    say(dir, 'yes');
    expect(st(dir)).toBe('yes');
    const [file] = answers();
    const was = fs.statSync(file!);
    // The same size and the same time: nothing but the text says that it is another answer.
    fs.writeFileSync(file!, fs.readFileSync(file!, 'utf8').replace('"yes"', '"no" '));
    fs.utimesSync(file!, was.atime, was.mtime);
    expect(st(dir)).toBe('no');
  });

  it('a damaged one, one of another project and one that cannot be read are no answer to start by', () => {
    const dir = folder('App');
    say(dir, 'yes');
    const [file] = answers();
    const good = fs.readFileSync(file!, 'utf8');
    const wrong = [
      '',
      '{',
      'null',
      '[]',
      good.slice(0, 40),
      JSON.stringify({ ...JSON.parse(good), project: folder('Other') }),
      JSON.stringify({ ...JSON.parse(good), answer: 'maybe' }),
      JSON.stringify({ ...JSON.parse(good), answer: true }),
      JSON.stringify({ ...JSON.parse(good), top: 1 }),
      good + ' '.repeat(100_000),
    ];
    for (const text of wrong) {
      fs.writeFileSync(file!, text);
      expect(trust.trustOf(data, dir), text.slice(0, 60)).toMatchObject({ st: 'broken', why: 'damaged', project: dir });
    }
    fs.rmSync(file!);
    fs.mkdirSync(file!);
    expect(st(dir)).toBe('broken');
    fs.rmdirSync(file!);
    // The person can answer once more.
    fs.writeFileSync(file!, '{');
    say(dir, 'yes');
    expect(st(dir)).toBe('yes');
  });

  it('a path that names no folder is refused', () => {
    for (const dir of ['', 'App', `${base}\0x`, undefined as unknown as string])
      expect(trust.trustOf(data, dir)).toMatchObject({ st: 'broken', why: 'path' });
  });

  it('belongs to the real path: through a link too, and not after the link leads elsewhere', () => {
    const one = folder('one');
    const two = folder('two');
    const at = link(one, path.join(base, 'link'));
    expect(trust.trustOf(data, at).project).toBe(one);
    say(at, 'yes');
    expect(st(at)).toBe('yes');
    expect(st(one)).toBe('yes');
    fs.rmSync(at, { recursive: true });
    link(two, at);
    expect(trust.trustOf(data, at)).toMatchObject({ st: 'ask', project: two });
  });

  it('a folder that was moved is a new question', () => {
    const dir = folder('App');
    say(dir, 'yes');
    const to = path.join(base, 'App2');
    fs.renameSync(dir, to);
    expect(st(to)).toBe('ask');
    expect(answers()).toHaveLength(1);
  });

  it.runIf(WIN)('one folder in another case is the same folder', () => {
    const dir = folder('App');
    say(dir, 'yes');
    expect(st(dir.toUpperCase())).toBe('yes');
  });
});

describe('a folder inside a trusted one', () => {
  it('goes with it; without an answer or after "no" it has its own question', () => {
    const dir = folder('App');
    const sub = folder('App', 'src', 'deep');
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: sub });
    say(dir, 'no');
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: sub });
    say(dir, 'yes');
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'yes', project: dir });
    expect(st(folder('App2'))).toBe('ask');
    expect(st(base)).toBe('ask');
  });

  it('the nearest answer decides', () => {
    say(folder('all'), 'yes');
    say(folder('all', 'App'), 'no');
    expect(st(folder('all', 'App'))).toBe('no');
    expect(st(folder('all', 'App', 'src'))).toBe('ask');
    fs.writeFileSync(
      answers().find((f) => fs.readFileSync(f, 'utf8').includes('"no"'))!,
      '{',
    );
    expect(st(folder('all', 'App', 'src'))).toBe('ask');
  });

  it('with a .git of its own, a folder or a file, it is another question, and so is all that is inside it', () => {
    say(folder('App'), 'yes');
    folder('App', 'lib', '.git');
    expect(st(path.join(base, 'App', 'lib'))).toBe('ask');
    expect(st(folder('App', 'lib', 'src'))).toBe('ask');
    fs.writeFileSync(path.join(folder('App', 'part'), '.git'), 'gitdir: ../x\n');
    expect(st(path.join(base, 'App', 'part'))).toBe('ask');
    // One without a working folder has no .git in it.
    const bare = folder('App', 'bare');
    git(bare, 'init', '-q', '--bare');
    expect(st(bare)).toBe('ask');
    expect(st(folder('App', 'bare', 'hooks'))).toBe('ask');
    say(path.join(base, 'App', 'lib'), 'yes');
    expect(st(folder('App', 'lib', 'src'))).toBe('yes');
  });

  it('a link in it leads to its own question', () => {
    const app = folder('App');
    say(app, 'yes');
    expect(st(link(folder('elsewhere'), path.join(app, 'link')))).toBe('ask');
  });

  it('the root of the disk and the home folder answer for themselves only', () => {
    const home = folder('users', 'me');
    const app = folder('users', 'me', 'App');
    stand({ home: () => home });
    say(path.parse(base).root, 'yes');
    expect(st(path.parse(base).root)).toBe('yes');
    expect(st(app)).toBe('ask');
    say(home, 'yes');
    expect(st(home)).toBe('yes');
    expect(st(app)).toBe('ask');
    // The folder of the homes: all the homes would go with it.
    say(folder('users'), 'yes');
    expect(st(folder('users', 'other'))).toBe('ask');
    say(app, 'yes');
    expect(st(folder('users', 'me', 'App', 'src'))).toBe('yes');
  });
});

describe('a folder inside the repository of another folder', () => {
  it('the question names that folder, and the answer holds while it is the same one', () => {
    const app = folder('outer', 'mid', 'App');
    const outer = path.join(base, 'outer');
    const before = trust.trustOf(data, app);
    expect(before.top).toBe('');
    trust.sayTrust(data, before, 'yes');
    expect(st(app)).toBe('yes');
    git(outer, 'init', '-q');
    const seen = trust.trustOf(data, app);
    expect(seen).toEqual({ st: 'ask', project: app, top: outer });
    trust.sayTrust(data, seen, 'yes');
    expect(st(app)).toBe('yes');
    // Another one in between: git takes the settings of the nearest.
    git(path.join(outer, 'mid'), 'init', '-q');
    expect(trust.trustOf(data, app)).toMatchObject({ st: 'ask', top: path.join(outer, 'mid') });
  });

  it('what the person saw is what is kept: a repository that came since the question asks again', () => {
    const app = folder('outer', 'App');
    const seen = trust.trustOf(data, app);
    git(path.join(base, 'outer'), 'init', '-q');
    trust.sayTrust(data, seen, 'yes');
    expect(st(app)).toBe('ask');
  });

  it('a history of its own turned on later asks nothing', () => {
    const app = folder('App');
    say(app, 'yes');
    git(app, 'init', '-q');
    expect(trust.trustOf(data, app)).toMatchObject({ st: 'yes', top: '' });
  });

  it('a .git that git passes by does not hide the one above', () => {
    repository('outer');
    const app = folder('outer', 'App');
    folder('outer', 'App', '.git');
    expect(trust.trustOf(data, app).top).toBe(path.join(base, 'outer'));
  });

  it('"no" stays, whatever is above; a trusted folder above is enough', () => {
    const app = folder('outer', 'App');
    const other = folder('outer', 'Other');
    say(app, 'no');
    say(other, 'yes');
    git(path.join(base, 'outer'), 'init', '-q');
    say(path.join(base, 'outer'), 'yes');
    expect(st(app)).toBe('no');
    expect(st(other)).toBe('yes');
  });
});

describe('a copy of a project', () => {
  it('goes with its project, and so does what is inside it', () => {
    const app = repository('App');
    const copy = copyOf(app);
    const sub = path.join(copy, 'src');
    fs.mkdirSync(sub);
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'ask', project: app });
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: app });
    say(app, 'no');
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'no', project: app });
    say(app, 'yes');
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'yes', project: app });
    expect(st(sub)).toBe('yes');
    const lib = path.join(copy, 'lib');
    fs.mkdirSync(path.join(lib, '.git'), { recursive: true });
    expect(trust.trustOf(data, lib)).toMatchObject({ st: 'ask', project: lib });
    fs.writeFileSync(answers()[0]!, '{');
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'broken', project: app });
  });

  it('of a project inside a trusted folder: the project is asked about, not the copy', () => {
    const app = repository('all', 'App');
    say(path.join(base, 'all'), 'yes');
    const copy = copyOf(app);
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'ask', project: app });
    say(app, 'yes');
    expect(st(copy)).toBe('yes');
  });

  it('a folder that only says it is a copy has its own question', () => {
    const app = repository('App');
    say(app, 'yes');
    const real = copyOf(app);
    const beside = path.dirname(real);
    const record = path.join(app, '.git', 'worktrees', 'c1');
    const other = repository('Other');
    const theirs = copyOf(other);
    const foreign = path.join(other, '.git', 'worktrees', 'c1');
    const twoLines = `gitdir: ${record}\ngitdir: ${foreign}\n`;
    const notes: Record<string, string> = {
      record: `gitdir: ${record}\n`,
      none: `gitdir: ${path.join(app, '.git', 'worktrees', 'none')}\n`,
      project: `gitdir: ${path.join(app, '.git')}\n`,
      'two-a': twoLines,
      'two-b': `gitdir: ${foreign}\ngitdir: ${record}\n`,
    };
    for (const [name, text] of Object.entries(notes)) {
      const dir = path.join(beside, name);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, '.git'), text);
      expect(trust.trustOf(data, dir), name).toMatchObject({ st: 'ask', project: dir });
    }
    // Its records are right and the place is not, and a copy of another project in the place.
    const away = path.join(folder('away'), 'c1');
    git(app, 'worktree', 'add', '-q', '-b', 'away', away);
    expect(st(away)).toBe('ask');
    git(other, 'worktree', 'move', theirs, path.join(beside, 'moved'));
    expect(st(path.join(beside, 'moved'))).toBe('ask');
    expect(st(real)).toBe('yes');
    // Two lines in the copy itself: such a file says nothing for sure.
    fs.rmSync(path.join(real, '.git'));
    fs.writeFileSync(path.join(real, '.git'), twoLines);
    expect(st(real)).toBe('ask');
  });

  it('a project whose own path leads into its copy ends in a question', () => {
    const app = repository('App');
    const copy = copyOf(app);
    const moved = path.join(base, 'Moved');
    fs.renameSync(app, moved);
    git(moved, 'worktree', 'repair', copy);
    link(copy, app);
    expect(st(copy)).toBe('ask');
  });
});

describe('a submodule of a project', { timeout: 120_000 }, () => {
  const LIB = 'libs/мой мод';
  const DEEP = 'глубоко там';
  /** Made by git once: the paths in its records go from one folder to the other, so they hold in a copy of it all. */
  let made = '';
  /** A project with a submodule that has a submodule too. */
  const withModules = () => {
    if (!made) {
      made = folder('made');
      const lib = repository('made', 'lib');
      git(lib, 'submodule', '--quiet', 'add', repository('made', 'deep'), DEEP);
      git(lib, 'commit', '-qm', 'two');
      const its = repository('made', 'App');
      git(its, 'submodule', '--quiet', 'add', lib, LIB);
      git(its, 'submodule', '--quiet', 'update', '--init', '--recursive');
      git(its, 'commit', '-qm', 'two');
    }
    fs.cpSync(made, base, { recursive: true });
    const app = path.join(base, 'App');
    return { app, sub: path.join(app, LIB), deep: path.join(app, LIB, DEEP) };
  };
  const recordOf = (dir: string) => String(git(dir, 'rev-parse', '--absolute-git-dir')).trim();
  const says = (dir: string, text: string) => {
    fs.mkdirSync(dir, { recursive: true });
    // Git hides the file, and Windows does not write over a hidden one.
    fs.rmSync(path.join(dir, '.git'), { force: true });
    fs.writeFileSync(path.join(dir, '.git'), text);
    return dir;
  };

  it('goes with its project, and so does the submodule in it and what is inside them', () => {
    const { app, sub, deep } = withModules();
    const inside = path.join(deep, 'src');
    fs.mkdirSync(inside);
    const all = [sub, deep, inside];
    for (const dir of all) expect(trust.trustOf(data, dir), dir).toEqual({ st: 'ask', project: app, top: '' });
    say(app, 'no');
    for (const dir of all) expect(trust.trustOf(data, dir), dir).toMatchObject({ st: 'no', project: app });
    say(app, 'yes');
    for (const dir of all) expect(trust.trustOf(data, dir), dir).toMatchObject({ st: 'yes', project: app });
    say(sub, 'no');
    expect([st(app), st(sub)]).toEqual(['yes', 'no']);
    say(sub, 'yes');
    say(app, 'no');
    expect([st(app), st(sub), st(deep)]).toEqual(['no', 'yes', 'yes']);
  });

  it('goes with its project in a copy too', () => {
    const { app } = withModules();
    const copy = copyOf(app);
    git(copy, 'submodule', '--quiet', 'update', '--init', '--recursive');
    const [sub, deep] = [path.join(copy, LIB), path.join(copy, LIB, DEEP)];
    for (const dir of [sub, deep]) expect(trust.trustOf(data, dir), dir).toMatchObject({ st: 'ask', project: app });
    say(app, 'yes');
    for (const dir of [sub, deep]) expect(trust.trustOf(data, dir), dir).toMatchObject({ st: 'yes', project: app });
    // The record of the same submodule in the project is not the one of the copy.
    const own = fs.readFileSync(path.join(sub, '.git'), 'utf8');
    says(sub, `gitdir: ${recordOf(path.join(app, LIB))}\n`);
    expect(st(sub)).toBe('ask');
    says(sub, own);
    expect(st(sub)).toBe('yes');
  });

  it('goes with it when git keeps the place in the settings of the working folder', () => {
    const { app, sub } = withModules();
    say(app, 'yes');
    git(sub, 'sparse-checkout', 'set', '--cone', 'src');
    expect(fs.readFileSync(path.join(recordOf(sub), 'config.worktree'), 'utf8')).toContain('worktree = ');
    expect(st(sub)).toBe('yes');
  });

  it('has its own question where the answer of the project does not reach it', () => {
    const { app, sub } = withModules();
    say(app, 'yes');
    say(path.dirname(sub), 'no');
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: sub });
    say(path.dirname(sub), 'yes');
    expect(st(sub)).toBe('yes');
    fs.rmSync(path.join(data, 'folder-trust'), { recursive: true });
    // The home folder answers for itself only, and is not asked about in the place of the submodule.
    stand({ home: () => app });
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: sub });
    say(app, 'yes');
    expect(trust.trustOf(data, sub)).toMatchObject({ st: 'ask', project: sub });
  });

  it('a folder that only says it is one has its own question', () => {
    const { app, sub } = withModules();
    const other = repository('Other');
    git(other, 'submodule', '--quiet', 'add', path.join(base, 'lib'), 'lib');
    say(app, 'yes');
    say(other, 'yes');
    const record = recordOf(sub);
    const modules = path.join(app, '.git', 'modules');
    const notes: Record<string, string> = {
      record: `gitdir: ${record}\n`,
      foreign: `gitdir: ${recordOf(path.join(other, 'lib'))}\n`,
      none: `gitdir: ${path.join(modules, 'none')}\n`,
      modules: `gitdir: ${modules}\n`,
      project: `gitdir: ${path.join(app, '.git')}\n`,
      empty: '',
    };
    for (const [name, text] of Object.entries(notes)) {
      const dir = says(path.join(app, name), text);
      expect(trust.trustOf(data, dir), name).toMatchObject({ st: 'ask', project: dir });
    }
    // The record names the folder, and it is not one of the project: it lies elsewhere, or a link leads to it.
    const mine = path.join(app, 'mine');
    const names = (dir: string, to: string) => {
      git(base, 'config', '--file', path.join(dir, 'config'), 'core.worktree', to.replaceAll('\\', '/'));
      return dir;
    };
    const away = path.join(folder('away'), 'module');
    fs.cpSync(record, away, { recursive: true });
    says(mine, `gitdir: ${names(away, mine)}\n`);
    expect(st(mine)).toBe('ask');
    says(mine, `gitdir: ${link(away, path.join(modules, 'linked'))}\n`);
    expect(st(mine)).toBe('ask');
    // The same record among the ones of the project is a submodule, and only of the folder it names.
    const own = path.join(modules, 'mine');
    fs.cpSync(away, own, { recursive: true });
    says(mine, `gitdir: ${own}\n`);
    expect(trust.trustOf(data, mine)).toMatchObject({ st: 'yes', project: app });
    const beside = says(path.join(base, 'beside'), `gitdir: ${names(own, path.join(base, 'beside'))}\n`);
    expect([st(beside), st(mine)]).toEqual(['ask', 'ask']);
    expect(st(sub)).toBe('yes');
  });

  it('a record that does not say one thing for sure is a question', () => {
    const { app, sub } = withModules();
    say(app, 'yes');
    const config = path.join(recordOf(sub), 'config');
    const wasNote = fs.readFileSync(path.join(sub, '.git'), 'utf8');
    const wasConfig = fs.readFileSync(config, 'utf8');
    const line = /^\tworktree = (.+)\n/m;
    const at = line.exec(wasConfig)![1]!;
    const wrong: Record<string, [string, string]> = {
      'two lines': [`${wasNote}gitdir: ${path.join(app, '.git')}\n`, wasConfig],
      'two places': [wasNote, `${wasConfig}[core]\n\tworktree = ../elsewhere\n`],
      'two places, one beside the name of its section': [wasNote, `${wasConfig}[core] worktree = ../elsewhere\n`],
      'no place': [wasNote, wasConfig.replace(line, '')],
      'a place of another section': [wasNote, `${wasConfig.replace(line, '')}[other]\n\tworktree = ${at}\n`],
      'one more file of settings': [wasNote, `${wasConfig}[include]\n\tpath = more\n`],
      'a quote with no end': [wasNote, wasConfig.replace(at, `"${at}`)],
      'too long': [wasNote, `${wasConfig}${'#'.repeat(100_000)}\n`],
    };
    for (const [name, [first, second]] of Object.entries(wrong)) {
      says(sub, first);
      fs.writeFileSync(config, second);
      expect(trust.trustOf(data, sub), name).toMatchObject({ st: 'ask', project: sub });
    }
    says(sub, wasNote);
    // So git writes a path with # or ; in it.
    fs.writeFileSync(config, wasConfig.replace(at, `"${at}"`));
    expect(st(sub)).toBe('yes');
    // Its settings are read from another folder.
    fs.writeFileSync(path.join(recordOf(sub), 'commondir'), '../../..\n');
    expect(st(sub)).toBe('ask');
  });

  it('one that was moved by hand, and one with a folder .git of its own, have their own question', () => {
    const { app, sub } = withModules();
    say(app, 'yes');
    const moved = path.join(app, 'libs', 'moved');
    fs.renameSync(sub, moved);
    expect(trust.trustOf(data, moved)).toMatchObject({ st: 'ask', project: moved });
    fs.renameSync(moved, sub);
    expect(st(sub)).toBe('yes');
    const old = repository('App', 'old');
    git(app, 'submodule', '--quiet', 'add', path.join(base, 'lib'), 'new');
    git(app, 'add', 'old');
    expect(trust.trustOf(data, old)).toMatchObject({ st: 'ask', project: old });
    expect(st(path.join(app, 'new'))).toBe('yes');
  });
});

// A disk in memory: the folder is there, and the system does not tell its real path.
describe.runIf(WIN)('a disk that does not tell real paths', () => {
  beforeEach(() => {
    vi.spyOn(fs.realpathSync, 'native').mockImplementation(() => {
      throw Object.assign(new Error('no real path'), { code: 'EISDIR' });
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('answers for what lies in a trusted folder, and for its copy', () => {
    const app = repository('app');
    const copy = copyOf(app);
    expect([st(app), st(copy)]).toEqual(['ask', 'ask']);
    say(app, 'yes');
    fs.mkdirSync(path.join(app, 'src'));
    expect([st(app), st(path.join(app, 'src')), st(copy)]).toEqual(['yes', 'yes', 'yes']);
  });

  it('a link there is not the folder it leads to', () => {
    const app = folder('app');
    const at = link(folder('foreign'), path.join(app, 'in'));
    say(app, 'yes');
    expect(st(at)).toBe('ask');
  });
});

describe('a folder on a server', () => {
  const net = '\\\\server\\share\\App';
  /** Everything that would go to the server is counted. */
  const server = (on: boolean) => {
    const asked: string[] = [];
    const live = trust.nodeFiles;
    const far = (p: string) => p.startsWith('\\\\') && asked.push(p) > 0;
    stand({
      real: (p) => (far(p) ? p : live.real(p)),
      kind: (p, follow) => (far(p) ? '' : live.kind(p, follow)),
      head: (p, n) => (far(p) ? '' : live.head(p, n)),
      alive: () => on,
    });
    return asked;
  };

  it.runIf(WIN)('its own answer is found without the server', () => {
    const asked = server(false);
    expect(trust.trustOf(data, net)).toEqual({ st: 'ask', project: net, top: '' });
    say(net, 'yes');
    expect(trust.trustOf(data, net)).toEqual({ st: 'yes', project: net, top: '' });
    expect(st(`${net.toUpperCase()}\\`)).toBe('yes');
    expect(asked).toEqual([]);
  });

  it.runIf(WIN)('what only the server can tell waits for it, and is no question', () => {
    const asked = server(false);
    say(net, 'yes');
    expect(trust.trustOf(data, `${net}\\src`)).toMatchObject({ st: 'broken', why: 'offline' });
    const copy = worktree.target(net, new Date(), 'c1').dir;
    expect(trust.trustOf(data, copy)).toMatchObject({ st: 'broken', why: 'offline' });
    expect(asked).toEqual([]);
    restore();
    server(true);
    expect(trust.trustOf(data, `${net}\\src`)).toMatchObject({ st: 'yes', project: net });
  });

  it.runIf(WIN)(
    'who can wait gets the answer after the server was asked; a local folder is not waited for',
    async () => {
      let on = false;
      const reached: string[] = [];
      const reach = async (p: string) => (on = reached.push(p) > 0);
      stand({ kind: () => '', head: () => '', alive: () => on, reach });
      say(net, 'yes');
      expect((await trust.trustSoon(data, folder('App'))).st).toBe('ask');
      expect(reached).toEqual([]);
      expect((await trust.trustSoon(data, `${net}/src`)).st).toBe('yes');
      expect(reached).toHaveLength(1);
    },
  );

  it.runIf(WIN)('a link on it is not followed, so it is asked about', () => {
    stand({ kind: (p) => (p.endsWith('src') ? 'link' : ''), head: () => '', alive: () => true });
    say(net, 'yes');
    expect(st(`${net}\\src`)).toBe('ask');
  });

  it.runIf(WIN)('a project of the list on it is taken over without it', () => {
    const asked = server(false);
    list(net);
    expect(st(net)).toBe('yes');
    expect(asked).toEqual([]);
  });
});

describe('the runs of the shared automations', () => {
  /** The same for the automation itself: its script, its agent and the tab that goes on with its conversation. */
  const own = (dir: string) => trust.automationTrust(data, dir).st;

  it('are trusted with their descriptions; the rest of the data folder is not', () => {
    const run = folder('data', 'automation-runs', 'a-1', 'work');
    expect(st(run)).toBe('yes');
    expect(st(folder('data', 'automations', 'a-1'))).toBe('yes');
    expect(st(folder('data', 'automation-runs2', 'a-1'))).toBe('ask');
    expect(st(folder('data', 'other'))).toBe('ask');
    expect(st(data)).toBe('ask');
    expect(trust.trustOf(data, run)).toEqual({ st: 'yes', project: path.join(data, 'automation-runs'), top: '' });
  });

  it('a repository there is a question for all but the automation', () => {
    const run = folder('data', 'automation-runs', 'a-1', 'work');
    const clone = repository('data', 'automation-runs', 'a-1', 'work', 'clone');
    const src = folder('data', 'automation-runs', 'a-1', 'work', 'clone', 'src');
    expect(trust.trustOf(data, clone)).toEqual({ st: 'ask', project: clone, top: '' });
    expect(trust.trustOf(data, src)).toEqual({ st: 'ask', project: src, top: clone });
    expect(st(run)).toBe('yes');
    git(run, 'init', '-q');
    expect([run, clone, src].map(st)).toEqual(['ask', 'ask', 'ask']);
    const shared = { st: 'yes', project: path.join(data, 'automation-runs'), top: '' };
    for (const d of [run, clone, src]) expect(trust.automationTrust(data, d)).toEqual(shared);
    // The person's own word is above it.
    say(run, 'no');
    expect([run, clone, path.dirname(run)].map(st)).toEqual(['no', 'ask', 'yes']);
    expect([run, clone, path.dirname(run)].map(own)).toEqual(['no', 'ask', 'yes']);
  });

  it('the script of an automation has that only in the folders of its own number', () => {
    const [work, about] = [
      repository('data', 'automation-runs', 'a-1', 'work'),
      repository('data', 'automations', 'a-1'),
    ];
    const script = (id: string) => [work, about].map((d) => trust.scriptTrust(data, id, d).st);
    expect(script('a-1')).toEqual(['yes', 'yes']);
    for (const id of ['a-2', 'a', '']) expect(script(id)).toEqual(['ask', 'ask']);
    expect(trust.scriptTrust(data, 'a-2', folder('data', 'automation-runs', 'a-3')).st).toBe('yes');
    say(work, 'no');
    expect(script('a-1')).toEqual(['no', 'yes']);
  });

  it('a repository in the place of the folder of the runs itself is a question too', () => {
    const run = folder('data', 'automation-runs', 'a-1');
    git(path.dirname(run), 'init', '-q');
    expect([path.dirname(run), run].map(st)).toEqual(['ask', 'ask']);
    expect([path.dirname(run), run].map(own)).toEqual(['yes', 'yes']);
  });

  it(
    'the answer about a repository there holds for what goes with it, and can be taken back',
    { timeout: 60_000 },
    () => {
      const app = repository('data', 'automation-runs', 'a-1', 'work', 'app');
      git(app, 'submodule', '--quiet', 'add', repository('lib'), 'lib');
      git(app, 'commit', '-qm', 'two');
      const with_ = [
        app,
        copyOf(app),
        path.join(app, 'lib'),
        folder('data', 'automation-runs', 'a-1', 'work', 'app', 'src'),
      ];
      // The copy and the submodule ask about the project they are of.
      for (const d of with_.slice(0, 3)) expect(trust.trustOf(data, d)).toMatchObject({ st: 'ask', project: app });
      say(app, 'yes');
      expect(with_.map(st)).toEqual(['yes', 'yes', 'yes', 'yes']);
      say(app, 'no');
      expect(with_.map(st)).not.toContain('yes');
      expect(with_.map(own)).not.toContain('yes');
      expect([st(path.dirname(app)), own(path.dirname(app))]).toEqual(['yes', 'yes']);
    },
  );

  it('one that was a project before the update is taken over, and a new project there is trusted', () => {
    const app = repository('data', 'automation-runs', 'a-1', 'work', 'app');
    list(app);
    const made = folder('data', 'automation-runs', 'a-1', 'New');
    expect(st(app)).toBe('yes');
    expect(trust.trustCreated(data, made).st).toBe('yes');
    git(made, 'init', '-q');
    expect(st(made)).toBe('yes');
    const later = repository('data', 'automation-runs', 'a-1', 'work', 'later');
    expect(trust.trustCreated(data, folder('data', 'automation-runs', 'a-1', 'work', 'later', 'New')).st).toBe('ask');
    expect(st(later)).toBe('ask');
  });

  it('the way of the automation gives nothing outside of these folders', () => {
    const far = folder('App');
    expect([own(far), own(data), own(folder('data', 'other'))]).toEqual(['ask', 'ask', 'ask']);
    say(far, 'yes');
    expect([own(far), own(repository('App', 'in'))]).toEqual(['yes', 'ask']);
  });

  it('where a link in them leads is not trusted by that', () => {
    const [near, far] = [folder('elsewhere'), repository('repository')];
    fs.mkdirSync(path.join(data, 'automation-runs', 'a-2'), { recursive: true });
    for (const [i, to] of [near, far].entries()) {
      const at = link(to, path.join(data, 'automation-runs', 'a-2', `to${i}`));
      expect([st(at), st(to)]).toEqual(['ask', 'ask']);
    }
  });

  it('a link in the place of the folder of the runs trusts nothing', () => {
    link(folder('elsewhere'), path.join(data, 'automation-runs'));
    expect(st(path.join(data, 'automation-runs'))).toBe('ask');
    expect(st(folder('elsewhere', 'a-1'))).toBe('ask');
  });
});

describe('a project the program has made', () => {
  it('is trusted, after an earlier "no" to the same path too', () => {
    const dir = folder('New');
    say(dir, 'no');
    expect(trust.trustCreated(data, dir).st).toBe('yes');
    expect(JSON.parse(fs.readFileSync(answers()[0]!, 'utf8')).from).toBe('created');
    expect(st(dir)).toBe('yes');
  });

  it('inside a repository nobody has answered for it is a question, and with a .git in it too', () => {
    const outer = repository('outer');
    const dir = folder('outer', 'New');
    expect(trust.trustCreated(data, dir)).toEqual({ st: 'ask', project: dir, top: outer });
    say(outer, 'yes');
    expect(trust.trustCreated(data, dir)).toMatchObject({ st: 'yes', project: dir });
    expect(trust.trustCreated(data, repository('Had')).st).toBe('ask');
  });
});

describe('the projects of an earlier version', () => {
  it('are trusted once: what comes into the list later is asked about', () => {
    const app = folder('App');
    const at = link(folder('real'), path.join(base, 'link'));
    const gone = path.join(base, 'gone');
    const inner = folder('outer', 'inner');
    git(path.join(base, 'outer'), 'init', '-q');
    const no = folder('No');
    say(no, 'no');
    list(app, at, gone, inner, no);
    trust.carryProjects(data);
    const later = folder('Later');
    list(app, at, gone, inner, no, later);
    for (const dir of [app, at, path.join(base, 'real'), gone, inner]) expect(st(dir), dir).toBe('yes');
    fs.mkdirSync(gone);
    expect(st(gone)).toBe('yes');
    expect(st(no)).toBe('no');
    trust.carryProjects(data);
    expect(st(later)).toBe('ask');
    const from = answers().map((f) => String(JSON.parse(fs.readFileSync(f, 'utf8')).from));
    expect(from.filter((f) => f === 'list')).toHaveLength(4);
    expect(from.filter((f) => f === 'person')).toHaveLength(1);
  });

  it('are taken over by the first question too, whoever asks it', () => {
    list(folder('App'));
    expect(st(folder('App'))).toBe('yes');
    list(folder('App'), folder('Later'));
    expect(st(folder('Later'))).toBe('ask');
  });

  it('a list of the first version, and entries that name no folder', () => {
    const app = folder('App');
    const projects = [null, 1, {}, { path: 5 }, { path: '' }, { path: 'App' }, { path: `${app}\0` }, { path: app }];
    fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify({ last: '', projects }));
    expect(st(app)).toBe('yes');
    expect(answers()).toHaveLength(1);
  });

  it('no list is a new person: the mark only, and nobody is trusted later', () => {
    const app = folder('App');
    trust.carryProjects(data);
    expect(answers()).toEqual([]);
    expect(kept()).toHaveLength(1);
    list(app);
    expect(st(app)).toBe('ask');
  });

  it('a damaged list gives nobody, and the one begun after it neither', () => {
    fs.writeFileSync(path.join(data, 'projects.json'), '{"v":2,"projects":[');
    trust.carryProjects(data);
    list(folder('App'));
    expect(st(folder('App'))).toBe('ask');
  });

  it('answers that are there stay: a damaged one is a refusal, before the mark and after it', () => {
    const app = folder('App');
    say(app, 'yes');
    const [file] = answers();
    fs.writeFileSync(file!, '{');
    list(app);
    expect(st(app)).toBe('broken');
    expect(fs.readFileSync(file!, 'utf8')).toBe('{');
    expect(st(app)).toBe('broken');
  });

  it('a list that cannot be read starts nothing, and is tried again', () => {
    const app = folder('App');
    list(app);
    const said: string[] = [];
    stand({
      read: (f, max) => {
        if (f.endsWith('projects.json')) throw Object.assign(new Error('held'), { code: 'EBUSY' });
        return trust.nodeFiles.read(f, max);
      },
    });
    trust.carryProjects(data, (m) => said.push(m));
    expect(said).toHaveLength(1);
    expect(trust.trustOf(data, app)).toMatchObject({ st: 'broken', why: 'list' });
    restore();
    expect(st(app)).toBe('yes');
  });

  it('the start of the program closes a transfer that fails: what it adds after that is not taken for an earlier project', () => {
    const app = folder('App');
    const second = folder('Second');
    const later = folder('Later');
    list(app, second);
    let count = 0;
    stand({
      create: (f, text) => {
        if (++count === 2) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
        trust.nodeFiles.create(f, text);
      },
    });
    trust.carryProjects(data, () => {}, true);
    restore();
    list(app, second, later);
    expect(st(app)).toBe('yes');
    expect(st(second)).toBe('ask');
    expect(st(later)).toBe('ask');
  });

  it('and when it cannot be closed either, nothing is trusted as long as this process lives', () => {
    const app = folder('App');
    list(app);
    stand({
      create: () => {
        throw new Error('full');
      },
    });
    expect(trust.carryProjects(data, () => {}, true)).toBe(false);
    restore();
    list(app, folder('Later'));
    expect(trust.trustOf(data, folder('Later'))).toMatchObject({ st: 'broken', why: 'list' });
    expect(st(app)).toBe('broken');
  });

  it('a process that comes late does not trust what the first one has added since', () => {
    const app = folder('App');
    const later = folder('Later');
    list(app);
    let once = false;
    stand({
      read: (f, max) => {
        if (f.endsWith('projects.json') && !once) {
          once = true;
          // Meanwhile the program has taken the list over and opened one more folder.
          const code = 'require(process.argv[1]).carryProjects(process.argv[2])';
          execFileSync(process.execPath, ['-e', code, MODULE, data], { windowsHide: true });
          list(app, later);
        }
        return trust.nodeFiles.read(f, max);
      },
    });
    trust.carryProjects(data);
    expect(once).toBe(true);
    expect(st(app)).toBe('yes');
    expect(st(later)).toBe('ask');
  });

  it('a disk that does not answer is waited for once', () => {
    const dirs = ['a', 'b', 'c'].map((n) => folder(n));
    list(...dirs);
    let asked = 0;
    let now = 0;
    stand({
      now: () => now,
      real: () => {
        asked++;
        now += 21_000;
        return null;
      },
    });
    trust.carryProjects(data);
    expect(asked).toBe(1);
    restore();
    for (const d of dirs) expect(st(d)).toBe('yes');
  });

  it('several processes at once leave whole files', { timeout: 60_000 }, async () => {
    const dirs = Array.from({ length: 40 }, (_, i) => folder('many', `p${i}`));
    list(...dirs);
    const go = path.join(base, 'go');
    const code = `
      const fs = require('fs');
      const [, file, data, go, ...dirs] = process.argv;
      const t = require(file);
      process.stdout.write('ready');
      while (!fs.existsSync(go));
      const bad = dirs.filter((d) => t.trustOf(data, d).st !== 'yes');
      t.sayTrust(data, t.lookAt(dirs[0]), 'yes');
      process.stdout.write(JSON.stringify(bad));
    `;
    const runs = Array.from({ length: 4 }, () => {
      const p = spawn(process.execPath, ['-e', code, MODULE, data, go, ...dirs], { windowsHide: true });
      let out = '';
      let ready = () => {};
      const started = new Promise<void>((r) => (ready = r));
      p.stdout.on('data', (b) => {
        out += String(b);
        ready();
      });
      p.stderr.on('data', (b) => (out += String(b)));
      const end = new Promise<string>((r) =>
        p.on('close', () => {
          ready();
          r(out);
        }),
      );
      return { started, end };
    });
    await Promise.all(runs.map((r) => r.started));
    fs.writeFileSync(go, '');
    expect(await Promise.all(runs.map((r) => r.end))).toEqual(Array(4).fill('ready[]'));
    expect(answers()).toHaveLength(dirs.length);
    for (const f of answers()) expect(JSON.parse(fs.readFileSync(f, 'utf8')).answer).toBe('yes');
    expect(kept().filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});

describe('the automations that were on at this computer before', () => {
  const REGISTRY = 'automations.json';
  type Entry = { project: string; on: boolean; agent?: object };
  const registry = (...entries: Entry[]) => {
    const all = entries.map((e, i) => {
      const id = `a-0000000${i}`;
      return [id, { dir: path.join(e.project || data, 'automations', id), ...e }];
    });
    fs.writeFileSync(path.join(data, REGISTRY), JSON.stringify(Object.fromEntries(all)));
  };
  const froms = () =>
    answers()
      .map((f) => String(JSON.parse(fs.readFileSync(f, 'utf8')).from))
      .sort();

  it('their folders are trusted once, whoever asks first; an answer that is there stays', () => {
    const [app, both, no] = [folder('App'), folder('Both'), folder('No')];
    say(no, 'no');
    list(both);
    registry(
      { project: app, on: true },
      { project: both, on: true },
      { project: no, on: true },
      { project: '', on: true },
    );
    expect(trust.trustOf(data, app)).toEqual({ st: 'yes', project: app, top: '' });
    expect([st(both), st(no), st(data)]).toEqual(['yes', 'no', 'ask']);
    expect(froms()).toEqual(['automation', 'list', 'person']);
    const later = folder('Later');
    registry({ project: app, on: true }, { project: later, on: true });
    trust.carryProjects(data);
    expect(st(later)).toBe('ask');
  });

  it('one that is off, that waits for the look of the person, or that only came with the files of a project is not on', () => {
    const [off, changed, came] = [folder('Off'), folder('Changed'), folder('Came')];
    const id = 'a-0000000f';
    const its = folder('Came', '.kermach', 'automations', 'automations', id);
    fs.writeFileSync(path.join(its, 'automation.json'), JSON.stringify({ model: 'sonnet', budget: 1, on: true }));
    fs.writeFileSync(path.join(came, REGISTRY), JSON.stringify({ [id]: { dir: its, project: came, on: true } }));
    registry({ project: off, on: false }, { project: changed, on: true, agent: { kind: 'edit' } });
    for (const dir of [off, changed, came]) expect(st(dir), dir).toBe('ask');
    expect(answers()).toEqual([]);
  });

  it('a damaged registry, one that is too long and entries that name no folder give nobody; the projects are taken over', () => {
    const app = folder('App');
    const auto = folder('Auto');
    registry({ project: auto, on: true });
    const good = fs.readFileSync(path.join(data, REGISTRY), 'utf8');
    const entries = { a: null, b: 1, c: { on: true }, d: { on: true, project: 5 }, e: { on: true, project: 'Auto' } };
    for (const text of [
      '',
      '{',
      'null',
      '[]',
      good.slice(0, -5),
      good + ' '.repeat(300_000),
      JSON.stringify(entries),
    ]) {
      fs.rmSync(path.join(data, 'folder-trust'), { recursive: true, force: true });
      // Of each case its own data folder: what is taken over is remembered.
      data = path.join(base, `data${count++}`);
      fs.mkdirSync(data);
      list(app);
      fs.writeFileSync(path.join(data, REGISTRY), text);
      expect([st(app), st(auto)], text.slice(0, 60)).toEqual(['yes', 'ask']);
    }
  });

  it('a registry that cannot be read starts nothing and is tried again, and the start of the program closes it', () => {
    const app = folder('App');
    const held = () =>
      stand({
        read: (f, max) => {
          if (f.endsWith(REGISTRY)) throw Object.assign(new Error('held'), { code: 'EBUSY' });
          return trust.nodeFiles.read(f, max);
        },
      });
    registry({ project: app, on: true });
    held();
    expect(trust.trustOf(data, app)).toMatchObject({ st: 'broken', why: 'list' });
    restore();
    expect(st(app)).toBe('yes');
    data = path.join(base, 'data2');
    fs.mkdirSync(data);
    registry({ project: app, on: true });
    held();
    trust.carryProjects(data, () => {}, true);
    restore();
    expect(st(app)).toBe('ask');
  });

  // The Scheduler starts it with --automation, before the program has been opened after the update.
  it('a run that comes before the first start of the program works in its project', { timeout: 120_000 }, () => {
    const app = repository('App');
    const store = require('../../plugins/automations/store.js');
    const cfg = {
      model: 'sonnet',
      budget: 1,
      repeat: { kind: 'daily', time: '10:00' },
      writeProject: true,
      notify: false,
    };
    // On since before the update: nobody was asked about the folder then.
    const id = store.create(data, { project: app, cfg, task: 'x', on: false });
    const list = path.join(data, REGISTRY);
    const were = JSON.parse(fs.readFileSync(list, 'utf8'));
    fs.writeFileSync(list, JSON.stringify({ ...were, [id]: { ...were[id], on: true } }));
    const agent = path.join(base, 'claude.js');
    fs.writeFileSync(agent, `process.stdout.write(process.cwd());`);
    const run = () => {
      const code = `require(process.argv[1]).runAutomation({ dataDir: process.argv[2], id: process.argv[3], log: () => {} }).then((c) => process.exit(c))`;
      const more = { KERMACH_DATA: data, KERMACH_PIPE: 'kermach-trust-run-test', KERMACH_CLAUDE: agent };
      const args = ['-e', code, path.join(ROOT, 'plugins', 'automations', 'run.js'), data, id];
      const r = spawnSync(process.execPath, args, { env: { ...env, ...more }, encoding: 'utf8', windowsHide: true });
      expect(r.stderr).toBe('');
      const runs = path.join(app, '.kermach', 'automations', 'automation-runs', id);
      const last = fs
        .readdirSync(runs)
        .filter((n) => /^\d/.test(n))
        .sort()
        .pop()!;
      const dir = path.join(runs, last);
      return fs
        .readdirSync(dir)
        .map((n) => fs.readFileSync(path.join(dir, n), 'utf8'))
        .join('\n');
    };
    const copies = () =>
      String(git(app, 'worktree', 'list'))
        .trim()
        .split('\n').length;
    expect(kept()).toEqual([]);
    const said = run();
    expect(said).not.toContain('git was not started');
    expect(said).toContain(`cwd: ${worktree.target(app, new Date(), `auto-${id}`).dir}`);
    expect(froms()).toEqual(['automation']);
    // The same run where the person has said no.
    say(app, 'no');
    const before = copies();
    expect(run()).toMatch(/git was not started|не доверяют|not trusted/);
    expect(copies()).toBe(before);
  });
});

describe('the helper of the tests', () => {
  it('answers for folders before the first start, which only sets the mark', () => {
    const dirs = [folder('one'), repository('two')];
    trustFolders(data, ...dirs);
    expect(kept()).toHaveLength(2);
    trust.carryProjects(data);
    expect(kept()).toHaveLength(3);
    for (const d of dirs) expect(st(d)).toBe('yes');
    expect(st(folder('three'))).toBe('ask');
  });
});
