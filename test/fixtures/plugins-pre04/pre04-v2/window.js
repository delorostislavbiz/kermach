// A user plugin that asks for a plugin interface Kermach does not have (apiVersion 2). The app must skip it with a
// journal line: none of this code may run. If it does, the line below reaches the journal and the bottom bar.
kermachPlugin((host) => {
  host.log('pre04-v2: setup ran');
  host.show('bottom', 'v2', 'pre04-v2 ran');
});
