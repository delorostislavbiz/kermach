// Images pasted from the clipboard: the window puts the path to a temporary PNG into the terminal, and Claude Code reads the file
// when the message is sent. Afterwards the file is not needed, so our files older than a week are removed.
// Our file has exactly this form: kermach-paste-<time in ms>-<number>.png. Foreign files in the temporary folder are not touched.
// The person sees the file path in the agent's line, hence the name Kermach (t1267); the cleanup also removes the old terminalus-paste-*.png.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const NAME = /^(?:kermach|terminalus)-paste-(\d{13})-[0-9a-f-]{36}\.png$/;

/** A new file for an image. */
export const newFile = (dir: string = os.tmpdir()): string =>
  path.join(dir, `kermach-paste-${Date.now()}-${crypto.randomUUID()}.png`);

/**
 * Removes our images older than keepMs. The age comes from the time in the file name. It throws no errors: it writes to the journal.
 * @returns how many files were removed
 */
export async function sweep(
  opt: { dir?: string; keepMs?: number; now?: number; log?: (m: string) => void } = {},
): Promise<number> {
  const dir = opt.dir || os.tmpdir();
  const keepMs = opt.keepMs ?? KEEP_MS;
  const now = opt.now ?? Date.now();
  const log = opt.log || (() => {});
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch (e) {
    log(`уборка картинок: папка ${dir} не читается: ${e}`);
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const m = NAME.exec(name);
    if (!m || now - Number(m[1]) <= keepMs) continue;
    // The file is already gone: a neighbouring cleanup removed it (pastes came in a row), which is not an error.
    try {
      await fs.promises.unlink(path.join(dir, name));
      removed++;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log(`уборка картинок: ${name} не удалён: ${e}`);
    }
  }
  if (removed) log(`уборка картинок: убрано ${removed} старше ${Math.round(keepMs / 86400000)} дн. из ${dir}`);
  return removed;
}
