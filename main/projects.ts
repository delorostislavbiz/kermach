// The project list: projects.json in the data folder, version 2: groups and projects with a colour and an icon.
// Version 1 (stages 1-2) knew only paths and the last opened project. At the first read it is converted to version 2,
// a copy of the old file stays next to it (projects.v1.json), and the list is extended once with projects from Orca, only when converting version 1 or with an explicit orcaFile; a clean data folder does not read Orca.
// Orca's file is only read.
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import * as i18n from './i18n.ts';

const ORCA_FILE = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'orca-termius',
  'profiles',
  'local-default',
  'orca-data.json',
);

// Orca's icons to ours (names from the layout design\TERMINALUS.dc.html). Matched by meaning, with the table in CEL-terminalus.md.
const FROM_EMOJI: Record<string, string> = {
  '🏵️': 'star',
  '👉': 'pin',
  '🌐': 'globe',
  '💪': 'bolt',
  '🍹': 'heart',
  '👥': 'user',
  '🍀': 'leaf',
  '🧑‍🧑‍🧒‍🧒': 'user',
  '✍️': 'pen',
};
const FROM_LUCIDE: Record<string, string> = { Rocket: 'rocket', Bot: 'bot', Palette: 'palette', Package: 'box' };
// Grey is how Orca shows a project that was never given a colour.
const DEFAULT_COLOR = '#737373';

/**
 * openedAt is when the project was last opened (ISO); none means it was never opened in Kermach. The Projects window puts recent ones higher by it.
 * image is the project's picture instead of an icon (a data URL, checked by isImage in renderer\icons.js); icon stays as the fallback icon.
 */
export type Project = {
  id: string;
  name: string;
  path: string;
  color: string;
  icon: string;
  image?: string;
  group: string | null;
  pinned?: boolean;
  bypass?: boolean;
  openedAt?: string;
};
export type OrcaImport = { at: string; count: number; note?: string };
export type ProjectsData = {
  v: 2;
  last: string;
  importedFromOrca?: OrcaImport;
  groups: { id: string; name: string }[];
  projects: Project[];
};

/** A folder in one form: the full path, backslashes, no trailing slash. */
const normPath = (dir: string) => path.resolve(dir);

/** The project id comes from the path; the same path in another case gives the same id. It is also the window's appId and the name tabs\<id>.json. */
const projectId = (dir: string) =>
  crypto.createHash('sha1').update(normPath(dir).toLowerCase()).digest('hex').slice(0, 12);

function newProject(dir: string): Project {
  const p = normPath(dir);
  return { id: projectId(p), name: path.basename(p) || p, path: p, color: DEFAULT_COLOR, icon: 'folder', group: null };
}

/** A picture as the shrinking of Orca's picture uses it (Electron's NativeImage). */
export interface Picture {
  getSize(): { width: number; height: number };
  resize(o: { width?: number; height?: number; quality: 'best' }): Picture;
  toDataURL(): string;
}
/**
 * What the project list takes from Electron (Migration 04 part B, item 14): a picture from a data: address
 * (nativeImage.createFromDataURL). The live one is adapters/electron/projects.ts; a probe gives a fake. Under Node
 * the live one throws, and the picture is taken as is, as before.
 */
export interface Pictures {
  fromDataURL(src: string): Picture;
}
/** The live pictures, loaded at the first picture of Orca, as Electron was. */
let pics: Pictures | null = null;
const pictures = (): Pictures =>
  (pics ??= (require('./adapters/electron/projects') as typeof import('./adapters/electron/projects.ts')).pictures);

/**
 * Orca's picture for the list: uploaded by the person and shrunk to 128 pixels, so that projects.json does not grow.
 * A network address (a GitHub avatar) is not taken. Without Electron (nativeImage), it is taken as is if it passes the check.
 * empty means there is no picture
 */
function orcaImage(src: unknown): string {
  if (typeof src !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/i.test(src)) return '';
  const { isImage } = require('../renderer/icons');
  try {
    const img = pictures().fromDataURL(src);
    const { width, height } = img.getSize();
    // nativeImage does not read WebP: the size is 0. Such a file is taken as is, without shrinking; other formats with size 0 are corrupted (t1659).
    if (!width || !height) return /^data:image\/webp;/i.test(src) && isImage(src) ? src : '';
    const out =
      Math.max(width, height) > 128
        ? img.resize({ ...(width >= height ? { width: 128 } : { height: 128 }), quality: 'best' })
        : img;
    return isImage(out.toDataURL()) ? out.toDataURL() : '';
  } catch {
    return isImage(src) ? src : '';
  }
}

/**
 * Orca's projects in its order: groups by tabOrder, within a group the manual order projectGroupOrder, and those without a group at the end.
 * Orca itself may have sorting "by recent" turned on; it changes every day, so we do not carry it over.
 */
function readOrca(file: string) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const groups = [...(d.projectGroups || [])]
    .sort((a, b) => (a.tabOrder ?? 0) - (b.tabOrder ?? 0))
    .map((g) => ({ id: String(g.id), name: String(g.name) }));
  const rank = new Map(groups.map((g, i) => [g.id, i]));
  // Those pinned in Orca use a worktreeMeta key of the form "<repository id>::<folder>".
  const pinned = new Set(
    Object.entries<any>(d.worktreeMeta || {})
      .filter(([, m]) => m && m.isPinned)
      .map(([k]) => k.split('::')[0]),
  );
  const repos: { r: any; i: number }[] = (d.repos || [])
    .filter((r: any) => r && r.path)
    .map((r: any, i: number) => ({ r, i }));
  const groupRank = (r: any) => rank.get(r.projectGroupId) ?? groups.length;
  repos.sort(
    (a, b) => groupRank(a.r) - groupRank(b.r) || (a.r.projectGroupOrder ?? a.i) - (b.r.projectGroupOrder ?? b.i),
  );
  const projects: Project[] = [];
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
 * true means the transfer happened or there is no Orca; false means Orca's file was not read, so try again at the next launch
 */
function importOrca(data: ProjectsData, file: string, log: (m: string) => void): boolean {
  const at = new Date().toISOString();
  if (!fs.existsSync(file)) {
    data.importedFromOrca = { at, count: 0, note: `нет файла ${file}` };
    log(`перенос из Орки: файла нет (${file})`);
    return true;
  }
  let orca;
  try {
    orca = readOrca(file);
  } catch (e) {
    log(`перенос из Орки не удался, попробую при следующем запуске: ${String(e)}`);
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
    const def: any = newProject(mine.path);
    const out: any = { ...op };
    for (const [k, v] of Object.entries(mine)) if (v !== undefined && v !== def[k]) out[k] = v;
    return out;
  });
  data.projects = [...merged, ...own];
  data.importedFromOrca = { at, count: orca.projects.length };
  log(
    `перенос из Орки: ${orca.projects.length} проектов, ${orca.groups.length} групп; своих, которых нет в Орке: ${own.length}`,
  );
  return true;
}

function fromV1(raw: any): ProjectsData {
  const data: ProjectsData = { v: 2, last: '', groups: [], projects: [] };
  for (const p of raw && Array.isArray(raw.projects) ? raw.projects : []) {
    if (!p || !p.path) continue;
    const np = newProject(p.path);
    if (!data.projects.some((x) => x.id === np.id)) data.projects.push(np);
  }
  if (raw && raw.last) data.last = normPath(raw.last);
  return data;
}

/** Writes the whole file: first to a temporary file, then by a swap, so an interrupted write does not spoil the list. */
function save(dataDir: string, data: ProjectsData) {
  const file = path.join(dataDir, 'projects.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
  fs.renameSync(file + '.tmp', file);
}

/**
 * Removes an unusable image field from the entries: after a manual edit of the file it prevented opening the project window and changing the colour (t1661).
 * The previous file stays next to it as projects.json.bad-image-<time>. An empty string and null simply mean there is no picture, and we leave them alone.
 * true means an entry was changed and the file must be saved
 */
function dropBadImages(data: ProjectsData, file: string, log: (m: string) => void): boolean {
  const { isImage } = require('../renderer/icons');
  const bad: any[] = data.projects.filter(
    (p: any) => p && p.image !== undefined && p.image !== null && p.image !== '' && !isImage(p.image),
  );
  if (!bad.length) return false;
  const aside = `${file}.bad-image-${Date.now()}`;
  fs.copyFileSync(file, aside);
  for (const p of bad) {
    const why =
      typeof p.image !== 'string'
        ? `не строка (${typeof p.image})`
        : p.image.length > 256 * 1024
          ? 'строка больше 256 КБ'
          : 'нужен PNG, JPEG или WebP';
    log(`картинка проекта ${p.path} не взята: ${why}; поле убрано, прежний файл: ${aside}`);
    delete p.image;
  }
  return true;
}

/**
 * Reads the project list. It converts version 1 to version 2, imports Orca once (version 1 or an explicit orcaFile; a clean folder does not) and saves at once.
 * A corrupted file is not overwritten but set aside next to it as projects.json.broken-<time>.
 * the data folder
 */
function load(dataDir: string, opt: { orcaFile?: string; log?: (m: string) => void } = {}): ProjectsData {
  const file = path.join(dataDir, 'projects.json');
  const log = opt.log || (() => {});
  let raw: any = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e instanceof SyntaxError) {
      const aside = `${file}.broken-${Date.now()}`;
      fs.renameSync(file, aside);
      log(`projects.json не читается (${e.message}) — отложил в ${aside}, начинаю список заново`);
    } else if ((e as any).code !== 'ENOENT') throw e;
  }
  let changed = false;
  let data: ProjectsData;
  if (raw && raw.v === 2) {
    data = {
      ...raw,
      groups: Array.isArray(raw.groups) ? raw.groups : [],
      projects: Array.isArray(raw.projects) ? raw.projects : [],
    };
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
  if (lastProject && lastProject.path !== data.last) {
    data.last = lastProject.path;
    changed = true;
  }
  if (changed) save(dataDir, data);
  return data;
}

/** Whether Orca is on the machine, judged by its project file; the Projects window shows the import button by it (t1266). */
const hasOrca = (file: string = ORCA_FILE) => fs.existsSync(file);

/**
 * "Import projects from Orca" (t1266): an import on request, also after a clean data folder skipped it.
 */
function importFromOrca(
  dataDir: string,
  data: ProjectsData,
  opt: { orcaFile?: string; log?: (m: string) => void } = {},
): { count: number } | { error: string } {
  const file = opt.orcaFile || ORCA_FILE;
  if (!hasOrca(file)) return { error: i18n.t('projects.orcaNone', 'Orca was not found on this computer') };
  if (!importOrca(data, file, opt.log || (() => {})))
    return { error: i18n.t('projects.orcaBad', 'Could not read the Orca projects file') };
  save(dataDir, data);
  return { count: (data.importedFromOrca as OrcaImport).count };
}

const findByPath = (data: ProjectsData, dir: string) => data.projects.find((p) => p.id === projectId(dir));

/**
 * A project opened by folder: if it is not in the list, it is added at the end, without a group; it is remembered as the last one, with the opening time.
 */
function remember(dataDir: string, data: ProjectsData, dir: string): Project {
  let p = findByPath(data, dir);
  if (!p) {
    p = newProject(dir);
    data.projects.push(p);
    require('./dir-alive').warm([p.path]);
  }
  data.last = p.path;
  p.openedAt = new Date().toISOString();
  save(dataDir, data);
  return p;
}

/**
 * "Add folder": a project at the end of the list, without a group. The last opened project does not change, since adding is not opening.
 * If it is already in the list, the existing one is returned and the file is not touched.
 */
function add(dataDir: string, data: ProjectsData, dir: string): { project: Project; added: boolean } {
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
 * keys: which fields may be changed
 */
function checkLook(
  f: any,
  keys: ('title' | 'name' | 'color' | 'icon' | 'image' | 'pinned' | 'bypass')[],
):
  | {
      fields: {
        title?: string;
        name?: string;
        color?: string;
        icon?: string;
        image?: string;
        pinned?: boolean;
        bypass?: boolean;
      };
      error?: undefined;
    }
  | { error: string; fields?: undefined } {
  if (!f || typeof f !== 'object') return { error: i18n.t('projects.err20', 'nothing to change') };
  const out: {
    title?: string;
    name?: string;
    color?: string;
    icon?: string;
    image?: string;
    pinned?: boolean;
    bypass?: boolean;
  } = {};
  for (const k of keys) {
    if (!(k in f)) continue;
    const v = f[k];
    if (k === 'title' || k === 'name') {
      const s = typeof v === 'string' ? v.trim() : '';
      if (!s || s.length > 60) return { error: i18n.t('projects.err21', 'name — 1 to 60 characters') };
      out[k] = s;
    } else if (k === 'color') {
      if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v))
        return { error: i18n.t('projects.err22', 'not a color: {v}', { v }) };
      out.color = v;
    } else if (k === 'image') {
      if (v !== '' && !require('../renderer/icons').isImage(v)) {
        const tooBig =
          typeof v === 'string' && v.length > 256 * 1024 && /^data:image\/(png|jpeg|webp);base64,/i.test(v);
        return {
          error: tooBig ? 'картинка больше 256 КБ: выберите файл поменьше' : 'не картинка: нужен PNG, JPEG или WebP',
        };
      }
      out.image = v;
    } else if (k === 'pinned') {
      if (typeof v !== 'boolean')
        return {
          error: i18n.t('projects.err23', 'pinning — only true or false: {v0}', { v0: JSON.stringify(v) }),
        };
      out.pinned = v;
    } else if (k === 'bypass') {
      if (typeof v !== 'boolean')
        return {
          error: i18n.t('projects.err24', 'no permission prompts — only true or false: {v0}', {
            v0: JSON.stringify(v),
          }),
        };
      out.bypass = v;
    } else {
      if (typeof v !== 'string' || !require('../renderer/icons').GRID.includes(v))
        return { error: i18n.t('projects.err25', 'no such icon: {v}', { v }) };
      out.icon = v;
    }
  }
  return Object.keys(out).length ? { fields: out } : { error: i18n.t('projects.err26', 'nothing to change') };
}

/**
 * A project's colour, icon and pinning. The fields of the same object are changed and the object itself is not replaced: the project window holds a reference to it
 * (project-window.js), and after a change it sees the new colour and icon.
 * An unpinned project does not keep the pinned field: it disappears from the entry, as for a project that was never pinned. The same for bypass (t851).
 * null if there is no such project
 */
function setLook(
  dataDir: string,
  data: ProjectsData,
  id: string,
  look: { name?: string; color?: string; icon?: string; image?: string; pinned?: boolean; bypass?: boolean },
): Project | null {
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
 * null if there is no such project
 */
function remove(dataDir: string, data: ProjectsData, id: string): Project | null {
  const i = data.projects.findIndex((x) => x.id === id);
  if (i < 0) return null;
  // i is inside the list: splice gives the project.
  const [p] = data.projects.splice(i, 1) as [Project];
  if (data.last && projectId(data.last) === id) data.last = '';
  save(dataDir, data);
  return p;
}

// Groups (t774): create, rename, move, delete; move a project. The id of a new group is a uuid, so it will not collide with ids from Orca.

/**
 * A group name: no spaces at the edges, not empty, no longer than 60 characters and not a case-insensitive repeat (except the group except itself).
 */
function checkGroupName(data: ProjectsData, name: unknown, except: string = ''): { name: string } | { error: string } {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) return { error: i18n.t('projects.groupEmpty', 'Group name is empty') };
  if (n.length > 60) return { error: i18n.t('projects.groupLong', 'Group name is longer than 60 characters') };
  const low = n.toLocaleLowerCase();
  const same = data.groups.find((g) => g.id !== except && g.name.toLocaleLowerCase() === low);
  if (same) return { error: i18n.t('projects.groupExists', 'Group “{name}” already exists', { name: same.name }) };
  return { name: n };
}

/**
 * A new group goes last. pid means to move this project into it at once (the "New group…" item in the project menu).
 */
function addGroup(
  dataDir: string,
  data: ProjectsData,
  name: unknown,
  pid?: string,
): { group: { id: string; name: string } } | { error: string } {
  const c = checkGroupName(data, name);
  if (!('name' in c)) return c;
  const p = pid ? data.projects.find((x) => x.id === pid) : null;
  if (pid && !p) return { error: i18n.t('projects.err27', 'no project {pid}', { pid }) };
  const group = { id: crypto.randomUUID(), name: c.name };
  data.groups.push(group);
  if (p) p.group = group.id;
  save(dataDir, data);
  return { group };
}

function renameGroup(
  dataDir: string,
  data: ProjectsData,
  id: string,
  name: unknown,
): { group: { id: string; name: string } } | { error: string } {
  const g = data.groups.find((x) => x.id === id);
  if (!g) return { error: i18n.t('projects.err28', 'no group {id}', { id }) };
  const c = checkGroupName(data, name, id);
  if (!('name' in c)) return c;
  g.name = c.name;
  save(dataDir, data);
  return { group: g };
}

/** "Higher" (-1) and "Lower" (1): swaps places with the neighbour. The group order is the order in the file. */
function moveGroup(dataDir: string, data: ProjectsData, id: string, step: number) {
  const i = data.groups.findIndex((x) => x.id === id);
  if (i < 0) return { error: i18n.t('projects.err29', 'no group {id}', { id }) };
  const j = i + step;
  if ((step !== 1 && step !== -1) || j < 0 || j >= data.groups.length)
    return { error: i18n.t('projects.err30', 'group {id} cannot be moved further', { id }) };
  // Both are inside the list (checked above).
  [data.groups[i], data.groups[j]] = [data.groups[j]!, data.groups[i]!];
  save(dataDir, data);
  return { ok: true };
}

/** Delete a group: its projects stay in the list, under "No group". */
function removeGroup(dataDir: string, data: ProjectsData, id: string): { moved: number } | { error: string } {
  const i = data.groups.findIndex((x) => x.id === id);
  if (i < 0) return { error: i18n.t('projects.err31', 'no group {id}', { id }) };
  data.groups.splice(i, 1);
  let moved = 0;
  for (const p of data.projects)
    if (p.group === id) {
      p.group = null;
      moved++;
    }
  save(dataDir, data);
  return { moved };
}

/** Move a project into a group; null means "No group". */
function setGroup(
  dataDir: string,
  data: ProjectsData,
  id: string,
  groupId: string | null,
): { error: string } | { project: Project } {
  const p = data.projects.find((x) => x.id === id);
  if (!p) return { error: i18n.t('projects.err32', 'no project {id}', { id }) };
  if (groupId !== null && !data.groups.some((g) => g.id === groupId))
    return { error: i18n.t('projects.err33', 'no group {groupId}', { groupId }) };
  p.group = groupId;
  save(dataDir, data);
  return { project: p };
}

export {
  ORCA_FILE,
  DEFAULT_COLOR,
  normPath,
  projectId,
  load,
  save,
  hasOrca,
  importFromOrca,
  findByPath,
  remember,
  add,
  checkLook,
  setLook,
  remove,
  checkGroupName,
  addGroup,
  renameGroup,
  moveGroup,
  removeGroup,
  setGroup,
};
