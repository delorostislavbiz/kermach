// t2152: поле ввода Claude узнаётся по «❯» и по «>» — правила из самого src на записанных экранах настоящего Claude 2.1.332
// (screens — «❯», с TERM; screens-gt — «>», без TERM; снял capture.js) и на собранных случаях. Запуск: node unit.js → unit-result.txt
const fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..', '..', '..');
const SRC = process.env.T2152_SRC || R;
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const must = (m, what) => { if (!m) throw new Error(`не нашёл в src: ${what}`); return m; };
// [kermach-next] the legacy daemon is the frozen copy in test/fixtures (docs/adr/0005).
const d = read(process.env.T2152_SRC ? 'daemon/daemon.js' : 'test/fixtures/legacy-daemon/daemon/daemon.js');
const method = (n) => new Function(must(new RegExp(`\\n  ${n}\\(\\) \\{\\n([\\s\\S]*?)\\n  \\}\\n`).exec(d), n)[1]);
const boxF = method('inputBox'), whyF = method('boxWhy');
const t = read('main/terminals.js');
const one = (re) => must(re.exec(t), re)[0];
const T = new Function(`${one(/^const SEARCH_ROW = .*$/m)}\n${one(/^function searchOpen\(plain\) \{[\s\S]*?\n\}/m)}\n${one(/^const MARK_ROW = .*$/m)}\n${one(/^function pickOpen\(plain\) \{[\s\S]*?\n\}/m)}\nreturn { searchOpen, pickOpen };`)();
const m = read('plugins/roadmap/main.js');
const a = m.indexOf('const typedOf = '), z = m.indexOf('/** Как часто смотреть, не появилась ли .kermach');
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
// Набранный текст inputBox не отличает — это ловит draft демона, поэтому box у «typed» true, как и было до t2152.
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
  // Цветная копия xterm склеивает ряд поля с чертой (помеченный перенос ряда) — claudeFieldOf отдаёт null и со знаком «❯» (заметка на доске), это не про знак.
  '8-empty-again': { box: true, field: null },
};
for (const [dir, g] of [['screens', '❯'], ['screens-gt', '>']]) {
  for (const [n, w] of Object.entries(W)) {
    const txt = fs.readFileSync(path.join(__dirname, dir, `${n}.txt`), 'utf8');
    if (n === '1-empty') eq(`${dir}: знак поля`, (/^[❯>]/m.exec(txt) || [''])[0], g);
    all(`${dir}/${n}`, txt, fs.readFileSync(path.join(__dirname, dir, `${n}.ansi.txt`), 'utf8'), w);
  }
}
// Прежняя версия, знак «❯»: копии записей t2048 (real), t2030 (набранный текст) и t2039 (/add-dir).
const scr = (f) => { const x = fs.readFileSync(path.join(__dirname, 'screens-old', f), 'utf8'); const k = x.indexOf('--- буфер терминала'); return k < 0 ? x : x.slice(x.indexOf('\n', k) + 1); };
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
  const txt = scr(`${n}.txt`), c = path.join(__dirname, 'screens-old', `${n}.ansi.txt`);
  out.push(`     прежняя версия/${n}: ${(/v2\.1\.\d+/.exec(txt) || ['версии на экране нет'])[0]}`);
  eq(`прежняя версия/${n}: «❯» на экране есть, «>» в начале ряда нет`, [/^\s*❯/m.test(txt), /^>(\s|$)/m.test(txt)], [true, false]);
  all(`прежняя версия/${n}`, txt, fs.existsSync(c) ? scr(`${n}.ansi.txt`) : null, w);
}
// Настоящий экран пробы t1491-poll, 2.1.332, знак «>»: поле и выше в разговоре свои сообщения «> …».
const poll = fs.readFileSync(path.join(__dirname, 'rules-t2150.txt'), 'utf8').split('\n').filter((x) => x.startsWith('| ')).map((x) => x.slice(2).trimEnd());
eq('запись t2150 inputBox', boxF.call(self(poll)), true);
// Собранные случаи (синтетика).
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
