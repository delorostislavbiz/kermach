// Check t334 - the daemon without windows: its own daemon on its own channel and in its own data folder, the client is daemon\client.js.
// The tabs agent:grok, gemini, pi, omp, cursor, droid, hermes, opencode print the titles of their scenes (scenes.json, the fake agent fake-agent.js).
// The daemon sends state by the title: working → waits for an answer → (the person's answer, Enter) ready → working → ready.
// The title "Fix waiting bug - grok" means "ready", not "waits for an answer"; an amp tab and an ordinary terminal with grok frames have no state.
// For agent tabs the topic is not taken from the title: there are no updated events (t333, t334).
// Run: node spikes\t334-states\check.js - writes result.txt. --before - on the daemon from before the fix (spikes\before-t334\daemon\daemon.js),
// it writes result-before.txt: there the Russian NO lines must appear. --daemon <file> - on another daemon, writes result-other.txt.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const BEFORE = process.argv.includes('--before');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const DAEMON = OTHER || (BEFORE ? path.join(__dirname, '..', 'before-t334', 'daemon', 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'));
const RESULT = path.join(__dirname, OTHER ? 'result-other.txt' : BEFORE ? 'result-before.txt' : 'result.txt');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE = path.join(__dirname, 'fake-agent.js');

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const finish = (extra) => {
  if (extra) lines.push(extra);
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `Проверка t334${OTHER ? ` на демоне ${OTHER}` : BEFORE ? ' на демоне ДО правки' : ''}, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
};

// A new data folder for every run: the old one may be held by the daemon of the previous run.
const DATAS = path.join(__dirname, 'data');
const DATA = path.join(DATAS, (OTHER ? 'o' : BEFORE ? 'b' : 'n') + Date.now().toString(36));
try { for (const d of fs.readdirSync(DATAS)) { try { fs.rmSync(path.join(DATAS, d), { recursive: true, force: true }); } catch {} } } catch {}
fs.mkdirSync(DATA, { recursive: true });
const LOG = path.join(DATA, 'logs', 'daemon.log');

process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t334${OTHER ? 'o' : BEFORE ? 'b' : ''}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(ROOT, 'daemon', 'client.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000) => {
  for (let t = 0; t < ms; t += 20) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(20); }
  return false;
};
const readLog = () => { try { return fs.readFileSync(LOG, 'utf8'); } catch { return ''; } };

/** @type {import('child_process').ChildProcess[]} */
const daemons = [];
function startDaemon() {
  const child = spawn(ELECTRON, [DAEMON], {
    // NODE_PATH is for the daemon from spikes\before-t334: node-pty and xterm are in src\node_modules.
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
    const c = await connect({ role: 'check', name: 't334' }).catch(() => null);
    if (c) return c;
    await sleep(100);
  }
  throw new Error('демон не отвечает');
}

// We wait per scene: state/from where. The full path is working → waits → ready (an answer) → working → ready.
const FULL = ['working/title', 'waiting/title', 'done/input', 'working/title', 'done/title'];
const SHORT = ['working/title', 'done/title'];
const SCENES = [
  { scene: 'grok', kind: 'agent:grok', want: FULL, what: 'grok: настоящие заголовки, вопрос «⚠ Action Required»' },
  { scene: 'grok-topic', kind: 'agent:grok', want: SHORT, what: 'grok: тема «Fix waiting bug» — готов, а не ждёт ответа' },
  { scene: 'gemini', kind: 'agent:gemini', want: FULL, what: 'gemini: ✦ ⏲ работает, ✋ ждёт, ◇ готов' },
  { scene: 'pi', kind: 'agent:pi', want: FULL, what: 'pi: «π :» работает, «π !» ждёт, «π >» готов' },
  { scene: 'omp', kind: 'agent:omp', want: FULL, what: 'omp: «OMP :», «OMP !», «OMP >»' },
  { scene: 'cursor', kind: 'agent:cursor', want: FULL, what: 'cursor: кадр спиннера, «cursor - action required», «cursor ready»' },
  { scene: 'droid', kind: 'agent:droid', want: SHORT, what: 'droid: «⠋ Droid» работает, «⛬ Droid» готов' },
  { scene: 'hermes', kind: 'agent:hermes', want: SHORT, what: 'hermes: «⠋ Hermes» работает, «hermes ready» готов' },
  { scene: 'opencode', kind: 'agent:opencode', want: SHORT, what: 'opencode: «⠋ OC | …» работает, «▣ OC | …» готов' },
  { scene: 'amp', kind: 'agent:amp', want: [], what: 'amp: признака нет — без состояния, как раньше' },
  { scene: 'grok', kind: '', want: [], what: 'обычный терминал с кадрами grok — без состояния' },
];

async function main() {
  startDaemon();
  const c = await connectRetry();
  c.setMaxListeners(50); // 11 tabs on one client - each has its own attach
  /** @type {Map<string, string[]>} */
  const states = new Map();
  /** @type {Map<string, number>} */
  const updated = new Map();
  c.on('state', (m) => { const a = states.get(m.sid) || []; a.push(`${m.state}/${m.by}`); states.set(m.sid, a); });
  c.on('updated', (m) => updated.set(m.session.sid, (updated.get(m.session.sid) || 0) + 1));

  // All tabs at once: the scenes run simultaneously, like tabs in one project.
  const tabs = [];
  for (const s of SCENES) {
    const meta = s.kind ? { kind: s.kind } : {};
    const { session } = await c.request('create', { file: NODE, args: [FAKE, s.scene], cwd: __dirname, project: 't334', cols: 100, rows: 30, meta });
    const t = { ...s, sid: session.sid, out: '', asked: false, waitSeen: false };
    await c.attach(session.sid, { cols: 100, rows: 30 }, (d) => { t.out += d; });
    tabs.push(t);
  }
  ok(await waitFor(() => tabs.every((t) => t.out.includes('ждёт'))), 'поддельные агенты запущены во всех вкладках');
  for (const t of tabs) c.send('write', { sid: t.sid, data: 'go\r' });
  // A question on the screen: the check sees it in the daemon's list (as "waits for an answer") and answers with Enter, like a person.
  const done = await waitFor(async () => {
    const list = (await c.request('list')).sessions;
    for (const t of tabs) {
      if (t.asked || !t.out.includes('вопрос')) continue;
      const s = list.find((x) => x.sid === t.sid);
      if (s && s.state === 'waiting') t.waitSeen = true;
      // If the list has no "waits" state, the answer goes after 1 s anyway: the old daemon has no state, and the scene must reach its end.
      t.askAt = t.askAt || Date.now();
      if (t.waitSeen || Date.now() - t.askAt > 1000) { t.asked = true; c.send('write', { sid: t.sid, data: '\r' }); }
    }
    return tabs.every((t) => t.out.includes(`${t.scene} готов`));
  }, 30000);
  ok(done, 'все сцены доиграны до конца');
  await sleep(600);

  const list = (await c.request('list')).sessions;
  for (const t of tabs) {
    const got = states.get(t.sid) || [];
    const end = (list.find((x) => x.sid === t.sid) || {}).state || '';
    ok(JSON.stringify(got) === JSON.stringify(t.want), `${t.what}: события state ${got.length ? got.join(' → ') : 'нет'}${t.want.length ? '' : ''}; в списке демона «${end || 'нет'}»`);
    if (t.want.includes('waiting/title')) ok(t.waitSeen, `${t.scene}: «ждёт ответа» видно в списке демона, пока вопрос на экране`);
  }
  // The topic is not taken from the title for agent tabs: not a single updated event in all the scenes (an ordinary terminal does not count - a braille frame, t333).
  const upd = tabs.filter((t) => t.kind).map((t) => `${t.scene} ${updated.get(t.sid) || 0}`);
  ok(tabs.filter((t) => t.kind).every((t) => !updated.get(t.sid)), `вкладки агентов: событий updated (тема из заголовка) нет — ${upd.join(', ')}`);

  const log = readLog();
  ok(!/ошибка в команде|необработанная ошибка/.test(log), 'в daemon.log нет ошибок команд и необработанных ошибок');
  fs.writeFileSync(path.join(__dirname, OTHER ? 'daemon-other.log' : BEFORE ? 'daemon-before.log' : 'daemon.log'), log);

  await c.request('shutdown').catch(() => {});
  await waitFor(() => daemons.every((d) => d.exited), 8000);
  finish();
}

main().catch((er) => { bad++; finish(`НЕТ  сбой: ${er && er.stack || er}`); }).finally(async () => {
  for (const d of daemons) if (!d.exited) { try { d.kill(); } catch {} }
  setTimeout(() => process.exit(bad ? 1 : 0), 200);
});
