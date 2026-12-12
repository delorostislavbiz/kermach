// t1826 (from t1773): a fake Claude. Hooks go to the daemon's receiver, like spikes\t1766-sleep\fake-claude.js. It shows the input on screen (raw mode),
// writes every line into the LINE log (like the jsonl record of a conversation), then UserPromptSubmit and Stop - the tab is "ready" again.
// t1826: a warm-up turn lasts 1.5 s - the probe has time to press a letter in the middle of it.
// At start: ARGS and a Stop after 0.5 s: the tab becomes "ready", the daemon may put it to sleep.
// t2039: the input box is like Claude 2.1.x - a prompt arrow between two rules (spikes\t2029-shell-warm\npm\node_modules\@anthropic-ai\claude-code\cli.js):
// the daemon warms a Claude tab only when the box at the bottom of the screen is empty (the inputBox check). A sent line stays above the box as a prompt-arrow line.
const fs = require('fs');
const http = require('http');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const sessionId = arg('--session-id') || arg('--resume');
const LOG = path.join(process.env.T1773_LOGS || __dirname, 'claude.txt');
const put = (s) => { try { fs.appendFileSync(LOG, `${s}\n`); } catch {} };
put(`ARGS ${argv.includes('--resume') ? 'resume' : 'new'} ${sessionId} pid ${process.pid}`);
let settings = null;
try { settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')); } catch {}

/** @param {string} ev */
function post(ev) {
  return new Promise((resolve) => {
    const h = settings && settings.hooks && settings.hooks[ev] && settings.hooks[ev][0].hooks[0];
    if (!h) return resolve('нет хука');
    const headers = { 'Content-Type': 'application/json' };
    for (const [k, v] of Object.entries(h.headers || {})) {
      headers[k] = String(v).replace(/\$\{?([A-Z_][A-Z0-9_]*)\}?/g, (_m, name) => ((h.allowedEnvVars || []).includes(name) ? process.env[name] || '' : ''));
    }
    const body = JSON.stringify({ session_id: sessionId, hook_event_name: ev, cwd: process.cwd(), transcript_path: '' });
    const req = http.request(h.url, { method: 'POST', headers, timeout: 5000 }, (res) => { res.resume(); res.on('end', () => resolve(String(res.statusCode))); });
    req.on('timeout', () => { req.destroy(); resolve('таймаут'); });
    req.on('error', (e) => resolve(`ошибка ${e.code || e.message}`));
    req.end(body);
  });
}
/** @param {string} c */
const title = (c) => process.stdout.write(`\x1b]0;${c} Claude Code\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const RULE = '─'.repeat(60);
/** The box at the bottom: the cursor after the prompt arrow (DECSC/DECRC), the bottom rule under it. */
const box = () => process.stdout.write(`\r\n${RULE}\r\n❯ \x1b7\r\n${RULE}\x1b8`);
process.stdout.write(`● fake claude t1826: ${argv.includes('--resume') ? 'resume' : 'new'} ${sessionId}`);
box();
setTimeout(() => { void post('Stop'); }, 500);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
let line = '';
let busy = Promise.resolve();
process.stdin.on('data', (d) => {
  for (const ch of d.toString('utf8')) {
    if (ch === '\r' || ch === '\n') {
      const l = line;
      line = '';
      if (!l) continue;
      put(`LINE ${sessionId} ${l}`);
      // The framed box is erased and the line stays above the future box (like Claude after Enter).
      process.stdout.write(`\r\x1b[1A\x1b[J❯ ${l}\r\n`);
      busy = busy.then(async () => {
        await post('UserPromptSubmit'); title('◐'); await sleep(l.startsWith('[Kermach') ? 1500 : 100); await post('Stop');
        // t1841: the real Claude draws a spinner frame 50-150 ms after Stop (d813), then the final star.
        await sleep(100); title('◑'); await sleep(50); title('✳'); process.stdout.write(`\r\nответ: принято`); box();
      });
    } else { line += ch; process.stdout.write(ch); }
  }
});
setInterval(() => {}, 60000);
