// The look and the language of the new pages at their first visible frame (t257 no wrong colours, t258 no untranslated
// frame; docs/renderer-design.md §2.6), and after a change of the settings. Started on an isolated
// data folder whose settings.json has the Light theme and Ukrainian. No window is ever shown.
// Usage: electron test/smoke/pages-look.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT; run-pages.cjs)
// The moment is caught inside the page: a preload script of the session, added by this check, watches <html> and takes
// a snapshot when `data-ready` appears. A poll from outside would also be green for a look applied later.
'use strict';
const electron = require('electron');
electron.dialog.showErrorBox = () => {};
const fs = require('fs');
const path = require('path');
const OUT = process.env.SMOKE_OUT;
const lines = [];
let ok = true;
const done = () => {
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  try {
    fs.writeFileSync(OUT, lines.join('\n') + '\n');
  } catch {}
  electron.app.exit(ok ? 0 : 1);
};
process.on('uncaughtException', (e) => {
  lines.push(`uncaught: ${(e && e.stack) || e}`);
  ok = false;
  done();
});
const check = (name, cond, extra = '') => {
  lines.push(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond || !extra ? '' : ` — ${extra}`}`);
  if (!cond) ok = false;
};

const ROOT = path.join(__dirname, '..', '..');
process.env.KERMACH_DATA = process.env.SMOKE_DATA;
process.env.KERMACH_PIPE = process.env.SMOKE_PIPE;
const guard = require('../guard.cjs');
guard.assertIsolated({ pipe: process.env.KERMACH_PIPE, data: process.env.KERMACH_DATA }, 'pages-look');
guard.installNetGuard();
guard.adopt(String(process.env.KERMACH_PIPE));
process.env.KERMACH_CODEX_LIMITS = '0';
process.env.KERMACH_AGENT_LIMITS = '0';
for (const k of ['KERMACH_SOUND', 'KERMACH_AUTOSTART', 'KERMACH_CARD', 'TERMINALUS_CARD', 'ELECTRON_RUN_AS_NODE'])
  delete process.env[k];
const DATA = String(process.env.KERMACH_DATA);
const settingsFile = path.join(DATA, 'settings.json');
if (!fs.existsSync(settingsFile))
  fs.writeFileSync(settingsFile, JSON.stringify({ lang: 'uk', ui: 'kermach', appearance: 'light' }));

const { app, BrowserWindow } = electron;
for (const k of ['show', 'showInactive', 'focus', 'restore', 'maximize']) BrowserWindow.prototype[k] = function () {};

/** What the page shows now: the attributes and variables of <html>, the title, the colour the body is painted with. */
const SNAP = `(() => {
  const el = document.documentElement;
  const cs = getComputedStyle(el);
  const inline = {};
  for (const k of el.style) if (k.startsWith('--')) inline[k] = el.style.getPropertyValue(k).trim();
  return {
    title: document.title, lang: el.lang, ui: el.dataset.ui, mode: el.dataset.mode, theme: el.dataset.theme,
    scheme: cs.colorScheme, inline, bg: cs.getPropertyValue('--bg').trim(), uiCss: cs.getPropertyValue('--fs-title').trim(),
    hidden: el.classList.contains('k-hidden'), isHidden: document.hidden,
  };
})()`;
/** The world of the watcher: a preload script of the session runs in its own world, the DOM is the page's. */
const watcher = path.join(DATA, 'watch-ready.cjs');
fs.writeFileSync(
  watcher,
  `new MutationObserver((_l, mo) => {
    const el = document.documentElement;
    if (!el || !el.hasAttribute('data-ready')) return;
    mo.disconnect();
    el.setAttribute('data-smoke-first', JSON.stringify(${SNAP}));
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ready'] });`,
);
app.on('session-created', (s) => s.registerPreloadScript({ type: 'frame', filePath: watcher }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wins = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
const pageUrl = (name) => `kermach-app://app/renderer/dist/${name}`;
const until = async (fn, tries = 80) => {
  for (let i = 0; i < tries; i++) {
    const v = await Promise.resolve()
      .then(fn)
      .catch(() => null);
    if (v) return v;
    await sleep(250);
  }
  return null;
};
const pageOf = (name) =>
  until(async () => {
    const w = wins().find((x) => x.webContents.getURL().split(/[?#]/)[0] === pageUrl(name));
    return w && (await w.webContents.executeJavaScript("document.documentElement.hasAttribute('data-smoke-first')"))
      ? w
      : null;
  });
const dictOf = (lang) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins', 'translate', `${lang}.json`), 'utf8').replace(/^﻿/, ''));
const TITLE = 'projects.kermachProekty';
/** The look main answers now, as the page asks for it. */
const LOOK = "window.kermach.settings.first({ parts: ['look'] }).then((f) => f.look)";

/** A snapshot against the look main answers now: every colour of the theme on its variable, and the attributes. */
const sameLook = (s, look) => {
  const bad = [];
  const want = (k, v) => {
    if (String(s.inline[k] || '').toLowerCase() !== String(v).trim().toLowerCase())
      bad.push(`${k} ${s.inline[k]}≠${v}`);
  };
  if (look) {
    for (const [k, v] of [
      ['--bg', look.window.bg],
      ['--text', look.window.text],
      ['--accent', look.window.accent],
      ['--line', look.window.line],
    ])
      if (v) want(k, v);
    for (const [k, v] of Object.entries(look.vars || {})) want(k, v);
    if (s.theme !== look.id) bad.push(`data-theme ${s.theme}`);
  } else if (s.inline['--bg'] || s.theme !== undefined)
    bad.push(`a colour of the old theme stays: ${s.inline['--bg']}`);
  const ui = (look && look.ui) || 'termius';
  const mode = look && look.ui && look.kind === 'light' ? 'light' : 'dark';
  if (s.ui !== ui) bad.push(`data-ui ${s.ui}≠${ui}`);
  if (s.mode !== mode || s.scheme !== mode) bad.push(`data-mode ${s.mode}, color-scheme ${s.scheme}≠${mode}`);
  return bad;
};

const run = async () => {
  try {
    const project = await pageOf('project.html');
    check('the project window opens its new page', !!project);
    if (!project) return done();
    await project.webContents.executeJavaScript('window.kermach.projects.window()').catch(() => {});
    const projects = await pageOf('projects.html');
    check('the projects window opens its new page', !!projects);
    if (!projects) return done();

    for (const [name, w] of [
      ['project.html', project],
      ['projects.html', projects],
    ]) {
      const js = (code) => w.webContents.executeJavaScript(code);
      const first = JSON.parse(await js('document.documentElement.dataset.smokeFirst'));
      const look = await js(LOOK);
      check(`${name}: the check runs on a light theme`, !!look && look.kind === 'light' && look.ui === 'kermach');
      const bad = sameLook(first, look);
      check(`${name}: at data-ready the colours are the Light theme's (t257)`, bad.length === 0, bad.join('; '));
      check(`${name}: at data-ready the language is Ukrainian (t258)`, first.lang === 'uk', `lang ${first.lang}`);
      // A window that was never shown may still call itself visible, so the class is held against document.hidden, and the
      // change is played: hidden, then visible.
      const played = await js(`(() => {
        const out = [];
        for (const v of [true, false]) {
          Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
          document.dispatchEvent(new Event('visibilitychange'));
          out.push(document.documentElement.classList.contains('k-hidden'));
        }
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
        return out;
      })()`);
      check(
        `${name}: animations pause in a hidden window (t654)`,
        first.hidden === first.isHidden && played[0] === true && played[1] === false,
        JSON.stringify({ first: first.hidden, isHidden: first.isHidden, played }),
      );
    }
    const js = (code) => projects.webContents.executeJavaScript(code);
    const first = JSON.parse(await js('document.documentElement.dataset.smokeFirst'));
    const uk = dictOf('uk');
    check('projects.html: at data-ready the title is Ukrainian (t258)', first.title === uk[TITLE], first.title);
    check('projects.html: at data-ready ui.css and its parts are applied', first.uiCss === '15px', first.uiCss);

    // What the plugins see, the same as on the legacy page of 1.3.0.
    const facade = await js(
      `window.I18n ? { lang: I18n.lang(), t: I18n.t('${TITLE}', 'of the call'), color: Theme.color('bg'), mode: Theme.mode(), svg: Icons.svg('folder') } : null`,
    );
    check(
      'projects.html: window.I18n, Theme and Icons answer',
      !!facade &&
        facade.lang === 'uk' &&
        facade.t === uk[TITLE] &&
        facade.mode === 'light' &&
        facade.svg.startsWith('<svg '),
      JSON.stringify(facade),
    );

    // The settings change while the page is open: another theme and Russian.
    await js(
      `window.__seen = { i18n: 0, theme: 0 };
       window.I18n && I18n.onChange(() => { window.__seen.i18n++; }); window.Theme && Theme.onChange(() => { window.__seen.theme++; });
       window.kermach.settings.set({ lang: '', ui: 'termius' }).then(() => 0)`,
    );
    const ru = dictOf('ru');
    const changed = await until(async () => {
      const s = await js(SNAP);
      return s.title === ru[TITLE] && s.ui === 'termius' ? s : null;
    }, 20);
    const now = changed || (await js(SNAP));
    const bad = sameLook(now, await js(LOOK));
    check(
      'projects.html: after a change of the theme its colours, the old ones gone',
      bad.length === 0,
      bad.join('; '),
    );
    check(
      'projects.html: after a change to Russian its title',
      now.title === ru[TITLE] && now.lang === 'ru',
      now.title,
    );
    const after = await js(
      `window.I18n ? { lang: I18n.lang(), t: I18n.t('${TITLE}', 'of the call'), seen: window.__seen } : null`,
    );
    check(
      'projects.html: under Russian window.I18n has an empty lang and the text of the Russian dictionary',
      !!after && after.lang === '' && after.t === ru[TITLE] && after.seen.i18n === 1 && after.seen.theme === 1,
      JSON.stringify(after),
    );
    // A change that touches neither: nobody is told.
    await js('window.kermach.settings.set({ sound: false }).then(() => 0)');
    await sleep(500);
    const quiet = await js('window.__seen');
    check(
      'projects.html: a setting beside them tells nobody',
      quiet.i18n === 1 && quiet.theme === 1,
      JSON.stringify(quiet),
    );

    // An own icon added in any window reaches the page, which says kermach-icons.
    await js("window.__icons = 0; window.addEventListener('kermach-icons', () => { window.__icons++; }); 0");
    const added = await js(
      `window.kermach.tabIcons.add('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#123456"/></svg>', 'dot').catch((e) => ({ error: String(e) }))`,
    );
    await sleep(500);
    const own = await js('window.Icons ? { list: Icons.ownList(), events: window.__icons } : null');
    check(
      'projects.html: an own icon added later is there, and kermach-icons came once',
      !!own && own.list.length === 1 && own.events === 1,
      JSON.stringify({ added, own }).slice(0, 300),
    );
    check(
      'no window is visible',
      wins().every((w) => !w.isVisible()),
    );
  } catch (e) {
    lines.push(`error: ${(e && e.stack) || e}`);
    ok = false;
  }
  done();
};

app.whenReady().then(run);
process.argv.push('--project', String(process.env.SMOKE_PROJECT));
require(require('../app-entry.cjs').appEntry(ROOT).entry);
