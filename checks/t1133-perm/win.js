// Проба t1133: скрытая вкладка агента встала на запросе разрешения — во вкладку-источник «[Роадмап] t1 просит разрешение: Bash: <команда>; открыть вкладку — …»,
// статус карты «ждёт ответа»; обычный вопрос — как раньше «ждёт ответа: <вопрос>»; источника нет — уведомление со словами «просит разрешение».
// Основа — проба t1126. Агент карты — fake-claude t14, PermissionRequest с tool_name и tool_input, как у настоящего Claude Code. Итог — win-result.txt.
require('electron').dialog.showErrorBox = () => {};
const RESULT = require('path').join(__dirname, 'win-result.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').writeFileSync(RESULT, `НЕТ  сбой до итога: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SRC = process.env.T1126_SRC || path.join(ROOT, 'src');
const daemonExit = require(path.join(ROOT, 'spikes', '_lib', 'daemon-exit.js'));
try { for (const d of fs.readdirSync(path.join(__dirname, 'data'))) fs.rmSync(path.join(__dirname, 'data', d), { recursive: true, force: true }); } catch {}
const DATA = path.join(__dirname, 'data', Date.now().toString(36));
const TMP = path.join(DATA, 'tmp');
const REC = path.join(DATA, 'rec');
const BIN = path.join(DATA, 'bin');
const HOME = os.homedir();
const guard = require(path.join(ROOT, 'spikes', '_lib', 'home-guard.js')).start([path.join(HOME, '.claude', 'settings.json'), path.join(HOME, '.codex', 'config.toml')]);

const lines = [`src: ${SRC}`];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const info = (msg) => lines.push(`     ${msg}`);

for (const d of [TMP, REC, BIN]) fs.mkdirSync(d, { recursive: true });
process.env.TEMP = TMP;
process.env.TMP = TMP;
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t1133-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
delete process.env.KERMACH_SOUND;
for (const k of Object.keys(process.env)) if (/^ORCA_/i.test(k) || /^KERMACH_BROWSER_/.test(k) || k === 'KERMACH_CARD' || k === 'KERMACH_TAB_KEY') delete process.env[k];
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE_CLAUDE = path.join(ROOT, 'spikes', 't14-labels', 'fake-claude.js');
// Агент карты (KERMACH_CARD есть) — fake-claude t14; вкладка-источник — слушатель: приглашение «> », каждая строка ввода — в rec\src-<вкладка>.txt.
fs.writeFileSync(path.join(BIN, 'fake.js'), `// Stand-in for claude in t1133.
const fs = require('fs'), path = require('path');
if (process.env.KERMACH_CARD) { require(${JSON.stringify(path.join(BIN, 'agent.js'))}); } else {
  const file = path.join(${JSON.stringify(REC)}, 'src-' + (process.env.KERMACH_TAB_KEY || 'none') + '.txt');
  fs.writeFileSync(file, '');
  process.stdout.write('listener ' + (process.env.KERMACH_TAB_KEY || '') + '\\r\\n> ');
  let buf = '';
  process.stdin.on('data', (d) => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.search(/[\\r\\n]/)) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (line) { fs.appendFileSync(file, line + '\\n'); process.stdout.write('\\r\\n> '); }
    }
  });
}
`);
// Заглушка t14, но PermissionRequest несёт tool_name и tool_input — как тело хука настоящего Claude Code.
const PERM_CMD = "sed -n '1,5p' src/a.js | head -3";
const agentSrc = fs.readFileSync(FAKE_CLAUDE, 'utf8').replace("transcript_path: '' }", `transcript_path: '', ...(ev === 'PermissionRequest' ? { tool_name: 'Bash', tool_input: { command: ${JSON.stringify(PERM_CMD)}, description: 'показать начало' } } : {}) }`);
if (!agentSrc.includes('tool_name')) throw new Error('заглушка t14 изменилась: тело хука не найдено');
fs.writeFileSync(path.join(BIN, 'agent.js'), agentSrc);
fs.writeFileSync(path.join(BIN, 'claude.cmd'), `@ECHO off\r\nrem Stand-in for claude in t1133, npm shim format.\r\nSET dp0=%~dp0\r\n"${NODE}"  "%dp0%\\fake.js" %*\r\n`);
process.env.PATH = [BIN, path.dirname(NODE), 'C:\\Windows\\System32', 'C:\\Windows'].join(';');
process.env.USERPROFILE = DATA;

const electron = require('electron');
const { app, BrowserWindow, dialog, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});
shell.openPath = async () => '';
shell.openExternal = async () => {};

const projects = require(path.join(SRC, 'main', 'projects.js'));
const DIR = path.join(DATA, 'dirs', 'склад А');
const RM = path.join(DIR, '.kermach', 'roadmap');
fs.mkdirSync(RM, { recursive: true });
const pA = { id: projects.projectId(DIR), name: 'склад', path: projects.normPath(DIR), color: '#62B0FA', icon: 'book', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проба t1133' }, groups: [], projects: [pA] }, null, 2));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ v: 1, plugins: { roadmap: true } }));
fs.writeFileSync(path.join(RM, 'f1.md'), `---\nid: f1\nstatus: идёт\ncards: [t1, t2, t3]\n---\n# Фаза f1\nЦель: проба t1133.\n`);
const card = (id) => `---\nid: ${id}\nphase: f1\nstatus: в очереди\nkind: сделать\nagent: claude\ncreated: 2026-10-19 12:00\n---\n# Карта ${id}\nЧто сделать: проба сообщений.\nФайлы: \`a.js\`\nКак проверить: проба.\nЧто сделано: —\nДоказательство: —\n`;
for (const id of ['t1', 't2', 't3']) fs.writeFileSync(path.join(RM, `${id}.md`), card(id));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000, step = 100) => {
  for (let t = 0; t < ms; t += step) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(step); }
  return false;
};
const readLog = (n) => { try { return fs.readFileSync(path.join(DATA, 'logs', n), 'utf8'); } catch { return ''; } };
const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const byTitle = (t) => all().filter((w) => w.getTitle() === t);
const client = require(path.join(SRC, 'daemon', 'client.js'));
const pageMsgs = [];
const js = (w, code) => w.webContents.executeJavaScript(code);

async function openProject(pw, p) {
  await js(pw, `document.querySelector('.row[data-id="${p.id}"]').click()`);
  let w = null;
  await waitFor(() => (w = byTitle(`${p.name} — Kermach`)[0]), 15000);
  if (!w) return null;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) pageMsgs.push(`${lvl}: ${msg}`);
  });
  await waitFor(() => js(w, `document.querySelectorAll('#tabs .tab').length >= 1`), 20000);
  await sleep(800);
  return w;
}

function kermach(args, cwd, env) {
  return new Promise((resolve) => {
    const e = { ...process.env, ...(env || {}) };
    delete e.ELECTRON_RUN_AS_NODE;
    const p = spawn(NODE, [path.join(SRC, 'bin', 'lib', 'kermach.js'), ...args], { cwd, env: e, windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { try { execFileSync('taskkill', ['/T', '/F', '/PID', String(p.pid)]); } catch {} }, 80000);
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out: out.trim(), err: err.trim() }); });
  });
}
const show = (r) => `код ${r.code}; ${(r.out || r.err).replace(/\r?\n/g, ' | ')}`;
const statusOf = (id) => (fs.readFileSync(path.join(RM, `${id}.md`), 'utf8').match(/^status: (.*)$/m) || [])[1] || '';
const edit = (id, fn) => { const p = path.join(RM, `${id}.md`); fs.writeFileSync(p, fn(fs.readFileSync(p, 'utf8'))); };
const got = (sid) => { try { return fs.readFileSync(path.join(REC, `src-${sid}.txt`), 'utf8').split('\n').filter(Boolean); } catch { return null; } };
const mine = () => readLog('main.log').split(/\r?\n/).filter((l) => l.includes(`[${process.pid}]`));

async function run() {
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('.row[data-id="${pA.id}"]')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  const cli = require(path.join(SRC, 'plugins', 'browser', 'cli.js'));
  const terms = require(path.join(SRC, 'main', 'terminals.js'));
  const envA = cli.envFor(pA, undefined);
  const open = async (title) => { const r = await terms.openFromPlugin(pA, { kind: 'claude', title, focus: false }, { core: true }); return r && r.session ? r.session.sid : ''; };
  const S = await open('оркестратор');
  const S2 = await open('оркестратор 2');
  ok(!!S && !!S2 && await waitFor(() => got(S) && got(S2), 10000), `вкладки-источники открыты: ${S}, ${S2}`);
  await sleep(1000);
  const runFrom = async (id, from) => {
    const r = await kermach(['roadmap', 'run', id, '--bg'], DIR, { ...envA, KERMACH_TAB_KEY: from });
    const sid = (r.out.match(/^вкладка: (\S+)/m) || [])[1] || '';
    ok(r.code === 0 && !!sid, `${id}: kermach roadmap run --bg из вкладки ${from}: ${show(r)}`);
    await waitFor(() => statusOf(id) === 'в работе', 8000);
    await sleep(1500);
    return sid;
  };
  const PERM = (id) => `[Роадмап] ${id} просит разрешение: Bash: ${PERM_CMD}; открыть вкладку — «в фоне» у «+» или «Показать» в «Роадмапе»`;

  // 1) запрос разрешения — статус «ждёт ответа», одна строка «просит разрешение» с инструментом и командой
  const A1 = await runFrom('t1', S);
  await terms.writeTab(pA.id, A1, '!perm\r');
  ok(await waitFor(() => statusOf('t1') === 'ждёт ответа', 10000), `t1 «ждёт ответа»: ${statusOf('t1')}`);
  const list = await terms.projectTabs(pA.id);
  const tab = list.tabs && list.tabs.find((x) => x.sid === A1);
  ok(!!tab && !!tab.hook && tab.hook.event === 'PermissionRequest' && tab.hook.tool === 'Bash' && tab.hook.what === PERM_CMD, `вкладка знает хук: ${JSON.stringify(tab && tab.hook)}`);
  ok(await waitFor(() => (got(S) || []).length >= 1, 10000), `во вкладке-источнике строка: ${JSON.stringify(got(S))}`);
  await sleep(5000);
  const g1 = got(S) || [];
  ok(g1.length === 1 && g1[0] === PERM('t1'), `ровно одна строка «просит разрешение»: ${JSON.stringify(g1)}`);

  // 2) обычный вопрос — как раньше: «ждёт ответа: <вопрос из карты>»
  const A2 = await runFrom('t2', S);
  edit('t2', (s) => `${s}\n## Вопрос\n1. Какой вариант брать: первый или второй?\n`);
  await terms.writeTab(pA.id, A2, 'сделай\r');
  ok(await waitFor(() => statusOf('t2') === 'ждёт ответа', 10000), `t2 «ждёт ответа»: ${statusOf('t2')}`);
  ok(await waitFor(() => (got(S) || []).length >= 2, 10000), `вторая строка пришла: ${JSON.stringify(got(S))}`);
  await sleep(4000);
  const g2 = got(S) || [];
  ok(g2.length === 2 && g2[1] === '[Роадмап] t2 ждёт ответа: Какой вариант брать: первый или второй?', `обычный вопрос — как раньше: ${JSON.stringify(g2)}`);

  // 3) источника нет — уведомление со словами «просит разрешение»
  const A3 = await runFrom('t3', S2);
  const c = await kermach(['tab', 'close', S2, '--force'], DIR, envA);
  ok(c.code === 0, `вкладка-источник ${S2} закрыта: ${show(c)}`);
  await sleep(1500);
  await terms.writeTab(pA.id, A3, '!perm\r');
  ok(await waitFor(() => statusOf('t3') === 'ждёт ответа', 10000), `t3 «ждёт ответа»: ${statusOf('t3')}`);
  ok(await waitFor(() => mine().some((l) => l.includes(`t3: вкладки-источника ${S2} нет — уведомление: «${PERM('t3')}»`)), 10000), 'журнал: уведомление «просит разрешение»');
  ok((got(S) || []).length === 2, `в живую вкладку чужое не ушло: ${(got(S) || []).length} строк`);
}

async function finish() {
  lines.push('', '— итого');
  const m = mine();
  info(`журнал: ${m.filter((l) => /t\d:|уведомление/.test(l)).map((l) => l.replace(/^.*?\] /, '')).slice(0, 40).join(' | ')}`);
  const mbad = m.filter((l) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не читается|не подключён|не записан|не загрузился|не закрыта|не показан|не остановлена|uncaught|необработ/i.test(l));
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.join(' | ') : ''}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ' — ' + pageMsgs.join(' | ') : ''}`);
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}`);
  try {
    const d = await client.connect({ role: 'test', name: 't1133 win' });
    if (d) await daemonExit.stop(d, lines);
  } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  if (guard) guard.report(ok, lines, 'хэши ~/.claude/settings.json и ~/.codex/config.toml до и после одни');
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, 'проба не уложилась в 180 с'); finish(); }, 180000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой пробы: ${e.stack || e}`)).finally(finish));
require(path.join(SRC, 'main', 'main.js'));
daemonExit.guard(RESULT, lines);
