// Calls of a page with arguments that make no sense: nothing, a number, null, an object, 100 000 characters. The program
// refuses each one and leaves everything as it was: no file written, the list of projects the same, no program, window or
// dialog opened, nothing asked of the daemon that holds the tabs. So a wrong call cannot cost a person their work.
// The handlers are the program's own (the build of main), over the stand of test/main-domain/whole-stand.ts.
// What a page that is not the program's gets is in test/main-domain/sender-check.test.mts.
import './test-names.ts';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { fromWindow, wholeStand } from '../main-domain/whole-stand.ts';

type Stand = Awaited<ReturnType<typeof wholeStand>>;
let stand: Stand;
beforeAll(async () => {
  stand = await wholeStand();
});
afterAll(() => stand?.end());

const LONG = 'x'.repeat(100_000);
const BAD: [string, unknown][] = [
  ['nothing', undefined],
  ['a number', 7],
  ['null', null],
  ['an object', { crooked: true }],
  ['100 000 characters', LONG],
];
const text = expect.stringMatching(/./);
const ERROR = { error: text };
const NOT_OK = { ok: false, error: text };
/** The arguments of a call with the bad value in them. */
type Wrap = (v: unknown) => unknown[];
const only: Wrap = (v) => [v];
const key =
  (name: string, more: object = {}): Wrap =>
  (v) => [{ ...more, [name]: v }];
const command =
  (plugin: string, cmd: string, more: unknown[] = []): Wrap =>
  (v) => [plugin, cmd, [v, ...more]];
/** A document: in place of null, a real one of the project that no window has opened. */
const unopened =
  (cmd: string, ...more: unknown[]): Wrap =>
  (v) => ['markdown', cmd, [v === null ? path.join(stand.dir, 'a.md') : v, ...more]];

/** The channel, the window that calls it, the refusal, and where the bad value stands in the call. */
const TABLE: [channel: string, page: 'projects' | 'project', refusal: unknown, args?: Wrap][] = [
  ['projects:add', 'projects', ERROR],
  ['projects:create', 'projects', { field: 'name', error: text }],
  ['projects:update', 'projects', ERROR, (v) => [v, { name: 'new' }]],
  ['projects:update', 'projects', ERROR, (v) => [stand.project.id, v]],
  ['projects:remove', 'projects', ERROR],
  ['projects:canCopy', 'projects', false],
  ['projects:copy', 'projects', ERROR],
  ['projects:isCopy', 'projects', false],
  ['projects:removeCopy', 'projects', ERROR],
  ['projects:canHistory', 'projects', false],
  ['projects:enableHistory', 'projects', ERROR],
  ['projects:collapse', 'projects', ERROR, (v) => [v, true]],
  ['projects:mode', 'projects', ERROR],
  ['projects:open', 'projects', undefined],
  ['projects:section', 'projects', ERROR],
  ['projects:groupAdd', 'projects', ERROR],
  ['projects:groupRename', 'projects', ERROR, (v) => [v, 'new']],
  ['projects:groupRename', 'projects', ERROR, (v) => ['g1', v]],
  ['projects:groupMove', 'projects', ERROR, (v) => [v, 1]],
  ['projects:groupPlace', 'projects', ERROR],
  ['projects:groupRemove', 'projects', ERROR],
  ['projects:setGroup', 'projects', ERROR, (v) => [v, 'g1']],
  ['settings:dir', 'projects', ERROR, (v) => [v, '']],
  ['tabIcons:add', 'projects', { error: expect.stringMatching(/^(bad|big)$/) }],
  ['layout:set', 'project', ERROR],
  ['term:create', 'project', ERROR, key('kind')],
  ['term:attach', 'project', ERROR, key('sid')],
  ['term:update', 'project', ERROR, key('sid', { fields: { title: 'new' } })],
  ['term:update', 'project', ERROR, key('fields', { sid: 's1' })],
  ['term:hide', 'project', ERROR, key('sid')],
  ['term:unhide', 'project', ERROR, key('sid')],
  ['term:warm', 'project', ERROR, key('sid', { on: true })],
  ['term:ctxWin', 'project', ERROR, key('value', { sid: 's1' })],
  ['term:restart', 'project', ERROR, key('sid')],
  ['term:reorder', 'project', ERROR, key('sids')],
  ['term:close', 'project', { ok: true }, key('sid')],
  ['term:paste', 'project', false, key('sid', { text: 'x' })],
  ['term:image', 'project', { missing: true }, key('sid', { n: 1 })],
  ['term:write', 'project', undefined, key('sid', { data: 'x\r' })],
  ['plugin:call', 'project', ERROR, (v) => [v, 'list', []]],
  ['plugin:call', 'project', ERROR, command('browser', 'browser:shot')],
  ['plugin:call', 'project', ERROR, command('browser', 'browser:pick', [true])],
  ['plugin:call', 'project', ERROR, command('browser', 'browser:view', ['mobile'])],
  ['plugin:call', 'project', NOT_OK, command('markdown', 'markdown:resolve')],
  ['plugin:call', 'project', { ok: true, has: false }, command('markdown', 'markdown:has')],
  ['plugin:call', 'project', NOT_OK, unopened('markdown:read')],
  ['plugin:call', 'project', NOT_OK, unopened('markdown:save', 'text')],
  ['plugin:call', 'project', NOT_OK, command('markdown', 'markdown:create')],
  ['plugin:call', 'project', NOT_OK, unopened('markdown:image', 'a.png')],
];

describe('a call with arguments that make no sense is refused and changes nothing', () => {
  for (const [ch, page, refusal, args = only] of TABLE) {
    const where = JSON.stringify(args === only ? ['…'] : callText(args));
    it(`${ch} ${where}`, async () => {
      const sender = page === 'projects' ? stand.fromProjects() : fromWindow(stand.window);
      const before = stand.trace();
      for (const [what, v] of BAD) {
        expect(await stand.call(ch, sender, ...args(v)), what).toEqual(refusal);
        expect(stand.trace(), what).toEqual(before);
      }
    });
  }

  it('the tab channels with no argument at all: an error, and nothing is started', async () => {
    const before = stand.trace();
    const tabs = [...stand.handlers.keys()].filter((ch) =>
      TABLE.some((row) => row[0] === ch && ch.startsWith('term:')),
    );
    expect(tabs.length).toBeGreaterThan(10);
    for (const ch of tabs) await expect(stand.call(ch, fromWindow(stand.window)), ch).rejects.toThrow();
    expect(stand.trace()).toEqual(before);
  });

  it('the tab channels from a window without a project: an error, also for a tab that is there', async () => {
    const before = stand.trace();
    const tabs = TABLE.filter(
      ([ch, , refusal]) => ch.startsWith('term:') && (refusal === ERROR || ch === 'term:close'),
    );
    for (const [ch] of tabs)
      expect(await stand.call(ch, stand.fromProjects(), { sid: 's1', kind: 'claude', sids: ['s1'] }), ch).toEqual(
        ERROR,
      );
    expect(stand.trace()).toEqual(before);
  });

  it('settings:set keeps every setting', async () => {
    const sender = stand.fromProjects();
    const kept = await stand.call('settings:get', sender);
    for (const [what, v] of BAD) expect(await stand.call('settings:set', sender, v), what).toEqual(kept);
  });

  it('with nothing downloaded there is no update to install', async () => {
    const before = stand.trace();
    for (const ch of ['update:download', 'update:install'])
      expect(await stand.call(ch, fromWindow(stand.window), 7), ch).toEqual({ error: 'nofile' });
    expect(stand.trace()).toEqual(before);
  });
});

/** The call of a row for its title: the bad value as `…`; the project is not there yet. */
function callText(args: Wrap): unknown {
  try {
    return args('…');
  } catch {
    return ['the project', '…'];
  }
}
