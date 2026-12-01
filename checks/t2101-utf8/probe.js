// Проба t2101: кириллица, разрезанная посреди буквы на стыке кусков, не превращается в «�»:
// 1) прогон автоматизации (run.js runAutomation, подставной claude): ход.md, вывод.json, ответ.md, err.txt;
// 2) держатель копии .sh (run.js holdCopy): подставной PowerShell, его вывод в причине отказа;
// 3) обёртка кредитов (daemon/credits-tab.js --job, подставной claude): текст итога и причина выхода из stderr;
// 4) плагин «Кредиты» (credits/main.js): runCheck — вывод «Как проверить», readOut — вывод обёртки в задании.
// Запуск: node spikes\t2101-utf8\probe.js [файл итога] → probe-result.txt рядом.
process.on('uncaughtException', (e) => { finish([`ИСКЛЮЧЕНИЕ: ${e && e.stack || e}`]); });
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const { TEXT, pieces, midCuts, bads } = require('./text.js');

const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, process.env.T2101_SRC || 'src');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'probe-result.txt'));
const T = fs.mkdtempSync(path.join(os.tmpdir(), 't2101-'));
const FAKE = path.join(__dirname, 'fake-agent.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = [`Проба t2101, ${new Date().toISOString()}, код из ${path.relative(ROOT, SRC)}; границ посреди буквы в тексте ${midCuts(Buffer.from(TEXT))}`];
let bad = 0;
const ok = (cond, msg) => { lines.push(`${cond ? 'да ' : 'НЕТ'}  ${msg}`); if (!cond) bad++; };
const has = (s) => String(s).includes(TEXT.slice(0, 200)) && bads(s) === 0;
const rd = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
let done = false;
function finish(extra = []) {
  if (done) return;
  done = true;
  for (const l of extra) { lines.push(l); bad++; }
  lines.push(bad ? `ИТОГ: НЕТ — не прошло ${bad}` : 'ИТОГ: всё прошло');
  fs.writeFileSync(OUT, lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  try { fs.rmSync(T, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
}

// Держатель копии запускается через PowerShell -EncodedCommand: на время пробы 2 подменяем его ребёнком из PassThrough.
// spawn подменяется до загрузки run.js — он берёт spawn из child_process при загрузке.
let fakeHolder = false;
const realSpawn = cp.spawn;
cp.spawn = function (file, args, opt) {
  if (fakeHolder && Array.isArray(args) && args.includes('-EncodedCommand')) {
    const h = /** @type {any} */ (new EventEmitter());
    h.stdout = new PassThrough(); h.stderr = new PassThrough(); h.stdin = new PassThrough();
    h.exitCode = null; h.signalCode = null; h.pid = 0;
    (async () => {
      // Вывод держателя режется до 300 знаков — куски по 7 байт, чтобы стыки посреди буквы попали в эти 300.
      for (const [s, t] of [[h.stdout, `fail: ${TEXT.slice(0, 100)}\n`], [h.stderr, `ошибка: ${TEXT.slice(0, 100)}\n`]]) {
        const b = Buffer.from(t);
        for (let i = 0; i < b.length; i += 7) { s.write(b.subarray(i, i + 7)); await sleep(2); }
      }
      await sleep(100);
      h.exitCode = 4; h.emit('exit', 4);
    })();
    return h;
  }
  return realSpawn.apply(this, arguments);
};

async function automation() {
  process.env.KERMACH_CLAUDE = FAKE;
  process.env.T2101_MODE = 'ok';
  delete process.env.KERMACH_CODEX;
  const store = require(path.join(SRC, 'plugins', 'automations', 'store.js'));
  const run = require(path.join(SRC, 'plugins', 'automations', 'run.js'));
  const DATA = path.join(T, 'данные');
  const id = store.create(DATA, { cfg: { name: 'Проба t2101', model: 'haiku', budget: 0.1, repeat: { kind: 'daily', time: '09:00' } }, task: 'Напиши текст.' });
  await run.runAutomation({ dataDir: DATA, id, log: () => {} });
  const r = store.runs(DATA, id, 1)[0];
  const dir = path.join(store.runsOf(DATA, id), r.stamp);
  const live = rd(path.join(dir, run.LIVE_FILE));
  const json = rd(path.join(dir, 'вывод.json'));
  const md = rd(path.join(dir, 'ответ.md'));
  const err = rd(path.join(dir, 'err.txt'));
  ok(has(live), `автоматизация: ход.md (текст агента по ходу) без «�» — «�» ${bads(live)}, длина ${live.length}`);
  ok(has(json) && json.includes(TEXT), `автоматизация: вывод.json без «�» — «�» ${bads(json)}`);
  ok(has(md), `автоматизация: ответ.md без «�» — «�» ${bads(md)}, итог ${r.status}`);
  ok(has(err), `автоматизация: err.txt (stderr агента) без «�» — «�» ${bads(err)}`);
  return run;
}

async function holder(run) {
  if (typeof run.holdCopy !== 'function') { ok(false, 'держатель копии: holdCopy не выставлен из run.js'); return; }
  fakeHolder = true;
  const why = await new Promise((res) => run.holdCopy(path.join(T, 'x.sh'), Buffer.from('echo'), 't2101', (w) => res(w)));
  fakeHolder = false;
  ok(/кодом 4/.test(why) && /Съешь/.test(why) && bads(why) === 0, `держатель копии: причина отказа с его выводом без «�» — «�» ${bads(why)}: ${String(why).slice(0, 80)}…`);
}

async function creditsTab() {
  const data = path.join(T, 'кредиты');
  const work = path.join(T, 'work');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  const ak = require(path.join(SRC, 'main', 'api-key.js'));
  ak.init(data, () => {});
  await ak.save({ cmd: 'echo fake-key-t2101' });
  for (const mode of ['ok', 'err']) {
    const outFile = path.join(T, `job-${mode}.out.json`);
    const gate = path.join(T, `gate-${mode}.json`);
    fs.writeFileSync(gate, JSON.stringify({ allow: [], copy: work }));
    const jobFile = path.join(T, `job-${mode}.json`);
    fs.writeFileSync(jobFile, JSON.stringify({ id: 'c1', project: work, prompt: 'задание', system: 'система', allow: [], model: '', effort: '', out: outFile, gate }));
    const env = { ...process.env, KERMACH_CREDITS_CLAUDE: FAKE, T2101_MODE: mode };
    const c = realSpawn(process.execPath, [path.join(SRC, 'daemon', 'credits-tab.js'), '--data', data, '--session', require('crypto').randomUUID(), '--job', jobFile], { cwd: work, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    c.stdout.on('data', () => {}); c.stderr.on('data', () => {});
    const code = await new Promise((r) => { const t = setTimeout(() => { cp.spawnSync('taskkill', ['/T', '/F', '/PID', String(c.pid)]); r('по времени'); }, 60000); c.on('close', (x) => { clearTimeout(t); r(x); }); });
    let res = {};
    try { res = JSON.parse(rd(outFile)); } catch {}
    if (mode === 'ok') ok(res.text === TEXT, `кредиты, обёртка: текст итога claude (stdout разрезан посреди буквы) без «�» — «�» ${bads(res.text)}, совпал ${res.text === TEXT}, код ${code}`);
    else ok(/Съешь/.test(res.error || '') && bads(res.error) === 0, `кредиты, обёртка: причина выхода claude из stderr без «�» — «�» ${bads(res.error)}, код ${code}: ${String(res.error || '').slice(0, 60)}…`);
  }
}

async function creditsMain() {
  const cr = require(path.join(SRC, 'plugins', 'credits', 'main.js'));
  if (typeof cr.runCheck !== 'function') ok(false, 'кредиты, «Как проверить»: runCheck не выставлен из main.js');
  else {
    process.env.T2101_MODE = 'plain';
    const r = await cr.runCheck(`"${process.execPath}" "${FAKE}"`, T);
    ok(r.out.includes(`stdout: ${TEXT}`) && r.out.includes(`stderr: ${TEXT.slice(0, 200)}`) && bads(r.out) === 0, `кредиты, «Как проверить» (runCheck): вывод stdout и stderr без «�» — «�» ${bads(r.out)}`);
  }
  if (typeof cr.readOut !== 'function') { ok(false, 'кредиты, вывод обёртки в задании: readOut не выставлен из main.js'); return; }
  process.env.T2101_MODE = 'plain';
  const c = realSpawn(process.execPath, [FAKE], { env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let got = '';
  cr.readOut(c, (s) => { got += s; });
  await new Promise((r) => c.on('close', r));
  ok(got.includes(`stdout: ${TEXT}`) && got.includes(`stderr: ${TEXT.slice(0, 200)}`) && bads(got) === 0, `кредиты, вывод обёртки в задании (readOut, как feed в run): без «�» — «�» ${bads(got)}`);
}

(async () => {
  const step = async (name, fn, a) => { try { return await fn(a); } catch (e) { ok(false, `${name}: ${e && e.stack || e}`); } };
  const run = await step('автоматизация', automation);
  if (run) await step('держатель копии', holder, run);
  await step('кредиты, обёртка', creditsTab);
  await step('кредиты, main.js', creditsMain);
  finish();
})();
