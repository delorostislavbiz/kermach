// What the legacy pages answered, kept as data in test/fixtures/legacy-pages/. The pages went in Migration 05 S10; before that
// each record was written by their own code, which ran beside the new module in the same test and gave the same answers. Now
// the module is held to the record. The folder legacy-daemon-answers/ is the same for the legacy daemon: its answers were taken
// from the text of its frozen copy (test/fixtures/legacy-daemon).
// Nothing writes a record any more. When a behaviour is changed on purpose, its answer in the record is changed by hand, in the
// same commit. A record that is missing, or has no answer for a case, is red. Some keys are the names of tests (`key`): a test
// that is renamed needs its keys renamed too.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vite-plus/test';

const FIXTURES = path.join(import.meta.dirname, '..', 'fixtures');
type Folder = 'legacy-pages' | 'legacy-daemon-answers';

/** A value as the file has it: no `undefined`, no prototypes, 0 for -0. */
const asData = (v: unknown): unknown => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

type Answers = Record<string, unknown>;

/** The record test/fixtures/<folder>/<name>.json: an answer by the name of its case. */
export const recorded = (name: string, folder: Folder = 'legacy-pages') => {
  const file = path.join(FIXTURES, folder, `${name}.json`);
  let read: Answers | undefined;
  const all = (): Answers => {
    if (!fs.existsSync(file)) throw new Error(`there is no record ${name}.json in test/fixtures/${folder}/`);
    return (read ??= JSON.parse(fs.readFileSync(file, 'utf8')) as Answers);
  };
  const get = <T = unknown,>(key: string): T => {
    if (!Object.hasOwn(all(), key)) throw new Error(`${name}.json has no answer for «${key}»`);
    return all()[key] as T;
  };
  return {
    get,
    keys: () => Object.keys(all()),
    /** The answer of the new module in one case is the recorded one. */
    same: (key: string, now: unknown): void => expect(asData(now), `${name}: ${key}`).toEqual(get(key)),
    /** The answers of the new module in every case of the record: no case is left out on either side. */
    sameAll: (now: Answers): void => {
      expect(Object.keys(now)).toEqual(Object.keys(all()));
      for (const key of Object.keys(now)) expect(asData(now[key]), `${name}: ${key}`).toEqual(get(key));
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

/** A record read case by case. */
export const recordedCases = (name: string) => {
  const record = recorded(name);
  const count = new Map<string, number>();
  return {
    want: (key: string): unknown => record.get(key),
    /** The next name of a case in the test that is running: its own name and the number of the case. */
    key: (): string => {
      const test = (expect.getState().currentTestName ?? '').split(' > ').at(-1) ?? '';
      const n = (count.get(test) ?? 0) + 1;
      count.set(test, n);
      return `${test} [${n}]`;
    },
    now: record.same,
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
  const { want, key, now } = recordedCases(name);
  type Run = readonly [start: Seen, steps: readonly unknown[], states: readonly Seen[]];
  const holdDrawn = (key: string, run: Run): void => {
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
    throw new Error(`${name}: ${key}, ${step}: not the recorded state, but ${state}`);
  };
  return {
    key,
    now: (key: string, run: Run, drawn = false): void => (drawn ? holdDrawn(key, run) : now(key, story(...run))),
  };
};
