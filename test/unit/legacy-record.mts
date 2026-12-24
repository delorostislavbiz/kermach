// What the legacy pages answered, kept as data in test/fixtures/legacy-pages/ (Migration 05 S10: both legacy pages go in one
// release, and with them the code that many unit tests run beside the new module). A record has two readers:
//   - the new module is held to it; that test needs nothing of the legacy pages and stays;
//   - a test named with `LEGACY_SIDE` runs the legacy code and holds it to the same record; it goes with the legacy pages,
//     and so do `legacy` and `RECORDING` here.
// A record is written only from the legacy code, and only when asked:
//   KERMACH_RECORD_LEGACY=1 pnpm exec vp test run test/unit/<file>
// A record that is missing, or has no answer for a case, is red: it is never made on the way.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vite-plus/test';

const DIR = path.join(import.meta.dirname, '..', 'fixtures', 'legacy-pages');
const RECORDING = process.env.KERMACH_RECORD_LEGACY === '1';

/** The beginning of the name of a test that runs the legacy code: it goes with the legacy pages. */
export const LEGACY_SIDE = 'goes with the legacy pages (S10)';

/** A value as the file has it: no `undefined`, no prototypes, 0 for -0. */
const asData = (v: unknown): unknown => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

type Answers = Record<string, unknown>;

/** The record test/fixtures/legacy-pages/<name>.json: an answer by the name of its case. */
export const recorded = (name: string) => {
  const file = path.join(DIR, `${name}.json`);
  let read: Answers | undefined;
  const all = (): Answers => {
    if (!fs.existsSync(file)) throw new Error(`there is no record ${name}.json in test/fixtures/legacy-pages/`);
    return (read ??= JSON.parse(fs.readFileSync(file, 'utf8')) as Answers);
  };
  const get = <T = unknown,>(key: string): T => {
    if (!Object.hasOwn(all(), key)) throw new Error(`${name}.json has no answer for «${key}»`);
    return all()[key] as T;
  };
  const write = (old: Answers): void => {
    if (!RECORDING) return;
    const lines = Object.entries(old).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(asData(v))}`);
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
    read = undefined;
  };
  return {
    get,
    /** Writes the answers of the legacy code when asked, else does nothing: for a file that reads its record before its tests run. */
    write,
    keys: () => Object.keys(all()),
    /** The answer of the new module in one case is the recorded one. */
    same: (key: string, now: unknown): void => expect(asData(now), `${name}: ${key}`).toEqual(get(key)),
    /** The answers of the new module in every case of the record: no case is left out on either side. */
    sameAll: (now: Answers): void => {
      expect(Object.keys(now)).toEqual(Object.keys(all()));
      for (const key of Object.keys(now)) expect(asData(now[key]), `${name}: ${key}`).toEqual(get(key));
    },
    /** The answers of the legacy code in every case: written when asked, else held to the record. */
    legacy: (old: Answers): void => {
      write(old);
      expect(Object.keys(old)).toEqual(Object.keys(all()));
      for (const key of Object.keys(old))
        expect(asData(old[key]), `${name}: ${key}, the legacy page`).toEqual(get(key));
    },
  };
};

const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .toSorted(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, sorted(x)]),
        )
      : v;
/** A short name of a value, for a sweep that is too big to keep whole: `size` hexadecimal digits, the keys in any order. */
export const digest = (v: unknown, size = 12): string =>
  createHash('sha256')
    .update(JSON.stringify(sorted(asData(v))))
    .digest('hex')
    .slice(0, size);
