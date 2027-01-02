// Reads a board of kermach.fig without opening OpenPencil, and compares it with the real window.
//
//   node docs/design/board.mjs                          the boards
//   node docs/design/board.mjs "Roadmap"                the sizes of its parts, and its pictures in the three themes
//   node docs/design/board.mjs "Roadmap" --probe        an expression to run in the window; it answers with a string
//   node docs/design/board.mjs "Roadmap" --compare f    what differs, and the size the window must have; f holds that string (from the same data)
//   node docs/design/board.mjs --css                    the colours and the sizes as CSS
//   node docs/design/board.mjs --sample folder          the made-up project that the board "Roadmap" shows, in a new folder
//   node docs/design/board.mjs --sample folder "Documents"   the same project with what that board of 1.6.0 shows: importance, documents, the goal
//
// A layer is named "Search field · .rsearch": what it is, and its selector. A line drawn by ::before is shown but not compared.
// A text with a name of its own is a word in a wider part: its left side and its middle count, not the width of the part.
// It needs the command line of OpenPencil. It is fetched with npx (one fixed version) or taken from OPENPENCIL (the path of openpencil.js).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIG = join(HERE, 'kermach.fig');
const OUT = /docs[\\/]design$/.test(HERE) ? join(HERE, '..', '..', '.sandbox', 'design') : join(HERE, 'pictures');
const CLI = '@open-pencil/cli@0.19.0';
const TEXT = 6; // a word is a little wider or narrower with another font: its free side may differ by this much

/** npx as a file of Node, so that no shell is needed (on Windows `npx` is a .cmd). */
const NPX = [['node_modules'], ['..', 'lib', 'node_modules']].map((p) => join(dirname(process.execPath), ...p, 'npm', 'bin', 'npx-cli.js')).find((p) => existsSync(p));
/** @param {string[]} args @param {string} [input] */
const pencil = (args, input) => {
  const own = process.env.OPENPENCIL; const all = own ? [own, ...args] : ['--yes', CLI, ...args];
  const how = { input, encoding: /** @type {const} */ ('utf8'), maxBuffer: 1 << 26 };
  const r = own ? spawnSync(process.execPath, all, how) : NPX ? spawnSync(process.execPath, [NPX, ...all], how)
    : spawnSync(['npx', ...all].map((a) => (/^[\w@./:-]+$/.test(a) ? a : `"${a}"`)).join(' '), { ...how, shell: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || String(r.error)).trim());
  return r.stdout;
};
/** Runs a script in the drawing. @param {string} code */
const ask = (code) => {
  const out = pencil(['eval', FIG, '--stdin'], code).trim();
  return JSON.parse(JSON.parse(out.slice(out.indexOf('"'))));
};

const LIST = `const o = [];
for (const p of figma.root.children) { await figma.setCurrentPageAsync(p); for (const b of p.children) if (b.type === 'COMPONENT') o.push([p.name, b.name, b.width, b.height]); }
return JSON.stringify(o);`;

/** @param {string} name */
const READ = (name) => `const names = {}; const named = async (p) => { const id = p?.boundVariables?.color?.id; if (!id) return ''; return (names[id] ??= (await figma.variables.getVariableByIdAsync(id))?.name ?? ''); };
const word = (t) => / · .*[.#[]/.test(t.name);
const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
for (const p of figma.root.children) { await figma.setCurrentPageAsync(p); const b = p.children.find((x) => x.type === 'COMPONENT' && x.name === ${JSON.stringify(name)}); if (!b) continue;
  const B = b.absoluteBoundingBox; const themes = p.children.filter((x) => x.type === 'INSTANCE' && x.name.startsWith(b.name + ' · ')).map((x) => [x.id, x.name]); const o = [];
  const walk = async (n, up) => { if (n.visible === false) return; const r = n.absoluteBoundingBox; const at = n.name.lastIndexOf(' · '); let me = up;
    if (at > 0 && n !== b && (n.type !== 'TEXT' || word(n))) { const own = n.type === 'TEXT' ? n : (n.children ?? []).find((c) => c.type === 'TEXT' && !word(c)); const t = own ?? null; me = o.length; const fill = (n.fills ?? []).find((f) => f.visible !== false && f.type === 'SOLID'); const line = (n.strokes ?? [])[0];
      o.push({ up, word: n.type === 'TEXT', what: n.name.slice(0, at), sel: n.name.slice(at + 3), x: r.x - B.x, y: r.y - B.y, w: r.width, h: r.height, last: Math.abs(r.y + r.height - B.y - B.height) < 2,
        pad: n.layoutMode && n.layoutMode !== 'NONE' ? [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft] : null, gap: (n.children ?? []).length > 1 && n.layoutMode && n.layoutMode !== 'NONE' ? n.itemSpacing : 0,
        corner: typeof n.cornerRadius === 'number' ? n.cornerRadius : 0, fill: fill ? (await named(fill)) || hex(fill.color) : '', line: line ? (await named(line)) || hex(line.color) : '',
        text: t ? { size: t.fontSize, weight: t.fontWeight, color: (await named(t.fills[0])) || hex(t.fills[0].color), value: hex(t.fills[0].color) } : null }); }
    for (const c of n.children ?? []) await walk(c, me); };
  await walk(b, -1); return JSON.stringify({ id: b.id, page: p.name, w: B.width, h: B.height, themes, parts: o }); }
return JSON.stringify(null);`;

const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;
/** @param {any} p */
const depth = (p, all = /** @type {any[]} */ ([])) => { let d = 0; for (let u = p.up; u >= 0; u = all[u].up) d++; return d; };

/** Runs in the window: finds each part inside the part that holds it and measures it; of a word (1) the letters, not the part around them. @param {[number, string, number][]} tree */
const probe = (tree) => {
  const used = new Set(); const found = []; let base = null;
  const seen = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.width > 0.5 && getComputedStyle(e).visibility !== 'hidden'; };
  const letters = (/** @type {Element} */ e) => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return r.width > 0.5 ? r : e.getBoundingClientRect(); };
  const out = tree.map(([up, sel, word]) => {
    const plain = !/[.#[]/.test(sel); const home = up >= 0 ? found[up] : null;
    const take = (/** @type {ParentNode | null} */ root, /** @type {string} */ q) => (root ? [...root.querySelectorAll(q)].find((e) => !used.has(e) && seen(e)) : undefined);
    // a bare tag is looked for only right inside its part; an id anywhere, because the tabs of the panel stand outside it
    const e = sel.includes('::') ? undefined : plain ? take(home, `:scope > ${sel}`) : (take(home, sel) ?? (up < 0 || sel.startsWith('#') ? take(document, sel) : undefined));
    found.push(e ?? null); if (!e) return plain || sel.includes('::') || (up >= 0 && !home) ? null : 0;
    used.add(e); const r = word ? letters(e) : e.getBoundingClientRect(); base ??= r; const s = getComputedStyle(e); const hint = /** @type {any} */ (e).placeholder && !(/** @type {any} */ (e).value);
    return [r.left - base.left, r.top - base.top, r.width, r.height, parseFloat(s.borderTopLeftRadius) || 0, parseFloat(s.fontSize), Number(s.fontWeight), hint ? getComputedStyle(e, '::placeholder').color : s.color].map((v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v));
  });
  return JSON.stringify({ window: [innerWidth, innerHeight], parts: out });
};

/** @param {any} board @param {any[]} real @param {[number, number] | undefined} size the inside of the window, in its own px */
const compare = (board, real, size) => {
  const P = board.parts; let same = 0; let follow = 0; const shift = /** @type {[number, number, number][]} */ ([]); const ends = /** @type {Map<number, number[]>} */ (new Map()); const said = /** @type {Map<string, number>} */ (new Map());
  const say = (/** @type {any} */ p, /** @type {string[]} */ d) => { const s = `${p.what} (${p.sel})\n${d.map((x) => `    ${x}`).join('\n')}`; said.set(s, (said.get(s) ?? 0) + 1); };
  const first = P.findIndex((/** @type {any} */ p, /** @type {number} */ i) => real[i]); const ox = P[first]?.x ?? 0; const oy = P[first]?.y ?? 0; const H = real[first]?.[3] ?? 0;
  // The first part is the panel, the window or the dialog itself: what it lacks, the window lacks too.
  if (size && first >= 0) {
    const [w, h] = [P[first].w - real[first][2], P[first].h - real[first][3]].map(Math.round);
    console.log(`The window was ${size[0]} by ${size[1]} px inside.${w || h ? ` "${P[first].what}" is ${r1(real[first][2])} by ${r1(real[first][3])} px there, drawn ${r1(P[first].w)} by ${r1(P[first].h)}: if it fills the window, take ${size[0] + w} by ${size[1] + h}.` : ''}\n`);
  }
  const off = (/** @type {number} */ v, by = 1) => Math.abs(v) > by; const dir = (/** @type {number} */ v, a = 'right', b = 'left') => `${r1(Math.abs(v))} px further ${v > 0 ? a : b}`;
  P.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
    const m = real[i]; const up = shift[p.up] ?? [0, 0, 0]; shift[i] = up; if (m === null || m === undefined) return;
    if (m === 0) return say(p, ['is not in the window']);
    const [x, y, w, h, corner, size, weight, color] = m; const d = []; const t = p.text; const px = p.x - ox; const py = p.y - oy;
    const left0 = x - px; const right0 = x + w - (px + p.w); const one = p.word && Math.abs(h - p.h) < 8;
    const left = p.word && (!off(right0) || (off(w - p.w) && !off(right0, TEXT))) ? 0 : left0; const right = p.word ? left : right0; const down = one ? y + h / 2 - py - p.h / 2 : y - py; shift[i] = [left, right, down]; let moved = false;
    // a part at the bottom of the window goes with the height of the window
    const foot = off(down) && !off(H - y - h - (P[first].h - py - p.h));
    // a part under a higher or a lower one goes with it: only the first one is said
    const after = (ends.get(p.up) ?? []).some((v) => Math.abs(v - down) <= 1); ends.set(p.up, [...(ends.get(p.up) ?? []), one ? down : down + h - p.h]);
    // what moved together with the part that holds it is not said again
    const mine = (/** @type {number} */ v) => off(v) && !up.slice(0, 2).some((u) => Math.abs(u - v) <= 1);
    // only a part as wide as its words may differ with them; the sides of a row may not
    const loose = p.w < 250 && (t || P.some((/** @type {any} */ c) => c.up === i && c.text)) ? TEXT : 1;
    if (mine(left) || mine(right)) {
      if (loose > 1 && !p.word && !off(left, 8) && !off(right, 8)) moved = true;
      else if (off(left) && off(right)) d.push(Math.abs(left - right) <= 1 ? `stands ${dir(left)}` : `from ${r1(x)} to ${r1(x + w)}, drawn from ${r1(px)} to ${r1(px + p.w)}`);
      else if (off(left, loose)) d.push(`its left side stands ${dir(left)}`);
      else if (off(right, loose)) d.push(`its right side stands ${dir(right)}`);
    } else moved = off(left) || off(right);
    if (off(down) && !foot && !after && Math.abs(down - up[2]) > 1) d.push(`stands ${dir(down, 'down', 'up')}`); else moved ||= off(down) && !foot;
    if (!p.last && !one && off(h - p.h)) d.push(`${r1(h)} px high, drawn ${r1(p.h)}`);
    if (p.corner && Math.abs(Math.min(corner, Math.min(w, h) / 2) - Math.min(p.corner, Math.min(p.w, p.h) / 2)) > 0.6) d.push(`corner ${corner} px, drawn ${p.corner}`);
    if (t && Math.abs(size - t.size) > 0.3) d.push(`text ${size} px, drawn ${t.size}`);
    if (t && weight !== t.weight) d.push(`weight ${weight}, drawn ${t.weight}`);
    const c = (String(color).match(/\d+/g) ?? []).slice(0, 3).map(Number); const want = t ? [1, 3, 5].map((k) => parseInt(t.value.slice(k, k + 2), 16)) : [];
    if (t && c.length === 3 && c.some((v, k) => Math.abs(v - want[k]) > 3)) d.push(`colour ${color}, drawn --${t.color} ${t.value} (the drawing is in Termius Dark)`);
    if (d.length) say(p, d); else if (moved) follow++; else same++;
  });
  for (const [s, n] of said) console.log(n > 1 ? s.replace('\n', `, ${n} times\n`) : s);
  const bad = [...said.values()].reduce((a, b) => a + b, 0);
  console.log(`\n${same} parts are as drawn, ${bad} differ${follow ? `, ${follow} more only moved with them` : ''}.`);
  return bad;
};

/** The boards of 1.6.0 that `--sample` knows, and what each needs beside the two phases: 1 is importance and documents, 2 is the goal too, 3 is the goal with an error. */
const MORE = /** @type {Record<string, number>} */ ({
  'Roadmap': 0, 'Roadmap, a card': 0, 'Roadmap, no goal yet': 1, 'The goal, not written yet': 1, 'Documents': 1,
  'Roadmap, the milestone': 2, 'The goal of the project': 2, 'A card, importance and difficulty': 2, 'The goal, an error in the file': 3,
});
const GOAL = (/** @type {string} */ third) => `---
id: g1
status: діє
created: 2026-12-01 09:00
---
# Магазин продає сам

## Результат
Покупець сам знаходить товар, вводить код знижки й платить карткою.

## Умови
### m1: Сума в кошику правильна
Стан: закрита 2026-12-20 — показали замовнику
Результат: Сума однакова в кошику й у листі

- c1: Сума рахується з кількістю
  Перевірка: програма — \`npm test\`
  Стан: виконано 2026-12-18 — тести зелені
- c2: Доставка входить у суму
  Перевірка: людина — переглянути
  Стан: виконано 2026-12-19 — видно на сайті

### m2: Код знижки працює в кошику
Стан: діє
Результат: Знижку видно до оплати

- c3: Поле для коду є в кошику
  Перевірка: людина — переглянути
  Стан: виконано 2026-12-28 — видно на сайті
- c4: Знижка діє й на доставку
  Перевірка: програма — \`npm test\`
  Стан: відкрито
- c5: Нова сума є в листі покупцеві
  Перевірка: людина — переглянути
  Стан: відкрито
- c6: Код діє лише один раз
  Перевірка: людина — переглянути
  Стан: знято 2026-12-29 — дозволили кілька разів

### m3: Замовлення можна оплатити
Стан: ${third}
Результат: Покупець платить карткою

- c7: Гроші списано один раз
  Перевірка: людина — переглянути
  Стан: відкрито
- c8: Повернення коштів працює
  Перевірка: людина — переглянути
  Стан: відкрито
`;

/** The project of the boards: two phases, seven cards, all made up. @param {string} folder @param {string} [board] */
const sample = (folder, board = 'Roadmap') => {
  const to = resolve(folder); const more = MORE[board]; const away = `${to}-outside`;
  if (more === undefined) throw new Error(`--sample knows these boards: ${Object.keys(MORE).join('; ')}`);
  for (const f of more ? [to, away] : [to]) if (existsSync(f) && readdirSync(f).length) throw new Error(`${f} is not empty`);
  const at = join(to, '.kermach', 'roadmap'); mkdirSync(at, { recursive: true }); const day = '2026-12-30 10:00';
  const put = (/** @type {string} */ n, /** @type {string[]} */ head, /** @type {string} */ title, /** @type {string} */ text) => writeFileSync(join(at, `${n}.md`), `---\n${head.join('\n')}\n---\n# ${title}\n\n${text}\n`);
  put('f1', ['id: f1', 'status: идёт'], 'Кошик і знижки', 'Цель: покупець може ввести код знижки і бачить нову суму.');
  put('f2', ['id: f2', 'status: запланирована'], 'Оплата карткою', 'Цель: замовлення можна оплатити.');
  const high = ['priority: высокая', 'priority_why: потрібна для акції'];
  const own = /** @type {Record<string, string[]>} */ ({ t2: [...high, 'complexity: сложная', 'complexity_why: кошик і доставка'], t3: [...high, 'goal: c4'], t4: ['goal: c5'], t5: ['goal: c4'] });
  for (const [id, phase, status, title, after, line] of [
    ['t1', 'f1', 'готово', 'Порахувати суму кошика', '', `closed: ${day}`], ['t2', 'f1', 'ждёт ответа', 'Поле для коду знижки', '', 'check_run: npm test'], ['t3', 'f1', 'в очереди', 'Знижка на доставку', '', ''],
    ['t4', 'f1', 'в очереди', 'Лист покупцеві з підсумком', 't3', ''], ['t5', 'f1', 'в очереди', 'Тести для кошика', '', ''], ['t6', 'f2', 'в очереди', 'Сторінка оплати', '', ''], ['t7', 'f2', 'в очереди', 'Повернення коштів', 't6', ''],
  ]) put(id, [`id: ${id}`, `phase: ${phase}`, `status: ${status}`, 'kind: сделать', 'agent: claude', ...(more && own[id] ? own[id] : []), `created: ${day}`, `depends: [${after}]`, ...(line ? [line] : [])], title, `Задача: ${title.toLowerCase()}.\n`);
  put('passport', ['lang: uk', 'check_all: npm test'], 'Паспорт', 'Стек: Node.js'); writeFileSync(join(at, 'counter.json'), '{"next":20}');
  writeFileSync(join(to, 'package.json'), '{ "name": "shop-backend", "version": "1.0.0", "scripts": { "test": "node --test" } }\n'); console.log(to);
  if (!more) return;
  const file = (/** @type {string} */ n, /** @type {string} */ text) => { const f = join(to, n); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); };
  file('звіти/Підсумок першого етапу.md', '# Підсумок першого етапу\n'); file('звіти/перевірка-знижок.md', 'Перевірено.\n'); file('docs/research/ціни-на-доставку.md', 'Ціни.\n'); file('старе/план-до-змін.md', 'План.\n');
  // "Leads out of the project": a folder beside the project, and a link to it inside.
  mkdirSync(away, { recursive: true }); writeFileSync(join(away, 'ключі.md'), 'Це вигаданий файл.\n'); symlinkSync(away, join(to, 'посилання'), 'junction'); console.log(away);
  file('.kermach/documents.jsonl', [['звіти/Підсумок першого етапу.md', 'звіт', '2026-12-30', ['t1']], ['звіти/перевірка-знижок.md', 'перевірка', '2026-12-29', ['t3', 't5']], ['docs/research/ціни-на-доставку.md', 'дослідження', '2026-12-20', []],
    ['docs/макет-листа.md', 'макет', '2026-12-18', ['t4']], ['посилання/ключі.md', '', '2026-12-17', []], ['старе/план-до-змін.md', 'план', '2026-11-02', []]]
    .map(([path, kind, date, link], i, all) => `${JSON.stringify({ path, kind, date, link, old: i === all.length - 1 })}\n`).join(''));
  if (more > 1) file('.kermach/goals/g1.md', GOAL(more === 3 ? 'діє' : 'наступна'));
};

const [name, flag, file] = process.argv.slice(2);
if (!name) {
  for (const [page, board, w, h] of ask(LIST)) console.log(`${page} | ${board} | ${w} by ${h}`);
} else if (name === '--sample') {
  if (!flag) throw new Error('--sample needs the path of a new folder'); sample(flag, file);
} else if (name === '--css') {
  console.log(JSON.parse(pencil(['tool', 'call', 'export_design_tokens', FIG, '--json'])).output);
} else {
  const board = ask(READ(name)); if (!board) throw new Error(`No board "${name}" in kermach.fig`);
  if (flag === '--probe') console.log(`/* ${name}, drawn ${board.w} by ${board.h} px */ (${probe})(${JSON.stringify(board.parts.map((/** @type {any} */ p) => [p.up, p.sel, p.word ? 1 : 0]))})`);
  else if (flag === '--compare') {
    let real = JSON.parse(readFileSync(file, 'utf8')); if (typeof real === 'string') real = JSON.parse(real);
    process.exitCode = compare(board, real.parts ?? real, real.window) ? 1 : 0;
  } else {
    console.log(`${name}, ${board.w} by ${board.h} px. Of each part: from left to right, top, height; then padding, gap, corner, text, colours.\n`);
    for (const p of board.parts) {
      const pad = p.pad?.some(Boolean) ? `padding ${p.pad.map(r1).join(' ')}` : ''; const t = p.text;
      console.log([`${'  '.repeat(depth(p, board.parts))}${p.what} (${p.sel}): ${r1(p.x)} to ${r1(p.x + p.w)}, top ${r1(p.y)}, height ${r1(p.h)}`, pad, p.gap ? `gap ${r1(p.gap)}` : '', p.corner ? `corner ${p.corner}` : '',
        t ? `text ${t.size}/${t.weight} --${t.color}` : '', p.fill ? `ground ${p.fill}` : '', p.line ? `line ${p.line}` : ''].filter(Boolean).join('; '));
    }
    mkdirSync(OUT, { recursive: true });
    for (const [id, n] of [[board.id, `${name} · Termius Dark`], ...board.themes]) {
      const to = join(OUT, `${n.replace(/[^\w]+/g, '-').toLowerCase()}.png`); pencil(['export', FIG, '--node', id, '-s', '2', '-f', 'png', '-o', to]); console.log(`\n${to}`);
    }
  }
}
