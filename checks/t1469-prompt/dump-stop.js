// Хук Stop пробы t1469: тело события с stdin — в файл из аргумента.
let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => { require('fs').writeFileSync(process.argv[2], s); });
