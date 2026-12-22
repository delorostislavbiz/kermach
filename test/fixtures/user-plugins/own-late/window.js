// Off at the start: none of this runs until the person turns the plugin on. It asks for 25 lines; a plugin holds 20.
kermachPlugin((host) => {
  host.log('setup ran');
  for (let i = 1; i <= 25; i++) host.show('right', `line-${i}`, `line ${i}`);
  host.call('ping', 1).then((answer) => host.log(`answer ${JSON.stringify(answer)}`));
});
