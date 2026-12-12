// A fake Claude for check t82: calls the status line from --settings as Claude does (stdin is JSON, the environment is its own),
// and sends hooks to the daemon's receiver. The input lines:
//   sl <id>            - a status line with session_id <id>; its output is printed as an "SL[<output>]" line;
//   sltab <tab> <id>   - the same, but with a foreign tab key in the wrapper's environment;
//   stale <id>         - a status line request started a minute ago (a late line of the previous conversation);
//   hook <event> <id>  - an http hook, as Claude sends it (the headers come from the settings file).
// The daemon's key is not printed to the screen.
const fs = require('fs');
const http = require('http');
const { spawn } = require('child_process');

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const say = (m) => process.stdout.write(m + '\r\n');
let settings = null;
try { settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')); } catch {}
const hookUrl = settings && settings.hooks && settings.hooks.Stop[0].hooks[0].url;
const urlPort = hookUrl ? new URL(hookUrl).port : '';
say(`fake-sl готов; settings ${settings ? 'ok' : 'НЕТ'}; порт в окружении ${process.env.KERMACH_HOOK_PORT || 'нет'}, в url хука ${urlPort || 'нет'}`);

function statusLine(id, env) {
  const child = spawn(settings.statusLine.command, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env });
  let out = '';
  child.stdout.on('data', (c) => { out += c; });
  child.on('close', () => say(`SL[${out}]`));
  child.stdin.end(JSON.stringify({ session_id: id, model: { display_name: 'fake' } }));
}

function post(body) {
  const headers = { 'Content-Type': 'application/json', 'X-Kermach-Token': process.env.KERMACH_HOOK_TOKEN || '', 'X-Kermach-Tab': process.env.KERMACH_TAB_KEY || '' };
  const req = http.request(hookUrl, { method: 'POST', headers }, (res) => { res.resume(); res.on('end', () => say(`POST ${body.hook_event_name} ${res.statusCode}`)); });
  req.on('error', (e) => say(`POST ошибка ${e.code}`));
  req.end(JSON.stringify(body));
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.search(/[\r\n]/)) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const [cmd, a, b] = line.split(/\s+/);
    if (cmd === 'sl') statusLine(a, process.env);
    else if (cmd === 'sltab') statusLine(b, { ...process.env, KERMACH_TAB_KEY: a });
    else if (cmd === 'stale') post({ hook_event_name: 'StatusLine', session_id: a, startedAt: Date.now() - 60000 });
    else if (cmd === 'hook') post({ hook_event_name: a, session_id: b });
  }
});
