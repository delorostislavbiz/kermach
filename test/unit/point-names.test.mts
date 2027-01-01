// The restore points that the program itself makes have a name in the language of the program: "History enabled", "Before
// rollback", and the two around a copy of a project. Real git in a folder of its own.
import { afterAll, afterEach, describe, expect, it } from 'vite-plus/test';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeFolder } from '../remove-folder.ts';

const require = createRequire(import.meta.url);
const guard = require('../guard.cjs');
// The person's answers about the folders are read here, not on this computer. The program looks for this folder once.
const answers = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-point-answers-'));
afterAll(() => removeFolder(answers));
process.env.KERMACH_PIPE = guard.mintPipe('test');
process.env.KERMACH_DATA = answers;
const settings = require('../../dist/main/settings.js');
const i18n = require('../../dist/main/i18n.js');
const worktree = require('../../dist/main/worktree.js') as typeof import('../../main/worktree.ts');
const { enable } = require('../../plugins/git/enable.js');
const rollback = require('../../plugins/git/rollback.js');
const points = require('../../plugins/git/points.js');
const { trustFolders } = require('../trusted.cjs');

const NAMES = {
  en: ['History enabled', 'Before rollback', 'Before the copy idea', 'Before merging the copy idea'],
  uk: ['Історію ввімкнено', 'Перед відкатом', 'Перед копією idea', 'Перед злиттям копії idea'],
  de: ['Verlauf eingeschaltet', 'Vor dem Zurücksetzen', 'Vor der Kopie idea', 'Vor dem Zusammenführen der Kopie idea'],
  ru: ['История включена', 'Перед откатом', 'Перед копией idea', 'Перед слиянием копии idea'],
};

describe('the names of the restore points that the program makes', () => {
  let root = '';
  afterEach(() => removeFolder(root));

  it.each(Object.entries(NAMES))('language %s', { timeout: 60_000 }, async (lang, names) => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'kermach-point-names-'));
    const data = path.join(root, 'data');
    const dir = path.join(root, 'project');
    fs.mkdirSync(data);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ lang }));
    settings.load(data);
    i18n.init({ dataDir: data, log: () => {} });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true });
    const put = (text: string) => fs.writeFileSync(path.join(dir, 'a.txt'), text);
    const labels = async () => ((await points.list(dir)) as { label: string }[]).map((p) => p.label);

    put('1\n');
    git('init', '-q');
    trustFolders(answers, dir);
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    git('add', '-A');
    git('commit', '-qm', 'first');
    expect(await enable(dir)).toMatchObject({ ok: true });
    expect(await labels()).toEqual([names[0]]);

    put('2\n');
    await rollback.restore(dir, 1);
    expect(await labels()).toEqual([names[1], names[0]]);
    // The question before a rollback calls the point by the same name.
    expect(i18n.t('git.pered', '')).toContain(`«${names[1]}»`);

    put('3\n');
    const made = await worktree.create(dir, { name: 'idea' });
    if ('error' in made) throw new Error(made.error);
    expect((await labels())[0]).toBe(names[2]);

    const copy = made.path;
    fs.writeFileSync(path.join(copy, 'b.txt'), 'b\n');
    execFileSync('git', ['add', '-A'], { cwd: copy, stdio: 'pipe', windowsHide: true });
    execFileSync('git', ['commit', '-qm', 'work'], { cwd: copy, stdio: 'pipe', windowsHide: true });
    put('1\n');
    fs.writeFileSync(path.join(dir, 'c.txt'), 'c\n');
    expect(await worktree.mergeCopy(dir, { name: 'idea', path: copy, branch: made.branch })).not.toHaveProperty(
      'error',
    );
    expect((await labels())[0]).toBe(names[3]);
  });
});
