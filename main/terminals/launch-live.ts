// The live ports of the launch spec (launch-spec.ts LaunchPorts) and the spec bound to them, for the service
// (service.ts). Each port reads its module or the environment at the moment of the call: the checks that start the app
// replace findProgram on the exports of find-program.js (test/golden/ported/t-warm-tab/win.js), and the environment
// may change between two tabs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
// The environment of the kermach browser command (the old name terminalus, t381): the channel, the project signature and the command folder in PATH go into every new terminal of the project.
import * as browserCli from '../../plugins/browser/cli.js';
import * as agents from '../agents.ts';
import { withExtra } from '../cmd-shim.ts';
import * as alive from '../dir-alive.ts';
import * as fp from '../find-program.ts';
import * as i18n from '../i18n.ts';
import { TARGETS } from '../paths.ts';
import { copyAt } from '../worktree.ts';
import { withHint, codexDirect, codexNoDaemon } from './codex-install.ts';
import { claudeHome, hasConversation, conversationsDir, codexSessionsDir } from './conversations.ts';
import { launchSpec, type LaunchPorts } from './launch-spec.ts';
import { state } from './state.ts';

export const livePorts: LaunchPorts = {
  findProgram: (name) => fp.findProgram(name),
  notFound: (names) => fp.notFound(names),
  readText: (file) => fs.readFileSync(file, 'utf8'),
  isDir: (p) => {
    try {
      return fs.statSync(p).isDirectory();
    } catch {
      return null;
    }
  },
  realpath: (p) => fs.realpathSync.native(p),
  writeAtomic: (dir, file, text) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
  },
  dirAlive: (p) => alive.ok(p),
  copyAt: (project, dir) => copyAt(project, dir),
  randomUUID: () => crypto.randomUUID(),
  env: (name) => process.env[name],
  platform: () => process.platform,
  execPath: () => process.execPath,
  homedir: () => os.homedir(),
  withHint: (kind, found) => withHint(kind, found),
  codexDirect: (found) => codexDirect(found),
  codexNoDaemon: (found, resume) => codexNoDaemon(found, resume),
  withExtra: (how, extra, prompt) => withExtra(how, extra, prompt),
  claudeHome: () => claudeHome(),
  hasConversation: (id, kind, env) => hasConversation(id, kind, env),
  conversationsDir: () => conversationsDir(),
  codexSessionsDir: (env) => codexSessionsDir(env),
  namedAgents: (projectPath) => agents.named(projectPath),
  agentNameOk: (name) => agents.agentNameOk(name),
  agentLaunch: (id) => agents.launchOf(id),
  promptFlag: (id) => agents.promptFlag(id),
  agentTitle: (id) => agents.extra(id)?.title,
  apiKeySet: () => !!require('../api-key').info().has,
  dataDir: () => (state.ctx ? state.ctx.dataDir : null),
  creditsTab: () => TARGETS.creditsTab,
  tabEnv: (p, env) => browserCli.envFor(p, env),
  t: (key, def, vars) => i18n.t(key, def, vars as any),
};

/** The launch spec over the live ports: what the service calls. */
export const { bypassOff, bypassOffText, checkExtra, launchWith, wakeOf } = launchSpec(livePorts);
