// t2059 (d865): the real keepCursor, keepCursorNow, keepBottom, rowCells from the legacy daemon (test/fixtures/legacy-daemon; cut out of the file, as in t1181-resize/replay.js)
// on @xterm/headless. A failure inside keepCursorNow - before the size change (to() throws) and after it (resize throws) - does not freeze the screen copy:
// the next write is processed, its callback is called; the size changes exactly once.
// Variables: T2059_SRC is the src folder, T2059_OUT is the result file (by default cursor-result.txt nearby).
'use strict';
const fs = require('fs'), path = require('path');
const src = path.resolve(process.cwd(), process.env.T2059_SRC || path.join(__dirname, '../../../..'));
const outFile = path.resolve(__dirname, process.env.T2059_OUT || 'cursor-result.txt');
const { Terminal } = require(path.join(__dirname, '../../../../node_modules/@xterm/headless'));
const lines = [];
const say = (s) => { lines.push(s); console.log(s); };
let bad = 0;
const ok = (cond, what) => { if (!cond) bad++; say(`${cond ? 'да ' : 'НЕТ'}  ${what}`); };
const caught = [];
process.on('uncaughtException', (e) => { caught.push(e && e.message || String(e)); });
// [kermach-next] the legacy daemon is the frozen copy in test/fixtures (docs/adr/0005).
const file = process.env.T2059_SRC ? path.join(src, 'daemon', 'daemon.js') : path.join(src, 'test', 'fixtures', 'legacy-daemon', 'daemon', 'daemon.js');
const text = fs.readFileSync(file, 'utf8');
const pick = (name) => { const a = text.indexOf(`function ${name}(`); return text.slice(a, text.indexOf('\n}\n', a) + 2); };
const logged = [];
const fns = new Function('log', ['rowCells', 'keepCursor', 'keepCursorNow', 'keepBottom'].map(pick).join('\n') + '\nreturn { keepCursor };')((m) => logged.push(m));
say(`код: ${file}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const row = (t, y) => t.buffer.active.getLine(y).translateToString(true);

(async () => {
  const cases = [
    ['сбой до смены размера (to() бросает)', (t, resize) => fns.keepCursor(t, resize, () => { throw new Error('проба: сбой до resize'); }), 'before'],
    ['сбой после смены размера (resize бросает)', (t, resize) => fns.keepCursor(t, () => { resize(); throw new Error('проба: сбой после resize'); }, () => ({ cols: 50, rows: 10 })), 'after'],
  ];
  if (process.platform !== 'win32') say('не Windows: to() не зовётся, первый случай проверяет только обычный путь');
  for (const [name, run] of cases) {
    const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
    t.write('строка до');
    await sleep(50);
    let resizes = 0;
    run(t, () => { resizes++; t.resize(50, 10); });
    await sleep(100);
    let done = false;
    t.write('\r\nпосле сбоя', () => { done = true; });
    await sleep(300);
    t.write('\r\nещё строка');
    await sleep(200);
    ok(done, `${name}: колбэк следующей записи вызван`);
    ok(row(t, 1) === 'после сбоя' && row(t, 2) === 'ещё строка', `${name}: вывод разбирается дальше — ряды «${row(t, 0)}» «${row(t, 1)}» «${row(t, 2)}»`);
    ok(resizes === 1 && t.cols === 50, `${name}: размер сменён ровно один раз (вызовов ${resizes}, ширина ${t.cols})`);
    t.dispose();
  }
  ok(logged.length === 2, `строк в журнал демона о сбое: ${logged.length} (${logged.map((m) => `«${m}»`).join(' ')})`);
  // The normal path without a failure - as before.
  const t = new Terminal({ cols: 40, rows: 10, allowProposedApi: true });
  t.write('обычно');
  await sleep(50);
  let n = 0;
  fns.keepCursor(t, () => { n++; t.resize(60, 10); }, () => ({ cols: 60, rows: 10 }));
  await sleep(100);
  ok(n === 1 && t.cols === 60, `без сбоя размер сменён один раз (вызовов ${n}, ширина ${t.cols})`);
  t.dispose();
  say(`необработанных исключений: ${caught.length}${caught.length ? ` (${caught.join('; ')})` : ''}`);
  say(`ИТОГ: ${bad ? 'НЕТ' : 'да'}`);
  fs.writeFileSync(outFile, lines.join('\n') + '\n');
  process.exit(bad ? 1 : 0);
})().catch((e) => { say(`сбой пробы: ${e && e.stack || e}`); say('ИТОГ: НЕТ'); fs.writeFileSync(outFile, lines.join('\n') + '\n'); process.exit(1); });
