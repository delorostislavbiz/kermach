// t2059 (d979): the record of a card run on credits survives the closing of the window.
// Plain node, without Electron and without a real claude - a stand-in probe modelled on spikes/t2010-grade-lost/probe.js:
// the plugin ctx is fake (settings.set with refused on a refusal), claude -p is replaced by fake-grader.js of probe t1330, credits\main.js is replaced (the task "passed").
// Window 1: the task passed, the card is "done", the bag refuses to write the run - the window is closed (plugin.stop) before the refusal is lifted.
// Window 2 (the same process, as in the app: the main process lives, the project window is opened again): no refusal.
// We expect: window 2 writes the run by itself, the grader is called once, the card's checked line says "done...", the retry file is deleted after the write.
// The second case "graded": the card is "done", the grader has already run and the run record was legitimately forgotten (t1126), there is no retry file - window 2 does not call the grader.
// Run: node spikes\t2059-safe\credclose-probe.js [result file]. T2059_SRC is another src folder.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const SRC = path.resolve(process.cwd(), process.env.T2059_SRC || path.join(__dirname, '..', '..', '..', '..'));
const RETRY_MS = 2000;
const CASES = ['close', 'graded'];

if (process.argv[2] === 'child') {
  const root = process.argv[3], mode = process.argv[4];
  const outFile = path.join(root, 'child-out.json');
  const logs = [];
  const fail = (e) => { try { fs.writeFileSync(outFile, JSON.stringify({ error: String(e && e.stack || e), logs })); } catch {} process.exit(1); };
  process.on('uncaughtException', fail);
  process.on('unhandledRejection', fail);
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  const PROJ = path.join(root, 'proj');
  const CALLS = path.join(root, 'calls');
  const RM = path.join(PROJ, '.kermach', 'roadmap');
  process.env.KERMACH_DATA = path.join(root, 'data');
  process.env.KERMACH_PIPE = `kermach-t2059-${process.pid}`;
  process.env.KERMACH_GRADER = path.join(__dirname, '..', 't1330-grader', 'fake-grader.js');
  process.env.T1330_CALLS = CALLS;
  process.env.T876_MAP_WAIT_MS = '600000';
  process.env.KERMACH_REFUSE_MS = '2000';
  process.env.KERMACH_WRITE_RETRY_MS = String(RETRY_MS);
  const CID = 't5';
  const job = { num: 1, id: 'c1', head: { card: CID, status: 'прошло', closed: '2026-11-17 10:05', created: '2026-11-17 10:00', result: 'итог задания пробы', pid: 0, pid_at: 0, cost: '0.10' }, body: '' };
  const jobs = [job];
  const credFile = path.join(SRC, 'plugins', 'credits', 'main.js');
  const credStub = { redoStart: () => ({ n: 1, pid: 4242, budget: 0.9 }), read: () => jobs, alive: () => false, redoBlocks: () => [], DIR: path.join(root, 'credits'), scanMemo: () => ({}), scan: async () => jobs, get: () => job, redoLeft: () => ({ cap: 1, spent: 0, left: 1 }) };
  require.cache[credFile] = /** @type {any} */ ({ id: credFile, filename: credFile, loaded: true, exports: credStub, children: [], paths: [] });
  const hostFile = require.resolve(path.join(SRC, 'plugins', 'roadmap', 'codemap', 'host.js'));
  require.cache[hostFile] = /** @type {any} */ ({ id: hostFile, filename: hostFile, loaded: true, exports: { setLog() {}, mapFile() { return ''; }, watch() { return () => {}; } } });
  const board = require(path.join(SRC, 'plugins', 'roadmap', 'board.js'));
  const make = require(path.join(SRC, 'plugins', 'roadmap', 'main.js'));

  fs.mkdirSync(RM, { recursive: true });
  // The job was sent from this computer. The folder is there by now: the name of a project is its real path, and on GitHub the temporary folder is written with a short name.
  require(path.join(SRC, 'plugins', 'credits', 'origin.js')).accept(PROJ, root, job, 0);
  const dataDir = path.join(root, 'plugins-data', 'roadmap');
  fs.mkdirSync(dataDir, { recursive: true });
  const git = (...a) => cp.execFileSync('git', a, { cwd: PROJ, encoding: 'utf8', windowsHide: true });
  git('init', '-q');
  git('config', 'user.email', 'probe@example.invalid');
  git('config', 'user.name', 'probe');
  git('config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(PROJ, 'src.txt'), 'строка 1\n');
  fs.copyFileSync(path.join(SRC, 'plugins', 'roadmap', 'samples', 'passport.md'), path.join(RM, 'passport.md'));
  fs.writeFileSync(path.join(RM, 'f1.md'), '---\nid: f1\nstatus: идёт\n---\n# Фаза пробы\nЦель: проба.\nПризнаки готовности:\n- [ ] проба\n');
  fs.writeFileSync(path.join(RM, 'counter.json'), '{ "t": 9, "d": 0 }\n');
  const status0 = mode === 'graded' ? 'готово' : 'в работе';
  const extra0 = mode === 'graded' ? 'checked: выполнено 2026-11-17 10:10 — проверяющий: все критерии выполнены\n' : '';
  fs.writeFileSync(path.join(RM, `${CID}.md`), `---\nid: ${CID}\nphase: f1\nstatus: ${status0}\nkind: сделать\nagent: claude\n${extra0}created: 2026-11-17 10:00\n---\n# Карта ${CID}\nЧто сделать: МЕТКА-ДА проба t2059.\nЗачем: проба t2059.\nФайлы: \`src.txt\`.\nКак проверить: \`node check.js\` зелёный.\nЧто сделано: ${mode === 'graded' ? 'Сделано на кредитах, задание c1: итог.' : '—'}\nДоказательство: —\n`);
  git('add', '-A');
  git('commit', '-q', '-m', 'начало');
  // Git is started only in a folder the person has answered for.
  require(path.join(__dirname, '..', '..', '..', 'trusted.cjs')).trustFolders(process.env.KERMACH_DATA, PROJ);

  const key = fs.realpathSync.native(PROJ).toLowerCase();
  const tabs = new Map([['src', { sid: 'src', kind: 'claude', state: 'done', hidden: false, ownTitle: 'оркестратор' }]]);
  /** @type {any} */
  let settings = { runs: {} };
  const recIn = (v) => v && v.runs && v.runs[key] && v.runs[key][CID];
  let blockOn = mode === 'close';
  let refusals = 0;
  const writes = [];
  /** @param {string} tag */
  const ctxFor = (tag) => {
    let stateCb = (/** @type {any} */ _x) => {};
    const c = {
      project: { path: PROJ },
      dataDir,
      log: (m) => logs.push(`${ms()} [${tag}] ${m}`),
      send: () => true,
      notify: (n) => logs.push(`${ms()} [${tag}] [notify] ${JSON.stringify(n).slice(0, 300)}`),
      settings: {
        get: () => settings,
        set: (v) => {
          if (blockOn && recIn(v) && !recIn(settings)) {
            refusals++;
            const r = { ...settings }; Object.defineProperty(r, 'refused', { value: `проба: состояние ${JSON.stringify(v).length} знаков, предел меньше`, enumerable: false }); return r;
          }
          settings = v; return v;
        },
      },
      terminals: async () => ({ tabs: [...tabs.values()] }),
      onState: (cb) => { stateCb = cb; return () => {}; },
      openTab: async () => ({ error: 'проба' }),
      agents: () => [{ id: 'claude', title: 'Claude', prompt: true }],
      writeTab: async (sid, text) => { writes.push({ sid, text: String(text), at: ms() }); return {}; },
      readTab: async () => ({ text: '' }),
    };
    return { c, tick: () => stateCb({}) };
  };
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const statusNow = () => { try { return board.oneCard(PROJ, CID).status; } catch { return ''; } };
  const checkedNow = () => { try { return String((board.oneCard(PROJ, CID).extra || {}).checked || ''); } catch { return ''; } };
  const calls = () => { try { return fs.readdirSync(CALLS).length; } catch { return 0; } };
  const laterFiles = () => { try { return fs.readdirSync(path.join(dataDir, 'cred-run-later')); } catch { return []; } };
  const graded = [];
  (async () => {
    const out = { mode, logs, writes };
    // Window 1.
    const w1 = ctxFor('окно1');
    const p1 = make(w1.c);
    const end1 = Date.now() + 4000;
    while (Date.now() < end1) { w1.tick(); await sleep(300); }
    out.w1 = { status: statusNow(), refusals, rec: !!recIn(settings), calls: calls(), later: laterFiles() };
    p1.stop('проба: окно закрыто');
    await sleep(300);
    // Window 2: there is no refusal any more.
    blockOn = false;
    const w2 = ctxFor('окно2');
    const p2 = make(w2.c);
    const end2 = Date.now() + 16000;
    while (Date.now() < end2) { w2.tick(); const r = recIn(settings); if (r && r.grade) graded.push(r.grade.st); await sleep(300); }
    out.w2 = { status: statusNow(), checked: checkedNow(), calls: calls(), later: laterFiles(), graded: [...new Set(graded)], refusals };
    try { p2.stop('проба: конец'); } catch (e) { out.stopErr = String(e); }
    fs.writeFileSync(outFile, JSON.stringify(out));
    process.exit(0);
  })();
  return;
}

(async () => {
  const outName = path.resolve(process.argv[2] || path.join(__dirname, 'credclose-result.txt'));
  const out = [`t2059 credclose — ${new Date().toISOString()}; src: ${SRC}`];
  let bad = 0;
  const ok = (c, msg) => { if (!c) bad++; out.push(`${c ? 'да ' : 'НЕТ'}  ${msg}`); };
  for (const mode of CASES) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `t2059-${mode}-`));
    const ch = cp.spawn(process.execPath, [__filename, 'child', root, mode], { env: { ...process.env, T2059_SRC: SRC }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    ch.stderr.on('data', (d) => { err += d; });
    const code = await new Promise((done) => {
      const kill = setTimeout(() => { try { cp.execFileSync('taskkill', ['/T', '/F', '/PID', String(ch.pid)], { stdio: 'ignore' }); } catch {} }, 60000);
      ch.on('exit', (c) => { clearTimeout(kill); done(c); });
    });
    let j = null;
    try { j = JSON.parse(fs.readFileSync(path.join(root, 'child-out.json'), 'utf8')); } catch {}
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
    out.push(`— ${mode}`);
    if (!j || j.error) { ok(false, `процесс пробы не дал итога: код ${code}, ${j ? j.error : err.slice(0, 800)}`); continue; }
    fs.writeFileSync(path.join(path.dirname(outName), `log-${mode}-${path.basename(outName, '.txt')}.txt`), [`журнал плагина (${j.logs.length}):`, ...j.logs, `stderr: ${err.trim() || 'пусто'}`].join('\n') + '\n');
    const errs = j.logs.filter((l) => /TypeError|ReferenceError|is not a function|is not defined|Cannot read/.test(l));
    ok(!errs.length, `сбоев кода в журнале нет${errs.length ? `: ${errs.join(' | ')}` : ''}`);
    if (mode === 'close') {
      out.push(`     окно 1: статус «${j.w1.status}», отказов ${j.w1.refusals}, запись запуска ${j.w1.rec ? 'есть' : 'нет'}, проверяющий ${j.w1.calls}, файлы повторов: ${j.w1.later.join(', ') || 'нет'}`);
      ok(j.w1.status === 'готово' && j.w1.refusals >= 1 && !j.w1.rec && j.w1.calls === 0, 'окно 1: карта «готово», запись запуска отклонена, проверяющий не звался');
      ok(j.w1.later.length === 1, `окно 1: повтор записи лежит на диске (${j.w1.later.join(', ') || 'файла нет'})`);
      out.push(`     окно 2: статус «${j.w2.status}», checked «${j.w2.checked.slice(0, 80)}», проверяющий ${j.w2.calls}, итоги в записи: ${j.w2.graded.join(', ') || 'нет'}, файлы повторов: ${j.w2.later.join(', ') || 'нет'}`);
      const wrote = j.logs.filter((l) => /\[окно2\].*t5: .*запись запуска записана с \d+-й попытки/.test(l));
      ok(wrote.length === 1, `окно 2 само записало запуск: ${wrote.map((l) => l.slice(0, 160)).join(' | ') || 'строки нет'}`);
      ok(j.w2.calls === 1, `проверяющий позван один раз (${j.w2.calls})`);
      ok(/^выполнено/.test(j.w2.checked), `в карте checked «выполнено…» («${j.w2.checked.slice(0, 60)}»)`);
      ok(j.w2.later.length === 0, `файл повторов после записи удалён (${j.w2.later.join(', ') || 'нет'})`);
    } else {
      out.push(`     окно 2: статус «${j.w2.status}», проверяющий ${j.w2.calls}, файлы повторов: ${j.w2.later.join(', ') || 'нет'}`);
      ok(j.w1.calls === 0 && j.w2.calls === 0, `карта уже проверена, запись забыта законно — проверяющий не звался ни в одном окне (${j.w1.calls}, ${j.w2.calls})`);
      ok(j.w2.status === 'готово', `карта осталась «готово» (${j.w2.status})`);
      ok(j.w2.later.length === 0, 'файла повторов нет');
    }
  }
  out.push(`ИТОГ: ${bad ? `НЕТ — не прошло: ${bad}` : 'да'}`);
  fs.writeFileSync(outName, out.join('\n') + '\n');
  console.log(out.join('\n'));
  process.exit(bad ? 1 : 0);
})();
