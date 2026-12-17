// A tab of term:list and term:create from its real maker (main/terminals/tab-view.ts, the build as the app loads it),
// decoded with the contract. The baselines have only live tabs, and as JSON, where a field that is `undefined` is gone.
// The page gets a structured clone: the field is there. So the clone is what is decoded here, an unknown key an error.
import '../unit/test-names.ts';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { misfit } from './projects-window-harness.ts';

const require = createRequire(import.meta.url);
const view = require('../../dist/main/terminals/tab-view.js') as typeof import('../../main/terminals/tab-view.ts');
const { notices } = require('../../dist/main/terminals/state.js') as typeof import('../../main/terminals/state.ts');

const DIR = 'C:\\work';
const UUID = '0b0e7a52-5f0c-4f39-9a0e-0d0a5c1f7a11';
/** A tab of the file of the project (main/tabs.ts): as it is written by hand at least, and with every field. */
const SAVED = { sid: 's1', kind: 'shell', title: 'Terminal', color: '#8D91A5', icon: 'terminal' };
const FULL = {
  ...SAVED,
  kind: 'claude',
  claudeSessionId: UUID,
  createdAt: '2026-12-17T10:00:00.000Z',
  bypass: '1',
  hidden: '1',
  warm: '1',
  ctxWin: '200000',
};
/** A live terminal as the daemon lists it. */
const LIVE = {
  sid: 's2',
  title: 'Claude',
  color: '',
  icon: '',
  pid: 42,
  project: DIR,
  createdAt: '2026-12-17T10:00:00.000Z',
  state: 'waiting',
  stateAt: '2026-12-17T10:00:01.000Z',
  meta: {
    kind: 'claude',
    claudeSessionId: UUID,
    bypass: '1',
    hidden: true,
    warm: '1',
    ctxWin: '200000',
    ctxRun: '400000',
  },
  warmLast: { how: 'sent', why: '', at: 1 },
  hook: { event: 'PermissionRequest', tool: 'Bash', what: 'ls' },
  reply: { ask: 'Go on?' },
};

const answer = (session: unknown) => structuredClone({ sessions: [session] });

describe('a tab of term:list fits the contract, with nothing left out', () => {
  afterEach(() => notices.clear());

  it('a tab of the file without a live terminal: no pid, and the words of main', () => {
    const tab = view.pickSaved(SAVED, DIR);
    expect(tab).toMatchObject({ alive: false, failed: false, pid: undefined });
    expect(tab.notice).not.toBe('');
    expect(misfit('term:list', answer(tab))).toBe('');
    expect(misfit('term:list', answer(view.pickSaved(FULL, DIR)))).toBe('');
  });

  it('a tab that did not start', () => {
    notices.set('s1', 'no such folder');
    const tab = view.pickSaved(SAVED, DIR);
    expect(tab).toMatchObject({ failed: true, notice: 'no such folder' });
    expect(misfit('term:list', answer(tab))).toBe('');
  });

  it('a tab that waits for its start', () => {
    const tab = view.pickConnecting(SAVED, DIR);
    expect(tab).toMatchObject({ connecting: true, failed: false });
    expect(misfit('term:list', answer(tab))).toBe('');
  });

  it('a live tab, with few fields and with all', () => {
    const optional = ['meta', 'warmLast', 'hook', 'reply', 'stateAt'];
    const few = Object.fromEntries(Object.entries(LIVE).filter(([key]) => !optional.includes(key)));
    expect(misfit('term:list', answer(view.pickLive({ ...few, meta: { kind: 'shell' } })))).toBe('');
    const tab = view.pickLive(LIVE);
    expect(tab).toMatchObject({ bypass: true, warm: true, ctxRun: '400000', hook: { tool: 'Bash' } });
    expect(misfit('term:list', answer(tab))).toBe('');
    expect(misfit('term:list', answer({ ...tab, runs: 'codex' }))).toBe('');
    expect(misfit('term:create', structuredClone({ session: tab }))).toBe('');
  });
});
