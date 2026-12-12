// t1316: the daemon exits at start if a live daemon listens on the old channel terminalus-<user>.
// The user name is faked (preload.js), the data folder is its own (KERMACH_DATA) - the owner's channel and folder are not touched.
// 1) a fake server on the old channel → the daemon exits with code 0, the journal has a line about the old channel, there is no new channel;
// 2) no old channel → the daemon listens on the new one; the time until the journal line that it is listening - before and after the fix.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
// [kermach-next] --daemon <file>: the same check on another daemon file (plan 6.2).
const OTHER = process.argv.includes('--daemon') ? path.resolve(process.argv[process.argv.indexOf('--daemon') + 1]) : '';
const DAEMON = OTHER || path.join(ROOT, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
const OLD = path.join(__dirname, '..', 'before-t1316', 'daemon.js');
const PRELOAD = path.join(__dirname, 'preload.js');
const RESULT = path.join(__dirname, 'result.txt');
const USER = `t1316p${process.pid}`;
const NEW_PIPE = `\\\\.\\pipe\\kermach-${USER}`;
const OLD_PIPE = `\\\\.\\pipe\\terminalus-${USER}`;

const lines = [];
let bad = 0;
const ok = (c, m) => { lines.push(`${c ? 'да ' : 'НЕТ'}  ${m}`); if (!c) bad++; };
const info = (m) => lines.push(`     ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pipeExists = (p) => fs.readdirSync('\\\\.\\pipe\\').some((n) => n.toLowerCase() === p.replace(/^\\\\\.\\pipe\\/, '').toLowerCase());
const kids = [];

function env(data) {
  // [kermach-next] D-012, the working-tree rule: this check leaves the pipe to the daemon on purpose (the user name is
  // a stand-in), so it names the channel in words, as a dev run of the stable app does.
  const e = { ...process.env, ELECTRON_RUN_AS_NODE: '1', KERMACH_DATA: data, KERMACH_CHANNEL: 'stable' };
  for (const k of Object.keys(e)) if (/^(ORCA|TERMINALUS)_/i.test(k) || /^KERMACH_(PIPE|TAB|BROWSER)/i.test(k)) delete e[k];
  return e;
}

/** Starts the daemon; waits for its exit or for the journal line that it is listening. */
async function run(label, old, data) {
  fs.mkdirSync(data, { recursive: true });
  const args = old ? [PRELOAD, '--t1316-user', USER, '--t1316-old', OLD] : ['-r', PRELOAD, DAEMON, '--t1316-user', USER];
  const t0 = process.hrtime.bigint();
  const p = spawn(ELECTRON, args, { env: env(data), stdio: 'ignore', windowsHide: true });
  kids.push(p);
  let code = null;
  p.on('exit', (c) => { code = c; });
  const log = path.join(data, 'logs', 'daemon.log');
  const read = () => { try { return fs.readFileSync(log, 'utf8'); } catch { return ''; } };
  for (let i = 0; i < 1500; i++) {
    if (code !== null || /слушаю /.test(read())) break;
    await sleep(10);
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { p, ms, code: () => code, text: read };
}
function kill(p) { if (p.exitCode === null) try { execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore' }); } catch {} }

(async () => {
  const base = path.join(__dirname, 'data', String(process.pid));
  // 1) a live "old daemon"
  const fake = net.createServer((s) => s.end());
  await new Promise((r) => fake.listen(OLD_PIPE, r));
  const a = await run('fake', false, path.join(base, 'a'));
  await sleep(300);
  ok(a.code() === 0, `при живом старом канале демон вышел сам, код ${a.code()}`);
  ok(/на старом канале .*terminalus-t1316p\d+ слушает живой демон, выхожу/.test(a.text()), 'в журнале строка про старый канал');
  ok(!/слушаю /.test(a.text()) && !pipeExists(NEW_PIPE), 'новый канал не открыт, второго демона нет');
  info(`журнал: ${a.text().trim().split('\n').pop()}`);
  kill(a.p);
  fake.close();
  await sleep(200);

  // 2) no old channel: the start time before and after, 5 launches each, interleaved
  const t = { old: [], cur: [] };
  for (let i = 0; i < 5; i++) {
    for (const old of [true, false]) {
      const r = await run(old ? 'old' : 'cur', old, path.join(base, `${old ? 'o' : 'n'}${i}`));
      const up = /слушаю /.test(r.text());
      if (!old) ok(up && r.code() === null, `без старого канала демон слушает новый (запуск ${i + 1})`);
      if (up) t[old ? 'old' : 'cur'].push(r.ms);
      kill(r.p);
      await sleep(200);
    }
  }
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] || NaN;
  info(`до «слушаю», мс: до правки ${t.old.map(Math.round).join(' ')}; после ${t.cur.map(Math.round).join(' ')}`);
  ok(t.old.length === 5 && med(t.cur) - med(t.old) < 50, `медиана после ${Math.round(med(t.cur))} мс, до ${Math.round(med(t.old))} мс — разница меньше 50 мс`);
  ok(!pipeExists(NEW_PIPE) && !pipeExists(OLD_PIPE), 'после пробы своих каналов не осталось');

  lines.push(`ИТОГ: ${bad ? `НЕТ (${bad})` : 'всё прошло'}`);
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
})().catch((e) => { for (const k of kids) kill(k); fs.writeFileSync(RESULT, `ИТОГ: НЕТ (ошибка пробы: ${e.stack || e})\n`); console.error(e); process.exit(1); });
