// The browser in the project window, live (Migration 05 S8, request 4): the views of a site tab, the developer panel,
// downloads, "Screenshot", "Pick element" and their tooltips. No window is shown: the editor of the screenshot is a window whose `show` is replaced
// (browser-common.cjs), and the developer panel of a site is not opened.
// Usage: electron test/smoke/browser-views.cjs     (env: SMOKE_DATA, SMOKE_TEMP, SMOKE_PIPE, SMOKE_OUT, SMOKE_PROJECT,
// SMOKE_NODE, SMOKE_PHASE; TEMP and TMP are SMOKE_TEMP)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  app,
  webContents,
  BrowserWindow,
  ipcMain,
  check,
  info,
  sleep,
  until,
  settled,
  mainLog,
  run,
  DATA,
} = require('./browser-common.cjs');
const { straight } = require('./corners.cjs');

// Before anything of the program: the three folders it writes to are folders of this run, or the run ends here. The
// program removes old pictures of the temporary folder, and a download ends in "Downloads".
const TEMP = String(process.env.SMOKE_TEMP || '');
const DOWNLOADS = path.join(DATA, 'downloads');
fs.mkdirSync(DOWNLOADS, { recursive: true });
app.setPath('downloads', DOWNLOADS);
const real = (p) => {
  try {
    return fs.realpathSync.native(p).toLowerCase();
  } catch {
    return `no folder ${p}`;
  }
};
const folders = [
  ['os.tmpdir', os.tmpdir(), TEMP],
  ['temp of the app', app.getPath('temp'), TEMP],
  ['downloads of the app', app.getPath('downloads'), DOWNLOADS],
].filter(([, got, wanted]) => !wanted || real(got) !== real(wanted));
if (folders.length) {
  fs.writeFileSync(String(process.env.SMOKE_OUT), `FAIL a folder is not one of this run: ${JSON.stringify(folders)}\n`);
  app.exit(1);
  process.exit(1);
}

// The catalogue of agents looks for programs on PATH: two that take pictures are there on every machine.
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

/** The reads of the catalogue by the page and the time of each; the next one fails when `failNext` is set. */
const catalogue = { reads: 0, at: [], failNext: false };
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) =>
  handle(
    channel,
    channel === 'agents:list'
      ? (...args) => {
          catalogue.reads++;
          catalogue.at.push(performance.now());
          if (!catalogue.failNext) return fn(...args);
          catalogue.failNext = false;
          throw new Error('not now');
        }
      : fn,
  );

const seen = (name, value) => info(`seen ${name}: ${JSON.stringify(value)}`);
const files = (dir, start) => fs.readdirSync(dir).filter((n) => n.startsWith(start));

const steps = async (p, d) => {
  const { js, wc, press, hit } = p;
  /** The answers of /big that are not ended: the step cuts their connection. */
  const held = [];
  let bigs = 0;
  const server = require('http').createServer((q, res) => {
    res.setHeader('cache-control', 'no-store');
    const name = String(q.url).slice(1) || 'root';
    if (name.endsWith('.txt')) {
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment' });
      return res.end('the text of the file');
    }
    if (name === 'big.bin') {
      if (++bigs > 1) return q.socket.destroy();
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': 'attachment',
        'content-length': 8000000,
      });
      res.write(Buffer.alloc(200000, 1));
      return held.push(q.socket);
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(
      `<meta name="viewport" content="width=device-width"><title>page ${name}</title><body style="background:#00c000"><button id="target" style="width:200px;height:60px">Pick me</button><p>${name}</p>`,
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = (name) => `http://127.0.0.1:${server.address().port}/${name}`;

  const strip = () => js("[...document.querySelectorAll('#tabs .tab')].map((t) => t.dataset.sid)");
  const pane = (sid) => `#panes > .pane[data-sid="${sid}"]`;
  const show = async (sid) => {
    await press(`#tabs .tab[data-sid="${sid}"]`);
    await until(() => js(`document.querySelector('#tabs .tab.on').dataset.sid === '${sid}'`));
    await sleep(200);
  };
  const button = (sid, name) => `${pane(sid)} [data-b="${name}"]`;
  const title = (sid, name) => js(`document.querySelector('${button(sid, name)}').title`);
  const isOn = (sid, name) => js(`document.querySelector('${button(sid, name)}').classList.contains('on')`);
  /** The line by the address; empty when it is hidden. */
  const line = (sid) =>
    js(
      `(() => { const n = document.querySelector('${pane(sid)} .bnote'); return !n || n.hidden ? '' : n.textContent; })()`,
    );
  const lineAs = (sid, re) =>
    settled(
      () => line(sid),
      (t) => re.test(t),
    );
  const hush = (sid) =>
    js(`(() => { const n = document.querySelector('${pane(sid)} .bnote'); n.textContent = ''; n.hidden = true; })()`);
  const guestOf = async (sid) => {
    const id = await until(() =>
      js(
        `(() => { try { return document.querySelector('${pane(sid)} webview').getWebContentsId(); } catch { return 0; } })()`,
      ),
    );
    return id ? webContents.fromId(id) : null;
  };
  const loaded = (guest, address) => until(() => guest && guest.getURL() === address && !guest.isLoading());
  /** A new site tab with the page `name`; `asked` is the time just before the window is asked to open it. */
  const site = async (name) => {
    const before = await strip();
    const asked = performance.now();
    await js(`window.KermachBrowserOpen('${url(name)}')`);
    const now = await settled(strip, (o) => o.some((s) => !before.includes(s)));
    const sid = now.find((s) => !before.includes(s)) || '';
    const guest = await guestOf(sid);
    await loaded(guest, url(name));
    return { sid, guest, asked };
  };
  const key = (target, keyCode, modifiers = []) => {
    target.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    target.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  };

  const shell = await d.tab('shell', 'shell');
  await until(() => js(`!!document.querySelector('${pane(shell)} .xterm')`));
  const pics = await js('window.kermach.agents.list().then((a) => a.filter((x) => x.pics).map((x) => x.title))');
  const named = (text) => pics.length > 0 && pics.every((t) => text.includes(t));

  // B13. No agent in the window. The early read of the catalogue fails; a hover reads it again.
  await sleep(2500);
  const atStart = catalogue.reads;
  catalogue.failNext = true;
  const tab = await site('a');
  const generic = await title(tab.sid, 'shot');
  await until(() => catalogue.reads > atStart, 50);
  await sleep(500);
  // Counted from the opening, not from the end of the load: on a slow machine the page may load for longer than 2 s. The
  // window starts its timer after `asked`, so the time is never under 2000 ms.
  const early = {
    reads: catalogue.reads - atStart,
    after: Math.round(catalogue.at[atStart] - tab.asked),
    shot: await title(tab.sid, 'shot'),
  };
  await js(`document.querySelector('${button(tab.sid, 'shot')}').dispatchEvent(new MouseEvent('mouseenter'))`);
  const shotTitle = await settled(() => title(tab.sid, 'shot'), named);
  const pickTitle = await title(tab.sid, 'pick');
  seen('tooltips', { pics, atStart, generic, early: { ...early, after: early.after >= 2000 }, shotTitle, pickTitle });
  info(`the catalogue was read ${early.after} ms after the site tab was asked for`);
  check(
    'B13: the catalogue is not read for the tooltips when the site tab opens, only 2 s later, and once',
    early.reads === 1 && early.after >= 2000 && !named(generic),
    JSON.stringify({ early, generic }),
  );
  check(
    'B13: after a read that failed, a hover reads again, and the tooltips of "Screenshot" and "Pick element" name the agents',
    !named(early.shot) && named(shotTitle) && named(pickTitle) && catalogue.reads - atStart === 2,
    JSON.stringify({ early, shotTitle, pickTitle }),
  );

  // B5 with no agent.
  await press(button(tab.sid, 'shot'));
  const noShot = await lineAs(tab.sid, /некуда/);
  await hush(tab.sid);
  await press(button(tab.sid, 'pick'));
  const noPick = await lineAs(tab.sid, /некуда/);
  seen('no agent', { noShot, noPick });
  check(
    'B5: with no agent in the window "Screenshot" and "Pick element" say that there is nowhere to paste',
    /снимок некуда/.test(noShot) &&
      /описание некуда/.test(noPick) &&
      named(noShot) &&
      files(TEMP, 'kermach-paste').length === 0,
    JSON.stringify({ noShot, noPick }),
  );
  await hush(tab.sid);

  // B3. The views.
  const viewBox = () =>
    js(`(() => {
      const box = document.querySelector('${pane(tab.sid)} .bview');
      const view = box.querySelector('webview');
      const b = box.getBoundingClientRect();
      const v = view.getBoundingClientRect();
      return { width: Math.round(v.width), height: Math.round(v.height), left: Math.round(v.left - b.left), top: Math.round(v.top - b.top),
        boxWidth: Math.round(b.width), boxHeight: Math.round(b.height), scrollWidth: box.scrollWidth, scrollHeight: box.scrollHeight,
        clientWidth: box.clientWidth, clientHeight: box.clientHeight };
    })()`);
  const zoom = wc.getZoomFactor();
  const sized = (w, h) => (v) => Math.abs(v.width - w / zoom) <= 1 && Math.abs(v.height - h / zoom) <= 1;
  // What main emulates for a view (applyView): the screen of the page and, for the two phones, the userAgent. The layout
  // width of the page is not asked of "Mobile" and "Tablet": it was 980 on both pages, for a page with width=device-width.
  const inner = () => tab.guest.executeJavaScript('screen.width');
  const agentOf = () => tab.guest.executeJavaScript('navigator.userAgent');
  const centred = (v) => Math.abs(v.left - (v.clientWidth - v.width) / 2) <= 2 && v.top === 0;
  const desktop = await viewBox();
  await hit(button(tab.sid, 'mobile'));
  const mobile = await settled(viewBox, sized(390, 844));
  const mobileInner = await settled(inner, (w) => w === 390);
  seen('mobile', { desktop, mobile, mobileInner });
  check(
    'B3: "Mobile" gives the page the size of the setting, centred, and the tab scrolls to what does not fit',
    sized(390, 844)(mobile) &&
      centred(mobile) &&
      mobileInner === 390 &&
      /iPhone/.test(await agentOf()) &&
      mobile.scrollHeight > mobile.clientHeight,
    JSON.stringify({ mobile, mobileInner }),
  );
  await tab.guest.loadURL(url('b')).catch(() => {});
  await loaded(tab.guest, url('b'));
  const onB = { box: await viewBox(), inner: await settled(inner, (w) => w === 390) };
  check(
    'B3: a new page of the tab is in the same view',
    sized(390, 844)(onB.box) && onB.inner === 390,
    JSON.stringify(onB),
  );
  await hit(button(tab.sid, 'tablet'));
  const tablet = await settled(viewBox, sized(820, 1180));
  const tabletInner = await settled(inner, (w) => w === 820);
  seen('tablet', { tablet, tabletInner });
  check(
    'B3: "Tablet" has its size, and a view wider than the tab scrolls in both directions and is not shrunk',
    sized(820, 1180)(tablet) &&
      tabletInner === 820 &&
      /iPad/.test(await agentOf()) &&
      tablet.scrollHeight > tablet.clientHeight &&
      (tablet.width <= tablet.boxWidth ? centred(tablet) : tablet.scrollWidth > tablet.clientWidth),
    JSON.stringify({ tablet, tabletInner }),
  );
  const views = (custom) =>
    js(`window.kermach.plugin.call('browser', 'browser:views-set', ${JSON.stringify({ custom })}).then(() => 0)`);
  await views([{ id: 'narrow', name: 'Узкий', width: 500, height: 300 }]);
  await hit(button(tab.sid, 'more'));
  const item = `${pane(tab.sid)} .bvitem[data-v="c:narrow"]`;
  const words = await until(() => js(`(document.querySelector('${item}') || {}).textContent || ''`));
  await straight(wc, check, 'the menu of the views', `${pane(tab.sid)} .bvmenu`);
  await hit(item);
  const custom = await settled(viewBox, sized(500, 300));
  const customInner = await settled(inner, (w) => Math.abs(w - 500) <= 1);
  seen('custom', { words, custom, customInner });
  check(
    'B3: a size of one\'s own stands in the menu "..." and a click with the mouse gives it to the tab',
    words.includes('Узкий') &&
      words.includes('500 × 300') &&
      sized(500, 300)(custom) &&
      centred(custom) &&
      Math.abs(customInner - 500) <= 1 &&
      !/iPhone|iPad/.test(await agentOf()),
    JSON.stringify({ words, custom, customInner }),
  );
  await views([{ id: 'narrow', name: 'Узкий', width: 600, height: 320 }]);
  const changed = await settled(viewBox, sized(600, 320));
  check(
    'B3: a change of the size in the settings resizes the open tab',
    sized(600, 320)(changed),
    JSON.stringify(changed),
  );
  await views([]);
  const gone = await settled(viewBox, (v) => v.width === desktop.width && v.height === desktop.height);
  check(
    'B3: a tab whose size was deleted returns to "Desktop"',
    gone.width === desktop.width && gone.height === desktop.height && (await isOn(tab.sid, 'desktop')),
    JSON.stringify({ gone, desktop }),
  );

  // B4. The developer panel of a site is a window of the system, which a hidden run cannot keep off the screen (a hidden
  // window given to setDevToolsWebContents did not take it): the three calls of the page are replaced and counted.
  const panel = (guest) => {
    const calls = [];
    let opened = false;
    guest.openDevTools = () => ((opened = true), calls.push('open'));
    guest.closeDevTools = () => ((opened = false), calls.push('close'));
    guest.isDevToolsOpened = () => opened;
    return calls;
  };
  await loaded(tab.guest, url('b'));
  const calls = panel(tab.guest);
  await press(button(tab.sid, 'dev'));
  await settled(
    () => calls.join(),
    (c) => c === 'open',
  );
  await press(button(tab.sid, 'dev'));
  await settled(
    () => calls.join(),
    (c) => c === 'open,close',
  );
  seen('developer panel', { calls });
  check(
    'B4: the button asks for the developer panel of the page, and a second press asks to close it',
    calls.join() === 'open,close',
    calls.join(),
  );
  const second = await site('panel');
  const calls2 = panel(second.guest);
  await press(button(second.sid, 'dev'));
  await settled(
    () => calls2.join(),
    (c) => c === 'open',
  );
  second.guest.focus();
  key(second.guest, 'W', ['control', 'shift']);
  const closed = await until(() => second.guest.isDestroyed());
  check(
    'B4: closing a tab with its developer panel asked for destroys the page',
    calls2.join() === 'open' && !!closed,
    JSON.stringify({ calls2, closed }),
  );
  await show(tab.sid);

  // B10. Downloads. The runner reads the error output of this phase; this line shows that it was kept.
  process.stderr.write('views: the error output is kept\n');
  const answer = (sid, yes) => press(`${pane(sid)} .bnote [data-dl="${yes}"]`);
  const temps = () => files(TEMP, 'kermach-dl-').length;
  /** What the temporary folders of downloads hold: printed with a failed check. */
  // A folder can go between the listing and the reading of it: then its code stands in place of the names.
  const kept = () =>
    files(TEMP, 'kermach-dl-').map((n) => {
      try {
        return `${n}: ${fs.readdirSync(path.join(TEMP, n)).join(', ')}`;
      } catch (e) {
        return `${n}: ${e.code}`;
      }
    });
  /** With a folder still there, what the program wrote about the browser last: printed with a failed check. */
  const wrote = () =>
    temps()
      ? mainLog()
          .filter((l) => l.includes('браузер:'))
          .slice(-15)
      : undefined;
  /**
   * Stands after each check of a download, and says something only when a folder is still there (every one of those checks
   * is red then). About each folder: when it was made and last written, counted from the start of the step (below zero: the
   * folder is older than the step) and from the answer; how long ago the answer was; and what removing the folder gives
   * right now. Gone: nobody holds it any more. A code: it is still held, or not empty. The removal comes after the FAIL
   * line, so a folder of this step does not turn the next steps red.
   * `begun` is the start of the step, `answered` the moment of what should have removed the folder.
   */
  const leftBehind = (begun, answered) => {
    if (!temps()) return;
    const sinceAnswer = Date.now() - answered;
    const left = files(TEMP, 'kermach-dl-').map((n) => {
      const dir = path.join(TEMP, n);
      const one = { folder: n };
      try {
        const at = fs.statSync(dir);
        Object.assign(one, {
          madeAfterStart: Math.round(at.birthtimeMs - begun),
          madeAfterAnswer: Math.round(at.birthtimeMs - answered),
          writtenAfterAnswer: Math.round(at.mtimeMs - answered),
        });
        fs.rmdirSync(dir);
        one.rmdir = 'removed';
      } catch (e) {
        one.rmdir = e.code;
      }
      return one;
    });
    info(`B10 left after the FAIL: ${JSON.stringify({ sinceAnswer, left })}`);
  };
  /** Another program opens the file and does not let it be deleted for `ms`, as an antivirus does. Resolves once it holds. */
  const hold = (file, ms) =>
    new Promise((held, failed) => {
      const script = `$f=[IO.File]::Open('${file.replace(/'/g, "''")}','Open','Read','ReadWrite'); [Console]::Out.WriteLine('held'); Start-Sleep -Milliseconds ${ms}; $f.Close()`;
      const p = require('child_process').spawn('powershell.exe', ['-NoProfile', '-Command', script], {
        cwd: TEMP,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const late = setTimeout(() => {
        p.kill();
        failed(new Error('the holder of the file did not say "held" in 30 s'));
      }, 30000);
      p.stdout.once('data', () => {
        clearTimeout(late);
        held(true);
      });
      const gone = (why) => {
        clearTimeout(late);
        failed(new Error(`the holder of the file ${why}`));
      };
      p.once('error', (e) => gone(`did not start: ${e.message}`));
      p.once('exit', (code) => gone(`ended with ${code}`));
    });
  const start = (guest, name) => guest.executeJavaScript(`location.href = '/${name}'; 0`);
  let begun = Date.now();
  await start(tab.guest, 'yes.txt');
  const ask = await lineAs(tab.sid, /Сохранить в/);
  await straight(wc, check, 'the question of a download', `${pane(tab.sid)} .bnote`);
  const before = fs.readdirSync(DOWNLOADS);
  const waiting = temps();
  let answered = Date.now();
  await answer(tab.sid, 'yes');
  const saved = await lineAs(tab.sid, /Загружено/);
  const content = await until(() => fs.readFileSync(path.join(DOWNLOADS, 'yes.txt'), 'utf8'));
  await until(() => temps() === 0);
  seen('download saved', { ask, saved });
  check(
    'B10: a file waits for the answer in the temporary folder, and "Save" puts it into Downloads and says so',
    /yes\.txt/.test(ask) &&
      !before.includes('yes.txt') &&
      waiting === 1 &&
      /yes\.txt/.test(saved) &&
      content === 'the text of the file' &&
      temps() === 0,
    JSON.stringify({ ask, before, waiting, saved, temps: temps(), kept: kept(), log: wrote() }),
  );
  leftBehind(begun, answered);
  await hush(tab.sid);
  begun = Date.now();
  await start(tab.guest, 'no.txt');
  await lineAs(tab.sid, /Сохранить в/);
  const waits = temps();
  answered = Date.now();
  await answer(tab.sid, 'no');
  const refused = await lineAs(tab.sid, /отменена/);
  await until(() => temps() === 0);
  seen('download refused', { waits, refused });
  check(
    'B10: "Do not save" leaves no file in Downloads and none in the temporary folder',
    waits === 1 && /no\.txt/.test(refused) && !fs.existsSync(path.join(DOWNLOADS, 'no.txt')) && temps() === 0,
    JSON.stringify({ waits, refused, temps: temps(), kept: kept(), log: wrote() }),
  );
  leftBehind(begun, answered);
  await hush(tab.sid);
  begun = Date.now();
  await start(tab.guest, 'held.txt');
  await lineAs(tab.sid, /Сохранить в/);
  const [folder] = files(TEMP, 'kermach-dl-');
  const inFolder = await until(() => fs.existsSync(path.join(TEMP, folder, 'held.txt')));
  const holds = !!inFolder && (await hold(path.join(TEMP, folder, 'held.txt'), 1500));
  answered = Date.now();
  await answer(tab.sid, 'no');
  await lineAs(tab.sid, /отменена/);
  await until(() => temps() === 0);
  check(
    'B10: the temporary folder goes even while another program holds the file for a moment',
    holds && temps() === 0,
    JSON.stringify({ holds, temps: temps(), kept: kept(), log: wrote() }),
  );
  leftBehind(begun, answered);
  await hush(tab.sid);
  begun = Date.now();
  await start(tab.guest, 'big.bin');
  await lineAs(tab.sid, /Сохранить в/);
  await answer(tab.sid, 'yes');
  const going = await lineAs(tab.sid, /Загружается/);
  await sleep(500);
  answered = Date.now();
  for (const s of held) s.destroy();
  const broken = await lineAs(tab.sid, /прервал|отменена/);
  await sleep(1000);
  const after = await line(tab.sid);
  await until(() => temps() === 0);
  const asks = () => js(`document.querySelectorAll('${pane(tab.sid)} .bnote [data-dl]').length`);
  seen('download cut', { going, broken, after, bigs });
  check(
    'B10: a connection cut in the middle of a file says so by the address, with no question left and no file',
    /big\.bin/.test(broken) &&
      /прервал/.test(broken) &&
      (await asks()) === 0 &&
      !fs.existsSync(path.join(DOWNLOADS, 'big.bin')) &&
      temps() === 0,
    JSON.stringify({ broken, after, temps: temps(), kept: kept(), log: wrote() }),
  );
  leftBehind(begun, answered);
  const third = await site('third');
  begun = Date.now();
  await start(third.guest, 'left.txt');
  await lineAs(third.sid, /Сохранить в/);
  const pending = temps();
  third.guest.focus();
  answered = Date.now();
  key(third.guest, 'W', ['control', 'shift']);
  await until(() => temps() === 0);
  const said = await until(() => mainLog().find((l) => l.includes('left.txt') && l.includes('вкладка закрыта')));
  check(
    'B10: closing the tab while the question stands cancels the download',
    pending === 1 && temps() === 0 && !!said && !fs.existsSync(path.join(DOWNLOADS, 'left.txt')),
    JSON.stringify({ pending, temps: temps(), kept: kept(), log: wrote(), said: !!said }),
  );
  leftBehind(begun, answered);

  // A tab closed as soon as its download starts: Chromium has not yet moved the file into the temporary folder (#362).
  begun = Date.now();
  let downloads = 0;
  for (let i = 0; i < 20; i++) {
    const cut = await site(`cut${i}`);
    // Added after the program's listener, so the program already waits for the answer about this download.
    cut.guest.session.once('will-download', () => {
      downloads++;
      setImmediate(() => key(cut.guest, 'W', ['control', 'shift']));
    });
    cut.guest.focus();
    await start(cut.guest, 'left.txt');
    await until(async () => !(await strip()).includes(cut.sid));
  }
  answered = Date.now();
  // A folder that came back is removed again within half a second: two looks, a second apart.
  await until(() => temps() === 0, 120);
  await sleep(1000);
  await until(() => temps() === 0, 20);
  check(
    'B10: tabs closed as their downloads start leave no temporary folder',
    downloads === 20 && temps() === 0,
    JSON.stringify({ downloads, temps: temps(), kept: kept() }),
  );
  leftBehind(begun, answered);

  // B5. Two agents: the one selected last takes the picture and the description.
  const nameOne = `one-${process.env.SMOKE_PHASE}`;
  const nameTwo = `two-${process.env.SMOKE_PHASE}`;
  const one = await d.tab(nameOne, 'claude');
  const two = await d.tab(nameTwo, 'claude');
  for (const sid of [one, two]) await until(() => js(`!!document.querySelector('${pane(sid)} .xterm')`));
  const editor = () =>
    BrowserWindow.getAllWindows().find(
      (w) => !w.isDestroyed() && w.webContents.getURL().endsWith('browser/editor.html'),
    );
  const ready = () =>
    until(async () => {
      const w = editor();
      return (
        w &&
        !w.webContents.isLoading() &&
        (await w.webContents.executeJavaScript(
          "!document.getElementById('send').disabled && document.getElementById('view').width > 50",
        )) &&
        w
      );
    });
  const from = async (agent) => {
    await show(agent);
    await show(tab.sid);
  };
  const pasted = (name) =>
    d
      .got(name)
      .split(String.fromCharCode(27))
      .map((x) => x.replace(/^\[20[01]~/, ''));
  const onTab = () => js("document.querySelector('#tabs .tab.on').dataset.sid");

  await from(one);
  await hush(tab.sid);
  await press(button(tab.sid, 'shot'));
  let w = await ready();
  const visible = !!w && w.isVisible();
  if (w) await straight(w.webContents, check, 'the window that edits a snapshot', 'body');
  await press(button(tab.sid, 'shot'));
  const again = await lineAs(tab.sid, /уже открыт/);
  await hush(tab.sid);
  if (w) key(w.webContents, 'Escape');
  const closedByEsc = await until(() => !editor());
  await sleep(500);
  const quiet = {
    line: await line(tab.sid),
    one: d.got(nameOne),
    two: d.got(nameTwo),
    files: files(TEMP, 'kermach-paste').length,
  };
  seen('screenshot cancelled', { again, quiet });
  check(
    'B5: a second "Screenshot" while the editor is open says that it is open',
    /уже открыт/.test(again) && !visible,
    JSON.stringify({ again, visible }),
  );
  check(
    'B5: Esc in the editor cancels without a line, a file or a word to an agent',
    !!closedByEsc && quiet.line === '' && !quiet.one && !quiet.two && quiet.files === 0,
    JSON.stringify(quiet),
  );
  const shoot = async (agent, name) => {
    await from(agent);
    await press(button(tab.sid, 'shot'));
    w = await ready();
    if (w) key(w.webContents, 'Return');
    await until(() => d.got(name).includes('.png'));
    await sleep(300);
    const file =
      pasted(name)
        .map((x) => x.trim())
        .find((x) => x.endsWith('.png')) || '';
    return { file, on: (await onTab()) === agent, enter: d.got(name).includes('\r') };
  };
  const first = await shoot(one, nameOne);
  const otherAtFirst = d.got(nameTwo);
  const oneAtFirst = d.got(nameOne);
  const next = await shoot(two, nameTwo);
  seen('screenshots', { first: { ...first, file: !!first.file }, next: { ...next, file: !!next.file } });
  // The picture is the visible part of the page: its green background in the middle, and the sides of the tag of the page
  // taken as many times (the scale of the screen) in both directions.
  const shown = await js(
    `(() => { const b = document.querySelector('${pane(tab.sid)} webview').getBoundingClientRect(); return { width: b.width, height: b.height }; })()`,
  );
  const picture = (f) => {
    const img = require('electron').nativeImage.createFromPath(f);
    const { width, height } = img.getSize();
    const i = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    const [blue, green, red] = img.toBitmap().subarray(i, i + 4);
    const times = [width / shown.width, height / shown.height];
    return {
      width,
      height,
      green: green > 150 && red < 80 && blue < 90,
      whole: times[0] >= 0.99 && Math.abs(times[0] - times[1]) < 0.02,
    };
  };
  const ours = (f) => {
    if (!f || !fs.existsSync(f) || real(path.dirname(f)) !== real(TEMP)) return false;
    const p = picture(f);
    seen('the picture', { ...p, shown });
    return p.green && p.whole;
  };
  check(
    'B5: Enter in the editor writes a PNG to the temporary folder, pastes its path into the agent selected last with no Enter, and shows that agent',
    ours(first.file) && first.on && !first.enter && otherAtFirst === '',
    JSON.stringify({ first, otherAtFirst }),
  );
  check(
    'B5: with the other agent selected last the picture goes to it, and the first one gets nothing more',
    ours(next.file) && next.on && !next.enter && d.got(nameOne) === oneAtFirst,
    JSON.stringify({ next, one: d.got(nameOne) }),
  );

  // B5. "Pick element".
  await from(one);
  const wasOne = d.got(nameOne);
  const wasTwo = d.got(nameTwo);
  const arm = async () => {
    await press(button(tab.sid, 'pick'));
    await until(() => isOn(tab.sid, 'pick'));
    await sleep(300);
  };
  const disarmed = () => until(async () => !(await isOn(tab.sid, 'pick')));
  await arm();
  tab.guest.focus();
  key(tab.guest, 'Escape');
  const byEsc = await disarmed();
  await arm();
  await press(button(tab.sid, 'pick'));
  const byButton = await disarmed();
  await sleep(300);
  check(
    'B5: Esc in the page and a second press of the button cancel "Pick element", and nothing is pasted',
    !!byEsc && !!byButton && d.got(nameOne) === wasOne && d.got(nameTwo) === wasTwo && (await line(tab.sid)) === '',
    JSON.stringify({ byEsc, byButton, line: await line(tab.sid) }),
  );
  await arm();
  const at = await tab.guest.executeJavaScript(
    "(() => { const r = document.getElementById('target').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()",
  );
  tab.guest.sendInputEvent({ type: 'mouseMove', ...at });
  await sleep(200);
  const lit = await isOn(tab.sid, 'pick');
  for (const type of ['mouseDown', 'mouseUp']) tab.guest.sendInputEvent({ type, ...at, button: 'left', clickCount: 1 });
  await until(() => d.got(nameOne).length > wasOne.length);
  await sleep(300);
  const text = d.got(nameOne).slice(wasOne.length);
  const onOne = (await onTab()) === one;
  // One paste and nothing after it: the line ends inside its brackets are not an Enter.
  const ESC = String.fromCharCode(27);
  const end = `${ESC}[201~`;
  const pasteOnly = text.startsWith(`${ESC}[200~`) && text.indexOf(end) === text.length - end.length;
  seen('picked', { has: { target: text.includes('target'), words: text.includes('Pick me') }, pasteOnly });
  check(
    'B5: a click with the mouse in the page sends the description of the element to the agent selected last, with no Enter, and shows that agent',
    lit && text.includes('target') && text.includes('Pick me') && pasteOnly && onOne && d.got(nameTwo) === wasTwo,
    JSON.stringify({ text: text.slice(0, 300), onOne }),
  );
  server.close();
};

run(steps);
