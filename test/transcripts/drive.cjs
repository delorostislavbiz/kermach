// kermach-transcript: the helpers a session step drives the pages with (docs/main-design.md §7.3). A step clicks the
// page's own elements by `executeJavaScript` and polls the DOM, as test/golden/ported/t-warm-tab/win.js does, so the
// calls recorded are the ones the real UI makes. Keys go to the page by `sendInputEvent`: never the system's keyboard
// and never the clipboard (`webContents.paste` would read the real one).
'use strict';

/** The element with this testid of a new page (renderer/next/src/shared/testids.ts). @param {string} id */
const byId = (id) => `[data-testid="${id}"]`;
/**
 * The testids of the shared menu and dialogs of the new pages that the helpers below use (docs/renderer-design.md §7.1).
 * `root` is the dialog with its backdrop: no such element means that no dialog is open.
 */
const SHARED_IDS = {
  item: 'menu.item',
  root: 'dialog.root',
  field: 'dialog.field',
  ok: 'dialog.ok',
  cancel: 'dialog.cancel',
};
/** The testids of the new projects page that the helpers below use (the twins of settings and projects-window). */
const PROJECTS_IDS = {
  row: 'projects.row',
  side: 'projects.side',
  sideItem: 'projects.side-item',
  sideOpen: 'projects.side-open',
  newName: 'projects.new-name',
  newFolder: 'projects.new-folder',
  newGit: 'projects.new-git',
};
/**
 * The testids of the new project page that the helpers below and the twins of S7 use (project-three-tabs, agents,
 * crooked-ipc; `settings` is for plugins, S8). No component renders them until the requests of S7 that test/unit/renderer-testids.test.mts AWAITING names.
 */
const PROJECT_IDS = {
  newTab: 'project.new-tab',
  close: 'project.close',
  settings: 'project.settings',
  row: 'project.row',
  tabClose: 'project.tab-close',
  pane: 'project.pane',
  plus: 'project.plus',
  plusClaude: 'project.plus.claude',
  plusCodex: 'project.plus.codex',
  plusShell: 'project.plus.shell',
};

/** @param {{ BrowserWindow: any, winName: (wc: any) => string, output: Map<string, string>, dialogAnswers: any[], settle: Function, sleep: (ms: number) => Promise<void>, diag: (m: string) => void, nextRecord: (pred: (r: any) => boolean) => Promise<any>, inFlight: (win: string, ch: string) => number, threadsIdleFor: () => number }} o */
function helpers(o) {
  const { BrowserWindow, winName, output, sleep } = o;
  const all = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
  /** @param {() => any} fn @param {number} ms @param {string} what */
  const waitFor = async (fn, ms, what) => {
    const t0 = Date.now();
    for (;;) {
      let v;
      try {
        v = await fn();
      } catch {
        v = undefined;
      }
      if (v) return v;
      if (Date.now() - t0 > ms) throw new Error(`waited ${ms} ms for ${what}`);
      await sleep(150);
    }
  };
  const js = (w, code) => w.webContents.executeJavaScript(code);
  /** A right click on the page's element `sel`; it must be there. */
  const rightClick = async (w, sel) => {
    const ok = await js(
      w,
      `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); return true; })()`,
    );
    if (!ok) throw new Error(`no element ${sel}`);
  };
  const there = (sel) => `!!document.querySelector(${JSON.stringify(sel)})`;
  const gone = (sel) => `!document.querySelector(${JSON.stringify(sel)})`;
  const h = {
    sleep,
    settle: o.settle,
    diag: o.diag,
    waitFor,
    js,
    /** A loaded window whose name (§7.4) matches. @param {RegExp} re */
    win: (re, ms = 30000) =>
      waitFor(
        () =>
          all().find((w) => re.test(winName(w.webContents)) && !w.webContents.isLoading() && w.webContents.getURL()),
        ms,
        `a window ${re}`,
      ),
    windows: () => all().map((w) => winName(w.webContents)),
    /** Until the page's expression is true. */
    until: (w, code, ms = 20000) => waitFor(() => js(w, code), ms, code),
    /** A click on the page's own element; it must be there. */
    click: async (w, sel) => {
      const ok = await js(
        w,
        `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`,
      );
      if (!ok) throw new Error(`no element ${sel}`);
    },
    /** The context menu of a tab and one of its items (as t-warm-tab/win.js menuPick). */
    tabMenu: async (w, sid, id) => {
      await js(
        w,
        `(() => { const el = document.querySelector('#tabs .tab[data-sid="${sid}"]'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5 })); })()`,
      );
      await h.until(w, `!!document.querySelector('.dlg-menu .item[data-id="${id}"]')`, 5000);
      await h.click(w, `.dlg-menu .item[data-id="${id}"]`);
    },
    /** A right click on the page's element `sel`, then the item `id` of the menu it opens (dialogs.js menu). */
    menuOf: async (w, sel, id) => {
      await rightClick(w, sel);
      await h.until(w, `!!document.querySelector('.dlg-menu .item[data-id="${id}"]')`, 5000);
      await h.click(w, `.dlg-menu .item[data-id="${id}"]`);
    },
    /** The open dialog's text field (dialogs.js rename) gets `value`, then its "Done". */
    fillDialog: async (w, value) => {
      await h.until(w, "!!document.querySelector('.dlg-back .field')", 5000);
      await js(
        w,
        `(() => { const f = document.querySelector('.dlg-back .field'); f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.dlg-back .btns .ok').click(); })()`,
      );
      await h.until(w, "!document.querySelector('.dlg-back')", 5000);
    },
    /** The open dialog's button `sel` (`.yes` of dialogs.js confirm, `.cancel`), and the dialog is gone. */
    dialogButton: async (w, sel) => {
      await h.until(w, `!!document.querySelector('.dlg-back .btns ${sel}')`, 10000);
      await h.click(w, `.dlg-back .btns ${sel}`);
      await h.until(w, "!document.querySelector('.dlg-back')", 10000);
    },
    /** The tabs of the strip, in their order. */
    sids: (w) => js(w, `[...document.querySelectorAll('#tabs .tab[data-sid]')].map((e) => e.dataset.sid)`),
    /** Drags a tab by the mouse events the page listens to: from tab `sid` to the left half of tab `before`. */
    drag: (w, sid, before) =>
      js(
        w,
        `(async () => {
          // The strip on top (#tabs) or the list on the left (#list), whichever the theme shows.
          const q = (s) => [...document.querySelectorAll('#tabs > [data-sid="' + s + '"], #list > [data-sid="' + s + '"]')].find((e) => e.offsetParent && e.getBoundingClientRect().width > 0);
          const ea = q(${JSON.stringify(sid)});
          const eb = q(${JSON.stringify(before)});
          if (!ea || !eb) return false;
          const a = ea.getBoundingClientRect();
          const b = eb.getBoundingClientRect();
          const across = ea.parentElement.id === 'tabs';
          const from = [a.left + 10, a.top + a.height / 2];
          const to = across ? [b.left + 3, b.top + b.height / 2] : [b.left + 10, b.top + 3];
          const at = (type, x, y, buttons) => document.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }));
          ea.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: from[0], clientY: from[1], button: 0, buttons: 1 }));
          for (let i = 1; i <= 5; i++) { at('mousemove', from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5, 1); await new Promise((r) => setTimeout(r, 30)); }
          at('mouseup', to[0], to[1], 0);
          return true;
        })()`,
      ),
    /** Types into the focused terminal of the window, key by key. */
    type: async (w, s) => {
      const wc = w.webContents;
      for (const ch of s) {
        if (ch === '\r') {
          wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
          wc.sendInputEvent({ type: 'char', keyCode: '\r' });
          wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
        } else wc.sendInputEvent({ type: 'char', keyCode: ch });
        await sleep(15);
      }
    },
    /** The joined output of a terminal as the daemon sent it. */
    output: (sid) => output.get(sid) || '',
    /** Until the output of a terminal holds `marker` at least `count` times. */
    waitOutput: (sid, marker, count = 2, ms = 20000) =>
      waitFor(() => (output.get(sid) || '').split(marker).length - 1 >= count, ms, `${count} × ${marker} in ${sid}`),
    /** The answer of the next dialog main opens (§7.2 "dialog.* answer from the session's script"). */
    answerDialog: (a) => o.dialogAnswers.push(a),
    /**
     * Until no invoke of channel `ch` from window `win` waits for its answer in main: what a page asked has been
     * answered. Waits on the calls, not on the clock.
     */
    callsDone: (win, ch, ms = 10000) =>
      waitFor(() => o.inFlight(win, ch) === 0, ms, `the calls of ${ch} from ${win} answered`),
    /**
     * Until the threads of main have had no program (git, schtasks) at work for half a second: one command of git often
     * follows another at once.
     */
    threadsIdle: (ms = 30000) => waitFor(() => o.threadsIdleFor() >= 500, ms, 'the programs of the threads ended'),
    /**
     * The first record written from now on that `pred` accepts (a raw record of record.cjs: `{ k: 'daemon', conn,
     * dir, msg }`, `{ k: 'ipc', win, ch, … }`), at most `ms`.
     */
    nextRecord: (pred, ms, what) => {
      let t;
      return Promise.race([
        o.nextRecord(pred),
        new Promise((_, reject) => {
          t = setTimeout(() => reject(new Error(`waited ${ms} ms for ${what}`)), ms);
        }),
      ]).finally(() => clearTimeout(t));
    },
    /**
     * Until every call named in `names` from window `win`, written from now on, has its answer (or its error) in the
     * records: the step waits on the calls by name, not on the quiet (#284). The name of a call is its channel, or for
     * `plugin:call` the plugin's own channel (`history:waits`). An invoke is written with its answer (record.cjs), so
     * this begins before the page can ask: at the start of the step's run.
     * @param {string} win @param {readonly string[]} names
     */
    answered: (win, names, ms = 30000) => {
      const left = new Set(names);
      const nameOf = (r) => (r.ch === 'plugin:call' && Array.isArray(r.args) ? String(r.args[1]) : r.ch);
      return h.nextRecord(
        (r) => {
          if (r.k === 'ipc' && r.win === win && r.kind === 'invoke') left.delete(nameOf(r));
          return left.size === 0;
        },
        ms,
        `the answers of ${names.join(', ')} in ${win}`,
      );
    },
    /**
     * The same for a window on its new page: the elements by testid (the twins of test/transcripts/next/). `more` narrows
     * the element by its own attribute, as `[data-id="<id>"]` (docs/renderer-design.md §7.1).
     */
    next: {
      /** @param {string} id the testid @param {string} [more] */
      sel: (id, more = '') => byId(id) + more,
      click: (w, id, more = '') => h.click(w, byId(id) + more),
      /** Until the element is there. */
      wait: (w, id, more = '', ms = 10000) => h.until(w, there(byId(id) + more), ms),
      /** Until no such element is there. */
      gone: (w, id, more = '', ms = 10000) => h.until(w, gone(byId(id) + more), ms),
      /** A right click on an element, then the item `item` of the menu it opens. */
      menuOf: async (w, id, more, item) => {
        await rightClick(w, byId(id) + more);
        await h.next.pick(w, item);
      },
      /** The open dialog's text field gets `value`, then its "Done". */
      fillDialog: async (w, value) => {
        const root = byId(SHARED_IDS.root);
        const field = `${root} ${byId(SHARED_IDS.field)}`;
        await h.until(w, there(field), 5000);
        await js(
          w,
          `(() => { const f = document.querySelector(${JSON.stringify(field)}); f.value = ${JSON.stringify(value)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`,
        );
        // Its own call: the page has taken the text into its model and drawn before the click.
        await h.click(w, `${root} ${byId(SHARED_IDS.ok)}`);
        await h.until(w, gone(root), 5000);
      },
      /** The open dialog's button, `ok` or `cancel`, and the dialog is gone. */
      dialogButton: async (w, which) => {
        const root = byId(SHARED_IDS.root);
        const sel = `${root} ${byId(SHARED_IDS[which])}`;
        await h.until(w, there(sel), 10000);
        await h.click(w, sel);
        await h.until(w, gone(root), 10000);
      },
      /** The next item of a menu that is open already or opens now: the groups of "Move to group". */
      pick: async (w, item) => {
        const sel = `${byId(SHARED_IDS.item)}[data-id="${item}"]`;
        await h.until(w, there(sel), 5000);
        await h.click(w, sel);
      },
      /** The id of the first project whose row or tile has `text` in it (the folder's name, a word of the project's); '' is none. */
      projectId: (w, text) =>
        js(
          w,
          `(() => { const e = [...document.querySelectorAll(${JSON.stringify(byId(PROJECTS_IDS.row))})].find((x) => x.textContent.includes(${JSON.stringify(text)})); return e ? e.dataset.id : ''; })()`,
        ),
      /** The groups of the left column, in its order: [gid, name]. */
      groups: (w) =>
        js(
          w,
          `[...document.querySelectorAll(${JSON.stringify(`${byId(PROJECTS_IDS.sideItem)}[data-gid]`)})].map((e) => [e.dataset.gid, e.querySelector('.nm').textContent])`,
        ),
      /** The left column is open: in a narrow window its button opens it. */
      column: async (w) => {
        const open = `document.querySelector(${JSON.stringify(byId(PROJECTS_IDS.side))}).getBoundingClientRect().width > 0`;
        if (!(await js(w, open))) await h.click(w, byId(PROJECTS_IDS.sideOpen));
        await h.until(w, open, 5000);
      },
      /** The open dialog "New project" gets the name, the folder and "no history", then its "Create"; it is gone after that. */
      fillNewProject: async (w, { name, dir }) => {
        const root = byId(SHARED_IDS.root);
        const box = (id) => `${root} ${byId(id)}`;
        await h.until(w, there(box(PROJECTS_IDS.newName)), 5000);
        await js(
          w,
          `(() => { const put = (sel, v) => { const f = document.querySelector(sel); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); }; put(${JSON.stringify(box(PROJECTS_IDS.newName))}, ${JSON.stringify(name)}); put(${JSON.stringify(box(PROJECTS_IDS.newFolder))}, ${JSON.stringify(dir)}); const g = document.querySelector(${JSON.stringify(box(PROJECTS_IDS.newGit))}); if (g.checked) g.click(); })()`,
        );
        // Its own call, as in fillDialog: the page has taken the values into its model before the click.
        await h.click(w, box(SHARED_IDS.ok));
        await h.until(w, gone(root), 15000);
      },
      /** Drags the group `gid` onto the group `onto` in the left column, by the mouse events the page listens to. */
      dragGroup: (w, gid, onto) =>
        js(
          w,
          `(async () => {
            const q = (g) => document.querySelector(${JSON.stringify(byId(PROJECTS_IDS.sideItem))} + '[data-gid="' + g + '"]');
            const a = q(${JSON.stringify(gid)}).getBoundingClientRect();
            const b = q(${JSON.stringify(onto)}).getBoundingClientRect();
            const from = [a.left + 20, a.top + a.height / 2];
            const to = [b.left + 20, b.top + b.height / 2];
            const at = (el, type, [x, y], buttons) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }));
            at(q(${JSON.stringify(gid)}), 'mousedown', from, 1);
            for (let i = 1; i <= 6; i++) { at(document, 'mousemove', [from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6], 1); await new Promise((r) => setTimeout(r, 30)); }
            at(document, 'mouseup', to, 0);
          })()`,
        ),
      /** The tabs that are not in the background, in the order of the list on the left (as `sids` on the legacy page). */
      sids: (w) =>
        js(
          w,
          `[...document.querySelectorAll(${JSON.stringify(`${byId(PROJECT_IDS.row)}[data-sid]`)})].map((e) => e.dataset.sid)`,
        ),
      /** The context menu of a tab and one of its items (as `tabMenu` on the legacy page). */
      tabMenu: (w, sid, item) => h.next.menuOf(w, PROJECT_IDS.row, `[data-sid="${sid}"]`, item),
      /**
       * Drags a tab by the mouse events the page listens to, from the row of `sid` to the top edge of the row of `before`
       * (as `drag` on the legacy page). A row moves inside its group.
       * False when the two are not on the screen.
       */
      drag: (w, sid, before) =>
        js(
          w,
          `(async () => {
            const row = ${JSON.stringify(byId(PROJECT_IDS.row))};
            const q = (s) => [...document.querySelectorAll(row + '[data-sid="' + s + '"]')].find((e) => e.offsetParent && e.getBoundingClientRect().width > 0);
            const ea = q(${JSON.stringify(sid)});
            const eb = q(${JSON.stringify(before)});
            if (!ea || !eb) return false;
            const a = ea.getBoundingClientRect();
            const b = eb.getBoundingClientRect();
            const from = [a.left + 10, a.top + a.height / 2];
            const to = [b.left + 10, b.top + 3];
            const at = (type, x, y, buttons) => document.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }));
            ea.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: from[0], clientY: from[1], button: 0, buttons: 1 }));
            for (let i = 1; i <= 5; i++) { at('mousemove', from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5, 1); await new Promise((r) => setTimeout(r, 30)); }
            at('mouseup', to[0], to[1], 0);
            return true;
          })()`,
        ),
    },
  };
  return h;
}

module.exports = { helpers, SHARED_IDS, PROJECTS_IDS, PROJECT_IDS };
