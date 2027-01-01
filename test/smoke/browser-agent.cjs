// The agent in the browser of the project window, live (Migration 05 S8, request 6): the real command `kermach browser` in a
// process of its own, against the tabs, the marks and the permissions of the window. What was seen is
// printed too ("info seen").
// No agent is started: the command is what an agent would call.
// Usage: electron test/smoke/browser-agent.cjs     (env: SMOKE_DATA, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT, SMOKE_NODE, SMOKE_PHASE,
// SMOKE_TEMP: the temporary folder of the run; SMOKE_REAL_MINUTE=1: by hand, the limit of 60 s of a command without an end is waited for)
'use strict';
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const common = require('./browser-common.cjs');
const { prompted } = require('./shell-answer.cjs');
const { app, webContents, DATA, PROJECT, check, info, sleep, until, settled, opened, openWindow, run } = common;
const guard = require('../guard.cjs');
const { trustFolders } = require('../trusted.cjs');

const ROOT = path.join(__dirname, '..', '..');
const WIN = process.platform === 'win32';
const TEMP = String(process.env.SMOKE_TEMP);
// Before the app starts: the screenshots of the command go to the temporary folder, and each of them removes old ones there.
const same = (a, b) => fs.realpathSync.native(a).toLowerCase() === fs.realpathSync.native(b).toLowerCase();
if (!same(app.getPath('temp'), TEMP) || !same(os.tmpdir(), TEMP))
  throw new Error('browser-agent: the temporary folder is not the one of this run');
// The words are read in Russian: a runner of CI has an English system.
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ lang: 'ru' }));
// A second site: another address of this computer, and still no name.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE 127.0.0.2');

/** What a start saw, printed for the comparison of the two pages. */
const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);
const SECOND = path.join(path.dirname(PROJECT), 'project-second');

const steps = async (p, d) => {
  const { js, press, pick, hit, w } = p;

  // --- The command, aimed at this run only. The first thing of all: a wrong channel ends the run before any command.
  const cli = require(path.join(ROOT, 'plugins', 'browser', 'cli.js'));
  const project = await js('window.kermach.project.info()');
  const secondId = require(path.join(ROOT, 'dist', 'main', 'projects.js')).projectId(SECOND);
  const envOf = (id) => {
    const env = guard.scrub(process.env);
    for (const k of Object.keys(env)) if (/^(KERMACH|TERMINALUS)_(BROWSER_.*|NODE)$/.test(k)) delete env[k];
    return guard.childOptions({ ...env, ...cli.envFor({ id }) });
  };
  const pipe = envOf(project.id).KERMACH_BROWSER_PIPE;
  const own = pipe === `${process.env.SMOKE_PIPE}-browser` && !guard.isRealPipe(pipe);
  check('the command is aimed at the channel of this run', own);
  if (!own) throw new Error('browser-agent: the command is not aimed at this run');
  const command = path.join(ROOT, 'bin', WIN ? 'kermach.cmd' : 'kermach');
  let commands = 0;
  /** `kermach browser <args> --json`: the exit code, the answer and the words of a refusal. */
  const kermach = (args, more = {}) =>
    new Promise((resolve) => {
      commands++;
      const all = ['browser', ...args, '--json'];
      const [file, list] = WIN ? ['cmd.exe', ['/d', '/c', command, ...all]] : [command, all];
      const env = { ...envOf(more.id || project.id), ...more.env };
      execFile(file, list, { cwd: PROJECT, env, windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => {
        let r = null;
        try {
          r = JSON.parse(String(stdout));
        } catch {
          // No answer: the code says the rest.
        }
        resolve({ code: err ? err.code : 0, r, err: String(stderr).trim().slice(0, 400), at: Date.now() });
      });
    });

  // --- Two sites of this computer.
  const http = require('http');
  const answer = (q, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    const name = String(q.url).slice(1) || 'root';
    res.end(
      `<title>page ${name}</title><body style="margin:0;background:rgb(10,200,30)"><input id="i"><button id="b" onclick="window.n=(window.n||0)+1">press</button><p>words of ${name}</p><div style="height:3000px"></div>`,
    );
  };
  const servers = [http.createServer(answer), http.createServer(answer)];
  await new Promise((resolve) => servers[0].listen(0, '127.0.0.1', resolve));
  const port = servers[0].address().port;
  await new Promise((resolve) => servers[1].listen(port, '127.0.0.2', resolve));
  const url = (name) => `http://127.0.0.1:${port}/${name}`;
  const foreign = (name) => `http://127.0.0.2:${port}/${name}`;

  // --- The strip and the panel of a tab, in any window.
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const tabAt = (sid) => `#list .term[data-sid="${sid}"]`;
  const stripOf = (page) =>
    page.js("[...document.querySelectorAll('#list .term[data-sid]')].map((t) => t.dataset.sid)");
  const strip = () => stripOf(p);
  const current = () => js("(document.querySelector('#list .term.on') || {}).dataset?.sid || ''");
  const show = async (sid) => {
    await press(tabAt(sid));
    return settled(current, (s) => s === sid);
  };
  const button = (sid, name) => `${pane(sid)} [data-b="${name}"]`;
  const guestId = (page, sid) =>
    page.js(
      `(() => { try { return document.querySelector('${pane(sid)} webview').getWebContentsId(); } catch { return 0; } })()`,
    );
  const guestOf = async (page, sid) => {
    const id = await until(() => guestId(page, sid));
    return id ? webContents.fromId(id) : null;
  };
  const loaded = (guest, address) => until(() => guest && guest.getURL() === address && !guest.isLoading());
  /** A tab of the person with a page: "+", the address, Enter. */
  const personTab = async (page, address) => {
    const before = await stripOf(page);
    await page.pick('addBrowser');
    const sid = (
      await settled(
        () => stripOf(page),
        (o) => o.length === before.length + 1,
      )
    ).find((x) => !before.includes(x));
    if (!sid) throw new Error(`a press on "+ Browser" gave no new tab: ${before.length} tabs before it`);
    if (address) {
      await page.js(
        `(() => { const i = document.querySelector('${pane(sid)} input'); i.focus(); i.value = ${JSON.stringify(address)};
          i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`,
      );
      await loaded(await guestOf(page, sid), address);
    }
    return sid;
  };
  /** The tab as the command and the window count it: its number and its marks. */
  const markOf = async (sid) => {
    const id = await guestId(p, sid);
    const all = await js('window.KermachBrowserTabs()');
    const at = all.findIndex((t) => t.guest === id);
    return at < 0 ? null : { n: at + 1, ...all[at] };
  };
  const n = async (sid) => String((await markOf(sid))?.n || 99);
  const line = (page = p) =>
    page.js(`(() => {
      const el = document.querySelector('.bpermask');
      if (!el || el.hidden) return null;
      const b = el.querySelector('[data-a="allow"]').getBoundingClientRect();
      const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { text: el.querySelector('.t').textContent, allow: el.querySelector('[data-a="allow"]').textContent,
        later: el.querySelector('[data-a="later"]').textContent, reached: !!top && top.dataset.a === 'allow',
        count: document.querySelectorAll('.bpermask').length };
    })()`);
  const permission = () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(DATA, 'tabs', `${project.id}.agent.json`), 'utf8'));
    } catch {
      return null;
    }
  };
  const codes = (list) => list.map((x) => x.code).join();

  const shell = await d.tab('shell', 'shell');
  await until(() => js(`!!document.querySelector('${pane(shell)} .xterm')`));

  // --- B8: whom the command serves.
  const none = await kermach(['tabs']);
  const spoiled = await kermach(['tabs'], {
    env: { KERMACH_BROWSER_AUTH: `${project.id}.${'0'.repeat(64)}` },
  });
  const closedWindow = await kermach(['tabs'], { id: secondId });
  seen('codes: no tab, a spoiled signature, a project without a window', codes([none, spoiled, closedWindow]));
  check(
    'B8: a spoiled signature is refused (2), and the signature of a project whose window is closed gets no tabs (3)',
    spoiled.code === 2 && closedWindow.code === 3 && none.code === 3 && closedWindow.err !== none.err,
    JSON.stringify([none, spoiled, closedWindow]),
  );

  // --- B8: the question of the permission.
  const before = await strip();
  const refused = await kermach(['open', url('first')]);
  const asked1 = await settled(line, (x) => !!x);
  const refused2 = await kermach(['open', url('second')]);
  const asked2 = await settled(line, (x) => !!x && x.text.includes('second'));
  seen('the question', asked2 && { ...asked2, text: asked2.text.replace(String(port), 'port') });
  check(
    'B8: without the permission `open` is refused (5), and a line over the window asks the person, with the address',
    refused.code === 5 && !!asked1 && asked1.text.includes(url('first')) && asked1.reached,
    JSON.stringify({ refused, asked1 }),
  );
  check(
    'B8: a second refusal changes the address in the same line, and no tab is opened',
    refused2.code === 5 &&
      !!asked2 &&
      asked2.text.includes(url('second')) &&
      !asked2.text.includes(url('first')) &&
      asked2.count === 1 &&
      (await strip()).join() === before.join(),
    JSON.stringify({ refused2, asked2 }),
  );
  // The words of the line follow the language while it is shown.
  await js("window.kermach.settings.set({ lang: 'en' }).then(() => 0)");
  const inEnglish = await settled(line, (x) => !!x && x.allow !== asked2.allow);
  await js("window.kermach.settings.set({ lang: 'ru' }).then(() => 0)");
  const inRussian = await settled(line, (x) => !!x && x.allow === asked2.allow);
  seen('the question in English', inEnglish && { ...inEnglish, text: inEnglish.text.replace(String(port), 'port') });
  check(
    'B8: the question follows the language while it is shown',
    !!inEnglish &&
      inEnglish.allow !== asked2.allow &&
      inEnglish.later !== asked2.later &&
      inEnglish.text !== asked2.text &&
      inEnglish.text.includes(url('second')) &&
      inRussian?.text === asked2.text,
    JSON.stringify({ inEnglish, inRussian }),
  );
  await press('.bpermask [data-a="later"]');
  await sleep(200);
  const stillAsked = await line();
  const pressedLater = await hit('.bpermask [data-a="later"]');
  const hidden = await settled(line, (x) => !x);
  await kermach(['open', url('third')]);
  await settled(line, (x) => !!x);
  await press('.bpermask [data-a="allow"]');
  await sleep(500);
  const byProgram = { line: !!(await line()), file: permission(), open: (await kermach(['open', url('third')])).code };
  check(
    'B8: "Not now" hides the question; a click() of a program neither hides it nor gives the permission',
    !!stillAsked && pressedLater && !hidden && byProgram.line && byProgram.file?.open !== true && byProgram.open === 5,
    JSON.stringify({ stillAsked: !!stillAsked, pressedLater, hidden: !hidden, byProgram }),
  );
  await hit('.bpermask [data-a="allow"]');
  const allowed = await settled(line, (x) => !x);
  await until(() => permission());
  seen('the permission', permission());
  check(
    'B8: a press of the mouse on "Allow" gives the permission, hides the question and writes it to the file',
    !allowed && permission()?.open === true,
    JSON.stringify({ allowed, file: permission() }),
  );

  // --- B8: the tab of the agent.
  await show(shell);
  const had = await strip();
  const open1 = await kermach(['open', url('agent-one')]);
  const agentTab = (await settled(strip, (o) => o.length === had.length + 1)).find((sid) => !had.includes(sid)) || '';
  const busyAtOnce = await js(`!!document.querySelector('${tabAt(agentTab)}')?.classList.contains('busy')`);
  const agentMark = await markOf(agentTab);
  const stays = await current();
  const panel = (sid) =>
    js(`(() => {
      const b = (n) => { const el = document.querySelector('${pane(sid)} [data-b="' + n + '"]'); return { on: el.classList.contains('on'), off: el.classList.contains('off'), drawn: el.style.display !== 'none', title: el.title, text: el.textContent.trim() }; };
      return { agent: b('agent'), any: b('any'), human: b('human'), out: b('out'), address: document.querySelector('${pane(sid)} input').value };
    })()`);
  const agentPanel = await panel(agentTab);
  seen('the tab of the agent', {
    code: open1.code,
    background: stays === shell,
    marks: agentMark && {
      agent: agentMark.agent,
      any: agentMark.any,
      byAgent: agentMark.byAgent,
      site: agentMark.site,
    },
    agent: agentPanel.agent,
    any: agentPanel.any,
  });
  check(
    'B8: `open` opens a tab in the background with "For the agent" and "All sites", and its button says that the agent opened it',
    open1.code === 0 &&
      open1.r.tab.n === agentMark?.n &&
      stays === shell &&
      agentMark.agent &&
      agentMark.any &&
      agentMark.byAgent &&
      agentPanel.agent.on &&
      agentPanel.any.on &&
      agentPanel.agent.title.includes('kermach browser close') &&
      agentPanel.address === url('agent-one'),
    JSON.stringify({ open1, stays, agentMark, agentPanel }),
  );
  check('B9: the icon of the tab that the agent has just opened blinks', busyAtOnce, String(busyAtOnce));

  // --- B8: a tab that the person has not given to the agent.
  const mine = await personTab(p, url('mine'));
  const mineGuest = await guestOf(p, mine);
  let N = await n(mine);
  const values = () =>
    mineGuest.executeJavaScript(
      "({ field: document.getElementById('i').value, pressed: window.n || 0, title: document.title })",
    );
  const acts = [
    ['click', '--css', '#b'],
    ['fill', '--css', '#i', 'typed'],
    ['goto', url('gone')],
    ['eval', "document.title='evil'"],
    ['shot', '--full'],
  ];
  const denied = [];
  for (const a of acts) denied.push(await kermach([...a, '--tab', N]));
  const read = await kermach(['text', '--tab', N]);
  const untouched = await values();
  seen('a tab not given', { acts: codes(denied), text: read.code, untouched });
  check(
    'B8: in a tab without "For the agent" click, fill, goto, eval and shot --full are refused (5) and change nothing, and text is read',
    codes(denied) === '5,5,5,5,5' &&
      read.code === 0 &&
      read.r.text.includes('words of mine') &&
      untouched.field === '' &&
      untouched.pressed === 0 &&
      untouched.title === 'page mine' &&
      mineGuest.getURL() === url('mine'),
    JSON.stringify({ denied, read, untouched }),
  );

  // --- B8: "For the agent" and "All sites".
  await show(mine);
  await hit(button(mine, 'agent'));
  const given = await settled(
    () => markOf(mine),
    (m) => m?.agent,
  );
  const done = [];
  for (const a of [acts[0], acts[1], ['eval', '2+3']]) done.push(await kermach([...a, '--tab', N]));
  const touched = await values();
  const toForeign = await kermach(['goto', foreign('far'), '--tab', N]);
  await mineGuest.executeJavaScript(`location.href = ${JSON.stringify(foreign('left'))}; 0`);
  await loaded(mineGuest, foreign('left'));
  const afterLeft = [await kermach([...acts[0], '--tab', N]), await kermach(['text', '--tab', N])];
  seen('a tab given', {
    marks: given && { agent: given.agent, any: given.any, byAgent: given.byAgent, site: given.site },
    acts: codes(done),
    touched,
    foreign: toForeign.code,
    afterLeft: codes(afterLeft),
  });
  check(
    'B8: a press on "For the agent" lets click, fill and eval work on the site of the tab',
    !!given?.agent &&
      !given.any &&
      !given.byAgent &&
      codes(done) === '0,0,0' &&
      done[2].r.result === '5' &&
      touched.field === 'typed' &&
      touched.pressed === 1,
    JSON.stringify({ given, done, touched }),
  );
  check(
    'B8: another site is refused (5), also when the tab went there by itself; its text is still read',
    toForeign.code === 5 && codes(afterLeft) === '5,0' && afterLeft[1].r.text.includes('words of left'),
    JSON.stringify({ toForeign, afterLeft }),
  );
  await hit(button(mine, 'any'));
  await settled(
    () => markOf(mine),
    (m) => m?.any,
  );
  const everywhere = [await kermach([...acts[0], '--tab', N]), await kermach(['goto', url('home'), '--tab', N])];
  check(
    'B8: with "All sites" the agent acts on another site and goes to one',
    codes(everywhere) === '0,0' && mineGuest.getURL() === url('home'),
    JSON.stringify(everywhere),
  );

  // --- B8: the tab is taken back while a command waits.
  await until(() => js(`!document.querySelector('${tabAt(mine)}').classList.contains('busy')`));
  const waiting = kermach(['wait', '--css', '#never', '--ms', '12000', '--tab', N]);
  const working = await until(() => js(`document.querySelector('${tabAt(mine)}').classList.contains('busy')`));
  await sleep(600);
  const tookAt = Date.now();
  await hit(button(mine, 'agent'));
  const interrupted = await waiting;
  seen('taken back during a command', { code: interrupted.code, soon: interrupted.at - tookAt < 6000 });
  check(
    'B8: "For the agent" taken off during a command stops it (5)',
    working && interrupted.code === 5 && interrupted.at - tookAt < 6000,
    JSON.stringify({ working, interrupted, after: interrupted.at - tookAt }),
  );

  // --- B8: "Only for me".
  const cookie = (guest) => guest.executeJavaScript('document.cookie');
  await mineGuest.executeJavaScript("document.cookie = 'who=common; max-age=3600; path=/'; 0");
  await hit(button(mine, 'agent'));
  await settled(
    () => markOf(mine),
    (m) => m?.agent,
  );
  await hit(button(mine, 'human'));
  await until(() => mineGuest.isDestroyed());
  const hiddenGuest = await guestOf(p, mine);
  await loaded(hiddenGuest, url('home'));
  const secretCookie = await cookie(hiddenGuest);
  const list = await kermach(['tabs']);
  const inList = list.r?.tabs[Number(N) - 1];
  const secret = [];
  for (const a of [['text'], ['shot'], acts[0], ['close']]) secret.push(await kermach([...a, '--tab', N]));
  const humanPanel = await panel(mine);
  seen('only for me', {
    cookie: secretCookie,
    list: inList && { human: inList.human, url: inList.url, title: inList.title, agent: inList.agent },
    codes: codes(secret),
    agent: humanPanel.agent.drawn,
    human: humanPanel.human,
  });
  check(
    'B8: "Only for me" opens the page again in a store of its own, takes the tab from the agent and hides its address and title',
    mineGuest.isDestroyed() &&
      secretCookie === '' &&
      inList?.human === true &&
      inList.url === '' &&
      inList.title === '' &&
      !inList.agent &&
      !humanPanel.agent.drawn &&
      humanPanel.human.on,
    JSON.stringify({ secretCookie, inList, humanPanel }),
  );
  check(
    'B8: in a tab "Only for me" text, shot, click and close are refused (5)',
    codes(secret) === '5,5,5,5',
    JSON.stringify(secret),
  );
  await hit(button(mine, 'human'));
  await until(() => hiddenGuest.isDestroyed());
  const backGuest = await guestOf(p, mine);
  await loaded(backGuest, url('home'));
  const backMark = await markOf(mine);
  check(
    'B8: turned off, "Only for me" gives the tab its common store back, without "For the agent"',
    (await cookie(backGuest)) === 'who=common' && backMark && !backMark.human && !backMark.agent,
    JSON.stringify({ cookie: await cookie(backGuest), backMark }),
  );

  // --- B8: `close`.
  const closeMine = await kermach(['close', '--tab', N]);
  const opened2 = await kermach(['open', url('agent-two')]);
  const second = (await strip()).at(-1);
  await show(second);
  await hit(button(second, 'agent'));
  await settled(
    () => markOf(second),
    (m) => m && !m.agent,
  );
  await hit(button(second, 'agent'));
  const again = await settled(
    () => markOf(second),
    (m) => m?.agent,
  );
  const closeTaken = await kermach(['close', '--tab', await n(second)]);
  const closeOwn = await kermach(['close']);
  const left = await settled(strip, (o) => !o.includes(agentTab));
  seen('close', { person: closeMine.code, taken: closeTaken.code, own: closeOwn.code, tabs: left.length });
  check(
    'B8: `close` closes only a tab of the agent: one of the person, and one taken back and given again, are refused (5)',
    closeMine.code === 5 &&
      opened2.code === 0 &&
      again.agent &&
      !again.byAgent &&
      closeTaken.code === 5 &&
      closeOwn.code === 0 &&
      left.join() === [shell, mine, second].join(),
    JSON.stringify({ closeMine, again, closeTaken, closeOwn, left }),
  );

  // --- B8: "Open in the Windows browser" of an empty tab.
  const empty = await personTab(p, '');
  await show(empty);
  const emptyPanel = await panel(empty);
  await hit(button(empty, 'out'));
  await sleep(300);
  check(
    'B8: "Open in the Windows browser" is off in an empty tab, and a press on it hands nothing to the system',
    emptyPanel.out.off && opened.length === 0,
    JSON.stringify({ out: emptyPanel.out, opened }),
  );
  await press(`${tabAt(empty)} .x`);

  // --- B8, the menu "⋯" (N14): what is in it, what is ticked, a press beside it.
  await show(mine);
  const menu = (page, sid) =>
    page.js(`(() => {
      const m = document.querySelector('${pane(sid)} .bvmenu:not(.bacts)');
      if (m.hidden) return null;
      return [...m.children].map((x) => [x.className.split(' ')[0], x.classList.contains('on'), x.textContent]);
    })()`);
  const openMenu = async (page, sid) => {
    // An open one is closed by the same button.
    if (await menu(page, sid)) {
      await page.hit(`${pane(sid)} input`);
      await settled(
        () => menu(page, sid),
        (m) => !m,
      );
    }
    await page.hit(button(sid, 'more'));
    return settled(
      () => menu(page, sid),
      (m) => !!m,
    );
  };
  const items = await openMenu(p, mine);
  seen('the menu', items);
  const kinds = (m) => (m || []).map(([k, on]) => `${k}${on ? '+' : ''}`).join();
  check(
    'B8: the menu "..." has the permission of the project, ticked, and the shared login, not ticked',
    kinds(items) === 'bvcap,bvperm+,bvshare',
    JSON.stringify(items),
  );
  await hit(`${pane(mine)} input`);
  const beside = await settled(
    () => menu(p, mine),
    (m) => !m,
  );
  check('B8: a press beside the menu "..." closes it', !!items && !beside, JSON.stringify(beside));
  await openMenu(p, mine);
  await hit(`${pane(mine)} .bvperm`);
  await until(() => permission()?.open === false);
  const turnedOff = await kermach(['open', url('fourth')]);
  const askedAgain = await settled(line, (x) => !!x);
  await js("window.kermach.settings.set({ lang: 'en' }).then(() => 0)");
  await settled(line, (x) => !!x && x.allow !== asked2.allow);
  const english = await openMenu(p, mine);
  seen('the menu in English', english);
  check(
    'B8: the permission turned off in the menu refuses the next `open` (5) and asks again',
    permission()?.open === false && turnedOff.code === 5 && !!askedAgain && kinds(english) === 'bvcap,bvperm,bvshare',
    JSON.stringify({ file: permission(), turnedOff, askedAgain, english }),
  );
  check(
    'B8: the words of the menu "..." follow the language',
    !!english && !!items && english.every(([, , text], i) => text && text !== items[i][2]),
    JSON.stringify(english),
  );
  await js("window.kermach.settings.set({ lang: 'ru' }).then(() => 0)");
  await settled(line, (x) => !!x && x.allow === asked2.allow);
  await hit(`${pane(mine)} .bvperm`);
  await until(() => permission()?.open === true);
  check(
    'B8: the permission turned on in the menu hides the question',
    permission()?.open === true && !(await settled(line, (x) => !x)),
    JSON.stringify(permission()),
  );

  // --- B9: the line "Agent: ...". The tab of the agent before it is closed: its number is another one now.
  N = await n(mine);
  await hit(button(mine, 'agent'));
  await settled(
    () => markOf(mine),
    (m) => m?.agent,
  );
  const say = () =>
    js(`(() => {
      const el = document.querySelector('${pane(mine)} .bnote');
      const box = document.querySelector('${pane(mine)} .bacts');
      return { line: el.hidden ? '' : el.textContent, mark: el.classList.contains('agentline'),
        list: !box || box.hidden ? null : [...box.children].map((x) => x.firstChild.textContent) };
    })()`);
  const guestNow = await guestOf(p, mine);
  await kermach(['click', '--css', '#b', '--tab', N]);
  const said1 = await settled(say, (x) => x.line.includes('#b'));
  await kermach(['fill', '--css', '#i', 'again', '--tab', N]);
  const said2 = await settled(say, (x) => x.line !== said1.line);
  await hit(`${pane(mine)} .bnote`);
  const listed = await settled(say, (x) => !!x.list);
  seen('the line of the agent', { first: said1, second: said2, list: listed.list });
  check(
    'B9: the line by the address says the last thing the agent did, and a press on it shows the list, the newest first',
    said1.line.startsWith('Агент: ') &&
      said2.line.startsWith('Агент: ') &&
      said2.line !== said1.line &&
      said2.mark &&
      listed.list?.length > 2 &&
      `Агент: ${listed.list[0]}` === said2.line &&
      `Агент: ${listed.list[1]}` === said1.line,
    JSON.stringify({ said1, said2, listed }),
  );
  await js(`for (let i = 1; i <= 25; i++) window.KermachBrowserAct(${guestNow.id}, 'step ' + i)`);
  const many = await settled(say, (x) => x.list?.length === 20);
  check(
    'B9: the list holds the last 20 things',
    many.list?.length === 20 && many.list[0] === 'step 25' && many.list[19] === 'step 6',
    JSON.stringify(many),
  );
  for (const type of ['mouseDown', 'mouseUp'])
    guestNow.sendInputEvent({ type, x: 200, y: 200, button: 'left', clickCount: 1 });
  const wiped = await settled(say, (x) => !x.line);
  check(
    'B9: a press of the person in the page takes the line and the list away',
    wiped.line === '' && !wiped.list,
    JSON.stringify(wiped),
  );

  // --- B9: the row of the tab has the ring of "working", which turns; it stands still where the system asks for less motion.
  const blink = () =>
    js(`(() => {
      const t = document.querySelector('${tabAt(mine)}');
      const ring = t.querySelector('.who .k-turn');
      const turns = !!ring && (getComputedStyle(ring).animationName !== 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches);
      return { busy: t.classList.contains('busy'), drawn: turns && ring.getClientRects().length > 0 };
    })()`);
  await settled(blink, (b) => !b.busy);
  const idle = await blink();
  // The clock is the page's: main tells it when a command begins and ends (KermachBrowserBusy), and the process of the
  // command may end a second or two later than that.
  await js(`(() => {
    const busy = window.KermachBrowserBusy;
    const log = (window.__icon = { ends: [], off: 0 });
    window.KermachBrowserBusy = (guest, on) => {
      const known = busy(guest, on);
      if (!on) log.ends.push(Date.now());
      return known;
    };
    let was = false;
    const watch = new MutationObserver(() => {
      const now = !!document.querySelector('${tabAt(mine)}')?.classList.contains('busy');
      if (was && !now) log.off = Date.now();
      was = now;
    });
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    window.__iconStop = () => { watch.disconnect(); window.KermachBrowserBusy = busy; };
  })()`);
  const icon = () => js('window.__icon');
  const short = kermach(['wait', '--ms', '300', '--tab', N]);
  const long = kermach(['wait', '--ms', '8000', '--tab', N]);
  const began = await settled(blink, (b) => b.busy);
  const [shortEnd] = (await settled(icon, (x) => x.ends.length > 0)).ends;
  await sleep(Math.max(0, shortEnd + 4800 - Date.now()));
  const between = { ...(await blink()), ends: (await icon()).ends.length };
  const waited = [await short, await long];
  const { ends, off: offAt } = await settled(icon, (x) => x.ends.length === 2 && x.off > x.ends[1]);
  await js('window.__iconStop()');
  const offAfter = offAt - ends[1];
  seen('the icon', { idle, began, between, codes: codes(waited), end: await blink() });
  check(
    'B9: the ring turns while a command runs, the end of the first of two does not stop it',
    !idle.busy && !idle.drawn && began.busy && began.drawn && between.busy && between.drawn && between.ends === 1,
    JSON.stringify({ idle, began, between }),
  );
  check(
    'B9: the icon stops 4 s after the last command',
    codes(waited) === '0,0' && ends.length === 2 && offAfter > 3900 && offAfter < 6500 && !(await blink()).busy,
    JSON.stringify({ ends, offAt, offAfter }),
  );
  // A command that begins and never ends. The limit is 60 s: only a timer of exactly 60000 ms is made short, and all others stay.
  const real = !!process.env.SMOKE_REAL_MINUTE;
  if (!real)
    await js(`(() => { const set = window.setTimeout; window.__minutes = 0; window.__unshort = () => { window.setTimeout = set; };
      window.setTimeout = (f, ms, ...rest) => { if (ms === 60000) window.__minutes++; return set(f, ms === 60000 ? 7000 : ms, ...rest); }; })()`);
  const startedAt = Date.now();
  await js(`window.KermachBrowserBusy(${guestNow.id}, true)`);
  const minutes = real ? 1 : await js('(window.__unshort(), window.__minutes)');
  await sleep(real ? 55000 : 5000);
  const lasts = await blink();
  await until(async () => !(await blink()).busy, 120);
  const took = Date.now() - startedAt;
  info(`the command without an end: ${real ? 'the real limit' : 'the limit made short'}, off after ${took} ms`);
  check(
    'B9: a command without an end stops blinking by its limit of 60 s',
    minutes === 1 && lasts.busy && !(await blink()).busy && (real ? took > 58000 && took < 64000 : took > 6500),
    JSON.stringify({ minutes, lasts, took }),
  );

  // --- B9: screenshots of a hidden tab.
  const styles = () =>
    js(
      `['visibility', 'opacity', 'pointer-events', 'z-index'].map((k) => document.querySelector('${pane(mine)}').style.getPropertyValue(k)).join()`,
    );
  const picture = (shot) => {
    const img = require('electron').nativeImage.createFromPath(String(shot.r?.path || ''));
    const { width, height } = img.getSize();
    const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    const [b, g, r] = img.toBitmap().subarray(at, at + 4);
    return { width, height, green: g > 150 && r < 80 && b < 90, own: same(path.dirname(String(shot.r.path)), TEMP) };
  };
  await show(shell);
  const box = await js(
    `(() => { const b = document.querySelector('${pane(mine)} webview').getBoundingClientRect(); return [b.width, b.height].map(Math.round); })()`,
  );
  /**
   * What the styles of the hidden tab were while `what` ran, and what its visibility came to while they were on: a rule of
   * the page may be stronger than a style of the element, and then the tab is not drawn.
   */
  const during = async (what) => {
    const got = new Set();
    const came = new Set();
    let over = false;
    const result = what().finally(() => (over = true));
    while (!over) {
      const [set, visibility] = await js(
        `(() => { const el = document.querySelector('${pane(mine)}'); return [['visibility', 'opacity', 'pointer-events', 'z-index'].map((k) => el.style.getPropertyValue(k)).join(), getComputedStyle(el).visibility]; })()`,
      );
      got.add(set);
      if (set === 'visible,0,none,-1') came.add(visibility);
      await sleep(20);
    }
    return { result: await result, got: [...got], came: [...came] };
  };
  const one = await during(() => kermach(['shot', '--tab', N]));
  const pic = one.result.code === 0 && picture(one.result);
  const afterOne = await styles();
  seen('a screenshot of a hidden tab', {
    code: one.result.code,
    green: pic.green,
    styles: one.got,
    came: one.came,
    after: afterOne,
  });
  check(
    'B9: a screenshot of a hidden tab has its page; meanwhile the tab is drawn but not seen, and then the styles are gone',
    one.result.code === 0 &&
      pic.green &&
      pic.own &&
      pic.width > 100 &&
      pic.height > 100 &&
      one.got.includes('visible,0,none,-1') &&
      one.came.join() === 'visible' &&
      afterOne === ',,,' &&
      (await current()) === shell,
    JSON.stringify({ one, pic, box, afterOne }),
  );
  const both = await Promise.all([kermach(['shot', '--tab', N]), kermach(['shot', '--full', '--tab', N])]);
  const counted = [];
  for (const on of [true, true, false, false]) {
    await js(`window.KermachBrowserReveal(${guestNow.id}, ${on})`);
    counted.push((await styles()) === 'visible,0,none,-1');
  }
  const full = both[1].code === 0 && picture(both[1]);
  seen('two screenshots', { codes: codes(both), counted, after: await styles() });
  check(
    'B9: two screenshots of one tab at once both come, and the styles go with the last one',
    codes(both) === '0,0' &&
      full.green &&
      full.height > pic.height &&
      counted.join() === 'true,true,true,false' &&
      (await styles()) === ',,,',
    JSON.stringify({ both, full, counted }),
  );
  // The person selects the tab during the screenshot.
  const shooting = kermach(['shot', '--tab', N]);
  const chosen = await js(`new Promise((resolve) => {
    const el = document.querySelector('${pane(mine)}');
    const look = () => ['visibility', 'opacity', 'pointer-events', 'z-index'].map((k) => el.style.getPropertyValue(k)).join();
    const from = Date.now();
    const t = setInterval(() => {
      if (look() !== 'visible,0,none,-1') { if (Date.now() - from > 8000) { clearInterval(t); resolve(null); } return; }
      clearInterval(t);
      document.querySelector('${tabAt(mine)}').click();
      setTimeout(() => resolve({ styles: look(), on: el.classList.contains('on') }), 60);
    }, 5);
  })`);
  const shotChosen = await shooting;
  seen('a tab chosen during its screenshot', { ...chosen, code: shotChosen.code, after: await styles() });
  check(
    'B9: a tab that the person selects during its screenshot is seen at once',
    !!chosen && chosen.on && chosen.styles === ',,,' && shotChosen.code === 0 && (await styles()) === ',,,',
    JSON.stringify({ chosen, shotChosen }),
  );

  // --- B8: "Shared login with other projects", between the windows of two projects.
  await guestNow.executeJavaScript("document.cookie = 'login=first; max-age=3600; path=/'; 0");
  fs.mkdirSync(SECOND, { recursive: true });
  // Its window would open with the question about the folder (trust-next.cjs).
  trustFolders(DATA, SECOND);
  // The second project is opened as a second start of the program opens one: by its own request to the first.
  const channel = require(path.join(ROOT, 'dist', 'main', 'single-instance.js')).channelPath(DATA);
  await new Promise((resolve, reject) => {
    const s = net.connect(channel, () => s.write(`${JSON.stringify({ project: SECOND })}\n`));
    s.on('data', () => s.destroy());
    s.on('error', reject);
    s.on('close', resolve);
  });
  const q = await openWindow(w);
  check('the window of a second project is open', !!q && !q.w.isVisible());
  const theirs = await personTab(q, url('theirs'));
  const theirGuest = await guestOf(q, theirs);
  const shareIn = async (page, sid) => {
    await openMenu(page, sid);
    const g = await guestOf(page, sid);
    await page.hit(`${pane(sid)} .bvshare`);
    await until(() => g.isDestroyed(), 150);
    const now = await guestOf(page, sid);
    await until(() => now && !now.isLoading() && now.getURL() !== '');
    return { recreated: g.isDestroyed(), cookie: await cookie(now), menu: kinds(await openMenu(page, sid)) };
  };
  const apart = await cookie(theirGuest);
  const inFirst = await shareIn(p, mine);
  await theirGuest.reload();
  await sleep(200);
  await until(() => !theirGuest.isLoading());
  const stillApart = await cookie(theirGuest);
  const inSecond = await shareIn(q, theirs);
  seen('the shared login', { apart, inFirst, stillApart, inSecond });
  check(
    'B8: "Shared login" opens the page again in the shared store, with the login the project had',
    inFirst.recreated && inFirst.cookie.includes('login=first') && inFirst.menu === 'bvcap,bvperm+,bvshare+',
    JSON.stringify(inFirst),
  );
  check(
    'B8: a second project sees the login only once its own "Shared login" is on',
    apart === '' &&
      stillApart === '' &&
      inSecond.recreated &&
      inSecond.cookie.includes('login=first') &&
      inSecond.menu === 'bvcap,bvperm,bvshare+',
    JSON.stringify({ apart, stillApart, inSecond }),
  );
  // "Only for me" in a project with the shared login: a store of its own again, without that login.
  const commonGuest = await guestOf(p, mine);
  await commonGuest.executeJavaScript("document.cookie = 'only=shared; max-age=3600; path=/'; 0");
  await hit(`${pane(mine)} input`);
  await hit(button(mine, 'human'));
  await until(() => commonGuest.isDestroyed());
  const mineOnly = await guestOf(p, mine);
  await loaded(mineOnly, url('home'));
  const onlyCookie = await cookie(mineOnly);
  await hit(button(mine, 'human'));
  await until(() => mineOnly.isDestroyed());
  const commonAgain = await guestOf(p, mine);
  await loaded(commonAgain, url('home'));
  const againCookie = await cookie(commonAgain);
  seen('only for me with the shared login', { onlyCookie, againCookie });
  check(
    'B8: with "Shared login" on, a tab "Only for me" is in another store and has no cookie of the shared one',
    commonGuest.isDestroyed() && onlyCookie === '' && againCookie.includes('only=shared'),
    JSON.stringify({ onlyCookie, againCookie }),
  );
  // Turned off: the store of the project, where what was put into the shared one is not; the other project stays in it.
  const off = await shareIn(p, mine);
  const otherStays = await cookie(await guestOf(q, theirs));
  seen('the shared login turned off', { off, otherStays });
  check(
    'B8: "Shared login" turned off gives the tab the store of its project back, and the menu has no tick',
    off.recreated &&
      off.cookie.includes('login=first') &&
      !off.cookie.includes('only=shared') &&
      off.menu === 'bvcap,bvperm+,bvshare' &&
      otherStays.includes('only=shared'),
    JSON.stringify({ off, otherStays }),
  );
  q.w.close();
  await until(() => q.w.isDestroyed());

  // --- The command from a real tab "Terminal" of the page: what main puts into its environment.
  if (WIN) {
    const out = path.join(PROJECT, 'from-tab.txt');
    const were = await strip();
    const from = Date.now();
    await pick('addShell');
    const terminal = (await settled(strip, (o) => o.length === were.length + 1)).find((sid) => !were.includes(sid));
    await d.own(terminal, from);
    await until(async () => prompted(String((await d.c.request('read', { sid: terminal })).text)), 300);
    // The channel first: with another one in the environment nothing is run.
    const line1 = `if ($env:KERMACH_BROWSER_PIPE -eq '${pipe}') { kermach browser tabs --json | Out-File -Encoding utf8 '${out}'; "code $LASTEXITCODE" | Out-File -Append -Encoding utf8 '${out}' } else { 'another channel' | Out-File -Encoding utf8 '${out}' }`;
    await d.c.request('write', { sid: terminal, data: `${line1}\r` });
    const text = await until(() => {
      const t = fs.readFileSync(out, 'utf8');
      return /code \d+|another channel/.test(t) && t;
    }, 200);
    const told = String(text);
    check(
      'B8: in a real tab "Terminal" of the project the command reaches the window and lists its tabs',
      /code 0/.test(told) && told.includes(url('home')) && !told.includes('another channel'),
      told.slice(0, 600),
    );
  }
  info(`the commands: ${commands}`);
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
};

run(steps);
