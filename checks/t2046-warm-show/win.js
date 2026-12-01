// t2046: значок прогрева ♨ показывает, что последний прогрев пропущен, и почему.
// Настоящее окно проекта (скрытое), свой демон, канал и папка данных, подставной claude (fake-claude.js). Пауза прогрева 6 с (KERMACH_WARM_MIN 0.1).
// Одна вкладка Claude H, состояния по очереди; перед каждым прогрев выключен, подготовка, прогрев включён:
//   1-empty — пустое поле: прогрев ушёл, значок обычный, в подсказке «Последний прогрев ушёл в ЧЧ:ММ»;
//   2-draft — в поле набран текст: значок «пропущен», причина «набран текст»; прогревов 0;
//   3-frameless — поле «> » без рамки (другая версия Claude): «пропущен», причина «не видит поле»; одна строка в журнале демона
//     «не найдено 3 раза подряд» с версией из журнала разговора (9.9.1-fake), подсказка на uk, en, de;
//   4-again — рамка вернулась: прогрев ушёл, значок снова обычный;
//   5-history, 5-search, 5-menu — прошлая команда, поиск Ctrl+R, выбор /model: своя причина у каждого;
//   6-answer — Claude отвечает дольше паузы прогрева: «пропущен», причина «всё ещё отвечает»; ответ кончился — значок обычный;
//   7-off — прогрев выключен: значка нет.
// Решение «греть или нет» проба не меняет: прогревов в состояниях 2, 3, 5, 6 — 0. Снимок скрытого окна и подсказка значка из DOM — на каждое состояние.
// Код — из T2046_SRC или src\ рядом. Итог — result[-<T2046_LABEL>].txt, снимки — shots[-метка]\.
// Запуск: node --check spikes\t2046-warm-show\win.js && node_modules\electron\dist\electron.exe spikes\t2046-warm-show\win.js (без ELECTRON_RUN_AS_NODE)
require('electron').dialog.showErrorBox = () => {};
const LABEL = process.env.T2046_LABEL || '';
const RESULT = require('path').join(__dirname, LABEL ? `result-${LABEL}.txt` : 'result.txt');
process.on('uncaughtException', (e) => {
  try { require('fs').appendFileSync(RESULT, `НЕТ  сбой: ${e && e.stack || e}\nИТОГ: НЕТ — сбой\n`); } catch {}
  require('electron').app.exit(1);
});
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const SRC = process.env.T2046_SRC ? path.resolve(process.env.T2046_SRC) : path.join(ROOT, 'src');
const SHOTS = path.join(__dirname, LABEL ? `shots-${LABEL}` : 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const daemonExit = require(path.join(ROOT, 'spikes', '_lib', 'daemon-exit.js'));
const RUN = Date.now().toString(36);
const DATA = path.join(__dirname, 'data', RUN);
const HOME = os.homedir();
const GUARDED = [path.join(HOME, '.claude', 'settings.json'), path.join(HOME, '.codex', 'config.toml')];
const guard = require(path.join(ROOT, 'spikes', '_lib', 'home-guard.js')).start(GUARDED);

const lines = [`src: ${SRC}`, `прогон ${RUN}${LABEL ? `, метка ${LABEL}` : ''}; claude подставной (fake-claude.js)`];
const verdict = [];
let bad = 0;
const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} с`;
const save = () => { try { fs.writeFileSync(RESULT, `${lines.join('\n')}\n`); } catch {} };
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${stamp()}  ${msg}`); if (!cond) bad++; save(); return !!cond; };
const info = (msg) => { lines.push(`     ${stamp()}  ${msg}`); save(); };

// Окружение: убрать всё от сессии, которая запускает пробу.
for (const k of Object.keys(process.env)) if (/^(CLAUDE|KERMACH_|TERMINALUS_|ORCA_)/i.test(k)) delete process.env[k];
fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true });
const LOGS = path.join(DATA, 'logs-fake');
fs.mkdirSync(LOGS, { recursive: true });
process.env.T2046_LOGS = LOGS;
process.env.T2046_SLOW_MS = '20000';
process.env.KERMACH_PIPE = `\\\\.\\pipe\\kermach-t2046-${process.pid}`;
process.env.KERMACH_DATA = DATA;
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_SOUND = '0';
process.env.KERMACH_SLEEP_MIN = '0';
process.env.KERMACH_WARM_MIN = '0.1';
process.env.KERMACH_WARM_MAX_H = '1';
const NODE = execFileSync('where.exe', ['node'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const FAKE = path.join(__dirname, 'fake-claude.js');
// Подмена claude — в самом поиске программ (d649), до загрузки terminals.js.
const fp = require(path.join(SRC, 'main', 'find-program.js'));
const fp0 = fp.findProgram, fpa0 = fp.findProgramsAsync;
const claudeAs = { file: NODE, pre: [FAKE] };
fp.findProgram = (name, ...r) => (name === 'claude' ? claudeAs : fp0(name, ...r));
fp.findProgramsAsync = async (names, ...r) => { const m = await fpa0(names, ...r); if (names.includes('claude')) m.set('claude', claudeAs); return m; };

const electron = require('electron');
const { app, BrowserWindow, dialog, shell } = electron;
for (const k of ['show', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const errors = [];
dialog.showErrorBox = (_t, m) => { errors.push(m); };
app.on('window-all-closed', () => {});
shell.openPath = async () => '';
shell.openExternal = async () => {};
require(path.join(SRC, 'main', 'notify.js')).show = () => {};
const client = require(path.join(SRC, 'daemon', 'client.js'));

const projects = require(path.join(SRC, 'main', 'projects.js'));
const DIR = `${(process.env.KERMACH_CHECK_DIR || 'C:\\kermach-check')}\\t2046-${RUN}`;
fs.mkdirSync(DIR, { recursive: true });
const pA = { id: projects.projectId(DIR), name: 'test', path: projects.normPath(DIR), color: '#62B0FA', icon: 'book', group: null };
fs.writeFileSync(path.join(DATA, 'projects.json'), JSON.stringify({ v: 2, last: '', importedFromOrca: { at: new Date().toISOString(), count: 0, note: 'проба t2046' }, groups: [], projects: [pA] }, null, 2));
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ v: 1, lang: '', plugins: { roadmap: false } }));

// Ожидаемые подсказки: русский — запасной текст из кода окна, остальные — файлы перевода (src\plugins\translate).
const RU = {
  'page.warmOnHint': 'Прогрев кеша включён: вкладка не засыпает, кеш разговора не остывает',
  'page.warmSentAt': 'Последний прогрев ушёл в',
  'page.warmSkipHint': 'Прогрев кеша пропущен, кеш разговора может остыть. Причина',
  'page.warmWhyDraft': 'в поле ввода набран текст',
  'page.warmWhyHistory': 'в поле ввода прошлая команда (стрелка вверх)',
  'page.warmWhySearch': 'открыт поиск по истории (Ctrl+R)',
  'page.warmWhyMenu': 'открыт выбор, вопрос или окно команды Claude',
  'page.warmWhyNone': 'программа не видит поле ввода Claude: Claude закрыт, или его новая версия рисует поле по-другому',
  'page.warmWhyAnswer': 'Claude всё ещё отвечает',
};
const tr = (lang, k) => (lang ? JSON.parse(fs.readFileSync(path.join(SRC, 'plugins', 'translate', `${lang}.json`), 'utf8'))[k] : RU[k]);
const KEY = { draft: 'page.warmWhyDraft', history: 'page.warmWhyHistory', search: 'page.warmWhySearch', menu: 'page.warmWhyMenu', none: 'page.warmWhyNone', answer: 'page.warmWhyAnswer' };
const skipTip = (lang, why) => `${tr(lang, 'page.warmSkipHint')}: ${tr(lang, KEY[why])}`;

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
const dlog = () => { try { return fs.readFileSync(path.join(DATA, 'logs', 'daemon.log'), 'utf8').split('\n'); } catch { return []; } };
const cnt = (sid, re) => dlog().filter((x) => x.includes(sid) && re.test(x)).length;
const SENT = /прогрев кеша, разговор/;
const ENDH = /прогрев кеша — ход закончен$/;
const LONG = /ход прогрева идёт дольше/;
const MISS = /прогрев — поле ввода Claude не найдено 3 раза подряд; Claude (\S+) — /;
const flog = () => { try { return fs.readFileSync(path.join(LOGS, 'claude.txt'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const created = [];
/** @type {any} */
let watch = null;
const list = async () => ((await watch.request('list')).sessions || []);
const one = async (sid) => (await list()).find((s) => s.sid === sid);
const screen = async (sid) => { try { return (await watch.request('read', { sid })).text || ''; } catch (e) { return `(не прочитан: ${e.message || e})`; } };
const boxOn = (text) => {
  const ls = text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-40);
  const rule = (s) => !!s && /^─{10,}$/.test(s);
  const top = (s) => !!s && /^─{10,}(?: [^─]+ ─+)?$/.test(s);
  for (let i = Math.max(1, ls.length - 10); i < ls.length - 1; i++) {
    if (/^❯(\s|$)/.test(ls[i]) && !/^❯\s*\d+\./.test(ls[i]) && top(ls[i - 1]) && rule(ls[i + 1])) return !ls.slice(i + 2).some((l) => /^(search prompts|no matching prompt):/.test(l));
  }
  return false;
};
const fieldText = (text) => {
  const ls = text.split('\n').map((s) => s.trim()).filter(Boolean).slice(-40);
  for (let i = ls.length - 2; i >= Math.max(1, ls.length - 10); i--) if (/^❯(\s|$)/.test(ls[i]) && /^─{10,}/.test(ls[i - 1]) && /^─{10,}$/.test(ls[i + 1])) return ls[i].slice(1).trim();
  return null;
};
const tail = (text, n = 8) => text.split('\n').map((s) => s.replace(/\s+$/, '')).filter(Boolean).slice(-n).join('\n');
/** Значок прогрева на вкладке полосы: класс, текст, подсказка (title), код причины. */
const mark = (w, sid) => js(w, `(() => { const el = document.querySelector('#tabs .tab[data-sid="${sid}"] .warm'); return el ? { cls: el.className, text: el.textContent, title: el.title, why: el.dataset.why || '' } : null; })()`);
async function shot(w, name) {
  await js(w, FRAMES);
  w.webContents.invalidate();
  await js(w, FRAMES);
  const img = await w.webContents.capturePage();
  ok(!img.isEmpty(), `снимок ${name}.png`);
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), img.toPNG());
}
const warm = (sid, on) => watch.request('update', { sid, meta: { warm: on ? '1' : null } });

async function run() {
  const terminals = require(path.join(SRC, 'main', 'terminals.js'));
  const settings = require(path.join(SRC, 'main', 'settings.js'));
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('.row[data-id="${pA.id}"]')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  watch = await client.connect({ role: 'test', name: 't2046 watch' });
  const typeIn = async (sid, d) => { await watch.request('write', { sid, data: d }); };
  const say = async (sid, text) => { await typeIn(sid, text); await sleep(400); await typeIn(sid, '\r'); };

  const r = await terminals.openFromPlugin(pA, { kind: 'claude' }, { core: true });
  const H = r && r.session && r.session.sid;
  if (!ok(!!H, `открыта вкладка Claude ${H || JSON.stringify(r)}`)) return;
  await waitFor(() => js(w, `!!document.querySelector('#tabs .tab[data-sid="${H}"]')`), 10000);
  const conv = String((await one(H))?.meta?.claudeSessionId || '');
  ok(await waitFor(async () => boxOn(await screen(H)), 20000, 500), `H: claude поднялся, внизу поле ввода; разговор ${conv}`);
  created.push(`H: вкладка Claude ${H}, разговор ${conv} (подставной)`);
  await say(H, 'Ответь одним словом: привет');
  await waitFor(async () => (await one(H))?.state === 'working', 20000, 200);
  ok(await waitFor(async () => (await one(H))?.state === 'done', 60000, 500), `H: первый ход кончился — состояние ${(await one(H))?.state}`);
  await sleep(1500);

  /** Прогрев выключен и его ход не идёт; значка нет. */
  const quiet = async () => {
    await warm(H, false);
    await waitFor(() => cnt(H, ENDH) + cnt(H, LONG) >= cnt(H, SENT), 60000, 500);
    await waitFor(async () => (await one(H))?.state === 'done', 60000, 500);
    await waitFor(async () => !(await mark(w, H)), 5000);
    await sleep(1000);
  };
  const ensureEmpty = async (no) => {
    const left = fieldText(await screen(H));
    if (left) { info(`H: перед ${no} в поле «${left.slice(0, 60)}» — Ctrl+C`); await typeIn(H, '\x03'); await sleep(1200); }
    return ok(fieldText(await screen(H)) === '', `H: перед ${no} поле ввода пустое`);
  };
  const escBack = async () => {
    await typeIn(H, '\x1b');
    await sleep(1200);
    if (!boxOn(await screen(H))) { await typeIn(H, '\x03'); await sleep(1200); }
    await waitFor(async () => (await one(H))?.state === 'done', 60000, 500);
  };
  /** Состояние «пропущен»: подготовка при выключенном прогреве, включить, ждать отметку why; прогревов 0; значок, подсказка, снимок. */
  const skipCase = async (no, name, why, setup, cleanup) => {
    await quiet();
    await ensureEmpty(no);
    await setup();
    await sleep(1200);
    const n0 = cnt(H, SENT);
    await warm(H, true);
    const got = await waitFor(async () => (await one(H))?.warmLast?.why === why, 30000, 500);
    const d = (await one(H))?.warmLast;
    await waitFor(async () => ((await mark(w, H)) || {}).why === why, 5000);
    const m = await mark(w, H);
    const tip = skipTip('', why);
    const good = ok(got && m && /\bskip\b/.test(m.cls) && m.text === '♨!' && m.title === tip && cnt(H, SENT) === n0,
      `${no} (${name}): демон warmLast ${JSON.stringify(d)}; значок «${m && m.text}» класс «${m && m.cls}»; подсказка «${m && m.title}»; прогревов ушло ${cnt(H, SENT) - n0}`);
    fs.writeFileSync(path.join(SHOTS, `${no}-screen.txt`), `${no}: ${name}\nзначок: ${JSON.stringify(m)}\nдемон warmLast: ${JSON.stringify(d)}\n--- буфер терминала\n${await screen(H)}`);
    await shot(w, no);
    verdict.push(`${no}. ${name} — значок «пропущен», причина «${why}»: ${good ? 'да' : 'НЕТ'}`);
    if (cleanup) await cleanup();
    return good;
  };
  /** Состояние «ушёл»: прогрев включён, ждать ход прогрева; значок обычный, в подсказке время прогрева. */
  const sentCase = async (no, name, setup) => {
    await quiet();
    if (setup) await setup();
    await ensureEmpty(no);
    const n0 = cnt(H, SENT), e0 = cnt(H, ENDH);
    await warm(H, true);
    const went = await waitFor(() => cnt(H, ENDH) > e0, 40000, 500);
    const d = (await one(H))?.warmLast;
    await waitFor(async () => /Последний прогрев/.test(((await mark(w, H)) || {}).title || ''), 5000);
    const m = await mark(w, H);
    const hm = d && d.at ? `${String(new Date(d.at).getHours()).padStart(2, '0')}:${String(new Date(d.at).getMinutes()).padStart(2, '0')}` : '?';
    const tip = `${RU['page.warmOnHint']}. ${RU['page.warmSentAt']} ${hm}`;
    const good = ok(went && d && d.how === 'sent' && m && !/\bskip\b/.test(m.cls) && m.text === '♨' && m.title === tip,
      `${no} (${name}): прогревов ушло ${cnt(H, SENT) - n0}, кончилось ${cnt(H, ENDH) - e0}; демон warmLast ${JSON.stringify(d)}; значок «${m && m.text}» класс «${m && m.cls}»; подсказка «${m && m.title}»`);
    fs.writeFileSync(path.join(SHOTS, `${no}-screen.txt`), `${no}: ${name}\nзначок: ${JSON.stringify(m)}\nдемон warmLast: ${JSON.stringify(d)}\n--- буфер терминала\n${await screen(H)}`);
    await shot(w, no);
    verdict.push(`${no}. ${name} — прогрев ушёл, значок обычный: ${good ? 'да' : 'НЕТ'}`);
    return good;
  };

  // 1. Пустое поле — прогрев ушёл.
  await sentCase('1-empty', 'пустое поле');
  // 2. Текст в поле.
  await skipCase('2-draft', 'в поле набран текст', 'draft', async () => { await typeIn(H, 'черновик человека'); }, async () => { await typeIn(H, '\x03'); await sleep(1200); });
  // 3. Поле без рамки: причина другая, строка в журнал с версией, подсказка на других языках.
  const m0 = dlog().length;
  await skipCase('3-frameless', 'поле без рамки (другая версия Claude)', 'none', async () => { await say(H, '/frameless'); await sleep(800); info(`H: экран без рамки:\n${tail(await screen(H), 5)}`); });
  await waitFor(() => dlog().slice(m0).some((x) => x.includes(H) && MISS.test(x)), 20000, 500);
  await sleep(8000);
  const miss = dlog().slice(m0).filter((x) => x.includes(H) && MISS.test(x));
  const ver = miss.length ? (MISS.exec(miss[0]) || [])[1] : '';
  ok(miss.length === 1 && ver === '9.9.1-fake', `3-frameless: строк «не найдено 3 раза подряд» ${miss.length} (через 8 с после первой — одна), версия «${ver}» из журнала разговора (на экране шапка v9.9.0-screen): ${miss[0] ? miss[0].replace(/^\S+\s+/, '') : 'нет'}`);
  verdict.push(`3-frameless. строка в журнал с версией Claude, одна: ${miss.length === 1 && ver === '9.9.1-fake' ? 'да' : 'НЕТ'} (${miss.length}, ${ver || 'нет версии'})`);
  for (const lang of ['uk', 'en', 'de']) {
    settings.set({ lang });
    const want = skipTip(lang, 'none');
    const seen = await waitFor(async () => ((await mark(w, H)) || {}).title === want, 8000, 300);
    const m = await mark(w, H);
    ok(seen, `3-frameless, ${lang}: подсказка «${m && m.title}»`);
    if (lang === 'uk') await shot(w, '3-frameless-uk');
  }
  settings.set({ lang: '' });
  await waitFor(async () => ((await mark(w, H)) || {}).title === skipTip('', 'none'), 8000, 300);
  // 4. Рамка вернулась — прогрев снова идёт, значок обычный.
  await sentCase('4-again', 'рамка вернулась', async () => { await say(H, '/framed'); await sleep(1200); });
  // 5. Поле занято по-разному — своя причина.
  await skipCase('5-history', 'в поле прошлая команда (стрелка вверх)', 'history', async () => { await typeIn(H, '\x1b[A'); await sleep(800); }, async () => { await typeIn(H, '\x03'); await sleep(1200); });
  await skipCase('5-search', 'открыт поиск Ctrl+R', 'search', async () => { await typeIn(H, '\x12'); await sleep(800); }, escBack);
  await skipCase('5-menu', 'открыт выбор /model', 'menu', async () => { await say(H, '/model'); await sleep(1200); }, escBack);
  // 6. Идёт ответ дольше паузы прогрева.
  await quiet();
  await ensureEmpty('6-answer');
  const n6 = cnt(H, SENT);
  await warm(H, true);
  await sleep(1500);
  await say(H, '/slow');
  const t6 = Date.now();
  await waitFor(async () => (await one(H))?.state === 'working', 10000, 200);
  const got6 = await waitFor(async () => (await one(H))?.warmLast?.why === 'answer', 18000, 500);
  const d6 = (await one(H))?.warmLast;
  await waitFor(async () => ((await mark(w, H)) || {}).why === 'answer', 5000);
  const m6 = await mark(w, H);
  const st6 = (await one(H))?.state;
  ok(got6 && st6 === 'working' && m6 && m6.text === '♨!' && m6.title === skipTip('', 'answer') && cnt(H, SENT) === n6,
    `6-answer: через ${Math.round((Date.now() - t6) / 1000)} с ответа state ${st6}; демон warmLast ${JSON.stringify(d6)}; значок «${m6 && m6.text}»; подсказка «${m6 && m6.title}»; прогревов ${cnt(H, SENT) - n6}`);
  fs.writeFileSync(path.join(SHOTS, '6-answer-screen.txt'), `6-answer\nзначок: ${JSON.stringify(m6)}\nдемон warmLast: ${JSON.stringify(d6)}\n--- буфер терминала\n${await screen(H)}`);
  await shot(w, '6-answer');
  const done6 = await waitFor(async () => (await one(H))?.state === 'done', 40000, 500);
  const cleared = await waitFor(async () => { const m = await mark(w, H); return !!m && !/\bskip\b/.test(m.cls); }, 8000, 300);
  const m6b = await mark(w, H);
  ok(done6 && cleared, `6-answer: ответ кончился (state ${(await one(H))?.state}) — значок снова обычный «${m6b && m6b.text}», подсказка «${m6b && m6b.title}»`);
  await shot(w, '6-answer-done');
  verdict.push(`6-answer. идёт ответ — «пропущен», ответ кончился — обычный: ${got6 && done6 && cleared ? 'да' : 'НЕТ'}`);
  // 7. Прогрев выключен — значка нет.
  await quiet();
  const m7 = await mark(w, H);
  ok(!m7 && !(await one(H))?.warmLast, `7-off: прогрев выключен — значка нет (${JSON.stringify(m7)}), warmLast от демона ${JSON.stringify((await one(H))?.warmLast)}`);
  await shot(w, '7-off');
  // Журнал демона: прежние строки пропуска на месте (их читают пробы t1826, t2029, t2039).
  const dl = dlog().filter((x) => x.includes(H));
  ok(dl.some((x) => /прогрев пропущен — в поле набран текст без Enter/.test(x)) && dl.some((x) => /прогрев пропущен — внизу экрана нет пустого поля ввода Claude \(вопрос, меню или оболочка\)/.test(x)),
    'журнал демона: прежние строки «прогрев пропущен — …» пишутся как раньше');
  try { fs.copyFileSync(path.join(LOGS, 'claude.txt'), path.join(__dirname, LABEL ? `fake-log-${LABEL}.txt` : 'fake-log.txt')); } catch {}
  info(`подставной получил прогрев в режимах: ${[...new Set(flog().filter((x) => x.startsWith('GOT ')).map((x) => x.split(' ')[2]))].join(', ') || 'нет'}`);
  ok(!flog().some((x) => x.startsWith('GOT ') && x.split(' ')[2] !== 'field'), 'текст прогрева уходил только в пустое поле (режим field)');
}

async function finish() {
  lines.push('', '— итог по состояниям', ...verdict, '', '— итого');
  info(`созданные разговоры: ${created.join('; ')}; папка: ${DIR}`);
  ok(pageMsgs.length === 0, `предупреждений и ошибок в консоли окон: ${pageMsgs.length}${pageMsgs.length ? ` — ${pageMsgs.slice(0, 5).join(' | ')}` : ''}`);
  const mlog = path.join(DATA, 'logs', 'main.log');
  const mbad = fs.existsSync(mlog) ? fs.readFileSync(mlog, 'utf8').split('\n').filter((x) => /ошибк|error|не получен|не сохранен|не запустил|потеряна|не прочитан|не читается|не переключён/i.test(x)) : [];
  ok(mbad.length === 0, `строк с ошибками в main.log: ${mbad.length}${mbad.length ? ' — ' + mbad.slice(0, 3).join(' | ') : ''}`);
  try {
    const dl = dlog();
    fs.writeFileSync(path.join(__dirname, LABEL ? `daemon-log-${LABEL}.txt` : 'daemon-log.txt'), dl.join('\n'));
    const crash = dl.filter((x) => /упала|uncaught|TypeError|ReferenceError/.test(x));
    ok(crash.length === 0, `падений в журнале демона: ${crash.length}${crash.length ? ' — ' + crash.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, `журнал демона не прочитан: ${e}`); }
  ok(all().every((x) => !x.isVisible()), 'ни одно окно не выходило на экран');
  ok(errors.length === 0, `окон ошибки: ${errors.length}`);
  try { if (watch) watch.close(); } catch {}
  try { const d = await client.connect({ role: 'test', name: 't2046' }); if (d) await daemonExit.stop(d, lines); } catch (e) { lines.push('', `демон не остановлен: ${e}`); }
  if (guard) guard.report(ok, lines, 'хэши настроек до и после одни');
  lines.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(RESULT, `${lines.join('\n')}\n`);
  app.exit(bad ? 1 : 0);
}

setTimeout(() => { ok(false, 'проба не уложилась в 300 с'); finish(); }, 300000);
app.whenReady().then(() => run().catch((e) => ok(false, `сбой пробы: ${e.stack || e}`)).finally(finish));
require(path.join(SRC, 'main', 'main.js'));
daemonExit.guard(RESULT, lines);
