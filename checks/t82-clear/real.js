// t82, настоящий Claude (платный прогон, в гейт не входит). Свой демон на своём канале и в своей папке данных.
// Вопрос: приходит ли строка состояния после /clear с новым session_id, до первого вопроса, и с ключом вкладки в окружении?
// Потом --resume нового (пустого) разговора. Строка состояния — sl-log.js (журнал), не claude-statusline.js.
// Запуск: set ELECTRON_RUN_AS_NODE=1 && node_modules\electron\dist\electron.exe spikes\t82-clear\real.js 1
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const N = process.argv[2] || '1';
const DATA = path.join(__dirname, 'data-real');
const CWD = path.join('D:', path.sep, 'AI-PROJECTS', 'test');
const CONV = path.join(os.homedir(), '.claude', 'projects', 'D--AI-PROJECTS-test');
const CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude.exe');
const RESULT = path.join(__dirname, `real-result-${N}.txt`);
const SLOG = path.join(__dirname, `statusline-${N}.jsonl`);

for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|MCP_|ORCA_|CCD_)/i.test(k)) delete process.env[k];
process.env.KERMACH_PIPE = '\\\\.\\pipe\\kermach-t82-real';
process.env.KERMACH_DATA = DATA;
try { fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); } catch (e) { fs.writeFileSync(RESULT, `НЕТ  папка данных занята: ${e.code}\n`); process.exit(1); }
fs.mkdirSync(DATA, { recursive: true });
fs.rmSync(SLOG, { force: true });
const client = require(path.join(ROOT, 'src', 'daemon', 'client.js'));

const lines = [];
const say = (m) => { lines.push(m); console.log(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(300); } return false; };
const slog = () => { try { return fs.readFileSync(SLOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const fwd = (p) => `"${p.replace(/\\/g, '/')}"`;
const short = (r) => `${r.at.slice(11, 23)} session ${r.session_id || 'нет'}, ключ вкладки ${r.tabKey || 'нет'}, лимиты ${r.limits}`;

(async () => {
  const c = await client.ensureDaemon({ role: 'test', name: 't82 real' });
  say(`демон проверки pid ${c.daemonPid}, канал ${process.env.KERMACH_PIPE}`);
  // Хуки — те же, что у демона; строка состояния — журнал пробы.
  const set = JSON.parse(fs.readFileSync(c.hooksSettings, 'utf8'));
  set.statusLine = { type: 'command', command: `node ${fwd(path.join(__dirname, 'sl-log.js'))} ${fwd(SLOG)}` };
  const SETTINGS = path.join(DATA, 't82-settings.json');
  fs.writeFileSync(SETTINGS, JSON.stringify(set, null, 2));
  const screen = async (sid) => (await c.request('read', { sid, format: 'text' })).text;
  const save = async (sid, name) => { const t = await screen(sid); fs.writeFileSync(path.join(__dirname, `screen-${N}-${name}.txt`), t); return t; };
  const type = async (sid, text) => { await c.request('write', { sid, data: text }); await sleep(500); await c.request('write', { sid, data: '\r' }); };
  const info = async (sid) => (await c.request('list')).sessions.find((x) => x.sid === sid);
  const exit = async (sid) => {
    await type(sid, '/exit');
    if (!(await waitFor(async () => !(await info(sid)), 15000))) try { await c.request('kill', { sid }); } catch {}
  };

  const id = crypto.randomUUID();
  const s = (await c.request('create', { file: CLAUDE, args: ['--settings', SETTINGS, '--session-id', id, '--model', 'haiku'], cwd: CWD, cols: 150, rows: 45,
    project: CWD, title: 't82', meta: { kind: 'claude', claudeSessionId: id } })).session;
  say(`— вкладка ${s.sid}: claude --session-id ${id}`);
  say(`строка состояния со старым номером на экране: ${await waitFor(async () => (await screen(s.sid)).includes(`T82 ${id.slice(0, 8)}`), 40000)}`);
  await sleep(2000);
  await type(s.sid, 'Ответь одним словом: столица Италии?');
  say(`ответ и состояние «готов»: ${await waitFor(async () => (await info(s.sid)).state === 'done' && /Рим/.test(await screen(s.sid)), 90000)}`);
  await sleep(2000);
  const before = slog();
  say(`строк журнала строки состояния до /clear: ${before.length}; номера: ${[...new Set(before.map((r) => r.session_id))].join(', ')}`);
  for (const r of before.slice(-3)) say('  | ' + short(r));
  const i0 = await info(s.sid);
  say(`демон до /clear: claudeSessionId ${i0.meta.claudeSessionId}, состояние ${i0.state}`);

  const convBefore = new Set(fs.readdirSync(CONV));
  const tClear = Date.now();
  await type(s.sid, '/clear');
  const fresh = () => slog().filter((r) => r.session_id && r.session_id !== id);
  const got = await waitFor(() => fresh().length > 0, 30000);
  const newId = got ? fresh()[0].session_id : '';
  say(`— /clear в ${new Date(tClear).toISOString().slice(11, 23)}`);
  say(`строка состояния с новым номером пришла: ${got}${got ? `, через ${Date.parse(fresh()[0].at) - tClear} мс, номер ${newId}` : ''}`);
  for (const r of fresh().slice(0, 3)) say('  | ' + short(r));
  say(`ключ вкладки в окружении строки состояния = номер вкладки у демона: ${fresh().length > 0 && fresh().every((r) => r.tabKey === s.sid)}`);
  await sleep(3000);
  await save(s.sid, 'after-clear');
  const i1 = await info(s.sid);
  say(`демон после /clear (без вопроса): claudeSessionId ${i1.meta.claudeSessionId}, состояние ${i1.state}, последний хук ${i1.hook ? i1.hook.event : 'нет'}`);
  const convNew = fs.readdirSync(CONV).filter((f) => !convBefore.has(f));
  say(`новые файлы разговоров после /clear: ${convNew.join(', ') || 'нет'}; файл нового номера есть: ${!!newId && fs.existsSync(path.join(CONV, `${newId}.jsonl`))}`);
  say(`все строки журнала после /clear: ${slog().length - before.length}`);
  await exit(s.sid);
  say(`вкладка закрыта /exit; файл нового номера после выхода есть: ${!!newId && fs.existsSync(path.join(CONV, `${newId}.jsonl`))}`);

  if (newId) {
    const n0 = slog().length;
    const r = (await c.request('create', { file: CLAUDE, args: ['--settings', SETTINGS, '--resume', newId, '--model', 'haiku'], cwd: CWD, cols: 150, rows: 45,
      project: CWD, title: 't82 resume', meta: { kind: 'claude', claudeSessionId: newId } })).session;
    say(`— вкладка ${r.sid}: claude --resume ${newId}`);
    const ok = await waitFor(async () => (await screen(r.sid)).includes('T82 '), 40000);
    await sleep(2500);
    const t = await save(r.sid, 'resume');
    const after = slog().slice(n0);
    say(`строка состояния после --resume: ${ok}; номера: ${[...new Set(after.map((x) => x.session_id))].join(', ') || 'нет'}`);
    say(`на экране «No conversation found»: ${/No conversation found/i.test(t)}; вкладка жива: ${!!(await info(r.sid))}; «Италии» на экране: ${/Италии/.test(t)}`);
    if (await info(r.sid)) await exit(r.sid);
  }
  await c.request('shutdown');
  say('демон проверки остановлен');
  say(`Разговоры (не удалены): ${id}${newId ? ', ' + newId : ''}`);
})().catch((e) => say(`сбой: ${e.stack || e}`)).finally(() => {
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  setTimeout(() => process.exit(0), 500);
});
