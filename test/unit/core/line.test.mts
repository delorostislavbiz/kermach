// `line` (core/line.ts) on its own: a client, a line and the facts of the turn give the client as it is after the line
// and an exact list of commands. What the daemon does with the list is pinned by the domain tests and by the recorded
// conversation (test/golden/transcripts); here — every branch, the order inside each list, and what is not said.
import { describe, expect, it } from 'vite-plus/test';
import { line, type Client, type LineCommand, type LineFacts, type TabView } from '../../../daemon/next/core/line.ts';
import { newTab, type Tab } from '../../../daemon/next/core/tab.ts';
import { RUNNING, type Life } from '../../../daemon/next/core/life.ts';

const SID = '11111111-2222-4333-8444-555555555555';
const KEY = 'k'.repeat(64);
const NOW = 1_700_000_000_000;

const tabOf = (meta: Record<string, unknown> = {}, o: Partial<Tab> = {}): Tab => ({
  ...newTab({
    sid: SID,
    desc: { sid: SID, title: 't', cwd: 'C:/work', file: 'shell.exe', args: [], meta },
    cols: 80,
    rows: 24,
    wake: null,
    inputAt: NOW,
  }),
  life: RUNNING,
  ...o,
});
const view = (tab: Tab): TabView => ({ tab, info: () => ({ sid: tab.sid, title: tab.desc.title, INFO: true }) });
const facts = (o: Partial<LineFacts> = {}, tab: Tab | null = tabOf()): LineFacts => ({
  now: NOW,
  version: 1,
  key: KEY,
  pid: 4242,
  hooksSettings: 'C:/hooks.json',
  codexHookArgs: ['-c', 'hooks=1'],
  stopping: false,
  sleepMin: 60,
  sleepEnv: null,
  defaultCwd: () => 'C:/home',
  home: 'C:/home',
  tab: (sid) => (tab && sid === SID ? view(tab) : undefined),
  listed: () => ['LISTED'],
  ...o,
});
const NEW: Client = { ready: false, role: '', name: '' };
const WINDOW: Client = { ready: true, role: 'client', name: 'window 1' };
/** The commands of a line of a ready client. */
const run = (msg: unknown, f: LineFacts = facts(), client: Client = WINDOW): readonly LineCommand[] => {
  const s = line(client, { _tag: 'Line', msg }, f);
  expect(s.client).toBe(client);
  return s.commands;
};

describe('the first line of a connection', () => {
  it('hello with the key: the client is ready, with its role and name; the answer says who the daemon is', () => {
    const s = line(
      NEW,
      { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 1, key: KEY, role: 'window', name: 'w1' } },
      facts(),
    );
    expect(s.client).toEqual({ ready: true, role: 'window', name: 'w1' });
    expect(s.commands).toEqual([
      {
        _tag: 'Reply',
        id: 1,
        data: { v: 1, pid: 4242, hooksSettings: 'C:/hooks.json', codexHookArgs: ['-c', 'hooks=1'] },
      },
    ]);
  });

  it('no role given: an ordinary client', () => {
    const s = line(NEW, { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 1, key: KEY } }, facts());
    expect(s.client).toEqual({ ready: true, role: 'client', name: '' });
  });

  it('the tray: whether the daemon is idle is looked at before the answer', () => {
    const s = line(NEW, { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 1, key: KEY, role: 'tray' } }, facts());
    expect(s.commands.map((c) => c._tag)).toEqual(['CheckIdle', 'Reply']);
  });

  it('anything but hello: refused, the client is not ready', () => {
    for (const msg of [{ id: 3, cmd: 'list' }, null, 'text']) {
      const s = line(NEW, { _tag: 'Line', msg }, facts());
      expect(s.client).toBe(NEW);
      expect(s.commands).toEqual([{ _tag: 'Fail', id: msg && (msg as any).id, error: 'сначала hello' }]);
    }
  });

  it('another version of the protocol: a line in the journal, the answer names the version, the connection ends', () => {
    const s = line(NEW, { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 7, key: KEY } }, facts());
    expect(s.client).toBe(NEW);
    expect(s.commands).toEqual([
      { _tag: 'Log', line: 'отказал клиенту: версия договора 7, у демона 1' },
      { _tag: 'Send', msg: { id: 1, ok: false, error: 'version', v: 1 } },
      { _tag: 'End' },
    ]);
  });

  it('a wrong key or none: refused and ended; the key itself is in no command', () => {
    const wrong = 'x'.repeat(64);
    const s = line(
      NEW,
      { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 1, key: wrong, role: 'window', name: 'w1' } },
      facts(),
    );
    expect(s.client).toBe(NEW);
    expect(s.commands).toEqual([
      { _tag: 'Log', line: 'отказал клиенту window w1: чужой ключ канала' },
      { _tag: 'Send', msg: { id: 1, ok: false, error: 'key' } },
      { _tag: 'End' },
    ]);
    const none = line(NEW, { _tag: 'Line', msg: { id: 1, cmd: 'hello', v: 1 } }, facts());
    expect(none.commands[0]).toEqual({ _tag: 'Log', line: 'отказал клиенту  : без ключа канала' });
    const all = JSON.stringify([s.commands, none.commands]);
    expect(all).not.toContain(wrong);
    expect(all).not.toContain(KEY);
  });
});

describe('a line of a ready client', () => {
  it('the daemon is stopping: only shutdown passes', () => {
    const f = facts({ stopping: true });
    for (const cmd of ['list', 'create', 'write', 'kill', 'sleep', 'nonsense'])
      expect(run({ id: 2, cmd, sid: SID }, f)).toEqual([{ _tag: 'Fail', id: 2, error: 'демон останавливается' }]);
    expect(run({ id: 2, cmd: 'shutdown' }, f).map((c) => c._tag)).toEqual(['Log', 'Reply', 'Shutdown']);
  });

  it('a command of a tab that is not there: refused with the number as it came', () => {
    for (const cmd of ['attach', 'detach', 'read', 'write', 'resize', 'update', 'kill', 'seen', 'runs'])
      expect(run({ id: 2, cmd, sid: 'nobody' })).toEqual([{ _tag: 'Fail', id: 2, error: 'нет терминала nobody' }]);
    expect(run({ id: 2, cmd: 'kill' })).toEqual([{ _tag: 'Fail', id: 2, error: 'нет терминала undefined' }]);
  });

  it('a line that is not an object throws: the daemon answers for it', () => {
    expect(() => run(null)).toThrow();
  });

  it('an unknown command', () => {
    expect(run({ id: 2, cmd: 'dance' })).toEqual([{ _tag: 'Fail', id: 2, error: 'неизвестная команда dance' }]);
    expect(run({ id: 2 })).toEqual([{ _tag: 'Fail', id: 2, error: 'неизвестная команда undefined' }]);
  });

  it('list: what the daemon lists', () => {
    expect(run({ id: 2, cmd: 'list' })).toEqual([{ _tag: 'Reply', id: 2, data: { sessions: ['LISTED'] } }]);
  });

  it('create: the folder is looked at first; no folder given — the default one; the message goes on whole', () => {
    expect(run({ id: 2, cmd: 'create', cwd: 'D:/p', file: 'x.exe', extra: 1 })).toEqual([
      { _tag: 'CheckDir', id: 2, msg: { id: 2, cmd: 'create', cwd: 'D:/p', file: 'x.exe', extra: 1 } },
    ]);
    expect(run({ id: 2, cmd: 'create', file: 'x.exe' })).toEqual([
      { _tag: 'CheckDir', id: 2, msg: { id: 2, cmd: 'create', cwd: 'C:/home', file: 'x.exe' } },
    ]);
  });

  it('shutdown: the journal says who asked, the answer goes out, then the stop', () => {
    expect(run({ id: 2, cmd: 'shutdown' })).toEqual([
      { _tag: 'Log', line: 'остановка по просьбе клиента client window 1' },
      { _tag: 'Reply', id: 2 },
      { _tag: 'Shutdown' },
    ]);
  });

  describe('sleep', () => {
    it('a new threshold: the journal, the threshold, the answer with the new number', () => {
      expect(run({ id: 2, cmd: 'sleep', min: 15 })).toEqual([
        { _tag: 'Log', line: 'порог сна вкладок Claude: 15 мин (было 60 мин), клиент client window 1' },
        { _tag: 'SleepMin', min: 15 },
        { _tag: 'Reply', id: 2, data: { min: 15, env: false } },
      ]);
      expect(run({ id: 2, cmd: 'sleep', min: 0 })[0]).toEqual({
        _tag: 'Log',
        line: 'порог сна вкладок Claude: не усыплять (было 60 мин), клиент client window 1',
      });
      expect(run({ id: 2, cmd: 'sleep', min: '5' }, facts({ sleepMin: 0 }))[0]).toEqual({
        _tag: 'Log',
        line: 'порог сна вкладок Claude: 5 мин (было не усыплять), клиент client window 1',
      });
    });

    it('the same threshold: only the answer', () => {
      expect(run({ id: 2, cmd: 'sleep', min: 60 })).toEqual([{ _tag: 'Reply', id: 2, data: { min: 60, env: false } }]);
    });

    it('the threshold of the environment wins: nothing changes, the answer says whose number it is', () => {
      expect(run({ id: 2, cmd: 'sleep', min: 15 }, facts({ sleepMin: 30, sleepEnv: 30 }))).toEqual([
        { _tag: 'Reply', id: 2, data: { min: 30, env: true } },
      ]);
    });

    it('not minutes: refused with the words of the reader of commands', () => {
      expect(run({ id: 2, cmd: 'sleep', min: 'soon' })).toEqual([
        { _tag: 'Fail', id: 2, error: 'порог сна — минуты от 0 до 1440, пришло soon' },
      ]);
    });
  });

  describe('codexHook', () => {
    it('the daemon has no hook of Codex: the answer says so, with the time of the turn', () => {
      expect(run({ id: 2, cmd: 'codexHook', file: 'codex.exe' }, facts({ codexHookArgs: [] }))).toEqual([
        {
          _tag: 'Reply',
          id: 2,
          data: { args: [], check: { args: [], state: 'off', version: '', why: 'у демона нет хука Codex', at: NOW } },
        },
      ]);
    });

    it('no program: refused', () => {
      expect(run({ id: 2, cmd: 'codexHook' })).toEqual([{ _tag: 'Fail', id: 2, error: 'нет программы Codex' }]);
    });

    it('the check: the folder given, or the home one', () => {
      expect(run({ id: 2, cmd: 'codexHook', file: 'codex.exe', pre: ['-p', 1], cwd: 'D:/p', again: true })).toEqual([
        { _tag: 'CheckCodexHook', id: 2, file: 'codex.exe', pre: ['-p', '1'], cwd: 'D:/p', again: true },
      ]);
      expect(run({ id: 2, cmd: 'codexHook', file: 'codex.exe' })).toEqual([
        { _tag: 'CheckCodexHook', id: 2, file: 'codex.exe', pre: [], cwd: 'C:/home', again: false },
      ]);
    });
  });
});

describe('a command of a tab', () => {
  it('write: the input goes to the tab, then the answer', () => {
    expect(run({ id: 2, cmd: 'write', sid: SID, data: 7 })).toEqual([
      { _tag: 'Tab', sid: SID, msg: { _tag: 'Input', data: '7' } },
      { _tag: 'Reply', id: 2 },
    ]);
  });

  it('read: the answer is written when the screen is read', () => {
    expect(run({ id: 2, cmd: 'read', sid: SID, format: 'ansi' })).toEqual([
      { _tag: 'Read', id: 2, sid: SID, format: 'ansi' },
    ]);
    expect(run({ id: 2, cmd: 'read', sid: SID })).toEqual([{ _tag: 'Read', id: 2, sid: SID, format: undefined }]);
  });

  it('attach: with a size the tab is resized first; the answer is the snapshot', () => {
    expect(run({ id: 2, cmd: 'attach', sid: SID, cols: 100, rows: 40 })).toEqual([
      { _tag: 'Tab', sid: SID, msg: { _tag: 'Resize', cols: 100, rows: 40 } },
      { _tag: 'Attach', id: 2, sid: SID },
    ]);
    expect(run({ id: 2, cmd: 'attach', sid: SID, cols: 100 })).toEqual([{ _tag: 'Attach', id: 2, sid: SID }]);
  });

  it('detach and resize', () => {
    expect(run({ id: 2, cmd: 'detach', sid: SID })).toEqual([
      { _tag: 'Detach', sid: SID },
      { _tag: 'Reply', id: 2 },
    ]);
    expect(run({ id: 2, cmd: 'resize', sid: SID, cols: 90, rows: 30 })).toEqual([
      { _tag: 'Tab', sid: SID, msg: { _tag: 'Resize', cols: 90, rows: 30 } },
      { _tag: 'Reply', id: 2 },
    ]);
  });

  it('seen: an unseen tab is marked and the windows are told; a seen one — only the answer', () => {
    expect(run({ id: 2, cmd: 'seen', sid: SID }, facts({}, tabOf({}, { unseen: true })))).toEqual([
      { _tag: 'Tab', sid: SID, msg: { _tag: 'Seen' } },
      { _tag: 'Broadcast', msg: { ev: 'seen', sid: SID } },
      { _tag: 'Reply', id: 2 },
    ]);
    expect(run({ id: 2, cmd: 'seen', sid: SID })).toEqual([{ _tag: 'Reply', id: 2 }]);
  });

  it('kill: the tree is killed; an asleep tab has no process and ends at once', () => {
    expect(run({ id: 2, cmd: 'kill', sid: SID })).toEqual([
      { _tag: 'Kill', sid: SID },
      { _tag: 'Reply', id: 2 },
    ]);
    const asleep: Life = { _tag: 'asleep', held: null };
    expect(run({ id: 2, cmd: 'kill', sid: SID }, facts({}, tabOf({}, { life: asleep })))).toEqual([
      { _tag: 'EndAsleep', sid: SID },
      { _tag: 'Reply', id: 2 },
    ]);
  });

  describe('runs', () => {
    it('the tab takes the word of the window; the answer is what the tab holds after it', () => {
      expect(run({ id: 2, cmd: 'runs', sid: SID, runs: 'claude' })).toEqual([
        { _tag: 'Tab', sid: SID, msg: { _tag: 'SetRuns', kind: 'claude' } },
        { _tag: 'Next', msg: { _tag: 'RunsSet', id: 2, sid: SID } },
      ]);
      const after = facts({}, tabOf({}, { runs: 'claude' }));
      expect(line(WINDOW, { _tag: 'RunsSet', id: 2, sid: SID }, after).commands).toEqual([
        { _tag: 'Reply', id: 2, data: { runs: 'claude' } },
      ]);
    });
  });

  describe('update', () => {
    it('each field is its own step of the tab, in the order title, color, icon, project; meta is merged into what the tab has', () => {
      const f = facts({}, tabOf({ kind: 'claude', a: 1 }));
      expect(run({ id: 2, cmd: 'update', sid: SID, project: 'p', title: 5, meta: { b: 2 }, unknown: 'x' }, f)).toEqual([
        { _tag: 'Tab', sid: SID, msg: { _tag: 'Desc', fields: { title: 5 } } },
        { _tag: 'Tab', sid: SID, msg: { _tag: 'Desc', fields: { project: 'p' } } },
        { _tag: 'Tab', sid: SID, msg: { _tag: 'Desc', fields: { meta: { kind: 'claude', a: 1, b: 2 } } } },
        { _tag: 'Next', msg: { _tag: 'Described', id: 2, sid: SID, was: 'claude', titleGiven: true } },
      ]);
    });

    it('nothing to change: still saved and told', () => {
      expect(run({ id: 2, cmd: 'update', sid: SID })).toEqual([
        { _tag: 'Next', msg: { _tag: 'Described', id: 2, sid: SID, was: '', titleGiven: false } },
      ]);
    });

    it('after the fields: a changed kind is told to the tab, a given title is marked as given by hand, then save and tell', () => {
      const codex = facts({}, tabOf({ kind: 'codex' }));
      expect(
        line(WINDOW, { _tag: 'Described', id: 2, sid: SID, was: 'claude', titleGiven: true }, codex).commands,
      ).toEqual([
        { _tag: 'Tab', sid: SID, msg: { _tag: 'KindChanged', was: 'claude' } },
        { _tag: 'Tab', sid: SID, msg: { _tag: 'Desc', fields: { titleManual: true } } },
        { _tag: 'Persist' },
        { _tag: 'Next', msg: { _tag: 'Tell', id: 2, sid: SID } },
      ]);
      expect(
        line(WINDOW, { _tag: 'Described', id: 2, sid: SID, was: 'codex', titleGiven: false }, codex).commands,
      ).toEqual([{ _tag: 'Persist' }, { _tag: 'Next', msg: { _tag: 'Tell', id: 2, sid: SID } }]);
    });

    it('told: the windows first, then the answer, both with the tab as it is now', () => {
      const session = { sid: SID, title: 't', INFO: true };
      expect(line(WINDOW, { _tag: 'Tell', id: 2, sid: SID }, facts()).commands).toEqual([
        { _tag: 'Broadcast', msg: { ev: 'updated', session } },
        { _tag: 'Reply', id: 2, data: { session } },
      ]);
    });
  });

  it('a continuation for a tab that is gone does nothing', () => {
    const gone = facts({}, null);
    for (const m of [
      { _tag: 'Described', id: 2, sid: SID, was: '', titleGiven: true },
      { _tag: 'Tell', id: 2, sid: SID },
      { _tag: 'RunsSet', id: 2, sid: SID },
    ] as const)
      expect(line(WINDOW, m, gone).commands).toEqual([]);
  });
});

describe('line is pure', () => {
  it('the same client, line and facts give the same step; nothing that came in is changed', () => {
    const freeze = <T,>(v: T): T => {
      if (v && typeof v === 'object') {
        for (const k of Object.keys(v)) freeze((v as Record<string, unknown>)[k]);
        Object.freeze(v);
      }
      return v;
    };
    const tab = freeze(tabOf({ kind: 'claude' }, { unseen: true }));
    for (const msg of [
      { id: 1, cmd: 'hello', v: 1, key: KEY },
      { id: 2, cmd: 'update', sid: SID, title: 'n', meta: { x: 1 } },
      { id: 2, cmd: 'seen', sid: SID },
      { id: 2, cmd: 'create' },
      { id: 2, cmd: 'sleep', min: 5 },
    ]) {
      for (const client of [NEW, WINDOW]) {
        const m = freeze({ _tag: 'Line' as const, msg });
        const f = facts({}, tab);
        expect(line(client, m, f)).toEqual(line(client, m, f));
      }
    }
  });
});
