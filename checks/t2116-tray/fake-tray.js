// t2116: подменный Tray для держателя значка (KERMACH_TRAY_PROBE). Значок у часов не рисуется: меню и вызовы пишутся строками
// JSON в файл KERMACH_TRAY_PROBE_OUT — проба их читает.
const fs = require('fs');
const out = process.env.KERMACH_TRAY_PROBE_OUT;
const rec = (o) => { try { fs.appendFileSync(out, JSON.stringify({ pid: process.pid, ...o }) + '\n'); } catch {} };
class Tray {
  constructor() { rec({ ev: 'new' }); }
  setToolTip(t) { rec({ ev: 'tip', t }); }
  setContextMenu(m) { rec({ ev: 'menu', items: m.items.map((i) => ({ type: i.type, label: i.label, enabled: i.enabled })) }); }
  on() {}
  destroy() { rec({ ev: 'destroy' }); }
}
module.exports = { Tray, spawn: (file, args) => rec({ ev: 'spawn', args }) };
