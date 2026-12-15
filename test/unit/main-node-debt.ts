// The modules of main/ that still import `fs` or `child_process` themselves (rule 1 of docs/main-architecture.md §3:
// application code goes through ports). Item 22 of Migration 04 widened test/unit/main-layers.test.mts from `electron`
// to these two; this is what it found on 15.12.2026, minus main/notify.ts, which was ported in item 22 (its file check is
// adapters/node/files.ts, its PowerShell is Processes'). Each name carries the reason. The list only SHRINKS: a module
// that is ported leaves it (the test fails on a name that no longer imports), and no new name is added: a new module
// takes a port. main/processes.ts and main/adapters/ are not listed: they are the edge itself.
export const NODE_DEBT: Record<string, { fs?: string; child_process?: string }> = {
  'agent-limits/command-code.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/copilot.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/cursor.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/droid.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/gemini.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/index.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'agent-limits/kimi.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'agent-limits/opencode.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agent-limits/zcode.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'agents.ts': {
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'api-key.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'app-scheme.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'app.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'claude-images.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'claude-limits.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'cmd-shim.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'codex-limits.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'daemon-wire.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'dashboard-window.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'diag-cpu.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'dir-alive.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'exec-worker.ts': {
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'find-program.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'hang-watch-first.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'hang-watch.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'i18n.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'layout.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'legacy-storage.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'main.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'new-project.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'paste-files.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'paths.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'plugin-bridge.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'plugins.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'proc-table.ts': {
    child_process:
      'the process table itself: runs powershell or ps for the snapshot; moves behind Processes when the table does (the step after 05)',
  },
  'project-files.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'project-window.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'projects-window.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'projects.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'settings.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'single-instance.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'stop-fallback.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'tab-look.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'tabs.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'telegram.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'terminals/agent-task.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'terminals/codex-install.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'terminals/conversations.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'terminals/launch-live.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'terminals/mcp-files.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
  },
  'terminals/service.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'toast-reg.ts': {
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'tray.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'update.ts': {
    fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)',
    child_process: 'starts programs with node:child_process itself, not through Processes yet (the step after 05)',
  },
  'win-icon.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'window-state.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
  'worktree.ts': { fs: 'reads or writes its files with node:fs itself; no file port yet (the step after 05)' },
};
