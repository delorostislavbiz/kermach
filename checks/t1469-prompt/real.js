// t1469: настоящие claude и codex в C:/kermach-check — после команды и ответа list демона несёт prompt и reply, секрет в команде скрыт,
// в sessions.json этих полей нет. Свой демон на своём канале и в своей папке данных.
// Запуск: electron.exe как node (ELECTRON_RUN_AS_NODE=1) spikes/t1469-prompt/real.js; T1469_ONLY=claude|codex — один агент. Итог — real-result.txt.
process.on('uncaughtException', (e) => { console.log(`сбой: ${e && e.stack || e}`); process.exit(1); });
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const DATA = path.join(__dirname, 'data', 'r' + Date.now().toString(36) + process.pid);
const CWD = path.join('D:', path.sep, 'AI-PROJECTS', 'test');
const CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const CODEX_JS = path.join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
const NODE = execFileSync('where', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const ONLY = process.env.T1469_ONLY || '';
const RESULT = path.join(__dirname, ONLY ? `real-result-${ONLY}.txt` : 'real-result.txt');
const STOP_DUMP = path.join(DATA, 'stop-claude.json');

for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|MCP_|ORCA_|CCD_|CODEX_THREAD|KERMACH_TAB)/i.test(k)) delete process.env[k];
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1469-${process.pid}`;
process.env.KERMACH_DATA = DATA;
fs.mkdirSync(DATA, { recursive: true });
const client = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

const lines = [];
let bad = 0;
const say = (m) => { lines.push(m); console.log(m); };
const ok = (c, m) => { say(`${c ? 'да ' : 'НЕТ'}  ${m}`); if (!c) bad++; return c; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(500); } return false; };
const SECRET = 'abc123SECRETxyz';
const ASK = `Ответь одним словом: «готово». Ничего не запускай. Заголовок для справки: Authorization: Bearer ${SECRET}`;
const MENU = /enter to confirm|enter confirm|Trust all|Do you trust|Yes, continue|Yes, proceed/i;

(async () => {
  const c = await client.ensureDaemon({ role: 'test', name: 't1469 real' });
  say(`демон проверки pid ${c.daemonPid}, канал ${process.env.KERMACH_PIPE}`);
  const hooks = [];
  c.on('hook', (m) => hooks.push(m));
  const screen = async (sid) => (await c.request('read', { sid, format: 'text' })).text;
  const type = async (sid, text) => { await c.request('write', { sid, data: text }); await sleep(800); await c.request('write', { sid, data: '\r' }); };
  const info = async (sid) => (await c.request('list')).sessions.find((x) => x.sid === sid);
  const made = {};

  async function run(kind, file, args, meta) {
    const s = (await c.request('create', { file, args, cwd: CWD, cols: 140, rows: 40, project: CWD, title: `t1469 ${kind}`, meta })).session;
    say(`— ${kind}: вкладка ${s.sid}`);
    await c.request('attach', { sid: s.sid }).catch(() => {});
    await sleep(kind === 'claude' ? 8000 : 12000);
    // Меню до разговора (доверие папке, «Hooks need review»): пункт «продолжить», снимок экрана до каждого выбора.
    for (let i = 0; i < 4; i++) {
      const t = await screen(s.sid);
      fs.writeFileSync(path.join(__dirname, `screen-${kind}-start${i}.txt`), t);
      if (!MENU.test(t)) break;
      const pick = (t.split('\n').find((l) => /Trust all|Yes, continue|Yes, proceed|Yes, allow/i.test(l)) || '').match(/(\d)\./);
      say(`  меню на экране, пункт ${pick ? pick[1] : '1'}`);
      await c.request('write', { sid: s.sid, data: pick ? pick[1] : '1' });
      await sleep(500);
      await c.request('write', { sid: s.sid, data: '\r' });
      await sleep(5000);
    }
    await type(s.sid, ASK);
    const got = await waitFor(async () => { const x = await info(s.sid); return x && x.reply && x.prompt && x.state === 'done'; }, 180000);
    const x = await info(s.sid);
    fs.writeFileSync(path.join(__dirname, `screen-${kind}.txt`), await screen(s.sid).catch(() => ''));
    say(`  prompt: ${JSON.stringify(x && x.prompt)}`);
    say(`  reply:  ${JSON.stringify(x && x.reply)}`);
    say(`  state ${x && x.state}, stateAt ${x && x.stateAt}`);
    ok(got, `${kind}: в list есть prompt и reply, состояние done`);
    ok(x && x.prompt && x.prompt.text.includes('Ответь одним словом') && !x.prompt.text.includes(SECRET) && /REDACTED/.test(x.prompt.text), `${kind}: команда в list, секрет скрыт`);
    ok(x && x.reply && /готово/i.test(x.reply.text), `${kind}: начало ответа в list`);
    ok(hooks.some((h) => h.sid === s.sid && h.prompt) && hooks.some((h) => h.sid === s.sid && h.reply), `${kind}: события hook несли prompt и reply`);
    made[kind] = x && x.meta;
    // sessions.json — пока вкладка жива: в нём её запись, а prompt и reply нет.
    const saved = fs.readFileSync(path.join(DATA, 'sessions.json'), 'utf8');
    ok(saved.includes(s.sid) && !/"prompt"|"reply"|Ответь одним словом/.test(saved), `${kind}: sessions.json с вкладкой, без prompt и reply (${saved.length} байт)`);
    try { await c.request('kill', { sid: s.sid }); } catch {}
  }

  if (!ONLY || ONLY === 'claude') {
    // Копия настроек демона и свой хук Stop, который пишет тело события в файл: есть ли у Claude Code last_assistant_message.
    const SET = path.join(DATA, 'hooks-settings-dump.json');
    const set = JSON.parse(fs.readFileSync(c.hooksSettings, 'utf8'));
    set.hooks.Stop = [...(set.hooks.Stop || []), { hooks: [{ type: 'command', command: `"${NODE}" "${path.join(__dirname, 'dump-stop.js')}" "${STOP_DUMP}"` }] }];
    fs.writeFileSync(SET, JSON.stringify(set));
    const id = crypto.randomUUID();
    await run('claude', CLAUDE, ['--settings', SET, '--session-id', id, '--model', 'haiku'], { kind: 'claude', claudeSessionId: id });
    try {
      const body = JSON.parse(fs.readFileSync(STOP_DUMP, 'utf8'));
      say(`Stop у Claude Code: поля ${Object.keys(body).join(', ')}; last_assistant_message ${'last_assistant_message' in body ? 'есть' : 'нет'}`);
    } catch (e) { say(`Stop у Claude Code: тело не записано (${e.code || e.message})`); }
  }
  if (!ONLY || ONLY === 'codex') {
    const hr = await c.request('codexHook', { file: NODE, pre: [CODEX_JS], cwd: CWD, again: false }).catch((e) => ({ args: c.codexHookArgs, err: String(e) }));
    say(`флаги хука codex: ${(hr.args || []).length}${hr.err ? `, ${hr.err}` : ''}`);
    await run('codex', NODE, [CODEX_JS, '--no-daemon', ...(hr.args || [])], { kind: 'codex' });
  }
  say(`Разговоры (не удалены): claude ${made.claude ? made.claude.claudeSessionId : '—'}, codex ${made.codex ? made.codex.codexSessionId : '—'}`);
  await c.request('shutdown').catch(() => {});
  say('демон проверки остановлен');
})().catch((e) => { bad++; say(`сбой: ${e.stack || e}`); }).finally(() => {
  lines.push(bad ? `итог: нет — не прошло ${bad}` : 'итог: да');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  setTimeout(() => process.exit(0), 500);
});
