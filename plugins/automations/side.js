// @ts-check
// The "Automations" plugin (t252), part of the project window: a row "Automations · N ●" at the bottom of the left panel (host.side); a click opens the
// automations window filtered to this project. The count and the dot come from the main process (plugins\automations\app.js, the core part's auto:summary)
// through host.call; the event host.on('changed') means a run finished or an automation was created or deleted.
// The dot means there is a run nobody has opened yet. A project with no automations still gets the row: the first one is created from it.

/** @param {any} host */
function autoSetup(host) {
  if (!host.side || typeof host.call !== 'function') { host.log('нет места host.side или моста auto — строка не показана'); return () => {}; }
  const ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const row = document.createElement('div');
  row.id = 'plugin-automations';
  row.style.cssText = 'margin:6px 6px 0;height:34px;display:flex;align-items:center;gap:8px;padding:0 10px;color:var(--muted);font-size:12px;'
    + 'border-top:1px solid rgba(var(--muted-rgb),.14);cursor:default;flex-shrink:0';
  row.onmouseenter = () => { row.style.background = 'var(--hover)'; row.style.color = 'var(--text)'; };
  row.onmouseleave = () => { row.style.background = ''; row.style.color = 'var(--muted)'; };
  row.onclick = () => host.call('auto:open', { project: host.project.path });
  // Placed by folder name alphabetically, as at load time (t1845, t1895): before the first plugin row whose folder comes later; when re-enabled it returns to the same place, not to the end.
  const next = [...host.side.children].find((e) => e.id.startsWith('plugin-') && e.id > row.id);
  host.side.insertBefore(row, next || null);
  host.side.hidden = false;
  let stopped = false;
  /** @type {any} */
  let last = { n: 0, unseen: false };
  const draw = () => {
    row.innerHTML = `${ICON}<span></span>${last.unseen ? '<span class="dot" style="width:6px;height:6px;border-radius:3px;background:var(--accent);margin-left:auto"></span>' : ''}`;
    /** @type {HTMLElement} */ (row.children[1]).textContent = `${I18n.t('auto.name', 'Автоматизации')} · ${last.n}`;
    row.title = last.foreign ? I18n.t('auto.sideForeign', 'В папке проекта есть автоматизации, которые на этом компьютере выключены') : I18n.t('auto.sideTitle', 'Автоматизации проекта: задания для агента по расписанию');
  };
  const refresh = () => host.call('auto:summary', host.project.path || '').then((/** @type {any} */ s) => { if (stopped || !s || s.error) return; last = s; draw(); },
    (/** @type {any} */ e) => host.log(`сводка не получена: ${e && e.message}`));
  draw();
  refresh();
  const offChanged = host.on('changed', () => refresh());
  const offLang = I18n.onChange(draw);
  return () => { stopped = true; if (offChanged) offChanged(); if (offLang) offLang(); row.remove(); };
}
// @ts-ignore — kermachPlugin sets the project window (renderer\project-page.js)
if (typeof kermachPlugin === 'function') kermachPlugin(autoSetup);
