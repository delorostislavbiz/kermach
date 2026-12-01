// Проба t580: настоящий codex во вкладке своего демона — какие OSC 9 он шлёт и какое состояние ставит демон.
// node spikes\t580-codex-done\probe.js base|draft — base: копия src\daemon до правки, draft: черновик с правкой onOsc9.
// Ходы в одном разговоре: 1 слово без разрешения, 2 число без разрешения, 3 слово с разрешением (Enter), 4 число с разрешением (Enter),
// 5 разрешение → Esc, 6 разрешение → Ctrl+C. Пишет raw-<метка>.jsonl (сырой вывод pty), osc9-<метка>.txt, result-<метка>.txt, daemon-<метка>.log.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFileSync } = require('child_process');

const LABEL = process.argv[2] === 'draft' ? 'draft' : 'base';
// --ask: ход с командой просит codex запросить разрешение вне песочницы — без этого модель после сбоя песочницы не спрашивала (прогон base, ходы 3–6).
// -a untrusted эта версия codex не принимает (только on-request и never).
const ASK = process.argv.includes('--ask');
const TAG = LABEL + (ASK ? '-ask' : '');
const ESC_HINT = ASK ? ' Песочница на этой машине не работает: сразу запроси разрешение запустить команду вне песочницы.' : '';
const ROOT = path.join(__dirname, '..', '..');
const DAEMON = path.join(__dirname, LABEL, 'daemon', 'daemon.js');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const TEST = (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check');
const HOME = os.homedir();
const DATA = path.join(__dirname, 'data', LABEL + Date.now().toString(36));
fs.mkdirSync(path.join(DATA, 'bin'), { recursive: true });
const LOG = path.join(DATA, 'logs', 'daemon.log');
const out = (n) => path.join(__dirname, `${n}-${TAG}.${n === 'raw' ? 'jsonl' : n === 'daemon' ? 'log' : 'txt'}`);

// Обёртка доверия (t142, образец t39-pick\check.js:76): папка test доверенная только на этот запуск, config.toml не пишется.
const WRAP = path.join(DATA, 'bin', 'codex.cmd');
fs.writeFileSync(WRAP, `@echo off\r\nrem t580: real codex.cmd, folder trusted for this run only (t26)\r\n`
  + `call "${path.join(HOME, '.local', 'bin', 'codex.cmd')}" -c projects.C:\\kermach-check.trust_level=trusted %*\r\n`);
fs.mkdirSync(path.join(TEST, 't580'), { recursive: true });
fs.writeFileSync(path.join(TEST, 't580', 'word.txt'), 'готово\n');
fs.writeFileSync(path.join(TEST, 't580', 'num.txt'), '1580\n');

process.env.TERMINALUS_PIPE = `\\\\.\\pipe\\terminalus-t580-${LABEL}`;
process.env.TERMINALUS_DATA = DATA;
const { connect } = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

const lines = [];
const say = (s) => { lines.push(s); console.log(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms) => { for (let t = 0; t < ms; t += 100) { if (exited) throw new Error('вкладка codex вышла'); if (fn()) return true; await sleep(100); } return false; };

const daemon = spawn(ELECTRON, [DAEMON], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'src', 'node_modules'), TERMINALUS_IDLE_MS: '600000' },
  stdio: 'ignore', windowsHide: true,
});

const T0 = Date.now();
const rel = () => ((Date.now() - T0) / 1000).toFixed(1);
let raw = '';
const rawFile = fs.createWriteStream(out('raw'));
/** @type {{ t: string, body: string }[]} */
const oscs = [];
/** @type {string[]} */
const states = [];
let state = '';
let exited = false;

async function main() {
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't580' }).catch(() => null); if (!c) await sleep(100); }
  if (!c) throw new Error('демон не отвечает');
  say(`${new Date().toISOString()}  демон ${LABEL}${ASK ? ', ходы с запросом разрешения' : ''}: ${DAEMON}, pid ${daemon.pid}`);
  c.on('state', (m) => { state = m.state; states.push(`${rel()} с ${m.state}/${m.by}`); });
  c.on('exit', () => { exited = true; });

  const P1 = 'Это проверка t580. Ответь одним словом: готово. Ничего не читай, команд не запускай.';
  const args = ['/d', '/c', WRAP, '--no-daemon', '-c', 'tui.notifications=true', '-c', 'tui.notification_method=osc9', '-c', 'tui.notification_condition=always',
    '-m', 'gpt-6-astra', '-c', 'model_reasoning_effort=low', P1];
  const { session } = await c.request('create', { file: process.env.ComSpec || 'C:\\WINDOWS\\system32\\cmd.exe', args, cwd: TEST, project: 't580', cols: 120, rows: 40, meta: { kind: 'codex' } });
  const sid = session.sid;
  say(`вкладка ${sid}, pid ${session.pid}`);
  await c.attach(sid, { cols: 120, rows: 40 }, (d) => {
    raw += d;
    rawFile.write(JSON.stringify({ t: rel(), d }) + '\n');
    const re = /\x1b\]9;([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
    let m;
    const seen = oscs.length;
    const all = [];
    while ((m = re.exec(raw))) all.push(m[1]);
    for (const b of all.slice(seen)) oscs.push({ t: rel(), body: b });
  });

  const lastDone = () => { const o = oscs[oscs.length - 1]; return o && !/^Approval requested/.test(o.body) ? o : null; };
  // Ход: ждём OSC 9 конца хода (не «Approval requested») после n уже виденных, потом 3 с — позднее событие состояния.
  async function turn(name, prompt, answer) {
    const before = oscs.length;
    const sBefore = states.length;
    if (prompt) { c.send('write', { sid, data: prompt }); await sleep(700); c.send('write', { sid, data: '\r' }); }
    let asked = false;
    if (answer) {
      asked = await waitFor(() => oscs.slice(before).some((o) => /^Approval requested/.test(o.body)), 120000);
      await sleep(1500);
      if (asked) c.send('write', { sid, data: answer });
    }
    const ended = await waitFor(() => oscs.length > before && lastDone() && oscs.indexOf(lastDone()) >= before, answer && answer !== '\r' ? 20000 : 150000);
    await sleep(3000);
    const got = oscs.slice(before).map((o) => `${o.t} с «${o.body.slice(0, 80)}»`);
    say(`\n— ход ${name}${answer ? ` (вопрос: ${asked ? 'да' : 'НЕТ'}, ответ ${JSON.stringify(answer)})` : ''}`);
    say(`  OSC 9 за ход: ${got.length ? got.join(' | ') : 'нет'}${ended ? '' : ' (конца хода по OSC 9 не дождались)'}`);
    say(`  события state: ${states.slice(sBefore).join(' → ') || 'нет'}`);
    const list = (await c.request('list')).sessions.find((x) => x.sid === sid);
    say(`  состояние вкладки в списке демона: ${list ? list.state : 'вкладки нет'}`);
    return list ? list.state : '';
  }

  await waitFor(() => /›|Ask Codex|context left/.test(raw), 60000);
  await turn('1: слово без разрешения', '', '');
  await turn('2: число без разрешения', 'Ответь одним числом: сумма 580 и 1000. Ничего не читай, команд не запускай.', '');
  await turn('3: слово с разрешением, Enter', 'Выполни команду Get-Content t580\\word.txt и ответь одним словом из файла, больше ничего.' + ESC_HINT, '\r');
  await turn('4: число с разрешением, Enter', 'Выполни команду Get-Content t580\\num.txt и ответь одним числом из файла, больше ничего.' + ESC_HINT, '\r');
  await turn('5: разрешение, Esc', 'Выполни команду Get-Content t580\\num.txt и ответь одним числом из файла, больше ничего.' + ESC_HINT, '\x1b');
  await turn('6: разрешение, Ctrl+C', 'Выполни команду Get-Content t580\\word.txt и ответь одним словом из файла, больше ничего.' + ESC_HINT, '\x03');

  fs.writeFileSync(out('screen'), String((await c.request('read', { sid, format: 'text' }).catch(() => ({ text: '' }))).text || ''));
  fs.writeFileSync(out('osc9'), oscs.map((o) => `${o.t} с  ${JSON.stringify(o.body)}  hex ${Buffer.from(o.body).toString('hex').slice(0, 60)}`).join('\n') + '\n');
  await c.request('kill', { sid }).catch(() => {});
  await sleep(2000);
  await c.request('shutdown').catch(() => {});
}

main().catch((e) => say(`СБОЙ: ${e && e.stack || e}`)).finally(async () => {
  await sleep(2000);
  try { execFileSync('taskkill', ['/T', '/F', '/PID', String(daemon.pid)], { stdio: 'ignore' }); } catch {}
  try { fs.copyFileSync(LOG, out('daemon')); } catch {}
  say(`\nвсе события state: ${states.join(' → ')}`);
  fs.writeFileSync(out('result'), lines.join('\n') + '\n');
  rawFile.end();
  process.exit(0);
});
