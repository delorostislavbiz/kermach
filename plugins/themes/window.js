// @ts-check
// The "Themes" plugin (t185). The plugin has no window code of its own: the schemes are in themes.json next to it, read by the main process (main\settings.js look()),
// renderer\theme.js paints the window, and a scheme is chosen in "Settings" by the "Theme" list item (renderer\dialogs.js themeList, t723); the plugin has no switch of its own.
// The file is needed because the app skips a plugin.json without window code (main\plugins.js).
