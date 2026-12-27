// A menu opened at an edge of the smallest page stands inside it, whole, in the new looks and with the longest words, the
// German ones. The page of the menu counts its place from its size (renderer/next/src/shared/menu.ts); the styles may move or
// stretch it after that, so what is held here is where it really stands. The last step of windows-open.cjs: it leaves the pages
// small and in German.
'use strict';
const fs = require('fs');
const path = require('path');

/** The page of a window of 1366x768 at a scale of 125 %: the smallest one the design is made for. */
const PAGE = { width: 1093, height: 614 };
const LOOKS = ['kermach', 'termius'];
/** Where the right button is pressed. */
const PLACES = {
  'the right edge': [PAGE.width - 5, 200],
  'the bottom edge': [300, PAGE.height - 5],
  'the corner': [PAGE.width - 5, PAGE.height - 5],
};
const words = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', 'plugins', 'translate', 'de.json'), 'utf8').replace(/^\uFEFF/, ''),
);
/** The menu keeps off the edge, and off the frame in the colour of the project: this far from the pointer at most. */
const NEAR = 8;
const TRIES = 30;

/** In the page: the box of the menu with all that is in it, and the words of one of its items. */
const read = (id) => {
  const menu = document.querySelector('.dlg-menu');
  if (!menu) return null;
  const all = [menu, ...menu.querySelectorAll('*')].map((x) => x.getBoundingClientRect());
  const item = menu.querySelector(`.item[data-id="${id}"]`);
  return {
    left: Math.min(...all.map((r) => r.left)),
    top: Math.min(...all.map((r) => r.top)),
    right: Math.max(...all.map((r) => r.right)),
    bottom: Math.max(...all.map((r) => r.bottom)),
    page: [innerWidth, innerHeight],
    text: item ? item.textContent : '',
  };
};

/**
 * @param {{ check: Function, until: Function, wear: (ui: string) => Promise<void>, set: (settings: object) => Promise<unknown>,
 *   menus: { name: string, wc: any, of: string, id: string, word: string }[] }} o `of`: what the right button is pressed on;
 *   `id` and `word`: an item of the menu and the key of its words
 */
module.exports = async ({ check, until, wear, set, menus }) => {
  await set({ lang: 'de' });
  for (const ui of LOOKS) {
    await wear(ui);
    for (const { name, wc, of, id, word } of menus) {
      const js = (code) => wc.executeJavaScript(code);
      await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        ...PAGE,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const ready = `document.documentElement.lang === 'de' && innerWidth === ${PAGE.width} && innerHeight === ${PAGE.height}
        && !!document.querySelector(${JSON.stringify(of)})`;
      check(`${name}, ${ui}: the page is small and in German`, !!(await until(() => js(ready), TRIES)));
      for (const [place, [x, y]] of Object.entries(PLACES)) {
        const where = `${name}, ${ui}, at ${place}`;
        await js(`document.querySelector(${JSON.stringify(of)})?.dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: ${x}, clientY: ${y} })); true`);
        const got = await until(() => js(`(${String(read)})(${JSON.stringify(id)})`), TRIES);
        check(`${where}: it opens`, !!got);
        if (!got) continue;
        const { left, top, right, bottom, page, text } = got;
        const box = `${[left, top, right, bottom].map((n) => Math.round(n * 10) / 10).join(', ')} on a page of ${page.join('x')}`;
        check(`${where}: its words are German`, !!text && text === words[word], `"${text}"`);
        check(
          `${where}: it is whole inside the page`,
          left >= 0 && top >= 0 && right <= page[0] && bottom <= page[1],
          box,
        );
        check(
          `${where}: it is at the pointer`,
          left <= x + NEAR && right >= x - NEAR && top <= y + NEAR && bottom >= y - NEAR,
          box,
        );
        await js(
          `document.querySelector('.dlg-menu-back')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`,
        );
        check(`${where}: it closes`, !!(await until(() => js(`!document.querySelector('.dlg-menu')`), TRIES)));
      }
    }
  }
};
