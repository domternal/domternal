/**
 * Keep the large editor dependencies cacheable across demo changes.
 * Leave optional extensions in the routes that use them.
 * @param {string} id
 * @returns {string | undefined}
 */
export function demoChunks(id) {
  if (id.includes('/packages/core/')) return 'editor';
  if (id.includes('/packages/extension-paste-cleanup/')) return 'paste-cleanup';
  if (id.includes('/node_modules/prosemirror-')) return 'prosemirror';
  if (id.includes('/node_modules/katex/')) return 'katex';
  if (/\/node_modules\/(highlight\.js|lowlight)\//.test(id)) return 'syntax';
  if (id.includes('/node_modules/parse5/')) return 'html';
}
