// A style sheet as its parser sees it, to compare the sheets of the new pages with the <style> of the legacy ones.

/** No comments, no layout, one way to write a string, a number, a list. */
export const plainCss = (css: string): string =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replaceAll("'", '"')
    .replace(/\s+/g, ' ')
    .replace(/ ?([{}:;,>()]) ?/g, '$1')
    .replace(/(^|[^\d.])\.(\d)/g, '$10.$2')
    .replace(/([.][0-9]*[1-9])0+(?![0-9])/g, '$1')
    .replace(/;}/g, '}')
    .replace(/#[\da-f]+\b/gi, (c) => c.toLowerCase())
    .trim();
/** The rules of a sheet without nested ones, in order. */
export const rulesOf = (css: string): string[] => plainCss(css).split('}').filter(Boolean);
export const styleOf = (html: string): string => /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
