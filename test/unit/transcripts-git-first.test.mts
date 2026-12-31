// What every call of git says first, in the transcripts (test/transcripts/git-first.cjs). divergence: D-105.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';

const req = createRequire(import.meta.url);
const { adjusted, firstDifference } = req('../transcripts/replay.cjs');
const { meaning } = req('../transcripts/meaning.cjs');
const { withGitFirst } = req('../transcripts/git-first.cjs');

type Edge = { k: string; what: string; file: string; args: string[] };
type Entry = { id: string; session: string; gitFirst?: string[] };
const ENTRIES = (req('../transcripts/divergences.json') as Entry[]).filter((d) => d.gitFirst);
const PRE = ['-c', 'core.fsmonitor=false'];
const SESSIONS = ['agents', 'crooked-ipc', 'plugins', 'project-three-tabs', 'projects-window'];
const read = (session: string): Edge[] =>
  readFileSync(new URL(`../transcripts/main/${session}.jsonl`, import.meta.url), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));

const compare = (session: string, now: unknown[], entries: unknown[]) =>
  firstDifference(session, meaning(withGitFirst(session, read(session), entries)), meaning(now));

describe('transcripts: what every call of git says first', () => {
  it('every session with a call of git has its entry, and it is what the app says', () => {
    expect(ENTRIES.map((d) => `${d.id} ${d.session}`).sort()).toEqual(SESSIONS.map((s) => `D-105 ${s}`));
    const said = req('../../dist/main/find-program.js').gitExe().pre;
    expect(said).toEqual(PRE);
    for (const d of ENTRIES) expect(d.gitFirst).toEqual(PRE);
  });
  it.each(SESSIONS)('%s: a call of git without them is red, and one of another program with them too', (session) => {
    const now = withGitFirst(session, read(session), ENTRIES) as Edge[];
    expect(compare(session, now, ENTRIES)).toBeNull();
    expect(compare(session, now, [])).not.toBeNull();
    const calls = now.flatMap((r, i) => (r.k === 'edge' && r.what === 'execFile' ? [i] : []));
    const git = calls.filter((i) => now[i].args[0] === '-c' && now[i].args[1] === PRE[1]);
    expect(git.length).toBeGreaterThan(0);
    const other = (i: number, args: string[]) => now.map((r, k) => (k === i ? { ...r, args } : r));
    for (const i of [git[0], git[git.length - 1]])
      expect(compare(session, other(i, now[i].args.slice(2)), ENTRIES)).not.toBeNull();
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
