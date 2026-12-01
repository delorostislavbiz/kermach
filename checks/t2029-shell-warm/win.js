// t2029: прогрев кеша у вкладки «Терминал», где claude запущен руками. Настоящее окно проекта (скрытое), свой демон, канал и папка данных.
// Подставной claude — spikes\t2029-shell-warm\npm\claude.cmd (node …\@anthropic-ai\claude-code\cli.js, как npm): окно узнаёт его само по таблице процессов.
// Хуков у него нет (нет --settings), состояние — только по заголовку, как у настоящего claude, набранного в терминале.
// Вкладки: S — обычный ход, потом прогрев пунктом меню: ждём прогревы раз в 6 с, без событий state и hook, stateAt не сдвигается,
// конец хода прогрева — по заголовку (не «идёт дольше 180 с»); после /exit — ни одного прогрева в оболочку, пункт «выключить» снимает warm.
// P — вопрос «разрешить?» на экране, прогрев включён: ни одного прогрева, ни одного знака в вопрос.
// Код — из T2029_SRC (копия проекта) или src\ рядом. Итог — result-<T2029_LABEL>.txt (без метки — result.txt).
// Запуск: node --check spikes\t2029-shell-warm\win.js && node_modules\electron\dist\electron.exe spikes\t2029-shell-warm\win.js (без ELECTRON_RUN_AS_NODE)
require('electron').dialog.showErrorBox = () => {};
const LABEL = process.env.T2029_LABEL || '';
const RESULT = require('path').join(__dirname, LABEL ? `result-${LABEL}.txt` : 'result.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').writeFileSync(RESULT, `НЕТ  сбой до итога: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SRC = process.env.T2029_SRC ? path.resolve(process.env.T2029_SRC) : path.join(ROOT, 'src');
const PROOFS = path.join(ROOT, '.kermach', 'proofs', 't2029');
fs.mkdirSync(PROOFS, { recursive: true });
const daemonExit = require(path.join(ROOT, 'spikes', '_lib', 'daemon-exit.js'));
const RUN = Date.now().toString(36);
const DATA = path.join(__dirname, 'data', RUN);
const HOME = require('os').homedir();
const guard = require(path.join(ROOT, 'spikes', '_lib', 'home-guard.js')).start([path.join(HOME, '.claude', 'settings.json'), path.join(HOME, '.codex', 'config.toml')]);

const lines = [`src: ${SRC}`, `прогон ${RUN}${LABEL ? `, метка ${LABEL}` : ''}`];
let bad = 0;
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} с`;
const save = () => { try { fs.writeFileSync(RESULT, `${lines.join('\n')}\n`); } catch {} };
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${stamp()}  ${msg}`); if (!cond) bad++; save(); return !!cond; };
const info = (msg) => { lines.push(`     ${stamp()}  ${msg}`); save(); };

fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true });
const LOGS = path.join(DATA, 'logs-fake');
fs.mkdirSync(LOGS, { recursive: true });
process.env.T2029_LOGS = LOGS;
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t2029-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_SLEEP_MIN = '0';
process.env.KERMACH_WARM_MIN = '0.1';
process.env.KERMACH_WARM_MAX_H = '1';
for (const k of ['TERMINALUS_SLEEP_MIN', 'TERMINALUS_WARM_MIN', 'TERMINALUS_WARM_MAX_H']) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^ORCA_/i.test(k) || /^(KERMACH|TERMINALUS)_BROWSER_/.test(k) || /^KERMACH_(CARD|TAB_KEY|AUTOSTART)$/.test(k) || k === 'TERMINALUS_CARD') delete process.env[k];
const CLAUDE_CMD = path.join(__dirname, 'npm', 'claude.cmd');

const electron = require('electron');
const { app, BrowserWindow, dialog, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});
shell.openPath = async () => '';
shell.openExternal = async () => {};
const notes = [];
require(path.join(SRC, 'main', 'notify.js')).show = (o) => { notes.push({ at: Date.now(), o }); };
const client = require(path.join(SRC, 'daemon', 'client.js'));

const projects = require(path.join(SRC, 'main', 'projects.js'));
const NOB = `${(process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check')}\\t2029-${RUN}`;
fs.mkdirSync(NOB, { recursive: true });
const pA = { id: projects.projectId(NOB), name: 'shellwarm', path: projects.normPath(NOB), color: '#62B0FA', icon: 'book', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проба t2029' }, groups: [], projects: [pA] }, null, 2));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ v: 1, lang: '', plugins: { roadmap: false } }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000, step = 250) => {
  for (let t = 0; t < ms; t += step) { if (await Promise.resolve().then(fn).catch(() => false)) return true; await sleep(step); }
  return false;
};
const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const byTitle = (t) => all().filter((w) => w.getTitle() === t);
const pageMsgs = [];
const js = (w, code) => w.webContents.executeJavaScript(code);
const FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))';
async function openProject(pw, p) {
  await js(pw, `document.querySelector('.row[data-id="${p.id}"]').click()`);
  let w = null;
  await waitFor(() => (w = byTitle(`${p.name} — Kermach`)[0]), 20000);
  if (!w) return null;
  w.webContents.setBackgroundThrottling(false);
  w.webContents.on('console-message', (e, level, message) => {
    const lvl = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lvl === 'warning' || lvl === 'error' || lvl === 2 || lvl === 3) pageMsgs.push(`${lvl}: ${msg}`);
  });
  await waitFor(() => js(w, "!!document.getElementById('addCodex')"), 20000);
  await sleep(1500);
  return w;
}
const flog = () => { try { return fs.readFileSync(path.join(LOGS, 'claude.txt'), 'utf8'); } catch { return ''; } };
const WARM = '[Kermach: прогрев кеша';
/** Сколько прогревов получил подставной claude вкладки. @param {string} name */
const warms = (name) => flog().split('\n').filter((x) => x.startsWith(`LINE ${name} ${WARM}`)).length;
const dlog = () => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n'); } catch { return []; } };
const created = [];
/** @type {any} */
let watch = null;
const evs = [];
const list = async () => ((await watch.request('list')).sessions || []);
const one = async (sid) => (await list()).find((s) => s.sid === sid);
const screen = async (sid) => { try { return (await watch.request('read', { sid })).text || ''; } catch (e) { return `(не прочитан: ${e.message || e})`; } };

/** Меню вкладки: правый щелчок, пункты (id и текст), потом щелчок по id или закрыть. */
async function menuPick(w, sid, id, shotName) {
  await js(w, `(() => { const el = document.querySelector('#tabs .tab[data-sid="${sid}"]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`);
  await waitFor(() => js(w, "!!document.querySelector('.dlg-menu .item')"), 3000);
  const items = await js(w, "[...document.querySelectorAll('.dlg-menu .item')].map((e) => ({ id: e.dataset.id, text: e.textContent.trim() }))");
  if (shotName) await shot(w, shotName);
  await js(w, `(() => { const el = document.querySelector('.dlg-menu .item[data-id="${id}"]'); if (el) el.click(); else document.querySelector('.dlg-menu-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); })()`);
  await sleep(600);
  return items;
}
let shots = 0;
async function shot(w, name) {
  await js(w, FRAMES);
  if (!shots++) { await w.webContents.capturePage(); await sleep(300); }
  w.webContents.invalidate();
  await js(w, FRAMES);
  const img = await w.webContents.capturePage();
  ok(!img.isEmpty(), `снимок ${name}`);
  fs.writeFileSync(path.join(PROOFS, LABEL ? `${LABEL}-${name}` : name), img.toPNG());
}
const mark = (w, sid) => js(w, `(() => { const el = document.querySelector('#tabs .tab[data-sid="${sid}"] .warm'); return el ? { text: el.textContent, title: el.title } : null; })()`);

async function run() {
  const terminals = require(path.join(SRC, 'main', 'terminals.js'));
  const agents = require(path.join(SRC, 'main', 'agents.js'));
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('.row[data-id="${pA.id}"]')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  watch = await client.connect({ role: 'test', name: 't2029 watch' });
  for (const ev of ['state', 'hook', 'updated']) watch.on(ev, (m) => evs.push({ ev, at: Date.now(), m }));
  // Ввод — демону, как окно (term:input); Enter окна зовёт pokeShell — зовём так же.
  const typeIn = async (sid, d) => { await watch.request('write', { sid, data: d }); if (/[\r\x03\x04]/.test(d)) agents.pokeShell(sid); };
  const say = async (sid, text) => { await typeIn(sid, text); await sleep(400); await typeIn(sid, '\r'); };

  // 1. Две вкладки «Терминал», в каждой руками claude.
  const openShell = async (name) => {
    const r = await terminals.openFromPlugin(pA, { kind: 'shell' }, { core: true });
    const sid = r && r.session && r.session.sid;
    if (!ok(!!sid, `${name}: открыт простой терминал ${sid || JSON.stringify(r)}`)) return null;
    ok(await waitFor(async () => /PS [A-Z]:\\/.test(await screen(sid)), 60000, 500), `${name}: приглашение PowerShell`);
    await waitFor(() => js(w, `!!document.querySelector('#tabs .tab[data-sid="${sid}"]')`), 10000);
    await say(sid, `& '${CLAUDE_CMD}' ${name}`);
    ok(await waitFor(() => flog().includes(`ARGS ${name} `), 30000, 500), `${name}: подставной claude запущен руками (${CLAUDE_CMD})`);
    const known = await waitFor(async () => (await one(sid))?.runs === 'claude', 30000, 500);
    const s = await one(sid);
    ok(known, `${name}: демон знает claude во вкладке — runs ${JSON.stringify(s && s.runs)}, вид ${s && s.meta && s.meta.kind}`);
    created.push(`${name} ${sid} (простой терминал, подставной claude руками)`);
    return { name, sid };
  };
  const S = await openShell('S');
  const P = await openShell('P');
  if (!S || !P) return;

  // 2. Обычный ход в S — «готово» по заголовку; в P — вопрос «разрешить?» (в заголовке тоже ✳ — по нему тоже «готово»).
  await say(S.sid, 'привет t2029');
  ok(await waitFor(async () => (await one(S.sid))?.state === 'done', 15000), `S: после хода состояние ${(await one(S.sid))?.state} (по заголовку)`);
  await say(P.sid, 'РАЗРЕШИ удалить файл');
  ok(await waitFor(async () => (await one(P.sid))?.state === 'done', 15000), `P: вопрос на экране, состояние ${(await one(P.sid))?.state} (без хуков вопрос не виден)`);
  ok(/Do you want to proceed/.test(await screen(P.sid)), 'P: на экране вопрос «Do you want to proceed?»');
  await sleep(1000);

  // 3. Меню: у S пункт «Прогрев кеша: включить» (снимок), включить; у P — тоже.
  const it = await menuPick(w, S.sid, 'warm', 'menu-shell.png');
  const wi = it.find((x) => x.id === 'warm');
  const hasItem = ok(!!wi && /Прогрев кеша: включить/.test(wi.text), `S: в меню терминала с claude пункт «${wi ? wi.text : 'нет'}» (пункты: ${it.map((x) => x.id).join(',')})`);
  const tS = Date.now();
  let onS = await waitFor(async () => (await one(S.sid))?.meta?.warm === '1', 5000);
  ok(onS, 'S: демон получил meta.warm = 1 от пункта меню');
  if (!onS) { info('S: пункта нет или он не сработал — включаю запросом update демона, чтобы проверить сам демон'); await watch.request('update', { sid: S.sid, meta: { warm: '1' } }); }
  if (hasItem) ok(await waitFor(async () => !!(await mark(w, S.sid)), 3000), `S: знак ♨ после имени — ${JSON.stringify(await mark(w, S.sid))}`);
  await menuPick(w, P.sid, 'warm');
  const tP = Date.now();
  if (!(await waitFor(async () => (await one(P.sid))?.meta?.warm === '1', 5000))) { info('P: включаю запросом update демона'); await watch.request('update', { sid: P.sid, meta: { warm: '1' } }); }
  const stateAtS = (await one(S.sid)).stateAt;
  await shot(w, 'tab-shell.png');

  // 4. Ждём прогревы (раз в 6 с от последнего хода).
  ok(await waitFor(() => warms('S') >= 2, 40000, 500), `S: прогревов ${warms('S')} за ${Math.round((Date.now() - tS) / 1000)} с после включения (ждём ≥ 2)`);
  await sleep(2500);
  const sS = await one(S.sid);
  ok(sS.state === 'done' && sS.stateAt === stateAtS, `S: во время прогревов состояние ${sS.state}, stateAt ${sS.stateAt === stateAtS ? 'тот же' : `сдвинулся ${stateAtS} → ${sS.stateAt}`}`);
  const sEv = evs.filter((e) => e.at >= tS && ['state', 'hook'].includes(e.ev) && e.m.sid === S.sid);
  ok(sEv.length === 0, `S: событий state и hook после включения ${sEv.length} (${sEv.map((e) => e.ev + ':' + (e.m.state || '')).join(',') || 'нет'})`);
  const sNotes = notes.filter((n) => n.at >= tS && JSON.stringify(n.o).includes(S.sid));
  ok(sNotes.length === 0, `S: уведомлений о ней после включения ${sNotes.length}`);
  const ends = dlog().filter((x) => x.includes(S.sid) && /прогрев кеша — ход закончен \(заголовок\)/.test(x)).length;
  const long = dlog().filter((x) => x.includes(S.sid) && /ход прогрева идёт дольше/.test(x)).length;
  ok(ends >= 1 && long === 0, `S: журнал демона — «ход закончен (заголовок)» ${ends} раз, «идёт дольше» ${long}`);
  ok(/❯/.test(await screen(S.sid)) && /ответ: принято/.test(await screen(S.sid)), 'S: на экране ответ claude и снова поле ввода');

  // 5. P: вопрос на экране — ни одного прогрева, ни одного знака в вопрос.
  const pDlg = flog().split('\n').filter((x) => x.startsWith('DIALOG P'));
  ok(warms('P') === 0 && pDlg.length === 0, `P (вопрос «разрешить?» на экране, прогрев включён ${Math.round((Date.now() - tP) / 1000)} с): прогревов ${warms('P')}, знаков в вопрос ${pDlg.length}${pDlg.length ? ` (${pDlg.slice(0, 5).join(' | ')})` : ''}`);
  const pSkip = dlog().filter((x) => x.includes(P.sid) && /прогрев пропущен — внизу экрана нет пустого поля ввода Claude/.test(x)).length;
  ok(pSkip >= 1, `P: журнал демона — «прогрев пропущен — внизу экрана нет пустого поля ввода Claude» ${pSkip} раз`);

  // 6. S: claude вышел (/exit) — дальше оболочка, прогревов в неё нет; пункт «выключить» снимает warm.
  const nS = warms('S');
  const handWarm = () => dlog().filter((x) => x.includes(S.sid) && /прогрев кеша, claude запущен руками/.test(x)).length;
  await say(S.sid, '/exit');
  ok(await waitFor(() => flog().includes('EXIT S'), 10000), 'S: подставной claude вышел по /exit');
  ok(await waitFor(async () => (await one(S.sid))?.runs === '', 20000, 500), `S: демон знает, что claude вышел — runs ${JSON.stringify((await one(S.sid))?.runs)}`);
  const hExit = handWarm();
  await sleep(15000);
  const scr = await screen(S.sid);
  const tail = scr.slice(scr.lastIndexOf('/exit'));
  const shellWarm = handWarm() - hExit;
  ok(!tail.includes(WARM) && shellWarm === 0 && warms('S') === nS, `S: после выхода claude за 15 с в оболочку прогрев не печатался (в экране после /exit ${tail.includes(WARM) ? 'есть' : 'нет'}, строк журнала ${shellWarm})`);
  const itOff = await menuPick(w, S.sid, 'warm');
  const off = itOff.find((x) => x.id === 'warm');
  ok(!!off && /Прогрев кеша: выключить/.test(off.text), `S: после выхода claude в меню пункт «${off ? off.text : 'нет'}»`);
  ok(await waitFor(async () => !(await one(S.sid))?.meta?.warm, 5000) && !(await mark(w, S.sid)), 'S: прогрев выключен пунктом меню — meta.warm снят, знака нет');
  // P ещё раз в конце: вопрос стоит дольше — так и ни одного прогрева.
  const pDlg2 = flog().split('\n').filter((x) => x.startsWith('DIALOG P'));
  ok(warms('P') === 0 && pDlg2.length === 0 && /Do you want to proceed/.test(await screen(P.sid)), `P в конце (прогрев включён ${Math.round((Date.now() - tP) / 1000)} с, пауза прогрева 6 с): прогревов ${warms('P')}, знаков в вопрос ${pDlg2.length}, вопрос на экране`);
  try { fs.copyFileSync(path.join(LOGS, 'claude.txt'), path.join(__dirname, LABEL ? `fake-log-${LABEL}.txt` : 'fake-log.txt')); } catch {}
  try { fs.writeFileSync(path.join(__dirname, LABEL ? `screen-P-${LABEL}.txt` : 'screen-P.txt'), await screen(P.sid)); fs.writeFileSync(path.join(__dirname, LABEL ? `screen-S-${LABEL}.txt` : 'screen-S.txt'), scr); } catch {}
}

async function finish() {
  lines.push('', '— итого');
  info(`созданные вкладки: ${created.join('; ')}; папка проекта: ${NOB}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ` — ${pageMsgs.slice(0, 5).join(' | ')}` : ''}`);
  const mlog = path.join(DATA, 'logs', 'main.log');
  const mbad = fs.existsSync(mlog) ? fs.readFileSync(mlog, 'utf8').split('\n').filter((x) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не прочитан|не читается|не переключён/i.test(x)) : [];
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.slice(0, 3).join(' | ') : ''}`);
  try {
    const dl = dlog();
    fs.writeFileSync(path.join(__dirname, LABEL ? `daemon-log-${LABEL}.txt` : 'daemon-log.txt'), dl.join('\n'));
    const wl = dl.filter((x) => /прогрев|агент во вкладке/.test(x)).map((x) => x.replace(/^\S+\s+/, '').slice(0, 150));
    info(`журнал демона о прогреве (${wl.length}): ${wl.slice(0, 14).join(' | ')}`);
    const crash = dl.filter((x) => /упала|uncaught|TypeError|ReferenceError/.test(x));
    ok(crash.length === 0, `падений в журнале демона: ${crash.length}${crash.length ? ' — ' + crash.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, `журнал демона не прочитан: ${e}`); }
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}`);
  try { if (watch) watch.close(); } catch {}
  try { const d = await client.connect({ role: 'test', name: 't2029' }); if (d) await daemonExit.stop(d, lines); } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  if (guard) guard.report(ok, lines, 'хэши настроек до и после одни');
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `${lines.join('\n')}\n`);
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, 'проба не уложилась в 240 с'); finish(); }, 240000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой пробы: ${e.stack || e}`)).finally(finish));
require(path.join(SRC, 'main', 'main.js'));
daemonExit.guard(RESULT, lines);
