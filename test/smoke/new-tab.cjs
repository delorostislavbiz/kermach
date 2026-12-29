// The menu "New tab" for the checks: what they run in the page. Its items are in the page only while it is open, with their
// ids in `data-id`; those of the menus beside it are in the page then too, but not seen until their menu opens.
'use strict';

const HELP = `
  const until = async (f) => {
    for (let i = 0; i < 100; i++) {
      const got = f();
      if (got) return got;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  };
  const menu = () => document.querySelector('#adds .dlg-menu');
  const item = (id) => document.querySelector('#adds [data-id="' + id + '"]');
  const open = async () => {
    if (!menu()) document.getElementById('newTab').click();
    return until(menu);
  };
`;

/** Chooses the item, from the menu beside it when it stands there; false when there is no such item. @param {string} id */
const choose = (id) => `(async () => { ${HELP}
  await open();
  const it = await until(() => item(${JSON.stringify(id)}));
  if (!it) return false;
  const side = it.closest('.dlg-menu-side');
  if (side) {
    side.parentElement.querySelector(':scope > .item').click();
    if (!(await until(() => side.hasAttribute('data-open')))) return false;
  }
  it.click();
  return true;
})()`;

/** Opens the menu, reads it and closes it with its button: the ids and names of its items in their order, `in` the menu beside which item. */
const items = `(async () => { ${HELP}
  await open();
  const got = [...document.querySelectorAll('#adds [data-id]')].map((el) => {
    const side = el.closest('.dlg-menu-side');
    const name = el.querySelector('.words > span') || el;
    return { id: el.dataset.id, name: name.textContent, in: side ? side.parentElement.querySelector(':scope > .item').dataset.id : '' };
  });
  document.getElementById('newTab').click();
  await until(() => !menu());
  return got;
})()`;

/** Whether the page is ready and has the item "Browser": its button over the terminals is there with it. The menu stays closed. */
const ready = `document.documentElement.hasAttribute('data-ready') && document.getElementById('tbBrowser')?.hidden === false`;

module.exports = { choose, items, ready };
