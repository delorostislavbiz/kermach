// Вывод 6000 строк с цветом (как длинный ответ агента), затем метка и ожидание: вкладку закрывает проба командой kill.
const N = Number(process.argv[2]) || 6000;
let s = '';
for (let i = 1; i <= N; i++) {
  s += `\x1b[3${i % 7 + 1}mстрока ${i}\x1b[0m ` + 'abcdefghij'.repeat(9) + '\r\n';
  if (s.length > 64 * 1024) { process.stdout.write(s); s = ''; }
}
process.stdout.write(s + 'ГЕН-ГОТОВО\r\n');
// --exit: программа выходит сама после вывода (вкладка, где агент закончил), без kill от демона.
// --exit-now: выйти сразу, как только вывод отдан (хвост вывода не должен потеряться при exit).
if (process.argv.includes('--exit-now')) process.exit(0);
else if (process.argv.includes('--exit')) setTimeout(() => process.exit(0), 300);
else setInterval(() => {}, 1 << 30);
