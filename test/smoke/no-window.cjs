// What a probe says when the projects window did not open: pages-list.cjs and pages-menu.cjs. It only prints.
'use strict';
const fs = require('fs');
const path = require('path');

/**
 * Wraps the call that opens the window, to keep what it answered last. Call `say` only after the check has failed.
 * @returns {{ ask: (call: () => Promise<any>) => () => Promise<any>, say: (windows: any[], page: string) => string }}
 */
function opening() {
  const from = Date.now();
  let answer = 'never called';
  return {
    ask: (call) => () => {
      answer = 'called, no answer';
      return call().then(
        (v) => {
          answer = `answered ${v}`;
          return v;
        },
        (e) => {
          answer = `failed: ${e && e.message}`;
          throw e;
        },
      );
    },
    say: (windows, page) => {
      const seen = windows.map(
        (w) => `${w.webContents.getURL()}${w.webContents.isLoading() ? ' (still loading)' : ''}`,
      );
      let log;
      try {
        log = fs
          .readFileSync(path.join(String(process.env.KERMACH_DATA), 'logs', 'main.log'), 'utf8')
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(-15)
          .join('\n');
      } catch (e) {
        log = `not read: ${e.code}`;
      }
      return (
        `projects.window(): ${answer}; waited ${Date.now() - from} ms; wanted ${page}; ` +
        `windows: ${seen.join(', ') || 'none'}\nthe end of main.log:\n${log}`
      );
    },
  };
}

module.exports = { opening };
