// "New project" in the Projects window (t1174, section (g) of the git-design doc, stage 10): the variants and the starter files.
// The texts come from the agent ~\.claude\agents\project-setup.md, read only: the sections "## Preset: <name>" (in Russian in the file), the description line,
// the file blocks "File: <path>" (also in Russian) and the content between the ~~~~ lines. The program writes the files itself; the agent is not started.
// If there is no file or it has no presets, there are four variants without files, only a folder.
// The pure functions and the disk writes need no electron: projects-window.js and the probe spikes\t1174-git10 call them.
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as i18n from './i18n.ts';

type Look = { icon: string; color: string; git: boolean };

/** The look of a variant in the window: the icon from icons.js, the tile colour, the default state of the "keep history" checkbox. The name is as in the "## Preset:" heading. */
export const LOOK: Record<string, Look> = {
  Сайт: { icon: 'globe', color: '#2E8BEA', git: true },
  'Интернет-магазин': { icon: 'cart', color: '#E0B020', git: true },
  Исследование: { icon: 'book', color: '#E5793B', git: false },
  Программа: { icon: 'code', color: '#8B5CF6', git: true },
};

/** The variants for when the starter file is absent: the name as in LOOK, and the words the person sees, in the language of the program. */
const bare = (): Array<[string, string, string]> => [
  [
    'Сайт',
    i18n.t('newproj.site', 'Website'),
    i18n.t('newproj.siteDesc', 'a client website — WordPress or another engine, from brief to handover'),
  ],
  [
    'Интернет-магазин',
    i18n.t('newproj.shop', 'Online store'),
    i18n.t('newproj.shopDesc', 'a client online store — WooCommerce or another engine, products, payment, shipping'),
  ],
  [
    'Исследование',
    i18n.t('newproj.research', 'Research'),
    i18n.t('newproj.researchDesc', 'researching a question — sources, notes and a summary in one file'),
  ],
  [
    'Программа',
    i18n.t('newproj.app', 'Program'),
    i18n.t('newproj.appDesc', 'a program or script — code, experiments, a plan with steps and checks'),
  ],
];

export type PresetFile = { path: string; text: string };
export type Preset = {
  /** What the window sends back to create the project; the same in every language. */
  name: string;
  /** What the window shows: the words of the program, or the name as the starter file has it. */
  label: string;
  desc: string;
  icon: string;
  color: string;
  git: boolean;
  files: PresetFile[];
};

/** The starter file of the project-setup agent: CLAUDE_CONFIG_DIR/agents if set (like named in agents.js, t1193, d386). */
export function presetFile(): string {
  const home = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  return path.join(home, 'agents', 'project-setup.md');
}

/**
 * Parses project-setup.md. A pure function. A file's content is the lines between ~~~~ without the ~~~~ themselves, with a newline at the end.
 * A path with ".." or an absolute one is skipped: the starter writes only inside the project folder.
 */
export function parse(md: string): Preset[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: Preset[] = [];
  let cur: Preset | null = null;
  let file: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    // i is inside lines, and every group below is there whenever its line matched.
    const l = lines[i]!;
    let m = /^## Пресет:\s*(.+?)\s*$/.exec(l);
    if (m) {
      const look = LOOK[m[1]!] || { icon: 'folder', color: '#8D91A5', git: true };
      out.push((cur = { name: m[1]!, label: m[1]!, desc: '', ...look, files: [] }));
      file = null;
      continue;
    }
    if (!cur) continue;
    if ((m = /^Описание:\s*(.+?)\s*$/.exec(l)) && !cur.desc) {
      cur.desc = m[1]!.replace(/\.$/, '');
      continue;
    }
    if ((m = /^Файл:\s*(.+?)\s*$/.exec(l))) {
      file = m[1]!;
      continue;
    }
    if (l.trim() === '~~~~' && file) {
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim() !== '~~~~') body.push(lines[j++]!);
      if (j < lines.length && safeRel(file)) cur.files.push({ path: file, text: `${body.join('\n')}\n` });
      i = j;
      file = null;
    }
  }
  return out;
}

/** A path inside the project folder: not absolute, without "..". */
function safeRel(p: string): boolean {
  if (!p || path.isAbsolute(p) || /^[a-zA-Z]:/.test(p)) return false;
  return !p.split(/[\\/]/).some((s) => s === '..');
}

/** The variants for the window. If there is no file or no presets in it, four variants without files. */
export function list(file: string = presetFile()): { presets: Preset[]; fromFile: boolean } {
  try {
    const p = parse(fs.readFileSync(file, 'utf8'));
    if (p.length) return { presets: p, fromFile: true };
  } catch {
    // no starter file: the four variants
  }
  return {
    presets: bare().map(([name, label, desc]) => ({ name, label, desc, ...(LOOK[name] as Look), files: [] })),
    fromFile: false,
  };
}

/** The folder where new projects go by default: the setting projectsBase if the folder exists, otherwise the home folder (t1265). */
export function defaultBase(): string {
  // Lazy: settings.js loads Electron, and the probes call this module without it.
  const b = (require('./settings') as { get(): { projectsBase: string } }).get().projectsBase;
  if (b) {
    try {
      if (fs.statSync(b).isDirectory()) return b;
    } catch {
      // no such folder: the home folder
    }
  }
  return os.homedir();
}

/** Whether the name is fine as a folder name. The reply is an error code or ''. A pure function. */
export function checkName(name: string): '' | 'empty' | 'chars' | 'long' {
  const n = String(name || '').trim();
  if (!n) return 'empty';
  if (n.length > 120) return 'long';
  if (
    // eslint-disable-next-line no-control-regex
    /[<>:"/\\|?*\u0000-\u001f]/.test(n) ||
    /[. ]$/.test(n) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)
  )
    return 'chars';
  return '';
}

/**
 * The folder for a new project: the path is full; if it does not exist, it is fine; if it exists and is empty, fine; if it is a file or a non-empty folder, it is taken.
 */
export function checkDir(dir: string): '' | 'relative' | 'busy' {
  if (!dir || !path.isAbsolute(dir)) return 'relative';
  try {
    const st = fs.statSync(dir);
    if (!st.isDirectory() || fs.readdirSync(dir).length) return 'busy';
  } catch {
    // no such folder: fine
  }
  return '';
}

/** Creates the folder and the starter files. An existing file is left alone (as in the project-setup agent). */
export function write(dir: string, preset: Preset): { made: string[]; kept: string[] } {
  fs.mkdirSync(dir, { recursive: true });
  const made: string[] = [];
  const kept: string[] = [];
  for (const f of preset.files) {
    const to = path.join(dir, f.path);
    if (fs.existsSync(to)) {
      kept.push(f.path);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, f.text);
    made.push(f.path);
  }
  return { made, kept };
}
