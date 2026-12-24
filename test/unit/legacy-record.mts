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
import { afterAll, expect } from 'vite-plus/test';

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

type Seen = Readonly<Record<string, unknown>>;
/** A run as it is read in the file: the state at the start, then each step with what it changed. */
const story = (start: Seen, steps: readonly unknown[], states: readonly Seen[]): unknown => {
  let was = asData(start) as Seen;
  const told = steps.map((step, i) => {
    const now = asData(states[i]) as Seen;
    const diff = Object.keys(now).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(was[k]));
    was = now;
    return [step, Object.fromEntries(diff.map((k) => [k, now[k]]))];
  });
  return [start, ...told];
};
const STEP = 4;
/** A drawn run in short: a digest of its steps, then four digits for the state at the start and after each step. */
const brief = (start: Seen, steps: readonly unknown[], states: readonly Seen[]): string =>
  `${digest(steps)} ${[start, ...states].map((s) => digest(s, STEP)).join('')}`;

/**
 * The runs of a model over steps, in one record: `legacy` first, then `now`, with the same key. The legacy runs are written
 * when the whole file has run, so a record is made with the whole file. `drawn`: one of many drawn runs, kept in short.
 */
export const recordedRuns = (name: string) => {
  const record = recorded(name);
  const made: Answers = {};
  if (RECORDING) afterAll(() => record.write(made));
  const count = new Map<string, number>();
  const want = (key: string): unknown => (RECORDING ? made[key] : record.get(key));
  type Run = readonly [start: Seen, steps: readonly unknown[], states: readonly Seen[]];
  const holdDrawn = (key: string, side: string, run: Run): void => {
    const [had, now] = [want(key) as string, brief(...run)];
    if (had === now) return;
    const from = now.indexOf(' ') + 1;
    expect(now.slice(0, from), `${name}: ${key}: the drawn steps are not the recorded ones`).toBe(had.slice(0, from));
    const at = [run[0], ...run[2]].findIndex((_, i) => {
      const digits = (s: string) => s.slice(from + i * STEP, from + (i + 1) * STEP);
      return digits(had) !== digits(now);
    });
    const step = at > 0 ? `after step ${at}: ${JSON.stringify(run[1][at - 1])}` : 'at the start';
    const state = JSON.stringify(at < 0 ? null : [run[0], ...run[2]][at]);
    throw new Error(`${name}: ${key}${side}, ${step}: not the recorded state, but ${state}`);
  };
  const hold = (key: string, side: string, drawn: boolean, run: Run): void => {
    if (drawn) holdDrawn(key, side, run);
    else expect(asData(story(...run)), `${name}: ${key}${side}`).toEqual(want(key));
  };
  return {
    /** The next name of a run in the test that is running: its own name and the number of the run. */
    key: (): string => {
      const test = (expect.getState().currentTestName ?? '').split(' > ').at(-1) ?? '';
      const n = (count.get(test) ?? 0) + 1;
      count.set(test, n);
      return `${test} [${n}]`;
    },
    /** The run of the legacy code: written when asked, else held to the record. It goes with the legacy pages. */
    legacy: (key: string, run: Run, drawn = false): void => {
      if (RECORDING) made[key] = drawn ? brief(...run) : asData(story(...run));
      else hold(key, ', the legacy page', drawn, run);
    },
    now: (key: string, run: Run, drawn = false): void => hold(key, '', drawn, run),
  };
};
