// t2152: the Claude input box is recognised by the "❯" and by ">" marks - the rules come from src itself, run over recorded screens of the real Claude 2.1.332
// (screens has "❯", with TERM; screens-gt has ">", without TERM; captured by capture.js) and over constructed cases. Run: node unit.js → unit-result.txt
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..', '..', '..');
const FIX = path.join(R, 'test', 'fixtures', 'claude-screens');
const SRC = process.env.T2152_SRC || R;
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const must = (m, what) => { if (!m) throw new Error(`не нашёл в src: ${what}`); return m; };
// [kermach-next] the legacy daemon is the frozen copy in test/fixtures (docs/adr/0005).
const d = read(process.env.T2152_SRC ? 'daemon/daemon.js' : 'test/fixtures/legacy-daemon/daemon/daemon.js');
const method = (n) => new Function(must(new RegExp(`\\n  ${n}\\(\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(d), n)[1]);
const boxF = method('inputBox'), whyF = method('boxWhy');
// Migration 04 S8: the source is TypeScript (main/terminals/agent-task.ts); the rules are taken from its build, plain JavaScript.
const t = read(process.env.T2152_SRC ? 'main/terminals.js' : 'dist/main/terminals/agent-task.js');
const one = (re) => must(re.exec(t), re)[0];
const T = new Function(`${one(/^const SEARCH_ROW = .*$/m)}\n${one(/^function searchOpen\(plain\) \{[\s\S]*?\n\}/m)}\n${one(/^const MARK_ROW = .*$/m)}\n${one(/^function pickOpen\(plain\) \{[\s\S]*?\n\}/m)}\nreturn { searchOpen, pickOpen };`)();
const m = read('plugins/roadmap/main.js');
const a = m.indexOf('const typedOf = '), z = m.indexOf('const MAP_WAIT_MS = ');
must(a > 0 && z > a, 'кусок roadmap/main.js');
const F = new Function(`${m.slice(a, z)}; return { claudeFieldOf };`)();
const self = (rows) => ({ term: { buffer: { active: { length: rows.length, getLine: (k) => ({ translateToString: () => rows[k] }) } } } });
const out = [];
let bad = 0;
const eq = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; out.push(`${ok ? 'да ' : 'НЕТ'}  ${what}: ${JSON.stringify(got)}${ok ? '' : `, ждали ${JSON.stringify(want)}`}`); };
const all = (name, txt, ansi, w) => {
  const rows = txt.split('\n');
  eq(`${name} inputBox`, boxF.call(self(rows)), w.box);
  if ('why' in w) eq(`${name} boxWhy`, whyF.call(self(rows)), w.why);
  eq(`${name} searchOpen`, T.searchOpen(txt), !!w.search);
  if ('pick' in w) eq(`${name} pickOpen`, T.pickOpen(txt), w.pick);
  const f = F.claudeFieldOf(ansi === null ? txt : ansi);
  if ('field' in w) eq(`${name} claudeFieldOf`, f && f.text, w.field);
  else eq(`${name} claudeFieldOf: поле с текстом`, !!f && f.text.length > 0, true);
};
// inputBox does not tell typed text apart - the daemon's draft catches that, so box is true for "typed", as it was before t2152.
const W = {
  '1-empty': { box: true, field: '' },
  '2-typed': { box: true, field: 'приветпроба' },
  '2b-cleared': { box: true, field: '' },
  '3-search': { box: false, why: 'search', search: true, field: null },
  '3b-search-none': { box: false, why: 'search', search: true, field: null },
  '3c-closed': { box: true, field: '' },
  '4-model': { box: false, why: 'menu', pick: true, field: null },
  '5-rewind': { box: false, why: 'menu', field: null },
  '6-adddir': { box: false, why: 'menu', field: null },
  '7-history': { box: false, why: 'history', field: null },
  // The coloured xterm copy joins the box row with the rule (a marked row wrap) - claudeFieldOf returns null even with the "❯" mark (a note on the board); this is not about the mark.
  '8-empty-again': { box: true, field: null },
};
for (const [dir, g] of [['screens', '❯'], ['screens-gt', '>']]) {
  for (const [n, w] of Object.entries(W)) {
    const txt = fs.readFileSync(path.join(FIX, dir, `${n}.txt`), 'utf8');
    if (n === '1-empty') eq(`${dir}: знак поля`, (/^[❯>]/m.exec(txt) || [''])[0], g);
    all(`${dir}/${n}`, txt, fs.readFileSync(path.join(FIX, dir, `${n}.ansi.txt`), 'utf8'), w);
  }
}
// The previous version, the "❯" mark: copies of the records of t2048 (real), t2030 (typed text) and t2039 (/add-dir).
const scr = (f) => { const x = fs.readFileSync(path.join(FIX, 'screens-old', f), 'utf8'); const k = x.indexOf('--- буфер терминала'); return k < 0 ? x : x.slice(x.indexOf('\n', k) + 1); };
const O = {
  '1-empty-after': { box: true, field: '' },
  '2-history-start': { box: false, why: 'history', field: null },
  '3-search-start': { box: false, why: 'search', search: true, field: null },
  '3b-search-match-start': { box: false, why: 'search', search: true, field: null },
  '4-search-closed-start': { box: false, why: 'search', search: true, field: null },
  '5-model-start': { box: false, why: 'menu', pick: true, field: null },
  '6-rewind-start': { box: false, why: 'menu', pick: true, field: null },
  '3a-typed-start': { box: true },
  '4d-adddir-start': { box: false, why: 'menu', field: null },
};
for (const [n, w] of Object.entries(O)) {
  const txt = scr(`${n}.txt`), c = path.join(FIX, 'screens-old', `${n}.ansi.txt`);
  out.push(`     прежняя версия/${n}: ${(/v2\.1\.\d+/.exec(txt) || ['версии на экране нет'])[0]}`);
  eq(`прежняя версия/${n}: «❯» на экране есть, «>» в начале ряда нет`, [/^\s*❯/m.test(txt), /^>(\s|$)/m.test(txt)], [true, false]);
  all(`прежняя версия/${n}`, txt, fs.existsSync(c) ? scr(`${n}.ansi.txt`) : null, w);
}
// A real screen of probe t1491-poll, 2.1.332, the ">" mark: the box, and above it in the conversation its own messages "> …".
const poll = fs.readFileSync(path.join(FIX, 'rules-t2150.txt'), 'utf8').split('\n').filter((x) => x.startsWith('| ')).map((x) => x.slice(2).trimEnd());
eq('запись t2150 inputBox', boxF.call(self(poll)), true);
// Constructed cases (synthetic).
const L = '─'.repeat(40), H = `─── History 1/1 ${'─'.repeat(30)}`;
for (const g of ['❯', '>']) {
  const S = {
    'цитата в ответе, поля нет': [['● Ответ:', '  > цитата', '  ещё текст'], { box: false, why: 'none', field: null }],
    'цитата между чертами в ответе, поля нет': [['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '  текст'], { box: false, field: null }],
    'цитата между чертами, ниже «History»': [['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, '', H, `${g} /model`, L, '  hint'], { box: false, field: null }],
    'цитата между чертами, ниже поиск': [['● Ответ:', `  ${L}`, `  ${g} цитата`, `  ${L}`, L, `${g} `, L, '  search prompts: '], { box: false, search: true, field: null }],
    'цитата в ответе, ниже пустое поле': [['● Ответ:', '  > цитата', L, `${g} `, L, '  hint'], { box: true, field: '' }],
    'меню с номерами': [['Do you want to proceed?', ` ${g} 1. Yes`, '   2. No', ' Esc to cancel'], { box: false, why: 'menu', field: null }],
    'меню с номерами между чертами': [[L, `${g} 1. Yes`, L, '  hint'], { box: false, field: null }],
    'строка shell': [['PS D:\\x> dir', `${g} `, `${g} npm run build`], { box: false, why: 'none', field: null }],
    'вывод diff': [['> строка из diff', '---', '> ещё', '$ '], { box: false, why: 'none', field: null }],
    'shell: «search prompts» в выводе': [['> npm test', 'search prompts: 5'], { box: false, field: null }],
  };
  for (const [n, [rows, w]] of Object.entries(S)) all(`«${g}» ${n}`, rows.join('\n'), null, w);
}
out.push('', bad ? `ИТОГ: НЕТ — не прошло ${bad}` : `ИТОГ: всё прошло (${out.filter((x) => x.startsWith('да')).length})`);
fs.writeFileSync(path.join(__dirname, process.env.T2152_SRC ? 'unit-result-old.txt' : 'unit-result.txt'), `${out.join('\n')}\n`);
console.log(out.join('\n'));
process.exit(bad ? 1 : 0);
