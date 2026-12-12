// Check t333 - the daemon without windows: its own daemon on its own channel and in its own data folder, the client is daemon\client.js.
// A grok tab (agent:grok) prints 30 real grok titles (titles-grok.json from spikes\t331-states\live-grok.txt) with a 0.3 s pause:
//   the tab topic (autoTitle) does not change, there are no updated events, sessions.json is written no more than 3 times during the replay.
// The same for the titles "⚠ Action Required - ⠙ - …" (grok waits for an answer) and for grok started by hand in an ordinary terminal.
// The Claude topic (a half-circle mark and a topic, a star and a topic) is taken as before.
// Run: node spikes\t333-title\check.js - writes result.txt. With the --before flag - the same on the daemon from before the fix (spikes\before-t333\daemon\daemon.js),
// it writes result-before.txt: there the Russian NO lines must appear.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

// With the --daemon <file> flag - the same on another daemon (a probe of a fix before it reaches src), it writes result-other.txt.
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const BEFORE = process.argv.includes('--before');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DAEMON = OTHER || (BEFORE ? path.join(__dirname, '..', 'before-t333', 'daemon', 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'));
const RESULT = path.join(__dirname, OTHER ? 'result-other.txt' : BEFORE ? 'result-before.txt' : 'result.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE = path.join(__dirname, 'fake-grok.js');

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const note = (msg) => lines.push(`     ${msg}`);
const finish = (extra) => {
  if (extra) lines.push(extra);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проверка t333${OTHER ? ` на демоне ${OTHER}` : BEFORE ? ' на демоне ДО правки' : ''}, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
};

// A new data folder for every run: the old one may be held by the daemon of the previous run.
const DATAS = path.join(__dirname, 'data');
const DATA = path.join(DATAS, (OTHER ? 'o' : BEFORE ? 'b' : 'n') + Date.now().toString(36));
try { for (const d of fs.readdirSync(DATAS)) { try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
fs.mkdirSync(DATA, { recursive: true });
const SESSIONS = path.join(DATA, 'sessions.json');
const LOG = path.join(DATA, 'logs', 'daemon.log');

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t333${OTHER ? 'o' : BEFORE ? 'b' : ''}`;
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
    // NODE_PATH is for the daemon from spikes\before-t333: node-pty and xterm are in src\node_modules.
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
    stdio: 'ignore', windowsHide: true,
  });
  child.exited = false;
  child.on('exit', () => { child.exited = true; });
  daemons.push(child);
  return child;
}
async function connectRetry() {
  for (let i = 0; i < 100; i++) {
    const c = await connect({ role: 'check', name: 't333' }).catch(() => null);
    if (c) return c;
    await sleep(100);
  }
  throw new Error('демон не отвечает');
}

async function main() {
  startDaemon();
  const c = await connectRetry();
  /** @type {Map<string, string[]>} topics from the updated events, per tab */
  const topics = new Map();
  c.on('updated', (m) => { const a = topics.get(m.session.sid) || []; a.push(m.session.autoTitle); topics.set(m.session.sid, a); });

  /** A terminal with a fake grok; out is all the output after the connection. */
  const open = async (meta) => {
    const { session } = await c.request('create', { file: NODE, args: [FAKE], cwd: __dirname, project: 't333', cols: 100, rows: 30, meta });
    const t = { sid: session.sid, out: '' };
    await c.attach(session.sid, { cols: 100, rows: 30 }, (d) => { t.out += d; });
    await waitFor(() => t.out.includes('fake-grok готов'));
    t.say = (s) => c.send('write', { sid: t.sid, data: `${s}\r` });
    return t;
  };

  /** Play a set and count: the tab's updated events and the sessions.json writes from the start to 1.5 s after the end. */
  const play = async (t, set) => {
    await sleep(1300); // the sessions.json write caused by create has already happened
    const seen = new Set();
    let polling = true;
    const poll = (async () => {
      while (polling) { const j = readJson(SESSIONS); if (j && j.savedAt) seen.add(j.savedAt); await sleep(5); }
    })();
    const t0 = Date.now();
    const upd0 = (topics.get(t.sid) || []).length;
    t.say(`play ${set}`);
    await waitFor(() => t.out.includes(`${set} готов`), 20000);
    const ms = Date.now() - t0;
    await sleep(1500);
    polling = false;
    await poll;
    const writes = [...seen].map((s) => Date.parse(s)).filter((x) => x >= t0 - 5).length;
    const upd = (topics.get(t.sid) || []).slice(upd0);
    const list = (await c.request('list')).sessions.find((x) => x.sid === t.sid);
    return { ms, writes, upd, auto: list ? list.autoTitle : '(нет вкладки)' };
  };

  const show = (u) => (u.length ? u.slice(0, 4).map((x) => `«${x}»`).join(', ') + (u.length > 4 ? ` … всего ${u.length}` : '') : 'нет');

  // 1. A grok tab from "+" (agent:grok): 30 titles of work and of an answer.
  const g = await open({ kind: 'agent:grok' });
  let r = await play(g, 'live');
  note(`grok, 30 заголовков за ${r.ms} мс: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.writes <= 3, `grok: sessions.json за проигрыш записан не больше 3 раз (${r.writes})`);
  ok(new Set(r.upd).size <= 1, `grok: тема вкладки не скачет — разных тем в событиях updated не больше одной (${new Set(r.upd).size})`);
  ok(!/^-/.test(r.auto) && !/[⠀-⣿]/.test(r.auto), `grok: тема не обрывок кадра спиннера («${r.auto}»)`);

  // 2. The same tab: grok waits for an answer - "⚠ Action Required - ⠙ - …", the frame changes inside the line.
  r = await play(g, 'ask');
  note(`grok ждёт ответа, 10 заголовков за ${r.ms} мс: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.upd.length <= 1 && r.writes <= 2, `grok «⚠ Action Required - ⠙ - …»: тема не меняется на каждый кадр (updated ${r.upd.length}, записей ${r.writes})`);

  // 3. grok started by hand in an ordinary terminal.
  const p = await open({});
  r = await play(p, 'live');
  note(`grok в обычном терминале: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.writes <= 3 && new Set(r.upd).size <= 1, `обычный терминал с grok: тема не скачет, записей не больше 3 (${r.writes})`);

  // 4. The Claude topic, as before: the half-circle frames with the same topic are one event, the star with the same topic is the same topic.
  const cl = await open({ kind: 'claude' });
  await sleep(300);
  const u0 = (topics.get(cl.sid) || []).length;
  for (const t of ['◐ тема Claude', '◑ тема Claude', '◐ тема Claude', '✳ тема Claude']) { cl.say(`title ${t}`); await sleep(120); }
  await sleep(400);
  const cu = (topics.get(cl.sid) || []).slice(u0);
  const cList = (await c.request('list')).sessions.find((x) => x.sid === cl.sid);
  ok(cList && cList.autoTitle === 'тема Claude' && cu.length === 1, `Claude: «◐ тема Claude» → тема «${cList && cList.autoTitle}», событий updated ${cu.length}`);

  const log = readLog();
  ok(!/ошибка в команде|необработанная ошибка/.test(log), 'в daemon.log нет ошибок команд и необработанных ошибок');

  await c.request('shutdown').catch(() => {});
  await waitFor(() => daemons.every((d) => d.exited), 8000);
  finish();
}

main().catch((er) => { bad++; finish(`НЕТ  сбой: ${er && er.stack || er}`); }).finally(async () => {
  for (const d of daemons) if (!d.exited) { try { d.kill(); } catch {} }
  setTimeout(() => process.exit(bad ? 1 : 0), 200);
});
