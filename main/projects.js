// @ts-check
// The project list: projects.json in the data folder, version 2: groups and projects with a colour and an icon.
// Version 1 (stages 1-2) knew only paths and the last opened project. At the first read it is converted to version 2,
// a copy of the old file stays next to it (projects.v1.json), and the list is extended once with projects from Orca, only when converting version 1 or with an explicit orcaFile; a clean data folder does not read Orca.
// Orca's file is only read.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const i18n = require('./i18n');

const ORCA_FILE = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'orca-termius', 'profiles', 'local-default', 'orca-data.json');

// Orca's icons to ours (names from the layout design\TERMINALUS.dc.html). Matched by meaning, with the table in CEL-terminalus.md.
/** @type {Record<string, string>} */
const FROM_EMOJI = { '🏵️': 'star', '👉': 'pin', '🌐': 'globe', '💪': 'bolt', '🍹': 'heart', '👥': 'user', '🍀': 'leaf', '🧑‍🧑‍🧒‍🧒': 'user', '✍️': 'pen' };
/** @type {Record<string, string>} */
const FROM_LUCIDE = { Rocket: 'rocket', Bot: 'bot', Palette: 'palette', Package: 'box' };
// Grey is how Orca shows a project that was never given a colour.
const DEFAULT_COLOR = '#737373';

/**
 * openedAt is when the project was last opened (ISO); none means it was never opened in Kermach. The Projects window puts recent ones higher by it.
 * image is the project's picture instead of an icon (a data URL, checked by isImage in renderer\icons.js); icon stays as the fallback icon.
 * @typedef {{ id: string, name: string, path: string, color: string, icon: string, image?: string, group: string | null, pinned?: boolean, bypass?: boolean, openedAt?: string }} Project
 * @typedef {{ at: string, count: number, note?: string }} OrcaImport
 * @typedef {{ v: 2, last: string, importedFromOrca?: OrcaImport, groups: { id: string, name: string }[], projects: Project[] }} ProjectsData
 */

/** A folder in one form: the full path, backslashes, no trailing slash. @param {string} dir */
const normPath = (dir) => path.resolve(dir);

/** The project id comes from the path; the same path in another case gives the same id. It is also the window's appId and the name tabs\<id>.json. @param {string} dir */
const projectId = (dir) => crypto.createHash('sha1').update(normPath(dir).toLowerCase()).digest('hex').slice(0, 12);

/** @param {string} dir @returns {Project} */
function newProject(dir) {
  const p = normPath(dir);
  return { id: projectId(p), name: path.basename(p) || p, path: p, color: DEFAULT_COLOR, icon: 'folder', group: null };
}

/**
 * Orca's picture for the list: uploaded by the person and shrunk to 128 pixels, so that projects.json does not grow.
 * A network address (a GitHub avatar) is not taken. Without Electron (nativeImage), it is taken as is if it passes the check.
 * @param {unknown} src @returns {string} empty means there is no picture
 */
function orcaImage(src) {
  if (typeof src !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/i.test(src)) return '';
  const { isImage } = require('../renderer/icons');
  try {
    const img = require('electron').nativeImage.createFromDataURL(src);
    const { width, height } = img.getSize();
    // nativeImage does not read WebP: the size is 0. Such a file is taken as is, without shrinking; other formats with size 0 are corrupted (t1659).
    if (!width || !height) return /^data:image\/webp;/i.test(src) && isImage(src) ? src : '';
    const out = Math.max(width, height) > 128 ? img.resize({ ...(width >= height ? { width: 128 } : { height: 128 }), quality: 'best' }) : img;
    return isImage(out.toDataURL()) ? out.toDataURL() : '';
  } catch { return isImage(src) ? src : ''; }
}

/**
 * Orca's projects in its order: groups by tabOrder, within a group the manual order projectGroupOrder, and those without a group at the end.
 * Orca itself may have sorting "by recent" turned on; it changes every day, so we do not carry it over.
 * @param {string} file
 */
function readOrca(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const groups = [...(d.projectGroups || [])]
    .sort((a, b) => (a.tabOrder ?? 0) - (b.tabOrder ?? 0))
    .map((g) => ({ id: String(g.id), name: String(g.name) }));
  const rank = new Map(groups.map((g, i) => [g.id, i]));
  // Those pinned in Orca use a worktreeMeta key of the form "<repository id>::<folder>".
  const pinned = new Set(Object.entries(d.worktreeMeta || {})
    .filter(([, m]) => m && m.isPinned).map(([k]) => k.split('::')[0]));
  const repos = (d.repos || []).filter((/** @type {any} */ r) => r && r.path).map((/** @type {any} */ r, /** @type {number} */ i) => ({ r, i }));
  const groupRank = (/** @type {any} */ r) => rank.get(r.projectGroupId) ?? groups.length;
  repos.sort((a, b) => groupRank(a.r) - groupRank(b.r) || (a.r.projectGroupOrder ?? a.i) - (b.r.projectGroupOrder ?? b.i));
  /** @type {Project[]} */
  const projects = [];
  const seen = new Set();
  for (const { r } of repos) {
    const p = newProject(r.path);
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    if (r.displayName) p.name = String(r.displayName);
    if (/^#[0-9a-f]{6}$/i.test(r.badgeColor || '')) p.color = r.badgeColor.toLowerCase();
    const ic = r.repoIcon;
    if (ic && ic.type === 'emoji') p.icon = FROM_EMOJI[ic.emoji] || 'folder';
    else if (ic && ic.type === 'lucide') p.icon = FROM_LUCIDE[ic.name] || 'folder';
    else if (ic && ic.type === 'image') {
      p.icon = 'code'; // the fallback icon; a GitHub avatar means a repository with code
      const image = orcaImage(ic.src);
      if (image) p.image = image;
    }
    if (rank.has(r.projectGroupId)) p.group = String(r.projectGroupId);
    if (pinned.has(r.id)) p.pinned = true;
    projects.push(p);
  }
  return { groups, projects };
}

/**
 * Extends the list with Orca's projects. A match is by folder: Orca's entry replaces the version 1 entry (which held only the folder).
 * Projects that are not in Orca stay and go after Orca's projects.
 * @param {ProjectsData} data @param {string} file @param {(m: string) => void} log
 * @returns {boolean} true means the transfer happened or there is no Orca; false means Orca's file was not read, so try again at the next launch
 */
function importOrca(data, file, log) {
  const at = new Date().toISOString();
  if (!fs.existsSync(file)) {
    data.importedFromOrca = { at, count: 0, note: `нет файла ${file}` };
    log(`перенос из Орки: файла нет (${file})`);
    return true;
  }
  let orca;
  try { orca = readOrca(file); } catch (e) {
    log(`перенос из Орки не удался, попробую при следующем запуске: ${e}`);
    return false;
  }
  for (const g of orca.groups) if (!data.groups.some((x) => x.id === g.id)) data.groups.push(g);
  const fromOrca = new Set(orca.projects.map((p) => p.id));
  const own = data.projects.filter((p) => !fromOrca.has(p.id));
  // Our own project with the same folder: the fields the person changed (not equal to the newProject defaults) stay his.
  // A v1 entry holds only defaults, and Orca replaces it entirely.
  const byId = new Map(data.projects.map((p) => [p.id, p]));
  const merged = orca.projects.map((op) => {
    const mine = byId.get(op.id);
    if (!mine) return op;
    /** @type {any} */
    const def = newProject(mine.path);
    /** @type {any} */
    const out = { ...op };
    for (const [k, v] of Object.entries(mine)) if (v !== undefined && v !== def[k]) out[k] = v;
    return out;
  });
  data.projects = [...merged, ...own];
  data.importedFromOrca = { at, count: orca.projects.length };
  log(`перенос из Орки: ${orca.projects.length} проектов, ${orca.groups.length} групп; своих, которых нет в Орке: ${own.length}`);
  return true;
}

/** @param {any} raw @returns {ProjectsData} */
function fromV1(raw) {
  /** @type {ProjectsData} */
  const data = { v: 2, last: '', groups: [], projects: [] };
  for (const p of (raw && Array.isArray(raw.projects) ? raw.projects : [])) {
    if (!p || !p.path) continue;
    const np = newProject(p.path);
    if (!data.projects.some((x) => x.id === np.id)) data.projects.push(np);
  }
  if (raw && raw.last) data.last = normPath(raw.last);
  return data;
}

/** Writes the whole file: first to a temporary file, then by a swap, so an interrupted write does not spoil the list. @param {string} dataDir @param {ProjectsData} data */
function save(dataDir, data) {
  const file = path.join(dataDir, 'projects.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(file + '.tmp', file);
}

/**
 * Removes an unusable image field from the entries: after a manual edit of the file it prevented opening the project window and changing the colour (t1661).
 * The previous file stays next to it as projects.json.bad-image-<time>. An empty string and null simply mean there is no picture, and we leave them alone.
 * @param {ProjectsData} data @param {string} file @param {(m: string) => void} log
 * @returns {boolean} true means an entry was changed and the file must be saved
 */
function dropBadImages(data, file, log) {
  const { isImage } = require('../renderer/icons');
  /** @type {any[]} */
  const bad = data.projects.filter((/** @type {any} */ p) => p && p.image !== undefined && p.image !== null && p.image !== '' && !isImage(p.image));
  if (!bad.length) return false;
  const aside = `${file}.bad-image-${Date.now()}`;
  fs.copyFileSync(file, aside);
  for (const p of bad) {
    const why = typeof p.image !== 'string' ? `не строка (${typeof p.image})` : p.image.length > 256 * 1024 ? 'строка больше 256 КБ' : 'нужен PNG, JPEG или WebP';
    log(`картинка проекта ${p.path} не взята: ${why}; поле убрано, прежний файл: ${aside}`);
    delete p.image;
  }
  return true;
}

/**
 * Reads the project list. It converts version 1 to version 2, imports Orca once (version 1 or an explicit orcaFile; a clean folder does not) and saves at once.
 * A corrupted file is not overwritten but set aside next to it as projects.json.broken-<time>.
 * @param {string} dataDir the data folder
 * @param {{ orcaFile?: string, log?: (m: string) => void }} [opt]
 * @returns {ProjectsData}
 */
function load(dataDir, opt = {}) {
  const file = path.join(dataDir, 'projects.json');
  const log = opt.log || (() => {});
  /** @type {any} */
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      fs.renameSync(file, aside);
      log(`projects.json не читается (${e.message}) — отложил в ${aside}, начинаю список заново`);
    } else if (/** @type {any} */ (e).code !== 'ENOENT') throw e;
  }
  let changed = false;
  /** @type {ProjectsData} */
  let data;
  if (raw && raw.v === 2) {
    data = { ...raw, groups: Array.isArray(raw.groups) ? raw.groups : [], projects: Array.isArray(raw.projects) ? raw.projects : [] };
    // Before the import from Orca: it keeps the fields of its own entry, and an unusable field would survive it.
    if (dropBadImages(data, file, log)) changed = true;
  } else {
    if (raw) {
      fs.copyFileSync(file, path.join(dataDir, 'projects.v1.json'));
      log('projects.json версии 1 — перевожу во 2-ю, копия: projects.v1.json');
    }
    data = fromV1(raw);
    changed = true;
  }
  if (!data.importedFromOrca) {
    // A data folder without projects.json means a new user: we do not pull in Orca's projects. An explicit orcaFile is an import on request (probes).
    if (!raw && !opt.orcaFile) {
      data.importedFromOrca = { at: new Date().toISOString(), count: 0, note: 'чистая папка: Орку не читаем' };
      log('перенос из Орки пропущен: чистая папка данных');
      changed = true;
    } else if (importOrca(data, opt.orcaFile || ORCA_FILE, log)) changed = true;
  }
  // The last opened project is spelled the same as the project in the list: this string is used to look up the project's terminals in the daemon.
  const lastProject = data.last ? data.projects.find((p) => p.id === projectId(data.last)) : null;
  if (lastProject && lastProject.path !== data.last) { data.last = lastProject.path; changed = true; }
  if (changed) save(dataDir, data);
  return data;
}

/** Whether Orca is on the machine, judged by its project file; the Projects window shows the import button by it (t1266). @param {string} [file] */
const hasOrca = (file = ORCA_FILE) => fs.existsSync(file);

/**
 * "Import projects from Orca" (t1266): an import on request, also after a clean data folder skipped it.
 * @param {string} dataDir @param {ProjectsData} data @param {{ orcaFile?: string, log?: (m: string) => void }} [opt]
 * @returns {{ count: number } | { error: string }}
 */
function importFromOrca(dataDir, data, opt = {}) {
  const file = opt.orcaFile || ORCA_FILE;
  if (!hasOrca(file)) return { error: i18n.t('projects.orcaNone', 'Орка на этом компьютере не найдена') };
  if (!importOrca(data, file, opt.log || (() => {}))) return { error: i18n.t('projects.orcaBad', 'Файл проектов Орки не прочитан') };
  save(dataDir, data);
  return { count: /** @type {OrcaImport} */ (data.importedFromOrca).count };
}

/** @param {ProjectsData} data @param {string} dir */
const findByPath = (data, dir) => data.projects.find((p) => p.id === projectId(dir));

/**
 * A project opened by folder: if it is not in the list, it is added at the end, without a group; it is remembered as the last one, with the opening time.
 * @param {string} dataDir @param {ProjectsData} data @param {string} dir
 * @returns {Project}
 */
function remember(dataDir, data, dir) {
  let p = findByPath(data, dir);
  if (!p) { p = newProject(dir); data.projects.push(p); require('./dir-alive').warm([p.path]); }
  data.last = p.path;
  p.openedAt = new Date().toISOString();
  save(dataDir, data);
  return p;
}

/**
 * "Add folder": a project at the end of the list, without a group. The last opened project does not change, since adding is not opening.
 * If it is already in the list, the existing one is returned and the file is not touched.
 * @param {string} dataDir @param {ProjectsData} data @param {string} dir
 * @returns {{ project: Project, added: boolean }}
 */
function add(dataDir, data, dir) {
  const had = findByPath(data, dir);
  if (had) return { project: had, added: false };
  const p = newProject(dir);
  data.projects.push(p);
  save(dataDir, data);
  require('./dir-alive').warm([p.path]); // a network project: the folder's answer is ready for the first task list (t1300)
  return { project: p, added: true };
}

/**
 * A check of what came from the window: the name (1-60 characters after trimming spaces), the colour #rrggbb, an icon from the icons.js set.
 * The colour's case is not changed: Orca's projects have lowercase colours, and the palette has uppercase ones.
 * pinned is only true or false (t164): pinning the project in the Projects window.
 * bypass is only true or false (t851): all new Claude tabs of the project run without permission questions.
 * image is the project's picture: a data URL or an empty string (remove the picture).
 * @param {any} f @param {('title' | 'color' | 'icon' | 'image' | 'pinned' | 'bypass')[]} keys which fields may be changed
 * @returns {{ fields: { title?: string, color?: string, icon?: string, image?: string, pinned?: boolean, bypass?: boolean }, error?: undefined } | { error: string, fields?: undefined }}
 */
function checkLook(f, keys) {
  if (!f || typeof f !== 'object') return { error: i18n.t('projects.err20', 'нечего менять') };
  /** @type {{ title?: string, name?: string, color?: string, icon?: string, image?: string, pinned?: boolean, bypass?: boolean }} */
  const out = {};
  for (const k of keys) {
    if (!(k in f)) continue;
    const v = f[k];
    if (k === 'title' || k === 'name') {
      const s = typeof v === 'string' ? v.trim() : '';
      if (!s || s.length > 60) return { error: i18n.t('projects.err21', 'имя — от 1 до 60 знаков') };
      out[k] = s;
    } else if (k === 'color') {
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) return { error: i18n.t('projects.err22', 'не цвет: {v}', { v }) };
      out.color = v;
    } else if (k === 'image') {
      if (v !== '' && !require('../renderer/icons').isImage(v)) {
        const tooBig = typeof v === 'string' && v.length > 256 * 1024 && /^data:image\/(png|jpeg|webp);base64,/i.test(v);
        return { error: tooBig ? 'картинка больше 256 КБ: выберите файл поменьше' : 'не картинка: нужен PNG, JPEG или WebP' };
      }
      out.image = v;
    } else if (k === 'pinned') {
      if (typeof v !== 'boolean') return { error: i18n.t('projects.err23', 'закрепление — только true или false: {v0}', { v0: JSON.stringify(v) }) };
      out.pinned = v;
    } else if (k === 'bypass') {
      if (typeof v !== 'boolean') return { error: i18n.t('projects.err24', 'без вопросов о разрешениях — только true или false: {v0}', { v0: JSON.stringify(v) }) };
      out.bypass = v;
    } else {
      if (typeof v !== 'string' || !require('../renderer/icons').GRID.includes(v)) return { error: i18n.t('projects.err25', 'нет такого значка: {v}', { v }) };
      out.icon = v;
    }
  }
  return Object.keys(out).length ? { fields: out } : { error: i18n.t('projects.err26', 'нечего менять') };
}

/**
 * A project's colour, icon and pinning. The fields of the same object are changed and the object itself is not replaced: the project window holds a reference to it
 * (project-window.js), and after a change it sees the new colour and icon.
 * An unpinned project does not keep the pinned field: it disappears from the entry, as for a project that was never pinned. The same for bypass (t851).
 * @param {string} dataDir @param {ProjectsData} data @param {string} id @param {{ name?: string, color?: string, icon?: string, image?: string, pinned?: boolean, bypass?: boolean }} look
 * @returns {Project | null} null if there is no such project
 */
function setLook(dataDir, data, id, look) {
  const p = data.projects.find((x) => x.id === id);
  if (!p) return null;
  if (look.name) p.name = look.name;
  if (look.color) p.color = look.color;
  if (look.icon) p.icon = look.icon;
  if (look.image) p.image = look.image;
  else if (look.image === '') delete p.image;
  if (look.pinned === true) p.pinned = true;
  else if (look.pinned === false) delete p.pinned;
  if (look.bypass === true) p.bypass = true;
  else if (look.bypass === false) delete p.bypass;
  save(dataDir, data);
  return p;
}

/**
 * "Remove from the list": removes only the entry. The folder on disk and the project's tabs file stay.
 * If the project was the last opened one, there is no last opened project any more.
 * @param {string} dataDir @param {ProjectsData} data @param {string} id
 * @returns {Project | null} null if there is no such project
 */
function remove(dataDir, data, id) {
  const i = data.projects.findIndex((x) => x.id === id);
  if (i < 0) return null;
  const [p] = data.projects.splice(i, 1);
  if (data.last && projectId(data.last) === id) data.last = '';
  save(dataDir, data);
  return p;
}

// Groups (t774): create, rename, move, delete; move a project. The id of a new group is a uuid, so it will not collide with ids from Orca.

/**
 * A group name: no spaces at the edges, not empty, no longer than 60 characters and not a case-insensitive repeat (except the group except itself).
 * @param {ProjectsData} data @param {unknown} name @param {string} [except]
 * @returns {{ name: string } | { error: string }}
 */
function checkGroupName(data, name, except = '') {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) return { error: i18n.t('projects.groupEmpty', 'Имя группы пустое') };
  if (n.length > 60) return { error: i18n.t('projects.groupLong', 'Имя группы длиннее 60 знаков') };
  const low = n.toLocaleLowerCase();
  const same = data.groups.find((g) => g.id !== except && g.name.toLocaleLowerCase() === low);
  if (same) return { error: i18n.t('projects.groupExists', 'Группа «{name}» уже есть', { name: same.name }) };
  return { name: n };
}

/**
 * A new group goes last. pid means to move this project into it at once (the "New group…" item in the project menu).
 * @param {string} dataDir @param {ProjectsData} data @param {unknown} name @param {string} [pid]
 * @returns {{ group: { id: string, name: string } } | { error: string }}
 */
function addGroup(dataDir, data, name, pid) {
  const c = checkGroupName(data, name);
  if (!('name' in c)) return c;
  const p = pid ? data.projects.find((x) => x.id === pid) : null;
  if (pid && !p) return { error: i18n.t('projects.err27', 'нет проекта {pid}', { pid }) };
  const group = { id: crypto.randomUUID(), name: c.name };
  data.groups.push(group);
  if (p) p.group = group.id;
  save(dataDir, data);
  return { group };
}

/** @param {string} dataDir @param {ProjectsData} data @param {string} id @param {unknown} name @returns {{ group: { id: string, name: string } } | { error: string }} */
function renameGroup(dataDir, data, id, name) {
  const g = data.groups.find((x) => x.id === id);
  if (!g) return { error: i18n.t('projects.err28', 'нет группы {id}', { id }) };
  const c = checkGroupName(data, name, id);
  if (!('name' in c)) return c;
  g.name = c.name;
  save(dataDir, data);
  return { group: g };
}

/** "Higher" (-1) and "Lower" (1): swaps places with the neighbour. The group order is the order in the file. @param {string} dataDir @param {ProjectsData} data @param {string} id @param {number} step */
function moveGroup(dataDir, data, id, step) {
  const i = data.groups.findIndex((x) => x.id === id);
  if (i < 0) return { error: i18n.t('projects.err29', 'нет группы {id}', { id }) };
  const j = i + step;
  if ((step !== 1 && step !== -1) || j < 0 || j >= data.groups.length) return { error: i18n.t('projects.err30', 'группу {id} некуда сдвинуть', { id }) };
  [data.groups[i], data.groups[j]] = [data.groups[j], data.groups[i]];
  save(dataDir, data);
  return { ok: true };
}

/** Delete a group: its projects stay in the list, under "No group". @param {string} dataDir @param {ProjectsData} data @param {string} id @returns {{ moved: number } | { error: string }} */
function removeGroup(dataDir, data, id) {
  const i = data.groups.findIndex((x) => x.id === id);
  if (i < 0) return { error: i18n.t('projects.err31', 'нет группы {id}', { id }) };
  data.groups.splice(i, 1);
  let moved = 0;
  for (const p of data.projects) if (p.group === id) { p.group = null; moved++; }
  save(dataDir, data);
  return { moved };
}

/** Move a project into a group; null means "No group". @param {string} dataDir @param {ProjectsData} data @param {string} id @param {string | null} groupId */
function setGroup(dataDir, data, id, groupId) {
  const p = data.projects.find((x) => x.id === id);
  if (!p) return { error: i18n.t('projects.err32', 'нет проекта {id}', { id }) };
  if (groupId !== null && !data.groups.some((g) => g.id === groupId)) return { error: i18n.t('projects.err33', 'нет группы {groupId}', { groupId }) };
  p.group = groupId;
  save(dataDir, data);
  return { project: p };
}

module.exports = { ORCA_FILE, DEFAULT_COLOR, normPath, projectId, load, save, hasOrca, importFromOrca, findByPath, remember, add, checkLook, setLook, remove,
  checkGroupName, addGroup, renameGroup, moveGroup, removeGroup, setGroup };
