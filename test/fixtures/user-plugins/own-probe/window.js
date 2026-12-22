// A user plugin that uses its host, and then tries what it must not reach. What it finds goes to the journal as one line.
kermachPlugin((host) => {
  const HTML = '<b id="own-html">bold</b><img src="x" onerror="document.title=1">';
  host.show('bottom', 'text-bottom', `bottom ${HTML}`);
  host.show('right', 'text-right', `right ${HTML}`);
  host.show('side', 'text-side', `side ${HTML}`);
  host.show('bottom', 'gone', 'a line that goes');
  host.show('bottom', 'gone', '');
  // A key is one line of the plugin in all three places: the second call moves it.
  host.show('bottom', 'moved', 'moved, still below');
  host.show('right', 'moved', 'moved to the right');
  host.show('right', 'k'.repeat(100), 'long '.repeat(200));
  host.show('panes', 'elsewhere', 'a place that is none');
  host.show('__proto__', 'elsewhere', 'a place that is none');
  let presses = 0;
  for (const place of ['bottom', 'right', 'side'])
    host.show(place, `button-${place}`, `press ${place}`, () => {
      presses += 1;
      host.show(place, `button-${place}`, `pressed ${place} ${presses}`);
    });
  host.on('pong', (payload) => host.show('bottom', 'event', `event ${payload && payload.n}`));
  host.call('ping', 41).then((answer) => host.show('bottom', 'answer', `answer ${answer && answer.n}`));
  host.onTerminals(() => {});

  const names = 'fetch XMLHttpRequest WebSocket EventSource WebTransport Worker SharedWorker importScripts caches';
  const outside = 'document kermach require process parent opener localStorage kermachPluginCore';
  const reach = {};
  for (const name of `${names} ${outside}`.split(' ')) reach[name] = typeof self[name];
  // A function taken off `self` could still stand on a prototype of it.
  for (const name of names.split(' '))
    for (let o = Object.getPrototypeOf(self); o; o = Object.getPrototypeOf(o))
      if (name in o) reach[name] = 'on a prototype';
  const attempt = (name, run) => {
    try {
      run();
      reach[name] = 'ran';
    } catch (e) {
      reach[name] = `refused: ${e.name}`;
    }
  };
  attempt('eval', () => (0, eval)('1'));
  attempt('Function', () => new Function('return 1')());
  const load = (name, url) =>
    import(url).then(
      () => void (reach[name] = 'loaded'),
      () => void (reach[name] = 'refused'),
    );
  // Messages by hand, past the host: the window must do nothing for them.
  for (const m of [
    { t: 'openTab', kind: 'shell' },
    { t: 'write', sid: 'a', data: 'x' },
    { t: 'show', place: 'main', key: 'by-hand', text: 'by hand' },
    { t: 'show', place: 'bottom', key: { a: 1 }, text: 'by hand' },
    { t: 'call', n: 900, cmd: 'ping', args: 'not a list' },
    { t: 'on', event: 5 },
    null,
    'a word',
  ])
    self.postMessage(m);
  Promise.all([
    load('import http', 'http://127.0.0.1:__PORT__/module.js'),
    load('import file', '__FILE__'),
    load('import data', 'data:text/javascript,export default 1'),
  ]).then(() => host.log(`reach ${JSON.stringify({ host: Object.keys(host), reach })}`));
  return () => host.log('stopped');
});
