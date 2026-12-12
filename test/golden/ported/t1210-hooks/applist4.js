// Probe t1210: will Codex accept four hooks from -c (SessionStart, UserPromptSubmit, PermissionRequest, Stop) with trust given by one hooks.state table.
// The model is spikes\t785-hash\applist.js. ~/.codex is only read (hashes before and after). The working folder is C:\kermach-check.
// Run: node applist4.js → applist4.txt
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TEST = (process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check');
const HOOK = path.join(__dirname, '..', '..', '..', '..', 'daemon', 'codex-hook.js');
const COMMAND = `node ${HOOK}`;
const TIMEOUT = 5;
const q = JSON.stringify;
const sorted = (v) => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
const EVENTS = { SessionStart: 'session_start', UserPromptSubmit: 'user_prompt_submit', PermissionRequest: 'permission_request', Stop: 'stop' };
const args = ['app-server'];
const state = [];
const ours = {};
for (const [ev, name] of Object.entries(EVENTS)) {
  const hash = 'sha256:' + crypto.createHash('sha256').update(q(sorted({ event_name: name, hooks: [{ type: 'command', command: COMMAND, timeout: TIMEOUT, async: false }] }))).digest('hex');
  const key = `C:\\<session-flags>\\config.toml:${name}:0:0`;
  ours[key] = hash;
  args.push('-c', `hooks.${ev}=[{hooks=[{type="command",command=${q(COMMAND)},timeout=${TIMEOUT}}]}]`);
  state.push(`${q(key)}={trusted_hash=${q(hash)}}`);
}
args.push('-c', `hooks.state={${state.join(',')}}`);

const HOME = os.homedir();
const real = [path.join(HOME, '.codex', 'config.toml'), path.join(HOME, '.codex', 'hooks.json')];
const hashOf = (f) => { try { return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12); } catch { return 'нет файла'; } };
const before = real.map(hashOf);

const CODEX = path.join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
const lines = [`аргументы: ${q(args)}`];
const p = spawn(process.execPath, [CODEX, ...args], { cwd: TEST, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
lines.push(`pid: ${p.pid}`);
let buf = '';
let err = '';
const waiting = new Map();
p.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  }
});
p.stderr.on('data', (d) => { err += d; });
let n = 0;
const request = (method, params) => new Promise((resolve) => { const id = ++n; waiting.set(id, resolve); p.stdin.write(JSON.stringify({ method, id, params }) + '\n'); });
const finish = (verdict) => {
  try { execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)], { stdio: 'ignore' }); } catch {}
  const after = real.map(hashOf);
  lines.push(`~/.codex: ${before.join() === after.join() ? 'не менялся' : 'ИЗМЕНИЛСЯ'}`);
  if (err.trim()) lines.push('--- stderr (начало)', err.trim().slice(0, 1500));
  lines.push('', verdict);
  fs.writeFileSync(path.join(__dirname, 'applist4.txt'), lines.join('\n') + '\n');
  console.log(verdict);
  process.exit(0);
};
setTimeout(() => finish('ИТОГ: НЕТ — app-server не ответил за 60 с'), 60000).unref();
(async () => {
  const init = await request('initialize', { clientInfo: { name: 'kermach_probe', title: 'Kermach t1210', version: '0.0.0' } });
  lines.push(`initialize: ${init.error ? 'ошибка ' + q(init.error) : 'ответ есть'}, ${init.result && init.result.userAgent}`);
  p.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
  const r = await request('hooks/list', { cwds: [TEST] });
  if (r.error) return finish(`ИТОГ: НЕТ — hooks/list: ${q(r.error)}`);
  const all = [];
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') { if (typeof v.key === 'string' && typeof v.currentHash === 'string') all.push(v); else Object.values(v).forEach(walk); } };
  walk(r.result);
  const mine = all.filter((h) => String(h.key).includes('<session-flags>'));
  let ok = 0;
  for (const h of mine) {
    const good = h.trustStatus === 'trusted' && ours[h.key] === h.currentHash;
    if (good) ok++;
    lines.push(`  ${h.key} | ${h.trustStatus} | хэш ${ours[h.key] === h.currentHash ? 'совпал' : 'ДРУГОЙ ' + h.currentHash}`);
  }
  finish(`ИТОГ: доверены ${ok} из ${Object.keys(EVENTS).length}`);
})().catch((e) => finish(`ИТОГ: НЕТ — сбой: ${e && e.stack || e}`));
