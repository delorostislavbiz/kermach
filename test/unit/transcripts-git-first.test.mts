// What every call of git says first, in the transcripts (test/transcripts/git-first.cjs). divergence: D-105, D-106.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const work = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'kermach-git-first-')));
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
// The data folder is named before the first module of the program is loaded.
process.env.KERMACH_DATA = path.join(work, 'data');
process.env.KERMACH_PIPE = 'kermach-git-first-test';
const { adjusted, firstDifference } = req('../transcripts/replay.cjs');
const { meaning } = req('../transcripts/meaning.cjs');
const { withGitFirst } = req('../transcripts/git-first.cjs');

type Edge = { k: string; what: string; file: string; args: string[] };
type Entry = { id: string; session: string; gitFirst?: string[] };
const ENTRIES = (req('../transcripts/divergences.json') as Entry[]).filter((d) => d.gitFirst);
/** The arguments of each divergence, in the order in which the app says them. */
const FIRST: Record<string, string[]> = {
  'D-105': ['-c', 'core.fsmonitor=false'],
  'D-106': ['-c', 'safe.bareRepository=explicit'],
};
const PRE = Object.values(FIRST).flat();
const SESSIONS = ['agents', 'crooked-ipc', 'plugins', 'project-three-tabs', 'projects-window'];
const read = (session: string): Edge[] =>
  readFileSync(new URL(`../transcripts/main/${session}.jsonl`, import.meta.url), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

const compare = (session: string, now: unknown[], entries: unknown[]) =>
  firstDifference(session, meaning(withGitFirst(session, read(session), entries)), meaning(now));

describe('transcripts: what every call of git says first', () => {
  it('every session with a call of git has its entries, and they are what the app says', () => {
    const all = Object.keys(FIRST).flatMap((id) => SESSIONS.map((s) => `${id} ${s}`));
    expect(ENTRIES.map((d) => `${d.id} ${d.session}`).sort()).toEqual(all);
    req('../trusted.cjs').trustFolders(process.env.KERMACH_DATA, work);
    const said = req('../../dist/main/find-program.js').gitExe(work).pre;
    expect(said).toEqual(PRE);
    for (const d of ENTRIES) expect(d.gitFirst).toEqual(FIRST[d.id]);
  });
  it.each(SESSIONS)('%s: a call of git without them is red, and one of another program with them too', (session) => {
    const now = withGitFirst(session, read(session), ENTRIES) as Edge[];
    expect(compare(session, now, ENTRIES)).toBeNull();
    expect(compare(session, now, [])).not.toBeNull();
    for (const id of Object.keys(FIRST))
      expect(
        compare(
          session,
          now,
          ENTRIES.filter((d) => d.id !== id),
        ),
        id,
      ).not.toBeNull();
    const calls = now.flatMap((r, i) => (r.k === 'edge' && r.what === 'execFile' ? [i] : []));
    const git = calls.filter((i) => now[i].args[0] === '-c' && now[i].args[1] === PRE[1]);
    expect(git.length).toBeGreaterThan(0);
    const other = (i: number, args: string[]) => now.map((r, k) => (k === i ? { ...r, args } : r));
    for (const i of [git[0], git[git.length - 1]]) {
      const { args } = now[i];
      expect(args.slice(0, PRE.length)).toEqual(PRE);
      const rest = args.slice(PRE.length);
      const [one, two] = [PRE.slice(0, 2), PRE.slice(2)];
      // With none of them, with one only, and in another order.
      for (const said of [[], one, two, [...two, ...one]])
        expect(compare(session, other(i, [...said, ...rest]), ENTRIES), said.join(' ')).not.toBeNull();
    }
    // What stays without them is PowerShell.
    for (const i of calls.filter((k) => !git.includes(k))) {
      expect(now[i].args[0]).toBe('-NoProfile');
      expect(compare(session, other(i, [...PRE, ...now[i].args]), ENTRIES)).not.toBeNull();
    }
  });
  it('an entry with no arguments, with a step, or of a session without git is refused', () => {
    const entry = { id: 'D-105', session: 's', gitFirst: PRE };
    const on = (d: object) => () => adjusted('s', [], [], [{ ...entry, ...d }]);
    expect(on({})).not.toThrow();
    for (const d of [{ gitFirst: [] }, { gitFirst: '-c' }, { gitFirst: [''] }, { step: 'open' }, { win: 'w' }])
      expect(on(d), JSON.stringify(d)).toThrow(/"gitFirst" without its arguments/);
    expect(on({ session: undefined })).toThrow(/an entry without/);
    expect(() => withGitFirst('s', [], [entry])).toThrow(/no call of git/);
  });
});
