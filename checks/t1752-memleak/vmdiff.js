// t1752, круг 2: разница двух карт частной памяти (vmdump.ps1). node vmdiff.js a.json b.json
// Блоки сгруппированы по базе резервирования; «стек» — в блоке есть страница-сторож (PAGE_GUARD), так выглядят стеки потоков.
const fs = require('fs');
const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const a = load(process.argv[2]), b = load(process.argv[3]);
const MB = (x) => (x / 1048576).toFixed(2);
const ma = new Map(a.regions.map((r) => [r[0], r]));
const rows = [];
for (const r of b.regions) {
  const old = ma.get(r[0]);
  const d = r[1] - (old ? old[1] : 0);
  if (d) rows.push({ base: r[0], d, now: r[1], isNew: !old, guard: r[3] });
}
for (const r of a.regions) if (!b.regions.some((x) => x[0] === r[0])) rows.push({ base: r[0], d: -r[1], now: 0, isNew: false, gone: true, guard: r[3] });
const sum = (f) => rows.filter(f).reduce((s, r) => s + r.d, 0);
console.log(`частная (Get-Process): ${MB(a.priv)} → ${MB(b.priv)} МБ, разница ${MB(b.priv - a.priv)}`);
console.log(`частные блоки, сумма разницы: ${MB(sum(() => true))} МБ; новые блоки ${MB(sum((r) => r.isNew))}, выросшие старые ${MB(sum((r) => !r.isNew && !r.gone && r.d > 0))}, ушедшие ${MB(sum((r) => r.gone))}`);
console.log(`новые блоки со сторожем (стеки потоков): ${rows.filter((r) => r.isNew && r.guard).length} шт, ${MB(sum((r) => r.isNew && r.guard))} МБ`);
console.log(`потоки: ${a.threads.length} → ${b.threads.length}`);
// По размеру резервирования: 1 МБ, 2 МБ и т.п. — подсказка, чей это распределитель.
const buckets = new Map();
for (const r of rows.filter((x) => x.isNew)) { const k = r.now >= 1048576 ? `${Math.round(r.now / 1048576)} МБ` : `${Math.round(r.now / 1024)} КБ`; const v = buckets.get(k) || [0, 0]; v[0]++; v[1] += r.d; buckets.set(k, v); }
console.log('новые блоки по размеру занятого:');
for (const [k, v] of [...buckets].sort((x, y) => y[1][1] - x[1][1]).slice(0, 12)) console.log(`  ${k.padStart(7)}: ${String(v[0]).padStart(4)} шт, ${MB(v[1])} МБ`);
console.log('крупнейшие изменения:');
for (const r of rows.sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 15)) console.log(`  0x${r.base.toString(16).padStart(12, '0')} ${MB(r.d).padStart(7)} МБ (сейчас ${MB(r.now)})${r.isNew ? ' новый' : ''}${r.gone ? ' ушёл' : ''}${r.guard ? ' стек' : ''}`);
