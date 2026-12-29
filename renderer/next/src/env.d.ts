// Vite bundles CSS imports.
declare module '*.css';
/** The text of a file, as Vite gives it: the workbench runs the code of a plugin with it (project/bottom.cases.ts). */
declare module '*?raw' {
  const text: string;
  export default text;
}
