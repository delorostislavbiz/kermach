// t2039: a fake Claude for a Claude TAB (warmBy 'tab'): hooks go to the daemon's receiver via --settings, the conversation id is --session-id (as in t1826),
// the screen is like Claude 2.1.x (as in t2029 and the snapshots of the real claude .kermach\proofs\t2030\screen-*-start.txt):
//   the input box is a prompt arrow between two rules, the top rule carries the conversation name from --name (t2032);
//   arrow up (ESC [A or ESC O A) puts the previous command into the box, with a "History 1/1" rule above it (screen-3b-history-start.txt);
//   Ctrl+R is a search: the same box, a "search prompts:" line below (screen-4c-search-start.txt:33, :37); Enter sends the typed text as a request;
//   /model is a picker without the box, with the arrow on "5. Haiku 5.5" (screen-4a-model-start.txt); Enter prints "Kept model", Esc closes;
//   /rewind is a picker without numbers, "(current)" in colour, like the real 2.1.327 (screen-4b-rewind-start.txt, t2048); Enter and Esc close it.
//   /add-dir is a window with a path field in a box frame, without the arrow between two rules (.kermach\proofs\t2030\screen-4d-adddir-start.txt); letters go into the path, Enter and Esc close it.
// Local commands (/model, /rewind) send no hooks. A normal line: UserPromptSubmit, the answer, Stop.
// The log is T_WARM_TAB_LOGS\claude.txt: ARGS, LINE <conversation> <line> (a request went into the conversation),
// GOT <conversation> <mode> <piece> (every piece of input with "[Kermach": where the warm-up text landed), KEY <conversation> <mode> <key> (Enter, Esc outside the box).
const fs = require('fs');
const http = require('http');
const path = require('path');

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ''; };
const conv = arg('--session-id') || arg('--resume');
const name = arg('--name');
const LOG = path.join(process.env.T_WARM_TAB_LOGS || __dirname, 'claude.txt');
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
    const body = JSON.stringify({ session_id: conv, hook_event_name: ev, cwd: process.cwd(), transcript_path: '' });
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
let line = '';
let query = '';
let menuRows = 0;
const sent = [];
/** The box at the bottom: the cursor after the prompt arrow and the typed text (DECSC/DECRC). @param {string} top @param {string} hint */
const box = (top, hint) => out(`\r\n${top}\r\n❯ ${mode === 'search' ? '' : line}\x1b7\r\n${RULE}\r\n  ${hint}${mode === 'search' ? query : ''}\x1b8`);
/** Erase the box (the cursor is on the prompt-arrow line) and draw it again. */
const redraw = (top, hint) => { out('\r\x1b[1A\x1b[J'); out('\x1b[1A'); box(top, hint); };
const field = () => { mode = 'field'; redraw(TOP, '? for shortcuts'); };

/** A request into the conversation: hooks, the answer, the box again. @param {string} l */
let busy = Promise.resolve();
function submit(l) {
  put(`LINE ${conv} ${l}`);
  sent.push(l);
  out('\r\x1b[1A\x1b[J');
  out(`❯ ${l}\r\n`);
  busy = busy.then(async () => {
    await post('UserPromptSubmit'); title('◐'); await sleep(l.includes('[Kermach') ? 800 : 100); await post('Stop');
    await sleep(100); title('◑'); await sleep(50); title('✳');
    out('● ответ: принято\r\n');
    mode = 'field';
    box(TOP, '? for shortcuts');
  });
}
let dirPath = '';
/** A local command: a picker or a window without the box. @param {'model' | 'rewind' | 'adddir'} m */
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
    // t2048: the real claude 2.1.327 colours the selected item - without the colour fieldOfAnsi reads "(current)" as typed text, and the hole is not visible (d1015).
    // The codes are the real ones: a blue prompt arrow, "(current)" in italics (.kermach\proofs\t2048\real\screen-6-rewind-start.ansi.txt).
    t += '  \x1b[94;22m❯ \x1b[3m(current)\x1b[23;39m\r\n\r\n  Enter to continue · Esc to cancel';
  }
  menuRows = (t.match(/\r\n/g) || []).length;
  out(`❯ /${m === 'adddir' ? 'add-dir' : m}\r\n${t}`);
}
/** Close the picker: erase its lines (except the prompt-arrow line with the command), print a result line, and draw the box again. @param {string} note */
function closeMenu(note) {
  out('\r\x1b[2K');
  for (let i = 0; i < menuRows; i++) out('\x1b[1A\x1b[2K');
  out(`  ⎿  ${note}\r\n`);
  mode = 'field';
  line = '';
  box(TOP, '? for shortcuts');
}

title('✳');
out(`● fake claude t2039 вкладка ${conv}\r\n`);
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
      // Letters are not printed in a picker (like the real one: Haiku stays selected).
    }
  }
});
setInterval(() => {}, 60000);
