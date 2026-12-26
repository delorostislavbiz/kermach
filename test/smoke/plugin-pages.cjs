// The pages and windows of the plugins in the project window, pressed as a hand does it, and what they ask main for: "Hand off
// to another agent", "A task for several agents", a document, Prompts, Limits, Credits. Each of them has a file in
// test/fixtures/plugin-pages/:
//   "answers"   what this file gives instead of main: "<plugin> <command>", or "<plugin> <command> <first argument>". No
//               command of these parts reaches main, so no agent starts, nothing is paid and no file of a document is written.
//   "at the start"   what the plugin asks when the window opens
//   "steps"     by the name of a step: `calls`, each call of the step in its order with its arguments, and `shows`, what is
//               to be found on the screen after it
// A step here says how it is done, its file says what came of it. A page may be drawn anew: the selectors of its steps change
// then, and the calls do not. No selector, class or word of a button is in the files: the buttons of a copy, of a task, of a
// batch and beside the limits are there by what they do. These values of the page itself are there, and a new page keeps them
// or its records change: the views and the text buttons of a document (data-v, data-t, data-a), the forms, the check boxes and
// the names of the fields of Credits (data-form, data-act, name), and the keys of what is listed (data-k, data-key, data-sid,
// data-path, data-id, data-pack, data-card, data-step).
// Red, in what the steps do: a call that is missing, one more, or with other arguments; a command with no answer in the files;
// a button that is not on the screen, is off or is covered; a step without a record, a record without a step, an answer that
// nobody asked for; a tab of the daemon or a program of an agent that a page started.
// Known not to be asked, so a loss there is not seen: the windows that only tell of a refusal (no agent, no Git, a
// conversation that is not read), a merge that main refuses, whether a word of a terminal is a document (markdown:has), and
// the rest of the History and Git panels.
// To change a record: a red line says what the step gives now.
// Usage: by test/smoke/run-pages.cjs (SMOKE_ONLY=plugin-pages); env as in browser-views.cjs.
'use strict';
const electron = require('electron');
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');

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

const DIR = path.join(__dirname, '..', 'fixtures', 'plugin-pages');
const PROJECT = String(process.env.SMOKE_PROJECT);
/** Names of this run in the arguments of a call, and what stands for them in the files. @type {[string, string][]} */
const NAMES = [
  [PROJECT, '<project>'],
  [fs.realpathSync.native(PROJECT), '<project>'],
];
const mapped = (value, change) =>
  typeof value === 'string'
    ? change(value)
    : Array.isArray(value)
      ? value.map((x) => mapped(x, change))
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, x]) => [k, mapped(x, change)]))
        : value;
/** As it is kept in a file: no name of this run, and the paths of the project with "/". */
const kept = (value) =>
  mapped(value === undefined ? null : JSON.parse(JSON.stringify(value)), (text) => {
    const put = NAMES.reduce((all, [name, sign]) => all.replaceAll(name, sign), text);
    return put.startsWith('<project>') ? put.replaceAll('\\', '/') : put;
  });
/** As the page gets it. */
const real = (value) =>
  mapped(value, (text) => (text.startsWith('<project>/') ? path.join(PROJECT, text.slice(10)) : text));

/** @type {Record<string, any>} by the name of a file */
const RECORDS = {};
/** The answers of all files. */
const answers = {};
for (const file of fs.readdirSync(DIR)) {
  const record = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  RECORDS[path.basename(file, '.json')] = record;
  Object.assign(answers, real(record.answers));
}
/** What a call changes before it is answered, for the next answers. @type {Record<string, (...args: any[]) => void>} */
const after = {};
const askedFor = new Set();
/** The calls of the step that goes on. */
const calls = [];
/** What came without an answer in the files. */
const unknown = new Set();
/** Asked by a timer too, so when and how often is nobody's concern: the files only answer them. */
const POLLED = ['credits list', 'limits get', 'git multiStatus', 'history list', 'history status'];
/** Asked again by a timer while something is open: the same call after itself counts once, over the steps too. */
const REPEATED = ['credits log', 'markdown markdown:save-tabs'];
/** The last call of each of those. */
const last = {};

/** The plugins that are answered here for all they ask, and of the other two only what these windows ask. */
const mine = (id, cmd) =>
  ['prompts', 'markdown', 'credits', 'limits'].includes(id) ||
  (id === 'history' && /^(handoff|list$|status$)/.test(cmd)) ||
  (id === 'git' && cmd.startsWith('multi'));
/** The other channels that these pages use: the check serves them, and main does not. projects:open is told, not asked. */
const CHANNELS = ['projects:copy', 'projects:update', 'projects:removeCopy', 'link:open'];
const TOLD = 'projects:open';
const told = (name, args) => {
  const call = kept([name, ...args]);
  if (POLLED.includes(name) || (REPEATED.includes(name) && isDeepStrictEqual(call, last[name]))) return;
  last[name] = call;
  calls.push(call);
};
const answerOf = (name, args) => {
  told(name, args);
  after[name]?.(...args);
  const key = [`${name} ${kept(args)[0]}`, name].find((k) => k in answers);
  if (key) {
    askedFor.add(key);
    return answers[key];
  }
  unknown.add(name);
  return { error: `the check has no answer for ${name}` };
};
const handle = electron.ipcMain.handle.bind(electron.ipcMain);
const on = electron.ipcMain.on.bind(electron.ipcMain);
for (const channel of CHANNELS) handle(channel, (_e, ...args) => answerOf(channel, args));
on(TOLD, (_e, ...args) => void answerOf(TOLD, args));
electron.ipcMain.on = (channel, listener) => (channel === TOLD ? electron.ipcMain : on(channel, listener));
electron.ipcMain.handle = (channel, answer) => {
  if (CHANNELS.includes(channel)) return;
  handle(channel, (e, ...args) => {
    if (channel === 'plugin:call' && mine(args[0], args[1]))
      return answerOf(`${args[0]} ${args[1]}`, Array.isArray(args[2]) ? args[2] : args.slice(2));
    if (channel === 'settings:set') told(channel, args);
    return answer(e, ...args);
  });
};

const { check, sleep, until, settled, run, DATA } = require('./browser-common.cjs');
// Termius Dark: browser-common.cjs takes another look.
fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ ui: 'termius', lang: 'ru' }));

// No program of this computer but those of Windows is found: an agent is a stand-in that leaves a line when it is started.
const BIN = path.join(DATA, 'bin');
const STARTED = path.join(BIN, 'started.txt');
fs.mkdirSync(BIN, { recursive: true });
for (const n of ['claude', 'codex', 'grok'])
  fs.writeFileSync(path.join(BIN, `${n}.cmd`), `@echo ${n} %*>>"%~dp0started.txt"\r\n@exit /b 0\r\n`);
const SYSTEM = path.join(String(process.env.SystemRoot), 'System32');
process.env.PATH = [BIN, SYSTEM, path.join(SYSTEM, 'WindowsPowerShell', 'v1.0')].join(path.delimiter);

// ---- in the page ----

const IN_PAGE = `
  const seen = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const all = (selector, inside = document) => [...inside.querySelectorAll(selector)].filter(seen);
  const one = (selector) => all(selector)[0];
  /** Why a hand cannot press it, '' when it can. */
  const closed = (el) => {
    if (!el) return 'not on the screen';
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return 'off';
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el.contains(at) ? '' : 'covered by ' + (at ? at.localName + '#' + at.id + '.' + at.className : 'nothing');
  };
  /** The given words that are in the text, in the order of the text. */
  const wordsIn = (el, words) => {
    const text = el ? el.innerText : '';
    return words.filter((w) => text.includes(w)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
  };
  /** Which of the buttons { what it does: selector } can be pressed, in the order of the list. */
  const buttonsIn = (el, list) => Object.keys(list).filter((k) => all(list[k], el).some((b) => !b.disabled));
`;
/** @type {any} the window */
let p;
const inPage = (code) => p.js(`(() => { ${IN_PAGE} ${code} })()`);
const q = JSON.stringify;
/** Waits until the page can do it; its last word against it ends the step. */
const able = async (what, code) => {
  let why = 'no answer';
  await until(async () => (why = await inPage(code)) === '');
  if (why) throw new Error(`${what}: ${why}`);
};
/** One press of the left button: the focus leaves the field before it, as under a hand. */
const press = (selector) =>
  able(
    `a press on ${selector}`,
    `const el = one(${q(selector)});
     const why = closed(el);
     if (why) return why;
     if (el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))) {
       const to = el.closest('a[href], button, input, select, textarea, summary, [tabindex]');
       if (to) to.focus(); else document.activeElement?.blur();
     }
     if (!el.isConnected) return 'gone under the hand';
     el.click();
     return '';`,
  );
/** A choice in a list. */
const choose = (selector, value) =>
  able(
    `${value} in ${selector}`,
    `const el = one(${q(selector)});
     const why = closed(el);
     if (why) return why;
     if (![...el.options].some((o) => o.value === ${q(value)} && !o.disabled)) return 'no such choice';
     el.focus();
     el.value = ${q(value)};
     for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
     return '';`,
  );
/** Types in a field, in the place of what it had. */
const type = async (selector, text) => {
  await able(
    `typing in ${selector}`,
    `const el = one(${q(selector)});
     const why = closed(el);
     if (why) return why;
     el.focus();
     el.select();
     return '';`,
  );
  await p.wc.insertText(text);
};
const key = (keyCode, ...modifiers) => {
  for (const type of ['keyDown', 'keyUp']) p.wc.sendInputEvent({ type, keyCode, modifiers });
};
const gone = (selector) => until(async () => !(await inPage(`return !!one(${q(selector)});`)));
/** An item of the menu of the button "New tab". */
const plus = async (id) => {
  await press('#newTab');
  await press(`#adds #${id}`);
};
/** The row of a plugin: it is not on the screen but in the menu of the right panel, which is opened for it. */
const row = async (id) => {
  await press('#rightShow');
  await press('#rtabs [data-act="more"]');
  await press(`.dlg-menu .item[data-id="${id}"]`);
};
const closeRight = () => press('#rtabs [data-act="close"]');
/** An event of a plugin's main part. */
const event = (id, name, payload) => p.wc.send('plugin:event', { id, event: name, payload: real(payload) });

// ---- the steps ----

const did = new Set();
/** Each red step waits: with more of them the run would be ended from outside, and nobody would see a line. */
const RED_STEPS = 10;
let red = 0;
/**
 * One step of a page: what it does, and what it reads from the screen. Both are held to the file of the page; the calls are
 * looked at once more a little later, for one too many.
 */
const step = async (page, name, act, read) => {
  const want = RECORDS[page]?.steps[name];
  if (did.has(`${page}, ${name}`)) throw new Error(`two steps are called ${page}, ${name}`);
  did.add(`${page}, ${name}`);
  calls.length = 0;
  let why = '';
  await Promise.resolve()
    .then(act)
    .catch((e) => (why = e.message));
  if (why) check(`${page}, ${name}: ${why}`, false);
  // A page that is being drawn may have no part that is read: it is read again.
  const shows = () => read().then(kept, () => 'not readable');
  const now = async () => ({ calls: [...calls], ...(read && { shows: await shows() }) });
  const same = (got) => isDeepStrictEqual(got, want);
  if (want) await settled(now, same);
  else await sleep(1500);
  await sleep(400);
  const got = await now();
  check(`${page}, ${name}`, same(got), same(got) ? '' : `${want ? '' : 'no record; '}is ${q(got)}`);
  if ((why || (want && !same(got))) && ++red === RED_STEPS)
    throw new Error(`${red} steps are red: the others were not made`);
};

/** "Hand off to another agent": from the menu of a tab to the first message for the other agent. */
const handoff = async (sid) => {
  const at = (name, act, read = shows) => step('handoff', name, act, read);
  const DLG = '#plugin-history-handoff';
  const INFO = answers['history handoffInfo'];
  const shows = () =>
    inPage(`
      const box = one('${DLG}');
      const [to, model] = [one('${DLG} [data-k="to"]'), one('${DLG} [data-k="model"]')];
      if (!to || !model) return null;
      return {
        words: wordsIn(box, ${q([INFO.title, INFO.cwd, INFO.excerpt, 'the agent is busy'])}),
        alive: all('.warn', box).length > 0,
        to: [to.value, ...[...to.options].map((o) => o.value)],
        model: model.disabled ? 'off' : [...model.options].map((o) => o.value),
        text: one('${DLG} [data-k="text"]').value,
      };`);
  const open = async () => {
    await inPage(`one('#list .term[data-sid="${sid}"]').dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));`);
    await press('.dlg-menu .item[data-id="handoff"]');
  };
  /** All the words of the window, once it has its fields. */
  const words = async () => {
    await until(shows);
    return inPage(`return one('${DLG}').innerText;`);
  };
  let guessed = '';
  await at('the menu of a tab opens it', async () => {
    await open();
    guessed = await words();
  });
  await at('an agent that takes no model', () => choose(`${DLG} [data-k="to"]`, 'grok'));
  await at('an agent with models', () => choose(`${DLG} [data-k="to"]`, 'codex'));
  await at('main refuses', async () => {
    answers['history handoff'] = { error: 'the agent is busy' };
    await choose(`${DLG} [data-k="model"]`, 'two');
    await type(`${DLG} [data-k="text"]`, 'Go on, and be short.');
    await press(`${DLG} [data-do="yes"]`);
  });
  await at('it is handed off', async () => {
    answers['history handoff'] = { ok: true };
    await press(`${DLG} [data-do="yes"]`);
  });
  // The window says one thing more when the conversation was guessed; nothing else differs.
  let known = '';
  await at(
    'a tab that knows its conversation',
    async () => {
      answers['history handoffOf'].guessed = false;
      await open();
      known = await words();
    },
    async () => ({ ...(await shows()), 'the guess was told': guessed.length > known.length }),
  );
  // Nobody has touched the message: it goes as the program wrote it.
  await at('it is handed off as it is', () => press(`${DLG} [data-do="yes"]`));
  await at('the menu of a conversation opens it', async () => {
    await press('#rightShow');
    await press('#rtabs [data-op="plugin-history"]');
    await press('#plugin-history-panel [data-k="codex:talk-2"] [data-do="menu"]');
    await press('.dlg-menu .item[data-id="handoff"]');
  });
  await at('it is cancelled', () => press(`${DLG} [data-do="no"]`).then(closeRight));
};

/** "A task for several agents" and the page that compares what they did. */
const several = async () => {
  const at = (name, act, read = page) => step('several', name, act, read);
  const DLG = '.gitdlg';
  const form = () =>
    inPage(`
      const box = one('${DLG} .marows');
      return box && {
        agents: all('.mag', box).map((x) => x.value),
        models: all('.mmodel', box).map((x) => (x.disabled ? 'off' : [...x.list.options].map((o) => o.value))),
        start: !one('${DLG} .go').disabled,
        words: wordsIn(one('${DLG}'), ['no room on the disk']),
      };`);
  const page = () =>
    inPage(`
      const box = one('.gitmulti');
      return box && {
        words: wordsIn(box, ${q(['Make it faster', 'An older task', 'Claude (one)', 'Codex'])}),
        runs: all('.mruns', box).flatMap((x) => [x.value, ...[...x.options].map((o) => o.value)]),
        copies: all('.mcol', box).map((x) => ({
          files: all('.mf', x).map((f) => f.dataset.path),
          buttons: buttonsIn(x, { take: '.mtake', open: '.mopen', remove: '.mrm' }),
        })),
        changes: all('.mdf', box).map((x) => wordsIn(x, ['quick()', 'slow()'])),
      };`);
  const [{ run: MADE }, STATUS] = [answers['git multiStart'], answers['git multiStatus']];
  const OLDER = { ...MADE, id: 'run-0', time: MADE.time - 864e5, task: 'An older task' };
  const col = (n) => `.gitmulti .mcol[data-i="${n}"]`;

  await at('"+" opens the form', () => plus('addGitMulti'), form);
  await at(
    'the task and a third agent',
    () => type(`${DLG} .mtext`, 'Make it faster').then(() => press(`${DLG} .madd`)),
    form,
  );
  await at('without the third agent', () => press(`${DLG} .marow:nth-child(3) .mdel`), form);
  await at('another agent in a row', () => choose(`${DLG} .marow:nth-child(1) .mag`, 'grok'), form);
  await at('the same agent in both rows', () => choose(`${DLG} .marow:nth-child(1) .mag`, 'codex'), form);
  let copies = 0;
  after['projects:copy'] = () => {
    copies++;
    answers['projects:copy'] = copies === 2 ? { error: 'no room on the disk' } : { project: { id: `copy-${copies}` } };
  };
  await at('the second copy is not made', () => press(`${DLG} .go`), form);
  after['git multiStart'] = () => (answers['git multiRuns'] = { runs: [MADE, OLDER] });
  await at('the agents start', async () => {
    await choose(`${DLG} .marow:nth-child(1) .mag`, 'claude');
    await type(`${DLG} .marow:nth-child(1) .mmodel`, 'one');
    await press(`${DLG} .go`);
  });
  await at('an agent ends its work', () => (STATUS.items[1].state = 'done'));
  await at('another file', () => press('.gitmulti .mf[data-path="docs/more.txt"]'));
  await at('read again', () => press('.gitmulti .mrefresh'));
  await at('an older run', () => choose('.gitmulti .mruns', OLDER.id));
  await at('the last run again', () => choose('.gitmulti .mruns', MADE.id));
  await at('the questions of the page are cancelled', async () => {
    for (const button of [`${col(1)} .mtake`, `${col(0)} .mrm`, '.gitmulti .mforget']) {
      await press(button);
      await press(`${DLG} .cancel`);
      await gone(DLG);
    }
  });
  await at('a copy is opened', () => press(`${col(1)} .mopen`));
  after['git multiTake'] = () => (STATUS.items[1].state = 'taken');
  await at('a solution is taken', async () => {
    await press(`${col(1)} .mtake`);
    await press(`${DLG} .yes`);
  });
  after['projects:removeCopy'] = (_id, force) => {
    if (force) STATUS.items[0].state = 'removed';
    answers['projects:removeCopy'] = force ? { ok: true } : { dirty: ['main.js'] };
  };
  await at('a copy with changes is removed', async () => {
    await press(`${col(0)} .mrm`);
    await press(`${DLG} .yes`);
    await until(() => calls.length);
    await press(`${DLG} .yes`);
  });
  await at('closed, and "+" shows it again', async () => {
    await press('#list .term.on .x');
    await gone('.gitmulti');
    calls.length = 0;
    await plus('addGitMultiShow');
  });
  after['git multiForget'] = () => (answers['git multiRuns'] = { runs: [] });
  await at('the run is forgotten', async () => {
    await press('.gitmulti .mforget');
    await press(`${DLG} .yes`);
  });
  await at('the form is cancelled', async () => {
    await plus('addGitMulti');
    await type(`${DLG} .mtext`, 'Make it faster');
    await press(`${DLG} .cancel`);
  });
};

/** The buttons that change the text of a document. */
const TOOLS = ['bold', 'italic', 'strike', 'code', 'codeblock', 'h1', 'h2', 'h3', 'ul', 'ol', 'quote', 'link'];

/** A document: the ways to open one, the three views, the buttons of the text, and what is not saved yet. */
const documents = async () => {
  const at = (name, act, read = page) => step('document', name, act, read);
  const page = () =>
    inPage(`
      const pane = one('.mdpane');
      if (!pane) return null;
      const field = one('.mdpane .mded');
      const view = one('.mdpane .mdview');
      const title = one('#list .term.on .nm, #list .term.on').innerText;
      return {
        view: one('.mdpane .mdseg .on')?.dataset.v,
        text: field ? field.value : null,
        read: view ? view.innerText.trim() : null,
        unsaved: { mark: /[●✎]/.test(title), save: !one('.mdpane .mdsave').disabled },
        asks: all('.mdnote [data-a]').map((x) => x.dataset.a),
      };`);
  const view = (v) => press(`.mdpane .mdseg [data-v="${v}"]`);
  const FIELD = '.mdpane .mded';
  const READ = answers['markdown markdown:read'];
  /** The program sees another text on the disk. */
  const onDisk = (text) => {
    READ.text = text;
    event('markdown', 'changed', '<project>/notes.md');
  };

  await at(
    '"+" shows the documents of the project',
    () => plus('addMarkdownOpen'),
    () => inPage(`return all('.dlg .mdli').map((x) => x.title);`),
  );
  await at('one of them is opened', () => press('.dlg .mdli[data-i="1"]'));
  await at('only to edit', () => view('edit'));
  await at('typed', () => type(FIELD, 'One word'));
  await at('Ctrl+S', () => key('S', 'control'));
  await at('Ctrl+S with nothing to save', () => key('S', 'control'));
  await at('a word is made bold', async () => {
    await inPage(`one('${FIELD}')?.setSelectionRange(4, 8);`);
    await press('.mdpane .mdtools [data-t="bold"]');
  });
  await at('the button that saves', () => press('.mdpane .mdsave'));
  /** What each way to change the word "word" makes of it. */
  const made = {};
  const changed = async (what, act) => {
    const text = () => inPage(`return one('${FIELD}').value;`);
    await type(FIELD, 'word');
    await inPage(`one('${FIELD}').select();`);
    await act();
    await until(async () => (await text()) !== 'word');
    made[what] = await text();
  };
  await at(
    'each button of the text',
    async () => {
      for (const t of TOOLS) await changed(t, () => press(`.mdpane .mdtools [data-t="${t}"]`));
    },
    async () => ({ ...made }),
  );
  await at(
    'the keys of the text',
    async () => {
      for (const k of TOOLS) delete made[k];
      for (const k of ['B', 'I', 'K']) await changed(`Ctrl+${k}`, () => key(k, 'control'));
      await changed('Tab', () => key('Tab'));
    },
    async () => ({ ...made }),
  );
  await at('both views, the text of the page follows', async () => {
    await view('split');
    await type(FIELD, 'Two words, [a file](more.pdf) and ![a picture](one.png)');
  });
  await at('a link to a file', () => press('.mdpane .mdview a'));
  await at('larger letters', () => press('.mdpane .mdsize [data-z="1"]'));
  await at('letters as in the settings', () => press('.mdpane .mdsize .mdz'));
  await at('smaller letters', () => press('.mdpane .mdsize [data-z="-1"]'));
  await at('the file has changed on the disk', () => onDisk('From the disk'));
  await at('the own text is kept', () => press('.mdnote [data-a="keep"]'));
  await at('it has changed once more, and is loaded', async () => {
    onDisk('From the disk again');
    await press('.mdnote [data-a="load"]');
  });
  await at('changed with nothing unsaved', () => onDisk('The last one'));
  await at('closed with a change, and the question is cancelled', async () => {
    await type(FIELD, 'Not saved');
    await press('#list .term.on .x');
    await press('.dlg .cancel');
    await gone('.dlg');
  });
  const SAVED = answers['markdown markdown:save'];
  await at('closed with a change that main cannot save: it stays', async () => {
    answers['markdown markdown:save'] = { ok: false, error: 'no room on the disk' };
    await press('#list .term.on .x');
    await press('.dlg .save');
  });
  await at('closed, and the change is saved', async () => {
    answers['markdown markdown:save'] = SAVED;
    await press('#list .term.on .x');
    await press('.dlg .save');
  });
  await at('one is found by its name', async () => {
    READ.text = '[a site](https://example.com/page) and [the notes](../notes.md)';
    await plus('addMarkdownOpen');
    await type('.dlg .field', 'more');
    key('Return');
  });
  // A tab of a site would go to the network, so Browser gives none here: the address goes to main.
  await at(
    'a link to a site',
    async () => {
      await inPage(`window.KermachBrowserOpen = (address) => void (window.siteAsked = address);`);
      await press('.mdpane .mdview a[href^="https"]');
    },
    () => inPage(`return { 'asked for a tab': window.siteAsked };`),
  );
  await at('a link to another document', () => press('.mdpane .mdview a[href$="notes.md"]'));
  await at('the other document is closed', () => press('#list .term.on .x'));
  await at('changed in both views, then only to read', async () => {
    await view('split');
    await type(FIELD, 'Dropped');
    await view('view');
  });
  await at('closed, and the change is dropped', async () => {
    await press('#list .term.on .x');
    await press('.dlg .drop');
  });
  await at('a new document', async () => {
    READ.text = '';
    await plus('addMarkdownNew');
    await type('.dlg .field', 'docs/new.md');
    await press('.dlg .ok');
  });
  await at('the new one is closed', () => press('#list .term.on .x'));
  // The window of the system is opened by main, so here it is only an answer.
  await at('a file chosen in the window of the system', async () => {
    READ.text = 'From another folder';
    await plus('addMarkdownOpen');
    await press('.dlg .pick');
  });
  await at('the chosen one is closed', () => press('#list .term.on .x'));
};

/** "Prompts": who, and the files in the order in which they are read. */
const prompts = async () => {
  const at = (name, act, read = page) => step('prompts', name, act, read);
  const FILES = Object.entries(answers).flatMap(([k, v]) =>
    k.startsWith('prompts context') ? [...(v.files || []), ...(v.agent ? [v.agent] : [])].map((f) => f.path) : [],
  );
  const page = () =>
    inPage(`
      const pane = one('.prpane');
      return pane && {
        who: all('button[data-k]', pane).map((x) => x.dataset.k),
        groups: all('.prl .prh', pane).length,
        on: all('button.on[data-k]', pane).map((x) => x.dataset.k),
        files: wordsIn(one('.prpane .prr'), ${q([...new Set(FILES)])}),
        text: wordsIn(one('.prpane .prr'), ['The rules of this project']),
      };`);
  const who = (k) => press(`.prpane button[data-k="${k}"]`);
  await at('"+" opens it', () => plus('addPrompts'));
  await at('a file is unfolded', () => press('.prpane .prctx details:nth-of-type(2) summary'));
  await at('Codex', () => who('codex'));
  await at('an agent of the project', () => who('agent:builder'));
  await at('the same once more: read again', () => who('agent:builder'));
  await at('an agent that is no more', () => who('agent:reviewer'));
  await at('its row reads all anew', () => row('plugin-prompts').then(closeRight));
  await at('closed', () => press('#list .term.on .x'));
};

/** The limits: the row at the bottom and the window "Continue after reset". */
const limits = async () => {
  const at = (name, act, read = shows) => step('limits', name, act, read);
  const GET = answers['limits get'];
  const DLG = '#plugin-limits-dlg';
  /** What is beside the row. */
  const BESIDE = {
    settings: '#limitsContinueOpen',
    timers: '#limitsTimerBar',
    messages: '#limitsContinueMany',
    'Claude itself': '#limitsContinueClaudeSelfBar',
    cancel: '.lcancel',
  };
  const shows = () =>
    inPage(`
      const box = one('${DLG}');
      return {
        row: all('#plugin-limits [data-key]').map((x) => x.dataset.key),
        beside: buttonsIn(one('#plugin-limits-continue'), ${q(BESIDE)}),
        window: box && {
          on: one('#limitsContinueOn').checked,
          text: one('#limitsContinueText').value,
          tabs: all('.lctab-on', box).map((x) => ({
            sid: x.dataset.sid,
            on: x.value,
            text: one('.lctab-text[data-sid="' + x.dataset.sid + '"]').value,
            timer: ['on', 'h', 'm', 'text'].map((k) => {
              const el = one('.lctimer-' + k + '[data-sid="' + x.dataset.sid + '"]');
              return el && (k === 'on' ? el.checked : el.value);
            }),
          })),
          waiting: all('#limitsContinueCases .lcancel').map((x) => x.dataset.key),
          note: !!one('#limitsContinueClaudeSelf'),
        },
      };`);
  /** What main keeps: each answer is the whole of it, as the window draws it. */
  const change = (patch) => {
    GET.continue = { ...GET.continue, ...patch };
    for (const cmd of ['continueSet', 'continueTabSet', 'timerSet', 'continueCancel'])
      answers[`limits ${cmd}`] = GET.continue;
  };
  const tab = (sid, patch) => change({ tabs: GET.continue.tabs.map((x) => (x.sid === sid ? { ...x, ...patch } : x)) });
  after['limits continueSet'] = change;
  after['limits continueTabSet'] = ({ sid, ...patch }) => tab(sid, patch);
  after['limits timerSet'] = ({ sid, ...timer }) => tab(sid, { timer });
  after['limits continueCancel'] = (k) => change({ cases: GET.continue.cases.filter((x) => x.key !== k) });
  const of = (part) => `${DLG} .${part}[data-sid="one"]`;

  await at('the row', () => {});
  await at('the console of the credits', () => press('#plugin-limits [data-key="credits"] a'));
  await at('the window opens', () => press(BESIDE.settings));
  await at('it is turned on', () => press('#limitsContinueOn'));
  await at('its text', async () => {
    await type('#limitsContinueText', 'Go on, please');
    key('Return');
    p.wc.sendInputEvent({ type: 'char', keyCode: '\r' });
  });
  await at('a tab is turned off', () => choose(of('lctab-on'), 'off'));
  await at('the text of a tab', async () => {
    await type(of('lctab-text'), 'Go on here');
    await press(`${DLG} h2`);
  });
  await at('the timer of a tab', () => press(of('lctimer-on')));
  await at('the hours of the timer', async () => {
    await type(of('lctimer-h'), '2');
    await press(`${DLG} h2`);
  });
  await at('the minutes of the timer', async () => {
    await type(of('lctimer-m'), '30');
    await press(`${DLG} h2`);
  });
  await at('the text of the timer', async () => {
    await type(of('lctimer-text'), 'Look again');
    await press(`${DLG} h2`);
  });
  await at('a message is cancelled in the window', () => press('#limitsContinueCases .lcancel[data-key="k1"]'));
  await at('Escape keeps what was typed', async () => {
    await type('#limitsContinueText', 'Typed last');
    key('Escape');
  });
  await at('the other message is cancelled in the row', () => press('#plugin-limits-continue .lcancel'));
  await at('main tells of two messages, timers and Claude itself', () => {
    change({
      cases: [1, 2].map((n) => ({ key: `n${n}`, title: `tab ${n}`, at: Date.now() + 9e6 })),
      claudeSelf: true,
      timerTabs: 2,
    });
    event('limits', 'continue', GET.continue);
  });
  await at('the number of the messages opens the window', () => press(BESIDE.messages));
  await at('it is closed', () => press('#limitsContinueClose'));

  await at('the number of the timers opens the window', () => press(BESIDE.timers));
  await at('a tab is turned on', () => choose(of('lctab-on'), 'on'));
  await at('a tab is as all of them', () => choose(of('lctab-on'), ''));
  await at('the timer of a tab is turned off', () => press(of('lctimer-on')));
  await at('it is turned off', () => press('#limitsContinueOn'));
  await at('the tabs change while the text of one is typed', async () => {
    await type(of('lctab-text'), 'Half a word');
    tab('one', { title: 'the first tab, renamed' });
    event('limits', 'continue', GET.continue);
  });
  /** The focus stays in the field, so only the closing of the window can save it. */
  const typedAndClosed = async (part, text) => {
    if (!(await inPage(`return !!one('${DLG}');`))) await press(BESIDE.settings);
    await type(of(part), text);
    key('Escape');
    await gone(DLG);
  };
  await at('Escape keeps the text of a tab', () => typedAndClosed('lctab-text', 'Typed for the tab'));
  await at('Escape keeps the text of a timer', () => typedAndClosed('lctimer-text', 'Typed for the timer'));
  await at('Escape keeps the minutes of a timer', () => typedAndClosed('lctimer-m', '45'));
  await at('a press beside the window closes it', () => press(BESIDE.settings).then(() => press(DLG)));
};

/** "Credits": the tasks, each button of a task in each state, the batches and the form of a new batch. */
const credits = async () => {
  const at = (name, act, read = page) => step('credits', name, act, read);
  const LIST = answers['credits list'];
  /** The buttons of a task and of a batch, by what they do. */
  const acts = (list) => Object.fromEntries(Object.entries(list).map(([k, a]) => [k, `button[data-act="${a}"]`]));
  const TASK = acts({
    run: 'run',
    stop: 'stop',
    retry: 'retry',
    accept: 'accept',
    diff: 'diff',
    redo: 'redo',
    reject: 'reject',
    log: 'log',
    answer: 'answer',
  });
  const BATCH = acts({
    sum: 'pkSummary',
    cancel: 'pkCancel',
    errored: 'pkErrored',
    expired: 'pkExpired',
    paused: 'pkPaused',
    truncated: 'pkTruncated',
    remove: 'pkRemove',
  });
  const page = () =>
    inPage(`
      const box = one('#plugin-credits-panel');
      return box && {
        words: wordsIn(box, ${q(['4,20', '7,50', '20,00', 'the log of a task', 'the changes of a task', 'the answer of a task', 'the sum of a batch', 'no such key'])}),
        tasks: Object.fromEntries(all('[data-id]', box).map((x) => [x.dataset.id, buttonsIn(x, ${q(TASK)}).join(' ')])),
        batches: Object.fromEntries(all('[data-pack]', box).map((x) => [x.dataset.pack, buttonsIn(x, ${q(BATCH)}).join(' ')])),
        forms: all('form[data-form]', box).map((x) => x.dataset.form),
        checked: all('input[type="checkbox"][data-act]', box).map((x) => x.dataset.act + ': ' + x.checked),
      };`);
  const task = (id, act) => press(`#plugin-credits-panel [data-id="${id}"] [data-act="${act}"]`);
  const batch = (id, act) => press(`#plugin-credits-panel [data-pack="${id}"] button[data-act="${act}"]`);
  const button = (act) => press(`#plugin-credits-panel button[data-act="${act}"]`);
  const read = async (id, act) => {
    await task(id, act);
    await until(() => calls.some(([name]) => /^credits (log|diff)$/.test(name)));
  };
  /** The text of a task under the list is closed: a timer reads it no more. */
  const close = (id, again = '') =>
    at(`${id} is closed${again}`, () => task(id, 'select')).then(() => delete last['credits log']);
  const change = (id, patch) =>
    Object.assign(
      LIST.jobs.find((x) => x.id === id),
      patch,
    );

  await at('it is opened', () => row('plugin-credits').then(closeRight));
  await at('a task is started', () => task('c1', 'run'));
  await close('c1');
  await at('the log of a running task', () => read('c2', 'log'));
  await close('c2');
  await at('a running task is stopped', () => task('c2', 'stop'));
  await at('a lost task is started again', () => task('c3', 'run'));
  await close('c3');
  await at('the changes of a task', () => read('c4', 'diff'));
  await close('c4');
  after['credits accept'] = (id) => change(id, { decision: 'принято' });
  await at('a task is accepted', () => task('c4', 'accept'));
  await at('a task may do what it asked for, and goes on', () => task('c5', 'retry'));
  await close('c5');
  await at('a failed task is started again', () => task('c6', 'run'));
  await close('c6');
  await at('the answer of a task', () => read('c7', 'answer'));
  await close('c7');
  await at('a press on the name of a task', () => read('c6', 'select'));
  await close('c6', ' again');
  await at('the first press on "reject"', () => task('c5', 'reject'));
  await at('the second one rejects', () => task('c5', 'reject'));
  await at('a task is to be done better', async () => {
    await task('c4', 'redo');
    await type('form[data-form="redo"] textarea', 'Shorter, please');
    await press('form[data-form="redo"] button[type="submit"]');
  });
  await close('c4', ' again');
  await at('that form is sent empty, then cancelled', async () => {
    await task('c4', 'redo');
    await press('form[data-form="redo"] button[type="submit"]');
    await button('redoCancel');
  });
  await at('the queue is started', () => button('queue'));
  await at('a new task is refused', async () => {
    answers['credits add'] = { error: 'no such key' };
    await button('form');
    await type('form[data-form="add"] [name="title"]', 'Translate the page');
    await type('form[data-form="add"] [name="text"]', 'All of it');
    await choose('form[data-form="add"] [name="kind"]', 'запрос');
    await type('form[data-form="add"] [name="model"]', 'haiku');
    await choose('form[data-form="add"] [name="effort"]', 'низкое');
    await type('form[data-form="add"] [name="check"]', 'npm test');
    await button('save');
  });
  await at('the same task is added', async () => {
    answers['credits add'] = { id: 'c10' };
    await button('save');
  });
  await at('a task without a title is not added', () => button('form').then(() => button('save')));
  await at('the form is hidden', () => button('form'));
  const box = (act) => press(`#plugin-credits-panel input[data-act="${act}"]`);
  after['credits topup'] = (on) => (LIST.settings.topup = on);
  after['credits batchAgents'] = (on) => (LIST.settings.batchAgents = on);
  await at('the rest is to be spent', () => box('topup'));
  await at('the agents may send batches', () => box('batchAgents'));

  await at('the batches are asked for now', () => button('pkCheck'));
  await at('the sum of a batch', () => batch('p1', 'pkSummary'));
  await at('the sum is closed', () => batch('p1', 'pkSummary'));
  await at('the first press on "cancel"', () => batch('p1', 'pkCancel'));
  await at('the second one cancels', () => batch('p1', 'pkCancel'));
  await at('the failed ones again', () => batch('p2', 'pkErrored'));
  await at('the expired ones again', () => batch('p2', 'pkExpired'));
  await at('the paused ones go on', () => batch('p3', 'pkPaused'));
  await at('the cut ones again', () => batch('p3', 'pkTruncated'));
  await at('a batch leaves the list', () => batch('p2', 'pkRemove'));

  const PACK = 'form[data-form="pack"]';
  /** The fields that choose the cards. */
  const FILTER = { cPhase: 'phase', cStatus: 'status', cDraft: 'draft', cQ: 'word' };
  const wizard = () =>
    inPage(`
      return {
        step: all('[data-act="pkStep"].cur').map((x) => x.dataset.step).join(),
        fields: all('${PACK} [name]').map((x) => (${q(FILTER)}[x.name] || x.name) + ' = ' + (x.type === 'checkbox' ? x.checked : x.value)),
        cards: all('${PACK} [data-card]').map((x) => x.dataset.card + ': ' + x.checked),
        words: wordsIn(one('#plugin-credits-panel'), ${q(['docs/one.md', '.env', '0,50', '1,75', 'no such key'])}),
        send: all('[data-act="pkSend"]').map((x) => !x.disabled),
      };`);
  const next = () => button('pkNext');
  await at('the form of a new batch', () => button('pkForm'), wizard);
  await at(
    'the name, and the second step',
    async () => {
      await type(`${PACK} [name="name"]`, 'News');
      await next();
    },
    wizard,
  );
  await at('a recipe fills it in', () => choose(`${PACK} [name="recipe"]`, 'cards'), wizard);
  await at('back: the cards of the board', () => button('pkBack'), wizard);
  await at('the cards of a phase', () => choose(`${PACK} [name="cPhase"]`, 'f2'), wizard);
  await at('the cards of a status', () => choose(`${PACK} [name="cStatus"]`, 'todo'), wizard);
  await at('the cards without drafts', () => choose(`${PACK} [name="cDraft"]`, 'no'), wizard);
  await at(
    'the cards with a word',
    async () => {
      await type(`${PACK} [name="cQ"]`, 'page');
      key('Return');
      p.wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    },
    wizard,
  );
  await at('all the cards that are shown', () => button('pkAll'), wizard);
  await at('none of them', () => button('pkClear'), wizard);
  await at('one of them', () => press(`${PACK} [data-card="t7"]`), wizard);
  await at('the third step', () => press('[data-act="pkStep"][data-step="3"]'), wizard);
  await at('the price of the cards', () => button('pkEstimate'), wizard);
  await at(
    'the files of the project instead',
    async () => {
      await press('[data-act="pkStep"][data-step="1"]');
      await choose(`${PACK} [name="source"]`, 'files');
      await type(`${PACK} [name="files"]`, 'docs/*.md');
    },
    wizard,
  );
  await at(
    'its instruction and its tools',
    async () => {
      await next();
      await type(`${PACK} [name="instruction"]`, 'Say it in five lines');
      await next();
      await choose(`${PACK} [name="model"]`, 'opus');
      await type(`${PACK} [name="maxTokens"]`, '900');
      await choose(`${PACK} [name="effort"]`, 'high');
      for (const tool of ['web', 'fetch', 'code']) await press(`${PACK} [name="${tool}"]`);
    },
    wizard,
  );
  await at('the price of the files', () => button('pkEstimate'), wizard);
  await at(
    'main does not send it',
    async () => {
      answers['credits batchSend'] = { error: 'no such key' };
      await button('pkSend');
    },
    wizard,
  );
  await at('it is sent', async () => {
    answers['credits batchSend'] = { ok: true };
    await button('pkBack');
    await button('pkEstimate');
    await button('pkSend');
  });
  const to = (n) => press(`[data-act="pkStep"][data-step="${n}"]`);
  await at(
    'lines instead of files, and the rest as it is',
    async () => {
      await button('pkForm');
      await choose(`${PACK} [name="source"]`, 'lines');
      await type(`${PACK} [name="lines"]`, 'The first line\nThe second line');
    },
    wizard,
  );
  await at('the price of the lines', () => to(3).then(() => button('pkEstimate')), wizard);
  await at('without a name it is not sent', () => button('pkSend'), wizard);
  await at('the lines are sent', async () => {
    await to(1);
    await type(`${PACK} [name="name"]`, 'Lines');
    await to(3);
    await button('pkEstimate');
    await button('pkSend');
  });
  await at('the rest is not to be spent', () => box('topup'));
  await at('the agents may not send batches', () => box('batchAgents'));
  const speak = (lang) => p.js(`window.kermach.settings.set({ lang: '${lang}' }).then(() => 0)`);
  await at(
    'another language',
    () => speak('en'),
    () => inPage(`return { batches: all('[data-pack]').length };`),
  );
  await at('the language of the plugin itself', () => speak('ru'));
  await at('closed', () => press('#list .term.on .x'));
};

run(async (window, d) => {
  p = window;
  // The size of the page does not depend on the screen of the computer: what is under a hand is the same.
  await p.wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  NAMES.push([String(new URL(p.wc.getURL()).searchParams.get('id')), '<id>']);

  /** The calls of the start, by their page: the plugins do not wait for one another. */
  const OF = {
    handoff: /^history /,
    several: /^git /,
    document: /^markdown /,
    prompts: /^prompts /,
    limits: /^limits /,
    credits: /^credits /,
  };
  const atStart = (page) => calls.filter(([name]) => OF[page].test(name));
  const isStart = (page) => isDeepStrictEqual(atStart(page), RECORDS[page]?.['at the start']);
  await until(() => Object.keys(OF).every(isStart));
  await sleep(400);
  for (const page of Object.keys(OF))
    check(`${page}, at the start`, isStart(page), isStart(page) ? '' : `is ${q(atStart(page))}`);

  // The program of this tab is no agent: the menu of a tab only sees that its kind is one.
  const sid = await d.tab('agent', 'claude');
  NAMES.push([sid, '<sid>']);
  await until(() => inPage(`return !!one('#list .term[data-sid="${sid}"]');`));

  await handoff(sid);
  await several();
  await documents();
  await prompts();
  await limits();
  await credits();

  check('every call has an answer in the files', !unknown.size, [...unknown].join(', '));
  const unused = Object.keys(answers).filter((k) => !askedFor.has(k));
  check('every answer in the files was asked for', !unused.length, unused.join(', '));
  const listed = Object.entries(RECORDS).flatMap(([page, { steps }]) => Object.keys(steps).map((s) => `${page}, ${s}`));
  const undone = listed.filter((s) => !did.has(s));
  check('every step in the files was made', !undone.length, undone.join(' | '));
  const tabs = (await d.c.request('list', {})).sessions.map((x) => x.sid).filter((x) => x !== sid);
  check('no page has started a tab', !tabs.length, tabs.join());
  const started = fs.existsSync(STARTED) ? fs.readFileSync(STARTED, 'utf8').trim() : '';
  check('no program of an agent has run', !started, started.replace(/\s+/g, ' ').slice(0, 300));
});
