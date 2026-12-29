// Unit tests of the SessionStore adapter (plan 7.2) with fakes: the write throttle, the stop flush, a failed write and
// the keeping of the file of the previous daemon.
import { describe, expect, it } from 'vite-plus/test';
import { HELD_TRIES, makeSessionStore } from '../../../daemon/next/infra/SessionStore.ts';

const FILE = 'X:/data/sessions.json';

const world = () => {
  const w = {
    now: Date.UTC(2026, 11, 2, 10, 0, 0),
    files: new Map<string, string>(),
    logs: [] as string[],
    ops: [] as string[],
    list: [] as unknown[],
    scheduled: [] as number[],
    cancelled: 0,
    failWrite: false,
    failRename: false,
    /** So many renames more are refused, as while another process holds the file. */
    held: 0,
    /** Renames that may wait for the file. */
    waited: 0,
  };
  const rename = (a: string, b: string): void => {
    if (w.failRename) throw new Error('EPERM');
    if (w.held > 0) {
      w.held--;
      throw Object.assign(new Error('EPERM: held'), { code: 'EPERM' });
    }
    w.ops.push(`rename ${a} -> ${b}`);
    w.files.set(b, w.files.get(a) as string);
    w.files.delete(a);
  };
  const store = makeSessionStore({
    file: FILE,
    log: (m) => w.logs.push(m),
    list: () => w.list,
    now: () => w.now,
    exists: (f) => w.files.has(f),
    writeFile: (f, text) => {
      if (w.failWrite) throw new Error('ENOSPC');
      w.ops.push(`write ${f}`);
      w.files.set(f, text);
    },
    rename,
    renameWaiting: (a, b) => {
      w.waited++;
      w.held = 0;
      rename(a, b);
    },
    schedule: (ms) => {
      w.scheduled.push(ms);
      return () => {
        w.cancelled++;
      };
    },
  });
  return { w, store };
};
const saved = (w: { files: Map<string, string> }): any => JSON.parse(w.files.get(FILE) as string);
/** The description of a tab as the daemon keeps it. */
const desc = (sid: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  sid,
  project: '',
  title: 't',
  color: '',
  icon: '',
  cwd: 'C:/x',
  file: 'cmd.exe',
  args: [],
  meta: {},
  createdAt: '2026-12-02T09:00:00.000Z',
  autoTitle: '',
  titleManual: false,
  ...over,
});

describe('SessionStore', () => {
  it('the first save writes at once: through a .tmp file and a rename, with the format of the legacy daemon', () => {
    const { w, store } = world();
    w.list = [desc('a')];
    store.save();
    expect(w.ops).toEqual([`write ${FILE}.tmp`, `rename ${FILE}.tmp -> ${FILE}`]);
    expect(w.files.get(FILE)).toBe(
      JSON.stringify({ v: 1, savedAt: '2026-12-02T10:00:00.000Z', sessions: [desc('a')] }, null, 2),
    );
    expect(w.scheduled).toEqual([]);
  });

  it('saves within the window become one write at its end, with the list of that moment', () => {
    const { w, store } = world();
    store.save();
    w.now += 300;
    w.list = [desc('a')];
    store.save();
    w.now += 100;
    w.list = [desc('a'), desc('b')];
    store.save();
    store.save();
    expect(w.scheduled).toEqual([700]);
    expect(saved(w).sessions).toEqual([]);
    w.now += 600;
    store.fire();
    expect(saved(w).sessions).toEqual([desc('a'), desc('b')]);
    expect(w.ops.filter((x) => x.startsWith('write')).length).toBe(2);
  });

  it('after the window a save writes at once again; after a delayed write the window starts anew', () => {
    const { w, store } = world();
    store.save();
    w.now += 1000;
    store.save();
    expect(w.scheduled).toEqual([]);
    w.now += 10;
    store.save();
    expect(w.scheduled).toEqual([990]);
    w.now += 990;
    store.fire();
    w.now += 500;
    store.save();
    expect(w.scheduled).toEqual([990, 500]);
  });

  it('flush writes the delayed save now and cancels its timer; without a delayed save it does nothing', () => {
    const { w, store } = world();
    store.flush();
    expect(w.ops).toEqual([]);
    store.save();
    w.now += 200;
    w.list = [desc('last')];
    store.save();
    store.flush();
    expect(w.cancelled).toBe(1);
    expect(saved(w).sessions).toEqual([desc('last')]);
    store.flush();
    expect(w.ops.filter((x) => x.startsWith('write')).length).toBe(2);
  });

  it('a failed write is a log line, the earlier file stays, the next save writes again', () => {
    const { w, store } = world();
    w.list = [desc('a')];
    store.save();
    w.now += 2000;
    w.list = [desc('b')];
    w.failWrite = true;
    store.save();
    expect(w.logs).toEqual([`не записал ${FILE}: Error: ENOSPC`]);
    expect(saved(w).sessions).toEqual([desc('a')]);
    w.failWrite = false;
    w.now += 2000;
    store.save();
    expect(saved(w).sessions).toEqual([desc('b')]);
  });

  it('a failed rename is a log line and the earlier file stays', () => {
    const { w, store } = world();
    w.list = [desc('a')];
    store.save();
    w.now += 2000;
    w.list = [desc('b')];
    w.failRename = true;
    store.save();
    expect(w.logs).toEqual([`не записал ${FILE}: Error: EPERM`]);
    expect(saved(w).sessions).toEqual([desc('a')]);
  });

  it('#354: the file is held for a moment and no other change comes: the last one is written by the timer, nothing in the journal', () => {
    const { w, store } = world();
    w.list = [desc('a')];
    store.save();
    w.now += 2000;
    w.list = [desc('b')];
    w.held = 2;
    store.save();
    expect(saved(w).sessions).toEqual([desc('a')]);
    expect(w.scheduled).toEqual([1000]);
    // A change that comes meanwhile goes with the same write.
    w.now += 500;
    w.list = [desc('b'), desc('c')];
    store.save();
    expect(w.scheduled).toEqual([1000]);
    w.now += 500;
    store.fire();
    expect(w.scheduled).toEqual([1000, 1000]);
    w.now += 1000;
    store.fire();
    expect(saved(w).sessions).toEqual([desc('b'), desc('c')]);
    expect(w.scheduled).toEqual([1000, 1000]);
    expect(w.logs).toEqual([]);
    expect(w.waited).toBe(0);
  });

  it('#354: the file stays held: the tries end, one line in the journal, the next change begins them anew', () => {
    const { w, store } = world();
    w.held = 1000;
    store.save();
    for (let i = 0; i < HELD_TRIES; i++) {
      expect(w.logs).toEqual([]);
      w.now += 1000;
      store.fire();
    }
    expect(w.scheduled.length).toBe(HELD_TRIES);
    expect(w.logs).toEqual([`не записал ${FILE}: Error: EPERM: held`]);
    w.held = 1;
    w.now += 5000;
    w.list = [desc('b')];
    store.save();
    w.now += 1000;
    store.fire();
    expect(saved(w).sessions).toEqual([desc('b')]);
    expect(w.logs.length).toBe(1);
  });

  it('#354: the daemon stops while a held file waits: the last write waits for the file', () => {
    const { w, store } = world();
    w.list = [desc('a')];
    w.held = 5;
    store.save();
    expect(w.files.has(FILE)).toBe(false);
    store.flush();
    expect(w.waited).toBe(1);
    expect(saved(w).sessions).toEqual([desc('a')]);
  });

  it('#354: the file of the previous daemon is held at the start: it is not lost', () => {
    const { w, store } = world();
    w.files.set(FILE, 'old');
    w.held = 5;
    store.keepPrevious();
    expect(w.files.get('X:/data/sessions.previous.json')).toBe('old');
    expect(w.logs).toEqual([]);
  });

  it('descriptions by the Schema: no line in the journal, the fields in the order of the Schema', () => {
    const { w, store } = world();
    const { sid: _sid, ...rest } = desc('a', { title: 12, meta: 'text', args: ['/c', 'x y'] });
    w.list = [{ ...rest, sid: 'a' }];
    store.save();
    expect(w.logs).toEqual([]);
    expect(saved(w).sessions).toEqual([desc('a', { title: 12, meta: 'text', args: ['/c', 'x y'] })]);
    expect(Object.keys(saved(w).sessions[0])).toEqual(Object.keys(desc('a')));
  });

  it('a description that is not by the Schema: a defect line once, and the file is written as legacy writes it', () => {
    const { w, store } = world();
    const crooked = desc('a', { env: { KEY: 'value-of-a-secret' } });
    w.list = [desc('ok'), crooked];
    store.save();
    const line =
      'ДЕФЕКТ — sessions.json не по схеме, записан как есть: SchemaError(Expected no excess property at ["sessions"][1]["env"])';
    expect(w.logs).toEqual([line]);
    // The line names the field, not its value.
    expect(w.logs.join()).not.toContain('value-of-a-secret');
    expect(w.files.get(FILE)).toBe(
      JSON.stringify({ v: 1, savedAt: '2026-12-02T10:00:00.000Z', sessions: [desc('ok'), crooked] }, null, 2),
    );
    // The same defect at the next writes is not told again.
    w.now += 2000;
    store.save();
    w.now += 2000;
    store.save();
    expect(w.logs).toEqual([line]);
    // Another defect is told.
    w.now += 2000;
    w.list = [desc('a', { sid: 5 })];
    store.save();
    expect(w.logs.length).toBe(2);
    expect(w.logs[1]).toBe(
      'ДЕФЕКТ — sessions.json не по схеме, записан как есть: SchemaError(Expected string at ["sessions"][0]["sid"])',
    );
    expect(saved(w).sessions[0].sid).toBe(5);
    // It went away and came back: told again.
    w.now += 2000;
    w.list = [desc('a')];
    store.save();
    w.now += 2000;
    w.list = [desc('a', { sid: 5 })];
    store.save();
    expect(w.logs.length).toBe(3);
  });

  it('a description with a field missing: a defect line, written as it is', () => {
    const { w, store } = world();
    w.list = [{ sid: 'a', cwd: 'C:/x' }];
    store.save();
    expect(w.logs).toEqual([
      'ДЕФЕКТ — sessions.json не по схеме, записан как есть: SchemaError(Missing key at ["sessions"][0]["project"])',
    ]);
    expect(saved(w).sessions).toEqual([{ sid: 'a', cwd: 'C:/x' }]);
  });

  it('the file of the previous daemon becomes sessions.previous.json; no file — nothing; a failure — a log line', () => {
    const { w, store } = world();
    store.keepPrevious();
    expect(w.ops).toEqual([]);
    w.files.set(FILE, 'old');
    store.keepPrevious();
    expect(w.files.get('X:/data/sessions.previous.json')).toBe('old');
    expect(w.files.has(FILE)).toBe(false);
    w.files.set(FILE, 'old2');
    w.failRename = true;
    store.keepPrevious();
    expect(w.logs).toEqual([`не переименовал ${FILE}: Error: EPERM`]);
  });
});
