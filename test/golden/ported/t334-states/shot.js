// t334, verify 2: the Projects window shows "needs an answer" on the grok tab. A hidden window, the snapshot is capturePage.
// The daemon is the fixed copy spikes\t334-states\daemon\ (before the "src is allowed" decision) or src\daemon\ with the --src flag; its own channel and data folder.
// In the agent:grok tab a fake agent plays the grok scene (scenes.json) and stops at the "⚠ Action Required" question.
// Run: node --check spikes\t334-states\shot.js && node_modules\electron\dist\electron.exe spikes\t334-states\shot.js [--src]
const fs = require('fs');
const path = require('path');
const electron = require('electron');
const OUT = __dirname;
const RESULT = path.join(OUT, 'shot-result.txt');
electron.dialog.showErrorBox = () => {};
const crash = (/** @type {any} */ e) => {
  try { fs.writeFileSync(RESULT, `НЕТ  сбой главного процесса: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  electron.app.exit(1);
};
process.on('uncaughtException', crash);
process.on('unhandledRejection', crash);

const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SRC = process.argv.includes('--src');
const shotLib = require(path.join(__dirname, '..', '_lib', 'shot.js'));
const daemonExit = require(path.join(__dirname, '..', '_lib', 'daemon-exit.js'));
const DATA = path.join(OUT, `shotdata-${Date.now()}`);
for (const f of fs.readdirSync(OUT)) if (f.startsWith('shotdata-')) { try { fs.rmSync(path.join(OUT, f), { recursive: true, force: true }); } catch {} }
fs.mkdirSync(DATA, { recursive: true });
process.env.KERMACH_PIPE = '\\\\.\\pipe\\kermach-t334s';
process.env.KERMACH_DATA = DATA;
// The daemon from the copy takes node-pty and xterm from src\node_modules.
process.env.NODE_PATH = path.join(ROOT, 'node_modules');
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'dev-data', 'projects.json'), 'utf8'));
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify(seed, null, 2));

const projectsWindow = require(path.join(require(path.join(__dirname, '..', '..', '..', 'app-entry.cjs')).appEntry(ROOT).mainDir, 'projects-window.js'));
const { ensureDaemon } = require(path.join(SRC ? path.join(ROOT, 'daemon') : path.join(OUT, 'daemon'), 'client.js'));
const { app } = electron;
app.setPath('userData', path.join(DATA, 'chromium'));
app.on('window-all-closed', () => {});

const lines = [`Проба t334 — окно «Проекты», демон ${SRC ? 'src' : 'копия spikes\\t334-states\\daemon'}, ${new Date().toISOString()}`];
const logs = [];
const pageMsgs = [];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; return !!cond; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let daemon = null;
const finish = async () => {
  if (daemon) { try { await daemonExit.stop(daemon, lines); } catch (e) { lines.push(`демон не остановлен: ${e}`); } }
  shotLib.report(lines);
  lines.push('журнал окна:', ...logs.map((l) => `  ${l}`));
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, lines.join('\n') + '\n');
  app.exit(bad ? 1 : 0);
};
setTimeout(() => { ok(false, 'проба не уложилась в 90 с'); finish(); }, 90000);

const P = seed.projects.filter((p) => p.pinned)[0];

app.whenReady().then(async () => {
  const daemonReady = ensureDaemon({ role: 'test', name: 't334 shot' });
  daemonReady.then((d) => { daemon = d; }, () => {});
  const win = projectsWindow.open({ dataDir: DATA, log: (m) => logs.push(m), daemon: daemonReady }, { show: false });
  const wc = win.webContents;
  wc.on('console-message', (e) => pageMsgs.push(e.message));
  const js = (code) => wc.executeJavaScript(code);
  const waitFor = async (code, ms = 8000) => {
    for (let t = 0; t < ms; t += 100) { if (await js(code).catch(() => false)) return true; await sleep(100); }
    return false;
  };
  const snap = async (name, sel) => {
    await js(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    await sleep(400);
    const rect = sel ? await js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
      return { x: Math.max(0, Math.floor(b.left) - 6), y: Math.max(0, Math.floor(b.top) - 6), width: Math.ceil(b.width) + 12, height: Math.ceil(b.height) + 12 }; })()`) : undefined;
    const img = rect ? await shotLib.capture(wc, rect) : await shotLib.capture(wc);
    fs.writeFileSync(path.join(OUT, name), img.toPNG());
    ok(!img.isEmpty(), `снимок ${name} ${img.getSize().width}×${img.getSize().height}`);
  };
  ok(await waitFor(`document.querySelectorAll('.row').length > 0`), 'страница нарисовала список');
  ok(!win.isVisible(), 'окно скрыто — на экран не выходило');
  const d = await daemonReady;
  const flat = async (sid) => (await d.request('read', { sid, format: 'text' })).text.replace(/\s+/g, '');
  const stateOf = async (sid) => ((await d.request('list')).sessions.find((s) => s.sid === sid) || { state: 'нет терминала' }).state;
  const tab = async (scene, kind) => {
    const sid = (await d.request('create', { file: NODE, args: [path.join(OUT, 'fake-agent.js'), scene], cwd: OUT, cols: 100, rows: 24,
      project: P.path, title: kind, meta: { kind } })).session.sid;
    for (let t = 0; t < 8000 && !(await flat(sid)).includes('ждёт'); t += 100) await sleep(100);
    return sid;
  };
  const grok = await tab('grok', 'agent:grok');
  const amp = await tab('amp', 'agent:amp');
  await d.request('write', { sid: grok, data: 'go\r' });
  await d.request('write', { sid: amp, data: 'go\r' });
  let asked = false;
  for (let t = 0; t < 15000 && !asked; t += 100) { asked = (await flat(grok)).includes('вопрос'); await sleep(100); }
  ok(asked && await stateOf(grok) === 'waiting', `grok на вопросе: у демона «${await stateOf(grok)}»`);
  for (let t = 0; t < 8000 && !(await flat(amp)).includes('ampготов'); t += 100) await sleep(100);
  ok(await stateOf(amp) === '', `amp доиграл сцену — состояния нет («${await stateOf(amp)}»)`);

  const rowOf = `(() => { const r = document.querySelector('.row[data-id="${P.id}"]'); if (!r) return null;
    return { need: r.classList.contains('need'), states: [...r.querySelectorAll('.states .st')].map((e) => e.textContent).join(' | '),
      agents: r.querySelector('.agents')?.textContent || '' }; })()`;
  ok(await waitFor(`(${rowOf})?.states === '1 требует ответа'`), `строка ${P.name}: «${(await js(rowOf))?.states}», выделена: ${(await js(rowOf))?.need}`);
  ok(await waitFor(`document.getElementById('allNeed').textContent === '· 1 требует ответа'`), `строка счёта: «${await js(`document.getElementById('allNeed').textContent`)}»`);
  await snap('shot-row.png', `.row[data-id="${P.id}"]`);
  await snap('shot-window.png');
  await js(`document.getElementById('vTiles').click()`);
  ok(await waitFor(`!!document.querySelector('.tile[data-id="${P.id}"] .bot .st')`), 'плитка: значок состояния внизу');
  await snap('shot-tile.png', `.tile[data-id="${P.id}"]`);
  await js(`document.getElementById('vList').click()`);

  // The person's answer (Enter) clears "needs an answer" - the highlight goes away.
  await d.request('write', { sid: grok, data: '\r' });
  ok(await waitFor(`!(${rowOf})?.need`), `ответил — выделения нет, строка: «${(await js(rowOf))?.states}»`);
  for (const sid of [grok, amp]) await d.request('kill', { sid });
  win.destroy();
  ok(pageMsgs.length === 0, `сообщений страницы в консоли: ${pageMsgs.length}${pageMsgs.length ? ` — ${pageMsgs.join(' | ')}` : ''}`);
  finish();
}).catch((e) => { ok(false, `сбой: ${e.stack || e}`); finish(); });
