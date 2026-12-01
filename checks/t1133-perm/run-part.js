async function run() {
  let pw = null;
  await waitFor(() => (pw = byTitle('Kermach — Проекты')[0]), 15000);
  if (!ok(!!pw, 'окно «Проекты» открылось')) return;
  await waitFor(() => js(pw, `!!document.querySelector('.row[data-id="${pA.id}"]')`));
  const w = await openProject(pw, pA);
  if (!ok(!!w, 'окно проекта открылось')) return;
  const cli = require(path.join(SRC, 'plugins', 'browser', 'cli.js'));
  const terms = require(path.join(SRC, 'main', 'terminals.js'));
  const envA = cli.envFor(pA, undefined);
  const open = async (title) => { const r = await terms.openFromPlugin(pA, { kind: 'claude', title, focus: false }, { core: true }); return r && r.session ? r.session.sid : ''; };
  const S = await open('оркестратор');
  const S2 = await open('оркестратор 2');
  ok(!!S && !!S2 && await waitFor(() => got(S) && got(S2), 10000), `вкладки-источники открыты: ${S}, ${S2}`);
  await sleep(1000);
  const runFrom = async (id, from) => {
    const r = await kermach(['roadmap', 'run', id, '--bg'], DIR, { ...envA, KERMACH_TAB_KEY: from });
    const sid = (r.out.match(/^вкладка: (\S+)/m) || [])[1] || '';
    ok(r.code === 0 && !!sid, `${id}: kermach roadmap run --bg из вкладки ${from}: ${show(r)}`);
    await waitFor(() => statusOf(id) === 'в работе', 8000);
    await sleep(1500);
    return sid;
  };
  const PERM = (id) => `[Роадмап] ${id} просит разрешение: Bash: ${PERM_CMD}; открыть вкладку — «в фоне» у «+» или «Показать» в «Роадмапе»`;

  // 1) запрос разрешения — статус «ждёт ответа», одна строка «просит разрешение» с инструментом и командой
  const A1 = await runFrom('t1', S);
  await terms.writeTab(pA.id, A1, '!perm\r');
  ok(await waitFor(() => statusOf('t1') === 'ждёт ответа', 10000), `t1 «ждёт ответа»: ${statusOf('t1')}`);
  const list = await terms.projectTabs(pA.id);
  const tab = list.tabs && list.tabs.find((x) => x.sid === A1);
  ok(!!tab && !!tab.hook && tab.hook.event === 'PermissionRequest' && tab.hook.tool === 'Bash' && tab.hook.what === PERM_CMD, `вкладка знает хук: ${JSON.stringify(tab && tab.hook)}`);
  ok(await waitFor(() => (got(S) || []).length >= 1, 10000), `во вкладке-источнике строка: ${JSON.stringify(got(S))}`);
  await sleep(5000);
  const g1 = got(S) || [];
  ok(g1.length === 1 && g1[0] === PERM('t1'), `ровно одна строка «просит разрешение»: ${JSON.stringify(g1)}`);

  // 2) обычный вопрос — как раньше: «ждёт ответа: <вопрос из карты>»
  const A2 = await runFrom('t2', S);
  edit('t2', (s) => `${s}\n## Вопрос\n1. Какой вариант брать: первый или второй?\n`);
  await terms.writeTab(pA.id, A2, 'сделай\r');
  ok(await waitFor(() => statusOf('t2') === 'ждёт ответа', 10000), `t2 «ждёт ответа»: ${statusOf('t2')}`);
  ok(await waitFor(() => (got(S) || []).length >= 2, 10000), `вторая строка пришла: ${JSON.stringify(got(S))}`);
  await sleep(4000);
  const g2 = got(S) || [];
  ok(g2.length === 2 && g2[1] === '[Роадмап] t2 ждёт ответа: Какой вариант брать: первый или второй?', `обычный вопрос — как раньше: ${JSON.stringify(g2)}`);

  // 3) источника нет — уведомление со словами «просит разрешение»
  const A3 = await runFrom('t3', S2);
  const c = await kermach(['tab', 'close', S2, '--force'], DIR, envA);
  ok(c.code === 0, `вкладка-источник ${S2} закрыта: ${show(c)}`);
  await sleep(1500);
  await terms.writeTab(pA.id, A3, '!perm\r');
  ok(await waitFor(() => statusOf('t3') === 'ждёт ответа', 10000), `t3 «ждёт ответа»: ${statusOf('t3')}`);
  ok(await waitFor(() => mine().some((l) => l.includes(`t3: вкладки-источника ${S2} нет — уведомление: «${PERM('t3')}»`)), 10000), 'журнал: уведомление «просит разрешение»');
  ok((got(S) || []).length === 2, `в живую вкладку чужое не ушло: ${(got(S) || []).length} строк`);
}
