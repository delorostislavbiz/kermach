// Разбор снимка кучи V8 (t1752): сколько объектов каждого конструктора и кто держит Session и Terminal.
// node heap-stat.js <файл.heapsnapshot> [имя для цепочки удержания, по умолчанию Session]
const fs = require('fs');
const file = process.argv[2];
const want = process.argv[3] || 'Session';
const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
const m = snap.snapshot.meta;
const NF = m.node_fields.length, EF = m.edge_fields.length;
const nT = m.node_fields.indexOf('type'), nN = m.node_fields.indexOf('name'), nS = m.node_fields.indexOf('self_size'), nE = m.node_fields.indexOf('edge_count'), nId = m.node_fields.indexOf('id');
const eT = m.edge_fields.indexOf('type'), eN = m.edge_fields.indexOf('name_or_index'), eTo = m.edge_fields.indexOf('to_node');
const ntypes = m.node_types[0], etypes = m.edge_types[0];
const nodes = snap.nodes, edges = snap.edges, str = snap.strings;
const count = nodes.length / NF;
const firstEdge = new Uint32Array(count + 1);
for (let i = 0, e = 0; i < count; i++) { firstEdge[i] = e; e += nodes[i * NF + nE] * EF; }
firstEdge[count] = edges.length;
const name = (i) => str[nodes[i * NF + nN]];
const type = (i) => ntypes[nodes[i * NF + nT]];
const by = new Map();
for (let i = 0; i < count; i++) {
  if (type(i) !== 'object' && type(i) !== 'native') continue;
  const k = name(i);
  const v = by.get(k) || { n: 0, size: 0 };
  v.n++; v.size += nodes[i * NF + nS];
  by.set(k, v);
}
const top = [...by.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 25);
console.log(`узлов ${count}`);
for (const [k, v] of top) console.log(`${String(v.n).padStart(7)} ${(v.size / 1048576).toFixed(2).padStart(8)} МБ  ${k.slice(0, 80)}`);
for (const k of ['Session', 'Terminal', 'Terminal$1', 'CoreTerminal', 'BufferLine', 'SerializeAddon', 'WindowsTerminal', 'ConoutConnection', 'Worker', 'Socket', 'WindowsPtyAgent', 'Client', 'DaemonClient']) {
  const v = by.get(k); console.log(`  ${k}: ${v ? v.n : 0}`);
}
// Обратные рёбра и путь от корня до первых экземпляров want (BFS от корня, пропуская слабые рёбра).
const parent = new Int32Array(count).fill(-1), pedge = new Int32Array(count).fill(-1);
const q = [0]; parent[0] = 0;
for (let h = 0; h < q.length; h++) {
  const i = q[h];
  for (let e = firstEdge[i]; e < firstEdge[i + 1]; e += EF) {
    if (etypes[edges[e + eT]] === 'weak') continue;
    const to = edges[e + eTo] / NF;
    if (parent[to] !== -1) continue;
    parent[to] = i; pedge[to] = e; q.push(to);
  }
}
let shown = 0;
for (let i = 0; i < count && shown < 3; i++) {
  if (name(i) !== want || type(i) !== 'object') continue;
  if (parent[i] === -1) { console.log(`\n${want} #${nodes[i * NF + nId]}: недостижим (мусор)`); shown++; continue; }
  const chain = [];
  for (let j = i; j !== 0; j = parent[j]) {
    const e = pedge[j];
    const et = etypes[edges[e + eT]];
    const en = et === 'element' || et === 'hidden' ? `[${edges[e + eN]}]` : str[edges[e + eN]];
    chain.push(`${type(parent[j])}:${name(parent[j]).slice(0, 60)} --${et}:${String(en).slice(0, 40)}--> ${name(j).slice(0, 40)}`);
    if (chain.length > 40) break;
  }
  console.log(`\n${want} #${nodes[i * NF + nId]}, путь от корня (снизу вверх):`);
  console.log(chain.slice(0, 25).map((s) => '  ' + s).join('\n'));
  shown++;
}
