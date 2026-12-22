# User plugins of the live probe

Plugins of a user folder for `test/smoke/user-plugin.cjs` (docs/renderer-inventory.md H1, H2). The probe copies them into the
`plugins\` folder of its own data dir; `__PORT__` becomes the port of its page server on 127.0.0.1.

- `own-probe`: lines and a button in the three places, a call, an event, and what the Worker lets it reach.
- `own-late`: off at the start, turned on, off and on again in the settings; it asks for more lines than a plugin may hold.
  It has a main part too, without the leave of the person (`pluginMain`).
- `own-broken`: throws in its setup.
- `own-silent`: never calls `kermachPlugin`.
