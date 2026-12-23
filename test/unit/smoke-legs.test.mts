// The app smoke of CI is split into legs (test/smoke/legs.cjs, the job `smoke` of .github/workflows/ci.yml). Nothing may be lost by
// the split: the legs run exactly the scripts of `test:smoke`, the run in channel "next" and the updater, each once, and the
// gate `checks` is red when a leg is not green.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vite-plus/test';

const require = createRequire(import.meta.url);
const ROOT = path.join(import.meta.dirname, '..', '..');
const { LEGS, problemsOf, runLeg } = require('../smoke/legs.cjs') as {
  LEGS: string[][];
  problemsOf: (
    legs: string[][],
    scripts: Record<string, string>,
    phases: { name: string; after?: string }[],
  ) => string[];
  runLeg: (commands: string[], logs: string) => Promise<{ failed: string[] }>;
};
const { PHASES } = require('../smoke/pages-phases.cjs') as { PHASES: { name: string; after?: string }[] };
const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const problems = (legs: string[][], phases = PHASES, list = scripts) => problemsOf(legs, list, phases);
/** The legs with one command replaced, or dropped when `to` is null. */
const changed = (from: string, to: string | null) => {
  expect(LEGS.flat().filter((c) => c === from)).toHaveLength(1);
  return LEGS.map((leg) => leg.flatMap((c) => (c === from ? (to === null ? [] : [to]) : [c])));
};
const CHANNEL = 'node test/smoke/run.cjs --channel=next';

describe('the legs of the app smoke', () => {
  it('are the scripts of test:smoke, the run in channel "next" and the updater, each once', () => {
    expect(problems(LEGS)).toEqual([]);
  });
  it('a script that is in no leg is named', () => {
    expect(problems(changed('node test/smoke/run.cjs', null)).join()).toContain('in no leg: node test/smoke/run.cjs');
    expect(problems(changed(CHANNEL, null)).join()).toContain(`in no leg: ${CHANNEL}`);
    expect(problems(changed(CHANNEL, 'node test/smoke/run.cjs')).join()).toMatch(
      /in no leg: node test\/smoke\/run\.cjs --channel=next.*twice: node test\/smoke\/run\.cjs/,
    );
    expect(problems(changed('node test/smoke/run-updater.mts', null)).join()).toContain('run-updater.mts');
    const more = { ...scripts, 'test:smoke': `${scripts['test:smoke']} && node test/smoke/run-new.cjs` };
    expect(problems(LEGS, PHASES, more).join()).toContain('in no leg: node test/smoke/run-new.cjs');
  });
  it('a script that runs twice, or that test:smoke does not have, is named', () => {
    expect(problems([...LEGS, ['node test/smoke/run-theme.cjs']]).join()).toContain(
      'twice: node test/smoke/run-theme.cjs',
    );
    const less = {
      ...scripts,
      'test:smoke': String(scripts['test:smoke']).replace(' && node test/smoke/run-theme.cjs', ''),
    };
    expect(problems(LEGS, PHASES, less).join()).toContain('not of test:smoke: node test/smoke/run-theme.cjs');
    expect(problems([...LEGS, []]).join()).toContain('is empty');
  });
  it('a phase of run-pages.cjs that is in no leg, or in two, is named', () => {
    expect(problems(LEGS, [...PHASES, { name: 'fresh' }]).join()).toContain('in no leg: the phase fresh');
    expect(problems([...LEGS, ['SMOKE_ONLY=term node test/smoke/run-pages.cjs']]).join()).toContain(
      'twice: the phase term',
    );
    expect(problems([...LEGS, ['SMOKE_ONLY=nothing node test/smoke/run-pages.cjs']]).join()).toContain(
      'no phase begins with nothing',
    );
    expect(problems([...LEGS, ['node test/smoke/run-pages.cjs']]).join()).toContain('twice: the phase next');
  });
  it('a phase that takes what another one left is in the same start, after it', () => {
    const at = LEGS.flat().find((c) => c.includes('menu')) ?? '';
    const apart = [
      ...changed(at, at.replace('menu', 'menu-old')),
      ['SMOKE_ONLY=menu-new node test/smoke/run-pages.cjs'],
    ];
    expect(problems(apart).join()).toContain('the phase menu-new is not after menu-old');
  });
  it('every phase that run-pages.cjs starts is in the list', () => {
    const text = fs.readFileSync(path.join(ROOT, 'test/smoke/run-pages.cjs'), 'utf8');
    const started = [...text.matchAll(/start\(runs\[\d+\], '([a-z-]+)'/g)].map((m) => m[1]);
    const probed = [...text.matchAll(/^ {4}\['([a-z-]+)', '/gm)].map((m) => m[1]);
    expect([...started, ...probed].sort()).toEqual(PHASES.map((p) => p.name).sort());
  });
});

describe('a leg', () => {
  const dir = path.join(ROOT, 'test-results', `smoke-legs-${process.pid}`);
  const rel = path.relative(ROOT, dir).replaceAll('\\', '/');
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  it('runs every command with its variable, keeps what each one wrote, and names the ones that failed', async () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'bad.cjs'), `console.log('bad says'); process.exit(3);`);
    fs.writeFileSync(path.join(dir, 'good.cjs'), `console.error('good has ' + process.env.SMOKE_LEG_TRY);`);
    const good = `SMOKE_LEG_TRY=seven node ${rel}/good.cjs`;
    const r = await runLeg([`node ${rel}/bad.cjs`, good], path.join(dir, 'logs'));
    expect(r.failed).toEqual([`node ${rel}/bad.cjs`]);
    const logs = fs.readdirSync(path.join(dir, 'logs')).sort();
    expect(logs).toHaveLength(2);
    expect(logs.map((f) => fs.readFileSync(path.join(dir, 'logs', f), 'utf8')).join()).toMatch(
      /bad says[^]*good has seven/,
    );
  });
});

/** The text of a job of ci.yml: from its name to the next job. */
const CI = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8').replaceAll('\r\n', '\n');
const JOBS = new Map(
  CI.slice(CI.indexOf('\njobs:\n'))
    .split(/\n(?= {2}[a-z]+:\n)/)
    .slice(1)
    .map((text) => [String(/^ {2}([a-z]+):/.exec(text)?.[1]), text.replace(/^ *#.*\n/gm, '')]),
);
const job = (name: string) => JOBS.get(name) ?? '';

describe('ci.yml', () => {
  it('starts every leg, and the smoke from nowhere else', () => {
    const legs = /^ {8}leg: \[(.*)\]$/m.exec(job('smoke'))?.[1]?.split(', ').map(Number);
    expect(legs).toEqual(LEGS.map((_leg, i) => i));
    expect(job('smoke')).toContain('run: node test/smoke/legs.cjs ${{ matrix.leg }}\n');
    expect(job('smoke')).toContain('fail-fast: false');
    const others = [...JOBS].filter(([name]) => name !== 'smoke').map(([, text]) => text);
    expect(others.join()).not.toMatch(/test\/smoke\/|test:smoke|test:updater/);
    expect(CI).not.toMatch(/^ *continue-on-error/m);
  });
  // The window checks T4 and T5 (app-smoke.cjs and listeners.cjs, both by run.cjs) on the new project page.
  // Without the switch the run is on the default of channel stable, both new pages (smoke-pages-of-run.test.mts holds the
  // default); the legacy pages, the way back, are run by the switch.
  it('the smoke of both new pages runs in a leg, and the smoke of both legacy pages', () => {
    expect(LEGS.flat()).toContain('node test/smoke/run.cjs');
    expect(LEGS.flat()).toContain('node test/smoke/run.cjs --pages=legacy');
  });
  // docs/answers-05-fcp.md §5.2: a slow setup of a runner does not read as a hang.
  it('the 10 minutes are on the scripts of the leg, and the job has 20', () => {
    expect(job('smoke')).toMatch(/^ {4}timeout-minutes: 20$/m);
    expect(job('smoke')).toMatch(
      /- name: App smoke test, the scripts of this leg\n {8}timeout-minutes: 10\n {8}run: node test\/smoke\/legs\.cjs/,
    );
  });
  it('a leg has what the job `static` has around its tests', () => {
    const rule = (text: string) => /^ {4}if: (.*)$/m.exec(text)?.[1];
    expect(rule(job('smoke'))).toBe(rule(job('static')));
    for (const step of [
      'uses: ./.github/actions/setup',
      'run: pnpm run build:daemon',
      'uses: actions/upload-artifact@v7',
      'node scripts/leftover-guard.cjs after',
      'vitest-worker-exit.log',
    ]) {
      expect(job('static')).toContain(step);
      expect(job('smoke')).toContain(step);
    }
  });

  // The words of the step are run as they are, with the results GitHub would put into the variables.
  const bash = ['C:\\Program Files\\Git\\bin\\bash.exe'].find((f) => fs.existsSync(f)) ?? 'bash';
  const script = (/ {8}run: \|\n([^]*)$/.exec(job('checks'))?.[1] ?? '').replace(/^ {10}/gm, '');
  const gate = (over: Record<string, string>) =>
    spawnSync(bash, ['-e', '-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        CHANGES: 'success',
        CODE: 'true',
        DAEMON: 'true',
        STATIC: 'success',
        SMOKE: 'success',
        SCENARIOS: 'success',
        TRANSCRIPTS: 'success',
        ...over,
      },
    }).status;
  it('the gate `checks` waits for the smoke and knows its result', () => {
    expect(job('checks')).toMatch(/needs: \[[^\]]*\bsmoke\b[^\]]*\]/);
    expect(job('checks')).toContain('SMOKE: ${{ needs.smoke.result }}');
    expect(job('checks')).toContain('if: ${{ always() }}');
  });
  it('the gate is green only for a green smoke, or for one skipped by documents only', () => {
    expect(gate({})).toBe(0);
    expect(gate({ SMOKE: 'failure' })).toBe(1);
    expect(gate({ SMOKE: 'cancelled' })).toBe(1);
    expect(gate({ SMOKE: '' })).toBe(1);
    expect(gate({ SMOKE: 'skipped' })).toBe(1);
    expect(gate({ SMOKE: 'skipped', CHANGES: 'failure', CODE: '' })).toBe(1);
    const documents = {
      CODE: 'false',
      DAEMON: 'false',
      STATIC: 'skipped',
      SCENARIOS: 'skipped',
      TRANSCRIPTS: 'skipped',
    };
    expect(gate({ ...documents, SMOKE: 'skipped' })).toBe(0);
    expect(gate({ ...documents, SMOKE: 'failure' })).toBe(1);
    expect(gate({ ...documents, SMOKE: 'cancelled' })).toBe(1);
  });
});
