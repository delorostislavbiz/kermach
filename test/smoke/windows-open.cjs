// The windows and screens that no other check opens in the app: "Dashboard", "Tasks" and "Automations" with their screens, the
// menu and the dialogs of a tab, "Agents", and the picture of a project in each place that shows it, and the window
// "Phase on credits…" of the board. Each comes after its press and goes after the one that closes it. Then menu-inside.cjs: a menu at an edge of the page is whole inside it.
// Nothing of the look is held here.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=windows); env as in browser-views.cjs; by hand SMOKE_SHOTS, a folder for the
// pictures of the two forms with the words about a check, in the theme Termius Dark.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');

// A home of the run: the plugins read conversations and credentials under it (plugin-parts.cjs says why).
const HOME = path.join(String(process.env.SMOKE_TEMP), 'home');
for (const [name, dir] of Object.entries({
  USERPROFILE: HOME,
  HOME,
  APPDATA: path.join(HOME, 'AppData', 'Roaming'),
  LOCALAPPDATA: path.join(HOME, 'AppData', 'Local'),
})) {
  fs.mkdirSync(dir, { recursive: true });
  process.env[name] = dir;
}
for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'KERMACH_HISTORY_ROOTS']) delete process.env[name];

const AT = '2026-12-10T10:00:00.000Z';
const automation = (id, name, more = {}) => ({
  id,
  dir: `C:/sample/${id}`,
  project: '',
  on: false,
  cfg: { name, repeat: { kind: 'daily', time: '09:00' }, model: 'auto', budget: 1, memory: 0 },
  task: 'Look at the project and tell what is new.',
  ...more,
});
const RUN = { stamp: '2026-12-10_10-00-00', start: AT, end: AT, status: 'done', cost: 0.1, model: 'sonnet' };
const card = (id, lane, more = {}) => ({
  id,
  name: `Project ${id}`,
  path: `C:/sample/${id}`,
  color: '#3366cc',
  icon: 'folder',
  ok: true,
  lane,
  since: Date.parse(AT),
  agents: [],
  bg: 0,
  open: true,
  last: { at: Date.parse(AT), src: 'git' },
  ...more,
});
/** A picture of one point. */
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/**
 * The answers this file gives instead of main: the automations and the cards of the dashboard are made up, so nothing of the
 * person is read, no task goes to the Task Scheduler and no agent starts.
 */
const ANSWERS = {
  'automations auto:list': {
    items: [
      automation('a1', 'Morning news', { last: RUN, unseen: true }),
      automation('a2', 'Weekly report', { foreign: true }),
      automation('a3', 'Broken one', { error: 'no task' }),
    ],
    projects: [{ path: 'C:/sample/board', name: 'With a board', board: true }],
    agents: [],
    trashed: [],
    codexModels: [],
    codexDefault: '',
    keySet: true,
    spend: { from: AT, spent: 1, limit: 10, subRuns: 1, share: 0.1, unpriced: 0, estimated: 0 },
  },
  'automations auto:runs': [RUN],
  'automations auto:run': { result: RUN, md: 'The answer.', files: [], more: 0, work: '', copyState: '' },
  'dashboard dashboard:list': {
    at: Date.parse(AT),
    daemon: true,
    nodes: [card('one', 'wait', { perm: { tool: 'Bash', what: 'ls' } }), card('two', 'quiet', { open: false })],
  },
};
const given = new Set();
const handle = electron.ipcMain.handle.bind(electron.ipcMain);
electron.ipcMain.handle = (channel, answer) =>
  handle(channel, (e, ...args) => {
    const key = `${args[0]} ${args[1]}`;
    if (channel !== 'plugin:call' || !(key in ANSWERS)) return answer(e, ...args);
    given.add(key);
    return ANSWERS[key];
  });

const { check, until, run, DATA, PROJECT, BrowserWindow } = require('./browser-common.cjs');
const menusInside = require('./menu-inside.cjs');
const { emit } = require('../../dist/main/ipc/adapter');

// A board with a phase in the queue: a long check command, none, one with a sign that turns the letters around, and one that
// goes with no job. The program never runs the last two.
const BOARD = path.join(PROJECT, '.kermach', 'roadmap');
const LONG = `node check.cjs ${Array.from({ length: 100 }, (_, i) => `part-${i}.test.mts`).join(' ')}`;
const TURNED = `node a${String.fromCodePoint(0x202e)}b.cjs`;
const cardFile = (id, words, key = '', phase = 'f1') =>
  `---\nid: ${id}\nphase: ${phase}\nstatus: в очереди\nkind: сделать\nagent: claude\nmodel: sonnet\ndepends: []\n${key}human: без человека\ncreated: 2026-12-01 09:00\n---\n# Card ${id}\nЧто сделать: one line.\nЗачем: a check.\nФайлы: \`${id}.txt\`.\nКак проверить: ${words}.\nОсобые указания: —\nЧто сделано: —\nДоказательство: —\n`;
fs.mkdirSync(BOARD, { recursive: true });
for (const [name, text] of Object.entries({
  f1: '---\nid: f1\nstatus: идёт\n---\n# Phase\nЦель: a phase of the check.\nПризнаки готовности:\n- [ ] one\n',
  t1: cardFile('t1', 'as in the head', `check_run: ${LONG}\n`),
  t2: cardFile('t2', 'look at it'),
  t3: cardFile('t3', `\`${TURNED}\``),
  t4: cardFile('t4', 'as in the head', 'check_run: node a.cjs && node b.cjs\n'),
  // A second phase for the cards that are sent one by one.
  f2: '---\nid: f2\nstatus: идёт\n---\n# Second phase\nЦель: a phase of the check.\nПризнаки готовности:\n- [ ] one\n',
  t5: cardFile('t5', 'as in the head', 'check_run: node five.cjs\n', 'f2'),
  t6: cardFile('t6', 'look at it', '', 'f2'),
  t7: cardFile('t7', 'as in the head', 'check_run: node a.cjs && node b.cjs\n', 'f2'),
}))
  fs.writeFileSync(path.join(BOARD, `${name}.md`), text);

// The agents are found in the PATH: stand-ins, never the real ones. One more than Claude and Codex, which are built in: only
// such an agent has a tick in the dialog "Agents".
const BIN = path.join(DATA, 'bin');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex', 'grok']) fs.writeFileSync(path.join(BIN, `${n}.cmd`), '@exit /b 0\r\n');
process.env.PATH = `${BIN}${path.delimiter}${process.env.PATH}`;

const steps = async (p, d) => {
  const { js, wc } = p;
  const onScreen = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].some((x) => x.getClientRects().length > 0)`;
  const shown = async (what, selector, page = wc) =>
    check(`${what}: it is on the screen`, !!(await until(() => page.executeJavaScript(onScreen(selector)))), selector);
  const gone = async (what, selector, page = wc) =>
    check(`${what}: it is gone`, !!(await until(() => page.executeJavaScript(`!(${onScreen(selector)})`))), selector);
  /** A press in the page of a window; no such element on the screen is red. */
  const press = async (selector, page = wc) => {
    const there = await until(() =>
      page.executeJavaScript(`(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length);
        if (el) el.click();
        return !!el;
      })()`),
    );
    if (!there) check(`${selector} is there to press`, false);
  };
  const escape = (page = wc) => {
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  };
  const windowOf = async (name, page, open) => {
    await js(`${open}.then(() => true)`);
    const w = await until(
      () =>
        BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(page) && !x.webContents.isLoading()),
      200,
    );
    check(`the window "${name}" opens`, !!w);
    if (!w) throw new Error(`no window "${name}"`);
    w.webContents.debugger.attach('1.3');
    return w.webContents;
  };
  const call = (id, ...args) => `window.kermach.plugin.call(${[id, ...args].map((x) => JSON.stringify(x)).join()})`;

  /** By hand: the page as it is now; Termius Dark is the theme the program begins with. */
  const picture = async (name, page, selector) => {
    if (!process.env.SMOKE_SHOTS) return;
    await page.executeJavaScript(
      `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' }); new Promise((r) => setTimeout(() => r(true), 400))`,
    );
    // A window that is not shown gives the picture before the last one first.
    await page.capturePage();
    await new Promise((r) => setTimeout(r, 400));
    fs.writeFileSync(path.join(process.env.SMOKE_SHOTS, `step7-forms-${name}.png`), (await page.capturePage()).toPNG());
  };

  const own = String(new URL(wc.getURL()).searchParams.get('id'));
  const projects = await windowOf('Projects', 'renderer/dist/projects.html', 'window.kermach.projects.window()');
  const dashboard = await windowOf('Dashboard', 'plugins/dashboard/', call('dashboard', 'dashboard:open'));
  const tasks = await windowOf('Tasks', 'plugins/tasks/', call('tasks', 'tasks:open'));
  const automations = await windowOf(
    'Automations',
    'plugins/automations/',
    call('automations', 'auto:open', { project: '' }),
  );
  const sid = await d.tab('agent', 'claude');
  const row = `#list .term[data-sid="${sid}"]`;
  await shown('the row of the tab', row);
  await press(row);

  // ---- the menu of a tab and its dialogs ----
  for (const [id, part] of [
    ['rename', '.dlg input'],
    ['look', '.dlg'],
    ['ctx', '.dlg.ctx .seg > [data-v="own"]'],
  ]) {
    await js(`document.querySelector(${JSON.stringify(row)}).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 200 })); true`);
    await press(`.dlg-menu .item[data-id="${id}"]`);
    await shown(`"${id}" of the menu of a tab`, part);
    escape();
    await gone(`"${id}" after Esc`, '.dlg');
  }
  await press('#newTab');
  await press('#adds [data-id="addAgentsDlg"]');
  await shown('"Agents" with an agent that was found', '.dlg input[type="checkbox"]');
  escape();
  await gone('"Agents" after Esc', '.dlg');

  // ---- "Phase on credits…" of the board: the check command of each card ----
  // Its row is behind the section of the left panel, which presses it as this line does.
  await js("document.getElementById('plugin-roadmap').click(); true");
  const phase = async (id = 'f1', last = 't4') => {
    await press(`[data-menu="go"][data-ph="${id}"]`);
    await press(`[data-wave="credits"][data-ph="${id}"]`);
    await shown('"Phase on credits…"', `.rcrd tr[data-cid="${last}"]`);
  };
  await phase();
  // In a low window the table keeps its height, and all of "Phase on credits…" is scrolled: 400 is the lowest there is.
  const project = BrowserWindow.fromWebContents(wc);
  const [wide, high] = project.getSize();
  for (const low of [700, 600, 400]) {
    project.setSize(wide, low);
    await until(() => js(`innerHeight < ${low + 20}`));
    const seen = await js(`(() => {
      const all = document.querySelector('.rcrd');
      const table = all.querySelector('.tw');
      const commands = [...all.querySelectorAll('.cmd')].map((x) => {
        x.scrollIntoView({ block: 'center' });
        const at = x.getBoundingClientRect();
        return x.contains(document.elementFromPoint(at.left + 40, (at.top + at.bottom) / 2));
      });
      all.scrollTop = 0;
      return { page: innerHeight, table: table.clientHeight, whole: table.scrollHeight, commands };
    })()`);
    check(
      `in a window ${low} high no row of the table is hidden, and each command can be scrolled to`,
      seen.page < low + 20 && seen.table >= seen.whole && seen.commands.length === 4 && seen.commands.every(Boolean),
      JSON.stringify(seen),
    );
  }
  project.setSize(wide, high);
  await until(() => js('innerHeight > 700'));
  await press('.rcrd [data-crp="no"]');
  await gone('"Phase on credits…" after "Cancel"', '.rcrd');

  // ---- "On credits" of one card: the same words, and the card goes only with what the form has shown ----
  const form = async (id) => {
    await press(`.rbody [data-id="${id}"]`);
    await press('.rcard [data-act="toCredits"]');
    await shown(`the form of ${id} with its check command`, '.rcard .crform .cmd');
  };
  const back = async () => {
    await press('.rcard [data-act="crNo"]');
    await press('.rcard [data-act="back"]');
    await gone('the card after "Back"', '.rcard');
  };
  const inForm = () =>
    js(`(() => { const f = document.querySelector('.rcard .crform'); const one = (s) => f?.querySelector(s)?.textContent || '';
      return { cmd: one('.cmd'), never: one('.never'), err: one('.err'), ready: f?.querySelector('[data-act="crGo"]')?.disabled === false }; })()`);
  await form('t4');
  let one = await inForm();
  check(
    'the form of a card says that a command which goes with no job is never run',
    /(не запустит такую команду|never runs such a command)[.]$/.test(one.cmd) && one.ready,
    JSON.stringify(one),
  );
  await back();
  await form('t3');
  one = await inForm();
  check(
    'the form shows a hidden sign by its code and says that the command is never run',
    one.cmd.endsWith(' node a<U+202E>b.cjs') && !!one.never && one.ready,
    JSON.stringify(one),
  );
  await picture('card', wc, '.rcard .crform');
  const before = fs.readFileSync(path.join(BOARD, 't3.md'), 'utf8');
  fs.writeFileSync(path.join(BOARD, 't3.md'), cardFile('t3', '`node other.cjs`'));
  await press('.rcard [data-act="crGo"]');
  await shown('the word in the form about the command that has changed', '.rcard .crform .err');
  one = await inForm();
  check(
    'the form shows the new command, and nothing was sent',
    one.cmd.endsWith(' node other.cjs') &&
      !one.never &&
      one.err.includes('t3') &&
      one.ready &&
      /^status: в очереди$/m.test(fs.readFileSync(path.join(BOARD, 't3.md'), 'utf8')),
    JSON.stringify(one),
  );
  await picture('card-moved', wc, '.rcard .crform');
  fs.writeFileSync(path.join(BOARD, 't3.md'), before);
  await back();
  await phase();
  const said = () =>
    js(`[...document.querySelectorAll('.rcrd .cmd')].map((x) => ({ text: x.textContent, title: x.title, cut: x.scrollWidth > x.clientWidth,
      high: x.getBoundingClientRect().height, wide: x.closest('.tw').scrollWidth - x.closest('.tw').clientWidth,
      kept: Math.round(x.getBoundingClientRect().right) <= Math.round(x.closest('.tw').getBoundingClientRect().right) }))`);
  const rows = await said();
  const without = await js(`(() => {
    const table = document.querySelector('.rcrd .tw');
    const all = [...table.querySelectorAll('.cmd')];
    for (const x of all) x.style.display = 'none';
    const wide = table.scrollWidth - table.clientWidth;
    for (const x of all) x.style.display = '';
    return wide;
  })()`);
  check(
    'each card has its check command: a long one is cut and whole in the hint',
    rows.length === 4 && rows[0].cut && rows[0].title === LONG && rows[0].text.endsWith(LONG),
    JSON.stringify(rows).slice(0, 600),
  );
  check(
    'the long command makes neither the row higher nor the table wider',
    rows.length === 4 && rows.every((x) => x.kept && x.wide === without) && rows[0].high < rows[1].high * 1.5,
    JSON.stringify({ without, rows: rows.map(({ high, wide, kept }) => ({ high, wide, kept })) }),
  );
  check(
    'a hidden sign is shown by its code, and a card without a command says so',
    rows.length === 4 &&
      rows[2].title === 'node a<U+202E>b.cjs' &&
      rows[2].text.endsWith(rows[2].title) &&
      !rows[3].cut &&
      /(без команды|no command)$/.test(rows[1].text) &&
      /(не запустит такую команду|never runs such a command)\.$/.test(rows[3].text),
    JSON.stringify(rows.slice(1)),
  );
  const never = await js(
    `[...document.querySelectorAll('.rcrd .cmd')].map((x) => x.parentElement.querySelector('.never')?.textContent || '')`,
  );
  check(
    'a command that goes with the job and is never run says so under it',
    never.length === 4 &&
      /(не запустит такую команду|never runs such a command)\.$/.test(never[2]) &&
      !never[0] &&
      !never[1],
    JSON.stringify(never),
  );
  await picture('credits', wc, '.rcrd');
  if (rows.length === 4) {
    // The file of a card changes between the window and the press: nothing goes, and the window shows the new command.
    await js(`(() => { const row = (id) => document.querySelector('.rcrd tr[data-cid="' + id + '"]');
      row('t3').querySelector('input[type=checkbox]').click(); row('t2').querySelector('input[type=text]').value = '7'; return true; })()`);
    fs.writeFileSync(path.join(BOARD, 't2.md'), cardFile('t2', '`node other.cjs`'));
    await press('.rcrd [data-crp="go"]');
    await shown('the word about the command that has changed', '.rcrd .err');
    const word = await js("document.querySelector('.rcrd .err').textContent");
    check('it names the card that has changed and no other', String(word.match(/t\d+/g)) === 't2', word);
    const now = await said();
    const kept = await js(`[...document.querySelectorAll('.rcrd tr[data-cid]')].map((x) =>
      [x.dataset.cid, x.querySelector('input[type=checkbox]').checked, x.querySelector('input[type=text]').value].join(' '))`);
    check('the new command is there to read', now[1]?.title === 'node other.cjs', JSON.stringify(now[1]));
    check(
      'what was marked and typed stays',
      kept[1] === 't2 true 7' && kept[2].startsWith('t3 false'),
      kept.join(' | '),
    );
    check(
      'no job was made',
      !fs.existsSync(path.join(PROJECT, '.kermach', 'credits')) ||
        !fs.readdirSync(path.join(PROJECT, '.kermach', 'credits')).some((x) => /^c\d+\.md$/.test(x)),
    );
    await picture('credits-moved', wc, '.rcrd .err');
    // The new command is read: the next press sends the phase, each card with the command that has been shown.
    await js(`document.querySelector('.rcrd tr[data-cid="t3"] input[type=checkbox]').click(); true`);
    await press('.rcrd [data-crp="go"]');
    await gone('"Phase on credits…" after the second press', '.rcrd');
    const jobs = require('../../plugins/credits/main')
      .read(PROJECT)
      .map((j) => [j.head.card, j.head.check || '', j.head.budget].join(' | '));
    check(
      'the second press makes a job of each card with the command that was shown',
      jobs.join('\n') === [`t1 | ${LONG} | 3`, 't2 | node other.cjs | 7', `t3 | ${TURNED} | 3`, 't4 |  | 3'].join('\n'),
      JSON.stringify(jobs).slice(0, 2400),
    );
  }

  // ---- "On credits" of one card: what a press sends, and what it does not ----
  const file = (id) => path.join(BOARD, `${id}.md`);
  const queued = (id) => /^status: в очереди$/m.test(fs.readFileSync(file(id), 'utf8'));
  const jobOf = (id) =>
    require('../../plugins/credits/main')
      .read(PROJECT)
      .filter((j) => j.head.card === id);
  const setCommand = (command) =>
    fs.writeFileSync(file('t5'), cardFile('t5', `as in the head, ${command}`, `check_run: ${command}\n`, 'f2'));
  const GO = '.rcard .crform [data-act="crGo"]';
  /** The form once it is as wanted, or as it still is. */
  const formAs = async (wanted) => {
    await until(async () => wanted((one = await inForm())));
    return one;
  };
  /** All that the page has asked main before is answered. */
  const answered = async () => {
    for (let i = 0; i < 3; i++) await js(`${call('roadmap', 'creditsPlan', 'f2')}.then(() => true)`);
  };

  // Only the phase that goes is unfolded.
  await press('.rbody [data-fold="f2"]');
  await shown('the cards of the second phase', '.rbody [data-id="t5"]');

  // The card cannot be read for a while: the form says so, and goes on by itself.
  ANSWERS['roadmap creditsCheck'] = { error: 'gone' };
  await press('.rbody [data-id="t5"]');
  await press('.rcard [data-act="toCredits"]');
  await formAs((x) => x.err);
  check(
    'while the card cannot be read the form says why it cannot be sent',
    one.err.includes('t5') && !one.cmd && !one.ready,
    JSON.stringify(one),
  );
  await picture('card-unread', wc, '.rcard .crform');
  delete ANSWERS['roadmap creditsCheck'];
  await formAs((x) => x.ready);
  check(
    'the form gets the command by itself once the card can be read',
    one.cmd.endsWith(' node five.cjs') && one.ready && !one.err,
    JSON.stringify(one),
  );

  // The window has learned of the change before the press: the command under the hand of the person stays.
  setCommand('node six.cjs');
  await shown('the word that the file of the card has changed', '.rcard .notes .note');
  await answered();
  await formAs(() => true);
  check('the form keeps the command it has shown', one.cmd.endsWith(' node five.cjs'), JSON.stringify(one));
  await press(GO);
  await formAs((x) => x.err && x.ready);
  check(
    'the press sends nothing and shows the new command',
    one.cmd.endsWith(' node six.cjs') && one.err.includes('t5') && queued('t5') && !jobOf('t5').length,
    JSON.stringify(one),
  );
  await js(
    `document.querySelector('${GO}')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })); true`,
  );
  await answered();
  check('the second half of a double click sends nothing', queued('t5') && !jobOf('t5').length);

  // Enter: the press gives the new command, and the key that is still held does not send it.
  const enter = async (autoRepeat) => {
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await js(`document.querySelector('${GO}')?.focus(); true`);
    await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', autoRepeat, ...key });
    if (autoRepeat) await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  };
  setCommand('node seven.cjs');
  await enter(false);
  await formAs((x) => x.cmd.endsWith(' node seven.cjs') && x.ready);
  check('Enter presses the button: the new command is shown', one.cmd.endsWith(' node seven.cjs'), JSON.stringify(one));
  await enter(true);
  await answered();
  check('Enter that is held sends nothing', queued('t5') && !jobOf('t5').length);
  await press('.rcard [data-act="back"]');
  await gone('the card after "Back"', '.rcard');

  // What the form has said of a command that is never run goes with the press.
  await form('t7');
  await press(GO);
  await gone('the form of a card that was sent', '.rcard .crform');
  check(
    'a card whose command is never run goes from the form, which has said so',
    jobOf('t7').length === 1 && !jobOf('t7')[0].head.check && !queued('t7'),
    JSON.stringify([await inForm(), jobOf('t7').map((j) => j.head)]),
  );
  await press('.rcard [data-act="back"]');
  await gone('the card after "Back"', '.rcard');

  // ---- "Phase on credits…" when a part of the cards did not go ----
  const allow = path.join(DATA, 'plugins-data', 'roadmap', 'check-allow');
  const lists = fs.readdirSync(allow).filter((x) => x.endsWith('.json'));
  check('the approvals of the project are one file', lists.length === 1, lists.join(', '));
  const list = path.join(allow, lists[0]);
  const good = fs.readFileSync(list, 'utf8');
  await phase('f2', 't6');
  fs.writeFileSync(list, 'not a list');
  await press('.rcrd [data-crp="go"]');
  await until(() => jobOf('t6').length);
  await answered();
  const left = await js(`(() => { const w = document.querySelector('.rcrd'); const err = w.querySelector('.err');
    return { open: !w.hidden, said: err && !err.hidden ? err.innerText : '', ready: w.querySelector('[data-crp="go"]')?.disabled === false,
      rows: [...w.querySelectorAll('tr[data-cid]')].map((x) => x.dataset.cid + ' ' + x.querySelector('input[type=checkbox]').checked) }; })()`);
  check(
    'the window stays with the card that did not go and says why',
    left.open &&
      left.ready &&
      left.rows.join() === 't5 true' &&
      /t5: .{20}/.test(left.said) &&
      // By the line of the card: the path of the data folder in the text may have any number in it.
      !/^t6:/m.test(left.said),
    JSON.stringify(left),
  );
  check('the other card has gone', jobOf('t6').length === 1 && !jobOf('t5').length && queued('t5') && !queued('t6'));
  await picture('credits-left', wc, '.rcrd');
  fs.writeFileSync(list, good);
  if (left.open) await press('.rcrd [data-crp="go"]');
  await gone('"Phase on credits…" once the rest has gone', '.rcrd');
  check('the rest goes with the next press', jobOf('t5')[0]?.head.check === 'node seven.cjs');

  // ---- the board in the whole window, and the window loaded again: an open tab comes back, a closed one does not ----
  const BOARD_TAB = '#panes > .pane.page #plugin-roadmap-panel';
  const again = async () => {
    await js('window.before = true');
    wc.reload();
    // The plugin puts its row and the tab of the last time in one go.
    await until(() => js("!window.before && !!document.getElementById('plugin-roadmap')"), 300);
    await shown('the row of the tab in the window loaded again', row);
  };
  await press('#plugin-roadmap-panel [data-act="full"]');
  await shown('the board in a tab', BOARD_TAB);
  await again();
  await shown('the board in a tab that was open', BOARD_TAB);
  await press('#plugin-roadmap-panel [data-act="full"]');
  await gone('the tab of the board', BOARD_TAB);
  await again();
  check('the closed tab of the board stays closed', !(await js(`!!document.querySelector('${BOARD_TAB}')`)));

  // ---- a picture of the project instead of its icon ----
  const pictured = async (image) => {
    const said = await projects.executeJavaScript(
      `window.kermach.projects.update(${JSON.stringify(own)}, ${JSON.stringify({ image })})`,
    );
    check(`the picture of the project is ${image ? 'set' : 'taken away'}`, !!said?.ok, JSON.stringify(said));
    // The projects at the left are read again at an event of the daemon or of a window, those of "Tasks" when a file of a task
    // changes: these are the two signals, given by the check.
    wc.send('projects:railChanged');
    emit(tasks, 'plugin:event', { id: 'tasks', event: 'changed' });
  };
  const places = [
    ['the picture at the left of the project window', '#sideProjList .ptile > img', wc],
    ['the picture in the list of projects', '#list [data-id] img', projects],
    ['the picture in "Tasks"', '.nav > img', tasks],
  ];
  await pictured(PICTURE);
  for (const [what, selector, page] of places) await shown(what, selector, page);
  await press('[data-testid="projects.view-tiles"]', projects);
  await shown('the picture in a tile', '#list .tile img', projects);
  await press('[data-testid="projects.view-list"]', projects);
  await pictured('');
  for (const [what, selector, page] of places) await gone(what, selector, page);

  // ---- "Dashboard" ----
  const words = await until(() =>
    dashboard.executeJavaScript(
      `['Project one', 'Project two'].every((x) => document.body.innerText.includes(x)) && document.body.innerText`,
    ),
  );
  check('"Dashboard" has a card of each project', !!words);

  // ---- "Tasks" ----
  await tasks.executeJavaScript("window.tasks.quick('Buy paper p1', '').then(() => true)");
  await press('.task .more', tasks);
  await shown('the menu of a task', '#menu', tasks);
  escape(tasks);
  await gone('the menu of a task after Esc', '#menu', tasks);
  await press('.t[data-act="openTask"]', tasks);
  await shown('a task', '#dlg', tasks);
  escape(tasks);
  await gone('the task after Esc', '#dlg', tasks);

  // ---- "Automations" ----
  await press('[data-open="C:/sample/a1"]', automations);
  await shown('an automation', '#toEdit', automations);
  await press('#toEdit', automations);
  await shown('its settings', '#form', automations);
  const pull = `(() => {
    const line = document.querySelector('#evPull');
    const at = line && line.getClientRects().length && line.getBoundingClientRect().top;
    const of = (k) => document.querySelector('#fEv_' + k).closest('.fld.er, label').getBoundingClientRect().top;
    return !!at && line.textContent.includes('git pull') && of('card-done') < at && of('phase-cards-done') < at && at < of('phase-accepted');
  })()`;
  await press('.enav [data-sec="when"]', automations);
  await shown('the events of the board', '#fEv_card-done', automations);
  check(
    'the line about "git pull" stands under the two events of cards that are done',
    await automations.executeJavaScript(pull),
  );
  await picture('automations', automations, '#evPull');
  await press('#fCancel', automations);
  await press('[data-run]', automations);
  await gone('the list of the runs, when one is open', '[data-run]', automations);
  check(
    'a run shows its answer',
    !!(await until(() => automations.executeJavaScript(`document.body.innerText.includes('The answer.')`))),
  );
  await press('#toBack', automations);
  await shown('the automation again', '#toEdit', automations);
  await press('#toBack', automations);
  await press('#new', automations);
  await shown('a new automation', '#cText', automations);
  await press('#toBack', automations);
  await press('#toTpl', automations);
  await shown('the templates', '#tplWhere', automations);
  await press('#toBack', automations);
  await shown('the list again', '[data-open]', automations);

  // The last step: it leaves the pages small and in German.
  const set = (settings) => js(`window.kermach.settings.set(${JSON.stringify(settings)}).then(() => true)`);
  await menusInside({
    check,
    until,
    set,
    wear: async (ui) => {
      await set({ ui });
      for (const page of [wc, projects])
        await until(() => page.executeJavaScript(`document.documentElement.dataset.ui === ${JSON.stringify(ui)}`));
    },
    menus: [
      { name: 'the menu of a tab', wc, of: row, id: 'rename', word: 'common.rename' },
      { name: 'the menu of a project', wc: projects, of: '#list [data-id]', id: 'look', word: 'projects.cvetIZnachok' },
    ],
  });

  const spare = Object.keys(ANSWERS).filter((k) => !given.has(k));
  check('every made up answer was asked for', !spare.length, spare.join(', '));
};

run(steps);
