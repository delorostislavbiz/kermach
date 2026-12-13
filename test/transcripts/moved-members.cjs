// kermach-transcript: the members of main/preload.cjs that S5 removed (docs/main-design.md §8.4), as the sessions still
// call them. Each is the source of a page function with the removed member's signature and its argument shaping
// (`!!fresh`, `project || ''`, `o || {}`, two arguments where the member passed two), calling the new form, so the call
// that reaches main has the arguments of the baseline's call before its rename (test/transcripts/moved.json).
// Test code only: the program's own callers do the same shaping where they call (renderer/dialogs.js, …).
'use strict';

/** The removed member's path in window.kermach -> the source of the function that replaces it in the page. */
const MOVED_MEMBERS = {
  'apiKey.grants': "(op, arg) => window.kermach.plugin.call('credits', 'credits:grants', op, arg)",
  'auto.summary': "(project) => window.kermach.plugin.call('automations', 'auto:summary', project || '')",
  'auto.open': "(o) => window.kermach.plugin.call('automations', 'auto:open', o || {})",
  'dashboard.open': "() => window.kermach.plugin.call('dashboard', 'dashboard:open')",
  'history.waits': "(fresh) => window.kermach.plugin.call('history', 'history:waits', !!fresh)",
  'markdown.resolve': "(target) => window.kermach.plugin.call('markdown', 'markdown:resolve', target)",
  'markdown.has': "(name) => window.kermach.plugin.call('markdown', 'markdown:has', name)",
  'markdown.read': "(file) => window.kermach.plugin.call('markdown', 'markdown:read', file)",
  'markdown.save':
    "(file, text, eol, bom) => window.kermach.plugin.call('markdown', 'markdown:save', file, text, eol, bom)",
  'markdown.watch': "(file, on) => window.kermach.plugin.call('markdown', 'markdown:watch', file, !!on)",
  'markdown.list': "() => window.kermach.plugin.call('markdown', 'markdown:list')",
  'markdown.create': "(name) => window.kermach.plugin.call('markdown', 'markdown:create', name)",
  'markdown.pick': "() => window.kermach.plugin.call('markdown', 'markdown:pick')",
  'markdown.image': "(file, src) => window.kermach.plugin.call('markdown', 'markdown:image', file, src)",
  'markdown.tabs': "() => window.kermach.plugin.call('markdown', 'markdown:tabs')",
  'markdown.saveTabs': "(list) => window.kermach.plugin.call('markdown', 'markdown:save-tabs', list)",
  'tasks.summary': "() => window.kermach.plugin.call('tasks', 'tasks:summary')",
  'tasks.open': "() => window.kermach.plugin.call('tasks', 'tasks:open')",
};

/** A page expression: the object of the moved members, by path. */
const movedObject = () =>
  `({ ${Object.entries(MOVED_MEMBERS)
    .map(([p, f]) => `${JSON.stringify(p)}: ${f}`)
    .join(', ')} })`;

/** A page expression that calls the moved member `p` with the argument sources `args`. @param {string} p @param {string} args */
const callMoved = (p, args) => {
  if (!MOVED_MEMBERS[p]) throw new Error(`moved-members: no member ${p}`);
  return `(${MOVED_MEMBERS[p]})(${args})`;
};

/** A page expression with every `kermach.<moved member>(` call replaced by its function. @param {string} code */
const viaMoved = (code) =>
  code.replace(/kermach\.(\w+)\.(\w+)\(/g, (m, ns, name) =>
    MOVED_MEMBERS[`${ns}.${name}`] ? `(${MOVED_MEMBERS[`${ns}.${name}`]})(` : m,
  );

module.exports = { MOVED_MEMBERS, movedObject, callMoved, viaMoved };
