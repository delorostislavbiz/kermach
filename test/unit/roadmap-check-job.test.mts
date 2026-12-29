// "Repeat" of the check of a job on credits has passed: the job is kept as passed on this computer first, and then its file
// says so. The card takes over only a job that is kept, so a file written alone would leave the card waiting.
import { createRequire } from 'node:module';
import { expect, it } from 'vite-plus/test';

const { passer } = createRequire(import.meta.url)('../../plugins/roadmap/check-job.js');

/** The failed job c1 of the card t1, and what was done with it, in order. */
function failed(lost = '') {
  const did: string[] = [];
  const passed = passer({
    jobs: () => ({ t1: { id: 'c1', file: 'c1.md', head: { status: 'не прошло' } } }),
    runs: () => ({}),
    seen: () => false,
    ran: (id: string) => (did.push(`kept ${id}`), lost),
    patchHead: (file: string, ch: { status: string }) => void did.push(`${file}: ${ch.status}`),
  });
  return { did, passed: () => passed('t1', 'c1', 'node -v') };
}

it('the job is kept as passed before its file says so', () => {
  const { did, passed } = failed();
  expect(passed()).toBe(true);
  expect(did).toEqual(['kept c1', 'c1.md: прошло']);
});

it('a job that could not be kept stays failed, and the reason is given', () => {
  const { did, passed } = failed('the disk is full');
  expect(passed).toThrow('the disk is full');
  expect(did).toEqual(['kept c1']);
});
