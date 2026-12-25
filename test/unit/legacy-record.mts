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
export const RECORDING = process.env.KERMACH_RECORD_LEGACY === '1';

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
    // DEL, C1 and the no-break space are written as escapes: nobody sees them in a file.
    const text = (v: unknown) =>
      JSON.stringify(v).replace(/[\x7f-\xa0]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    const lines = Object.entries(old).map(([k, v]) => `${text(k)}: ${text(asData(v))}`);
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
 * A record made case by case, where each case is asked of both sides in one test: `legacy` first, then `now`, with the same
 * key. It is written when the whole file has run, so it is made with the whole file.
 */
export const recordedCases = (name: string) => {
  const record = recorded(name);
  const made: Answers = {};
  if (RECORDING) afterAll(() => record.write(made));
  const want = (key: string): unknown => (RECORDING ? made[key] : record.get(key));
  const count = new Map<string, number>();
  return {
    want,
    /** The next name of a case in the test that is running: its own name and the number of the case. */
    key: (): string => {
      const test = (expect.getState().currentTestName ?? '').split(' > ').at(-1) ?? '';
      const n = (count.get(test) ?? 0) + 1;
      count.set(test, n);
      return `${test} [${n}]`;
    },
    /** The answer of the legacy code: written when asked, else held to the record. It goes with the legacy pages. */
    legacy: (key: string, old: unknown): void => {
      if (RECORDING) made[key] = asData(old);
      else expect(asData(old), `${name}: ${key}, the legacy page`).toEqual(want(key));
    },
    now: (key: string, now: unknown): void => expect(asData(now), `${name}: ${key}`).toEqual(want(key)),
  };
};

type Drawn = string | { readonly tag: string; readonly attrs: object; readonly kids: readonly unknown[] };
/**
 * A drawing (a tree of elements) as lines to be read: the tag with its classes and attributes, its words, what is inside one
 * step deeper. The shapes of an icon are a digest.
 */
export const drawingLines = (nodes: readonly unknown[], deep = ''): string[] =>
  (nodes as readonly Drawn[]).flatMap((n) => {
    if (typeof n === 'string') return [`${deep}"${n}"`];
    const { class: classes = '', id = '', ...rest } = n.attrs as Record<string, string>;
    const names = classes.split(' ').filter(Boolean);
    const attrs = Object.entries(rest).map(([k, v]) => `[${k}=${v}]`);
    const head = [deep, n.tag, id && `#${id}`, ...names.map((c) => `.${c}`), ...attrs].join('');
    if (n.tag === 'svg') return [`${head} ${digest(n.kids, 8)}`];
    if (n.kids.length === 1 && typeof n.kids[0] === 'string') return [`${head} "${n.kids[0]}"`];
    return [head, ...drawingLines(n.kids, `${deep}  `)];
  });

/**
 * The runs of a model over steps, in one record: as `recordedCases`. `drawn`: one of many drawn runs, kept in short.
 */
export const recordedRuns = (name: string) => {
  const { want, key, legacy, now } = recordedCases(name);
  type Run = readonly [start: Seen, steps: readonly unknown[], states: readonly Seen[]];
  const holdDrawn = (key: string, side: string, run: Run): void => {
    const [had, got] = [want(key) as string, brief(...run)];
    if (had === got) return;
    const from = got.indexOf(' ') + 1;
    expect(got.slice(0, from), `${name}: ${key}: the drawn steps are not the recorded ones`).toBe(had.slice(0, from));
    const at = [run[0], ...run[2]].findIndex((_, i) => {
      const digits = (s: string) => s.slice(from + i * STEP, from + (i + 1) * STEP);
      return digits(had) !== digits(got);
    });
    const step = at > 0 ? `after step ${at}: ${JSON.stringify(run[1][at - 1])}` : 'at the start';
    const state = JSON.stringify(at < 0 ? null : [run[0], ...run[2]][at]);
    throw new Error(`${name}: ${key}${side}, ${step}: not the recorded state, but ${state}`);
  };
  return {
    key,
    /** The run of the legacy code. It goes with the legacy pages. */
    legacy: (key: string, run: Run, drawn = false): void => {
      if (!drawn) legacy(key, story(...run));
      else if (RECORDING) legacy(key, brief(...run));
      else holdDrawn(key, ', the legacy page', run);
    },
    now: (key: string, run: Run, drawn = false): void => (drawn ? holdDrawn(key, '', run) : now(key, story(...run))),
  };
};
