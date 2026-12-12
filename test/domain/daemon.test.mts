// Domain tests (plan 03 S3): the daemon program on test services. They pin the behaviour that exists today and that
// the next steps (tab Scope, rules on the clock, the pure `update`) must keep. Each test starts its own world.
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { Exit } from 'effect';
import { KEY, HOOK_TOKEN, PROTOCOL, SESSIONS_FILE, startDaemon, tab, type World } from './harness.ts';

let w: World;
// The trace of every test is pinned (plan 03 S7): a step that only moves decisions must not change it.
afterEach(async () => {
  if (w) expect(await w.traced()).toMatchSnapshot();
  await w?.dispose();
});

const PREVIOUS = SESSIONS_FILE.replace(/\.json$/, '.previous.json');
const old = { [SESSIONS_FILE]: '{"v":1,"sessions":[{"title":"from the last run"}]}' };

describe('start: nothing is written before the pipe is taken', () => {
  it('the pipe is taken by another daemon → no key, no hook settings, the session file untouched, a clean end', async () => {
    w = await startDaemon({ pipe: 'busy', files: old });
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
    expect(w.disk.keys).toEqual([]);
    expect(w.disk.hookSettings).toEqual([]);
    expect([...w.disk.files.keys()]).toEqual([SESSIONS_FILE]);
    expect(w.serving).toBe(0);
    expect(() => w.connect()).toThrow();
  });

  it('a daemon answers on the legacy pipe → the same, and the pipe is not even tried', async () => {
    w = await startDaemon({ legacyAlive: true, files: old });
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
    expect(w.disk.keys).toEqual([]);
    expect(w.disk.hookSettings).toEqual([]);
    expect([...w.disk.files.keys()]).toEqual([SESSIONS_FILE]);
    expect(() => w.connect()).toThrow();
  });

  it('the pipe is ours → the previous sessions are kept, the key and the hook settings are written once', async () => {
    w = await startDaemon({ files: old, missingScripts: ['mem:/daemon/codex-hook.js'] });
    expect(w.ended()).toBe(null);
    expect(w.disk.keys).toEqual([KEY]);
    expect(w.disk.hookSettings).toEqual([4321]);
    expect([...w.disk.files.keys()]).toEqual([PREVIOUS]);
    expect(w.disk.files.get(PREVIOUS)).toBe(old[SESSIONS_FILE]);
    expect(w.serving).toBe(1);
    expect(w.logs[0]).toBe(`слушаю mem:/pipe, версия договора ${PROTOCOL}; режим test, папка mem:/, родитель 1`);
    expect(w.logs).toContain('нет файла mem:/daemon/codex-hook.js — хуки с ним не заработают');
    expect(w.logs).toContain('приёмник хуков: 127.0.0.1:4321, файл настроек mem:/hooks-settings.json');
    // Neither secret is ever logged.
    expect(w.logs.join('\n')).not.toContain(KEY);
    expect(w.logs.join('\n')).not.toContain(HOOK_TOKEN);
  });

  // divergence: D-013 (docs/answers-03-r32.md §1). Legacy logs the failed write and serves with a key nobody has.
  it('the key cannot be written (D-013) → the daemon does not serve, frees the pipe and ends with 1; a second start serves', async () => {
    w = await startDaemon({ keyFails: 'EPERM' });
    await w.until('the daemon ends', () => w.ended() !== null);
    const end = w.ended()!;
    expect(Exit.isSuccess(end) ? end.value : end).toBe(1);
    expect(w.disk.keys).toEqual([]);
    expect(w.serving).toBe(0);
    expect(w.logs).toContain('не записал ключ канала mem:/daemon.key: EPERM — окна не подключатся — выхожу');
    expect(w.logs.some((l) => l.startsWith('слушаю '))).toBe(false);
    // The pipe is freed: no client reaches this daemon, so no hello is ever answered by it.
    expect(() => w.connect()).toThrow();
    expect(w.logs.join('\n')).not.toContain(KEY);
    expect(await w.traced()).toMatchSnapshot();
    await w.dispose();

    // The window's start logic (D-002) starts another daemon: its key goes on disk and it answers hello.
    w = await startDaemon();
    expect(w.disk.keys).toEqual([KEY]);
    expect(w.serving).toBe(1);
    expect(await w.connect().hello()).toMatchObject({ ok: true });
  });

  // divergence: D-013. A rename that Windows refused and the retry wrote: one journal line, so that a day of the soak
  // shows whether the retry was ever needed. One try → no line.
  it('the key is written at the third try (D-013) → one line «ключ канала записан с 3-й попытки (EPERM)», then it serves', async () => {
    w = await startDaemon({ keyTries: 3 });
    expect(w.disk.keys).toEqual([KEY]);
    expect(w.serving).toBe(1);
    expect(w.logs[0]).toBe('ключ канала записан с 3-й попытки (EPERM)');
    expect(w.logs[1]).toMatch(/^слушаю /);
    expect(await w.connect().hello()).toMatchObject({ ok: true });
  });

  it('the hook receiver got no port → no hook settings, hello says so', async () => {
    w = await startDaemon({ hookPort: 0 });
    expect(w.disk.hookSettings).toEqual([]);
    expect(w.logs).toContain('приёмника хуков нет — Claude без хуков');
    const c = w.connect();
    expect(await c.hello()).toMatchObject({ ok: true, hooksSettings: '', codexHookArgs: [] });
  });
});

describe('the hello gate', () => {
  it('a command before hello is refused, the connection stays', async () => {
    w = await startDaemon();
    const c = w.connect();
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ ok: false, error: 'сначала hello' });
    expect(c.ended).toBe(false);
    expect(await c.hello()).toMatchObject({
      ok: true,
      v: PROTOCOL,
      pid: 7777,
      hooksSettings: 'mem:/hooks-settings.json',
    });
  });

  it('another version → error `version` with the version of the daemon, the connection is closed', async () => {
    w = await startDaemon();
    const c = w.connect();
    expect(await c.ask({ cmd: 'hello', v: PROTOCOL + 1, key: KEY, role: 'window' })).toMatchObject({
      ok: false,
      error: 'version',
      v: PROTOCOL,
    });
    expect(c.ended).toBe(true);
  });

  it('a wrong key → error `key`, the connection is closed, the key is not in the log', async () => {
    w = await startDaemon();
    const c = w.connect();
    const wrong = 'z'.repeat(64);
    expect(await c.ask({ cmd: 'hello', v: PROTOCOL, key: wrong, role: 'window', name: 'n' })).toMatchObject({
      ok: false,
      error: 'key',
    });
    expect(c.ended).toBe(true);
    expect(w.logs).toContain('отказал клиенту window n: чужой ключ канала');
    expect(w.logs.join('\n')).not.toContain(wrong);
  });
});

describe('a tab', () => {
  it('create: `created` goes to every ready client before the reply, then the tab is in the list', async () => {
    w = await startDaemon();
    const a = w.connect();
    const b = w.connect();
    const silent = w.connect(); // no hello: gets no events
    await a.hello();
    await b.hello();
    const r = await a.ask(tab({ title: 'one' }));
    expect(r.ok).toBe(true);
    expect(r.session.title).toBe('one');
    const sid = r.session.sid;
    // Order on the wire for the client that asked: the event first, the reply second.
    const mine = a.frames.filter((f) => f.ev === 'created' || f.id === r.id);
    expect(mine.map((f) => (f.ev ? 'created' : 'reply'))).toEqual(['created', 'reply']);
    expect(b.frames.filter((f) => f.ev === 'created').map((f) => f.session.sid)).toEqual([sid]);
    expect(silent.frames).toEqual([]);
    expect(w.ptys.length).toBe(1);
    expect(w.ptys[0]!.opts).toMatchObject({ file: 'shell.exe', cols: 80, rows: 24, sid });
    expect(w.ptys[0]!.opts.env.KERMACH_HOOK_TOKEN).toBe(HOOK_TOKEN);
    const list = await b.ask({ cmd: 'list' });
    expect(list.sessions.map((s: any) => s.sid)).toEqual([sid]);
    expect(w.logs.some((l) => l.startsWith(`открыл терминал ${sid}: shell.exe`))).toBe(true);
    // The description is on "disk".
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.length).toBe(1);
  });

  it('create in a folder that does not exist → the refusal names the folder, no process', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    expect(await c.ask(tab({ cwd: 'missing:/x' }))).toMatchObject({ ok: false, error: 'нет папки missing:/x' });
    expect(w.ptys.length).toBe(0);
  });

  it('the process does not start → the refusal carries the reason, the tab is not listed', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    w.failNextSpawn('File not found: shell.exe');
    const r = await c.ask(tab());
    expect(r.ok).toBe(false);
    expect(r.error).toContain('File not found: shell.exe');
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
  });

  // The refusals of `create`, pinned word for word before they become tagged records (plan 03 S8).
  it('the process does not start → the refusal is the reason as it came, nothing added', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    w.failNextSpawn('File not found: shell.exe');
    expect(await c.ask(tab())).toMatchObject({ ok: false, error: 'File not found: shell.exe' });
  });

  it('create without a program → the refusal of legacy, no process, the tab is not listed', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    expect(await c.ask({ ...tab(), file: '' })).toMatchObject({ ok: false, error: 'не указана программа (file)' });
    expect(w.ptys.length).toBe(0);
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
  });

  it('create without a program in a folder that does not exist → the folder is refused first', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    expect(await c.ask({ ...tab({ cwd: 'missing:/x' }), file: '' })).toMatchObject({
      ok: false,
      error: 'нет папки missing:/x',
    });
  });

  it('create in a network folder that does not answer in time → the refusal of legacy (t1301), no process', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    expect(await c.ask(tab({ cwd: 'slow://host/share' }))).toMatchObject({
      ok: false,
      error: 'папка slow://host/share не отвечает 3 с — сетевой диск недоступен?',
    });
    expect(w.ptys.length).toBe(0);
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
  });

  it('the check of the folder itself breaks → as in legacy: one line of an unhandled error, no answer, the daemon goes on', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const before = c.frames.length;
    c.send({ id: 'lost', ...tab({ cwd: 'broken://x' }) });
    await w.until('the line is in the journal', () => w.logs.some((l) => l.includes('необработанная ошибка')));
    expect(w.logs.filter((l) => l.includes('необработанная ошибка')).length).toBe(1);
    expect(w.logs.find((l) => l.includes('необработанная ошибка'))).toMatch(
      /^необработанная ошибка: TypeError: the check of broken:\/\/x broke/,
    );
    expect(w.ptys.length).toBe(0);
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
    expect(c.frames.slice(before).some((f) => f.id === 'lost')).toBe(false);
    expect((await c.ask(tab())).ok).toBe(true);
  });

  it('the files of the program were replaced while it runs (no conpty.dll) → the refusal says what to do', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    w.failNextSpawn('Cannot find conpty.dll at C:/app/node_modules/node-pty');
    const r = await c.ask(tab());
    expect(r.ok).toBe(false);
    expect(r.error).toMatchSnapshot('the refusal');
    expect(r.error).toContain('(Cannot find conpty.dll at C:/app/node_modules/node-pty)');
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
  });

  it('write reaches the process; a command for an unknown tab is refused', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    expect(await c.ask({ cmd: 'write', sid: session.sid, data: 'dir\r' })).toMatchObject({ ok: true });
    expect(w.ptys[0]!.writes.join('')).toContain('dir\r');
    expect(await c.ask({ cmd: 'write', sid: 'nope', data: 'x' })).toMatchObject({
      ok: false,
      error: 'нет терминала nope',
    });
  });

  it('kill: the tree is killed, `exit` goes to the clients, the list and the file are empty', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    expect(await c.ask({ cmd: 'kill', sid: session.sid })).toMatchObject({ ok: true });
    await w.until('the exit event', () => c.frames.some((f) => f.ev === 'exit'));
    expect(w.kills.map((k) => k.sid)).toEqual([session.sid]);
    expect(w.ptys[0]!.killed).toBe(true);
    expect(c.frames.find((f) => f.ev === 'exit')).toMatchObject({ sid: session.sid, code: 0, state: 'exited' });
    expect((await c.ask({ cmd: 'list' })).sessions).toEqual([]);
  });

  it('the process ends by itself with a code → `exit` with that code', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    w.ptys[0]!.exit(3);
    await w.until('the exit event', () => c.frames.some((f) => f.ev === 'exit'));
    expect(c.frames.find((f) => f.ev === 'exit')).toMatchObject({ sid: session.sid, code: 3, state: 'exited' });
    expect(w.logs).toContain(`терминал ${session.sid} вышел, код 3`);
  });
});

describe('the lifetime of a tab (plan 03 S4)', () => {
  it('is closed when the process ends by itself, when the tab is killed, and when an asleep tab is closed', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 } });
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    expect(w.lifetimes).toEqual({ open: 1, closed: 0 });
    w.ptys[0]!.exit(0);
    await w.until('the exit', () => c.frames.filter((f) => f.ev === 'exit').length === 1);
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });

    const second = await c.ask(tab());
    await c.ask({ cmd: 'kill', sid: second.session.sid });
    await w.until('the second exit', () => c.frames.filter((f) => f.ev === 'exit').length === 2);
    expect(w.lifetimes).toEqual({ open: 2, closed: 2 });

    const third = await c.ask(
      tab({
        file: 'claude.exe',
        args: [],
        meta: { kind: 'claude', claudeSessionId: '66666666-7777-4888-8999-aaaaaaaaaaaa' },
        wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
      }),
    );
    w.hook('claude', { hook_event_name: 'Stop' }, third.session.sid);
    await w.settle();
    for (let i = 0; i < 4; i++) {
      await w.tick(15000);
      await w.settle();
    }
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    // Asleep is not over: the lifetime stays open until the tab is closed.
    expect(w.lifetimes).toEqual({ open: 3, closed: 2 });
    await c.ask({ cmd: 'kill', sid: third.session.sid });
    await w.until('the third exit', () => c.frames.filter((f) => f.ev === 'exit').length === 3);
    expect(w.lifetimes).toEqual({ open: 3, closed: 3 });
  });

  it('a tab whose process did not start leaves no open lifetime', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    w.failNextSpawn('no such program');
    await c.ask(tab());
    expect(w.lifetimes).toEqual({ open: 1, closed: 1 });
  });
});

describe('idle exit on the Effect clock', () => {
  it('no windows and no tabs for IDLE_MS → the daemon says so and ends', async () => {
    w = await startDaemon({ config: { idleMs: 10000 } });
    await w.tick(9999);
    await w.settle();
    expect(w.logs).not.toContain('нет ни терминалов, ни окон — выхожу');
    await w.tick(1);
    await w.until('the idle line', () => w.logs.includes('нет ни терминалов, ни окон — выхожу'));
    // Half a second more, so that the answers reach the clients.
    await w.settle();
    expect(w.ended()).toBe(null);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
  });

  it('a window holds the daemon; when it leaves, the wait starts again from zero', async () => {
    w = await startDaemon({ config: { idleMs: 10000 } });
    await w.tick(6000);
    const c = w.connect();
    await c.hello();
    await w.tick(60000);
    await w.settle();
    expect(w.logs).not.toContain('нет ни терминалов, ни окон — выхожу');
    c.close();
    await w.settle();
    await w.tick(9999);
    await w.settle();
    expect(w.logs).not.toContain('нет ни терминалов, ни окон — выхожу');
    await w.tick(1);
    await w.until('the idle line', () => w.logs.includes('нет ни терминалов, ни окон — выхожу'));
  });

  it('the tray client does not hold the daemon (t2116)', async () => {
    w = await startDaemon({ config: { idleMs: 10000 } });
    const tray = w.connect();
    await tray.hello('tray');
    await w.tick(10000);
    await w.until('the idle line', () => w.logs.includes('нет ни терминалов, ни окон — выхожу'));
    await w.until('the tray connection is closed', () => tray.ended);
  });

  it('a tab holds the daemon without any window', async () => {
    w = await startDaemon({ config: { idleMs: 10000 } });
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    c.close();
    await w.settle();
    await w.tick(60000);
    await w.settle();
    expect(w.logs).not.toContain('нет ни терминалов, ни окон — выхожу');
    expect(w.ended()).toBe(null);
  });
});

describe('shutdown', () => {
  it('answers, kills the trees, closes the clients, refuses what comes after, then ends', async () => {
    w = await startDaemon();
    const c = w.connect();
    const other = w.connect();
    await c.hello();
    await other.hello();
    const { session } = await c.ask(tab());
    const r = await c.ask({ cmd: 'shutdown' });
    expect(r).toMatchObject({ ok: true });
    expect(w.logs).toContain('остановка по просьбе клиента window test');
    await w.until('the tree is killed', () => w.kills.length === 1);
    expect(w.kills[0]!.sid).toBe(session.sid);
    await w.until('the clients are closed', () => c.ended && other.ended);
    // The description stays on "disk": after a restart the window offers to bring the tab back.
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.length).toBe(1);
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(Exit.isSuccess(w.ended()!)).toBe(true);
  });
});

describe('shutdown: the edges', () => {
  // Not tested, because it cannot be seen: the "daemon is stopping" refusal for a command that arrives after
  // shutdown is written into a connection the daemon has already ended (the same in the old daemon: shutdown() ends
  // every socket in the same turn). What is left of that rule and can be seen is the create in flight (S4).
  it('a description that waits in the save window is written before the trees are killed', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    // The first write goes at once, the second one inside the same second waits for the end of the window.
    await c.ask(tab({ title: 'first' }));
    await c.ask(tab({ title: 'second' }));
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((s: any) => s.title)).toEqual(['first']);
    await c.ask({ cmd: 'shutdown' });
    expect(JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((s: any) => s.title)).toEqual(['first', 'second']);
  });

  // docs/answers-03-r28.md §5: `stop` of the save that waits for its term. The stop of the daemon writes the
  // descriptions and cancels that save. A stop that lasts longer than the window — here a tab whose number is not
  // known yet — would otherwise get the save after the other tabs have left the list, and the file the next daemon
  // offers the tabs from would lose them.
  it('a stop that lasts longer than the save window: the save that waited does not write the file again', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const titles = (): string[] => JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((s: any) => s.title);
    await c.ask(tab({ title: 'first' }));
    await c.ask(tab({ title: 'second' }));
    expect(titles()).toEqual(['first']);
    const release = w.holdNextPid();
    c.send({ id: 'new', ...tab({ title: 'third' }) });
    await w.settle(5);
    c.send({ id: 'stop', cmd: 'shutdown' });
    await w.until('the trees of the two tabs are killed', () => w.kills.length === 2);
    await w.settle(20);
    const written = titles();
    expect(written.slice(0, 2)).toEqual(['first', 'second']);
    // The window of the save ends while the stop waits for the number of the third tab.
    await w.tick(1000);
    await w.settle(5);
    expect(w.ended()).toBe(null);
    expect(titles()).toEqual(written);
    release();
    await w.settle(20);
    await w.tick(500);
    await w.until('the daemon ends', () => w.ended() !== null);
    expect(titles()).toEqual(written);
  });
});

describe('the time of the daemon is the Effect clock (plan 03 S5)', () => {
  const titles = (): string[] => JSON.parse(w.disk.files.get(SESSIONS_FILE)!).sessions.map((s: any) => s.title);

  it('the save window: the second write waits for the end of the second, and comes exactly then', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    await c.ask(tab({ title: 'first' }));
    await c.ask(tab({ title: 'second' }));
    expect(titles()).toEqual(['first']);
    await w.tick(999);
    await w.settle();
    expect(titles()).toEqual(['first']);
    await w.tick(1);
    await w.settle();
    expect(titles()).toEqual(['first', 'second']);
    // The window is over: the next write goes at once again.
    await w.tick(5000);
    await c.ask(tab({ title: 'third' }));
    expect(titles()).toEqual(['first', 'second', 'third']);
  });

  it('a Claude tab that is "done" for the threshold falls asleep on the look of the daemon, not earlier', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 } });
    const c = w.connect();
    await c.hello();
    const made = await c.ask(
      tab({
        file: 'claude.exe',
        args: [],
        meta: { kind: 'claude', claudeSessionId: '66666666-7777-4888-8999-aaaaaaaaaaaa' },
        wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
      }),
    );
    const sid = made.session.sid;
    w.hook('claude', { hook_event_name: 'Stop' }, sid);
    await w.settle();
    expect((await c.ask({ cmd: 'list' })).sessions[0].state).toBe('done');
    // The threshold is one minute, the daemon looks every 15 s: at 45 s nothing, at 60 s the tree is killed.
    for (let i = 0; i < 3; i++) {
      await w.tick(15000);
      await w.settle();
    }
    expect(w.kills).toEqual([]);
    await w.tick(15000);
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    expect(w.kills.map((k) => k.sid)).toEqual([sid]);
    expect(c.frames.some((f) => f.ev === 'exit')).toBe(false);
    expect((await c.ask({ cmd: 'list' })).sessions[0]).toMatchObject({ asleep: true, pid: 0 });
  });

  it('the sleep threshold 0: the daemon does not look, nothing falls asleep in a day', async () => {
    w = await startDaemon({ config: { sleepEnv: 0 } });
    const c = w.connect();
    await c.hello();
    const made = await c.ask(
      tab({
        file: 'claude.exe',
        args: [],
        meta: { kind: 'claude', claudeSessionId: '66666666-7777-4888-8999-aaaaaaaaaaaa' },
        wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
      }),
    );
    w.hook('claude', { hook_event_name: 'Stop' }, made.session.sid);
    await w.settle();
    await w.tick(24 * 3600000);
    await w.settle(20);
    expect(w.kills).toEqual([]);
    expect(w.logs.filter((l) => l.includes('усыпляю'))).toEqual([]);
  });
});

describe('the sleep threshold set by a command, and trees that do not die (plan 03 S5)', () => {
  const claudeTab = (): Record<string, unknown> =>
    tab({
      file: 'claude.exe',
      args: [],
      meta: { kind: 'claude', claudeSessionId: '66666666-7777-4888-8999-aaaaaaaaaaaa' },
      wake: { file: 'claude.exe', args: ['--resume', 'old-id'], note: 'спит' },
    });
  const pass = async (ms: number, step: number): Promise<void> => {
    for (let left = ms; left > 0; left -= step) {
      await w.tick(Math.min(step, left));
      await w.settle(2);
    }
  };

  it('the threshold from the settings: a new value moves the look of the daemon, 0 stops it', async () => {
    w = await startDaemon({ config: { sleepEnv: null } });
    const c = w.connect();
    await c.hello();
    expect(await c.ask({ cmd: 'sleep', min: 2 })).toMatchObject({ min: 2, env: false });
    const made = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, made.session.sid);
    await w.settle();
    // Two minutes: at 1:30 nothing, at 2:00 the tree is killed.
    await pass(90000, 5000);
    expect(w.kills).toEqual([]);
    await pass(30000, 5000);
    await w.until('the tab is asleep', () => c.frames.some((f) => f.ev === 'updated' && f.session.asleep));
    expect(w.kills.length).toBe(1);

    // A second tab under a new threshold of one minute, set while the daemon already looks.
    expect(await c.ask({ cmd: 'sleep', min: 1 })).toMatchObject({ min: 1 });
    const second = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, second.session.sid);
    await w.settle();
    await pass(45000, 5000);
    expect(w.kills.length).toBe(1);
    await pass(15000, 5000);
    await w.until('the second tab is asleep', () => w.kills.length === 2);

    // 0 — do not put to sleep: a third tab stays awake for a day.
    expect(await c.ask({ cmd: 'sleep', min: 0 })).toMatchObject({ min: 0 });
    const third = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, third.session.sid);
    await w.settle();
    await pass(24 * 3600000, 3600000);
    expect(w.kills.length).toBe(2);
  });

  it('shutdown with a tree that does not die: the daemon ends at the cap, not never', async () => {
    w = await startDaemon({ treeHangs: true });
    const c = w.connect();
    await c.hello();
    await c.ask(tab());
    await c.ask({ cmd: 'shutdown' });
    await w.settle();
    expect(w.kills.length).toBe(1);
    await pass(10000, 1000);
    expect(w.ended()).toBe(null);
    await pass(60000, 1000);
    await w.until('the daemon has ended', () => w.ended() !== null);
  });

  it('a Claude tab whose tree does not exit in 15 s: the sleep is cancelled, the tab works on', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 }, treeHangs: true });
    const c = w.connect();
    await c.hello();
    const made = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, made.session.sid);
    await w.settle();
    await pass(60000, 15000);
    expect(w.kills.length).toBe(1);
    await c.ask({ cmd: 'write', sid: made.session.sid, data: 'typed while going to sleep\r' });
    expect(w.ptys[0]!.writes).toEqual([]);
    await pass(14000, 1000);
    expect(w.logs.some((l) => l.includes('сон отменён'))).toBe(false);
    await pass(1000, 1000);
    expect(w.logs.filter((l) => l.includes('сон отменён')).length).toBe(1);
    expect(w.ptys.length).toBe(1);
    expect(w.ptys[0]!.writes).toEqual(['typed while going to sleep\r']);
    expect((await c.ask({ cmd: 'list' })).sessions[0].asleep).toBe(undefined);
  });

  it('input typed while the tab is falling asleep wakes it as soon as the tree is gone', async () => {
    w = await startDaemon({ config: { sleepEnv: 1 }, treeHangs: true });
    const c = w.connect();
    await c.hello();
    const made = await c.ask(claudeTab());
    w.hook('claude', { hook_event_name: 'Stop' }, made.session.sid);
    await w.settle();
    await pass(60000, 15000);
    expect(w.kills.length).toBe(1);
    await c.ask({ cmd: 'write', sid: made.session.sid, data: 'typed while going to sleep' + String.fromCharCode(13) });
    expect(w.ptys.length).toBe(1);
    // The tree dies at last: the tab is asleep for a moment and is woken at once by the held input.
    w.ptys[0]!.exit(0);
    await w.until('claude is started again', () => w.ptys.length === 2);
    expect(c.frames.some((x) => x.ev === 'updated' && x.session.asleep)).toBe(true);
    expect(w.ptys[0]!.writes).toEqual([]);
    expect(w.logs.some((l) => l.includes('сон отменён'))).toBe(false);
  });
});

describe('a bug in the handling of one signal (design note [B])', () => {
  it('is logged as an unhandled error and the daemon keeps answering', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    // The journal line that the terminal was opened is written while the daemon handles the ready pid of a new tab.
    w.throwOnLog('открыл терминал');
    c.send({ id: 'lost', ...tab() });
    await w.until('the unhandled error line', () => w.logs.some((l) => l.startsWith('необработанная ошибка: ')));
    expect(w.logs.find((l) => l.startsWith('необработанная ошибка: '))).toContain('injected bug at the log line');
    expect(w.ended()).toBe(null);
    // The dispatcher is alive: the next commands are answered, a new tab opens.
    expect(await c.ask({ cmd: 'list' })).toMatchObject({ ok: true });
    const r = await c.ask(tab({ title: 'after the bug' }));
    expect(r).toMatchObject({ ok: true });
    expect(r.session.title).toBe('after the bug');
  });
});

describe('the screen of a tab', () => {
  it('read gives the text the process printed, once xterm has parsed it', async () => {
    w = await startDaemon();
    const c = w.connect();
    await c.hello();
    const { session } = await c.ask(tab());
    w.ptys[0]!.emit('hello from the process');
    await w.screensSettled();
    const r = await c.ask({ cmd: 'read', sid: session.sid });
    expect(r.ok).toBe(true);
    expect(r.text).toContain('hello from the process');
  });
});
