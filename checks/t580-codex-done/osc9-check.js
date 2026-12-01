// Проверка t580 без настоящего codex: вкладка kind codex печатает OSC 9 разных видов, демон должен ставить состояние так:
// «4;1;50», «4;0» (прогресс ConEmu), «9;путь», «1;500», «2;текст» (другие виды ConEmu) — ничего; «5» — done; «1572» (ответ-число) — done; «Approval requested: …» — waiting; «готово» — done.
// node spikes\t580-codex-done\osc9-check.js base|draft — пишет osc9-check-<метка>.txt. На base ответ-число должен дать «НЕТ».
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const LABEL = process.argv[2] === 'draft' ? 'draft' : 'base';
const ROOT = path.join(__dirname, '..', '..');
const DAEMON = path.join(__dirname, LABEL, 'daemon', 'daemon.js');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const DATA = path.join(__dirname, 'data', 'c' + LABEL + Date.now().toString(36));
fs.mkdirSync(DATA, { recursive: true });
process.env.TERMINALUS_PIPE = `\\\\.\\pipe\\terminalus-t580c-${LABEL}`;
process.env.TERMINALUS_DATA = DATA;
const { connect } = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

// Поддельный codex: строка на stdin — тело OSC 9.
const FAKE = path.join(DATA, 'fake.js');
fs.writeFileSync(FAKE, "process.stdin.setEncoding('utf8');process.stdout.write('fake codex ready\\r\\n');let b='';"
  + "process.stdin.on('data',(d)=>{b+=d;let i;while((i=b.indexOf('\\r'))>=0){const l=b.slice(0,i);b=b.slice(i+1);process.stdout.write('\\x1b]9;'+l+'\\x07');}});");

const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const daemon = spawn(ELECTRON, [DAEMON], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'src', 'node_modules') }, stdio: 'ignore', windowsHide: true });

const CASES = [
  ['4;1;50', ''], ['4;0', ''], ['4;3', ''], ['Approval requested: "C:\\x"', 'waiting'], ['1572', 'done'],
  ['Approval requested: "C:\\y"', 'waiting'], ['готово', 'done'], ['4;2;100', ''],
  // Другие виды ConEmu и Windows Terminal: 9;9 — папка (приглашения PowerShell, oh-my-posh), 9;1 — пауза, 9;2 — окно сообщения.
  ['Approval requested: "C:\\z"', 'waiting'], ['9;C:\\kermach-check', ''], ['9;"C:\\Users\\x"', ''], ['1;500', ''], ['2;сообщение', ''],
  ['5', 'done'],
];

(async () => {
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't580c' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) throw new Error('демон не отвечает');
  const ev = [];
  c.on('state', (m) => ev.push(`${m.state}/${m.by}`));
  const { session } = await c.request('create', { file: NODE, args: [FAKE], cwd: DATA, project: 't580c', cols: 100, rows: 30, meta: { kind: 'codex' } });
  let out = '';
  await c.attach(session.sid, { cols: 100, rows: 30 }, (d) => { out += d; });
  for (let i = 0; i < 50 && !out.includes('ready'); i++) await sleep(100);
  for (const [body, want] of CASES) {
    const n = ev.length;
    // После «ждёт» строка с \r — ещё и ответ человека (onInput, событие …/input): его не считаем, смотрим только osc9.
    c.send('write', { sid: session.sid, data: body + '\r' });
    await sleep(700);
    const got = ev.slice(n).filter((e) => !e.endsWith('/input'));
    ok(want ? got.join(',') === `${want}/osc9` : got.length === 0, `OSC 9 «${body}» → ${want ? `${want}/osc9` : 'без события'}: ${got.join(',') || 'нет события'}`);
  }
  await c.request('kill', { sid: session.sid }).catch(() => {});
  await sleep(500);
  await c.request('shutdown').catch(() => {});
})().catch((e) => ok(false, `сбой: ${e && e.stack || e}`)).finally(async () => {
  await sleep(1500);
  try { execFileSync('taskkill', ['/T', '/F', '/PID', String(daemon.pid)], { stdio: 'ignore' }); } catch {}
  let log = '';
  try { log = fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8'); } catch {}
  ok(!/ошибка в команде|необработанная ошибка/.test(log), 'в daemon.log нет ошибок команд и необработанных ошибок');
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(path.join(__dirname, `osc9-check-${LABEL}.txt`), `Проверка t580 OSC 9 на демоне ${LABEL}, ${new Date().toISOString()}\n${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  process.exit(0);
});
