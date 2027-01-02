// t2152: screens of the real claude in C:/kermach-check without a single request: typing, Ctrl+R, menus, a previous command. Enter is pressed only on local commands,
// in the menus themselves - Esc. The snapshots are screens/<name>.txt and .ansi.txt. Run: node capture.js
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const M = path.join(__dirname, '..', '..', '..', '..', 'node_modules');
const pty = require(path.join(M, 'node-pty'));
const { Terminal } = require(path.join(M, '@xterm', 'headless'));
const { SerializeAddon } = require(path.join(M, '@xterm', 'addon-serialize'));
const OUT = path.join(__dirname, '..', '..', '..', 'fixtures', 'claude-screens', process.env.T2152_OUT || 'screens');
fs.mkdirSync(OUT, { recursive: true });
const SET = path.join(os.homedir(), '.claude', 'settings.json');
const hash = () => crypto.createHash('sha256').update(fs.readFileSync(SET)).digest('hex').slice(0, 16);
const h0 = hash();
const env = { ...process.env };
for (const k of Object.keys(env)) if (/^(CLAUDE|KERMACH_|TERMINALUS_|ORCA_)/i.test(k)) delete env[k];
for (const k of (process.env.T2152_DROP || '').split(',')) if (k) delete env[k];
const exe = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const id = crypto.randomUUID();
const ver = execFileSync(exe, ['--version'], { encoding: 'utf8' }).trim();
const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'capture.txt'), `${s}\n`); };
log(`claude ${ver}, разговор ${id}, ${new Date().toISOString()}`);
const t = new Terminal({ cols: 125, rows: 40, scrollback: 500, allowProposedApi: true });
const ser = new SerializeAddon();
t.loadAddon(ser);
const p = pty.spawn(exe, ['--strict-mcp-config', '--model', 'haiku', '--permission-mode', 'default', '--name', 'test-t2152', '--session-id', id], { name: 'xterm-256color', cols: 125, rows: 40, cwd: 'C:/kermach-check', env });
p.onData((d) => t.write(d));
t.onData((d) => p.write(d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = () => { const b = t.buffer.active, a = []; for (let i = 0; i < b.length; i++) a.push(b.getLine(i).translateToString(true)); return a.join('\n'); };
const shot = (n) => { fs.writeFileSync(path.join(OUT, `${n}.txt`), text()); fs.writeFileSync(path.join(OUT, `${n}.ansi.txt`), ser.serialize()); log(`снимок ${n}`); };
const key = async (s, ms = 1500) => { p.write(s); await sleep(ms); };
const done = () => { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)]); } catch {} log(`settings.json ${h0} -> ${hash()}`); process.exit(0); };
setTimeout(() => { log('срок 120 с'); done(); }, 120000);
(async () => {
  await sleep(12000); shot('1-empty'); log(`TERM ${env.TERM}, COLORTERM ${env.COLORTERM}, MSYSTEM ${env.MSYSTEM}; знак поля: ${(/^[>❯]/m.exec(text()) || ['нет'])[0]}`);
  if (process.env.T2152_FIRST) return done();
  if (/trust (this|the) folder/i.test(text())) { log('вопрос о доверии — стоп'); return done(); }
  await key('привет проба'); shot('2-typed');
  await key('\x03'); shot('2b-cleared');
  await key('\x12'); shot('3-search');
  await key('zzqqнетслова'); shot('3b-search-none');
  await key('\x1b'); await key('\x03'); shot('3c-closed');
  // A menu only if the box is clean: otherwise Enter would send the old line as a request (d1006).
  for (const [cmd, n] of [['/model', '4-model'], ['/rewind', '5-rewind'], ['/add-dir', '6-adddir']]) {
    await key(cmd, 1200);
    const row = text().split('\n').filter((r) => /^[>❯]/.test(r)).pop() || '';
    if (row.replace(/\s/g, '').slice(1) !== cmd) { log(`${cmd}: в поле «${row}» — Enter не жму`); return done(); }
    await key('\r', 2500); shot(n); await key('\x1b');
  }
  await key('\x1b[A'); await key('\x1b[A'); shot('7-history');
  await key('\x03'); shot('8-empty-again');
  done();
})();
