// A user plugin written against the plugin interface of Kermach 1.1.1, before Migration 04: plugin.json has no
// apiVersion. It runs in the Web Worker of a user plugin and uses only what 1.1.1 gave it: log, call, on and show.
// The round trip: call('ping', 41) -> the main part answers { n: 42 } -> a line in the bottom bar; then the main part
// sends the event 'pong' { n: 43 } -> a second line. Frozen by sha256 (test/unit/plugins-pre04-fixture.test.mts).
kermachPlugin((host) => {
  host.log('pre04: setup ran');
  const off = host.on('pong', (payload) => {
    host.log(`pre04: event ${JSON.stringify(payload)}`);
    host.show('bottom', 'event', `pre04 event ${payload && payload.n}`);
  });
  host.call('ping', 41).then((answer) => {
    host.log(`pre04: answer ${JSON.stringify(answer)}`);
    host.show('bottom', 'answer', `pre04 answer ${answer && answer.n}`);
  });
  return () => off();
});
