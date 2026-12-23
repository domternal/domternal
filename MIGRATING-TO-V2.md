# Upgrading an application from 1.x to 2.x

Use matching Free and Pro builds. Test a representative saved document before deploying.
This guide describes the next major version. Do not change imports in the published 1.x documentation.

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

When changing between documents with identical content, pass a different
`documentKey` in Angular, React or Vue. A new key resets the local undo history.
Leave the key stable during ordinary edits. With a shared Yjs document, manage
the collaboration session separately. Vue components accept `:history="false"`
for setups that manage undo in a collaboration extension.

After calling `editor.destroy()`, release application references. Remount the
component to edit again. Verify that opening another file cannot undo back into
the previous file and that closing one of two editors leaves its neighbour usable.

## Stored content

Use the versioned JSON migration helper in core for schema changes. Keep an
original copy, check diagnostics, and write migrated documents only after
validation succeeds. Moving the imports above requires no content conversion.

## Public API review for the 2.x branches

This checklist covers the changes since the Free branch point at `2dd9564f`.
Version numbers and peer ranges are still for the current release line. Before
publishing, update the cohort together and verify the packed builds against each
supported peer. Do not mix the new wrapper declarations with the old Core:
they reference `BlockViewProps` and `BlockViewRenderer`.

### Command contracts

- Check the result of `chain().run()`. A filtered transaction returns false.
  A chain that only sets metadata can now dispatch. Verify filters and any
  assumptions about the number of transaction notifications.
- Reserve `afterCommit` on both chained command interfaces. Rename a custom
  command with the same name and update hand-written chain mocks. The hook
  on `CommandProps` itself is optional for compatibility. Use it for effects
  that depend on the accepted document. Probes must remain side-effect free.
- React, Vue and Angular callers must treat the editor as unavailable after
  direct destruction. Angular does not recreate an editor simply because a
  new array contains the same extension instances in the same order.
- A toolbar with no enabled control can report a focus index of -1. Check
  that a focusable item exists before indexing into a custom control array.
- When upgrading from 1.8.3, also check the existing mainline changes. Angular
  requires at least 17.3. Guard React's initial render when the editor is null.
  Verify local undo after silent document replacement or clearing.

### Opt-in APIs

`defineBlock` provides editable content and typed controls. The existing Node
and node view APIs remain available for other layouts. See
[custom blocks](docs/custom-blocks.md) for all framework examples.
[Optional editor tools](docs/editor-tools.md) live in a separate subpath.
The theme README describes optional brand and density scopes. None of these
additions requires changing stored JSON or enabling a new extension by default.

### Release checks

Run a full build, `pnpm test:api-surface`, `pnpm test:types-consumer`,
`pnpm test:subpath-reexports`, `pnpm test:bundle-size` and
`pnpm test:package-artifacts`. The API inventory checks names. The consumer
fixtures also exercise signatures, including negative TypeScript cases. Run
the lifecycle matrix in all browsers and test representative application
documents with their actual plugins. Hand-written implementations and custom
schemas may have requirements the repository cannot exercise.
