// t1826 (из t1773): подставной Claude. Хуки — на приёмник демона, как spikes\t1766-sleep\fake-claude.js. Ввод показывает на экране (сырой режим),
// каждую строку пишет в журнал LINE (как запись разговора jsonl), потом UserPromptSubmit и Stop — вкладка снова «готово».
// t1826: ход прогрева длится 1,5 с — проба успевает нажать букву посреди него.
// При запуске — ARGS и Stop через 0,5 с: вкладка в «готово», демон может её усыпить.
// t2039: поле ввода как у Claude 2.1.x — «❯» между двумя чертами «────» (spikes\t2029-shell-warm\npm\node_modules\@anthropic-ai\claude-code\cli.js):
// демон греет и вкладку Claude только при пустом поле внизу экрана (daemon.js inputBox). Отправленная строка остаётся над полем как «❯ строка».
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
/** Поле внизу: курсор после «❯ » (DECSC/DECRC), нижняя черта под ним. */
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
      // Поле с рамкой стирается, строка остаётся над будущим полем (как у Claude после Enter).
      process.stdout.write(`\r\x1b[1A\x1b[J❯ ${l}\r\n`);
      busy = busy.then(async () => {
        await post('UserPromptSubmit'); title('◐'); await sleep(l.startsWith('[Kermach') ? 1500 : 100); await post('Stop');
        // t1841: настоящий Claude рисует кадр спиннера через 50–150 мс после Stop (d813), потом ✳.
        await sleep(100); title('◑'); await sleep(50); title('✳'); process.stdout.write(`\r\nответ: принято`); box();
      });
    } else { line += ch; process.stdout.write(ch); }
  }
});
setInterval(() => {}, 60000);
