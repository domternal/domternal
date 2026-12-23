# @domternal/vue

[![Version](https://img.shields.io/npm/v/@domternal/vue.svg)](https://www.npmjs.com/package/@domternal/vue)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Vue 3 components and composables for the [Domternal](https://domternal.dev) rich
text editor. Includes toolbar and menu components, `v-model` support, reactive
editor state, and custom node views written as Vue components.

[Documentation](https://domternal.dev/v1/guides/vue/) · [Playground](https://domternal.dev/playground/) · [Source](https://github.com/domternal/domternal/tree/main/packages/vue/src)

## Install

```bash
pnpm add @domternal/vue @domternal/core @domternal/theme vue
```

Use Node.js 22 or later for tooling. The wrapper requires Vue 3.3 or later and
`@domternal/core >=1.8.0 <2.0.0`.
Use version 1.8.3 for all installed Domternal Free packages. Import the theme once in
your application for default styling.

For the [unreleased 2.x changes](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md),
use matching development builds. The [custom block example](https://github.com/domternal/domternal/blob/main/docs/custom-blocks.md#vue)
shows how to connect `VueBlockView` to Core's `defineBlock`.

## Quick start

Use `Domternal` to arrange the toolbar, content and menus.

```vue
<script setup lang="ts">
import { Domternal } from '@domternal/vue';
import { StarterKit } from '@domternal/core';
import '@domternal/theme';

const extensions = [StarterKit];
</script>

<template>
  <Domternal :extensions="extensions" content="<p>Hello from Vue!</p>">
    <Domternal.Toolbar />
    <Domternal.Content />
    <Domternal.BubbleMenu :contexts="{ text: ['bold', 'italic', 'underline'] }" />
  </Domternal>
</template>
```

`Domternal` creates the editor, provides it to descendants, and destroys it on
unmount. The toolbar renders controls contributed by the loaded extensions.
`Domternal.BubbleMenu` registers its own plugin.

## Bind content with v-model

Use `DomternalEditor` to bind the document to application state.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { DomternalEditor } from '@domternal/vue';
import { StarterKit, type Content } from '@domternal/core';

const extensions = [StarterKit];
const content = ref<Content>('<p>Start typing...</p>');
</script>

<template>
  <DomternalEditor v-model="content" :extensions="extensions" />
</template>
```

The model holds HTML by default. Set `outputFormat="json"` and initialize it with
JSON content to bind JSON instead. Reordering JSON object keys alone preserves
the selection. The `htmlContent` and `jsonContent` fields exposed by the template
ref are computed on demand. Binding one format does not serialize the other.

Both components follow changes to `content` and event callbacks. With
`DomternalEditor`, a bound `v-model` takes precedence over `content`. When switching
documents, you can replace the document and its save handler together without
remounting the component. Replacing an extension rebuilds the editor with the
current draft unless you supply a new document at the same time.

For full control, `useEditor` returns `editor`, a `ShallowRef<Editor | null>`, and
`editorRef`, which you bind to the mount element. Use `provideEditor(editor)` to
share it and `useEditorState(editor, ed => ed.isActive('bold'))` for derived state.
See the [composable example](https://domternal.dev/v1/guides/vue/#composable-hook-pattern-full-control).

`useEditorState(editor)` refreshes its HTML and JSON when the document changes,
including changes in appended transactions. Moving the selection or toggling
editability alone skips serialization.

## Switching documents

Supply a stable `documentKey` alongside the content when one editor switches
between documents. For example, use `<DomternalEditor :document-key="file.id" v-model="file.html" />`.
A new key resets the built-in undo and redo history even when the new document
matches the current draft. Keep the key unchanged when saving edits. Older
Core versions may recreate the editor on a key change. Collaborative history
is managed by the collaboration provider.

## Configuration notes

- The wrapper includes `Document`, `Paragraph`, `Text`, `BaseKeymap`, and `History`.
  `StarterKit` adds common formatting.
- To use another undo manager, pass `:history="false"` to `Domternal` or
  `DomternalEditor`, or call `useEditor({ history: false, extensions })`.
  This option is read at creation. Omit History from the extensions as well.
  See [disabling history](https://domternal.dev/v1/extensions/history/#disabling-the-built-in-history).
- Creation happens in `onMounted`, so the editor is `null` during SSR and initial
  setup. Leave `immediatelyRender` off for SSR. See [Nuxt integration](https://domternal.dev/v1/guides/vue/#ssr-nuxt).
- `editable` controls read-only mode. `preset="notion"` is read at creation.
  Replace `i18n` to update UI translations without recreating the editor.
- `onContentError` reports invalid initial content and rejected replacements.
  A rejected `content` or `v-model` update leaves the previous draft read-only
  and pauses updates until a valid replacement arrives. An incompatible
  extension change alone leaves the original editor and its draft active.
  `onContentDiagnostic` reports
  normalized content values. The [Vue guide](https://domternal.dev/v1/guides/vue/#options)
  documents callback options. The [Editor API](https://domternal.dev/v1/guides/editor-api/#content-diagnostics)
  explains diagnostics.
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
- [Theming](https://domternal.dev/v1/guides/theming/) and [localization with `i18n`](https://domternal.dev/v1/guides/i18n/#vue)
- [Custom Vue node views](https://domternal.dev/v1/guides/vue/#custom-node-views)

## Domternal Pro and services

[Domternal Pro](https://domternal.dev/pro/) adds comments, version history,
real-time collaboration, AI, columns and Word import and export.
Check [eligibility for free production use](https://domternal.dev/license-explained/)
and the [License Agreement](https://domternal.dev/license/).

Need help fitting the editor into your Vue app? [Discuss a paid integration](https://domternal.dev/services/?need=integration#enquiry).

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
