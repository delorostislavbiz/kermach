// The Projects window (screen 1 of the layout): projects by group, search, "Add folder", which agents run in a project and how many ordinary terminals.
// The window has no system frame: the page draws the title and buttons (renderer/next/projects.html).
// The project list is main\projects.js; the terminal count comes from the daemon, and the list updates itself on its events.
// A click on a project opens its window (main\project-window.js through ctx.openProject); the Projects window stays open.
// Which groups are collapsed and the "list / tiles" view are in projects-view.json in the data folder (as Orca keeps collapsedGroups in the view settings and not in the list).
import { app, BrowserWindow, dialog } from 'electron';
import type { OpenDialogOptions } from 'electron';
// The channels of the group projects (contract/ipc/projects.ts) go through main's IPC adapter (Migration 04 S6).
// The events main pushes to a page go through the adapter's typed emit (contract/events.ts, Migration 04 S6).
import { emit, part } from './ipc/adapter.ts';
import * as sender from './sender.ts';
import fs from 'fs';
import * as alive from './dir-alive.ts';
import path from 'path';
import { TARGETS } from './paths.ts';
import * as appScheme from './app-scheme.ts';
import * as legacyStorage from './legacy-storage.ts';
import * as pages from './pages.ts';
import * as startWatch from './start-watch.ts';
import * as projects from './projects.ts';
import * as windowState from './window-state.ts';
import * as settings from './settings.ts';
import * as i18n from './i18n.ts';
import * as windowButtons from './window-buttons.ts';
import * as catalog from './agents.ts';
import * as worktree from './worktree.ts';
import { isHushed, onHush } from './sound.ts';
import { countedState, factsOf, needOf } from './tab-need.ts';
import { pollCopies } from './copies-poll.ts';
import * as newProject from './new-project.ts';
// The daemon's reply timeout for list (t2022): if the daemon hangs, the window shows projects without tab counts and does not wait forever.
import { ANSWER_MS } from '../daemon/client.js';

const serveProjects = part('projects');

/**
 * data is the project list shared by the process: a launch with --project changes the same one. If absent, it is read here.
 * openProject opens the project window. If absent, a click is only written to the journal.
 * link is the link to the daemon from main\daemon-link.js: a new client after a link break (t125). If absent, only daemon is used.
 */
type Ctx = {
  dataDir: string;
  log: (m: string) => void;
  daemon: Promise<import('./daemon-wire.ts').DaemonClient>;
  data?: import('./projects').ProjectsData;
  openProject?: (p: import('./projects').Project) => void;
  link?: { onClient: (fn: (d: import('./daemon-wire.ts').DaemonClient) => void) => void };
};

let ctx: Ctx | null = null;
let data: import('./projects').ProjectsData | null = null;
let client: import('./daemon-wire.ts').DaemonClient | null = null;
let win: BrowserWindow | null = null;

/**
 * The window view: the keys of collapsed groups are the group id, or '_none' for "No group" (projects-page.js). "Pinned" cannot be collapsed.
 * mode is 'list' or 'tiles'. section is the left column's section (t2155): 'wait', 'run', 'all', 'pin' or 'g:<group id>' ('g:_none' is "No group");
 * with nothing saved it is 'all': probes look for the rows of test projects without a group.
 */
let view: { collapsed: string[]; mode: 'list' | 'tiles'; section: string } = {
  collapsed: [],
  mode: 'list',
  section: 'all',
};
/** A left-column section that can be remembered (t2155). */
const isSection = (s: unknown) => typeof s === 'string' && s.length <= 200 && /^(wait|run|all|pin|g:.+)$/.test(s);
let viewFile = '';

/** Reads the view once per process. If there is no file or it is corrupted, everything is expanded and the view is a list. */
function loadView(dataDir: string) {
  viewFile = path.join(dataDir, 'projects-view.json');
  try {
    const raw = JSON.parse(fs.readFileSync(viewFile, 'utf8'));
    if (raw && raw.v === 1 && Array.isArray(raw.collapsed))
      view.collapsed = raw.collapsed.filter((k: unknown) => typeof k === 'string');
    if (raw && raw.v === 1 && raw.mode === 'tiles') view.mode = 'tiles';
    if (raw && raw.v === 1 && isSection(raw.section)) view.section = raw.section;
  } catch {
    // nothing to do, as before
  }
}

/** Writes the view at once on every change: the window may be closed or the program killed at any moment. */
function saveView() {
  try {
    fs.writeFileSync(viewFile + '.tmp', JSON.stringify({ v: 1, ...view }, null, 2));
    fs.renameSync(viewFile + '.tmp', viewFile);
  } catch (e) {
    ctx?.log(`projects-view.json не записан: ${String(e)}`);
  }
}

const changed = () => {
  if (win && !win.isDestroyed()) emit(win.webContents, 'projects:changed');
};

/**
 * How many terminals each project has and how many of them are agents: project id to number. An agent is Claude, Codex or a system agent
 * (the kind 'agent:<id>', t183); an ordinary terminal is not an agent (t330).
 * kinds is the same by kind: terminal kind to number, { claude: 2, codex: 1, 'agent:grok': 1, term: 1 }; term is everything that is not an agent.
 * The page draws the agent icons from kinds (t325).
 * bg are the hidden tabs (meta.hidden, t1059: the Roadmap plugin's background maps): project id to number. They are not included in n, agents, kinds, states,
 * and the page writes them separately, as "1 in background" (t1238). One that needs the person is not among them: it stands in states.
 * states are counted by the rule "who needs the person" (tab-need.ts), so a number here is the number everywhere else.
 * The path is compared by id; in the daemon it is spelled as it was opened. The daemon has no finished terminals, so all are live.
 */
async function counts() {
  const n: Record<string, number> = {};
  const agents: Record<string, number> = {};
  const kinds: Record<string, Record<string, number>> = {};
  const states: Record<string, Record<string, number>> = {};
  const bg: Record<string, number> = {};
  if (!client) return { n, agents, kinds, states, bg };
  try {
    for (const s of (await client.request('list', {}, undefined, ANSWER_MS)).sessions) {
      if (!s.project) continue;
      const id = projects.projectId(s.project);
      const facts = factsOf(s, isHushed(s.sid));
      const state = countedState(facts);
      const hidden = !!(s.meta && s.meta.hidden);
      // The terminal state (t13): code to how many of the project's terminals are in it. Empty means no state, and it is not counted.
      if (state && (!hidden || needOf(facts) === 'you')) {
        const m = states[id] || (states[id] = {});
        m[state] = (m[state] || 0) + 1;
      } else if (hidden) bg[id] = (bg[id] || 0) + 1;
      if (hidden) continue;
      n[id] = (n[id] || 0) + 1;
      let kind = String((s.meta && s.meta.kind) || '');
      let agent = kind === 'claude' || kind === 'codex' || kind.startsWith('agent:');
      // An agent started by hand in a plain terminal (t406) shows as an agent icon while it works.
      const runs = agent ? '' : catalog.runningIn(s.sid);
      if (runs) {
        kind = runs;
        agent = true;
      }
      if (agent) agents[id] = (agents[id] || 0) + 1;
      const k = kinds[id] || (kinds[id] = {});
      const key = agent ? kind : 'term';
      k[key] = (k[key] || 0) + 1;
    }
  } catch (e) {
    ctx?.log(`список терминалов не получен: ${String(e)}`);
  }
  return { n, agents, kinds, states, bg };
}

/**
 * "Add folder" (the Projects window's button and "Open as project" from a terminal, t2167): a folder check and a write to the list.
 */
async function addFolder(
  c: Ctx,
  dir: unknown,
): Promise<{ project: import('./projects').Project; added: boolean; error?: undefined } | { error: string }> {
  if (typeof dir !== 'string' || !dir) return { error: i18n.t('projects.err3', 'no folder given') };
  const p = projects.normPath(dir);
  // A network path on a switched-off computer would make statSync hold all windows for 21 s (t1300).
  const st = await alive.state(p);
  if (st === 'slow') return { error: i18n.t('dialogs.dirSlow', 'Folder is not responding: {p}', { p }) };
  if (st !== 'dir') return { error: i18n.t('projects.noDir', 'no such folder: {p}', { p }) };
  const r = projects.add(c.dataDir, data as any, p);
  c.log(r.added ? `добавлен проект ${r.project.path}` : `проект уже в списке: ${r.project.path}`);
  if (r.added) changed();
  return r;
}

/**
 * "Open as project" by a path from a terminal (t2167): the same path as "Add folder", then the same as a click on a project in the Projects window.
 * If the folder is already in the list, its window opens (an open one comes forward), and there is no second project.
 */
async function openFolder(
  c: Ctx,
  dir: string,
): Promise<{ id: string; added: boolean; error?: undefined } | { error: string }> {
  register(c);
  const r = await addFolder(c, dir);
  if (r.error !== undefined) return r;
  const p = r.project as import('./projects').Project;
  projects.remember(c.dataDir, data as any, p.path);
  changed();
  if (c.openProject) c.openProject(p);
  return { id: p.id, added: !!r.added };
}

/** The handlers, once per process: ipcMain does not allow a second handle on the same channel. */
function register(c: Ctx) {
  if (ctx) return;
  ctx = c;
  data = c.data || projects.load(c.dataDir, { log: c.log });
  // A network folder answered differently (t1300): the list is redrawn with the new "folder exists / does not exist".
  alive.onChange(() => changed());
  windowState.init(c.dataDir, c.log);
  settings.register(c);
  // Custom svg icons (t2117, t2124): the file of the icons, which settings:first reads, and the channels that change it.
  require('./tab-look').initIcons(c);
  require('../plugins/browser/main').registerSwitch(c);
  // The browser's switch commands (disable, views, views-set) behind plugin:call; the project window adds the rest (main\project-window.js).
  require('./plugin-bridge').registerCore('browser', require('../plugins/browser/main').switchCore);
  require('../plugins/automations/app').register(c);
  require('./plugin-bridge').registerCore('automations', require('../plugins/automations/app').core);
  // Tasks (t1159): a window for all projects; a row in the project window calls it through the plugin's main.js.
  require('../plugins/tasks/app').register(c);
  require('./plugin-bridge').registerCore('tasks', require('../plugins/tasks/app').core);
  // The "waiting for you" badge on projects (t1127): live terminals come from the same daemon client as the running counts.
  // The ANSWER_MS timeout (t2022): if the daemon hangs, the plugin's terminals answers { error }, and badges lack the "running in a tab" mark.
  require('../plugins/history/app').register(c, async () =>
    client ? (await client.request('list', {}, undefined, ANSWER_MS)).sessions : [],
  );
  loadView(c.dataDir);
  // The list is drawn at once, without counts; once the daemon answers, the counts appear and then update on its events.
  // If the link broke and came back, the counts come again from the new client (t125).

  const wire = (d: import('./daemon-wire.ts').DaemonClient) => {
    client = d;
    // hook: a repeated answer may bring a question without a change of state; seen: the tab was opened (t1470).
    for (const ev of ['created', 'exit', 'updated', 'state', 'seen']) d.on(ev, changed);
    d.on('hook', (m: any) => m.reply && changed());
    d.on('close', () => {
      if (client === d) client = null;
      changed();
    });
    changed();
  };
  if (c.link) c.link.onClient(wire);
  else c.daemon.then(wire, () => {});
  catalog.onRunning(changed);
  onHush(changed);

  serveProjects('projects:list', async (e) => {
    if (!sender.allowed(e, 'projects:list')) return sender.refused();
    const d = data as import('./projects').ProjectsData;
    catalog.pokeShells();
    const { n, agents, kinds, states, bg } = await counts();
    return {
      groups: d.groups,
      projects: d.projects,
      counts: n,
      agents,
      kinds,
      states,
      collapsed: view.collapsed,
      mode: view.mode,
      section: view.section,
      bg,
    };
  });
  // Collapse or expand groups: keys are group ids ('_none' is "No group"), and shut says collapse or expand.
  serveProjects('projects:collapse', (e, keys, shut) => {
    if (!sender.allowed(e, 'projects:collapse')) return sender.refused();
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string'))
      return { error: i18n.t('projects.err1', 'no groups') };
    const set = new Set(view.collapsed);
    for (const k of keys) {
      if (shut) set.add(k);
      else set.delete(k);
    }
    view.collapsed = [...set];
    saveView();
    return { ok: true, collapsed: view.collapsed };
  });
  // The "list" or "tiles" view.
  serveProjects('projects:mode', (e, mode) => {
    if (!sender.allowed(e, 'projects:mode')) return sender.refused();
    if (mode !== 'list' && mode !== 'tiles')
      return { error: i18n.t('projects.err2', 'no such view: {mode}', { mode }) };
    view.mode = mode;
    saveView();
    return { ok: true, mode };
  });
  // The left column's section (t2155): remembered between launches.
  serveProjects('projects:section', (e, section) => {
    if (!sender.allowed(e, 'projects:section')) return sender.refused();
    if (!isSection(section))
      return {
        error: i18n.t('projects.errSection', 'no such section: {section}', {
          section: String(section).slice(0, 60),
        }),
      };
    view.section = section;
    saveView();
    return { ok: true, section };
  });
  // The system folder picker. A cancel gives an empty string.
  // kind 'new' is a folder for a new project (t1174): it has its own title, and a folder can be created.
  serveProjects('projects:pick', async (e, kind) => {
    if (!sender.allowed(e, 'projects:pick')) return sender.refused();
    const parent = BrowserWindow.fromWebContents(e.sender);
    const opt: OpenDialogOptions =
      kind === 'new'
        ? {
            title: i18n.t('projects.newPickTitle', 'Folder for the new project'),
            properties: ['openDirectory', 'createDirectory'] as const,
          }
        : { title: i18n.t('projects.addTitle', 'Add a folder as a project'), properties: ['openDirectory'] as const };
    const r = parent ? await dialog.showOpenDialog(parent, opt) : await dialog.showOpenDialog(opt);
    return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0];
  });
  serveProjects('projects:add', async (e, dir) => {
    if (!sender.allowed(e, 'projects:add')) return sender.refused();
    return addFolder(c, dir);
  });
  // A clean data folder does not read Orca by itself (t1206); an empty Projects window offers an import by a button if Orca exists (t1266).
  serveProjects('projects:orcaHas', (e) => {
    if (!sender.allowed(e, 'projects:orcaHas')) return sender.refused();
    return projects.hasOrca();
  });
  serveProjects('projects:orcaImport', (e) => {
    if (!sender.allowed(e, 'projects:orcaImport')) return sender.refused();
    const r = projects.importFromOrca(c.dataDir, data as any, { log: c.log });
    if (!('error' in r)) changed();
    return r;
  });
  // "Colour and icon" and "Pin" / "Unpin" (pinned, t164). An open project window recolours its title and the taskbar icon.
  // "Claude without permission questions" (bypass, t851) comes only from the Projects window: plugins run in the project window, and they must not change this setting.
  serveProjects('projects:update', (e, id, look) => {
    if (!sender.allowed(e, 'projects:update')) return sender.refused();
    const fromList = !!win && !win.isDestroyed() && e.sender === win.webContents;
    if (look && typeof look === 'object' && 'bypass' in look && !fromList) {
      c.log(`проект ${id}: настройку «без вопросов о разрешениях» прислало не окно «Проекты» — отказ`);
      return { error: 'настройку «без вопросов о разрешениях» меняет только окно «Проекты»' };
    }
    const f = projects.checkLook(look, ['name', 'color', 'icon', 'image', 'pinned', 'bypass']);
    if (!f.fields) return f;
    // The window sends image on every save, so only a real change of the picture goes to the journal (t1659).
    // data is the list of register(), set before any window can call.
    const imageBefore = data!.projects.find((x) => x.id === String(id))?.image || '';
    const p = projects.setLook(c.dataDir, data as any, String(id), f.fields);
    if (!p) return { error: i18n.t('projects.err4', 'no project {id}', { id }) };
    if (f.fields.name) c.log(`проект ${p.path}: имя «${p.name}»`);
    if (f.fields.color || f.fields.icon) c.log(`проект ${p.path}: цвет ${p.color}, значок ${p.icon}`);
    if (f.fields.image !== undefined && f.fields.image !== imageBefore)
      c.log(`проект ${p.path}: ${f.fields.image ? 'своя картинка' : 'картинка убрана'}`);
    if (f.fields.pinned !== undefined) c.log(`проект ${p.path}: ${f.fields.pinned ? 'закреплён' : 'откреплён'}`);
    if (f.fields.bypass !== undefined)
      c.log(
        `проект ${p.path}: новые вкладки Claude ${f.fields.bypass ? 'без вопросов о разрешениях' : 'с вопросами о разрешениях, как обычно'}`,
      );
    changed();
    const pwin = require('./project-window').windowFor(p.id);
    // The window title (taskbar, Alt+Tab) is set at opening; after a rename, at once (t1764).
    if (f.fields.name && pwin && !pwin.isDestroyed()) pwin.setTitle(`${p.name} — Kermach`);
    if (pwin) emit(pwin.webContents, 'project:changed');
    return { ok: true };
  });
  // "Remove from the list": only the entry. The folder, the tabs file and the project's terminals stay; an open project window is not closed.
  serveProjects('projects:remove', (e, id) => {
    if (!sender.allowed(e, 'projects:remove')) return sender.refused();
    const p = projects.remove(c.dataDir, data as any, String(id));
    if (!p) return { error: i18n.t('projects.err5', 'no project {id}', { id }) };
    c.log(`убран из списка проект ${p.path}`);
    const gone = require('./project-window').forgetIcons(c.dataDir, p.id);
    if (gone) c.log(`значки проекта ${p.path} удалены: ${gone}`);
    changed();
    return { ok: true };
  });
  // "Make a copy" (t916): a project under git gets a git worktree next to it, in a "<Project>-copies" folder (the suffix is the Russian word for copies); the copy is a new project in the same group's list.
  serveProjects('projects:canCopy', (e, id) => {
    if (!sender.allowed(e, 'projects:canCopy')) return sender.refused();
    const p = data?.projects.find((x) => x.id === String(id));
    return !!p && worktree.isGit(p.path);
  });
  serveProjects('projects:copy', async (e, id) => {
    if (!sender.allowed(e, 'projects:copy')) return sender.refused();
    const src = data?.projects.find((x) => x.id === String(id));
    if (!src) return { error: i18n.t('projects.err6', 'no project {id}', { id }) };
    if (!worktree.isGit(src.path))
      return { error: i18n.t('projects.copyNoGit', 'A copy can only be made for a project under git') };
    if (copying.has(src.id))
      return { error: i18n.t('projects.copyBusy', 'A copy of this project is already being created') };
    copying.add(src.id);
    try {
      const r = await worktree.create(src.path, { log: c.log });
      if ('error' in r) {
        c.log(`копия проекта ${src.path}: ${r.error}`);
        return { error: r.error };
      }
      const d = data as any;
      const added = projects.add(c.dataDir, d, r.path);
      added.project.name = i18n.t('projects.copyName', '{name} — copy', { name: src.name });
      added.project.color = src.color;
      added.project.icon = src.icon;
      if (src.image) added.project.image = src.image;
      added.project.group = src.group;
      projects.save(c.dataDir, d);
      c.log(`копия проекта ${src.path}: ${r.path}, ветка ${r.branch}, скопировано файлов вне git: ${r.copied.length}`);
      changed();
      // seen: the settings files git sees in the copy, in words; the page says of them what `kermach copy new` says.
      const seen = r.exposed.length ? { seen: r.exposed.join(', ') } : {};
      return { ok: true, project: added.project, copied: r.copied.length, ...seen };
    } finally {
      copying.delete(src.id);
    }
  });
  // "Delete copy" (t1071): only for a copy, which is a folder inside the "<Project>-copies" folder (the Russian suffix) and holds a .git file (a worktree).
  serveProjects('projects:isCopy', (e, id) => {
    if (!sender.allowed(e, 'projects:isCopy')) return sender.refused();
    const p = data?.projects.find((x) => x.id === String(id));
    return !!p && isCopyDir(p.path);
  });
  // The order: unsaved changes lead to a refusal with a list and the tabs are not touched; then stop the daemon's tabs inside the copy (otherwise the folder cannot be renamed),
  // then worktree.remove, then remove the copy from the list and close its window. Tabs outside the copy's folder are not stopped.
  serveProjects('projects:removeCopy', async (e, id, force) => {
    if (!sender.allowed(e, 'projects:removeCopy')) return sender.refused();
    const p = data?.projects.find((x) => x.id === String(id));
    if (!p) return { error: i18n.t('projects.err7', 'no project {id}', { id }) };
    if (!isCopyDir(p.path)) return { error: i18n.t('projects.removeCopyNot', 'This is not a project copy') };
    if (copying.has(p.id)) return { error: i18n.t('projects.removeCopyBusy', 'The copy is already being deleted') };
    copying.add(p.id);
    try {
      if (!force) {
        const dirty = await worktree.leftovers(p.path);
        if (dirty === null) return { error: i18n.t('projects.removeCopyGit', 'git status did not answer in the copy') };
        if (dirty.length) return { error: i18n.t('projects.removeCopyDirty', 'The copy has unsaved changes'), dirty };
      }
      const stopped = await stopInside(p.path);
      if ('error' in stopped) return stopped;
      const r = await worktree.remove(p.path, { force: !!force });
      if ('error' in r) {
        c.log(`удаление копии ${p.path}: ${r.error}`);
        if (r.busy)
          return {
            error: i18n.t(
              'projects.removeCopyHeld',
              "Another program holds the copy folder (editor, dev server, Explorer). The copy's tabs are already stopped. Close that program and try removing again.",
            ),
          };
        if (!r.leftover) return r;
        // The folder is already renamed and detached from git (t1084): we do not leave an entry with a nonexistent folder, and we name the leftover.
        projects.remove(c.dataDir, data as any, p.id);
        require('./project-window').windowFor(p.id)?.close();
        require('./project-window').forgetIcons(c.dataDir, p.id);
        changed();
        return {
          error: i18n.t(
            'projects.removeCopyLeft',
            'The copy was removed from the list, but not all of it was deleted: a file is held by another program. The rest is in {dir}; delete it manually.',
            { dir: r.leftover },
          ),
        };
      }
      projects.remove(c.dataDir, data as any, p.id);
      require('./project-window').windowFor(p.id)?.close();
      require('./project-window').forgetIcons(c.dataDir, p.id);
      c.log(
        `удалена копия ${p.path}: остановлено вкладок ${stopped.n}, ветка ${r.branch} ${r.branchDeleted ? 'удалена (слита)' : 'осталась'}`,
      );
      changed();
      return { ok: true, stopped: stopped.n, branch: r.branch, branchDeleted: r.branchDeleted };
    } finally {
      copying.delete(p.id);
    }
  });
  // "Turn on change history" (t1171, the git design document (b), stage 7): the item is visible while the project has no points, both without .git and with its own git (answer 1a).
  // The canHistory answer is { git } for the confirmation text, or false. git comes from the launch thread (exec-worker.js), and the folder walk runs in a thread of its own.
  let hx: ReturnType<typeof import('./exec-worker').execWorker> | null = null;
  const hrun = () => (hx || (hx = require('./exec-worker').execWorker(c.log))).run;
  serveProjects('projects:canHistory', async (e, id) => {
    if (!sender.allowed(e, 'projects:canHistory')) return sender.refused();
    const p = data?.projects.find((x) => x.id === String(id));
    if (!p || (await alive.state(p.path)) !== 'dir') return false;
    const s = await require('../plugins/git/enable')
      .state(p.path, hrun())
      .catch(() => null);
    return s && !s.enabled ? { git: s.git } : false;
  });
  serveProjects('projects:enableHistory', async (e, id) => {
    if (!sender.allowed(e, 'projects:enableHistory')) return sender.refused();
    const p = data?.projects.find((x) => x.id === String(id));
    if (!p) return { error: i18n.t('projects.err8', 'no project {id}', { id }) };
    const r = await (require('../plugins/git/enable') as typeof import('../plugins/git/enable.js')).enable(p.path, {
      run: hrun(),
      log: c.log,
    });
    if ('ok' in r) {
      changed();
      return r;
    }
    if (r.code === 'big')
      return {
        error:
          r.error === 'files'
            ? i18n.t(
                'projects.historyBig',
                'The folder is too big for history: more than {n} files. Turn on history in a subfolder with code.',
                { n: '50 000' },
              )
            : i18n.t(
                'projects.historyBytes',
                'The folder is too big for history: more than 2 GB. Turn on history in a subfolder with code.',
              ),
      };
    c.log(`история ${p.path}: не включена — ${r.error}`);
    return { error: r.error };
  });
  // "New project" (t1174, the git design document (d)): the variants come from project-setup.md, and the default folder is the projectsBase setting or the home folder, plus <name>.
  serveProjects('projects:presets', (e) => {
    if (!sender.allowed(e, 'projects:presets')) return sender.refused();
    const l = newProject.list();
    return {
      presets: l.presets.map((p) => ({
        name: p.name,
        desc: p.desc,
        icon: p.icon,
        color: p.color,
        git: p.git,
        files: p.files.length,
      })),
      fromFile: l.fromFile,
      base: newProject.defaultBase(),
    };
  });
  // The order: name and folder, then the starter files, then history (a checkbox: git init, .gitignore, the "History enabled" point, enable.js, git in the launch thread),
  // then the project in the list, then the project window. A name or folder error is { error, field }: the page writes it under the field.
  serveProjects('projects:create', async (e, o) => {
    if (!sender.allowed(e, 'projects:create')) return sender.refused();
    const name = String((o && o.name) || '').trim();
    const dir = projects.normPath(String((o && o.dir) || '').trim());
    const why = newProject.checkName(name);
    if (why)
      return {
        field: 'name',
        error:
          why === 'empty'
            ? i18n.t('projects.newNoName', 'Enter a name')
            : why === 'long'
              ? i18n.t('projects.newLong', 'The name is longer than 120 characters')
              : i18n.t('projects.newChars', 'The name must not contain < > : " / \\ | ? * or end with a dot or space'),
      };
    const busy = newProject.checkDir(dir);
    if (busy)
      return {
        field: 'dir',
        error:
          busy === 'relative'
            ? i18n.t('projects.newRelative', 'Enter the full path to the folder')
            : i18n.t('projects.newBusy', 'The folder exists and has files in it — choose another one'),
      };
    const preset = newProject.list().presets.find((p) => p.name === (o && o.preset));
    if (!preset) return { error: i18n.t('projects.err9', 'no preset {v0}', { v0: o && o.preset }) };
    let w;
    try {
      w = newProject.write(dir, preset);
    } catch (err) {
      c.log(`новый проект ${dir}: папка не создана — ${String(err)}`);
      return {
        field: 'dir',
        error: i18n.t('projects.newFail', 'Folder not created: {why}', { why: String((err as any).message || err) }),
      };
    }
    let warn: string = '';
    if (o && o.git) {
      const r = await require('../plugins/git/enable').enable(dir, { run: hrun(), log: c.log });
      if (!('ok' in r)) {
        warn = i18n.t('projects.newNoGit', 'Project created, but history is not on: {why}', { why: r.error });
        c.log(`новый проект ${dir}: история не включена — ${r.error}`);
      }
    }
    const d = data as any;
    const added = projects.add(c.dataDir, d, dir);
    added.project.name = name;
    added.project.icon = preset.icon;
    added.project.color = preset.color;
    projects.save(c.dataDir, d);
    projects.remember(c.dataDir, d, added.project.path);
    c.log(
      `новый проект «${name}» (${preset.name}): ${dir}, файлов заготовки ${w.made.length}${w.kept.length ? `, уже были ${w.kept.length}` : ''}, история ${o && o.git && !warn ? 'да' : 'нет'}`,
    );
    changed();
    if (c.openProject) c.openProject(added.project);
    return { ok: true, project: added.project, made: w.made, warn };
  });
  // Groups (t774): create (projectId moves a project into it at once), rename, "Higher" / "Lower", delete; move a project into a group.
  // An error (an empty name, a repeat) is { error }, and the page shows it as an error line.
  serveProjects('projects:groupAdd', (e, name, projectId) => {
    if (!sender.allowed(e, 'projects:groupAdd')) return sender.refused();
    const r = projects.addGroup(c.dataDir, data as any, name, typeof projectId === 'string' ? projectId : undefined);
    if ('error' in r) return r;
    c.log(`новая группа «${r.group.name}»${projectId ? `, в неё перенесён проект ${projectId}` : ''}`);
    changed();
    return r;
  });
  serveProjects('projects:groupRename', (e, id, name) => {
    if (!sender.allowed(e, 'projects:groupRename')) return sender.refused();
    const r = projects.renameGroup(c.dataDir, data as any, String(id), name);
    if ('error' in r) return r;
    c.log(`группа ${id} переименована в «${r.group.name}»`);
    changed();
    return r;
  });
  serveProjects('projects:groupMove', (e, id, step) => {
    if (!sender.allowed(e, 'projects:groupMove')) return sender.refused();
    const r = projects.moveGroup(c.dataDir, data as any, String(id), Number(step));
    if ('error' in r) return r;
    changed();
    return r;
  });
  // Put a group at the place index (t2155, a drag in the left column): by "Higher" and "Lower" steps, with the same file as the group menu.
  serveProjects('projects:groupPlace', (e, id, index) => {
    if (!sender.allowed(e, 'projects:groupPlace')) return sender.refused();
    const d = data as import('./projects').ProjectsData;
    const from = d.groups.findIndex((g) => g.id === String(id));
    const to = Math.max(0, Math.min(d.groups.length - 1, Math.trunc(Number(index))));
    if (from < 0 || !Number.isFinite(to))
      return { error: i18n.t('projects.err29', 'no group {id}', { id: String(id) }) };
    const step = to > from ? 1 : -1;
    for (let i = from; i !== to; i += step) {
      const r = projects.moveGroup(c.dataDir, data as any, String(id), step);
      if ('error' in r) return r;
    }
    if (from !== to) {
      c.log(`группа ${id} перенесена на место ${to + 1}`);
      changed();
    }
    return { ok: true };
  });
  // Delete a group: its projects stay and go to "No group". The group's key is removed from the collapsed ones.
  serveProjects('projects:groupRemove', (e, id) => {
    if (!sender.allowed(e, 'projects:groupRemove')) return sender.refused();
    const r = projects.removeGroup(c.dataDir, data as any, String(id));
    if ('error' in r) return r;
    if (view.collapsed.includes(String(id))) {
      view.collapsed = view.collapsed.filter((k) => k !== String(id));
      saveView();
    }
    c.log(`удалена группа ${id}, проектов перенесено в «Без группы»: ${r.moved}`);
    changed();
    return r;
  });
  serveProjects('projects:setGroup', (e, id, groupId) => {
    if (!sender.allowed(e, 'projects:setGroup')) return sender.refused();
    const r = projects.setGroup(c.dataDir, data as any, String(id), typeof groupId === 'string' ? groupId : null);
    if ('error' in r) return r;
    c.log(`проект ${r.project.path}: группа ${r.project.group || 'нет'}`);
    changed();
    return { ok: true };
  });
  // A click on a project opens it: the project becomes the last one and rises in its block of the list.
  serveProjects('projects:open', (e, id) => {
    if (!sender.allowed(e, 'projects:open')) return;
    const p = data?.projects.find((x) => x.id === id);
    if (!p) return c.log(`щелчок по проекту ${id}: такого нет в списке`);
    projects.remember(c.dataDir, data as any, p.path);
    changed();
    if (c.openProject) c.openProject(p);
    else c.log(`щелчок по проекту ${p.path}`);
  });
  windowButtons.register();
}

/**
 * Copies made without a window (an agent's kermach copy new / remove, t1179): while the Projects window is open, once a second we look at the modification time
 * of .git\worktrees for the list's projects, one stat per project, without calling git. If it changed, git worktree list for that project runs:
 * a new copy kermach/… in the "<Project>-copies" folder (the Russian suffix) lands in the list, as from the window (t916); a copy whose folder is gone leaves the list.
 * We do not use fs.watch: the worktrees folder does not exist before the first copy, and watching the whole .git would wake on every commit.
 */
/** project path to the mtime of .git\worktrees (0 means no folder) */
const wtSeen: Map<string, number> = new Map();
let wtTimer: NodeJS.Timeout | null = null;
let wtBusy = false;
/**
 * The ids the copy handlers work on now: the project being copied (projects:copy) and the copy being removed (projects:removeCopy).
 * A second copy of the same project, or a second removal of the same copy, does not run in parallel; the poll above leaves them to the handler.
 */
const copying: Set<string> = new Set();

function wtTime(dir: string) {
  try {
    return fs.statSync(path.join(dir, '.git', 'worktrees')).mtimeMs;
  } catch {
    return 0;
  }
}

async function syncCopies() {
  const d = data;
  const c = ctx;
  if (wtBusy || !d || !c) return;
  wtBusy = true;
  try {
    const any = await pollCopies<import('./projects').Project>(
      {
        projects: () => d.projects,
        stamp: wtTime,
        ok: alive.ok,
        isNet: alive.isNet,
        copies: worktree.copies,
        root: (dir) => worktree.target(dir, new Date()).root,
        add: (main, w) => {
          const added = projects.add(c.dataDir, d, w.path);
          added.project.name = i18n.t('projects.copyName', '{name} — copy', { name: main.name });
          added.project.color = main.color;
          added.project.icon = main.icon;
          if (main.image) added.project.image = main.image;
          added.project.group = main.group;
          projects.save(c.dataDir, d);
          c.log(`копия проекта ${main.path} создана без окна: ${w.path}, ветка ${w.branch}`);
        },
        drop: (main, p) => {
          projects.remove(c.dataDir, d, p.id);
          c.log(`копия проекта ${main.path} удалена без окна: ${p.path} — убрана из списка`);
        },
        busy: copying,
      },
      wtSeen,
    );
    if (any) changed();
  } catch (e) {
    c.log(`копии без окна: ${String(e)}`);
  } finally {
    wtBusy = false;
  }
}

/** A project copy (t916): the parent is a "…-copies" folder (the Russian suffix), and .git is a file and not a folder. */
function isCopyDir(dir: string) {
  if (!path.basename(path.dirname(dir)).endsWith('-копии')) return false;
  try {
    return fs.lstatSync(path.join(dir, '.git')).isFile();
  } catch {
    return false;
  }
}

/**
 * Stops the daemon's tabs whose folder (cwd) or project is inside dir, and waits for them to exit, up to 5 s for all of them.
 * If there is no daemon, there is nothing to stop.
 */
async function stopInside(dir: string): Promise<{ n: number } | { error: string }> {
  const d = client;
  if (!d) return { n: 0 };
  const inside = (x: unknown) => {
    if (typeof x !== 'string' || !x) return false;
    const rel = path.relative(dir, path.resolve(x));
    return !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const sids = (await d.request('list')).sessions
    .filter((s: any) => inside(s.cwd) || inside(s.project))
    .map((s: any) => s.sid);
  if (!sids.length) return { n: 0 };
  const left = new Set(sids);
  let on: (m: any) => void = () => {};
  let timer: NodeJS.Timeout | undefined;
  const gone = new Promise((resolve) => {
    on = (m) => {
      left.delete(m.sid);
      if (!left.size) resolve(true);
    };
    timer = setTimeout(() => resolve(false), 5000);
    d.on('exit', on);
  });
  try {
    for (const sid of sids) await d.request('kill', { sid });
    if (!(await gone))
      return { error: i18n.t('projects.removeCopySlow', "The copy's tabs did not stop within 5 seconds") };
  } catch (err) {
    return { error: String((err as any).message || err) };
  } finally {
    clearTimeout(timer);
    d.off('exit', on);
  }
  ctx?.log(`копия ${dir}: остановлены вкладки ${sids.join(', ')}`);
  return { n: sids.length };
}

/**
 * Opens the Projects window or brings an already open one forward.
 * opt: show: false means the window is not shown (for probes: it does not take focus)
 */
function open(c: Ctx, opt: { show?: boolean } = {}): BrowserWindow {
  register(c);
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    return win;
  }
  // A new window is 1100 wide (t2171, Rostislav's answer of 25.11 to question 7): the left column of sections and the table fit; a saved size does not change.
  const pl = windowState.place('projects', 1100, 760);
  win = new BrowserWindow({
    ...pl.bounds,
    minWidth: 480,
    minHeight: 320,
    // macOS (t233): the native three buttons sit on the left over the page's title bar, as in the project window (project-window.js).
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 11 } }
      : { frame: false }),
    show: false,
    backgroundColor: settings.background(),
    title: i18n.t('projects.kermachProekty', 'Kermach — Projects'),
    webPreferences: { preload: TARGETS.preload, contextIsolation: true, sandbox: true },
  });
  // macOS only (main/settings.ts dress).
  settings.dress(win);
  // macOS (t222-B): the window has no menu of its own, and there is one menu for the whole program (main.js).
  if (process.platform !== 'darwin') win.setMenu(null);
  // The program's icon and appId (t2129): the Projects window lives under the pinned Kermach icon and has no icon of its own (it had one in t2116).
  // The window title is the page's document.title: the language dictionary translates it (<title data-i18n>, t329), and a language change changes the taskbar too.
  windowState.track(win, 'projects', pl);
  if (opt.show !== false) win.once('ready-to-show', () => (pl.maximized ? win?.maximize() : win?.show()));
  win.on('closed', () => {
    win = null;
    if (wtTimer) clearInterval(wtTimer);
    wtTimer = null;
  });
  if (!wtTimer) {
    wtTimer = setInterval(syncCopies, 1000);
    wtTimer.unref?.();
  }
  void syncCopies();
  // The page (Migration 05, main/pages.ts) comes from the scheme, after the localStorage snapshot of t1409: this window
  // is usually the first, and the preload of the first kermach-app page takes the snapshot.
  pages.tellWayBack(c.log);
  // No ready-to-show for long: the journal says why (D-063).
  const step = startWatch.watch(win, {
    name: 'окно «Проекты»',
    log: c.log,
    app,
  });
  const w = win;
  // The carry-over's channels (storage:legacy, which the preload reads): the project window registers them too.
  legacyStorage.register(c);
  void legacyStorage.take().then(() => {
    step('перенос localStorage пройден');
    if (!w.isDestroyed()) void w.loadURL(appScheme.pageUrl(pages.NEXT_PAGE.projects));
  });
  return win;
}

/** The Projects window; null if closed. */
const current = () => (win && !win.isDestroyed() ? win : null);

/**
 * A project opened not from this window (a click on a notification, t1201): it becomes the last one and rises in the list.
 * The list is the same as the window's, since our own load would write the file over it. If it is not in the list, or the window has not registered yet, the result is null and the file is not touched.
 */
function remember(dir: string) {
  if (!ctx || !data || !dir || !projects.findByPath(data as any, dir)) return null;
  const p = projects.remember(ctx.dataDir, data as any, dir);
  changed();
  return p;
}

export { open, changed, current, remember, openFolder };
