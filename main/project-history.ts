// "Turn on change history" (t1171, the git design document (b), stage 7) for a project of the list: whether it can be
// turned on, and turning it on. The Projects window and the menu of a project window both ask, and the program may start
// straight in a project with --project: so the start registers this and not the Projects window.
import { part } from './ipc/adapter.ts';
import * as sender from './sender.ts';
import * as alive from './dir-alive.ts';
import * as i18n from './i18n.ts';

const serveProjects = part('projects');
const enable = (): typeof import('../plugins/git/enable.js') => require('../plugins/git/enable');

/** `data`: the shared list; `changed`: the list is to be drawn again. Called once, at the start. */
export function register(c: {
  log: (m: string) => void;
  data?: import('./projects').ProjectsData;
  changed: () => void;
}) {
  // git comes from the launch thread (exec-worker.js), and the walk of the folder runs in a thread of its own.
  let worker: ReturnType<typeof import('./exec-worker').execWorker> | null = null;
  const run = () => (worker ??= require('./exec-worker').execWorker(c.log)).run;
  const find = (id: unknown) => c.data?.projects.find((x) => x.id === String(id));
  // The item is visible while the project has no points, both without .git and with its own git (answer 1a).
  // The answer is { git } for the text of the question, or false.
  serveProjects('projects:canHistory', async (e, id) => {
    if (!sender.allowed(e, 'projects:canHistory')) return sender.refused();
    const p = find(id);
    if (!p || (await alive.state(p.path)) !== 'dir') return false;
    const s = await enable()
      .state(p.path, run())
      .catch(() => null);
    return s && !s.enabled ? { git: s.git } : false;
  });
  serveProjects('projects:enableHistory', async (e, id) => {
    if (!sender.allowed(e, 'projects:enableHistory')) return sender.refused();
    const p = find(id);
    if (!p) return { error: i18n.t('projects.err8', 'no project {id}', { id }) };
    const r = await enable().enable(p.path, { run: run(), log: c.log });
    if ('ok' in r) {
      c.changed();
      return r;
    }
    if (r.code === 'big')
      return {
        error:
          r.error === 'files'
            ? i18n.t(
                'projects.historyBig',
                'The folder is too big for history: more than {n} files. Turn on history in a subfolder with code.',
                { n: '50 000' },
              )
            : i18n.t(
                'projects.historyBytes',
                'The folder is too big for history: more than 2 GB. Turn on history in a subfolder with code.',
              ),
      };
    c.log(`история ${p.path}: не включена — ${r.error}`);
    return { error: r.error };
  });
}
