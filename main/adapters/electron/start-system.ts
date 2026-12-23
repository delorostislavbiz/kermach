// The Electron edge of the record of a window that hangs before its first picture (main/start-report.ts, D-063). Loaded
// only when such a record is due.
import { app, session } from 'electron';
import type { System } from '../../start-report.ts';

export const system: System = {
  processes: () => app.getAppMetrics().map((m) => ({ type: m.type, name: m.serviceName || m.name || '', pid: m.pid })),
  // The cookies live in the network process, and reading them sends nothing: an answer says that the process answers.
  network: () => session.defaultSession.cookies.get({ name: 'kermach-start-watch' }),
};
