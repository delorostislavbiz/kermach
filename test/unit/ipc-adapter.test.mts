// The IPC adapter of main (Migration 04 S6, docs/main-design.md §1.3-§1.5): main/ipc/adapter.ts with a stand-in ipcMain.
// - main/ipc/channels.ts, the plain table the adapter registers by, is the contract's annotations exactly;
// - the order of one call: the sender check first, its refusal value; then the payload check in report mode; then the
//   handler with the arguments as they came, and its value as it is;
// - the report line names the channel and the path, never a value, and comes at most once a second per line;
// - emit() sends a void event with no argument.
import { describe, expect, it } from 'vite-plus/test';
import { Context } from 'effect';
import { Access, groups, operations, Refusal } from '../../contract/index.ts';
import { CHANNELS } from '../../main/ipc/channels.ts';
import { createRequire } from 'node:module';

// The build of the adapter (dist/main/), as the app loads it: the adapter requires main/sender.js, and a source .js of
// main/ cannot require its siblings converted to TypeScript in S8 (app-scheme.ts) without their build.
const adapter = createRequire(import.meta.url)(
  '../../dist/main/ipc/adapter.js',
) as typeof import('../../main/ipc/adapter.ts');

const built = createRequire(import.meta.url)('../../dist/main/ipc/channels.js') as {
  CHANNELS: typeof CHANNELS;
};

type Listener = (e: any, ...args: any[]) => unknown;
const fake = () => {
  const handles = new Map<string, Listener>();
  const ons = new Map<string, Listener>();
  return {
    handles,
    ons,
    ipcMain: {
      handle: (ch: string, fn: Listener) => {
        if (handles.has(ch)) throw new Error(`second handler for ${ch}`);
        handles.set(ch, fn);
      },
      on: (ch: string, fn: Listener) => ons.set(ch, fn),
    },
  };
};
const event = (ok: boolean) => ({ ok, returnValue: undefined as unknown, sender: { id: 1 } });
const settle = () => new Promise((r) => setTimeout(r, 5));
const setup = () => {
  const f = fake();
  const lines: string[] = [];
  const checked: string[] = [];
  adapter._use({
    ipcMain: f.ipcMain,
    allowed: (e, ch) => {
      checked.push(ch);
      return e.ok;
    },
    log: (m) => lines.push(m),
    loadAfterMs: 0,
  });
  return { ...f, lines, checked };
};

describe('main/ipc/channels.ts', () => {
  it("is the contract's channels with their group, kind, argument form, access and refusal", () => {
    const fromContract: Record<string, unknown> = {};
    for (const [group, g] of Object.entries(groups)) {
      for (const rpc of g.requests.values()) {
        const op = operations().find((o) => o.tag === rpc._tag);
        const refusal = Context.get(rpc.annotations, Refusal).value;
        fromContract[rpc._tag] = {
          group,
          kind: op?.kind,
          args: op?.args,
          access: Context.get(rpc.annotations, Access),
          ...(refusal === undefined ? {} : { refusal }),
        };
      }
    }
    expect(JSON.parse(JSON.stringify(CHANNELS))).toEqual(fromContract);
  });
});

describe('main/ipc/adapter.ts', () => {
  it('checks the sender first: a refused invoke gets the refusal value and the handler does not run', async () => {
    const s = setup();
    const calls: unknown[][] = [];
    adapter.serve('projects', {
      'projects:remove': (_e, ...a) => {
        calls.push(a);
        return { ok: true };
      },
    });
    adapter.serve('terminals', { 'term:paste': () => true });
    const remove = s.handles.get('projects:remove') as Listener;
    expect(await remove(event(false), 'p1')).toEqual({ error: 'вызов не из окна программы' });
    expect(await (s.handles.get('term:paste') as Listener)(event(false), { sid: 'a', text: 't' })).toBe(false);
    expect(calls).toEqual([]);
    expect(s.checked).toEqual(['projects:remove', 'term:paste']);
    expect(await remove(event(true), 'p1')).toEqual({ ok: true });
    expect(calls).toEqual([['p1']]);
  });

  it('a handler that destructures its payload in its signature gets the refusal for a foreign page, not a throw (D-016)', () => {
    const s = setup();
    adapter.serve('terminals', { 'term:create': (_e, { kind }: { kind: string }) => ({ kind }) });
    expect((s.handles.get('term:create') as Listener)(event(false))).toEqual({ error: 'вызов не из окна программы' });
    expect(() => (s.handles.get('term:create') as Listener)(event(true))).toThrow();
  });

  // The sync channels left (S10, D-070) check their sender themselves (OWN_CHECK), so the adapter's own refusal of a sync
  // read is held on two channels added to the table here, as a sync channel of the contract would be.
  it('a sync read sets e.returnValue: the value, or its refusal; a send runs only for an allowed sender', ({
    onTestFinished,
  }) => {
    const s = setup();
    let sent = 0;
    // The table of the build, which the adapter under test reads.
    const table = built.CHANNELS as unknown as Record<string, unknown>;
    const added = { group: 'settings', kind: 'sync', args: 'none', access: 'app' };
    table['test:one'] = { ...added, refusal: null };
    table['test:list'] = { ...added, refusal: [] };
    onTestFinished(() => {
      delete table['test:one'];
      delete table['test:list'];
    });
    const handlers = { 'test:one': () => ({ id: 'x' }), 'test:list': () => [1] };
    adapter.serve('settings', handlers as Parameters<typeof adapter.serve<'settings'>>[1]);
    adapter.serve('projects', {
      'projects:open': () => {
        sent++;
      },
    });
    const e1 = event(true);
    (s.ons.get('test:one') as Listener)(e1);
    expect(e1.returnValue).toEqual({ id: 'x' });
    const e2 = event(false);
    (s.ons.get('test:one') as Listener)(e2);
    expect(e2.returnValue).toBe(null);
    const e3 = event(false);
    (s.ons.get('test:list') as Listener)(e3);
    expect(e3.returnValue).toEqual([]);
    expect((s.ons.get('projects:open') as Listener)(event(false), 'p')).toBe(undefined);
    expect(sent).toBe(0);
    (s.ons.get('projects:open') as Listener)(event(true), 'p');
    expect(sent).toBe(1);
  });

  it("returns the handler's value as it is: a promise of a send (term:seen) and a throw are not caught", async () => {
    const s = setup();
    adapter.serve('terminals', {
      'term:seen': async () => {
        throw new Error('later');
      },
      'term:close': () => {
        throw new Error('now');
      },
    });
    await expect((s.ons.get('term:seen') as Listener)(event(true), { sid: 'a' })).rejects.toThrow('later');
    expect(() => (s.handles.get('term:close') as Listener)(event(true), { sid: 'a' })).toThrow('now');
  });

  it('leaves the sender check to the handler for the channels of OWN_CHECK', () => {
    const s = setup();
    adapter.serve('plugins', { 'plugin:call': (_e, id) => ({ id }) });
    adapter.serve('windows', { 'storage:legacy': () => null });
    expect((s.handles.get('plugin:call') as Listener)(event(false), 'git', 'status', [])).toEqual({ id: 'git' });
    const e = event(false);
    (s.ons.get('storage:legacy') as Listener)(e);
    expect(e.returnValue).toBe(null);
    expect(s.checked).toEqual([]);
    expect(Object.keys(adapter.OWN_CHECK).every((c) => c in CHANNELS)).toBe(true);
  });

  it('refuses at registration a channel the group lacks, a second registration, and the data plane outside serveRaw', () => {
    setup();
    // @ts-expect-error a channel the contract lacks
    expect(() => adapter.serve('projects', { 'projects:nope': () => 1 })).toThrow(/нет в договоре/);
    // @ts-expect-error a channel of another group
    expect(() => adapter.serve('projects', { 'term:list': () => 1 })).toThrow(/из группы terminals/);
    adapter.serve('projects', { 'projects:list': () => 1 });
    expect(() => adapter.serve('projects', { 'projects:list': () => 1 })).toThrow(/уже зарегистрирован/);
    expect(() => adapter.serve('terminals', { 'term:write': () => 1 })).toThrow(/serveRaw/);
    adapter.serveRaw('term:write', () => 1);
    expect(adapter.registered().get('term:write')).toBe('send');
    expect(adapter.missing().invoke).not.toContain('projects:list');
    expect(adapter.missing().invoke).toContain('projects:add');
  });

  it('reports a payload that does not fit, with the path and never a value, and still calls the handler (D-017)', async () => {
    const s = setup();
    const got: unknown[] = [];
    adapter.serve('terminals', { 'term:create': (_e, o) => got.push(o) });
    adapter.serve('settings', { 'apikey:save': (_e, o) => got.push(o) });
    const create = s.handles.get('term:create') as Listener;
    create(event(true), { kind: 'shell', cols: 'SECRET-COLS', rows: 2 });
    (s.handles.get('apikey:save') as Listener)(event(true), 'sk-ant-SECRET');
    // The checker loads after the call's answer.
    expect(s.lines).toEqual([]);
    await settle();
    expect(got).toEqual([{ kind: 'shell', cols: 'SECRET-COLS', rows: 2 }, 'sk-ant-SECRET']);
    expect(s.lines).toEqual([
      'вызов term:create: данные не по договору (cols: Expected number) — обработан как пришёл',
      'вызов apikey:save: данные не по договору ([0]: Expected object) — обработан как пришёл',
    ]);
    expect(s.lines.join('\n')).not.toMatch(/SECRET/);
    // The same line again within a second: not written; another line of the same channel: written.
    create(event(true), { kind: 'shell', cols: 'x', rows: 2 });
    create(event(true), 7);
    expect(s.lines.slice(2)).toEqual([
      'вызов term:create: данные не по договору (аргумент: Expected object) — обработан как пришёл',
    ]);
    // A payload that fits, and a refused call: nothing.
    create(event(true), { kind: 'shell', cols: 80, rows: 24, opts: { extra: 1 } });
    create(event(false), 7);
    expect(s.lines).toHaveLength(3);
  });

  // divergence: D-036
  it("checks the new-page channels (access 'next') with allowedNext before the payload: a legacy page's crooked call writes one line", async () => {
    const f = fake();
    const lines: string[] = [];
    const checked: string[] = [];
    const legacy = { page: 'legacy', returnValue: undefined as unknown, sender: { id: 1 } };
    const next = { page: 'next', returnValue: undefined as unknown, sender: { id: 1 } };
    // The sender check as main/sender.ts does it: a legacy page passes allowed, and allowedNext refuses it with its line.
    adapter._use({
      ipcMain: f.ipcMain,
      allowed: (_e, ch) => {
        checked.push(`allowed ${ch}`);
        return true;
      },
      allowedNext: (e, ch) => {
        checked.push(`allowedNext ${ch}`);
        if (e.page === 'next') return true;
        lines.push(`вызов ${ch} отклонён (не новая страница, window 1): kermach-app://app/renderer/index.html`);
        return false;
      },
      log: (m) => lines.push(m),
      loadAfterMs: 0,
    });
    const got: unknown[] = [];
    adapter.serve('settings', { 'prefs:set': (_e, p) => got.push(p) as never });
    adapter.serve('projects', { 'projects:remove': () => ({ ok: true }) });
    const set = f.handles.get('prefs:set') as Listener;
    expect(await set(legacy, 7)).toEqual({ error: 'вызов не из окна программы' });
    await settle();
    expect(got).toEqual([]);
    expect(lines).toEqual([
      'вызов prefs:set отклонён (не новая страница, window 1): kermach-app://app/renderer/index.html',
    ]);
    // A new page passes, and its crooked payload is reported as before (D-017).
    await set(next, 8);
    await settle();
    expect(got).toEqual([8]);
    expect(lines.slice(1)).toEqual([
      'вызов prefs:set: данные не по договору ([0]: Expected object) — обработан как пришёл',
    ]);
    // A channel of access 'app' still goes by allowed alone.
    await (f.handles.get('projects:remove') as Listener)(legacy, 'p1');
    expect(checked).toEqual(['allowedNext prefs:set', 'allowedNext prefs:set', 'allowed projects:remove']);
  });

  it('does not check the raw data plane', async () => {
    const s = setup();
    adapter.serveRaw('term:resize', () => undefined);
    (s.ons.get('term:resize') as Listener)(event(true), 7);
    await settle();
    expect(s.lines).toEqual([]);
  });

  it('emit() sends a void event with no argument and a payload as it is', () => {
    const sent: unknown[][] = [];
    const wc = { send: (...a: unknown[]) => sent.push(a) };
    adapter.emit(wc, 'term:changed');
    adapter.emit(wc, 'term:data', { sid: 's', data: 'd' });
    adapter.emit(wc, 'term:exit', { sid: 's', code: 0, state: 'exited' });
    adapter.emit(wc, 'term:attached', { sid: 's' });
    // @ts-expect-error a void event takes no payload
    adapter.emit(wc, 'term:lost', 1);
    expect(sent.slice(0, 4)).toEqual([
      ['term:changed'],
      ['term:data', { sid: 's', data: 'd' }],
      ['term:exit', { sid: 's', code: 0, state: 'exited' }],
      ['term:attached', { sid: 's' }],
    ]);
  });
});
