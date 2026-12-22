/**
 * `Mod-Shift-ArrowUp` / `Mod-Shift-ArrowDown` move the top-level block
 * containing the selection. Accessibility companion to BlockHandle drag.
 * Shares `moveBlock` so position math and self-move rejection match.
 */
import { Extension } from '@domternal/core';
import type { Editor } from '@domternal/core';
import { findTopLevelBlock } from './helpers/findTopLevelBlock.js';
import { moveBlock } from './helpers/moveBlock.js';

export const KeyboardReorder = Extension.create({
  name: 'keyboardReorder',

  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      'Mod-Shift-ArrowUp': () => moveCurrentBlock(editor as Editor | null, 'up'),
      'Mod-Shift-ArrowDown': () => moveCurrentBlock(editor as Editor | null, 'down'),
    };
  },
});

/**
 * Moves the top-level block containing the selection up or down. Returns `true`
 * when a move happened, else `false` (so the browser handles the shortcut).
 */
function moveCurrentBlock(editor: Editor | null, direction: 'up' | 'down'): boolean {
  if (!editor || editor.isDestroyed) return false;
  if (!editor.isEditable) return false;
  const { state, view } = editor;
  const { $from } = state.selection;

  const topLevel = findTopLevelBlock(state.doc, $from.pos);
  if (!topLevel) return false;

  if (direction === 'up' && topLevel.index === 0) return false;
  if (direction === 'down' && topLevel.index >= state.doc.childCount - 1) return false;

  // Selection offset within the source block. Absolute-position math (not
  // depth-based) so it survives nested containers like list-item/details-content.
  const selectionOffsetInBlock = Math.max(
    0,
    Math.min($from.pos - topLevel.pos, topLevel.node.nodeSize - 1),
  );

  let targetPos: number;
  if (direction === 'up') {
    targetPos = state.doc.resolve(topLevel.pos).posAtIndex(topLevel.index - 1, 0);
  } else {
    const nextSibling = state.doc.child(topLevel.index + 1);
    const nextStart = state.doc.resolve(topLevel.pos).posAtIndex(topLevel.index + 1, 0);
    targetPos = nextStart + nextSibling.nodeSize;
  }

  const tr = state.tr;
  moveBlock(tr, topLevel.pos, targetPos, selectionOffsetInBlock);

  view.dispatch(tr.scrollIntoView());
  return true;
}
