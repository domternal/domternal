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
