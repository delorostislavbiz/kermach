// t82, второй платный прогон: настоящий Claude с файлом настроек демона как есть (обёртка src\daemon\claude-statusline.js).
// Вопрос → /clear без вопроса → у демона новый номер и «готов» → /exit → --resume нового номера (так окно запускает вкладку заново).
// Свой демон на своём канале и в своей папке данных, папка C:\kermach-check.
// Запуск: set ELECTRON_RUN_AS_NODE=1 && node_modules\electron\dist\electron.exe spikes\t82-clear\real2.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const DATA = path.join(__dirname, 'data-real2');
const CWD = path.join('D:', path.sep, 'AI-PROJECTS', 'test');
const CONV = path.join(os.homedir(), '.claude', 'projects', 'D--AI-PROJECTS-test');
const CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const RESULT = path.join(__dirname, 'real-result-2.txt');

for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|MCP_|ORCA_|CCD_)/i.test(k)) delete process.env[k];
process.env.KERMACH_PIPE = '\\\\.\\pipe\\kermach-t82-real2';
process.env.KERMACH_DATA = DATA;
try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { fs.writeFileSync(RESULT, `НЕТ  папка данных занята: ${e.code}\n`); process.exit(1); }
fs.mkdirSync(DATA, { recursive: true });
const client = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

const lines = [];
let bad = 0;
const say = (m) => { lines.push(m); console.log(m); };
const ok = (c, m) => { say(`${c ? 'да ' : 'НЕТ'}  ${m}`); if (!c) bad++; return c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(300); } return false; };
const LOG = path.join(DATA, 'logs', 'daemon.log');

(async () => {
  const c = await client.ensureDaemon({ role: 'test', name: 't82 real2' });
  say(`демон проверки pid ${c.daemonPid}, канал ${process.env.KERMACH_PIPE}, настройки ${c.hooksSettings}`);
  const states = [];
  c.on('state', (m) => states.push(m));
  const screen = async (sid) => (await c.request('read', { sid, format: 'text' })).text;
  const save = async (sid, name) => { const t = await screen(sid); fs.writeFileSync(path.join(__dirname, `screen-2-${name}.txt`), t); return t; };
  const type = async (sid, text) => { await c.request('write', { sid, data: text }); await sleep(500); await c.request('write', { sid, data: '\r' }); };
  const info = async (sid) => (await c.request('list')).sessions.find((x) => x.sid === sid);
  const exit = async (sid) => {
    await type(sid, '/exit');
    if (!(await waitFor(async () => !(await info(sid)), 15000))) try { await c.request('kill', { sid }); } catch {}
  };
  const userLine = (t) => t.split('\n').filter((x) => /📁 test|[█░]{10}/.test(x)).map((x) => x.trim());

  const id = crypto.randomUUID();
  const s = (await c.request('create', { file: CLAUDE, args: ['--settings', c.hooksSettings, '--session-id', id, '--model', 'haiku'], cwd: CWD, cols: 150, rows: 45,
    project: CWD, title: 't82', meta: { kind: 'claude', claudeSessionId: id } })).session;
  say(`— вкладка ${s.sid}: claude --session-id ${id}`);
  ok(await waitFor(async () => /📁 test/.test(await screen(s.sid)), 40000), 'строка состояния Ростислава на экране (через обёртку)');
  await sleep(2000);
  await type(s.sid, 'Ответь одним словом: столица Италии?');
  ok(await waitFor(async () => (await info(s.sid)).state === 'done' && /Рим/.test(await screen(s.sid)), 90000), 'ответ, состояние «готов»');
  await sleep(1500);
  for (const l of userLine(await save(s.sid, 'answer'))) say('  | ' + l);

  const n0 = states.length;
  const t0 = Date.now();
  await type(s.sid, '/clear');
  const got = await waitFor(async () => (await info(s.sid)).meta.claudeSessionId !== id, 20000);
  const newId = (await info(s.sid)).meta.claudeSessionId;
  ok(got, `после /clear без вопроса у демона новый номер: ${newId}${got ? `, через ${Date.now() - t0} мс` : ''}`);
  await sleep(2500);
  const st = states.slice(n0).filter((m) => m.sid === s.sid);
  say(`события состояния после /clear: ${st.map((m) => `${m.state} (${m.by})`).join(', ') || 'нет'}; у вкладки ${(await info(s.sid)).state}`);
  ok((await info(s.sid)).state === 'done', 'состояние после /clear — «готов»');
  const log = fs.readFileSync(LOG, 'utf8');
  ok(log.includes(`вкладка ${s.sid}: разговор Claude ${id} → ${newId} (строка состояния)`), 'daemon.log: смена номера по строке состояния');
  const sj = JSON.parse(fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8'));
  ok(sj.sessions.find((x) => x.sid === s.sid).meta.claudeSessionId === newId, 'sessions.json: новый номер');
  for (const l of userLine(await save(s.sid, 'after-clear'))) say('  | ' + l);
  await exit(s.sid);
  ok(fs.existsSync(path.join(CONV, `${newId}.jsonl`)), `файл разговора ${newId}.jsonl есть после /exit`);

  const r = (await c.request('create', { file: CLAUDE, args: ['--settings', c.hooksSettings, '--resume', newId, '--model', 'haiku'], cwd: CWD, cols: 150, rows: 45,
    project: CWD, title: 't82 resume', meta: { kind: 'claude', claudeSessionId: newId } })).session;
  say(`— вкладка ${r.sid}: claude --resume ${newId}`);
  ok(await waitFor(async () => /📁 test/.test(await screen(r.sid)), 40000), '--resume нового номера: Claude запустился, строка состояния на экране');
  await sleep(2500);
  const t = await save(r.sid, 'resume');
  ok(!/No conversation found/i.test(t) && !/Италии/.test(t) && !!(await info(r.sid)), 'нет «No conversation found», старого вопроса на экране нет, вкладка жива');
  ok((await info(r.sid)).meta.claudeSessionId === newId, 'номер у вкладки после --resume тот же');
  for (const l of userLine(t)) say('  | ' + l);
  await exit(r.sid);
  await c.request('shutdown');
  say('демон проверки остановлен');
  say(`Разговоры (не удалены): ${id}, ${newId}`);
})().catch((e) => { bad++; say(`сбой: ${e.stack || e}`); }).finally(() => {
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  setTimeout(() => process.exit(0), 500);
});
