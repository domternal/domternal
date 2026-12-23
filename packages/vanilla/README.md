# @domternal/vanilla

[![Version](https://img.shields.io/npm/v/@domternal/vanilla.svg)](https://www.npmjs.com/package/@domternal/vanilla)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Framework-free DOM components for the [Domternal](https://domternal.dev) rich text
editor. Mount an editor, toolbar, and menus on ordinary elements, with getters,
methods, and `CustomEvent` subscriptions. Use it in plain JavaScript or client-side
integrations for Astro, Svelte, Solid, Lit, and Web Components.

[Documentation](https://domternal.dev/v1/guides/vanilla/) · [Playground](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/vanilla/src)

## Install

```bash
pnpm add @domternal/vanilla @domternal/core @domternal/theme
```

Use Node.js 22 or later for tooling. The wrapper requires
`@domternal/core >=1.8.0 <2.0.0`.
Use version 1.8.3 for all installed Domternal Free packages. The theme supplies the default styles.

For the [unreleased 2.x changes](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md),
use matching development builds. The [custom block example](https://github.com/domternal/domternal/blob/main/docs/custom-blocks.md#vanilla)
shows how to connect a DOM renderer to Core's `defineBlock`.

## Quick start

Add the mount elements to your page.

```html
<div id="toolbar"></div>
<div id="editor" class="dm-editor"></div>
<div id="bubble"></div>
```

Run this through your application's bundler after those elements exist.

```js
import { StarterKit } from '@domternal/core';
import {
  DomternalEditor,
  DomternalToolbar,
  DomternalBubbleMenu,
} from '@domternal/vanilla';
import '@domternal/theme';

const editorHost = document.getElementById('editor');
const toolbarHost = document.getElementById('toolbar');
const bubbleHost = document.getElementById('bubble');
if (!editorHost || !toolbarHost || !bubbleHost) {
  throw new Error('Missing editor, toolbar or bubble menu element');
}

const dm = new DomternalEditor(editorHost, {
  extensions: [StarterKit],
  content: '<p>Hello from JavaScript!</p>',
  onUpdate: ({ editor }) => console.log(editor.getHTML()),
});

const toolbar = new DomternalToolbar(toolbarHost, {
  editor: dm.editor,
});
const bubble = new DomternalBubbleMenu(bubbleHost, {
  editor: dm.editor,
  items: ['bold', 'italic', 'underline'],
});
```

UI components add their own CSS classes and render controls from the loaded
extensions. Keep `dm-editor` on the editor host to apply the theme. Module
imports are safe during SSR. Constructors require a browser, so instantiate
them in your framework's client mount hook.

## Read and update content

```js
const html = dm.htmlContent;
const json = dm.jsonContent;

// Replace content without notifying update listeners.
dm.setContent('<p>Loaded document</p>', false);

// Access the underlying editor for commands and other APIs.
dm.editor.chain().focus().toggleBold().run();
```

Use the `onUpdate` option or `dm.addEventListener('update', handler)` to subscribe
to document changes. The [Vanilla guide](https://domternal.dev/v1/guides/vanilla/)
documents getters, methods, options, and each component's events.

`dm.setContent(value)` returns whether the editor accepted the replacement.
If the schema or a plugin rejects it, the draft stays intact and both
`onContentError` and `contenterror` report the rejected input. Switch your
save destination only after a successful load.

`dm.setContent(value)` skips the `update` event by default. Pass `true`
to notify update listeners. The underlying `dm.editor.setContent(value)`
emits updates by default.

## Cleanup

Destroy each UI instance before the editor when your page or component unmounts.

```js
bubble.destroy();
toolbar.destroy();
dm.destroy();
```

## Configuration notes

- The wrapper includes `Document`, `Paragraph`, `Text`, `BaseKeymap`, and `History`.
  To use another undo manager, set `history: false` and omit History from your
  extensions, including [StarterKit's history](https://domternal.dev/v1/extensions/history/#disabling-the-built-in-history).
- `content` accepts HTML or JSON. Use `getHTML()` or `getJSON()` on `dm.editor`
  to choose an output format. The wrapper's `outputFormat` option is only a hint
  for host integrations.
- Use `dm.setEditable(false)` for read-only mode. `preset: 'notion'` is read at
  creation. Set initial translations with `i18n` and replace them live with
  `dm.editor.i18n.set(settings)`.
- Initial `onContentError` and `onContentDiagnostic` reports arrive during
  construction. Provide callbacks to receive them. Event listeners added afterward
  receive only later reports. See [content diagnostics](https://domternal.dev/v1/guides/editor-api/#content-diagnostics).
- Custom `icons` contain raw SVG. Supply trusted, developer-authored constants.

## Office paste and custom list labels

Add [`PasteCleanup`](https://domternal.dev/v1/extensions/paste-cleanup/) to
`extensions` for supported Word and Google Docs clipboard HTML. Use
`formattingForPaste` to choose Preserve or Adapt on each paste without
recreating the editor. Register the formatting, Table and Image extensions
for content you want to keep. For custom markers, enable
[`ListLabels`](https://github.com/domternal/domternal/blob/main/packages/core/README.md#optional-list-labels)
on every collaborative writer.

## Further reading

- [Editor commands and content API](https://domternal.dev/v1/guides/editor-api/)
- [Theming](https://domternal.dev/v1/guides/theming/) and [localization with `i18n`](https://domternal.dev/v1/guides/i18n/#vanilla)

## Domternal Pro and services

[Domternal Pro](https://domternal.dev/pro/) adds comments, version history,
real-time collaboration, AI, columns and Word import and export.
Check [eligibility for free production use](https://domternal.dev/license-explained/)
and the [License Agreement](https://domternal.dev/license/).

Need help fitting the editor into your vanilla JavaScript app? [Discuss a paid integration](https://domternal.dev/services/?need=integration#enquiry).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
