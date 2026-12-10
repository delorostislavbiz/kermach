// Проба t1210: состояния Codex по хукам и меню до разговора. Свой демон (Electron как Node) на своём канале и в своей папке данных,
// вкладка вида codex с поддельным Codex (fake-codex.js): события идут через настоящую обёртку codex-hook.js и приёмник демона.
// Красный способ — T1210_DAEMON=spikes\before-t1210\daemon.js (копия до правки).
// Итог — result.txt (или result-red.txt для копии).
process.on('uncaughtException', (e) => { console.log(`сбой: ${e && e.stack || e}`); process.exit(1); });
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const RED = !!process.env.T1210_DAEMON;
const SRC_DAEMON = path.join(ROOT, 'daemon');
// Копия до правки должна лежать рядом с platform.js и прочими: папка red\ — файлы src\daemon и копия демона вместо daemon.js.
const RED_DIR = path.join(__dirname, 'red');
if (RED) {
  fs.mkdirSync(RED_DIR, { recursive: true });
  for (const f of fs.readdirSync(SRC_DAEMON)) if (f.endsWith('.js')) fs.copyFileSync(path.join(SRC_DAEMON, f), path.join(RED_DIR, f));
  fs.copyFileSync(path.resolve(process.env.T1210_DAEMON), path.join(RED_DIR, 'daemon.js'));
}
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const DAEMON = OTHER || (RED ? path.join(RED_DIR, 'daemon.js') : path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js'));
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const RESULT = path.join(__dirname, RED ? 'result-red.txt' : 'result.txt');

const DATA = path.join(__dirname, 'data', 'r' + Date.now().toString(36) + process.pid);
const CMD = path.join(DATA, 'cmd');
fs.mkdirSync(CMD, { recursive: true });
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1210-${process.pid}`;
process.env.KERMACH_DATA = DATA;
const { connect } = require(path.join(SRC_DAEMON, 'client.js'));

const lines = [`Проба t1210, ${new Date().toISOString()}, демон ${RED ? process.env.T1210_DAEMON : 'src\\daemon\\daemon.js'}`];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

let daemon = null;
let step = 0;
/** Команда поддельному Codex; ждёт, пока он её выполнит. */
async function fake(cmd) {
  step++;
  fs.writeFileSync(path.join(CMD, `go-${step}.json`), JSON.stringify(cmd));
  for (let t = 0; t < 10000; t += 50) { if (fs.existsSync(path.join(CMD, `done-${step}`))) return true; await sleep(50); }
  return false;
}

async function main() {
  daemon = spawn(ELECTRON, [DAEMON], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_PATH: path.join(ROOT, 'node_modules'), KERMACH_IDLE_MS: '120000' },
    stdio: 'ignore', windowsHide: true,
  });
  let c = null;
  for (let i = 0; i < 100 && !c; i++) { c = await connect({ role: 'check', name: 't1210' }).catch(() => null); if (!c) await sleep(100); }
  if (!ok(c, 'демон ответил')) return;

  // 1. Флаги хука: четыре события и одна таблица доверия.
  const args = c.codexHookArgs;
  const events = args.filter((a) => /^hooks\.[A-Za-z]+=/.test(a) && !a.startsWith('hooks.state=')).map((a) => a.slice(6, a.indexOf('=')));
  const tables = args.filter((a) => a.startsWith('hooks.state='));
  ok(['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Stop'].every((e) => events.includes(e)), `флаги хука Codex: события ${events.join(', ') || 'нет'}`);
  ok(tables.length === 1 && (tables[0].match(/trusted_hash/g) || []).length === events.length, `доверие одной таблицей hooks.state на все события: таблиц ${tables.length}`);

  /** @type {{ state: string, by: string, t: number }[]} */
  const seen = [];
  const t0 = Date.now();
  let sid = '';
  c.on('state', (m) => { if (m.sid === sid) seen.push({ state: m.state, by: m.by, t: Date.now() - t0 }); });
  const r = await c.request('create', { file: process.execPath, args: [path.join(__dirname, 'fake-codex.js'), CMD], cwd: DATA, cols: 100, rows: 30, title: 't1210', meta: { kind: 'codex' } });
  sid = r.session.sid;
  await c.request('attach', { sid }).catch(() => {});
  const last = () => seen.length ? seen[seen.length - 1] : { state: '', by: '' };
  /** Ждать состояние до ms; вернуть последнее. */
  const want = async (state, ms = 3000) => { for (let t = 0; t < ms && last().state !== state; t += 50) await sleep(50); return last(); };
  const show = (x) => `${x.state || 'нет'}${x.by ? ` (${x.by})` : ''}`;

  // 2. Меню до разговора (d254): «Hooks need review» — ждёт ответа; выбор сделан, меню ушло — снова «состояния нет».
  await fake({ print: '\x1b[2J\x1b[H\r\n  Hooks need review\r\n  1 hook is new or changed.\r\n  Hooks can run outside the sandbox after you trust them.\r\n\r\n'
    + '› 1. Review hooks\r\n  2. Trust all and continue\r\n  3. Continue without trusting (hooks won\'t run)\r\n\r\n  enter confirm · esc skip\r\n' });
  let x = await want('waiting');
  ok(x.state === 'waiting', `меню «Hooks need review» до разговора → ждёт ответа: ${show(x)}`);
  await c.request('write', { sid, data: '3' }).catch(() => {});
  await c.request('write', { sid, data: '\r' }).catch(() => {});
  await fake({ print: '\x1b[2J\x1b[H\r\n>_ OpenAI Codex (v0.163.0)\r\n\r\n› Ask Codex to do anything\r\n' });
  x = await want('', 3000);
  ok(x.state === '', `меню ушло после выбора → состояния нет, а не «работает»: ${show(x)}`);

  // 3. Ход по хукам (d117, d111): SessionStart (номер A) → UserPromptSubmit → работает.
  await fake({ event: 'SessionStart', session: A, extra: { source: 'startup' } });
  await fake({ event: 'UserPromptSubmit', session: A, extra: { prompt: 'привет' } });
  x = await want('working');
  ok(x.state === 'working' && x.by === 'hook', `UserPromptSubmit → работает по хуку: ${show(x)}`);
  // Чужой номер во время хода (вложенный codex с тем же ключом вкладки) не гасит «работает».
  await fake({ event: 'Stop', session: B });
  await sleep(600);
  // Вся история состояний — в сообщении: по одному последнему причину сбоя не видно (CI 47459868884, попытка 1).
  ok(last().state === 'working', `Stop с чужим номером разговора во время хода — не «готов»: ${show(last())}${last().state === 'working' ? '' : ` [история: ${seen.map((s) => `${s.t} ${show(s)}`).join(', ')}]`}`);
  // Запрос разрешения → ждёт ответа; отказ «3» + Enter → работает (ввод); Stop → готов, без OSC 9.
  await fake({ event: 'PermissionRequest', session: A, extra: { tool_name: 'Bash', tool_input: { command: 'rm -rf build' } } });
  x = await want('waiting');
  ok(x.state === 'waiting' && x.by === 'hook', `PermissionRequest → ждёт ответа по хуку: ${show(x)}`);
  await c.request('write', { sid, data: '3' }).catch(() => {});
  x = await want('working');
  ok(x.state === 'working', `отказ «3» → работает (ввод): ${show(x)}`);
  await fake({ event: 'Stop', session: A });
  x = await want('done');
  ok(x.state === 'done' && x.by === 'hook', `Stop после отказа → готов по хуку, «работает» не висит до OSC 9: ${show(x)}`);
  // Второй ход: снова UserPromptSubmit → работает сразу, без строки хода на экране.
  await fake({ event: 'UserPromptSubmit', session: A });
  x = await want('working');
  ok(x.state === 'working' && x.by === 'hook', `второй ход: UserPromptSubmit → работает по хуку: ${show(x)}`);
  await fake({ event: 'Stop', session: A });
  x = await want('done');
  ok(x.state === 'done', `второй ход: Stop → готов: ${show(x)}`);
  lines.push(`     переходы: ${seen.map((s) => `${s.t} мс ${show(s)}`).join('; ')}`);

  await c.request('kill', { sid }).catch(() => {});
  await sleep(300);
  await c.request('shutdown').catch(() => {});
}

main().catch((e) => ok(false, `сбой: ${e && e.stack || e}`)).finally(async () => {
  for (let t = 0; t < 5000 && daemon && daemon.exitCode === null; t += 100) await sleep(100);
  if (daemon && daemon.exitCode === null) { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(daemon.pid)], { stdio: 'ignore' }); } catch {} }
  try { lines.push('--- daemon.log (состояния и приёмник)', ...fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n').filter((l) => /состояние|приёмник|хук Codex/.test(l)).slice(0, 40)); } catch {}
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
});
