# @domternal/extension-code-block-lowlight

[![Version](https://img.shields.io/npm/v/@domternal/extension-code-block-lowlight.svg)](https://www.npmjs.com/package/@domternal/extension-code-block-lowlight)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Syntax-highlighted code blocks for the [Domternal](https://domternal.dev) editor,
powered by lowlight. `CodeBlockLowlight` adds language detection and Tab indentation
to the core `CodeBlock`, while retaining its commands, input rules, and toolbar actions.
The package also includes HTML export helpers.

[Documentation](https://domternal.dev/v1/extensions/code-block-lowlight/) · [Try syntax highlighting](https://domternal.dev/playground/?preset=full) · [Source](https://github.com/domternal/domternal/tree/main/packages/extension-code-block-lowlight/src)

## Install

Use Node.js 22 or later for tooling.

```bash
pnpm add @domternal/core @domternal/pm @domternal/extension-code-block-lowlight lowlight@^3 @domternal/theme
```

Requires `@domternal/core` and `@domternal/pm` `>=1.8.0 <2.0.0`, plus `lowlight`
`^3.0.0`. Use version 1.8.3 for all installed Domternal Free packages.
Supply a configured lowlight instance as shown below. The theme supplies
syntax colors; you can use your own highlight.js-compatible stylesheet instead.

## Quick start

Add the mount element to your page. Run the TypeScript example after the element
exists, using a bundler that supports CSS imports.

```html
<div class="dm-editor"><div id="editor"></div></div>
```

```ts
import { Editor, StarterKit } from '@domternal/core';
import { CodeBlockLowlight } from '@domternal/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import '@domternal/theme';

const lowlight = createLowlight(common);
const extensions = [
  StarterKit.configure({ codeBlock: false }),
  CodeBlockLowlight.configure({ lowlight }),
];

const editor = new Editor({
  element: document.getElementById('editor')!,
  extensions,
  content: '<pre><code class="language-javascript">const answer = 42;</code></pre>',
});
```

Disable `StarterKit`'s `codeBlock` as shown: both extensions use the `codeBlock`
node name and must not be registered together. Call `editor.destroy()` when
removing the editor.

## Commands and languages

```ts
import type { CodeBlockLowlightStorage } from '@domternal/extension-code-block-lowlight';

editor.chain().focus().toggleCodeBlock({ language: 'typescript' }).run();
editor.commands.setCodeBlock({ language: 'javascript' });

const codeBlocks = editor.storage['codeBlock'] as CodeBlockLowlightStorage;
const languages = codeBlocks.listLanguages();
```

Storage uses `codeBlock`, not `codeBlockLowlight`. The default `common` language set
is a useful starting point. For a smaller bundle, call `createLowlight()` without a
set and register only the languages you need with `lowlight.register(name, syntax)`.

## Common options

| Option | Default | Use |
| --- | --- | --- |
| `lowlight` | `null` | Required configured lowlight instance. Without it, highlighting is skipped and an editor error is reported. |
| `defaultLanguage` | `null` | Language to use when the block has no language. |
| `autoDetect` | `true` | Detect a language when no registered explicit or default language applies. |
| `tabIndentation` | `true` | In code blocks, Tab inserts spaces at the caret or indents every selected line, and Shift-Tab removes leading spaces from those lines. |
| `tabSize` | `2` | Spaces per indentation step. |

Core `CodeBlock` options such as `languageClassPrefix`, `exitOnTripleEnter`, and
`HTMLAttributes` remain available. Highlighting emits `hljs-*` token classes;
`@domternal/theme` colors them using overridable `--dm-syntax-*` variables.

## Export highlighted HTML

Editor decorations are not part of `editor.getHTML()`. For highlighted output, use
one of these paths with the `editor`, `extensions`, and `lowlight` from the example:

```ts
import { inlineStyles } from '@domternal/core';
import {
  generateHighlightedHTML,
  createCodeHighlighter,
} from '@domternal/extension-code-block-lowlight';

// HTML with syntax token classes for a page that loads syntax CSS.
const html = generateHighlightedHTML(editor.getJSON(), extensions, lowlight);

// HTML with inline styles for an email or another destination without the theme.
const styledHtml = inlineStyles(editor.getHTML(), {
  codeHighlighter: createCodeHighlighter(lowlight),
});
```

Both helpers accept `{ defaultLanguage?, autoDetect? }` as their final argument.
Export auto-detection defaults to `false`; set it explicitly if you want detection
outside the editor. `generateHighlightedHTML` also accepts `document` for a custom
DOM implementation. For server rendering, pass `{ document }` or install Core's
optional `linkedom` peer. Loading that peer automatically from a Node.js ES module
requires Node.js 22.3 or later. Use the same schema that produced the stored JSON.
See the [export reference](https://domternal.dev/v1/extensions/code-block-lowlight/#utility-functions).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
