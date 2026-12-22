// Check t85, t86, t88 - the daemon without windows: its own daemon on its own channel and in its own data folder, the client is daemon\client.js.
// t85. 40 topic changes in 2 s → sessions.json is written no more than once a second, the last topic is in the file a second after the burst;
//      a topic change right before the daemon stops is in the file (the stop writes out what was deferred); after a restart the topic is in place.
// t86. A Codex tab with titles from probe t26 (an "Action Required" title in brackets, a braille mark and "test") → autoTitle is empty, there are no updated events,
//      the "needs an answer" state by title remains. An ordinary terminal: "[", "*", "-" at the start are not a mark; the star with a topic is a topic.
// t88. A terminal that exits at once; a second client (the "window") connects on the created event and changes the size until exit arrives →
//      daemon.log has no "Cannot resize" and no command errors, and attach is not broken by a daemon error.
// Run: node spikes\t85-daemon\check.js - writes result.txt. With the --before flag it runs the same on the daemon from before the fix
// (spikes\before-t85\daemon.js) and writes result-before.txt: there the Russian NO lines must appear - this shows that the check catches errors.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

// With the --daemon <file> flag - the same on another daemon (t210: a daemon with a planted attach error, spikes\t210-t85\faulty), writes result-other.txt.
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const BEFORE = process.argv.includes('--before') || !!OTHER;
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DAEMON = OTHER || (BEFORE ? path.join(__dirname, '..', 'before-t85', 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'));
const RESULT = path.join(__dirname, OTHER ? 'result-other.txt' : BEFORE ? 'result-before.txt' : 'result.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE = path.join(__dirname, 'fake-title.js');
const CMD = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const note = (msg) => lines.push(`     ${msg}`);
const finish = (extra) => {
  if (extra) lines.push(extra);
  // #309: a write of sessions.json that failed is not repeated by the daemon. A red run shows the daemon's own words about it
  // (the runner prints only the lines that start with the Russian NO).
  if (bad) for (const l of readLog().split('\n').filter((x) => x.includes('не записал'))) lines.push(`НЕТ  daemon.log: ${l.split(DATA).join('<data>')}`);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проверка t85/t86/t88${OTHER ? ` на демоне ${OTHER}` : BEFORE ? ' на демоне ДО правки' : ''}, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
};

// A new data folder for every run: the old one may be held by the daemon of the previous run. Remove the old ones if they were released.
const DATAS = path.join(__dirname, 'data');
const DATA = path.join(DATAS, (BEFORE ? 'b' : 'n') + Date.now().toString(36));
try { for (const d of fs.readdirSync(DATAS)) { try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
fs.mkdirSync(DATA, { recursive: true });
const SESSIONS = path.join(DATA, 'sessions.json');
const LOG = path.join(DATA, 'logs', 'daemon.log');

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t85${BEFORE ? 'b' : ''}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'daemon', 'client.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 20) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(20); }
  return false;
};
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const readLog = () => { try { return fs.readFileSync(LOG, 'utf8'); } catch { return ''; } };

/** @type {import('child_process').ChildProcess[]} */
const daemons = [];
function startDaemon() {
  const child = spawn(ELECTRON, [DAEMON], {
    // NODE_PATH is for the daemon from spikes\before-t85: node-pty and xterm are in src\node_modules.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
    stdio: 'ignore', windowsHide: true,
  });
  child.exited = false;
  child.on('exit', () => { child.exited = true; });
  daemons.push(child);
  return child;
}
async function connectRetry(name) {
  for (let i = 0; i < 100; i++) {
    const c = await connect({ role: 'check', name }).catch(() => null);
    if (c) return c;
    await sleep(100);
  }
  throw new Error('демон не отвечает');
}

/** A terminal with a fake program; out is all the output after the connection. */
async function openFake(c, meta) {
  const { session } = await c.request('create', { file: NODE, args: [FAKE], cwd: __dirname, project: 't85', cols: 100, rows: 30, meta });
  const t = { sid: session.sid, out: '' };
  await c.attach(session.sid, { cols: 100, rows: 30 }, (d) => { t.out += d; });
  await waitFor(() => t.out.includes('fake-title готов'));
  t.say = (s) => c.send('write', { sid: t.sid, data: `${s}\r` });
  return t;
}

async function main() {
  // ---------- t85: how often sessions.json is written ----------
  let d1 = startDaemon();
  let c = await connectRetry('t85-1');
  const updated = new Map();
  const states = [];
  const listen = (cl) => {
    cl.on('updated', (m) => updated.set(m.session.sid, (updated.get(m.session.sid) || 0) + 1));
    cl.on('state', (m) => states.push(m));
  };
  listen(c);
  const cl = await openFake(c, { kind: 'claude' });
  await sleep(1300);
  // The writes are seen by the events of the data folder, not by reading the file again and again: on Windows the daemon's
  // rename over sessions.json fails with EPERM while anyone holds the file open (#309). It is open only for the read after an event.
  const seen = new Set();
  let watchError = '';
  // A read that fails (someone else holds the file) is tried again in 10 ms, for 500 ms at most; the file is not held between
  // the tries. One such wait at a time: an event that comes during it asks for one more read after it.
  let reading = false;
  let again = false;
  let read = Promise.resolve();
  const look = () => {
    if (reading) { again = true; return; }
    reading = true;
    read = (async () => {
      do {
        again = false;
        const limit = Date.now() + 500;
        let j = readJson(SESSIONS);
        while (!j && Date.now() < limit) { await sleep(10); j = readJson(SESSIONS); }
        if (!j) watchError = watchError || 'sessions.json не читается 500 мс после события';
        else if (j.savedAt) seen.add(j.savedAt);
      } while (again);
      reading = false;
    })();
  };
  // An event with no name (the buffer of the watch overflowed) may be one of sessions.json too.
  const watcher = fs.watch(DATA, (_event, name) => { if (!name || name === 'sessions.json') look(); });
  watcher.on('error', (er) => { watchError = watchError || String((er && er.message) || er); });
  const t0 = Date.now();
  const before0 = updated.get(cl.sid) || 0;
  cl.say('burst');
  await waitFor(() => cl.out.includes('burst готов'), 10000);
  const burstMs = Date.now() - t0;
  await sleep(1500);
  await read;
  watcher.close();
  look();
  await read;
  if (watchError) ok(false, `наблюдение за папкой данных: ${watchError}`);
  const writes = [...seen].map((s) => Date.parse(s)).filter((x) => x >= t0 - 5).sort((a, b) => a - b);
  const gaps = writes.slice(1).map((x, i) => x - writes[i]);
  note(`пачка: ${burstMs} мс, событий updated у вкладки: ${(updated.get(cl.sid) || 0) - before0}, записей sessions.json: ${writes.length}, промежутки: ${gaps.join(', ') || 'нет'} мс`);
  ok((updated.get(cl.sid) || 0) - before0 >= 30, 'пачка дошла до демона: событий updated не меньше 30 (окну тема уходит без задержки)');
  ok(writes.length >= 1 && writes.length <= Math.ceil((burstMs + 1500) / 1000) + 1, `записей sessions.json за пачку не больше одной в секунду (${writes.length} за ${burstMs + 1500} мс)`);
  ok(gaps.every((g) => g >= 990), `между записями не меньше секунды (самый короткий промежуток ${gaps.length ? Math.min(...gaps) : '—'} мс)`);
  let j = readJson(SESSIONS);
  let e = j && j.sessions.find((x) => x.sid === cl.sid);
  ok(e && e.autoTitle === 'финал', `через 1,5 с после пачки в файле последняя тема: «${e && e.autoTitle}»`);

  // A stop right after two topic changes: the second still waits for its second - the stop must write it out.
  cl.say('title ✳ до остановки 1');
  await waitFor(() => (readJson(SESSIONS)?.sessions || []).some((x) => x.autoTitle === 'до остановки 1'), 3000);
  cl.say('title ✳ до остановки 2');
  await sleep(150);
  const pendingBefore = (readJson(SESSIONS)?.sessions || []).find((x) => x.sid === cl.sid);
  note(`за 150 мс до остановки в файле: «${pendingBefore && pendingBefore.autoTitle}» (вторая смена ждёт своей секунды)`);
  await c.request('shutdown').catch(() => {});
  ok(await waitFor(() => d1.exited, 8000), 'демон остановился по команде shutdown');
  j = readJson(SESSIONS);
  e = j && j.sessions.find((x) => x.sid === cl.sid);
  ok(e && e.autoTitle === 'до остановки 2', `после остановки в sessions.json последняя тема: «${e && e.autoTitle}»`);

  // Restart: the daemon renames the file to sessions.previous.json, and the tab is started again with autoTitle from there (the window does the same).
  startDaemon();
  c = await connectRetry('t85-2');
  listen(c);
  const prev = readJson(path.join(DATA, 'sessions.previous.json'));
  const pe = prev && prev.sessions.find((x) => x.sid === cl.sid);
  ok(pe && pe.autoTitle === 'до остановки 2', `после перезапуска в sessions.previous.json тема: «${pe && pe.autoTitle}»`);
  const { session: re } = await c.request('create', { file: NODE, args: [FAKE], cwd: __dirname, project: 't85', meta: { kind: 'claude' }, autoTitle: pe && pe.autoTitle });
  ok(re.autoTitle === 'до остановки 2', `вкладка, запущенная заново, получила тему: «${re.autoTitle}»`);
  await c.request('kill', { sid: re.sid }).catch(() => {});

  // ---------- t86: Codex titles and ASCII marks ----------
  const cx = await openFake(c, { kind: 'codex' });
  const cxUpd0 = updated.get(cx.sid) || 0;
  // The titles come from probe t26 (spikes\step4-3\*timeline*.txt).
  for (const t of ['test', '⠋ | test', 'Ответь одним словом | test', '[ ! ] Action Required | Ответь одним словом | test', 'Ответь одним словом | test', '⠋ | test', '[ ! ] Action Required | Ответь: ок | test']) {
    cx.say(`title ${t}`);
    await sleep(120);
  }
  await sleep(300);
  const cxList = (await c.request('list')).sessions.find((x) => x.sid === cx.sid);
  ok(cxList && cxList.autoTitle === '', `Codex: autoTitle пустой («${cxList && cxList.autoTitle}»)`);
  ok((updated.get(cx.sid) || 0) - cxUpd0 === 0, `Codex: событий updated от заголовков нет (${(updated.get(cx.sid) || 0) - cxUpd0})`);
  ok(states.some((s) => s.sid === cx.sid && s.state === 'waiting' && s.by === 'title'), 'Codex: «[ ! ] Action Required» по-прежнему даёт «требует ответа» (by title)');

  const pl = await openFake(c, {});
  const plUpd0 = updated.get(pl.sid) || 0;
  for (const t of ['[ ! ] Action Required | x', '* звёздочка', '- минус']) { pl.say(`title ${t}`); await sleep(120); }
  await sleep(300);
  let plList = (await c.request('list')).sessions.find((x) => x.sid === pl.sid);
  ok(plList && plList.autoTitle === '' && (updated.get(pl.sid) || 0) - plUpd0 === 0, `обычный терминал: «[», «*», «-» в начале — не значок, autoTitle «${plList && plList.autoTitle}», updated ${(updated.get(pl.sid) || 0) - plUpd0}`);
  pl.say('title ✳ тема плейн');
  await waitFor(() => (updated.get(pl.sid) || 0) - plUpd0 === 1, 3000);
  plList = (await c.request('list')).sessions.find((x) => x.sid === pl.sid);
  ok(plList && plList.autoTitle === 'тема плейн', `обычный терминал: «✳ тема плейн» → тема «${plList && plList.autoTitle}» (как раньше)`);
  await sleep(1200);
  j = readJson(SESSIONS);
  const cxFile = j && j.sessions.find((x) => x.sid === cx.sid);
  ok(cxFile && cxFile.autoTitle === '', `Codex: в sessions.json autoTitle пустой («${cxFile && cxFile.autoTitle}»)`);
  for (const t of [cx, pl]) await c.request('kill', { sid: t.sid }).catch(() => {});

  // ---------- t88: attach and resize to a terminal that has already exited ----------
  const win = await connectRetry('t85-окно');
  const att = { ok: 0, gone: 0, superseded: 0, other: [] };
  const rs = { ok: 0, gone: 0, superseded: 0, other: [] };
  const exitedSids = new Set();
  win.on('exit', (m) => exitedSids.add(m.sid));
  // A "subscription cancelled" reply (the Russian text of the daemon's answer) is not an error (t210): attach goes every 4 ms, and a new attach from the same client cancels the previous one that has not been answered yet
  // (the attach handler of the legacy daemon). The window waits for the answer to the last attach and gets it.
  const tally = (bucket) => (p) => p.then(() => { bucket.ok++; }, (er) => {
    if (/нет терминала/.test(er.message)) bucket.gone++;
    else if (er.message === 'подписка отменена') bucket.superseded++;
    else bucket.other.push(er.message);
  });
  win.on('created', async (m) => {
    const sid = m.session.sid;
    if (m.session.file !== CMD) return;
    // Like the project window: attach with a size right on created, then a size change, until exit arrives.
    for (let i = 0; i < 400 && !exitedSids.has(sid); i++) {
      tally(att)(win.request('attach', { sid, cols: 80 + (i % 2), rows: 24 }));
      tally(rs)(win.request('resize', { sid, cols: 90 + (i % 2), rows: 25 }));
      await sleep(4);
    }
  });
  const fast = [];
  for (let i = 0; i < 5; i++) {
    const { session } = await c.request('create', { file: CMD, args: ['/c', 'exit 3'], cwd: __dirname, project: 't85', cols: 80, rows: 24 });
    fast.push(session.sid);
    await waitFor(() => exitedSids.has(session.sid), 10000);
    await sleep(100);
  }
  await sleep(300);
  note(`быстрые терминалы: ${fast.length}, вышли: ${fast.filter((s) => exitedSids.has(s)).length}; attach: ok ${att.ok}, «нет терминала» ${att.gone}, «подписка отменена» ${att.superseded}, другое ${att.other.length}; resize: ok ${rs.ok}, «нет терминала» ${rs.gone}, другое ${rs.other.length}`);
  ok(fast.every((s) => exitedSids.has(s)), 'все быстрые терминалы вышли');
  ok(att.ok > 0, 'окно успело подключиться к терминалам до выхода');
  ok(att.other.length === 0 && rs.other.length === 0, `attach и resize не обрывались ошибкой демона${att.other.length + rs.other.length ? ': ' + [...new Set([...att.other, ...rs.other])].join('; ') : ''}`);
  const log = readLog();
  ok(!/Cannot resize a pty that has already exited/.test(log), 'в daemon.log нет «Cannot resize a pty that has already exited»');
  ok(!/resize не прошёл/.test(log), 'в daemon.log нет «resize не прошёл»: pty.resize после выхода не звали');
  ok(!/ошибка в команде|необработанная ошибка/.test(log), 'в daemon.log нет ошибок команд и необработанных ошибок');

  win.close();
  await c.request('shutdown').catch(() => {});
  await waitFor(() => daemons.every((d) => d.exited), 8000);
  finish();
}

main().catch((er) => { bad++; finish(`НЕТ  сбой: ${er && er.stack || er}`); }).finally(async () => {
  for (const d of daemons) if (!d.exited) { try { d.kill(); } catch {} }
  setTimeout(() => process.exit(bad ? 1 : 0), 200);
});
