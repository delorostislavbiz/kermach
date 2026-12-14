// kermach-transcript: the parts of session 6a `plugins` (sessions/plugins.cjs) that call the channels S5 moves
// (docs/main-design.md §8.2). Not a session of its own.
//
// Each call goes through the page's own bridge object (window.kermach, window.auto, window.tasks, window.dashboard),
// with the arguments the page itself passes, one after another. A call that would start something outside the run
// is made with an argument the handler refuses before it starts anything: "Run now" and the sign-in browser of
// automations (both a detached `--automation` run) with an unknown automation or a bad address, the agent of a task
// with an unknown task. That is the departure from §7.3 "driven by the page's own elements" for these calls (part 4
// of S3): the forms of the three windows are many screens; the bridge is the line the pages call.
'use strict';
const fs = require('fs');
const path = require('path');
const { callMoved, viaMoved } = require('../moved-members.cjs');

/**
 * The built-in plugins with a checkbox in Settings (plugins:list; the browser has its own). Left out: `stream` (off by
 * default): on, it listens on 127.0.0.1:47821, a fixed port that the owner's own Kermach uses for the same plugin, and
 * seven runs at once would race for it; `themes` has no checkbox (it is the theme list).
 */
const PLUGINS = [
  'automations',
  'browser',
  'credits',
  'files',
  'frame',
  'git',
  'history',
  'limits',
  'markdown',
  'prompts',
  'roadmap',
  'tasks',
  'translate',
];

/** The project folder's files the calls use. @param {string} dir */
function prepare(dir) {
  fs.writeFileSync(path.join(dir, 'README.md'), '# plug\n\nA file for the markdown plugin.\n');
}

/**
 * The page runs `list` — [label, expression] — one after another, each awaited at most 10 s; a call that throws in
 * the page is noted and the next goes on. Returns the labels that threw in the page (not in main).
 * @param {[string, string][]} list
 */
// The pages forbid eval (their CSP), so the calls are written into the script itself.
const run = (list) => `(async () => {
  const bad = [];
  const wait = (p) => Promise.race([Promise.resolve(p), new Promise((r) => setTimeout(r, 10000))]);
${list.map(([label, code]) => `  try { await wait(${code}); } catch (e) { bad.push(${JSON.stringify(label)} + ': ' + String((e && e.message) || e)); }`).join('\n')}
  return bad;
})()`;

// A member S5 moved is called as test/transcripts/moved-members.cjs gives it (the arguments of the baseline's call).
const step = (name, win, list) => ({
  name,
  run: async (h) => {
    const w = await win(h);
    const bad = await h.js(w, run(list.map(([label, code]) => [label, viaMoved(code)])));
    // A call that throws in the page (a member that is not there) is a fault of the session, not an answer of main.
    if (bad.length) throw new Error(`${name}: ${bad.join('; ')}`);
  },
});

/** The project window: browser, markdown, automations summary, credits grants. */
const projectSteps = (win) => [
  step('browser-calls', win, [
    ['list', 'kermach.browser.list()'],
    ['views', 'kermach.browser.views()'],
    ['views-set', 'kermach.browser.setViews({ mobile: { width: 390, height: 844 } })'],
    ['marks', 'kermach.browser.marks()'],
    ['marks-set', "kermach.browser.setMarks([{ title: 'kermach', url: 'https://example.invalid/' }])"],
    ['perms', 'kermach.browser.perms()'],
    ['perms-set', "kermach.browser.setPerms({ 'https://example.invalid': { clipboard: false } })"],
    ['shared', 'kermach.browser.shared()'],
    ['shared-set', 'kermach.browser.setShared(false)'],
    ['shot', 'kermach.browser.shot(0)'],
    ['pick', 'kermach.browser.pick(0, false)'],
    ['view', "kermach.browser.view(0, 'mobile')"],
    ['download-answer', "kermach.browser.downloadAnswer('no-such-download', false)"],
    ['save', 'kermach.browser.save([], true)'],
  ]),
  step('markdown-calls', win, [
    ['list', 'kermach.markdown.list()'],
    ['tabs', 'kermach.markdown.tabs()'],
    ['resolve', "kermach.markdown.resolve('README.md')"],
    ['has', "kermach.markdown.has('README.md')"],
    [
      'read',
      "kermach.markdown.resolve('README.md').then((r) => kermach.markdown.read((r && (r.file || r.path)) || 'README.md'))",
    ],
    [
      'watch',
      "kermach.markdown.resolve('README.md').then((r) => kermach.markdown.watch((r && (r.file || r.path)) || 'README.md', true))",
    ],
    [
      'save',
      "kermach.markdown.resolve('README.md').then((r) => kermach.markdown.save((r && (r.file || r.path)) || 'README.md', '# plug\\n\\nSaved by the session.\\n', '\\n', false))",
    ],
    ['create', "kermach.markdown.create('notes')"],
    [
      'image',
      "kermach.markdown.resolve('README.md').then((r) => kermach.markdown.image((r && (r.file || r.path)) || 'README.md', 'no-such.png'))",
    ],
    ['pick', 'kermach.markdown.pick()'],
    ['save-tabs', 'kermach.markdown.saveTabs([])'],
  ]),
  step('auto-credits-calls', win, [
    ['auto-summary', callMoved('auto.summary', '')],
    ['credits-grants', callMoved('apiKey.grants', "'list'")],
  ]),
];

/** A plugin's window: every channel of its bridge. */
const windowSteps = (name, win) => {
  const w = (h) => win(h, name);
  if (name === 'automations')
    return [
      step('automations-calls', w, [
        ['list', 'auto.list()'],
        ['templates', 'auto.templates()'],
        [
          'save',
          "auto.save({ name: 'session', agent: 'claude', model: 'auto', budget: 1, repeat: { kind: 'daily', time: '09:00' }, on: false, task: 'A task of the session.' }).then((r) => (window.__dir = r && r.dir, r))",
        ],
        ['runs', 'auto.runs(window.__dir)'],
        ['run', "auto.run(window.__dir, 'no-such-run')"],
        ['toggle-off', 'auto.toggle(window.__dir, false)'],
        ['stop', 'auto.stop(window.__dir)'],
        ['resume', "auto.resume(window.__dir, 'no-such-run')"],
        ['batch-open', "auto.batchOpen(window.__dir, 'no-such-run')"],
        ['folder', 'auto.folder(window.__dir)'],
        ['copy', "auto.copy(window.__dir, 'no-such-run', 'open')"],
        ['copies', 'auto.copies(window.__dir)'],
        ['spend-limit', 'auto.spendLimit(5)'],
        ['script', 'auto.script(window.__dir)'],
        ['script-ok', "auto.scriptOk(window.__dir, 'no-such-hash', false)"],
        ['perm', "auto.perm(window.__dir, 'command', 'git status')"],
        ['perm-ok', "auto.permOk(window.__dir, 'command', 'git status', 'no-such-hash')"],
        ['review', 'auto.review(window.__dir)'],
        ['review-ok', "auto.reviewOk(window.__dir, 'no-such-hash')"],
        ['from-template', "auto.fromTemplate('no-such-template', '')"],
        ['compose', "auto.compose('', '')"],
        ['run-now (refused: no such automation)', "auto.runNow('no-such-automation')"],
        ['login (refused: no address)', "auto.login('', 'no address')"],
        ['delete', 'auto.remove(window.__dir)'],
      ]),
    ];
  if (name === 'tasks')
    return [
      step('tasks-calls', w, [
        ['list', 'tasks.list()'],
        ['agents', 'tasks.agents()'],
        ['prefs', 'tasks.prefs({})'],
        ['parse', "tasks.parse('Buy milk tomorrow', {})"],
        ['filter', "tasks.filter('all', '')"],
        ['log', "tasks.log('', '2026-11')"],
        [
          'quick',
          "tasks.list().then((l) => tasks.quick('A task of the session', (l && l.projects && l.projects[0] && l.projects[0].path) || '', {})).then((r) => (window.__t = r, r))",
        ],
        ['get', "tasks.get(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')"],
        ['card', "tasks.card(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')"],
        [
          'edit',
          "tasks.edit(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', { title: 'Edited' })",
        ],
        [
          'describe',
          "tasks.describe(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'A description.')",
        ],
        [
          'comment',
          "tasks.comment(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'A comment.')",
        ],
        [
          'sub',
          "tasks.sub(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'A subtask')",
        ],
        [
          'fold',
          "tasks.fold(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', true)",
        ],
        [
          'move',
          "tasks.move(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'top')",
        ],
        [
          'history',
          "tasks.history(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')",
        ],
        [
          'detach',
          "tasks.detach(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'no-such-file')",
        ],
        ['export', "tasks.exportCsv(window.__t && window.__t.project || '', '')"],
        ['import', "tasks.importCsv(window.__t && window.__t.project || '', 'title\\nImported', '')"],
        ['quickMany', "tasks.quickMany(['One more task', 'And one more'], window.__t && window.__t.project || '')"],
        // The file dialog of an attachment: the recorder's double answers it as cancelled.
        [
          'attachPick',
          "tasks.attachPick(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')",
        ],
        // Refused before anything opens: no copy of the file on disk; not an http, https or mailto address.
        [
          'openFile (refused: no such file)',
          "tasks.openFile(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', 'no-such-file').catch((e) => ({ rejected: String(e && e.message) }))",
        ],
        [
          'openUrl (refused: not a web address)',
          "tasks.openUrl('not a web address').catch((e) => ({ rejected: String(e && e.message) }))",
        ],
        // No agent tab of the task: answered with "the tab is gone" before any window or tab is touched.
        ['agentGo (refused: no agent tab)', "tasks.agentGo(window.__t && window.__t.project || '', 'no-such-task')"],
        ['missedClear', 'tasks.missedClear()'],
        ['done', "tasks.done(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')"],
        [
          'undoDone',
          "tasks.undoDone(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task', '')",
        ],
        [
          'done again',
          "tasks.done(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')",
        ],
        [
          'reopen',
          "tasks.reopen(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')",
        ],
        [
          'solve (refused: no such task)',
          "tasks.solve(window.__t && window.__t.project || '', 'no-such-task', 'claude')",
        ],
        [
          'remove',
          "tasks.remove(window.__t && window.__t.project || '', window.__t && window.__t.id || 'no-such-task')",
        ],
        [
          'restore',
          "tasks.restore(window.__t && window.__t.project || '', [window.__t && window.__t.id || 'no-such-task'])",
        ],
      ]),
    ];
  if (name === 'dashboard') {
    const calls = step('dashboard-calls', w, [
      ['list', 'dashboard.list()'],
      ['project', "dashboard.project('no-such-project')"],
      ['tab', "dashboard.tab('no-such-project', 'no-such-tab')"],
    ]);
    return [
      {
        ...calls,
        run: async (h) => {
          await calls.run(h);
          // While its window is open, main collects the dashboard every 5 s (main/dashboard-window.ts POLL_MS, the
          // same in 1.1.1), with a daemon `list` on main's connection. The steps before take about as long, so the
          // timer fell on either side of the start of `dashboard-close`. The step ends after the next collection:
          // it is in this step, whose own dashboard.list() already makes the same `list`, and the next one is 5 s
          // away when the window is closed.
          await h.nextRecord(
            (r) =>
              r.k === 'daemon' &&
              r.dir === 'c2d' &&
              String(r.conn).startsWith('window:main') &&
              r.msg &&
              r.msg.cmd === 'list',
            10000,
            "the dashboard's timed collection",
          );
        },
      },
    ];
  }
  return [];
};

/** The Projects window: the calls of its own that S5 moves. */
const projectsSteps = (win) => [
  step('projects-calls', win, [
    ['history-waits', callMoved('history.waits', 'true')],
    ['tasks-summary', callMoved('tasks.summary', '')],
    ['auto-summary', callMoved('auto.summary', '')],
    ['browser-views', 'kermach.browser.views()'],
  ]),
];

module.exports = { PLUGINS, prepare, projectSteps, windowSteps, projectsSteps };
