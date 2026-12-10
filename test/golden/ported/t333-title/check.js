// Проверка t333 — демон без окон: свой демон на своём канале и в своей папке данных, клиент — src\daemon\client.js.
// Вкладка grok (agent:grok) печатает 30 настоящих заголовков grok (titles-grok.json из spikes\t331-states\live-grok.txt) с паузой 0,3 с:
//   тема вкладки (autoTitle) не меняется, событий updated нет, sessions.json за проигрыш записан не больше 3 раз.
// То же для заголовков «⚠ Action Required - ⠙ - …» (grok ждёт ответа) и для grok, запущенного руками в обычном терминале.
// Тема Claude («◐ тема», «✳ тема») берётся, как раньше.
// Запуск: node spikes\t333-title\check.js — пишет result.txt. С ключом --before — то же на демоне до правки (spikes\before-t333\daemon\daemon.js),
// пишет result-before.txt: там должны быть «НЕТ».
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

// С ключом --daemon <файл> — то же на другом демоне (проба правки до src), пишет result-other.txt.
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

// Новая папка данных на каждый прогон: старую может держать демон прошлого прогона.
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
    // NODE_PATH — для демона из spikes\before-t333: node-pty и xterm лежат в src\node_modules.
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
  /** @type {Map<string, string[]>} темы из событий updated по вкладкам */
  const topics = new Map();
  c.on('updated', (m) => { const a = topics.get(m.session.sid) || []; a.push(m.session.autoTitle); topics.set(m.session.sid, a); });

  /** Терминал с поддельным grok; out — весь вывод после подключения. */
  const open = async (meta) => {
    const { session } = await c.request('create', { file: NODE, args: [FAKE], cwd: __dirname, project: 't333', cols: 100, rows: 30, meta });
    const t = { sid: session.sid, out: '' };
    await c.attach(session.sid, { cols: 100, rows: 30 }, (d) => { t.out += d; });
    await waitFor(() => t.out.includes('fake-grok готов'));
    t.say = (s) => c.send('write', { sid: t.sid, data: `${s}\r` });
    return t;
  };

  /** Проиграть набор и сосчитать: события updated вкладки и записи sessions.json от начала до 1,5 с после конца. */
  const play = async (t, set) => {
    await sleep(1300); // запись sessions.json от create уже прошла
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

  // 1. Вкладка grok из «+» (agent:grok): 30 заголовков работы и ответа.
  const g = await open({ kind: 'agent:grok' });
  let r = await play(g, 'live');
  note(`grok, 30 заголовков за ${r.ms} мс: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.writes <= 3, `grok: sessions.json за проигрыш записан не больше 3 раз (${r.writes})`);
  ok(new Set(r.upd).size <= 1, `grok: тема вкладки не скачет — разных тем в событиях updated не больше одной (${new Set(r.upd).size})`);
  ok(!/^-/.test(r.auto) && !/[⠀-⣿]/.test(r.auto), `grok: тема не обрывок кадра спиннера («${r.auto}»)`);

  // 2. Та же вкладка: grok ждёт ответа — «⚠ Action Required - ⠙ - …», кадр меняется внутри строки.
  r = await play(g, 'ask');
  note(`grok ждёт ответа, 10 заголовков за ${r.ms} мс: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.upd.length <= 1 && r.writes <= 2, `grok «⚠ Action Required - ⠙ - …»: тема не меняется на каждый кадр (updated ${r.upd.length}, записей ${r.writes})`);

  // 3. grok, запущенный руками в обычном терминале.
  const p = await open({});
  r = await play(p, 'live');
  note(`grok в обычном терминале: событий updated ${r.upd.length} (${show(r.upd)}), записей sessions.json ${r.writes}, тема «${r.auto}»`);
  ok(r.writes <= 3 && new Set(r.upd).size <= 1, `обычный терминал с grok: тема не скачет, записей не больше 3 (${r.writes})`);

  // 4. Тема Claude — как раньше: кадры ◐◑ с той же темой — одно событие, ✳ — та же тема.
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
