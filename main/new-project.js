// @ts-check
// "New project" in the Projects window (t1174, section (g) of the git-design doc, stage 10): the variants and the starter files.
// The texts come from the agent ~\.claude\agents\project-setup.md, read only: the sections "## Preset: <name>" (in Russian in the file), the description line,
// the file blocks "File: <path>" (also in Russian) and the content between the ~~~~ lines. The program writes the files itself; the agent is not started.
// If there is no file or it has no presets, there are four variants without files, only a folder.
// The pure functions and the disk writes need no electron: projects-window.js and the probe spikes\t1174-git10 call them.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The look of a variant in the window: the icon from icons.js, the tile colour, the default state of the "keep history" checkbox. The name is as in the "## Preset:" heading. */
const LOOK = {
  'Сайт': { icon: 'globe', color: '#2E8BEA', git: true },
  'Интернет-магазин': { icon: 'cart', color: '#E0B020', git: true },
  'Исследование': { icon: 'book', color: '#E5793B', git: false },
  'Программа': { icon: 'code', color: '#8B5CF6', git: true },
};

/** Descriptions for when the starter file is absent: the same "Description:" lines as in project-setup.md of 20.10. */
const FALLBACK = [
  ['Сайт', 'сайт для клиента — WordPress или другой движок, от ТЗ до сдачи'],
  ['Интернет-магазин', 'интернет-магазин для клиента — WooCommerce или другой движок, товары, оплата, доставка'],
  ['Исследование', 'исследование вопроса — источники, заметки и итог одним файлом'],
  ['Программа', 'программа или скрипт — код, пробы, план со шагами и проверками'],
];

/**
 * @typedef {{ path: string, text: string }} PresetFile
 * @typedef {{ name: string, desc: string, icon: string, color: string, git: boolean, files: PresetFile[] }} Preset
 */

/** The starter file of the project-setup agent: CLAUDE_CONFIG_DIR/agents if set (like named in agents.js, t1193, d386). @returns {string} */
function presetFile() {
  const home = process.env.CLAUDE_CONFIG_DIR ? path.resolve(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
  return path.join(home, 'agents', 'project-setup.md');
}

/**
 * Parses project-setup.md. A pure function. A file's content is the lines between ~~~~ without the ~~~~ themselves, with a newline at the end.
 * A path with ".." or an absolute one is skipped: the starter writes only inside the project folder.
 * @param {string} md @returns {Preset[]}
 */
function parse(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  /** @type {Preset[]} */
  const out = [];
  /** @type {Preset | null} */
  let cur = null;
  /** @type {string | null} */
  let file = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = /^## Пресет:\s*(.+?)\s*$/.exec(l);
    if (m) {
      const look = LOOK[/** @type {keyof typeof LOOK} */ (m[1])] || { icon: 'folder', color: '#8D91A5', git: true };
      out.push(cur = { name: m[1], desc: '', ...look, files: [] });
      file = null;
      continue;
    }
    if (!cur) continue;
    if ((m = /^Описание:\s*(.+?)\s*$/.exec(l)) && !cur.desc) { cur.desc = m[1].replace(/\.$/, ''); continue; }
    if ((m = /^Файл:\s*(.+?)\s*$/.exec(l))) { file = m[1]; continue; }
    if (l.trim() === '~~~~' && file) {
      const body = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '~~~~') body.push(lines[j++]);
      if (j < lines.length && safeRel(file)) cur.files.push({ path: file, text: `${body.join('\n')}\n` });
      i = j;
      file = null;
    }
  }
  return out;
}

/** A path inside the project folder: not absolute, without "..". @param {string} p */
function safeRel(p) {
  if (!p || path.isAbsolute(p) || /^[a-zA-Z]:/.test(p)) return false;
  return !p.split(/[\\/]/).some((s) => s === '..');
}

/**
 * The variants for the window. If there is no file or no presets in it, four variants without files.
 * @param {string} [file] @returns {{ presets: Preset[], fromFile: boolean }}
 */
function list(file = presetFile()) {
  try {
    const p = parse(fs.readFileSync(file, 'utf8'));
    if (p.length) return { presets: p, fromFile: true };
  } catch {}
  return { presets: FALLBACK.map(([name, desc]) => ({ name, desc, ...LOOK[/** @type {keyof typeof LOOK} */ (name)], files: [] })), fromFile: false };
}

/** The folder where new projects go by default: the setting projectsBase if the folder exists, otherwise the home folder (t1265). */
function defaultBase() {
  const b = require('./settings').get().projectsBase;
  if (b) { try { if (fs.statSync(b).isDirectory()) return b; } catch {} }
  return os.homedir();
}

/**
 * Whether the name is fine as a folder name. The reply is an error code or ''. A pure function.
 * @param {string} name @returns {'' | 'empty' | 'chars' | 'long'}
 */
function checkName(name) {
  const n = String(name || '').trim();
  if (!n) return 'empty';
  if (n.length > 120) return 'long';
  // eslint-disable-next-line no-control-regex
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(n) || /[. ]$/.test(n) || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) return 'chars';
  return '';
}

/**
 * The folder for a new project: the path is full; if it does not exist, it is fine; if it exists and is empty, fine; if it is a file or a non-empty folder, it is taken.
 * @param {string} dir @returns {'' | 'relative' | 'busy'}
 */
function checkDir(dir) {
  if (!dir || !path.isAbsolute(dir)) return 'relative';
  try {
    const st = fs.statSync(dir);
    if (!st.isDirectory() || fs.readdirSync(dir).length) return 'busy';
  } catch {}
  return '';
}

/**
 * Creates the folder and the starter files. An existing file is left alone (as in the project-setup agent).
 * @param {string} dir @param {Preset} preset @returns {{ made: string[], kept: string[] }}
 */
function write(dir, preset) {
  fs.mkdirSync(dir, { recursive: true });
  /** @type {string[]} */
  const made = [];
  /** @type {string[]} */
  const kept = [];
  for (const f of preset.files) {
    const to = path.join(dir, f.path);
    if (fs.existsSync(to)) { kept.push(f.path); continue; }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, f.text);
    made.push(f.path);
  }
  return { made, kept };
}

module.exports = { parse, list, presetFile, defaultBase, checkName, checkDir, write, LOOK };
