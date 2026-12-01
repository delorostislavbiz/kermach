// Поддельная программа для проверки t85/t86: ставит заголовок терминала по командам со стандартного ввода.
// «title <текст>» — один заголовок; «burst» — 40 смен темы за 2 с (кадр раз в 50 мс, значки ◐◑), в конце «✳ финал».
const title = (t) => process.stdout.write(`\x1b]0;${t}\x07`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.stdout.write('fake-title готов\r\n');
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (d) => {
  buf += d;
  const parts = buf.split(/\r\n|\r|\n/);
  buf = parts.pop();
  for (const line of parts) {
    if (line.startsWith('title ')) title(line.slice(6));
    else if (line === 'burst') {
      for (let i = 1; i <= 40; i++) { title(`${i % 2 ? '◐' : '◑'} тема ${i}`); await sleep(50); }
      title('✳ финал');
      process.stdout.write('burst готов\r\n');
    }
  }
});
setInterval(() => {}, 60000);
