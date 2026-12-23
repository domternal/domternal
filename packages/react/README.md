# @domternal/react

[![Version](https://img.shields.io/npm/v/@domternal/react.svg)](https://www.npmjs.com/package/@domternal/react)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

React components and hooks for the [Domternal](https://domternal.dev) rich text editor.
Compose an editor with a toolbar and menus, manage it with hooks, or render custom
node views as React components.

[Documentation](https://domternal.dev/v1/guides/react/) · [Playground](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/react/src)

## Install

```bash
pnpm add @domternal/react @domternal/core @domternal/theme react react-dom
```

Use Node.js 22 or later for tooling. The wrapper requires React and React DOM 18
or later and `@domternal/core >=1.8.0 <2.0.0`.
Use version 1.8.3 for all installed Domternal Free packages. The theme supplies default
styles. Import it once in your application entry point.

For the [unreleased 2.x changes](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md),
use matching development builds. The [custom block example](https://github.com/domternal/domternal/blob/main/docs/custom-blocks.md#react)
shows how to connect `ReactBlockView` to Core's `defineBlock`.

## Quick start

```tsx
import { Domternal } from '@domternal/react';
import { StarterKit } from '@domternal/core';
import '@domternal/theme';

const extensions = [StarterKit];

export default function TextEditor() {
  return (
    <Domternal
      extensions={extensions}
      content="<p>Hello from React!</p>"
      onUpdate={({ editor }) => console.log(editor.getHTML())}
    >
      <Domternal.Toolbar />
      <Domternal.Content />
      <Domternal.BubbleMenu contexts={{ text: ['bold', 'italic', 'underline'] }} />
    </Domternal>
  );
}
```

`Domternal` owns the editor lifecycle and shares the instance with its children.
The toolbar renders controls contributed by your extensions.
`Domternal.BubbleMenu` registers its own plugin. The editor compares
`extensions` item by item: adding, removing, reordering or replacing an extension
recreates the editor. A rebuild from `extensions` or `deps` keeps your edits unless
`content` or the controlled `value` changes in the same render. In that case,
`onCreate` already receives the new document. A new array holding the same
items keeps the current editor. Each `configure()` call returns a new extension,
so create configured extensions at module scope or with `useMemo`.

## Working with the editor

Use `useEditor` for direct access to commands and content. It returns an `editor`
instance and an `editorRef` for the mount element, and cleans up on unmount.

```tsx
import { useEditor, useEditorState } from '@domternal/react';
import { StarterKit } from '@domternal/core';

const extensions = [StarterKit];

export function TextEditor() {
  const { editor, editorRef } = useEditor({
    extensions,
    content: '<p>Start typing...</p>',
  });
  const isEmpty = useEditorState(editor, (ed) => ed.isEmpty);

  return (
    <>
      <button type="button" onClick={() => editor?.chain().focus().toggleBold().run()}>
        Bold
      </button>
      <div className="dm-editor"><div ref={editorRef} /></div>
      {isEmpty !== undefined && (
        <p>{isEmpty ? 'The document is empty.' : 'The document has content.'}</p>
      )}
    </>
  );
}
```

For shared controls, wrap descendants in `EditorProvider` and read the instance
with `useCurrentEditor`. See the [React guide](https://domternal.dev/v1/guides/react/)
for component props, selectors, custom node views, and additional menus.

## Switching documents

Supply a stable `documentKey` alongside the content when one editor switches
between documents. For example, use `<DomternalEditor documentKey={file.id} value={file.html} />`.
A new key resets the built-in undo and redo history even when the new document
matches the current draft. Keep the key unchanged when saving edits. Older
Core versions may recreate the editor on a key change. Collaborative history
is managed by the collaboration provider.

## Configuration notes

- The wrapper includes `Document`, `Paragraph`, `Text`, `BaseKeymap`, and `History`.
  `StarterKit` adds common formatting. To use another undo manager, disable the
  wrapper's history with `history: false` and omit History from your extensions,
  including [StarterKit's history](https://domternal.dev/v1/extensions/history/#disabling-the-built-in-history).
- `content` accepts HTML or JSON. Changed values sync to the editor. Use
  `outputFormat="json"` for JSON comparison and `editor.getJSON()` for JSON output.
  Reordering JSON object keys alone preserves the selection.
  `editable` controls read-only mode. `preset="notion"` is read at creation.
- `useEditorState(editor).jsonContent` updates when a document attribute changes,
  even if the rendered HTML stays the same.
- `DomternalEditor` computes `ref.current.htmlContent` and `ref.current.jsonContent`
  on demand. Use `onChange` to receive each edit in the selected output format,
  or `useEditorState(editor, selector)` for a reactive value in the UI.
- Editor creation waits until the component mounts, so `editor` starts as `null`.
  With `immediatelyRender: true`, the editor is created in a layout effect
  before the first browser paint. The first render still receives `null`.
  This lets React discard a suspended render without leaving an editor behind.
  Keep the default `immediatelyRender: false` for SSR. Next.js App Router editor
  components need `'use client'`. See [SSR setup](https://domternal.dev/v1/guides/react/#ssr-nextjs).
- `onContentError` reports invalid initial content and rejected replacements.
  When a new `content` or `value` is rejected, the previous draft stays visible
  and read-only. Updates resume after a valid replacement. If only the schema
  changes and cannot load the current draft, the original editor stays active.
  `onContentDiagnostic` reports
  normalized content values. See [content diagnostics](https://domternal.dev/v1/guides/editor-api/#content-diagnostics)
  and [event behavior](https://domternal.dev/v1/guides/editor-api/#transaction-flow).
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
- [Theming](https://domternal.dev/v1/guides/theming/) and [localization with `i18n`](https://domternal.dev/v1/guides/i18n/#react)
- [Custom React node views](https://domternal.dev/v1/guides/react/#custom-node-views)

## Domternal Pro and services

[Domternal Pro](https://domternal.dev/pro/) adds comments, version history,
real-time collaboration, AI, columns and Word import and export.
Check [eligibility for free production use](https://domternal.dev/license-explained/)
and the [License Agreement](https://domternal.dev/license/).

Need help fitting the editor into your React app? [Discuss a paid integration](https://domternal.dev/services/?need=integration#enquiry).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
