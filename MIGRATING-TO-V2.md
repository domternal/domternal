# Upgrading an application from 1.x to 2.x

This guide covers unreleased Free changes since 1.8.3, including fixes on
main and the new 2.x APIs. Use matching development builds of Free and, if
installed, Pro. Test a copy of a representative saved document before deploying.
See the [changelog](CHANGELOG.md#unreleased) for extension fixes.

## Floating menu

Keep the FloatingMenu extension in the block controls package. Import the shared
plugin factory, key and types from core. They also exist in the last 1.x release,
so the import change can be made before upgrading.

```ts
import { FloatingMenu } from '@domternal/extension-block-controls';
import { createFloatingMenuPlugin, floatingMenuPluginKey } from '@domternal/core';
import type { FloatingMenuOptions, FloatingMenuKeymap, CreateFloatingMenuPluginOptions } from '@domternal/core';
```

From a repository checkout with dependencies installed, preview the files first.
Pass explicit paths, including absolute paths to a separate application.

```sh
node scripts/migrate-v2.mjs src/editor.ts src/menu.tsx
node scripts/migrate-v2.mjs --write src/editor.ts src/menu.tsx
```

The script handles named JS and TS module imports and re-exports, including aliases.
It validates the entire input list before writing. Review namespace, dynamic, CommonJS,
annotated mixed declarations and Vue single-file components manually. Run your type
check, formatter and tests afterwards. The script does not change document data,
dependency versions or framework configuration.

## Framework lifetime and history

- **Angular** requires matching versions of `@angular/core`, `@angular/forms`
  and `@angular/platform-browser` starting at 17.3.0. Changing `outputFormat`
  keeps the draft and selection. The next edit uses the new format. To change
  an extension's configuration, supply a new instance.
- **React** returns `null` on the first render of `useEditor`. Guard reads
  until the hook returns an editor. With `immediatelyRender: true`, creation
  runs in a layout effect before the first browser paint. Keep the default
  for server rendering.
- **Angular, React and Vue** keep the previous draft visible and read-only
  when a controlled replacement is rejected. Listen to Angular's
  `contentError` or React and Vue's `onContentError` and supply a valid
  replacement. An incompatible schema change alone leaves the original
  editor active.
- **Vanilla** returns a boolean from `dm.setContent(value)`. Wait for
  success before switching save destinations. Handle `onContentError` or
  `contenterror` on rejection.

When changing between documents with identical content, pass a different
`documentKey` in Angular, React or Vue. A new key resets the local undo history.
Leave the key stable during ordinary edits. With a shared Yjs document, manage
the collaboration session separately. Vue components accept `:history="false"`
for setups that manage undo in a collaboration extension. Also omit History
from the extension list, including any starter kit.

After calling `editor.destroy()`, release application references. Remount the
component to edit again. Verify that opening another file cannot undo back into
the previous file and that closing one of two editors leaves its neighbour usable.

## Stored content

Check the result of `editor.setContent()` and `editor.clearContent()`. A
plugin veto returns `false`. Their defaults emit an update. The vanilla
wrapper's `dm.setContent()` defaults to a silent write.

| Intent | Core call |
| --- | --- |
| Load another file silently and reset local history | `editor.setContent(next, false)` |
| Clear the document, including root attributes, and reset local history | `editor.clearContent(false)` |
| Emit an update and reset local history | `editor.setContent(next, { resetHistory: true })` |
| Echo the same file without resetting undo and redo | `editor.setContent(next, { emitUpdate: false, resetHistory: false })` |

Use `editor.holdsJSONContent(value)` to check a JSON echo. Object key order
is ignored, but child and mark order matter. This comparison cannot tell
whether two files with the same body represent different documents.

For schema changes, follow the [versioned JSON example](packages/core/README.md#versioned-json-documents).
Store the application revision alongside the document, keep a backup and
handle `DocumentMigrationError` before persisting a replacement. Upgrading
the editor alone requires no application revision change. Shared documents
and binary snapshots need their own migration plan.

### Applications that edit templates

Keep the editable document and a generated copy separate. Persist field
definitions with the application schema revision. Register the same nodes,
marks and table row attributes in every authoring client before saving a
template. A viewer with a smaller schema may discard unknown content when
it parses or saves a document. Test migration and rollback on a copy.

For a private preview, construct a separate, read-only editor without
collaboration, autosave or the author's undo history. Never use `setContent`
on the shared editor to show a recipient's data. Suppressing update events
alone does not isolate a transaction from plugins or shared state. Close the
preview when switching documents or losing access. Validate the generated
document against the destination schema before delivery.

The optional [template workflow](https://domternal.dev/v2/templates/)
is a Pro preview. Existing editor integrations require no new dependency
or schema revision unless the application opts in.

## Public API review for the 2.x branches

Package versions and Core peer ranges still describe the current release line. Before
publishing, update the cohort together and verify the packed builds against each
supported peer. Do not mix the new wrapper declarations with the old Core.
They reference `BlockViewProps` and `BlockViewRenderer`.

### Command contracts

- Check the result of `chain().run()`. A filtered transaction returns false.
  A chain that only sets metadata can now dispatch. Verify filters and any
  assumptions about the number of transaction notifications.
- Reserve `afterCommit` on both chained command interfaces. Rename a custom
  command with the same name and update hand-written chain mocks. The hook
  on `CommandProps` itself is optional for compatibility. Use it for effects
  that depend on the accepted document. Probes must remain side-effect free.
- Create a fresh chain for each command sequence. Keep undo and redo
  separate from document edits. An isolated `can().chain()` probe can preview
  built-in operations, but the eventual dispatch can still be filtered.
- A toolbar with no enabled control can report a focus index of -1. Check
  that a focusable item exists before indexing into a custom control array.

### Opt-in APIs

`defineBlock` provides editable content and typed controls. The existing Node
and node view APIs remain available for other layouts. See
[custom blocks](docs/custom-blocks.md) for all framework examples.
[Optional editor tools](docs/editor-tools.md) live in a separate subpath.
The [theme README](packages/theme/README.md#optional-appearance-scopes-for-2x)
describes optional brand and density scopes. None of these
additions requires changing stored JSON or enabling a new extension by default.

### Release checks

Run a full build, `pnpm test:api-surface`, `pnpm test:types-consumer`,
`pnpm test:subpath-reexports`, `pnpm test:bundle-size` and
`pnpm test:package-artifacts`. The API inventory checks names. The consumer
fixtures also exercise signatures, including negative TypeScript cases. Run
the lifecycle matrix in all browsers and test representative application
documents with their actual plugins. Hand-written implementations and custom
schemas may have requirements the repository cannot exercise.
