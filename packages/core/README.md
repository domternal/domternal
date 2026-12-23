# @domternal/core

[![Version](https://img.shields.io/npm/v/@domternal/core.svg)](https://www.npmjs.com/package/@domternal/core)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

The headless editor engine for [Domternal](https://domternal.dev), built on
ProseMirror. Use it directly in JavaScript or TypeScript, or through the Angular,
React, Vue and Vanilla wrappers. It provides the `Editor` class, composable
extensions, chainable commands, document serialization and server-side helpers.

[Documentation](https://domternal.dev/v1/guides/editor-api/) · [Getting started](https://domternal.dev/v1/getting-started/) · [Core editor examples](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/core/src)

## Install

Use Node.js 22 or later for tooling.

```bash
pnpm add @domternal/core
```

Core depends on `@domternal/pm` and works without a framework. On the published
1.x line, use version 1.8.3 for all installed Domternal Free packages.
Wrappers and extensions require Core
`>=1.8.0 <2.0.0`. Extensions also require PM in that range. Core 1.8.3 requires
PM `>=1.8.3 <2.0.0` at runtime.

The [2.x preview](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md)
requires matching development builds. This includes the new chain and history
behavior, JSON migrations, grapheme limits, [typed custom blocks](https://github.com/domternal/domternal/blob/main/docs/custom-blocks.md)
and [optional preview and inspection tools](https://github.com/domternal/domternal/blob/main/docs/editor-tools.md).

If your application imports ProseMirror primitives, install `@domternal/pm`
directly and use its subpaths, such as `@domternal/pm/state`, to keep
[one shared copy](https://domternal.dev/v1/guides/single-prosemirror-copy/).

For ready-made editor styling, also install `@domternal/theme` and import it from
your application entry point, with `class="dm-editor"` on the mount or an ancestor.
Core has no bundled editor theme, toolbar or framework UI.
For a toolbar and menus, choose the [Vanilla](https://domternal.dev/v1/guides/vanilla/),
[React](https://domternal.dev/v1/guides/react/), [Vue](https://domternal.dev/v1/guides/vue/)
or [Angular](https://domternal.dev/v1/guides/angular/) wrapper.

## Quick start

Add a mount element to your page.

```html
<div id="editor" class="dm-editor"></div>
```

Create the editor in your browser entry point.

```js
import { Editor, StarterKit } from '@domternal/core';

const element = document.getElementById('editor');
if (!element) throw new Error('Missing editor element');

const editor = new Editor({
  element,
  extensions: [StarterKit],
  content: '<p>Hello <strong>world</strong>!</p>',
});

editor.on('update', () => {
  console.log(editor.getJSON());
});
```

`StarterKit` includes paragraphs, headings, lists, tasks, links, common text marks,
history and editing keymaps. It does not include tables, images, Office paste
cleanup or other optional extension packages.

Use the same instance to edit the document or read its content.

```ts
editor.chain().focus().toggleBold().run();
editor.commands.insertContent('<p>Another paragraph</p>');

const json = editor.getJSON();
const html = editor.getHTML();
const text = editor.getText();
```

Call `editor.destroy()` when removing the editor from your application. Framework
wrappers manage the lifetime of the instances they create.

## Choose your extensions

Configure or disable individual StarterKit features.

```ts
const myStarterKit = StarterKit.configure({
  heading: { levels: [1, 2, 3] },
  link: { openOnClick: false },
  codeBlock: false,
});
```

Use `extensions: [myStarterKit]` in place of `extensions: [StarterKit]`. Headings
support levels 1 to 4 by default. `listIndent` is off by default because enabling
it also captures Tab in a paragraph immediately after a list.

For a smaller schema, replace StarterKit with the individual exports you need,
such as `Document`, `Paragraph`, `Text`, `Bold`, `BaseKeymap` and `History`.
Register optional packages in that same extension array.

- [Tables](https://domternal.dev/v1/nodes/table/) and [images](https://domternal.dev/v1/nodes/image/).
- [Block controls](https://domternal.dev/v1/extensions/block-controls/) for slash commands, drag handles and SmartPaste.
- [PasteCleanup](https://github.com/domternal/domternal/tree/main/packages/extension-paste-cleanup) for opt-in Word and Google Docs HTML cleanup.
- [Markdown](https://domternal.dev/v1/extensions/markdown/) for Markdown parsing and serialization.

Bundlers that support tree shaking can remove unused JavaScript exports.
Importing the theme loads the full stylesheet. `preset: 'notion'` selects
the Notion presentation and behavior. Install optional extensions separately.
See the [configuration guide](https://domternal.dev/v1/guides/configuration/).

### Editable document notes

Add `DocumentNotes` alongside `StarterKit` for editable footnotes and endnotes.
Enable it on every collaborative writer before storing notes. The following
example inserts a reference and its body in one undoable transaction.

```ts
import { DocumentNotes, Editor, StarterKit, getDocumentNotes } from '@domternal/core';

const editor = new Editor({ extensions: [StarterKit, DocumentNotes] });
editor.commands.insertDocumentNote({
  noteId: 'source-note',
  kind: 'footnote',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Editable note body' }] }],
});
const notes = getDocumentNotes(editor.state.doc);
```

The cursor moves into the note. To reference it again, first move back into the
main text. See [note commands and limits](https://github.com/domternal/domternal/blob/main/packages/core/docs/content.md#editable-document-notes)
and [static note presentation](https://github.com/domternal/domternal/blob/main/packages/core/docs/content.md#static-note-presentation).
Pro Import and Export 1.6.0 added support for this model in DOCX workflows.
The DOCX and PDF adapters belong to Pro. Notes in Core are editable blocks
without page-based positioning.

### Optional list labels

Register `ListLabels` beside `StarterKit` to retain custom bullets and ordered
counters with a prefix or suffix. Compound counters can use ancestor numbers.
Picture bullets accept a local static RGB or RGBA PNG up to 32×32 pixels
and 4 KiB, with a required text fallback. Every collaborative writer needs
the same list-label schema. An older client can drop an unknown label when
it rewrites a list.

```ts
import { ListLabels, StarterKit } from '@domternal/core';

const extensions = [StarterKit, ListLabels];
// Attributes for an orderedList node.
const attrs = {
  start: 4,
  listLabel: { kind: 'counter', format: 'decimal', prefix: 'Section ', suffix: ') ' },
};
```

For standalone HTML, include the companion CSS from `getListLabelStyleSheet(json)`.
The pure `@domternal/core/list-labels` entry provides helpers for workers and
servers. See [list labels](https://github.com/domternal/domternal/blob/main/packages/core/docs/content.md#optional-list-labels)
for formats, limits, validation and CSP settings.

### Readable literal colors

Register `TextStyle` and `TextColor.configure({ contrast: 'auto' })` and load the
matching theme to improve screen contrast. The default is `original`.
An opaque literal color is adjusted only when its contrast falls below
4.5:1 on a known solid background and a readable replacement is possible.
Tokens, translucent colors and uncertain backgrounds stay unchanged.
Stored colors, HTML, clipboard data, print and exports retain the original value.
See [contrast behavior and CSS](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#readable-literal-colors).

### Read-only previews

For a preview built with a trusted schema, use `TextColorStorage.preview(root, marks)`.
With `auto` contrast, call `refresh()` after attaching the preview and `destroy()`
before replacing it. See [preview setup](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#read-only-previews).

### Full block backgrounds

`BlockColor` preserves paragraph and heading fills, including empty blocks.
See [block backgrounds](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md#full-block-backgrounds)
for literal colors, palette tokens and transparency.

## Optional print preparation

Enable `Print.configure({ prepareResources: true })` to wait for images and fonts
before command-driven printing. With `Print` registered, the default
`editor.commands.printDocument()` call
opens the browser's print dialog without waiting. The command does not return
a PDF file. With the matching theme and standard Table view, eligible multirow
headers can repeat across printed pages without changing the saved document.
See the [Print guide](https://domternal.dev/v1/extensions/print/)
for timeouts, `cancelPrintPreparation()`, the `PrintStorage.preparation` promise,
multirow headers and browser limitations.

## Content and validation

Use JSON for structured storage and HTML or plain text when your application needs
those formats. Loading JSON normalizes unsupported attributes and removes
refused links while keeping their text. `onContentDiagnostic` reports those repairs.
Rendering an existing shared document can show a normalized value without
rewriting its stored data.

Before migrating persisted or collaborative content, read the
[content normalization guide](https://github.com/domternal/domternal/blob/main/packages/core/docs/content.md)
and [release notes](https://github.com/domternal/domternal/blob/main/CHANGELOG.md).
URL and style checks apply to built-in content paths. Custom renderers, exporters
and uploads still need application validation. Supply trusted, developer-authored
SVG for custom `IconSet` values. See the [security guide](https://domternal.dev/v1/guides/security/).

`onUpdate` runs for accepted document changes, including changes appended by
plugins, unless the original transaction sets `skipUpdate`. For example,
`editor.setContent(content)` emits an update by default, while
`editor.setContent(content, false)` suppresses it. A plugin veto prevents the update and
makes `editor.setContent()` and `editor.clearContent()` return false. The lower-level
`editor.commands.*` still reports command execution. In the new chain API,
`chain().run()` returns false on a plugin veto, including metadata-only transactions.

Use `editor.chain().insertText('Hi').afterCommit(() => save(editor.getJSON())).run()`
to read accepted content after plugin changes and editor events. Extensions can
register work through the optional `props.afterCommit` on a real chain. Direct
commands and availability checks have no queue. A successful empty chain drains
its queue without dispatching. Nested `props.chain().run()` reports the status
of the accumulated commands, leaving dispatch to the outermost call.
The `editor.can().chain()` preview ignores callbacks.
Effects run synchronously in registration order,
once. A failed, abandoned or stale chain runs none. Destruction or a reentrant
document replacement stops remaining effects. A thrown effect propagates and
stops the queue. Already committed changes remain, and async work started by
an effect must handle its own errors.

The editor copies nested JSON attributes on input and in `editor.getJSON()`
snapshots. Mutating either object later leaves the document and its history
intact. Calling `editor.clearContent()` resets document attributes to their
schema defaults.

Use `editor.holdsJSONContent(value)` to check a controlled JSON document
before writing it back. The comparison ignores object key order, preserves
array order and checks both original and normalized values. HTML strings,
arrays and null return false. This check does not validate a document.

When switching documents, use `editor.setContent(next, false)`. Silent writes and
silent clears reset the built-in undo and redo stacks after acceptance. For a
switch that should emit an update, pass `{ resetHistory: true }`. For an echo
of the same document, `{ emitUpdate: false, resetHistory: false }` retains
local history and avoids replacing identical content. Ordinary edits are
undoable as before. Collaboration bindings manage their own history.

### Versioned JSON documents

Persist `{ version: 2, doc: editor.getJSON() }` with an application schema
revision. Use `migrateDocument` before opening a saved document. Each step
upgrades a detached JSON tree by one revision. For example, an app that
renamed a top-level title block can load both revisions with the same code.

```ts
import { migrateDocument } from '@domternal/core'

const next = migrateDocument(saved, editor.schema, {
  targetVersion: 2,
  steps: {
    1(doc) {
      for (const node of doc.content ?? []) {
        if (node.type === 'title') {
          node.type = 'heading'
          node.attrs = { ...node.attrs, level: 1 }
        }
      }
      return doc
    },
  },
})
if (editor.setContent(next.doc, false)) persist({ version: next.version, doc: editor.getJSON() })
```

Keep the original on failure. A `DocumentMigrationError` exposes the
`version`, `code` and underlying `cause`. Future versions, missing steps,
unknown fields, unknown node or mark attributes and lossy normalization are
rejected. Only the final schema is required. The helper is independent of
the package version and does not modify a live Yjs document or binary
version snapshots. Coordinate schema upgrades across collaborating clients.

### Previewing commands and history actions

Use `editor.can().chain()` to check a sequence without dispatching it. Built-in
content, mark and selection operations such as `selectAll().deleteSelection()` preview
their changes on a separate transaction. Extension commands receive an undefined
`dispatch` and may only check availability. A successful check does not guarantee
that plugins will accept the final transaction.

Use undo or redo as a separate history action. You can combine it with focus
and selection changes. A chain that mixes a history action with a document
edit or another history action returns `false` without applying its changes.

### Character and word limits

Character limits default to UTF-16 code units. Use
`CharacterCount.configure({ mode: 'grapheme', limit: 280 })` to count combined
characters and emoji sequences as one character each. Environments without
`Intl.Segmenter` count Unicode code points instead.

`CharacterCount` counts words across paragraphs and hard breaks. Plain text from
`getText()` and `generateText()` preserves hard breaks as newlines. If an initial
or shared document exceeds a limit, users can shorten it in stages. The editor
blocks local increases over the limit. Undo and redo can restore a previously
accepted document, and changes already applied to a shared Yjs document are
accepted too. Concurrent edits can therefore
exceed a limit. Use `isLimitExceeded()` before publishing when the limit is strict.

## Server-side rendering

`generateHTML`, `generateJSON` and `generateText` work without an editor instance.
HTML serialization and parsing need a DOM. In Node.js, install the optional
`linkedom` peer.

```bash
pnpm add linkedom
```

With no `document` option, `generateHTML` and `generateJSON` load the installed
`linkedom` automatically in ES modules on Node.js 22.3 or later and in
CommonJS on every supported version. Pass a document explicitly to choose the DOM
implementation or when the runtime cannot load it.

```ts
import { generateHTML, generateText, StarterKit } from '@domternal/core';
import { parseHTML } from 'linkedom';

const content = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }],
};
const { document } = parseHTML('<!doctype html><html><body></body></html>');

const html = generateHTML(content, [StarterKit], { document });
const text = generateText(content, [StarterKit]);
```

`generateJSON(html, extensions, { document })` parses HTML into JSON.
`generateText` does not need a DOM. Browser calls use the browser document. See
[server-side utilities](https://domternal.dev/v1/guides/editor-api/#server-side-utilities).

Use `createSchema(extensions)` in a worker or headless conversion pipeline to
build just the ProseMirror schema with the editor's extension configuration.

```ts
import { createSchema, StarterKit } from '@domternal/core';

const schema = createSchema([StarterKit.configure({ heading: { levels: [1, 2, 3] } })]);
const savedContent = { type: 'doc', content: [{ type: 'paragraph' }] };
const doc = schema.nodeFromJSON(savedContent);
doc.check();
```

This helper creates no editor view, plugins or editor lifecycle. Custom schema
and storage factories must work without a browser or a live editor. Share one
extension factory between the editor and worker, including custom nodes, marks
and configured attributes. Call `normalizeContent(savedContent, schema)` before
`nodeFromJSON` if imported JSON needs repairs.

## Localization

The editor uses English by default. To switch the running editor to German,
load the optional Core translations and search aliases.

```ts
import { deMessages, deSearchAliases } from '@domternal/core/locales/de';

editor.i18n.set({
  locale: 'de',
  messages: deMessages,
  searchAliases: deSearchAliases,
});
```

`set()` replaces the full configuration. Include any custom formatters and
time zone you want to keep. If you use an extension with its own translations,
merge its catalog and search aliases with Core's. See the
[localization guide](https://domternal.dev/v1/guides/i18n/) for examples.

Use `CompleteMessages<typeof definitions>` for a custom catalog. Definitions
marked `optionalTranslation: true`, including the six `core.documentNotes.*`
messages, may fall back to English. Use `Required<CompleteMessages<typeof definitions>>`
to require every translation. Runtime `i18n.messages` overrides remain partial.

## Further reading

- [Editor API, commands, events and lifecycle](https://domternal.dev/v1/guides/editor-api/)
- [Theming](https://domternal.dev/v1/guides/theming/) and [printing](https://domternal.dev/v1/extensions/print/)
- [Content normalization and migrations](https://github.com/domternal/domternal/blob/main/packages/core/docs/content.md)
- [URL and style policy for custom link controls and exporters](https://github.com/domternal/domternal/blob/main/packages/core/docs/url-and-style-policy.md)
- [Experimental clipboard APIs for extension authors](https://github.com/domternal/domternal/blob/main/packages/core/docs/clipboard.md)

## Domternal Pro and services

[Domternal Pro](https://domternal.dev/pro/) adds comments, version history,
real-time collaboration, AI, columns and Word import and export.
Check [eligibility for free production use](https://domternal.dev/license-explained/)
and the [License Agreement](https://domternal.dev/license/).

Need an extension for a specific document workflow? [Discuss custom development](https://domternal.dev/services/?need=custom#enquiry).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE) · [Third-party notices](https://github.com/domternal/domternal/blob/main/packages/core/THIRD-PARTY-LICENSES.md)
