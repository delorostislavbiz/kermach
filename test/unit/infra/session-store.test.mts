// Unit tests of the SessionStore adapter (plan 7.2) with fakes: the write throttle, the stop flush, a failed write and
// the keeping of the file of the previous daemon.
import { describe, expect, it } from 'vite-plus/test';
import { makeSessionStore } from '../../../daemon/next/infra/SessionStore.ts';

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
    rename: (a, b) => {
      if (w.failRename) throw new Error('EPERM');
      w.ops.push(`rename ${a} -> ${b}`);
      w.files.set(b, w.files.get(a) as string);
      w.files.delete(a);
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

describe('SessionStore', () => {
  it('the first save writes at once: through a .tmp file and a rename, with the format of the legacy daemon', () => {
    const { w, store } = world();
    w.list = [{ sid: 'a', cwd: 'C:/x' }];
    store.save();
    expect(w.ops).toEqual([`write ${FILE}.tmp`, `rename ${FILE}.tmp -> ${FILE}`]);
    expect(w.files.get(FILE)).toBe(
      JSON.stringify({ v: 1, savedAt: '2026-12-02T10:00:00.000Z', sessions: [{ sid: 'a', cwd: 'C:/x' }] }, null, 2),
    );
    expect(w.scheduled).toEqual([]);
  });

  it('saves within the window become one write at its end, with the list of that moment', () => {
    const { w, store } = world();
    store.save();
    w.now += 300;
    w.list = [{ sid: 'a' }];
    store.save();
    w.now += 100;
    w.list = [{ sid: 'a' }, { sid: 'b' }];
    store.save();
    store.save();
    expect(w.scheduled).toEqual([700]);
    expect(saved(w).sessions).toEqual([]);
    w.now += 600;
    store.fire();
    expect(saved(w).sessions).toEqual([{ sid: 'a' }, { sid: 'b' }]);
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
    w.list = [{ sid: 'last' }];
    store.save();
    store.flush();
    expect(w.cancelled).toBe(1);
    expect(saved(w).sessions).toEqual([{ sid: 'last' }]);
    store.flush();
    expect(w.ops.filter((x) => x.startsWith('write')).length).toBe(2);
  });

  it('a failed write is a log line, the earlier file stays, the next save writes again', () => {
    const { w, store } = world();
    w.list = [{ sid: 'a' }];
    store.save();
    w.now += 2000;
    w.list = [{ sid: 'b' }];
    w.failWrite = true;
    store.save();
    expect(w.logs).toEqual([`не записал ${FILE}: Error: ENOSPC`]);
    expect(saved(w).sessions).toEqual([{ sid: 'a' }]);
    w.failWrite = false;
    w.now += 2000;
    store.save();
    expect(saved(w).sessions).toEqual([{ sid: 'b' }]);
  });

  it('a failed rename is a log line and the earlier file stays', () => {
    const { w, store } = world();
    w.list = [{ sid: 'a' }];
    store.save();
    w.now += 2000;
    w.list = [{ sid: 'b' }];
    w.failRename = true;
    store.save();
    expect(w.logs).toEqual([`не записал ${FILE}: Error: EPERM`]);
    expect(saved(w).sessions).toEqual([{ sid: 'a' }]);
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
