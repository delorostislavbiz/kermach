// Check t1315: terminalus.* is moved into kermach.* once (the kermach.moved mark) - a closed Roadmap tab does not come back from the old key.
// The skeleton is spikes\t427-prompts\ui.js (its own data folder, channel and USERPROFILE for the probe); built by build.js, the scenes are in scenes.js.
require('electron').dialog.showErrorBox = () => {};
const RESULT = require('path').join(__dirname, 'result-ui.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').writeFileSync(RESULT, `НЕТ  сбой до итога: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const os = require('os');
const path = require('path');
const shotLib = require(path.join(__dirname, '..', '_lib', 'shot.js'));
// The row of a project: `.row[data-id]` on the legacy page, its testid on the new one (--pages, ported.cjs).
const { rowOf, projectRootOf } = require(path.join(__dirname, '..', '_lib', 'projects-row.js'));
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
// The tree's entry and main's modules (Migration 04 S4): dist/main/, the build of main/.
const APP = require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(ROOT);
const DATA = process.env.T1315_DATA || path.join(__dirname, 'data', Date.now().toString(36));
const TMP = path.join(DATA, 'tmp');
const BIN = path.join(DATA, 'bin');
const FAKE = path.join(DATA, 'fake');
const PROJ = path.join(DATA, 'dirs', 'p');
const LINESF = path.join(DATA, 'lines.txt');
const SHOTS = path.join(__dirname, 'shots');
const HOME = os.homedir();
const realFiles = [path.join(HOME, '.claude', 'settings.json'), path.join(HOME, '.codex', 'config.toml')];
const guard = require(path.join(__dirname, '..', '_lib', 'home-guard.js')).start(realFiles);

const T0 = Date.now();
// The daemon exited - Windows hands its pid to a foreign process within seconds (d590). We kill only if the pid is our daemon,
// started after the probe began: a command line with the legacy daemon (test/fixtures/legacy-daemon, daemon.js) (like t1340).
const ourDaemon = (pid) => {
  let out = '';
  try { out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}"; if ($p) { [DateTimeOffset]::new($p.CreationDate).ToUnixTimeMilliseconds(); $p.CommandLine }`], { encoding: 'utf8', windowsHide: true, timeout: 20000 }); } catch { return false; }
  const [t, ...cmd] = out.split(/\r?\n/);
  return +t >= T0 - 2000 && cmd.join(' ').toLowerCase().includes(path.resolve(process.env.KERMACH_DAEMON_ENTRY || path.join(ROOT, 'dist', 'daemon-next.cjs')).toLowerCase());
};
const lines = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const info = (msg) => lines.push(`     ${msg}`);

for (const d of [TMP, BIN, FAKE, PROJ, SHOTS]) fs.mkdirSync(d, { recursive: true });
process.env.TEMP = TMP;
process.env.TMP = TMP;
process.env.KERMACH_PIPE = process.env.T1315_PIPE || `\\\\.\\pipe\\kermach-t1315-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
delete process.env.KERMACH_SOUND;
// The gate sets KERMACH_AUTOSTART=claude: a Claude tab would take the activity from the page (t1096). The probe does not need a terminal.
delete process.env.KERMACH_AUTOSTART;
delete process.env.TERMINALUS_AUTOSTART;
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
for (const k of Object.keys(process.env)) if (/^ORCA_/i.test(k)) delete process.env[k];
const PY = execFileSync('where.exe', ['python'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
fs.writeFileSync(path.join(BIN, 'claude.cmd'), `@echo off\r\nrem Stand-in for Claude Code in t427: see ..\\t58-links\\fake-claude.py\r\n"${PY}" "${path.join(__dirname, '..', 't58-links', 'fake-claude.py')}" "${FAKE}" "${LINESF}"\r\n`);
fs.writeFileSync(path.join(BIN, 'codex.cmd'), '@echo off\r\nrem Stand-in for Codex in t427: just waits.\r\nC:\\Windows\\System32\\PING.EXE -n 600 127.0.0.1 >nul\r\n');
process.env.PATH = [BIN, 'C:\\Windows\\System32', 'C:\\Windows'].join(';');
process.env.USERPROFILE = DATA;

const electron = require('electron');
const { app, BrowserWindow, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
shell.openExternal = async () => {};
shell.openPath = async () => '';
const errors = [];
electron.dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});

const UCL = path.join(DATA, '.claude', 'CLAUDE.md');
const PCL = path.join(PROJ, 'CLAUDE.md');
const LOCAL = path.join(PROJ, 'CLAUDE.local.md');
const AGENT = path.join(PROJ, '.claude', 'agents', 't427-ui.md');
const PAG = path.join(PROJ, 'AGENTS.md');
fs.mkdirSync(path.dirname(AGENT), { recursive: true });
fs.writeFileSync(AGENT, '---\nname: t427-ui\ndescription: проба\n---\nпромпт агента\n');
fs.writeFileSync(LOCAL, 'локально\n');
fs.writeFileSync(PAG, 'агентс\n');
fs.mkdirSync(path.dirname(UCL), { recursive: true });
fs.writeFileSync(UCL, '# для всех\n');
fs.writeFileSync(PCL, ['# проект', ...Array.from({ length: 80 }, (_, i) => `строка ${i + 1}`)].join('\n') + '\n');
fs.writeFileSync(LINESF, 'строка\n');

const projects = require(path.join(APP.mainDir, 'projects.js'));
const proj = { id: projects.projectId(PROJ), name: 'prompts', path: projects.normPath(PROJ), color: '#62B0FA', icon: 'book', group: null };
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dev-data', 'projects.json'), 'utf8'));
seed.projects.push(proj);
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify(seed, null, 2));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000, step = 100) => {
  for (let t = 0; t < ms; t += step) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(step); }
  return false;
};
const readLog = (n) => { try { return fs.readFileSync(path.join(DATA, 'logs', n), 'utf8'); } catch { return ''; } };
const all = () => BrowserWindow.getAllWindows().filter((x) => !x.isDestroyed());
const byTitle = (t) => all().filter((x) => x.getTitle() === t);
const client = require(path.join(ROOT, 'daemon', 'client.js'));
const pageMsgs = [];
let pw = null;
let w = null;
let cl = null;
const js = (code) => w.webContents.executeJavaScript(code);
const pjs = (code) => pw.webContents.executeJavaScript(code);
const png = async (name) => {
  try {
    await sleep(600); w.webContents.invalidate(); await sleep(300);
    await shotLib.capture(w.webContents); await sleep(300); w.webContents.invalidate(); await sleep(300);
    const img = await shotLib.capture(w.webContents);
    fs.writeFileSync(path.join(SHOTS, name), img.toPNG());
    info(`снимок ${name} ${img.getSize().width}×${img.getSize().height}`);
  } catch (e) { info(`снимок ${name} не снят: ${e}`); }
};
const disk = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

const RM = '.pane.page:has(#plugin-roadmap-panel)';
const HI = '.pane.page:has(#plugin-history-panel)';
const active = () => js(`(() => { const p = document.querySelector('#panes .pane.on'); return !p ? 'нет' : p.querySelector('#plugin-roadmap-panel') ? 'roadmap' : p.querySelector('#plugin-history-panel') ? 'history' : p.classList.contains('page') ? 'страница' : 'терминал'; })()`);
async function openProject() {
  await pjs(`document.querySelector('${rowOf(proj.id)}').click()`);
  await waitFor(() => (w = byTitle(`${proj.name} — Kermach`)[0]), 15000);
  if (!w) return false;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) pageMsgs.push(`${lvl}: ${msg}`);
  });
  w.setContentSize(1000, 700);
  return true;
}

async function reopen() {
  w.destroy();
  w = null;
  await sleep(1500);
  ok(await openProject(), 'окно проекта открылось снова');
  if (!w) return false;
  ok(await waitFor(() => js(`!!document.getElementById('plugin-roadmap')`), 10000), 'строка «Роадмап» слева есть после перезапуска окна');
  await sleep(2500);
  return true;
}

async function scenes() {
  const ls = (code) => js(`(() => { ${code} })()`);
  const hasTab = () => js(`!!document.querySelector('${RM}')`);
  ok(await waitFor(() => js(`!!document.getElementById('plugin-roadmap')`), 8000), 'строка «Роадмап» слева есть');
  // The twin on the new project page (--pages=…,project:next) proves that page is in the window: only it has the testid.
  if (projectRootOf()) ok(await js(`!!document.querySelector('${projectRootOf()}')`), 'окно проекта на новой странице');
  ok((await ls(`return localStorage.getItem('kermach.moved')`)) === '1', 'после первого открытия окна метка kermach.moved = 1');
  // The tab key, as the plugin writes it: open a tab by hand and read it.
  await js(`document.getElementById('plugin-roadmap').click()`);
  await waitFor(() => js(`!document.getElementById('plugin-roadmap-panel').hidden`), 4000);
  await js(`document.querySelector('#plugin-roadmap-panel [data-act="full"]').click()`);
  ok(await waitFor(() => js(`!!document.querySelector('${RM}.on')`), 6000), '«Роадмап» открыт во вкладку');
  await sleep(800);
  const key = await ls(`return Object.keys(localStorage).find((k) => k.startsWith('kermach.roadmapTab:')) || ''`);
  const val = key && await ls(`return localStorage.getItem(${JSON.stringify(key)})`);
  ok(!!key && !!val, `плагин записал ${key} = ${val}`);
  if (!key) return;
  const old = 'terminalus.' + key.slice('kermach.'.length);
  // 1) Like a person after 0.2.8: only the old key, no mark. The move opens the tab.
  await js(`document.querySelector('#plugin-roadmap-panel [data-act="full"]').click()`);
  await waitFor(async () => !(await hasTab()), 4000);
  await ls(`localStorage.removeItem(${JSON.stringify(key)}); localStorage.removeItem('kermach.moved'); localStorage.setItem(${JSON.stringify(old)}, ${JSON.stringify(val)}); localStorage.setItem('terminalus.t1315probe', 'a');`);
  if (!(await reopen())) return;
  ok(await waitFor(hasTab, 6000), 'без метки: вкладка «Роадмапа» открылась из terminalus.roadmapTab');
  ok((await ls(`return localStorage.getItem('kermach.t1315probe')`)) === 'a', 'без метки: terminalus.t1315probe скопирован в kermach.t1315probe');
  ok((await ls(`return localStorage.getItem('kermach.moved')`)) === '1', 'метка поставлена');
  // 2) The tab is closed - after a window restart it is not there, although the old key remained.
  await js(`document.querySelector('#plugin-roadmap-panel [data-act="full"]').click()`);
  ok(await waitFor(async () => !(await hasTab()), 4000), 'вкладка закрыта');
  ok((await ls(`return localStorage.getItem(${JSON.stringify(key)})`)) === null, 'плагин снял kermach.roadmapTab');
  if (!(await reopen())) return;
  await sleep(1500);
  ok(!(await hasTab()), 'после перезапуска окна закрытая вкладка не вернулась');
  ok((await ls(`return localStorage.getItem(${JSON.stringify(old)})`)) === val, 'старый terminalus.roadmapTab на месте (откат на 0.2.8 его найдёт)');
  // 3) With the mark, new terminalus.* keys are not copied.
  await ls(`localStorage.setItem('terminalus.t1315late', 'b')`);
  if (!(await reopen())) return;
  ok((await ls(`return localStorage.getItem('kermach.t1315late')`)) === null, 'с меткой: terminalus.t1315late не скопирован');
  ok((await ls(`return localStorage.getItem(${JSON.stringify(key)})`)) === null, 'с меткой: kermach.roadmapTab не вернулся');
}

async function run() {
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  ok(await waitFor(() => pjs(`!!document.querySelector('${rowOf(proj.id)}')`)), 'проект в списке');
  ok(await openProject(), 'окно проекта открылось');
  if (!w) return;
  await waitFor(async () => (cl = await client.connect({ role: 'test', name: 't1315 check' })), 10000);
  ok(!!cl, 'проверка подключилась к демону');
  return scenes();
}

async function finish() {
  lines.push('', '— итого');
  const mine = readLog('main.log').split(/\r?\n/).filter((l) => l.includes(`[${process.pid}]`));
  const mbad = mine.filter((l) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не читается|не подключён|не записан|не загрузился/i.test(l));
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.join(' | ') : ''}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ' — ' + pageMsgs.join(' | ') : ''}`);
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}${errors.length ? ' — ' + errors.join(' | ') : ''}`);
  try {
    const c = cl || await client.connect({ role: 'test', name: 't1315 check' });
    if (c) {
      const pid = c.daemonPid;
      for (const x of all()) { try { x.destroy(); } catch {} }
      await c.request('shutdown');
      const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
      for (let i = 0; i < 110 && pid && alive(); i++) await new Promise((r) => setTimeout(r, 100));
      if (pid && alive() && ourDaemon(pid)) { try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }
      lines.push('', pid && !alive() ? 'демон проверки остановлен' : `демон проверки не вышел за 11 с (PID ${pid || '?'})`);
    }
  } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  if (guard) guard.report(ok, lines, 'хэши ~/.claude/settings.json и ~/.codex/config.toml до и после одни');
  shotLib.report(lines);
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, 'проверка не уложилась в 150 с'); finish(); }, 150000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой проверки: ${e.stack || e}`)).finally(finish));
require(APP.entry);
