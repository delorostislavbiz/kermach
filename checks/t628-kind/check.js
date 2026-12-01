// Проверка t628 без настоящих агентов: вкладка в «работает» (кадр спиннера в заголовке), потом update меняет вид — состояние сброшено?
// node spikes/t628-kind/check.js base|draft — base: src с t626, draft: черновик t628. Демон под node. Пишет check-<метка>.txt.
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

process.on('uncaughtException', (e) => { console.error(e); process.exit(1); });
const LABEL = process.argv[2] === 'draft' ? 'draft' : 'base';
const DRAFT = LABEL === 'draft';
const ROOT = path.join(__dirname, '..', '..');
const DAEMON = path.join(__dirname, LABEL, 'daemon', 'daemon.js');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const DATA = path.join(__dirname, 'data', LABEL + Date.now().toString(36));
fs.mkdirSync(DATA, { recursive: true });
process.env.TERMINALUS_PIPE = `\\\\.\\pipe\\terminalus-t628-${LABEL}`;
process.env.TERMINALUS_DATA = DATA;
const { connect } = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

// Поддельный агент: по строке на stdin ставит заголовок — кадр спиннера codex или claude.
const FAKE = path.join(DATA, 'fake.js');
fs.writeFileSync(FAKE, String.raw`
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  if (d.includes('CODEX')) process.stdout.write('\x1b]0;⠋ | test\x07');
  if (d.includes('CLAUDE')) process.stdout.write('\x1b]0;◐ тема\x07');
});
setInterval(() => {}, 1000);
`);

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const daemon = spawn(NODE, [DAEMON], { env: { ...process.env, NODE_PATH: path.join(ROOT, 'src', 'node_modules') }, stdio: 'ignore', windowsHide: true });

(async () => {
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't628' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) throw new Error('демон не отвечает');
  const ev = [];
  c.on('state', (m) => ev.push(m));
  const stateOf = async (sid) => { const l = await c.request('list'); const s = l.sessions.find((x) => x.sid === sid); return s ? s.state : 'нет вкладки'; };
  // Случай: вкладка вида from в «работает» → update meta → какие события и что в списке.
  const run = async (name, from, spin, meta, expect) => {
    const { session } = await c.request('create', { file: NODE, args: [FAKE], cwd: DATA, project: 't628', cols: 80, rows: 24, meta: { kind: from } });
    const sid = session.sid;
    await sleep(800);
    c.send('write', { sid, data: spin + '\r' });
    await sleep(800);
    const before = await stateOf(sid);
    const k = ev.length;
    const upd = await c.request('update', { sid, meta });
    await sleep(1500);
    const got = ev.slice(k).filter((m) => m.sid === sid).map((m) => `${m.state || "''"}/${m.by}`).join(',') || 'нет';
    const after = await stateOf(sid);
    lines.push(`${name}: до update ${before}; события после: ${got}; в ответе update: ${JSON.stringify(upd.session.state)}; в списке: ${JSON.stringify(after)}`);
    ok(before === 'working', `${name}: до update «работает»`);
    if (expect === 'reset') {
      if (DRAFT) ok(got === "''/kind" && after === '' && upd.session.state === '', `${name}: состояние сброшено, одно событие ''/kind, звука нет (у '' звука нет)`);
      else ok(after === 'working', `${name}: ошибка видна — после смены вида в списке ${after}`);
    } else ok(got === 'нет' && after === 'working', `${name}: вид тот же — состояние не тронуто`);
    await c.request('kill', { sid }).catch(() => {});
  };
  await run('а) codex → claude', 'codex', 'CODEX', { kind: 'claude' }, 'reset');
  await run('б) codex → оболочка', 'codex', 'CODEX', { kind: 'shell' }, 'reset');
  await run('в) codex → meta без вида', 'codex', 'CODEX', {}, 'reset');
  await run('г) claude → codex', 'claude', 'CLAUDE', { kind: 'codex' }, 'reset');
  await run('д) codex → codex (meta с другим полем)', 'codex', 'CODEX', { kind: 'codex', note: 'x' }, 'same');
  await sleep(500);
  await c.request('shutdown').catch(() => {});
})().catch((e) => ok(false, `сбой: ${e && e.stack || e}`)).finally(async () => {
  await sleep(1500);
  try { execFileSync('taskkill', ['/T', '/F', '/PID', String(daemon.pid)], { stdio: 'ignore' }); } catch {}
  let log = '';
  try { log = fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8'); } catch {}
  try { fs.copyFileSync(path.join(DATA, 'logs', 'daemon.log'), path.join(__dirname, `daemon-${LABEL}.log`)); } catch {}
  ok(!/ошибка в команде|необработанная ошибка/.test(log), 'в daemon.log нет ошибок команд и необработанных ошибок');
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(path.join(__dirname, `check-${LABEL}.txt`), `Проверка t628 на демоне ${LABEL}, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  process.exit(0);
});
