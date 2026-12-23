# @domternal/extension-block-controls

[![Version](https://img.shields.io/npm/v/@domternal/extension-block-controls.svg)](https://www.npmjs.com/package/@domternal/extension-block-controls)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/domternal/domternal/blob/main/LICENSE)

Drag blocks, open context menus, insert content with `/` and paste whole blocks
in [Domternal](https://domternal.dev). Register only the controls your editor needs.

[Documentation](https://domternal.dev/v1/extensions/block-controls/) · [Try the Notion-style example](https://domternal.dev/playground/?preset=notion) · [Source](https://github.com/domternal/domternal/tree/main/packages/extension-block-controls/src)

## Install

Use Node.js 22 or later for tooling.

```bash
pnpm add @domternal/core @domternal/pm @domternal/extension-block-controls @domternal/vanilla @domternal/theme
```

Requires `@domternal/core` and `@domternal/pm` `>=1.8.0 <2.0.0`.
Use version 1.8.3 for all installed Domternal Free packages.
The example uses `@domternal/vanilla` for the insert menu and `@domternal/theme`
for styling. Both are optional if you supply your own UI.

## Quick start

Mount both elements, then run the TypeScript in a browser app with CSS imports.

```html
<div class="dm-editor">
  <div id="editor"></div>
  <div id="insert-menu"></div>
</div>
```

```ts
import { Editor, StarterKit, UniqueID } from '@domternal/core';
import {
  BlockHandle,
  BlockContextMenu,
  SlashCommand,
  SmartPaste,
  KeyboardReorder,
} from '@domternal/extension-block-controls';
import { DomternalFloatingMenu } from '@domternal/vanilla';
import '@domternal/theme';

const editor = new Editor({
  element: document.getElementById('editor')!,
  extensions: [
    StarterKit,
    UniqueID,
    BlockHandle.configure({ nested: true }),
    BlockContextMenu,
    SlashCommand,
    SmartPaste,
    KeyboardReorder,
  ],
  content: '<p>Hover beside this block, or type / on a new line.</p>',
});

const insertMenu = new DomternalFloatingMenu(
  document.getElementById('insert-menu')!,
  { editor, requireExplicitTrigger: true },
);
```

Hover beside a block. Click `+` to add a paragraph and open the insert menu.
Click the handle for block actions or drag it to reorder. Type `/` for the slash menu.
Move a top-level block with `Mod-Shift-ArrowUp` or `Mod-Shift-ArrowDown`
(Command on macOS, Ctrl elsewhere).

Call `insertMenu.destroy()` before `editor.destroy()` on teardown.

## Choose your controls

| Extension | What it adds |
| --- | --- |
| `BlockHandle` | Drag handle, `+` button and drop indicator. `nested: true` adds handles to list and task items. |
| `BlockContextMenu` | Delete, Duplicate and Turn into. Enable `UniqueID` for Copy link and `BlockColor` for Colors. |
| `SlashCommand` | Searchable insert popup with a built-in renderer. |
| `SmartPaste` | Block-aware paste inside textblocks. |
| `KeyboardReorder` | Shortcuts for moving top-level blocks. |
| `FloatingMenu` | Visibility and positioning for your own menu. |

`DomternalFloatingMenu` already registers its positioning plugin. Register
`FloatingMenu.configure({ element, requireExplicitTrigger: true })` only if you
render your own menu. Framework packages also provide floating-menu components.

Slash and floating menus use `addFloatingMenuItems()` from installed extensions.
Details and Math contribute insert actions automatically.

## Upgrading to 2.x

Keep importing `FloatingMenu` from `@domternal/extension-block-controls`.
In the 2.x preview, import `createFloatingMenuPlugin`, `floatingMenuPluginKey`,
`CreateFloatingMenuPluginOptions`, `FloatingMenuKeymap` and `FloatingMenuOptions`
from `@domternal/core` only. Core already provides these exports in 1.8.3.
See the [import migration script](https://github.com/domternal/domternal/blob/main/MIGRATING-TO-V2.md#floating-menu).

## Common configuration

- `BlockHandle.configure({ disableDrag: true })` keeps the buttons and disables dragging.
- `BlockContextMenu.configure({ copyLinkEnabled: false })` hides Copy link.
  Use `turnIntoTargets` to choose conversions and `onCopyLink` to build the URL.
- In `SlashCommand.configure()`, supply an `items` callback to filter or reorder
  [insert actions](https://domternal.dev/v1/extensions/floating-menu/). Use only
  trusted SVG constants in `icons`. Pass them separately to other menus or toolbars.

## Paste behavior

[`SmartPaste`](https://domternal.dev/v1/extensions/block-controls/#smartpaste)
keeps inline text inline and preserves lists where the schema allows. It respects
nodes such as Details that route pasted blocks from the summary into the body.
Selections starting outside a textblock, including whole-document and block-node
selections, use ProseMirror's default paste handling.

Add [`PasteCleanup`](https://domternal.dev/v1/extensions/paste-cleanup/) separately
for Office HTML cleanup and typography. Together the extensions preserve explicit
markers and ordered-list starts. Incompatible explicit markers keep lists separate.

With Core's `ListLabels`, pasting and moving blocks also compare validated labels.
Different prefixes, suffixes or literal bullets keep separate wrappers. Moving
an item into a fresh wrapper keeps its label and marker but gives the wrapper a
new default start and ID. A custom `listLabel` attribute alone has no effect.

## Custom integrations

Add keyboard-accessible actions with
[`addBlockMenuItems()`](https://domternal.dev/v1/extensions/block-controls/#contributed-items-addblockmenuitems).
Marks tied to external identities can set `keepOnDuplicate: false`.

For custom layouts, pair experimental
[`nested.anchorContainers`](https://domternal.dev/v1/extensions/block-controls/#anchor-containers-experimental)
with [`dropZoneProviders`](https://domternal.dev/v1/extensions/block-controls/#drop-zone-providers-experimental)
so users can drag blocks both out of and back into the layout.

## Localization

`blockControlsMessages` provides typed message keys. German `deMessages` and
`deSearchAliases` are exported from `@domternal/extension-block-controls/locales/de`.
Merge them with the core catalog as described in the
[localization guide](https://domternal.dev/v1/guides/i18n/). Missing messages fall
back to English; labels for your custom items remain yours to translate.

## License

[MIT](https://github.com/domternal/domternal/blob/main/LICENSE).
