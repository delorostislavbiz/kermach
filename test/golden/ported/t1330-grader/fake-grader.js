// A stand-in for claude -p in probe t1330: reads the task from stdin, writes it and the arguments to calls\N.txt, the verdict depends on the mark in the "what to do" section.
// The YES mark → done, the NO mark → needs more work, the CRITERIA mark → the criteria do not fit, the FAILURE mark → exit code 1 without an answer.
const fs = require('fs');
const path = require('path');
const dir = process.env.T1330_CALLS;
let text = '';
process.stdin.on('data', (b) => { text += b; });
process.stdin.on('end', () => {
  fs.mkdirSync(dir, { recursive: true });
  const n = fs.readdirSync(dir).length + 1;
  fs.writeFileSync(path.join(dir, `${n}.txt`), `ARGS ${JSON.stringify(process.argv.slice(2))}\nCWD ${process.cwd()}\n${text}`);
  const what = (/## Что сделать \(из карты\)\n([\s\S]*?)\n## /.exec(text) || [])[1] || '';
  if (what.includes('МЕТКА-СБОЙ')) { process.stderr.write('сбой подмены'); process.exit(1); }
  const verdict = what.includes('МЕТКА-ДА') ? 'выполнено' : what.includes('МЕТКА-КРИТ') ? 'критерии не подходят' : 'нужна доработка';
  const ok = verdict === 'выполнено';
  const v = { verdict, items: [{ criterion: 'первый критерий', ok: true, proof: 'src.txt:2' }, { criterion: 'второй критерий', ok, proof: ok ? 'probe-result.txt:1' : 'не нашёл пробы' }], remarks: ok ? '' : 'нет пробы для второго критерия' };
  process.stdout.write(JSON.stringify([{ type: 'system' }, { type: 'result', subtype: 'success', is_error: false, result: `Итог:\n${JSON.stringify(v)}`, total_cost_usd: 0.01 }]));
});
