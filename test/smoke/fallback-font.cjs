// divergence: D-066, D-111
// The start of neither new page asks the system for a fallback font. A sign that the fonts of the page do not have makes
// Chromium ask Windows for another one, and that can be Cambria Math: about 255 ms for each opening on the owners' desktop.
// Chromium itself names the font of every text (CSS.getPlatformFontsForNode); a font that the `font-family` of the
// element does not name came from the system. The names are checked, not a time. Runner: run-fallback-font.cjs.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const lines = [];
const done = (ok) => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(String(process.env.SMOKE_OUT), `${lines.join('\n')}\n`);
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  done(false);
});
process.on('unhandledRejection', (e) => {
  lines.push(`unhandled: ${(e && e.stack) || e}`);
  done(false);
});
electron.dialog.showErrorBox = () => {};

const ROOT = path.join(__dirname, '..', '..');
/** The fonts of the terminal as the page has them. */
const OPTIONS = fs.readFileSync(path.join(ROOT, 'renderer', 'next', 'src', 'terminal', 'options.ts'), 'utf8');
const TERMINAL = (/fontFamily: '([^']+)'/.exec(OPTIONS) || ['', 'none'])[1];
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'fallback-font');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
delete process.env.ELECTRON_RUN_AS_NODE;

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = true;
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
  if (!cond) ok = false;
};

/** Every text of the page in a font that its `font-family` does not name: [{ font, glyphs, where, text }]. */
async function strangers(w) {
  const send = (method, params) => w.webContents.debugger.sendCommand(method, params);
  const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
  const elements = [];
  const walk = (n, parent) => {
    if (n.nodeType === 1) elements.push({ n, parent });
    for (const c of [...(n.children || []), ...(n.pseudoElements || [])]) walk(c, n);
  };
  walk(root, null);
  const attr = (n, name) => {
    const i = (n.attributes || []).indexOf(name);
    return i < 0 || i % 2 ? '' : n.attributes[i + 1];
  };
  const nameOf = (n) => `${n.localName || n.nodeName.toLowerCase()}#${attr(n, 'id')}.${attr(n, 'class')}`;
  const found = [];
  for (const { n, parent } of elements) {
    const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId: n.nodeId }).catch(() => ({ fonts: [] }));
    if (!fonts.length) continue;
    const { computedStyle } = await send('CSS.getComputedStyleForNode', { nodeId: n.nodeId });
    const css = (k) => (computedStyle.find((p) => p.name === k) || { value: '' }).value;
    const own = css('font-family').toLowerCase();
    for (const f of fonts)
      if (!f.isCustomFont && !own.includes(f.familyName.toLowerCase()))
        found.push({
          font: f.familyName,
          glyphs: f.glyphCount,
          where: n.pseudoType ? `${nameOf(parent)}::${n.pseudoType}` : nameOf(n),
          text: n.pseudoType
            ? css('content')
            : (n.children || [])
                .filter((c) => c.nodeType === 3)
                .map((c) => c.nodeValue)
                .join('')
                .slice(0, 60),
        });
  }
  return { found, elements: elements.length };
}
const told = (found) => found.map((f) => `${f.font} (${f.glyphs}): ${f.where} "${f.text}"`).join('; ');

/** The panel Roadmap on a board with a phase (run-fallback-font.cjs makes it), its two menus open one after the other. */
async function board(w, js) {
  const panel = '#plugin-roadmap-panel';
  const there = async (selector) => {
    for (let i = 0; i < 160; i++) {
      if (await js(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
      await sleep(50);
    }
    return false;
  };
  await js(`(() => {
    const p = document.querySelector('${panel}');
    if (!p || !p.getClientRects().length) document.getElementById('plugin-roadmap').click();
  })()`);
  for (const menu of ['go', 'more']) {
    const button = `${panel} .phase.on [data-menu="${menu}"]`;
    const drawn = await there(button);
    if (drawn) await js(`document.querySelector(${JSON.stringify(button)}).click()`);
    const open = drawn && (await there(`${button}[aria-expanded="true"]`));
    check(`Roadmap: the phase has its menu "${menu}", and it opens`, open);
    if (!open) return;
    const { found, elements } = await strangers(w);
    // The signs of a state (done, start) are characters of the texts of the board. Windows has them in Segoe UI Symbol, which is
    // much cheaper to open than Cambria Math (D-066).
    const costly = found.filter((f) => f.font !== 'Segoe UI Symbol');
    lines.push(
      `Roadmap, "${menu}": ${elements} elements, of Segoe UI Symbol: ${told(found.filter((f) => !costly.includes(f)))}`,
    );
    check(
      `Roadmap with a phase, its menu "${menu}" open: no font of the system but Segoe UI Symbol`,
      !costly.length,
      told(costly),
    );
  }
}

/**
 * The signs that Claude Code, npm and others print, in the font of the terminal (#422, D-111). The terminal draws on a canvas,
 * and Chromium names no font there, so the same signs stand in a line of the page with the fonts of the terminal.
 */
const SIGNS = '⎿⏺⏵⏸✻✳✶✽✢☐☒✔✘❯※↳⧉◐◻◼⎯⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏⣾⣽⣻⢿⡿⣟⣯⣷';
async function terminal(w, js) {
  const line = (id, text) =>
    js(`(async () => {
    const e = document.createElement('div');
    e.id = '${id}';
    e.style.cssText = 'position: fixed; left: 0; top: 0; font: 100 17px ' + ${JSON.stringify(TERMINAL)};
    for (const c of ${JSON.stringify(text)}) e.append(Object.assign(document.createElement('span'), { textContent: c }));
    document.body.append(e);
    await document.fonts.ready;
  })()`);
  await line('signs', SIGNS);
  await line('colour', '✅❌⭐');
  await sleep(100);
  const { found } = await strangers(w);
  const of = (text) => found.filter((f) => [...text].includes(f.text));
  check('the terminal has the signs of the programs in its own fonts', !of(SIGNS).length, told(of(SIGNS)));
  // They must stay coloured, and that only the emoji font of the system can do.
  check('the emoji in colour are not among them', of('✅❌⭐').length === 3, told(of('✅❌⭐')));
  await js(`document.getElementById('signs').remove(), document.getElementById('colour').remove()`);
}

async function page(w, name) {
  const js = (code) => w.webContents.executeJavaScript(code);
  for (let i = 0; i < 300; i++) {
    if (await js(`document.documentElement.hasAttribute('data-ready')`)) break;
    await sleep(50);
  }
  // The data of the start and the panels of the plugins.
  await sleep(2500);
  w.webContents.debugger.attach('1.3');
  for (const domain of ['DOM.enable', 'CSS.enable']) await w.webContents.debugger.sendCommand(domain);
  const start = await strangers(w);
  lines.push(`${name}: ${start.elements} elements`);
  check(
    `${name}: the start asks the system for no font`,
    start.elements > 30 && !start.found.length,
    told(start.found),
  );
  if (name === 'project') {
    await board(w, js);
    await terminal(w, js);
  }
  // The check sees such a font at all: a sign in a text and in the `content` of a sheet.
  await js(`(() => {
    const s = document.createElement('style');
    s.textContent = '#probeB::before { content: "\\u25B8" }';
    const a = document.createElement('div');
    a.innerHTML = '<span id="probeA">\\u22EF</span><span id="probeB"></span>';
    a.style.cssText = 'position: fixed; left: 0; top: 0; font-family: "Segoe UI"';
    document.body.append(s, a);
  })()`);
  await sleep(100);
  const control = (await strangers(w)).found;
  const has = (id) => control.some((f) => f.where.includes(id));
  check(`${name}: the check sees a sign that the font does not have`, has('#probeA') && has('#probeB'), told(control));
  lines.push(`${name}, control: ${told(control.filter((f) => f.where.includes('#probe')))}`);
}

const PAGES = { project: '/dist/project.html', projects: '/dist/projects.html' };
app.whenReady().then(async () => {
  for (const [name, address] of Object.entries(PAGES)) {
    let w;
    for (let i = 0; i < 200 && !w; i++) {
      w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(address));
      if (!w) await sleep(50);
    }
    check(`${name}: the window is there`, !!w);
    if (!w) continue;
    await page(w, name);
    if (name === 'project') await w.webContents.executeJavaScript('void window.kermach.projects.window()');
  }
  done(ok);
});
setTimeout(() => {
  lines.push('the windows were not done in 50 s');
  done(false);
}, 50000);
process.argv.push('--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
