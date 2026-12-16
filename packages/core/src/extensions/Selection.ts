/**
 * Selection Extension
 *
 * Provides selection utilities and helpers for working with
 * the editor's current selection state.
 *
 * @example
 * ```ts
 * import { Selection } from '@domternal/core';
 *
 * const editor = new Editor({
 *   extensions: [
 *     // ... other extensions
 *     Selection,
 *   ],
 * });
 *
 * // Get selected text
 * const text = editor.storage.selection.getText();
 *
 * // Check if selection is empty
 * if (editor.storage.selection.isEmpty()) {
 *   console.log('Cursor is collapsed');
 * }
 *
 * // Get selection range
 * const { from, to } = editor.storage.selection.getRange();
 *
 * // Set selection programmatically
 * editor.commands.setSelection(5, 10);
 * ```
 */
import { isPreview } from '../helpers/chainPreview.js';
import { plainTextLeaf } from '../helpers/plainText.js';
import { Extension } from '../Extension.js';
import { NodeSelection, TextSelection, Selection as PMSelection } from '@domternal/pm/state';
import type { Node as PMNode, ResolvedPos } from '@domternal/pm/model';
import type { Editor } from '../Editor.js';
import type { CommandSpec } from '../types/Commands.js';

declare module '@domternal/core' {
  interface RawCommands {
    setSelection: CommandSpec<[from: number, to?: number]>;
    selectNode: CommandSpec<[pos: number]>;
    selectParentNode: CommandSpec;
    extendSelection: CommandSpec<[direction: 'left' | 'right' | 'start' | 'end']>;
  }
}

export interface SelectionOptions {}

export interface SelectionStorage {
  /**
   * Returns the currently selected text content.
   */
  getText: () => string;

  /**
   * Returns the selected node (if a node selection).
   */
  getNode: () => PMNode | null;

  /**
   * Returns true if the selection is empty.
   */
  isEmpty: () => boolean;

  /**
   * Returns the selection range { from, to }.
   */
  getRange: () => { from: number; to: number };

  /**
   * Returns the current cursor position (null if range selection).
   */
  getCursor: () => number | null;
}

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

/** Find the next text boundary without treating a mark change as a character boundary. */
function adjacentPosition(edge: ResolvedPos, direction: -1 | 1): number {
  const { parent, pos, doc } = edge;
  const left = direction < 0;
  const adjacent = left ? edge.nodeBefore : edge.nodeAfter;
  if (!adjacent || !parent.inlineContent) {
    // At a paragraph boundary a single position step would enter the wrapper.
    const outside = parent.inlineContent && edge.depth > 0
      ? doc.resolve(left ? edge.before() : edge.after())
      : edge;
    return PMSelection.findFrom(outside, direction, true)?.head ?? pos;
  }
  if (!adjacent.isText) return pos + direction * adjacent.nodeSize;

  let first = edge.index();
  let end = edge.indexAfter();
  while (first > 0 && parent.child(first - 1).isText) first--;
  while (end < parent.childCount && parent.child(end).isText) end++;
  const start = edge.posAtIndex(first);
  const text = parent.textBetween(start - edge.start(), edge.posAtIndex(end) - edge.start());
  const offset = pos - start;
  const part = graphemes?.segment(text).containing(left ? offset - 1 : offset);
  if (part) return start + part.index + (left ? 0 : part.segment.length);
  // Older runtimes can still advance by an entire Unicode code point.
  const point = left ? Array.from(text.slice(0, offset)).at(-1) : text.slice(offset)[Symbol.iterator]().next().value;
  return pos + direction * (point?.length ?? 0);
}

export const Selection = Extension.create<SelectionOptions, SelectionStorage>({
  name: 'selection',

  addStorage() {
    return {
      getText: () => '',
      getNode: () => null,
      isEmpty: () => true,
      getRange: () => ({ from: 0, to: 0 }),
      getCursor: () => null,
    };
  },

  onCreate() {
    const editor = this.editor as Editor | null;

    // Initialize storage methods
    this.storage.getText = () => {
      const state = editor?.state;
      if (!state) return '';

      const { selection, doc } = state;
      const { from, to } = selection;
      return doc.textBetween(from, to, ' ', plainTextLeaf);
    };

    this.storage.getNode = () => {
      const state = editor?.state;
      if (!state) return null;

      const { selection } = state;
      if (selection instanceof NodeSelection) {
        return selection.node;
      }

      return null;
    };

    this.storage.isEmpty = () => {
      const state = editor?.state;
      if (!state) return true;
      return state.selection.empty;
    };

    this.storage.getRange = () => {
      const state = editor?.state;
      if (!state) return { from: 0, to: 0 };
      return { from: state.selection.from, to: state.selection.to };
    };

    this.storage.getCursor = () => {
      const state = editor?.state;
      if (!state) return null;
      const { selection } = state;
      if (!selection.empty) return null;
      return selection.from;
    };
  },

  addCommands() {
    return {
      setSelection:
        (from: number, to?: number) =>
        ({ tr, dispatch }) => {
          const resolvedTo = to ?? from;

          // Use tr.doc for chain compatibility - prior commands may have modified the document
          const size = tr.doc.content.size;
          if (!Number.isInteger(from) || from < 0 || from > size
            || !Number.isInteger(resolvedTo) || resolvedTo < 0 || resolvedTo > size
            || !tr.doc.resolve(from).parent.inlineContent || !tr.doc.resolve(resolvedTo).parent.inlineContent) {
            return false;
          }

          if (dispatch || isPreview(tr)) {
            const selection = TextSelection.create(tr.doc, from, resolvedTo);
            tr.setSelection(selection);
            dispatch?.(tr);
          }

          return true;
        },

      selectNode:
        (pos: number) =>
        ({ tr, dispatch }) => {
          // Use tr.doc for chain compatibility - prior commands may have modified the document
          if (!Number.isInteger(pos) || pos < 0 || pos >= tr.doc.content.size) {
            return false;
          }

          const node = tr.doc.nodeAt(pos);

          if (!node || !NodeSelection.isSelectable(node)) return false;

          if (dispatch || isPreview(tr)) {
            const selection = NodeSelection.create(tr.doc, pos);
            tr.setSelection(selection);
            dispatch?.(tr);
          }

          return true;
        },

      selectParentNode:
        () =>
        ({ tr, dispatch }) => {
          // Use tr.selection/tr.doc for chain compatibility
          const { $from } = tr.selection;

          // Find the nearest parent node that can be selected
          for (let depth = $from.depth; depth > 0; depth--) {
            const node = $from.node(depth);
            const pos = $from.before(depth);

            if (node.type.spec.selectable !== false) {
              if (dispatch || isPreview(tr)) {
                const sel = NodeSelection.create(tr.doc, pos);
                tr.setSelection(sel);
                dispatch?.(tr);
              }
              return true;
            }
          }

          return false;
        },

      extendSelection:
        (direction: 'left' | 'right' | 'start' | 'end') =>
        ({ tr, dispatch }) => {
          // Use tr.selection/tr.doc for chain compatibility
          let { from, to } = tr.selection;

          // Use Selection.atStart/atEnd to find the first/last valid
          // text position, which handles nested structures correctly
          // (e.g. doc > blockquote > paragraph where position 1 is not
          // inside a textblock).
          switch (direction) {
            case 'left':
              from = adjacentPosition(tr.selection.$from, -1);
              break;
            case 'right':
              to = adjacentPosition(tr.selection.$to, 1);
              break;
            case 'start':
              from = PMSelection.atStart(tr.doc).from;
              break;
            case 'end':
              to = PMSelection.atEnd(tr.doc).to;
              break;
          }

          if (dispatch || isPreview(tr)) {
            const newSelection = TextSelection.between(tr.doc.resolve(from), tr.doc.resolve(to));
            tr.setSelection(newSelection);
            dispatch?.(tr);
          }

          return true;
        },
    };
  },
});
