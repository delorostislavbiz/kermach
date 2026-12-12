// The "Program translation" module (t184): only dictionaries; the languages are in the lang field of plugin.json: a code maps to { file, name }.
// A new language is a dictionary file and a line in plugin.json, with no code edit. The language is chosen in "Settings", the "Program language" row.
// The module has no window; the file is needed because plugins.js skips a plugin without window.js (t258, design.md item 2).
