// t2032, разведка: как выглядит рамка поля ввода настоящего claude с --agent и -n, при стрелке вверх (история) и Ctrl+R.
// Без окна: node-pty + @xterm/headless из src, запуск electron.exe с ELECTRON_RUN_AS_NODE=1. Папка — C:\kermach-check. src не правит.
// Запуск: set ELECTRON_RUN_AS_NODE=1 && node_modules\electron\dist\electron.exe spikes\t2032-agent-warm\look.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const OUT = path.join(__dirname, 'look-result.txt');
const out = [];
const save = () => fs.writeFileSync(OUT, out.join('\n') + '\n');
process.on('uncaughtException', (e) => { out.push(`сбой: ${e && e.stack || e}`); save(); process.exit(1); });
const SRC = path.join(__dirname, '..', '..', 'src');
const pty = require(path.join(SRC, 'node_modules', 'node-pty'));
const { Terminal } = require(path.join(SRC, 'node_modules', '@xterm', 'headless'));
const CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^(CLAUDE|KERMACH_|TERMINALUS_|ORCA_|ELECTRON_)/i.test(k)) delete env[k];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COLS = 123, ROWS = 40;
const pids = [];

/** Последние непустые строки экрана, обрезанные, как в inputBox демона. */
const tailOf = (term, n = 12) => {
  const b = term.buffer.active;
  const ls = [];
  for (let i = Math.max(0, b.length - 40); i < b.length; i++) { const s = (b.getLine(i)?.translateToString(true) ?? '').trim(); if (s) ls.push(s); }
  return ls.slice(-n);
};
const waitFor = async (fn, ms) => { for (let t = 0; t < ms; t += 250) { if (fn()) return true; await sleep(250); } return false; };

async function one(name, args) {
  const id = crypto.randomUUID();
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 1000 });
  const p = pty.spawn(CLAUDE, ['--permission-mode', 'default', '--strict-mcp-config', '--model', 'haiku', '--session-id', id, ...args], { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check'), env });
  pids.push(p.pid);
  p.onData((d) => term.write(d));
  out.push('', `=== ${name}: claude ${args.join(' ')} — разговор ${id}, pid ${p.pid}`);
  const shot = (what) => { out.push(`--- ${what}:`, ...tailOf(term).map((s) => `|${s}`)); save(); };
  const up = await waitFor(() => tailOf(term).some((s) => /^❯/.test(s)), 60000);
  await sleep(2500);
  shot(up ? 'после запуска' : 'поле ❯ не появилось за 60 с');
  if (up) {
    p.write('\x1b[A'); await sleep(1500); shot('стрелка вверх');
    p.write('\x1b'); await sleep(1200); p.write('\x03'); await sleep(1200);
    p.write('\x12'); await sleep(1500); shot('Ctrl+R');
    p.write('\x1b'); await sleep(1500); shot('после Esc');
  }
  p.write('\x03'); await sleep(400); p.write('\x03');
  await waitFor(() => false, 3000);
  try { p.kill(); } catch {}
  try { require('child_process').execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore' }); } catch {}
}

(async () => {
  try { out.push(`claude ${require('child_process').execFileSync(CLAUDE, ['--version'], { encoding: 'utf8', env, cwd: (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check') }).trim()}`); } catch (e) { out.push(`версия не узнана: ${e.message}`); }
  await one('think', ['--agent', 'think']);
  await one('seo-lead', ['--agent', 'seo-agent:seo-lead']);
  await one('name', ['-n', 'проба t2032 имя']);
  await one('agent+name', ['--agent', 'think', '-n', 'проба-t2032']);
  out.push('', `pid: ${pids.join(', ')}`);
  save();
  process.exit(0);
})();
