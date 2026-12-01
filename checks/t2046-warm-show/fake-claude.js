// t2046: копия подставного t2039 (spikes\t-warm-tab\fake-claude.js) и три добавки для значка прогрева:
//   /frameless — поле «> » без черт: так выглядела бы другая версия Claude, чьё поле правило inputBox не узнаёт; /framed — снова с рамкой;
//   /slow — запрос, на который «Claude» отвечает SLOW_MS (идёт ответ); хуки шлют transcript_path — файл с полем version, как журнал разговора.
// Местные команды /frameless и /framed хуков не шлют. Журнал — T2046_LOGS\claude.txt. Дальше — описание t2039.
// t2039: подставной Claude для ВКЛАДКИ Claude (warmBy 'tab'): хуки на приёмник демона по --settings, номер разговора — --session-id (как t1826),
// экран — как у Claude 2.1.x (как t2029 и снимки настоящего claude .kermach\proofs\t2030\screen-*-start.txt):
//   поле — «❯» между двумя чертами, верхняя черта с именем разговора у --name («──── имя ─», t2032);
//   стрелка вверх (ESC [A или ESC O A) — в поле прошлая команда, над полем «─── History 1/1 ───» (screen-3b-history-start.txt);
//   Ctrl+R — поиск: поле то же, ниже строка «search prompts:» (screen-4c-search-start.txt:33, :37); Enter отправляет набранное как запрос;
//   /model — выбор без поля, «❯ 5. Haiku 5.5 ✔» (screen-4a-model-start.txt); Enter — «Kept model», Esc — закрыть;
//   /rewind — выбор без номеров, «❯ (current)» (screen-4b-rewind-start.txt); Enter и Esc закрывают.
//   /add-dir — окно с полем пути в рамке «╭ │ ╰», без «❯» между чертами (.kermach\proofs\t2030\screen-4d-adddir-start.txt); буквы идут в путь, Enter и Esc закрывают.
// Местные команды (/model, /rewind) хуков не шлют. Обычная строка: UserPromptSubmit, ответ, Stop.
// Журнал — T_WARM_TAB_LOGS\claude.txt: ARGS, LINE <разговор> <строка> (запрос ушёл в разговор),
// GOT <разговор> <режим> <кусок> (каждый кусок ввода с «[Kermach»: куда попал текст прогрева), KEY <разговор> <режим> <клавиша> (Enter, Esc вне поля).
const fs = require('fs');
const http = require('http');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const conv = arg('--session-id') || arg('--resume');
const name = arg('--name');
const LOGS = process.env.T2046_LOGS || __dirname;
const LOG = path.join(LOGS, 'claude.txt');
const SLOW_MS = Number(process.env.T2046_SLOW_MS) || 20000;
const VERSION = '9.9.1-fake';
// Журнал разговора, как у настоящего: строки jsonl с полем version — по нему демон пишет версию Claude (t2046).
const TRANSCRIPT = path.join(LOGS, `transcript-${conv || 'x'}.jsonl`);
try { fs.appendFileSync(TRANSCRIPT, `${JSON.stringify({ type: 'user', sessionId: conv, version: VERSION, message: { role: 'user', content: 'start' } })}\n`); } catch {}
const put = (s) => { try { fs.appendFileSync(LOG, `${s}\n`); } catch {} };
put(`ARGS ${conv} name ${name || '-'} pid ${process.pid}`);
let settings = null;
try { settings = JSON.parse(fs.readFileSync(arg('--settings'), 'utf8')); } catch {}

/** @param {string} ev */
function post(ev) {
  return new Promise((resolve) => {
    const h = settings && settings.hooks && settings.hooks[ev] && settings.hooks[ev][0].hooks[0];
    if (!h) return resolve('нет хука');
    const headers = { 'Content-Type': 'application/json' };
    for (const [k, v] of Object.entries(h.headers || {})) {
      headers[k] = String(v).replace(/\$\{?([A-Z_][A-Z0-9_]*)\}?/g, (_m, n) => ((h.allowedEnvVars || []).includes(n) ? process.env[n] || '' : ''));
    }
    const body = JSON.stringify({ session_id: conv, hook_event_name: ev, cwd: process.cwd(), transcript_path: TRANSCRIPT });
    const req = http.request(h.url, { method: 'POST', headers, timeout: 5000 }, (res) => { res.resume(); res.on('end', () => resolve(String(res.statusCode))); });
    req.on('timeout', () => { req.destroy(); resolve('таймаут'); });
    req.on('error', (e) => resolve(`ошибка ${e.code || e.message}`));
    req.end(body);
  });
}
const out = (s) => process.stdout.write(s);
const title = (c) => out(`\x1b]0;${c} Claude Code\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RULE = '─'.repeat(60);
const TOP = name ? `${RULE} ${name} ─` : RULE;
const HIST = `─── History 1/1 ${'─'.repeat(44)}${name ? ` ${name} ─` : ''}`;

/** @type {'field' | 'search' | 'model' | 'rewind' | 'adddir'} */
let mode = 'field';
// t2046: false — поле «> » без черт (другая версия Claude).
let frame = true;
let line = '';
let query = '';
let menuRows = 0;
const sent = [];
/** Поле внизу: курсор после «❯ » и набранного (DECSC/DECRC). @param {string} top @param {string} hint */
const box = (top, hint) => (frame ? out(`\r\n${top}\r\n❯ ${mode === 'search' ? '' : line}\x1b7\r\n${RULE}\r\n  ${hint}${mode === 'search' ? query : ''}\x1b8`)
  : out(`\r\n\r\n> ${mode === 'search' ? '' : line}\x1b7\r\n\r\n  ${hint}${mode === 'search' ? query : ''}\x1b8`));
/** Стереть поле (курсор на строке «❯») и нарисовать заново. */
const redraw = (top, hint) => { out('\r\x1b[1A\x1b[J'); out('\x1b[1A'); box(top, hint); };
const field = () => { mode = 'field'; redraw(TOP, '? for shortcuts'); };

/** Запрос в разговор: хуки, ответ, снова поле. @param {string} l */
let busy = Promise.resolve();
function submit(l) {
  put(`LINE ${conv} ${l}`);
  sent.push(l);
  out('\r\x1b[1A\x1b[J');
  out(`❯ ${l}\r\n`);
  busy = busy.then(async () => {
    await post('UserPromptSubmit'); title('◐'); await sleep(l.includes('[Kermach') ? 800 : l === '/slow' ? SLOW_MS : 100); await post('Stop');
    await sleep(100); title('◑'); await sleep(50); title('✳');
    out('● ответ: принято\r\n');
    mode = 'field';
    box(TOP, '? for shortcuts');
  });
}
let dirPath = '';
/** Местная команда: выбор или окно без поля. @param {'model' | 'rewind' | 'adddir'} m */
function menu(m) {
  mode = m;
  dirPath = '';
  out('\r\x1b[1A\x1b[J');
  let t = `${RULE}\r\n`;
  if (m === 'adddir') {
    t += '  Add directory to workspace\r\n  Claude Code will be able to read files in this directory and make edits when auto-accept edits is on.\r\n\r\n';
    t += `  Directory path\r\n  ╭${'─'.repeat(58)}╮\r\n  │ Enter the path to the directory${' '.repeat(25)}│\r\n  ╰${'─'.repeat(58)}╯\r\n`;
    t += '  Tab to complete · Enter to add · Esc to cancel';
  } else if (m === 'model') {
    t += '  Select model\r\n  Switch between Claude models. Your pick becomes the default for new sessions.\r\n\r\n';
    t += '    1.  Default (recommended)  Opus 5.5\r\n    4.  Sonnet 5.5             Most efficient\r\n  ❯ 5.  Haiku 5.5 ✔            Fastest\r\n\r\n';
    t += '  Enter to set as default · s to use this session only · Esc to cancel';
  } else {
    t += '  Rewind\r\n  Restore the code and/or conversation to the point before…\r\n\r\n';
    for (const x of sent.slice(-2)) t += `    ${x}\r\n    No code changes\r\n\r\n`;
    t += '  ❯ (current)\r\n\r\n  Enter to continue · Esc to cancel';
  }
  menuRows = (t.match(/\r\n/g) || []).length;
  out(`❯ /${m === 'adddir' ? 'add-dir' : m}\r\n${t}`);
}
/** Закрыть выбор: стереть его строки (кроме «❯ /команда»), строка итога и снова поле. @param {string} note */
function closeMenu(note) {
  out('\r\x1b[2K');
  for (let i = 0; i < menuRows; i++) out('\x1b[1A\x1b[2K');
  out(`  ⎿  ${note}\r\n`);
  mode = 'field';
  line = '';
  box(TOP, '? for shortcuts');
}

title('✳');
out(`● fake claude t2046 вкладка ${conv} · Claude Code v9.9.0-screen\r\n`);
box(TOP, '? for shortcuts');
setTimeout(() => { void post('Stop'); }, 500);
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.on('data', (d) => {
  const s = d.toString('utf8');
  if (s.includes('[Kermach')) put(`GOT ${conv} ${mode} ${JSON.stringify(s)}`);
  if (s === '\x1b[A' || s === '\x1bOA') {
    if (mode === 'field' && sent.length) { line = sent[sent.length - 1]; redraw(HIST, '? for shortcuts'); }
    return;
  }
  if (s === '\x12') { if (mode === 'field') { mode = 'search'; query = ''; line = ''; redraw(RULE, 'search prompts: '); } return; }
  if (s === '\x1b') {
    if (mode !== 'field') put(`KEY ${conv} ${mode} esc`);
    if (mode === 'model' || mode === 'rewind' || mode === 'adddir') closeMenu({ model: 'Kept model as Haiku 5.5', rewind: 'Rewind cancelled', adddir: 'Did not add a working directory.' }[mode]);
    else if (mode === 'search') field();
    return;
  }
  for (const ch of s) {
    if (ch === '\r' || ch === '\n') {
      if (mode === 'adddir') { put(`KEY ${conv} adddir enter ${JSON.stringify(dirPath.slice(0, 60))}`); closeMenu(`Path ${dirPath.slice(0, 40)} was not found.`); continue; }
      if (mode === 'model' || mode === 'rewind') { put(`KEY ${conv} ${mode} enter`); closeMenu(mode === 'model' ? 'Set model to Haiku 5.5 (default)' : 'Rewind: current'); continue; }
      const l = mode === 'search' ? query : line;
      line = ''; query = '';
      if (!l) { if (mode === 'search') field(); continue; }
      if (l === '/frameless' || l === '/framed') {
        frame = l === '/framed';
        put(`KEY ${conv} field ${l}`);
        out('\r\x1b[1A\x1b[J');
        out(`${frame ? '❯' : '>'} ${l}\r\n  ⎿  ok\r\n`);
        box(TOP, '? for shortcuts');
        continue;
      }
      if (l === '/model' || l === '/rewind' || l === '/add-dir') { menu(l === '/model' ? 'model' : l === '/rewind' ? 'rewind' : 'adddir'); continue; }
      submit(l);
    } else if (ch === '\x03') {
      if (mode === 'field' && line) { line = ''; field(); }
      else if (mode === 'search') field();
    } else if (ch === '\x7f' || ch === '\b') {
      if (mode === 'field' && line) { line = line.slice(0, -1); out('\b \b'); }
    } else if (ch >= ' ') {
      if (mode === 'field') { line += ch; out(ch); }
      else if (mode === 'search') { query += ch; redraw(RULE, 'search prompts: '); }
      else if (mode === 'adddir') dirPath += ch;
      // В выборе буквы не печатаются (как у настоящего: Haiku остаётся выбранным).
    }
  }
});
setInterval(() => {}, 60000);
