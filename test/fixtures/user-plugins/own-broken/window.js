// Its setup throws after a line is asked for: the plugin is not on, and its later messages do nothing.
kermachPlugin((host) => {
  setTimeout(() => host.show('bottom', 'after', 'after the failure'), 50);
  throw new Error('broken on purpose');
});
